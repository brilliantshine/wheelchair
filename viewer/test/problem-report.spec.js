'use strict';
const { test, expect } = require('@playwright/test');
const {
  startWorld,
  signIn,
  isChatPoll,
  fetchUnconditionalChat,
  fulfillChatJson,
} = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => {
  ctx = await startWorld({ allowReset: true });
});
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await signIn(page, ctx);
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => {
  await ctx?.close();
});

test('browser errors survive navigation without query', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings?test=private`);
  await page.evaluate(() => {
    window.dispatchEvent(
      new ErrorEvent('error', { message: 'invented error', error: new Error('invented error') }),
    );
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: new Error('invented rejection'),
      }),
    );
  });
  await page.goto(`${ctx.server.url}/app/threads`);
  const result = await page.evaluate(() => window.wcBrowserErrors.snapshot());
  expect(result.browser_errors.slice(-2).map((e) => e.message)).toEqual([
    'invented error',
    'invented rejection',
  ]);
  expect(result.browser_errors.at(-1).page).toBe('/wheelchair/app/settings');
});

test('browser errors keep thirty and replace oversized fields', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  const result = await page.evaluate(() => {
    for (let i = 0; i < 31; i++)
      window.dispatchEvent(
        new ErrorEvent('error', { message: 'x'.repeat(2001), error: { stack: 'y'.repeat(8001) } }),
      );
    return window.wcBrowserErrors.snapshot();
  });
  expect(result.browser_errors).toHaveLength(30);
  expect(result.browser_errors_dropped).toBe(1);
  expect(result.browser_errors[0]).toMatchObject({
    message: '[too long, left out]',
    stack: '[too long, left out]',
  });
});

test('browser errors work when sessionStorage is blocked', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new Error('blocked');
      },
    }),
  );
  await page.goto(`${ctx.server.url}/app/settings`);
  const result = await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'invented error' }));
    return window.wcBrowserErrors.snapshot();
  });
  expect(result.browser_errors.at(-1).message).toBe('invented error');
});

async function reportRoute(page, replies = {}) {
  const requests = [];
  await page.route('**/wheelchair/api/reports', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const result =
      replies[body.part] ||
      (body.part === 'base'
        ? {
            generated_at: '2030-01-01T00:00:00Z',
            parts: {
              header: 'Problem report',
              details: 'App details',
              browser_errors: 'Browser errors',
              logs: 'App log\n[filtered secret] <example>',
            },
            missing: [],
            unchecked: [],
          }
        : { text: body.part === 'chat' ? 'You: invented message' : body.note, unchecked: [] });
    await route.fulfill({ json: result });
  });
  return requests;
}
async function openSettings(page) {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}
test('settings opens report and previews safe text', async ({ page }) => {
  const requests = await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests[0].part).toBe('base');
  expect(requests[0].thread).toBeUndefined();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-marker')).toHaveText('[filtered secret]');
  await expect(dialog.locator('.pr-preview')).toContainText('<example>');
  await expect(dialog.locator('.pr-preview example')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Report a problem' })).toBeFocused();
});
test('thread menu report gathers thread and toggles chat', async ({ page }) => {
  const requests = await reportRoute(page);
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  const menu = page.locator('#head-menu');
  const labels = await menu.locator('button').allTextContents();
  expect(labels.indexOf('Report a problem')).toBeGreaterThan(labels.indexOf('Export'));
  expect(labels.indexOf('Archive')).toBeGreaterThan(labels.indexOf('Report a problem'));
  await menu.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests[0].thread).toBe(made.id);
  await dialog.getByRole('switch').check();
  await expect(dialog.locator('.pr-preview')).toContainText('invented message');
  await dialog.getByRole('switch').uncheck();
  await expect(dialog.locator('.pr-preview')).not.toContainText('invented message');
});
test('missing and unchecked machines appear in screen and report', async ({ page }) => {
  await reportRoute(page, {
    base: {
      generated_at: '2030-01-01T00:00:00Z',
      parts: { header: 'Problem report', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
      missing: [{ reason: 'unreachable' }, { reason: 'outdated' }],
      unchecked: [1, 2],
    },
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Some logs are missing')).toBeVisible();
  await expect(dialog.getByText(/One machine needs a wheelchair update/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText(
    "Keys saved on 2 machines couldn't be checked for.",
  );
});

test('base failure retries and saving stays disabled', async ({ page }) => {
  let count = 0;
  await page.route('**/wheelchair/api/reports', async (route) => {
    count++;
    if (count === 1) await route.fulfill({ status: 503, json: { error: 'invented failure' } });
    else
      await route.fulfill({
        json: {
          generated_at: '2030-01-01T00:00:00Z',
          parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
          missing: [],
          unchecked: [],
        },
      });
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('invented failure')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
});

test('note failure disables saving and retry sends retry flag', async ({ page }) => {
  const requests = [];
  await page.route('**/wheelchair/api/reports', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.part === 'note' && !body.retry)
      return route.fulfill({ status: 503, json: { error: 'invented filter failure' } });
    return route.fulfill({
      json:
        body.part === 'base'
          ? {
              generated_at: '2030-01-01T00:00:00Z',
              parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
              missing: [],
              unchecked: [],
            }
          : { text: 'filtered note', unchecked: [] },
    });
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('What went wrong?').fill('invented note');
  await expect(dialog.getByText('invented filter failure')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests.at(-1)).toMatchObject({ part: 'note', retry: true });
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText('filtered note');
});

test('phone preview wraps long log lines', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await reportRoute(page, {
    base: {
      generated_at: '2030-01-01T00:00:00Z',
      parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'a'.repeat(4000) },
      missing: [],
      unchecked: [],
    },
  });
  await openSettings(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Preview report' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('report focus returns to live thread menu item or closed menu button after redraw', async ({ page }) => {
  await reportRoute(page);
  const made = await ctx.make({ cli: 'claude', title: 'Original' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  for (const closed of [false, true]) {
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Close' })).toBeFocused();
    await ctx.patch(made.id, (t) => {
      t.title = closed ? 'Second redraw' : 'First redraw';
    });
    await expect(page.locator('#head h1')).toHaveText(closed ? 'Second redraw' : 'First redraw', {
      timeout: 15000,
    });
    if (closed) await page.evaluate(() => document.querySelector('#head-menu-toggle').click());
    await page.keyboard.press('Escape');
    await expect(page.locator(closed ? '#head-menu-toggle' : '[data-head-focus="report"]')).toBeFocused();
    if (!closed) await page.locator('#head-menu-toggle').click();
  }
});

test('copy and download use preview text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  const text = await dialog.locator('.pr-preview').textContent();
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  const downloadWait = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  const download = await downloadWait;
  expect(download.suggestedFilename()).toMatch(/^wheelchair-report-\d{8}-\d{4}\.txt$/);
  const stream = await download.createReadStream();
  let contents = '';
  for await (const chunk of stream) contents += chunk;
  expect(contents).toBe(text);
});

test('copy fallback reports failure', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByText("Couldn't copy. Use Download instead.")).toBeVisible();
});

test('late note response is ignored and draft survives reopening', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let oldStarted, oldFinished;
  const finished = new Promise((resolve) => {
    oldFinished = resolve;
  });
  const started = new Promise((resolve) => {
    oldStarted = resolve;
  });
  let bases = 0;
  await page.route('**/wheelchair/api/reports', async (route) => {
    const body = route.request().postDataJSON();
    if (body.part === 'base') {
      bases++;
      return route.fulfill({
        json: {
          generated_at: '2030-01-01T00:00:00Z',
          parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
          missing: [],
          unchecked: [],
        },
      });
    }
    if (body.note === 'old note') {
      oldStarted();
      await held;
      await route.fulfill({ json: { text: body.note, unchecked: [] } });
      oldFinished();
      return;
    }
    return route.fulfill({ json: { text: body.note, unchecked: [] } });
  });
  await openSettings(page);
  let dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('What went wrong?');
  await field.fill('old note');
  await started;
  await field.fill('new note');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  release();
  await finished;
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText('new note');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('What went wrong?')).toHaveValue('new note');
  await expect.poll(() => bases).toBe(2);
});

test('chat empty, switch persists, and preview omits chat', async ({ page }) => {
  await reportRoute(page, { chat: { text: '', unchecked: [] } });
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('switch').check();
  await expect(dialog.getByText('No chat messages could be read')).toBeVisible();
  await expect(dialog.locator('.pr-preview')).not.toContainText('Recent chat');
  await dialog.getByRole('button', { name: 'Close' }).click();
  if (!(await page.locator('#head-menu').isVisible())) await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch')).toBeChecked();
});

test('browser errors are sent in the base request after navigation', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads?example=discarded`);
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'invented page error' }));
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: new Error('invented rejection'),
      }),
    );
  });
  const requests = await reportRoute(page);
  await openSettings(page);
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  expect(requests[0].browser_errors.slice(-2).map((e) => e.message)).toEqual([
    'invented page error',
    'invented rejection',
  ]);
  expect(requests[0].browser_errors.at(-1).page).toBe('/wheelchair/app/threads');
});

test('dialog traps focus and closes by backdrop and close button', async ({ page }) => {
  await reportRoute(page);
  await openSettings(page);
  for (const method of ['backdrop', 'button']) {
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    if (method === 'backdrop') await page.locator('.pr-shade').click({ position: { x: 1, y: 1 } });
    else await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Report a problem' })).toBeFocused();
    if (method === 'backdrop') await page.getByRole('button', { name: 'Report a problem' }).click();
  }
});

test('several missing machines and union of unchecked lists', async ({ page }) => {
  await reportRoute(page, {
    base: {
      generated_at: '2030-01-01T00:00:00Z',
      parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
      missing: [{ reason: 'unreachable' }, { reason: 'unreachable' }],
      unchecked: [1, 2],
    },
    note: { text: 'filtered note', unchecked: [2, 3] },
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByText(
      "2 machines couldn't be reached. Their logs aren't in this report. You can still save it.",
    ),
  ).toBeVisible();
  await dialog.getByLabel('What went wrong?').fill('invented');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText(
    "Keys saved on 3 machines couldn't be checked for.",
  );
  await expect(dialog.locator('.pr-reminder')).toContainText(
    "keys saved on 3 machines couldn't be checked for.",
  );
});

test('saving waits for pending base, note and chat', async ({ page }) => {
  let releases = {};
  let seen = {};
  await page.route('**/wheelchair/api/reports', async (route) => {
    const b = route.request().postDataJSON();
    seen[b.part] = true;
    await new Promise((resolve) => {
      releases[b.part] = resolve;
    });
    await route.fulfill({
      json:
        b.part === 'base'
          ? {
              generated_at: '2030-01-01T00:00:00Z',
              parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
              missing: [],
              unchecked: [],
            }
          : { text: 'filtered', unchecked: [] },
    });
  });
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Download' });
  await expect.poll(() => !!seen.base).toBe(true);
  await expect(save).toBeDisabled();
  releases.base();
  await expect(save).toBeEnabled();
  await dialog.getByLabel('What went wrong?').fill('invented');
  await expect.poll(() => !!seen.note).toBe(true);
  await expect(save).toBeDisabled();
  releases.note();
  await expect(save).toBeEnabled();
  await dialog.getByRole('switch').check();
  await expect.poll(() => !!seen.chat).toBe(true);
  await expect(save).toBeDisabled();
  releases.chat();
  await expect(save).toBeEnabled();
});

test('archived and stub threads offer report; assistant does not', async ({ page }) => {
  for (const fields of [{ archived: true }, { stub: true, sessions: [] }, { assistant: true }]) {
    const made = await ctx.make({ cli: 'claude', title: 'Example' });
    if (fields.assistant)
      await page.route(
        (url) => isChatPoll(url, made.id),
        async (route) => {
          const { response, json } = await fetchUnconditionalChat(route);
          json.thread.assistant = true;
          await fulfillChatJson(route, response, json);
        },
      );
    else await ctx.patch(made.id, (t) => Object.assign(t, fields));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#head h1')).toBeVisible();
    if (fields.assistant) await expect(page.locator('[data-head-focus="report"]')).toHaveCount(0);
    else {
      await page.locator('#head-menu-toggle').click();
      await expect(page.getByRole('button', { name: 'Report a problem' })).toBeVisible();
    }
  }
});

test('copy uses selected textarea when clipboard is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = (command) => {
      window.copiedText = command === 'copy' ? document.activeElement.value : null;
      return true;
    };
  });
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  const text = await dialog.locator('.pr-preview').textContent();
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => window.copiedText)).toBe(text);
});

test('serialized error payload keeps newest within 128 KiB', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  const data = await page.evaluate(() => {
    for (let i = 0; i < 30; i++)
      window.dispatchEvent(
        new ErrorEvent('error', { message: `${i}:` + 'x'.repeat(1900), error: { stack: 'y'.repeat(7900) } }),
      );
    return window.wcBrowserErrors.snapshot();
  });
  expect(Buffer.byteLength(JSON.stringify(data.browser_errors))).toBeLessThanOrEqual(128 * 1024);
  expect(data.browser_errors_dropped).toBeGreaterThan(0);
  expect(data.browser_errors.at(-1).message.startsWith('29:')).toBe(true);
});

test('late chat response cannot return after switch off', async ({ page }) => {
  let release, started;
  const hold = new Promise((r) => {
    release = r;
  });
  const seen = new Promise((r) => {
    started = r;
  });
  await page.route('**/wheelchair/api/reports', async (route) => {
    const b = route.request().postDataJSON();
    if (b.part === 'chat') {
      started();
      await hold;
      return route.fulfill({ json: { text: 'old chat', unchecked: [] } });
    }
    return route.fulfill({
      json: {
        generated_at: '2030-01-01T00:00:00Z',
        parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
        missing: [],
        unchecked: [],
      },
    });
  });
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('switch').check();
  await seen;
  await dialog.getByRole('switch').uncheck();
  release();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await expect(dialog.locator('.pr-preview')).not.toContainText('old chat');
});

test('all three unchecked lists are unioned once', async ({ page }) => {
  await reportRoute(page, {
    base: {
      generated_at: '2030-01-01T00:00:00Z',
      parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' },
      missing: [],
      unchecked: [1, 2],
    },
    note: { text: 'filtered', unchecked: [2, 3] },
    chat: { text: 'chat', unchecked: [3, 4] },
  });
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('What went wrong?').fill('invented');
  await dialog.getByRole('switch').check();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await expect(dialog.locator('.pr-preview')).toContainText(
    "Keys saved on 4 machines couldn't be checked for.",
  );
  expect((await dialog.locator('.pr-preview').textContent()).match(/Keys saved on/g)).toHaveLength(1);
});

test('base request includes capped errors and dropped count', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await page.evaluate(() => {
    for (let i = 0; i < 31; i++)
      window.dispatchEvent(
        new ErrorEvent('error', { message: 'z'.repeat(2001), error: { stack: 'y'.repeat(8001) } }),
      );
  });
  const requests = await reportRoute(page);
  await openSettings(page);
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  expect(requests[0].browser_errors).toHaveLength(30);
  expect(requests[0].browser_errors_dropped).toBe(1);
  expect(requests[0].browser_errors[0]).toMatchObject({
    message: '[too long, left out]',
    stack: '[too long, left out]',
  });
});

test('typing sends one note request after a pause and saving waits for it', async ({ page }) => {
  const requests = await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await page.clock.install();
  const field = dialog.getByLabel('What went wrong?');
  await field.pressSequentially('invented note');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await page.clock.fastForward(399);
  expect(requests.filter((r) => r.part === 'note')).toHaveLength(0);
  await page.clock.fastForward(1);
  await expect.poll(() => requests.filter((r) => r.part === 'note').length).toBe(1);
  expect(requests.find((r) => r.part === 'note')).toEqual({ part: 'note', note: 'invented note' });
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
});

test('a new keystroke drops the reply to the older note', async ({ page }) => {
  let release,
    started = false;
  const held = new Promise((r) => {
    release = r;
  });
  await page.route('**/wheelchair/api/reports', async (route) => {
    const b = route.request().postDataJSON();
    if (b.part === 'base')
      return route.fulfill({
        json: { parts: { header: 'Header', details: 'Details' }, missing: [], unchecked: [] },
      });
    if (b.note === 'old') {
      started = true;
      await held;
    }
    return route.fulfill({ json: { text: b.note, unchecked: [] } });
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await page.clock.install();
  const field = dialog.getByLabel('What went wrong?');
  await field.fill('old');
  await page.clock.fastForward(400);
  await expect.poll(() => started).toBe(true);
  await field.fill('new');
  const oldResponse = page.waitForResponse((response) => response.request().postDataJSON()?.note === 'old');
  release();
  await (await oldResponse).finished();
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = resolve;
        channel.port2.postMessage(null);
      }),
  );
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await page.clock.fastForward(400);
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText('new');
  await expect(dialog.locator('.pr-preview')).not.toContainText('old');
});

test('closing during the wait sends nothing, and reopening filters the kept draft', async ({ page }) => {
  const requests = await reportRoute(page);
  await openSettings(page);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Download' })).toBeEnabled();
  await page.clock.install();
  await page.getByLabel('What went wrong?').fill('kept draft');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(500);
  expect(requests.filter((r) => r.part === 'note')).toHaveLength(0);
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await expect.poll(() => requests.filter((r) => r.part === 'note').length).toBe(1);
  expect(requests.find((r) => r.part === 'note')).toEqual({ part: 'note', note: 'kept draft', retry: true });
});

test('Esc closes after clicking plain text in the dialog', async ({ page }) => {
  await reportRoute(page);
  await openSettings(page);
  await page.getByText('Filtered out', { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Tab stays inside after clicking plain text in the dialog', async ({ page }) => {
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await dialog.getByText('Filtered out', { exact: true }).click();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await dialog.getByText('Filtered out', { exact: true }).click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeFocused();
});

test('Try again keeps focus in the dialog', async ({ page }) => {
  let attempts = 0;
  await page.route('**/wheelchair/api/reports', async (route) => {
    attempts++;
    if (attempts !== 3 && attempts !== 5)
      return route.fulfill({ status: 503, json: { error: 'invented failure' } });
    return route.fulfill({ json: { parts: { header: 'Header' }, missing: [], unchecked: [] } });
  });
  await openSettings(page);
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('copy fallback returns focus to Copy, and its error clears on the next press', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  const copy = dialog.getByRole('button', { name: 'Copy' });
  await expect(copy).toBeEnabled();
  await copy.click();
  await expect(copy).toBeFocused();
  await expect(dialog.locator('.pr-copy-error')).toContainText("Couldn't copy");
  await page.evaluate(() => {
    document.execCommand = () => true;
  });
  await copy.click();
  await expect(dialog.locator('.pr-copy-error')).toBeEmpty();
});

test('copy finishing after close changes nothing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () =>
          new Promise((_, reject) => {
            window.rejectCopy = reject;
          }),
      },
    });
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await page.evaluate(() => window.rejectCopy(new Error('invented clipboard failure')));
  await expect(dialog.locator('.pr-copy-error')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('Settings opener gets focus back after a redraw', async ({ page }) => {
  await reportRoute(page);
  await openSettings(page);
  await page.evaluate(() => {
    const block = document.querySelector('[aria-labelledby=help-heading]');
    block.replaceWith(block.cloneNode(true));
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Report a problem' })).toBeFocused();
});

test('preview is reachable by keyboard and its button says whether it is open', async ({ page }) => {
  await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  const toggle = dialog.getByRole('button', { name: 'Preview report' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Report preview')).toBeFocused();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test.describe('real hub reports', () => {
  let real;
  const key = 'invented-saved-key-for-browser-report';
  test.beforeAll(async () => {
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const { setupRealMachine } = require('./helpers/real-machine.js');
    real = await setupRealMachine({ beforeViewerStart: async ({ instance, root, state, project }) => {
      const thread = require('../app/threads.js').emptyThread({ project, machine: 'hub' });
      const transcript = path.join(root, 'transcript.jsonl');
      await fs.writeFile(transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: 'invented chat text' }, timestamp: '2026-01-01T00:00:00.000Z' }) + '\n');
      thread.sessions.push({ name: `wc-${thread.id}-lead`, role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:01.000Z', transcript_path: transcript });
      await fs.mkdir(path.join(state, 'threads'), { recursive: true });
      await fs.writeFile(path.join(state, 'threads', `${thread.id}.json`), JSON.stringify(thread));
      await require('../../machine/lib/project-keys.js').writeKeyStore(instance.stateDir, 'invented-project', { set: { EXAMPLE_KEY: key } });
      await fs.writeFile(path.join(root, 'bin', 'journalctl'), `#!/bin/sh\nprintf '%s\\n' '{"__REALTIME_TIMESTAMP":"1767225600000000","MESSAGE":"invented machine log"}' '{"__REALTIME_TIMESTAMP":"1767225600000000","MESSAGE":"${key}"}'\n`, { mode: 0o755 });
      const away = require('../app/threads.js').emptyThread({ project, machine: 'away' });
      await fs.writeFile(path.join(state, 'threads', `${away.id}.json`), JSON.stringify(away));
      const machinesPath = path.join(state, 'machines.json');
      const machines = JSON.parse(await fs.readFile(machinesPath, 'utf8'));
      machines.away = { name: 'away', address: '127.0.0.1', port: await require('./helpers/server.js').freePort(), secret: 'invented-away-secret' };
      await fs.writeFile(machinesPath, JSON.stringify(machines));
      return { threadId: thread.id, awayId: away.id };
    } });
  });
  test.afterAll(async () => { await real?.close(); });
  test('real hub: a thread report shows log, details and chat with private values filtered', async ({ page, context }) => {
    await signIn(page, real);
    await page.emulateMedia({ colorScheme: 'dark' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(`${real.server.url}/app/thread?id=${real.seeded.threadId}`);
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('textarea').fill(`invented person@example.test ${key}`);
    await dialog.getByRole('switch').check();
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    const preview = dialog.locator('.pr-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('invented machine log');
    await expect(preview).toContainText(real.seeded.threadId);
    await expect(preview).toContainText('invented chat text');
    await expect(preview).toContainText('[filtered secret]');
    await expect(dialog).not.toContainText('person@example.test');
    await expect(dialog).not.toContainText(key);
    const shots = require('node:path').join(process.env.TMPDIR || '/tmp', 't6-shots');
    await require('node:fs/promises').mkdir(shots, { recursive: true });
    for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: require('node:path').join(shots, `${name}.png`) });
    }
    const text = await preview.textContent();
    const pending = page.waitForEvent('download', { timeout: 10000 });
    await dialog.getByRole('button', { name: 'Download' }).click();
    const stream = await (await pending).createReadStream();
    let contents = '';
    for await (const chunk of stream) contents += chunk;
    expect(contents).toBe(text);
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  });
  test('real hub: an app report from Settings', async ({ page }) => {
    await signIn(page, real);
    await page.goto(`${real.server.url}/app/settings#you`);
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    await expect(dialog.getByRole('switch')).toHaveCount(0);
    await expect(dialog.locator('.pr-preview')).toContainText('App details');
    await expect(dialog.locator('.pr-preview')).toContainText('invented machine log');
    await expect(dialog.locator('.pr-preview')).toContainText('[filtered line: it may hold a saved key]');
    await expect(dialog).not.toContainText(key);
  });

  test("real hub: a machine that does not answer shows the notice and the footer count", async ({ page }) => {
    await signIn(page, real);
    await page.goto(`${real.server.url}/app/settings#you`);
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('paragraph').filter({ hasText: "One machine couldn't be reached. Its logs aren't in this report. You can still save it." })).toBeVisible();
    await expect(dialog).toContainText("keys saved on 1 machine couldn't be checked for.", { ignoreCase: true });
    await expect(dialog.locator('.pr-preview')).toContainText("Keys saved on 1 machine couldn't be checked for.");
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    const pending = page.waitForEvent('download', { timeout: 10000 });
    await dialog.getByRole('button', { name: 'Download' }).click();
    expect(await pending).toBeTruthy();
  });

  test("real hub: chat is refused when the thread's own machine is away", async ({ page }) => {
    await signIn(page, real);
    await page.goto(`${real.server.url}/app/thread?id=${real.seeded.awayId}`);
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    const start = Date.now();
    await dialog.getByRole('switch').check();
    await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(dialog.locator('.pr-error p')).toContainText('Could not read chat');
    console.log(`Away chat refusal: ${Date.now() - start} ms`);
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
    await dialog.getByRole('switch').uncheck();
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  test('real hub: a real browser error reaches the report', async ({ page }) => {
    await signIn(page, real);
    await page.goto(`${real.server.url}/app/settings`);
    const error = page.waitForEvent('pageerror', { timeout: 10000 });
    await page.evaluate(() => { setTimeout(() => { throw new Error('invented failure person@example.test'); }, 0); });
    await error;
    await page.goto(`${real.server.url}/app/threads`);
    await page.goto(`${real.server.url}/app/settings#you`);
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
    await expect(dialog.locator('.pr-preview')).toContainText('invented failure [filtered email]');
    await expect(dialog).not.toContainText('person@example.test');
  });

  test('real hub: focus returns to the live menu item after a redraw', async ({ page }) => {
    const fs = require('node:fs/promises');
    const path = require('node:path');
    await signIn(page, real);
    await page.goto(`${real.server.url}/app/thread?id=${real.seeded.threadId}`);
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const file = path.join(real.state, 'threads', `${real.seeded.threadId}.json`);
    const thread = JSON.parse(await fs.readFile(file, 'utf8'));
    thread.title = 'Invented updated title';
    await fs.writeFile(file, JSON.stringify(thread));
    await expect(page.locator('#head h1')).toHaveText('Invented updated title', { timeout: 15000 });
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => document.activeElement?.matches('[data-head-focus="report"], #head-menu-toggle')), { timeout: 5000 }).toBe(true);
  });

});

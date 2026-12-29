'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => {
  ctx = await startWorld({ allowReset: true });
});
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await signIn(page, ctx);
});
test.afterAll(async () => {
  await ctx?.close();
});

test('a card preview opens its screen and Tab goes from Next to Open full size', { tag: '@firefox' }, async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<a href="https://example.com">Inside link</a>');
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree;
    t.slug = 'dark';
  });
  await ctx.post(made.id, {
    kind: 'diagram',
    plan: 'dark',
    graph: 'home',
    title: 'Home mockup',
    format: 'mockup',
    width: 390,
    height: 844,
  });
  ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
  const uploads = path.join(ctx.machine.uploadsDir, made.id);
  await fs.mkdir(uploads, { recursive: true });
  const image = path.join(uploads, 'built.png');
  await fs.writeFile(
    image,
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  );
  await ctx.post(made.id, { kind: 'image', path: image, title: 'Legacy image', mockup: { graph: 'home', width: 390, height: 844 } });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card = page.locator('.card-diagram');
  const frame = card.locator('iframe');
  await expect(frame).toHaveAttribute('tabindex', '-1');
  await expect(frame).toHaveCSS('pointer-events', 'none');
  await expect(card.locator('.mockup-preview-link')).toHaveAttribute('tabindex', '-1');
  await card.locator('.mockup-preview-link').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('.mo-dialog')).toBeVisible();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Inside link')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mo-dialog')).toHaveCount(0);
  const next = page.locator('.gallery-actions a.btn');
  await next.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.gallery-next')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  const preview = card.locator('.mockup-preview-link');
  for (const options of [{ modifiers: ['Control'] }, { button: 'middle' }]) {
    const opened = page.context().waitForEvent('page');
    await preview.click(options);
    const picture = await opened;
    await expect
      .poll(() =>
        picture
          .evaluate(() => location.href)
          .catch((error) => {
            if (!error.message.includes('Execution context was destroyed')) throw error;
            return '';
          }),
        { intervals: [50], timeout: 15000 },
      )
      .toMatch(/\/app\/picture\?/);
    await picture.close();
  }
  for (const modifier of ['shiftKey', 'metaKey']) {
    const allowed = await preview.evaluate((node, key) => {
      let allowed;
      node.addEventListener(
        'click',
        (event) => {
          allowed = !event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true }));
      return allowed;
    }, modifier);
    expect(allowed).toBe(true);
  }
  const legacy = page.locator('.card-image .image-half').last();
  await legacy.locator('.mockup-preview-link').click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Inside link')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const box of [card.locator('.mockup-box'), legacy.locator('.mockup-box')]) {
    const colours = await box.evaluate((node) => {
      const probe = document.createElement('div');
      probe.style.borderColor = 'color-mix(in srgb, var(--dim) 60%, var(--panel-3))';
      node.append(probe);
      const values = [getComputedStyle(node).borderColor, getComputedStyle(probe).borderColor];
      probe.remove();
      return values;
    });
    expect(colours[0]).toBe(colours[1]);
  }
  await page.locator('.gallery-actions .spot-btn').click();
  const layer = card.locator('.spot-layer');
  await layer.click();
  await expect(card.locator('.spot-pin')).toBeVisible();
  await layer.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const bounds = await layer.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2 - 30, bounds.y + bounds.height / 2 - 30);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 30, bounds.y + bounds.height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  await expect(card.locator('.spot-rect')).toBeVisible();
  await expect(page.locator('.mo-dialog')).toHaveCount(0);
});

test.describe('approval and themed stages', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('approval controls and unavailable screens follow the theme', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1100 });
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'worktree');
    const dir = path.join(worktree, 'docs/plans/dark/graphs');
    await fs.mkdir(dir, { recursive: true });
    const mockup =
      '<body style="margin:0;padding:28px;background:#21183b;color:white;font:20px sans-serif"><b>◐ Lumen</b><h1>Your evening,<br>made calmer.</h1><div style="height:280px;border-radius:15px;background:#8173ae"></div><p>Tonight’s routine</p><p>Wind down · 20 min</p></body>';
    await fs.writeFile(path.join(dir, 'home.html'), mockup);
    await fs.writeFile(path.join(dir, 'other.html'), '<h1>Second screen</h1>');
    await ctx.patch(made.id, (t) => {
      t.worktree = worktree;
      t.slug = 'dark';
    });
    const screen = await ctx.post(made.id, {
      kind: 'diagram',
      plan: 'dark',
      graph: 'home',
      title: 'Home',
      format: 'mockup',
      width: 390,
      height: 844,
    });
    const other = await ctx.post(made.id, {
      kind: 'diagram',
      plan: 'dark',
      graph: 'other',
      title: 'Second',
      format: 'mockup',
      width: 390,
      height: 844,
    });
    await ctx.patch(made.id, (t) => {
      t.gallery = {
        versions: [
          { id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: [screen.id, other.id] },
        ],
        current: 'v1',
        publications: {},
        recoveries: {},
        warning: null,
      };
      t.cards.push({
        id: 'q-approve',
        kind: 'question',
        question: 'Approve?',
        progress: 'Agree the mockups',
        options: [
          { id: 'swap', label: 'Swap a screen' },
          { id: 'revise', label: 'Revise' },
          { id: 'approve', label: 'Approve these mockups' },
        ],
        leaning: 'approve',
        at: new Date().toISOString(),
        answered: false,
      });
    });
    const uploads = path.join(ctx.state, 'uploads', made.id);
    ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
    await fs.mkdir(uploads, { recursive: true });
    const image = path.join(uploads, 'built.png');
    const capture = await page.context().newPage();
    await capture.setViewportSize({ width: 390, height: 844 });
    await capture.setContent(mockup);
    await capture.screenshot({ path: image });
    await capture.close();
    const built = await ctx.post(made.id, { kind: 'image', path: image, title: 'Built screen' });
    await ctx.post(made.id, { kind: 'image', path: image, title: 'Legacy image', mockup: { graph: 'home', width: 390, height: 844 } });
    const entry = {
      id: 'e1',
      name: 'Home',
      status: 'matches',
      built: { card: built, width: 390, height: 844, availability: 'available' },
      mockup: { member: screen.id, file: 'docs/plans/dark/graphs/home.html', width: 390, height: 844, availability: 'available' },
    };
    let withdrawn = false;
    await page.route(
      (url) => url.pathname.endsWith(`/api/threads/${made.id}/chat`),
      async (route) => {
        const headers = { ...route.request().headers() };
        delete headers['if-none-match'];
        const response = await route.fetch({ headers });
        const json = await response.json();
        if (json.page?.rows) {
          json.page.rows.push({
            key: 'mockup:r1',
            mockup_reply: {
              id: 'r1',
              version_id: 'v1',
              members: [screen.id, other.id, 'missing'],
              caption: 'Here are the screens.',
              notes: {},
              change: 'added',
            },
          });
          json.page.rows.push({
            key: 'comparison:group',
            comparison: { id: 'group', byline: 'Verifier', summary: 'Comparison', entries: [entry] },
            at: new Date().toISOString(),
          });
        }
        for (const card of [...Object.values(json.card_bodies || {}), ...(json.cards || [])]) {
          if (card.id === 'q-approve')
            card.mockup_approval = {
              id: 'ag-1',
              version_id: 'v1',
              members: [screen.id, other.id, 'missing'],
              state: withdrawn ? 'withdrawn' : 'pending',
            };
        }
        await route.fulfill({ response, json });
      },
    );
    await page.route('**/files/**', (route) => route.fulfill({ path: image, contentType: 'image/png' }));
    await page.route('**/comparison/group/*/{mockup,download}', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Comparison original</h1>' }),
    );
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('#card-q-approve .mgroup-approval');
    const link = group.getByRole('link', { name: 'Open full size' });
    const answer = group.getByRole('button', { name: 'Approve these mockups' });
    await expect(link).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Answer in your own words' })).toBeVisible();
    await expect(group.locator('.mg-opt')).toHaveCount(3);
    await group.locator('.mg-item').nth(1).click();
    await group.locator('.mockup-preview-link').click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    await page.keyboard.press('Escape');
    await group.locator('.mg-item').first().click();
    let a = await link.boundingBox(),
      b = await answer.boundingBox();
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
    expect(a.x).toBeLessThan(b.x);
    for (const mode of ['dark', 'light']) {
      await page.evaluate(async (mode) => {
        const url = '/wheelchair/api/settings/theme';
        const now = await (await fetch(url)).json();
        const response = await fetch(url, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ preset: 'default', mode, accent: null, revision: now.revision }),
        });
        if (!response.ok) throw new Error(await response.text());
      }, mode);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      const colours = await group.evaluate((node) => {
        const stage = node.querySelector('.mg-stage'),
          frame = node.querySelector('.mockup-box');
        const probe = document.createElement('div');
        probe.style.background = 'var(--panel-3)';
        probe.style.borderColor = 'color-mix(in srgb, var(--dim) 60%, var(--panel-3))';
        node.append(probe);
        const result = [
          getComputedStyle(stage).backgroundColor,
          getComputedStyle(probe).backgroundColor,
          getComputedStyle(frame).borderColor,
          getComputedStyle(probe).borderColor,
        ];
        probe.remove();
        return result;
      });
      expect(colours[0]).toBe(colours[1]);
      expect(colours[2]).toBe(colours[3]);
      for (const box of [page.locator('.gallery-preview .mockup-box'), page.locator('.card-image .image-half .mockup-box')]) {
        await expect(box).toHaveCSS('border-color', colours[3]);
      }
      const reply = page.locator('[data-key="mockup:r1"]');
      const comparison = page.locator('[data-key="comparison:group"]');
      await expect(reply.locator('.mg-stage')).toBeVisible();
      await expect(comparison.locator('.mockup-box')).toBeVisible();
      await reply.locator('.mg-item').nth(1).click();
      await reply.locator('.mockup-preview-link').click();
      await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
      await page.keyboard.press('Escape');
      await reply.locator('.mg-item').first().click();
      await comparison.locator('.mockup-preview-link').click();
      await expect(page.frameLocator('.mo-dialog iframe').getByText('Comparison original')).toBeVisible();
      await page.keyboard.press('Escape');
      const comparisonColours = await comparison.locator('.comparison-half:last-child').evaluate((node) => {
        const stage = node.querySelector('.mg-stage'),
          frame = node.querySelector('.mockup-box');
        return [getComputedStyle(stage).backgroundColor, getComputedStyle(frame).borderColor];
      });
      expect(comparisonColours).toEqual([colours[1], colours[3]]);
      await reply.locator('.mg-item').last().click();
      const unavailable = reply.locator('.mg-unavailable');
      await expect(unavailable).toBeVisible();
      const ink = await unavailable.evaluate((node) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink-2)';
        node.append(probe);
        const result = [getComputedStyle(node).color, getComputedStyle(probe).color];
        probe.remove();
        return result;
      });
      expect(ink[0]).toBe(ink[1]);
      await reply.locator('.mg-item').first().click();
    }
    await page.setViewportSize({ width: 320, height: 1100 });
    a = await link.boundingBox();
    b = await answer.boundingBox();
    expect(a.y).toBeLessThan(b.y);
    const controls = await group.locator('.mg-controls').boundingBox();
    expect(Math.abs(b.x + b.width - (controls.x + controls.width - 12))).toBeLessThan(2);
    await group.locator('.mg-item').last().click();
    await expect(group.locator('.mg-actions')).toBeHidden();
    const unavailablePositions = await group.locator('.mg-opt').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect(),
          parent = node.parentElement.getBoundingClientRect();
        return [r.x - parent.x, r.y - parent.y];
      }),
    );
    withdrawn = true;
    await page.reload();
    await expect(link).toHaveCount(0);
    const withdrawnPositions = await group.locator('.mg-opt').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect(),
          parent = node.parentElement.getBoundingClientRect();
        return [r.x - parent.x, r.y - parent.y];
      }),
    );
    expect(unavailablePositions).toEqual(withdrawnPositions);
    await expect(group.locator('.mockup-preview-link')).toHaveCount(0);
    await group.locator('.mockup-box').click();
    await expect(page.locator('.mo-dialog')).toHaveCount(0);
  });
});

test.describe('interactive popup', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('Use it accepts controls, preserves them for comments, and Move changes gestures', { tag: '@firefox' }, async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'interactive');
    const dir = path.join(worktree, 'docs/plans/dark/graphs');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'home.html'),
      '<!doctype html><style>a:hover{color:rgb(1, 2, 3)} #panel:target{color:rgb(4, 5, 6)}</style><a href="#panel">Jump</a> <a href="https://outside.invalid/">Outside</a><details><summary>Details</summary>Open content</details><label><input type="checkbox">Choice</label><p id="panel">Panel</p>',
    );
    await ctx.patch(made.id, (t) => {
      t.worktree = worktree;
      t.slug = 'dark';
    });
    await ctx.post(made.id, {
      kind: 'diagram',
      plan: 'dark',
      graph: 'home',
      title: 'Interactive',
      format: 'mockup',
      width: 390,
      height: 300,
    });
    const outside = [];
    await page.route('https://outside.invalid/**', (route) => {
      outside.push(route.request().url());
      return route.abort();
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.card-diagram .mockup-preview-link').click();
    const dialog = page.locator('.mo-dialog'),
      frame = page.frameLocator('.mo-dialog iframe');
    const use = dialog.getByRole('button', { name: 'Use it' }),
      move = dialog.getByRole('button', { name: 'Move', exact: true });
    await expect(use).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('.mo-views')).toBeHidden();
    await frame.getByText('Jump').hover();
    await expect(frame.getByText('Jump')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await frame.getByText('Jump').click();
    await expect(frame.locator('#panel')).toHaveCSS('color', 'rgb(4, 5, 6)');
    await frame.getByText('Details').click();
    await frame.getByRole('checkbox').check();
    await frame.getByText('Outside').click();
    await expect(frame.getByText('Open content')).toBeVisible();
    expect(outside).toEqual([]);
    await dialog.getByRole('button', { name: 'Comment on a spot' }).click();
    expect(await frame.locator('#panel').evaluate((node) => node.matches(':target'))).toBe(true);
    await expect(use).toBeDisabled();
    await expect(move).toBeDisabled();
    await dialog.locator('.spot-box').getByRole('button', { name: 'Cancel' }).click();
    await expect(frame.getByText('Open content')).toBeVisible();
    await expect(use).toHaveAttribute('aria-pressed', 'true');
    await move.click();
    await expect(dialog.locator('iframe')).toHaveAttribute('tabindex', '-1');
    await expect(dialog.locator('.mo-keys')).toContainText('Arrow keys pan');
    expect(await frame.locator('#panel').evaluate((node) => node.matches(':target'))).toBe(true);
    await use.click();
    await expect(dialog.locator('iframe')).toHaveAttribute('tabindex', '0');
    await expect(dialog.locator('.mo-keys')).toContainText('Click outside the mockup first');
    expect(await frame.locator('#panel').evaluate((node) => node.matches(':target'))).toBe(true);
    await frame.getByRole('checkbox').focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await dialog.locator('.mo-title').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});

async function popupFixture(page, html) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'popup-fixture');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'one.html'), html);
  await fs.writeFile(path.join(dir, 'two.html'), '<h1>Second screen</h1>');
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree;
    t.slug = 'dark';
  });
  const cards = [];
  for (const name of ['one', 'two'])
    cards.push(
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: name, title: name, format: 'mockup', width: 390, height: 300 }),
    );
  await ctx.patch(made.id, (t) => {
    t.gallery = {
      versions: [
        { id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: cards.map((card) => card.id) },
      ],
      current: 'v1',
      publications: {},
      recoveries: {},
      warning: null,
    };
  });
  return { made, cards };
}

test.describe('popup modes and loading', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('mode follows selection and resets on reopening; Retry loads a failed first response', async ({ page }) => {
    const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
    let fail = true;
    await page.route(`**/mockups/${cards[0].id}/download`, (route) => (fail ? route.fulfill({ status: 503 }) : route.continue()));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const dialog = page.locator('.mo-dialog'),
      move = dialog.getByRole('button', { name: 'Move', exact: true });
    await expect(dialog.locator('.mp-message')).toContainText('Mockup unavailable. Please try again.');
    fail = false;
    await dialog.getByRole('button', { name: 'Retry' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
    await move.click();
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    await expect(dialog.getByRole('button', { name: 'Use it' })).toHaveAttribute('aria-pressed', 'true');
  });

  test(
    'Use it gives picture gestures to the frame and Move pans; empty canvas and zoom work',
    { tag: '@firefox' },
    async ({ page, browserName }) => {
      const { made } = await popupFixture(page, '<h1>First screen</h1>');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
      const dialog = page.locator('.mo-dialog'),
        vp = dialog.locator('.picture-viewport'),
        frame = dialog.locator('iframe');
      await expect(frame).toHaveAttribute('tabindex', '0');
      const state = () => vp.evaluate((node) => [node.dataset.tx, node.dataset.ty, node.dataset.zoom]);
      const drag = async (x, y) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 40, y + 25);
        await page.mouse.up();
      };
      let rect = await frame.boundingBox(),
        before = await state();
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page);
        const x = rect.x + rect.width - 60,
          y = rect.y + rect.height - 60;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 40, y: y + 25, buttons: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + 40, y: y + 25, button: 'left', clickCount: 1 });
        await cdp.detach();
      } else await drag(rect.x + rect.width - 60, rect.y + rect.height - 60);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.wheel(0, 80);
      expect(await state()).toEqual(before);
      const box = await vp.boundingBox();
      await drag(box.x + 10, box.y + 10);
      expect(await state()).not.toEqual(before);
      await dialog.getByRole('button', { name: 'Zoom in' }).click();
      const zoomed = await state();
      expect(zoomed[2]).not.toBe(before[2]);
      await dialog.getByRole('button', { name: 'Move', exact: true }).click();
      before = await state();
      rect = await frame.boundingBox();
      await drag(rect.x + rect.width - 60, rect.y + rect.height - 60);
      expect(await state()).not.toEqual(before);
      before = await state();
      await page.mouse.wheel(0, 80);
      await expect.poll(async () => (await state())[1], { intervals: [50], timeout: 5000 }).not.toBe(before[1]);
      await dialog.getByRole('button', { name: 'Zoom in' }).click();
      expect((await state())[2]).not.toBe(before[2]);
    },
  );

  test('Tab reaches the frame only in Use it and wraps both ways', { tag: '@firefox' }, async ({ page }) => {
    const { made } = await popupFixture(page, '<button>Inside</button>');
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const dialog = page.locator('.mo-dialog'),
      viewport = dialog.locator('.picture-viewport'),
      frame = dialog.locator('iframe');
    await expect(frame).toHaveAttribute('tabindex', '0');
    await viewport.focus();
    await page.keyboard.press('Tab');
    await expect(frame).toBeFocused();
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(frame).toHaveAttribute('tabindex', '-1');
    await viewport.focus();
    await page.keyboard.press('Tab');
    await expect(frame).not.toBeFocused();
    await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
  });

  test('popup draws hostile HTML without external requests or script execution', { tag: '@firefox' }, async ({ page }) => {
    const { made } = await popupFixture(
      page,
      '<!doctype html><meta http-equiv="refresh" content="0;url=https://outside.invalid/refresh"><script>parent.postMessage("ran", "*")</script><img src="https://outside.invalid/image"><h1>Safe original</h1>',
    );
    const outside = [];
    await page.route('https://outside.invalid/**', (route) => {
      outside.push(route.request().url());
      return route.abort();
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.evaluate(() =>
      addEventListener('message', (event) => {
        if (event.data === 'ran') document.body.dataset.ran = 'yes';
      }),
    );
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Safe original')).toBeVisible();
    await expect(page.locator('.mo-dialog iframe')).toHaveAttribute('sandbox', '');
    await page.evaluate(async () => {
      await (await fetch(location.href, { cache: 'no-store' })).text();
    });
    expect(outside).toEqual([]);
    await expect(page.locator('body')).not.toHaveAttribute('data-ran', 'yes');
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Safe original')).toBeVisible();
  });
});

test('offered views update the switch and keep the toolbar ordered at each width', async ({ page }) => {
  const { made } = await popupFixture(page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await page.evaluate(() => {
    const current = document.querySelector('.mo-views');
    const controller = window.WCMockupViews.create(
      () => {},
      (id) => {
        document.body.dataset.view = id;
      },
    );
    controller.setOffered([
      { id: 'one', label: 'One screen' },
      { id: 'all', label: 'All screens' },
      { id: 'split', label: 'Built vs mockup' },
    ]);
    current.replaceWith(controller.views);
    document.querySelector('.mo-name').textContent =
      'A very long screen name that must fit beside the view switch without overlapping anything';
    window.testViews = controller;
  });
  const dialog = page.locator('.mo-dialog');
  const views = dialog.locator('.mo-views');
  await views.getByRole('button', { name: 'All screens' }).click();
  await expect(views.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(views.getByRole('button', { name: 'All screens' })).toBeFocused();
  await expect(page.locator('body')).toHaveAttribute('data-view', 'all');
  const originalButton = await views.getByRole('button', { name: 'All screens' }).elementHandle();
  await page.evaluate(() => window.testViews.setOffered([
    { id: 'one', label: 'One screen' },
    { id: 'all', label: 'All screens' },
    { id: 'split', label: 'Built vs mockup' },
  ]));
  await expect(views.getByRole('button', { name: 'All screens' })).toBeFocused();
  expect(await views.getByRole('button', { name: 'All screens' }).evaluate((node, old) => node === old, originalButton)).toBe(true);
  await page.evaluate(() => window.testViews.setOffered([
    { id: 'one', label: 'One screen' },
    { id: 'all', label: 'All screens' },
  ]));
  await expect(views.getByRole('button', { name: 'All screens' })).toBeFocused();
  await page.evaluate(() => window.testViews.setOffered([
    { id: 'one', label: 'One screen' },
    { id: 'all', label: 'All screens' },
    { id: 'split', label: 'Built vs mockup' },
  ]));
  await page.evaluate(() => window.testViews.setView('split'));
  await expect(views.getByRole('button', { name: 'Built vs mockup' })).toHaveAttribute('aria-pressed', 'true');
  for (const width of [1440, 1100, 600, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 1100 ? 800 : 900 });
    const boxes = await dialog.locator('.mo-tool').evaluate((tool) => {
      const rect = (selector) => {
        const r = (selector === '.mo-tool' ? tool : tool.querySelector(selector)).getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
      };
      return {
        tool: rect('.mo-tool'),
        views: rect('.mo-views'),
        zoom: rect('.mo-zoom'),
        modes: rect('.mo-modes'),
        spot: rect('.mo-spot-host'),
        name: rect(innerWidth <= 599 ? '.mo-picker' : '.mo-name'),
      };
    });
    for (const box of [boxes.views, boxes.zoom, boxes.modes, boxes.spot, boxes.name]) {
      expect(box.x).toBeGreaterThanOrEqual(boxes.tool.x);
      expect(box.right).toBeLessThanOrEqual(boxes.tool.right);
    }
    if (width === 390) {
      expect(boxes.views.bottom).toBeLessThanOrEqual(boxes.name.y);
      expect(boxes.name.bottom).toBeLessThanOrEqual(boxes.modes.y);
    } else if (width <= 1100) {
      expect(boxes.views.bottom).toBeLessThanOrEqual(boxes.zoom.y);
      expect(boxes.name.y).toBeGreaterThanOrEqual(boxes.views.y);
      expect(boxes.name.bottom).toBeLessThanOrEqual(boxes.views.bottom);
    }
    if (width === 1440) {
      expect(boxes.views.right).toBeLessThanOrEqual(boxes.zoom.x);
      expect(boxes.views.y).toBe(boxes.zoom.y);
    }
    if (width > 599) {
      expect(boxes.name.right).toBeLessThanOrEqual(boxes.views.x);
      expect(boxes.name.bottom).toBeLessThanOrEqual(boxes.views.bottom);
      expect(boxes.zoom.right).toBeLessThanOrEqual(boxes.modes.x);
    }
    expect(boxes.modes.right).toBeLessThanOrEqual(boxes.spot.x);
  }
  await page.setViewportSize({ width: 1100, height: 800 });
  await dialog.locator('.mo-name').evaluate((node) => { node.textContent = 'Short'; });
  const shortWidth = await dialog.locator('.mo-name').evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return node.getBoundingClientRect().width - range.getBoundingClientRect().width;
  });
  expect(shortWidth).toBeLessThanOrEqual(13);
  await page.evaluate(() => window.testViews.setOffered([{ id: 'one', label: 'One screen' }]));
  await expect(views).toBeHidden();
  expect(await page.evaluate(() => window.testViews.view())).toBe('one');
});

test('a held original cannot replace a screen selected while it loads', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  let release;
  let started;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const requested = new Promise((resolve) => {
    started = resolve;
  });
  await page.route(`**/mockups/${cards[0].id}/download`, async (route) => {
    started();
    await held;
    await route.continue();
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    await requested;
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    const completed = page.waitForResponse((response) => response.url().includes('/mockups/' + cards[0].id + '/download'));
    release();
    await completed;
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    await expect(dialog.locator('.mo-name')).toHaveText('two');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('rail and phone picker preserve the selected interaction mode', async ({ page }) => {
  const { made } = await popupFixture(page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
  const dialog = page.locator('.mo-dialog');
  const move = dialog.getByRole('button', { name: 'Move', exact: true });
  await move.click();
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('button', { name: 'Choose a screen' }).click();
  await dialog.locator('.mo-rail .mg-item').first().click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await expect(move).toHaveAttribute('aria-pressed', 'true');
});

test('an unavailable original keeps its draft without an interactive hint', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  let gone = false;
  await page.route(`**/mockups/${cards[0].id}/download`, (route) => (gone ? route.fulfill({ status: 404 }) : route.continue()));
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const dialog = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
    await dialog.getByRole('button', { name: 'Comment on a spot' }).click();
    await dialog.locator('.picture-viewport').click();
    await dialog.locator('.spot-text').fill('Keep this draft');
    await dialog.getByRole('button', { name: 'Next ›' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    gone = true;
    await dialog.getByRole('button', { name: '‹ Prev' }).click();
    await expect(dialog.locator('.mp-ghost')).toBeVisible();
    await expect(dialog.locator('.spot-text')).toHaveValue('Keep this draft');
    await expect(dialog.locator('.spot-text')).toHaveAttribute('readonly', '');
    await dialog.locator('.spot-box').getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog.locator('.picture-hint')).not.toContainText('Use links and simple controls');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('header opens the set and picture opens one screen', async ({ page }) => {
  const { made } = await popupFixture(page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const opener = page.getByRole('button', { name: 'Mockups', exact: false }).first();
  await opener.click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(2);
  await expect(dialog.locator('.mockup-board-frame:not([hidden])')).toHaveCount(2);
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'two');
  await dialog.locator('.mo-rail .mg-item').first().click();
  await dialog.locator('.mockup-board-frame').first().evaluate((frame) => { frame.dataset.kept = 'yes'; });
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  const transform = await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'one', title: 'Poll marker for the canvas', format: 'mockup', width: 390, height: 300 });
  await expect(page.locator('.gallery')).toContainText('Earlier mockups', { timeout: 20000 });
  await expect(dialog.locator('.mockup-board-frame').first()).toHaveAttribute('data-kept', 'yes');
  expect(await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
  await dialog.getByRole('button', { name: 'Open screen two' }).click();
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'One screen' })).toBeFocused();
  await expect(dialog.locator('.mockup-board')).toHaveCount(0);
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#mockups`);
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
});

test('switching views retains a draft and files follow the selected screen', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
  const dialog = page.locator('.mo-dialog');
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await dialog.getByRole('button', { name: 'Comment on a spot' }).click();
  await dialog.locator('.picture-viewport').click();
  await dialog.locator('.spot-text').fill('Draft across views');
  await dialog.getByRole('button', { name: 'All screens' }).click();
  await expect(dialog.getByRole('button', { name: 'Comment on a spot' })).toHaveCount(0);
  await dialog.locator('.mo-rail .mg-item').last().click();
  await dialog.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(dialog.getByRole('link', { name: 'Download HTML' })).toHaveAttribute('href', new RegExp(cards[1].id));
  const html = page.waitForEvent('download');
  await dialog.getByRole('link', { name: 'Download HTML' }).click();
  expect((await html).suggestedFilename()).toBe('two.html');
  const png = page.waitForEvent('download');
  const pngSource = page.waitForRequest((request) => request.url().includes(`/mockups/${cards[1].id}/html`));
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  await pngSource;
  expect((await png).suggestedFilename()).toBe('two.png');
  await dialog.locator('.mo-rail .mg-item').first().click();
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await expect(dialog.locator('.spot-text')).toHaveValue('Draft across views');
});

test('a poll retains the selected withdrawn screen in All screens', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-board-frame:not([hidden])')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  const transform = await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
  await ctx.patch(made.id, (thread) => {
    thread.cards.find((card) => card.id === cards[0].id).retracted_at = new Date().toISOString();
    thread.gallery.versions[0].members = [cards[1].id];
  });
  await expect(dialog.locator('.mockup-board-tile').first()).toContainText('This screen is no longer available', { timeout: 20000 });
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(2);
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveCount(1);
  expect(await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
  await dialog.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(dialog.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
});

test('phone All screens heading names the set', async ({ page }) => {
  const { made } = await popupFixture(page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mo-title')).toHaveText('2 screens · V1');
  await expect(dialog.getByRole('button', { name: 'Choose a screen' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '‹ Prev' })).toBeHidden();
  for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await dialog.getByRole('button', { name: 'Choose a screen' }).click();
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect.poll(() => dialog.locator('.mockup-board-tile').last().evaluate((tile) => {
    const p = tile.getBoundingClientRect(), v = tile.closest('.picture-viewport').getBoundingClientRect();
    return p.right > v.left && p.left < v.right && p.bottom > v.top && p.top < v.bottom;
  }), { intervals: [50] }).toBe(true);
});

test.describe('All screens late downloads', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a retracted screen cannot be restored by its held download', async ({ page }) => {
    const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let requested = false, finished = false;
    await page.route(`**/mockups/${cards[1].id}/download`, async (route) => {
      const response = await route.fetch();
      requested = true;
      await gate;
      await route.fulfill({ response });
      finished = true;
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.evaluate(() => {
      const load = window.WCMockupHtml.load;
      window.finishedBoardLoads = 0;
      window.WCMockupHtml.load = async (...args) => {
        const result = await load(...args);
        window.finishedBoardLoads++;
        return result;
      };
    });
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await expect.poll(() => requested, { intervals: [50] }).toBe(true);
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    const transform = await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
    await ctx.patch(made.id, (thread) => { thread.cards.find((card) => card.id === cards[1].id).retracted_at = new Date().toISOString(); });
    await expect(dialog.locator('.mockup-board-tile').last()).toContainText('This screen is no longer available', { timeout: 20000 });
    const response = page.waitForResponse((item) => item.url().includes(`/mockups/${cards[1].id}/download`));
    release();
    await response;
    await expect.poll(() => finished, { intervals: [50] }).toBe(true);
    await expect.poll(() => page.evaluate(() => window.finishedBoardLoads), { intervals: [50] }).toBe(2);
    await expect(dialog.locator('.mockup-board-frame').last()).not.toHaveAttribute('srcdoc');
    await expect(dialog.locator('.mockup-board-tile').last()).toContainText('This screen is no longer available');
    await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
    expect(await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
  });
});

test('a set shrinking to one switches to its remaining screen', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'All screens' }).focus();
  await ctx.patch(made.id, (thread) => { thread.gallery.versions[0].members = [cards[0].id]; });
  await expect(dialog.locator('.mo-views')).toBeHidden({ timeout: 20000 });
  await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeFocused();
  await expect(dialog.locator('.mockup-board')).toHaveCount(0);
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
});

test('version history keeps All screens only when the version offers it', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  await ctx.patch(made.id, (thread) => {
    const current = thread.gallery.versions[0];
    thread.gallery.versions = [{ ...current, id: 'old', result_id: 'old', members: [cards[0].id] }, current];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Version history' }).click();
  await dialog.locator('.mo-history-item[data-version="old"]').click();
  await expect(dialog.locator('.mo-views')).toBeHidden();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await dialog.locator('.mo-return').click();
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
});

test('capture eight mixed screens in both views', async ({ page }, testInfo) => {
  test.skip(!process.env.T7_SHOTS || testInfo.project.name !== 'chromium', 'Comparison captures are opt-in');
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  const sizes = [[1200, 680], [390, 844], [1200, 800], [390, 700], [900, 600], [390, 900], [1200, 720], [400, 800]];
  const worktree = path.join(ctx.state, 'popup-fixture');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  for (let i = 2; i < sizes.length; i++) {
    await fs.writeFile(path.join(dir, `extra${i}.html`), `<body style="background:#fbf4e8;color:#2f5d50;font:24px sans-serif"><h1>Screen ${i}</h1><p>Explore the trail</p></body>`);
    cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: `extra${i}`, title: `Screen ${i}`, format: 'mockup', width: sizes[i][0], height: sizes[i][1] }));
  }
  await ctx.patch(made.id, (thread) => {
    thread.gallery.versions[0].members = cards.map((card) => card.id);
    cards.slice(0, 2).forEach((card, i) => Object.assign(thread.cards.find((item) => item.id === card.id), { width: sizes[i][0], height: sizes[i][1] }));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(8);
  await expect(dialog.locator('.mockup-board-frame:not([hidden])')).toHaveCount(8);
  const theme = (mode) => page.evaluate((value) => {
    const token = window.wcTheme.acquire();
    window.wcTheme.preview(token, { mode: value, preset: 'default', accent: null, custom: [], revision: 999 });
  }, mode);
  await theme('dark');
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'all-dark.png') });
  await theme('light');
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'all-light.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog.locator('.mo-title')).toHaveText('8 screens · V1');
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'all-phone.png') });
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'one-phone.png') });
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'one-1100.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await theme('dark');
  await page.screenshot({ path: path.join(process.env.T7_SHOTS, 'one-dark.png') });
});

test('a Files screen carries the newest gallery version containing it', async ({ page }) => {
  const { made, cards } = await popupFixture(page, '<h1>First screen</h1>');
  await ctx.patch(made.id, (thread) => {
    const current = thread.gallery.versions[0];
    thread.gallery.versions = [{ ...current, id: 'old', result_id: 'old' }, { ...current, members: [cards[1].id] }];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#files').getByRole('link', { name: 'one', exact: true }).click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mg-item')).toHaveCount(2);
  await expect(dialog.locator('.mg-item').first()).toHaveAttribute('aria-current', 'true');
  await expect(dialog.locator('.mo-title')).toContainText('Version 1');
});

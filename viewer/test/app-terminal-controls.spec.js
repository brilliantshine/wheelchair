'use strict';

// Displayed terminal frame metadata, action-specific key binding, scrollback/wrap/resize
// visibility, dynamic same-prompt selection, and persistent guidance on terminal.html / TermView.
const { test, expect } = require('@playwright/test');
const { closeViews, openPage, setupViews } = require('./helpers/app-views-setup.js');

let context;
test.beforeAll(async () => { context = await setupViews(); });
test.afterAll(async () => { await closeViews(context); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

test('pending unpainted newer frame keeps displayed permission_prompt and never sends both metadata objects', async ({ page }) => {
  let paneCalls = 0;
  let releaseSecondPane;
  const secondPaneGate = new Promise((resolve) => { releaseSecondPane = resolve; });
  const keyPayloads = [];

  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-t1-lead/pane*', async (route) => {
    paneCalls++;
    if (paneCalls === 1) {
      await route.fulfill({
        json: {
          pane: 'Allow tool? [Allow]\n',
          permission_prompt: { id: 'prompt-1', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
          interrupt: { pane_generation: 1, turn_id: 'turn-1' },
        },
      });
      return;
    }
    await secondPaneGate;
    await route.fulfill({
      json: {
        pane: 'Next prompt? [Deny]\n',
        permission_prompt: { id: 'prompt-2', action: 'Deny', action_visible: true, action_line: 0, pane_generation: 2 },
        interrupt: { pane_generation: 2, turn_id: 'turn-2' },
      },
    });
  });
  await page.route('**/api/sessions/wc-t1-lead/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, compacting: false, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?name=wc-t1-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing' })).toBeVisible();

  await expect.poll(() => paneCalls).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => {
    window.termView._onDataForTest('\r');
    window.termView._onDataForTest('\x1b');
    window.termView._onDataForTest('\t');
    window.termView._onDataForTest('\x1b[B'); // Down safe navigation
    window.termView._onDataForTest('a');
  });
  await expect.poll(() => keyPayloads.length).toBe(5);
  expect(keyPayloads[0]).toEqual({
    keys: 'Enter',
    permission_prompt: { id: 'prompt-1', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
  });
  expect(keyPayloads[1]).toEqual({
    keys: 'Escape',
    permission_prompt: { id: 'prompt-1', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
  });
  expect(keyPayloads[2]).toEqual({
    keys: 'Tab',
    permission_prompt: { id: 'prompt-1', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
  });
  expect(keyPayloads[3]).toEqual({ keys: 'Down' });
  expect(keyPayloads[4]).toEqual({ keys: 'a' });
  releaseSecondPane();
});

test('old runtime interrupt captures displayed turn_id outside prompt while newer turn is unpainted', async ({ page }) => {
  let paneCalls = 0;
  let releaseSecondPane;
  const secondPaneGate = new Promise((resolve) => { releaseSecondPane = resolve; });
  const keyPayloads = [];

  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-int-lead/pane*', async (route) => {
    paneCalls++;
    if (paneCalls === 1) {
      await route.fulfill({
        json: {
          pane: 'Running turn-1...\n> \n',
          permission_prompt: null,
          interrupt: { pane_generation: 1, turn_id: 'turn-1' },
        },
      });
      return;
    }
    await secondPaneGate;
    await route.fulfill({
      json: {
        pane: 'Running turn-2...\n> \n',
        permission_prompt: null,
        interrupt: { pane_generation: 1, turn_id: 'turn-2' },
      },
    });
  });
  await page.route('**/api/sessions/wc-int-lead/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, kind: 'interrupt' } });
  });

  await openPage(page, context, '/app/terminal?name=wc-int-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();

  await expect.poll(() => paneCalls).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => {
    window.termView._onDataForTest('\x03'); // Ctrl-C
    window.termView._onDataForTest('x');
  });
  await expect.poll(() => keyPayloads.length).toBe(2);
  expect(keyPayloads[0]).toEqual({
    keys: 'C-c',
    interrupt: { pane_generation: 1, turn_id: 'turn-1' },
  });
  expect(keyPayloads[1]).toEqual({ keys: 'x' });
  releaseSecondPane();
});

test('dynamic same-prompt new selection allows safe navigation and binds Enter to updated selection', async ({ page }) => {
  let selection = 'Allow';
  const keyPayloads = [];

  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-dyn-lead/pane*', async (route) => {
    await route.fulfill({
      json: {
        pane: `Allow tool?\n> ${selection}\n`,
        permission_prompt: { id: 'prompt-dyn', action: selection, action_visible: true, action_line: 1, pane_generation: 1 },
      },
    });
  });
  await page.route('**/api/sessions/wc-dyn-lead/keys', async (route) => {
    const body = route.request().postDataJSON();
    keyPayloads.push(body);
    if (body.keys === 'Down') selection = 'Deny';
    await route.fulfill({ json: { ok: true, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?name=wc-dyn-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();

  await page.evaluate(() => window.termView._onDataForTest('\x1b[B')); // Down
  await expect.poll(() => keyPayloads.length).toBe(1);
  expect(keyPayloads[0]).toEqual({ keys: 'Down' });

  await expect.poll(async () => {
    await page.evaluate(() => window.termView._onDataForTest('\r'));
    return keyPayloads.some((p) => p.keys === 'Enter' && p.permission_prompt?.action === 'Deny');
  }).toBe(true);
});

test('refuses permission actions (Enter, Tab, Escape) when action_line becomes offscreen after resize', async ({ page }) => {
  const keyPayloads = [];
  const lines = [
    'Header line 0',
    'Action line: [Allow]',
    ...Array.from({ length: 20 }, (_, i) => `Detail line ${i}`),
  ];
  const pane = lines.join('\n') + '\n';

  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-resize-lead/pane*', (route) => route.fulfill({
    json: {
      pane,
      permission_prompt: { id: 'prompt-resize', action: 'Allow', action_visible: true, action_line: 1, pane_generation: 1 },
    },
  }));
  await page.route('**/api/sessions/wc-resize-lead/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1000, height: 800 });
  await openPage(page, context, '/app/terminal?name=wc-resize-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();

  // Shrink viewport height so xterm resizes smaller and scrolls line 1 offscreen above viewportY.
  await page.setViewportSize({ width: 1000, height: 260 });
  await page.waitForTimeout(300);

  for (const seq of ['\r', '\t', '\x1b']) {
    await page.evaluate((k) => window.termView._onDataForTest(k), seq);
  }
  await expect(page.locator('.tv-guidance')).toContainText('Scroll the permission prompt action into view');
  expect(keyPayloads).toHaveLength(0);
});

test('same-text prompt replacement updates metadata once confirmed current and keeps guidance across polls', async ({ page }) => {
  let paneCalls = 0;
  const keyPayloads = [];
  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-t3-lead/pane*', async (route) => {
    paneCalls++;
    const promptId = paneCalls >= 2 ? 'prompt-same-2' : 'prompt-same-1';
    await route.fulfill({
      json: {
        pane: 'Allow tool? [Allow]\n',
        permission_prompt: { id: promptId, action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
      },
    });
  });
  await page.route('**/api/sessions/wc-t3-lead/keys', async (route) => {
    const body = route.request().postDataJSON();
    keyPayloads.push(body);
    if (body.keys === 'BSpace') {
      await route.fulfill({
        status: 409,
        json: { error: 'owned draft', guidance: 'owned_draft_pending' },
      });
      return;
    }
    await route.fulfill({ json: { ok: true, compacting: false, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?name=wc-t3-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();

  await expect.poll(() => paneCalls).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  await page.evaluate(() => window.termView._onDataForTest('\x7f'));
  await expect(page.locator('.tv-guidance')).toContainText('Wait for the queued message to finish sending before editing the terminal draft.');

  const beforePoll = paneCalls;
  await expect.poll(() => paneCalls).toBeGreaterThan(beforePoll);
  await expect(page.locator('.tv-guidance')).toContainText('Wait for the queued message to finish sending before editing the terminal draft.');

  await page.evaluate(() => window.termView._onDataForTest('\r'));
  await expect.poll(() => keyPayloads.length).toBe(2);
  expect(keyPayloads[1].permission_prompt.id).toBe('prompt-same-2');
});


test('Enter on an enrolled terminal draft explains how to send it through chat', async ({ page }) => {
  let paneCalls = 0;
  await page.route('**/api/sessions/wc-draft-lead/pane*', (route) => {
    paneCalls++;
    return route.fulfill({ json: { pane: '› my terminal draft\n' } });
  });
  await page.route('**/api/sessions/wc-draft-lead/keys', (route) => {
    expect(route.request().postDataJSON()).toEqual({ keys: 'Enter' });
    return route.fulfill({
      status: 409,
      json: { error: 'browser_draft_submission_disabled', guidance: 'copy_to_chat_and_clear' },
    });
  });

  await openPage(page, context, '/app/terminal?name=wc-draft-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();
  await page.evaluate(() => window.termView._onDataForTest('\r'));

  const guidance = page.locator('.tv-guidance');
  await expect(guidance).toHaveText('Copy the draft into chat, then clear the terminal composer.');
  const beforePoll = paneCalls;
  await expect.poll(() => paneCalls).toBeGreaterThan(beforePoll);
  await expect(guidance).toHaveText('Copy the draft into chat, then clear the terminal composer.');
});

test('model picker shows scoped Back that sends only Escape with the exact picker identity', async ({ page }) => {
  const keyPayloads = [];
  const picker = { id: 'picker-1', scope: 'model_picker', action: 'Back', action_visible: true, action_line: 1, pane_generation: 3, action_keys: ['Escape'] };

  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-pick-lead/pane*', (route) => route.fulfill({
    json: { pane: 'Approaching rate limits\n  Esc to go back\n', permission_prompt: picker },
  }));
  await page.route('**/api/sessions/wc-pick-lead/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?name=wc-pick-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  await back.click(); // not typing: refused with guidance, nothing sent
  await expect(page.locator('.tv-guidance')).toContainText('Turn on Typing');
  expect(keyPayloads).toEqual([]);

  await page.getByRole('button', { name: 'View only' }).click();
  await back.click();
  await expect.poll(() => keyPayloads.length).toBe(1);
  expect(keyPayloads[0]).toEqual({ keys: 'Escape', permission_prompt: picker });

  await page.evaluate(() => { window.termView._onDataForTest('\r'); window.termView._onDataForTest('\t'); });
  await expect(page.locator('.tv-guidance')).toContainText('only accepts Back');
  await page.waitForTimeout(200);
  expect(keyPayloads.length).toBe(1);
});

test('Back is absent for ordinary permission prompts and for a picker without a Back action; later frames refuse stale identity', async ({ page }) => {
  let frame = 0;
  const keyPayloads = [];
  const frames = [
    { pane: 'Allow tool?\n', permission_prompt: { id: 'p', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 } },
    { pane: 'Approaching rate limits\n', permission_prompt: { id: 'picker-x', scope: 'model_picker', action: null, action_visible: false, pane_generation: 1 } },
    { pane: 'Approaching rate limits\n  Esc to go back\n', permission_prompt: { id: 'picker-2', scope: 'model_picker', action: 'Back', action_visible: true, action_line: 1, pane_generation: 2, action_keys: ['Escape'] } },
  ];
  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route('**/api/sessions/wc-pick2-lead/pane*', (route) => route.fulfill({ json: frames[Math.min(frame, frames.length - 1)] }));
  await page.route('**/api/sessions/wc-pick2-lead/keys', async (route) => {
    const body = route.request().postDataJSON();
    keyPayloads.push(body);
    // The machine refuses a payload whose identity no longer matches the live picker.
    const stale = body.permission_prompt?.id !== 'picker-2';
    await route.fulfill({ status: stale ? 409 : 200, json: stale ? { error: 'prompt changed', guidance: 'The picker changed. Look again before choosing Back.' } : { ok: true, no_turn_change: true } });
  });
  await openPage(page, context, '/app/terminal?name=wc-pick2-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeHidden();
  frame = 1;
  await page.waitForTimeout(1500);
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeHidden();
  frame = 2;
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View only' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => keyPayloads.length).toBe(1);
  expect(keyPayloads[0].permission_prompt.id).toBe('picker-2');
});

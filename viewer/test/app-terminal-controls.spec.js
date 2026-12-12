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

// The machine's picker snapshot: scope, label Back, action cancel, and the exact epoch, row and generation.
const pickerPrompt = (extra = {}) => ({
  id: 'picker-1', scope: 'model_picker', label: 'Back', action: 'cancel', action_visible: true,
  action_row: 1, epoch: 4, pane_generation: 3, ...extra,
});
const PICKER_PANE = 'Approaching rate limits\n  Esc to go back\n';

async function routeTerminal(page, name, { frame, onKeys }) {
  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [], machines: [] } }));
  await page.route('**/api/threads?view=list', (route) => route.fulfill({ json: { threads: [] } }));
  await page.route(`**/api/sessions/${name}/pane*`, (route) => route.fulfill({ json: frame() }));
  await page.route(`**/api/sessions/${name}/keys`, async (route) => {
    const body = route.request().postDataJSON();
    const out = await onKeys(body);
    await route.fulfill({ status: out.status || 200, json: out.json });
  });
}

test('model picker shows scoped Back that sends only Escape with the exact picker identity', async ({ page }) => {
  const keyPayloads = [];
  const history = Array.from({ length: 40 }, (_, row) => `Earlier terminal output ${row + 1}\n`);
  const picker = pickerPrompt({ action_line: history.length + 1 });
  await routeTerminal(page, 'wc-pick-lead', {
    frame: () => ({ pane: history.join('') + PICKER_PANE, permission_prompt: picker }),
    onKeys: (body) => { keyPayloads.push(body); return { json: { ok: true, no_turn_change: true } }; },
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
  // The history row determines visibility. Escape retains the live pane row for validation.
  expect(keyPayloads[0].keys).toBe('Escape');
  expect(keyPayloads[0].permission_prompt).toMatchObject({
    id: 'picker-1', scope: 'model_picker', action: 'cancel', action_row: 1,
    action_line: history.length + 1, epoch: 4, pane_generation: 3,
  });
  expect(keyPayloads[0].interrupt).toBeUndefined();

  // Typed Enter or Tab never reaches the picker; only Escape can.
  await page.evaluate(() => { window.termView._onDataForTest('\r'); window.termView._onDataForTest('\t'); window.termView._onDataForTest('y'); });
  await expect(page.locator('.tv-guidance')).toContainText('only accepts Back');
  await page.waitForTimeout(200);
  expect(keyPayloads.length).toBe(1);

  // A typed Escape takes the same scoped path as the button.
  await page.evaluate(() => window.termView._onDataForTest('\x1b'));
  await expect.poll(() => keyPayloads.length).toBe(2);
  expect(keyPayloads[1].permission_prompt.action).toBe('cancel');
  expect(keyPayloads[1].permission_prompt.epoch).toBe(4);
});

test('Back is absent for permission prompts and for pickers without the labeled action; an offscreen Back explains how to see it', async ({ page }) => {
  const valid = { pane: PICKER_PANE, permission_prompt: pickerPrompt() };
  let current = valid;
  const keyPayloads = [];
  await routeTerminal(page, 'wc-pick2-lead', {
    frame: () => current,
    onKeys: (body) => { keyPayloads.push(body); return { json: { ok: true, no_turn_change: true } }; },
  });
  await openPage(page, context, '/app/terminal?name=wc-pick2-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  await page.getByRole('button', { name: 'View only' }).click();

  const unusable = [
    { pane: 'Allow tool?\n', permission_prompt: { id: 'p', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 } },
    { pane: PICKER_PANE, permission_prompt: pickerPrompt({ label: undefined }) },
    { pane: PICKER_PANE, permission_prompt: pickerPrompt({ action: 'approve_once' }) },
    { pane: PICKER_PANE, permission_prompt: pickerPrompt({ epoch: undefined }) },
  ];
  for (const frame of unusable) {
    current = valid;
    await expect(back).toBeVisible();
    current = frame; // visible -> hidden, so the check below cannot pass on a frame that never arrived
    await expect(back).toBeHidden();
  }
  // A picker without a usable Back accepts no key at all.
  current = unusable[1];
  await expect(back).toBeHidden();
  await page.evaluate(() => window.termView._onDataForTest('\x1b'));
  await expect(page.locator('.tv-guidance')).toContainText('Back is not available');
  expect(keyPayloads).toEqual([]);

  // The labeled Back whose row the machine reports as not visible: explain how to see it, send nothing.
  current = { pane: PICKER_PANE, permission_prompt: pickerPrompt({ action_visible: false }) };
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.locator('.tv-guidance')).toContainText('Back line of the model picker is not in view');
  await expect(page.locator('.tv-guidance')).not.toContainText(/permission/i);
  await page.waitForTimeout(200);
  expect(keyPayloads).toEqual([]);
});

test('Back sent from a displayed picker that has since changed is refused by the machine and the guidance shows', async ({ page }) => {
  const keyPayloads = [];
  // The page keeps showing picker epoch 4 while the live picker has moved on to epoch 5, row 2, generation 4.
  const live = { epoch: 5, action_row: 2, pane_generation: 4 };
  await routeTerminal(page, 'wc-pick3-lead', {
    frame: () => ({ pane: PICKER_PANE, permission_prompt: pickerPrompt() }),
    onKeys: (body) => {
      keyPayloads.push(body);
      const sent = body.permission_prompt || {};
      const stale = sent.epoch !== live.epoch || sent.action_row !== live.action_row || sent.pane_generation !== live.pane_generation;
      return stale
        ? { status: 409, json: { refused: true, no_effect: true, reason: 'prompt_epoch_mismatch', guidance: 'The picker changed. Look again before choosing Back.' } }
        : { json: { ok: true, no_turn_change: true } };
    },
  });
  await openPage(page, context, '/app/terminal?name=wc-pick3-lead');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => keyPayloads.length).toBe(1);
  expect(keyPayloads[0].permission_prompt).toMatchObject({ action: 'cancel', epoch: 4, action_row: 1, pane_generation: 3 });
  await expect(page.locator('.tv-guidance')).toContainText('The picker changed');
});

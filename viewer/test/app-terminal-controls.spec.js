'use strict';

// Legacy account sign-in frame metadata, action-specific key binding, scrollback/wrap/resize
// visibility, dynamic same-prompt selection, and persistent guidance on terminal.html / TermView.
const { test, expect } = require('@playwright/test');
const { performance } = require('node:perf_hooks');
const fs = require('node:fs/promises');
const { terminalMachine } = require('./helpers/app-terminal-machine.js');
const { closeViews, openPage, setupTerminal, setupViews } = require('./helpers/app-views-setup.js');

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
  await page.route('**/api/accounts/wc-t1-lead/signin/hub/pane*', async (route) => {
    paneCalls++;
    if (paneCalls === 1) {
      await route.fulfill({
        json: {
          text: 'Allow tool? [Allow]\n',
          permission_prompt: { id: 'prompt-1', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
          interrupt: { pane_generation: 1, turn_id: 'turn-1' },
        },
      });
      return;
    }
    await secondPaneGate;
    await route.fulfill({
      json: {
        text: 'Next prompt? [Deny]\n',
        permission_prompt: { id: 'prompt-2', action: 'Deny', action_visible: true, action_line: 0, pane_generation: 2 },
        interrupt: { pane_generation: 2, turn_id: 'turn-2' },
      },
    });
  });
  await page.route('**/api/accounts/wc-t1-lead/signin/hub/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, compacting: false, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?login=wc-t1-lead&machine=hub');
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
  await page.route('**/api/accounts/wc-int-lead/signin/hub/pane*', async (route) => {
    paneCalls++;
    if (paneCalls === 1) {
      await route.fulfill({
        json: {
          text: 'Running turn-1...\n> \n',
          permission_prompt: null,
          interrupt: { pane_generation: 1, turn_id: 'turn-1' },
        },
      });
      return;
    }
    await secondPaneGate;
    await route.fulfill({
      json: {
        text: 'Running turn-2...\n> \n',
        permission_prompt: null,
        interrupt: { pane_generation: 1, turn_id: 'turn-2' },
      },
    });
  });
  await page.route('**/api/accounts/wc-int-lead/signin/hub/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, kind: 'interrupt' } });
  });

  await openPage(page, context, '/app/terminal?login=wc-int-lead&machine=hub');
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
  await page.route('**/api/accounts/wc-dyn-lead/signin/hub/pane*', async (route) => {
    await route.fulfill({
      json: {
        text: `Allow tool?\n> ${selection}\n`,
        permission_prompt: { id: 'prompt-dyn', action: selection, action_visible: true, action_line: 1, pane_generation: 1 },
      },
    });
  });
  await page.route('**/api/accounts/wc-dyn-lead/signin/hub/keys', async (route) => {
    const body = route.request().postDataJSON();
    keyPayloads.push(body);
    if (body.keys === 'Down') selection = 'Deny';
    await route.fulfill({ json: { ok: true, no_turn_change: true } });
  });

  await openPage(page, context, '/app/terminal?login=wc-dyn-lead&machine=hub');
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
  await page.route('**/api/accounts/wc-resize-lead/signin/hub/pane*', (route) => route.fulfill({
    json: {
      text: pane,
      permission_prompt: { id: 'prompt-resize', action: 'Allow', action_visible: true, action_line: 1, pane_generation: 1 },
    },
  }));
  await page.route('**/api/accounts/wc-resize-lead/signin/hub/keys', async (route) => {
    keyPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1000, height: 800 });
  await openPage(page, context, '/app/terminal?login=wc-resize-lead&machine=hub');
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
  await page.route('**/api/accounts/wc-t3-lead/signin/hub/pane*', async (route) => {
    paneCalls++;
    const promptId = paneCalls >= 2 ? 'prompt-same-2' : 'prompt-same-1';
    await route.fulfill({
      json: {
        text: 'Allow tool? [Allow]\n',
        permission_prompt: { id: promptId, action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 },
      },
    });
  });
  await page.route('**/api/accounts/wc-t3-lead/signin/hub/keys', async (route) => {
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

  await openPage(page, context, '/app/terminal?login=wc-t3-lead&machine=hub');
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
  await page.route('**/api/accounts/wc-draft-lead/signin/hub/pane*', (route) => {
    paneCalls++;
    return route.fulfill({ json: { text: '› my terminal draft\n' } });
  });
  await page.route('**/api/accounts/wc-draft-lead/signin/hub/keys', (route) => {
    expect(route.request().postDataJSON()).toEqual({ keys: 'Enter' });
    return route.fulfill({
      status: 409,
      json: { error: 'browser_draft_submission_disabled', guidance: 'copy_to_chat_and_clear' },
    });
  });

  await openPage(page, context, '/app/terminal?login=wc-draft-lead&machine=hub');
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
  await page.route(`**/api/accounts/${name}/signin/hub/pane*`, (route) => route.fulfill({ json: frame() }));
  await page.route(`**/api/accounts/${name}/signin/hub/keys`, async (route) => {
    const body = route.request().postDataJSON();
    const out = await onKeys(body);
    await route.fulfill({ status: out.status || 200, json: out.json });
  });
}

test('model picker shows scoped Back that sends only Escape with the exact picker identity', async ({ page }) => {
  const keyPayloads = [];
  let releaseBack;
  const backGate = new Promise(resolve => { releaseBack = resolve; });
  const history = Array.from({ length: 40 }, (_, row) => `Earlier terminal output ${row + 1}\n`);
  const picker = pickerPrompt({ action_line: history.length + 1 });
  await routeTerminal(page, 'wc-pick-lead', {
    frame: () => ({ text: history.join('') + PICKER_PANE, permission_prompt: picker }),
    onKeys: async (body) => { keyPayloads.push(body); if (keyPayloads.length === 1) await backGate; return { json: { ok: true, no_turn_change: true } }; },
  });

  await openPage(page, context, '/app/terminal?login=wc-pick-lead&machine=hub');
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
  releaseBack();
  await page.waitForTimeout(200);
  await expect(page.locator('.tv-guidance')).toContainText('only accepts Back');
  expect(keyPayloads.length).toBe(1);

  // A typed Escape takes the same scoped path as the button.
  await page.evaluate(() => window.termView._onDataForTest('\x1b'));
  await expect.poll(() => keyPayloads.length).toBe(2);
  expect(keyPayloads[1].permission_prompt.action).toBe('cancel');
  expect(keyPayloads[1].permission_prompt.epoch).toBe(4);
});

test('Back is absent for permission prompts and for pickers without the labeled action; an offscreen Back explains how to see it', async ({ page }) => {
  const valid = { text: PICKER_PANE, permission_prompt: pickerPrompt() };
  let current = valid;
  const keyPayloads = [];
  await routeTerminal(page, 'wc-pick2-lead', {
    frame: () => current,
    onKeys: (body) => { keyPayloads.push(body); return { json: { ok: true, no_turn_change: true } }; },
  });
  await openPage(page, context, '/app/terminal?login=wc-pick2-lead&machine=hub');
  await expect(page.locator('#term-status')).toHaveText('live');
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  await page.getByRole('button', { name: 'View only' }).click();

  const unusable = [
    { text: 'Allow tool?\n', permission_prompt: { id: 'p', action: 'Allow', action_visible: true, action_line: 0, pane_generation: 1 } },
    { text: PICKER_PANE, permission_prompt: pickerPrompt({ label: undefined }) },
    { text: PICKER_PANE, permission_prompt: pickerPrompt({ action: 'approve_once' }) },
    { text: PICKER_PANE, permission_prompt: pickerPrompt({ epoch: undefined }) },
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
  current = { text: PICKER_PANE, permission_prompt: pickerPrompt({ action_visible: false }) };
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
    frame: () => ({ text: PICKER_PANE, permission_prompt: pickerPrompt() }),
    onKeys: (body) => {
      keyPayloads.push(body);
      const sent = body.permission_prompt || {};
      const stale = sent.epoch !== live.epoch || sent.action_row !== live.action_row || sent.pane_generation !== live.pane_generation;
      return stale
        ? { status: 409, json: { refused: true, no_effect: true, reason: 'prompt_epoch_mismatch', guidance: 'The picker changed. Look again before choosing Back.' } }
        : { json: { ok: true, no_turn_change: true } };
    },
  });
  await openPage(page, context, '/app/terminal?login=wc-pick3-lead&machine=hub');
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => keyPayloads.length).toBe(1);
  expect(keyPayloads[0].permission_prompt).toMatchObject({ action: 'cancel', epoch: 4, action_row: 1, pane_generation: 3 });
  await expect(page.locator('.tv-guidance')).toContainText('The picker changed');
});


function setupTypingFixture(machine) {
  return setupTerminal({
    cwd: process.env.WC_TYPING_SOURCE,
    version: process.env.WC_TYPING_SOURCE_COMMIT,
    terminal: machine.terminal,
  });
}

const terminalRoute = fixture => `/app/terminal?name=${fixture.name}`;

test('isolated hub terminal burst records machine admission and actual echo', async ({ page }, testInfo) => {
  const baseline = process.env.WC_TYPING_BASELINE === '1';
  const machine = terminalMachine({ firstResponseDelay: 200 });
  const fixture = await setupTypingFixture(machine);
  try {
    await openPage(page, fixture, `/app/terminal?name=${fixture.name}`);
    const rows = page.locator('.xterm-rows');
    await expect(rows).toContainText('fixture ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();

    const start = performance.now();
    await page.evaluate(() => window.termView._onDataForTest('a'));
    await expect.poll(() => machine.writes.length, { intervals: [5] }).toBe(1);
    await page.evaluate(() => window.termView._onDataForTest('bcdefghijklmnopqrst\r'));
    expect(machine.firstReplyAt).toBeUndefined();
    await expect.poll(() => machine.writes.at(-1)?.entries.at(-1)).toEqual({ key: 'Enter' });
    await expect(rows).toContainText('abcdefghijklmnopqrst');
    const visible = performance.now();

    const entries = machine.writes.flatMap(write => write.entries);
    const expected = baseline
      ? Array.from('abcdefghijklmnopqrst', text => ({ text }))
      : [{ text: 'a' }, { text: 'bcdefghijklmnopqrst' }];
    expect(entries).toEqual([...expected, { key: 'Enter' }]);
    expect(machine.writes.length).toBeLessThanOrEqual(baseline ? 21 : 3);
    expect(machine.writes.at(-1).at).toBeGreaterThanOrEqual(machine.firstReplyAt);
    console.log('typing timing', JSON.stringify({
      project: testInfo.project.name, mode: baseline ? 'before' : 'after',
      first_ms: Math.round(machine.writes[0].at - start),
      enter_ms: Math.round(machine.writes.at(-1).at - start),
      requests: machine.writes.length, visible_ms: Math.round(visible - start),
    }));
    if (!baseline && process.env.WC_TYPING_SCREENSHOT && testInfo.project.name === 'chromium') {
      await page.screenshot({ path: process.env.WC_TYPING_SCREENSHOT });
    }
  } finally { await fixture.stop(); }
});

test('chat shows the projected Typing hold and retains transferred text without recovery controls', async ({ page }) => {
  const fixture = await setupTypingFixture(terminalMachine());
  try {
    const stored = JSON.parse(await fs.readFile(fixture.file, 'utf8'));
    const lead = stored.sessions[0];
    const waiting = {
      id: 'waiting', at: new Date().toISOString(), text: 'Ordinary waiting message', source: 'user',
      submit_id: 'untouched-attempt',
      _lead_input: { id: 'untouched-attempt', protocol: 'legacy', state: 'no_effect', typing_refusal: true },
    };
    const uncertain = { ...waiting, id: 'uncertain', text: 'Unresolved delivery', _lead_input: undefined, submit_id: 'uncertain-attempt' };
    const retained = { ...uncertain, id: 'retained', text: 'Original transferred message', submit_id: 'private-submit-proof' };
    lead.queue = [waiting, uncertain];
    stored.queues = { [lead.name]: lead.queue };
    stored._typing_transferred = [{ session: lead.name, entry: retained }];
    lead.delivery_error = { code: 'typing_paused' };
    await fs.writeFile(fixture.file, JSON.stringify(stored));
    await openPage(page, fixture, `/app/thread?id=${fixture.id}`);
    const note = page.locator('#queued-note');
    const original = page.locator('#chat .bubble', { hasText: retained.text });
    const ordinary = page.locator('#chat .bubble', { hasText: waiting.text });
    const unresolved = page.locator('#chat .bubble', { hasText: uncertain.text });
    await expect(note).toContainText('paused while Typing is on');
    await expect(ordinary).toContainText('queued');
    await expect(ordinary).not.toContainText('may already be sent');
    await expect(ordinary.getByRole('button', { name: 'Take back' })).toBeVisible();
    await expect(unresolved).toContainText('may already be sent');
    await expect(unresolved.getByRole('button', { name: 'Take back' })).toHaveCount(0);
    await expect(original).toContainText('may already be sent');
    await expect(original.getByRole('button', { name: /Send now|Take back|Retry delivery/ })).toHaveCount(0);
    await expect(note.getByRole('button', { name: 'Retry delivery' })).toHaveCount(0);

    lead.delivery_error = { code: 'typing_draft' };
    await fs.writeFile(fixture.file, JSON.stringify(stored));
    await expect(note).toContainText('waiting for the terminal draft to be cleared');
    await expect(original).toContainText('may already be sent');
    await ordinary.getByRole('button', { name: 'Take back' }).click();
    await expect(page.locator('#msg')).toHaveValue(waiting.text);
    await expect(ordinary).toHaveCount(0);
    await expect(original).toContainText('may already be sent');
  } finally { await fixture.stop(); }
});

for (const failure of ['HTTP failure', 'lost response']) {
  test(`uncertain send after ${failure} discards queued Enter and rotates before accepting more input`, async ({ page }) => {
    const calls = []; let owner = null; let releaseFailure, releaseRotation;
    const rotationGate = new Promise(resolve => { releaseRotation = resolve; });
    const failed = new Promise(resolve => { releaseFailure = resolve; });
    const state = () => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owner ? 'owned' : 'idle' });
    await page.route('**/api/sessions/wc-fail-lead/pane*', route => route.fulfill({ json: { pane: 'ready', typing: state() } }));
    await page.route('**/api/sessions/wc-fail-lead/typing', async route => {
      const body = route.request().postDataJSON(); calls.push(body);
      if (body.op === 'acquire') owner = body.generation;
      if (body.op === 'batch' && calls.filter(c => c.op === 'batch').length === 1) {
        await failed;
        if (failure === 'HTTP failure') return route.fulfill({ status: 409, json: { error: 'write interrupted' } });
        return route.abort('failed');
      }
      if (body.op === 'rotate') { await rotationGate; owner = body.next_generation; }
      await route.fulfill({ json: { ok: true, typing: state() } });
    });
    await openPage(page, context, '/app/terminal?name=wc-fail-lead');
    await expect(page.locator('.xterm-rows')).toContainText('ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    await page.evaluate(() => window.termView._onDataForTest('a'));
    await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(1);
    await page.evaluate(() => window.termView._onDataForTest('pending\r'));
    releaseFailure();
    await expect.poll(() => calls.some(c => c.op === 'rotate')).toBe(true);
    await expect(page.locator('.tv-guidance')).toContainText('may have reached');
    await page.evaluate(() => window.termView._onDataForTest('discard during rotation\r'));
    releaseRotation();
    await expect.poll(() => owner).toBe(calls.find(c => c.op === 'rotate').next_generation);
    await expect(page.locator('.tv-guidance')).toContainText('Typing is ready again');
    await page.evaluate(() => window.termView._onDataForTest('z'));
    await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(2);
    const batches = calls.filter(c => c.op === 'batch');
    expect(batches.map(c => c.entries)).toEqual([[{ text: 'a' }], [{ text: 'z' }]]);
    expect(batches[1].generation).not.toBe(batches[0].generation);
  });
}

test('a ready single key refreshes actual echo with future background polls held', async ({ page }) => {
  // Hold scheduling, not a snapshot already in flight, so the send-triggered refresh can run.
  await page.addInitScript(() => {
    const original = window.setInterval;
    window.setInterval = function (fn, delay, ...args) {
      if (delay === 1000) return 0;
      return original(fn, delay, ...args);
    };
  });
  const machine = terminalMachine();
  const fixture = await setupTypingFixture(machine);
  try {
    await openPage(page, fixture, terminalRoute(fixture));
    const rows = page.locator('.xterm-rows');
    const paneCalls = () => fixture.hub.calls.filter(call => call.path.endsWith('/pane')).length;
    await expect(rows).toContainText('fixture ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    const capturesBeforeKey = paneCalls();
    const start = performance.now();
    await page.keyboard.insertText('x');
    await expect(rows).toContainText(/fixture ready\s*x/);
    expect(machine.writes.map(write => write.entries)).toEqual([[{ text: 'x' }]]);
    expect(paneCalls()).toBeGreaterThan(capturesBeforeKey);
    console.log('single typing timing', JSON.stringify({
      first_ms: Math.round(machine.writes[0].at - start), visible_ms: Math.round(performance.now() - start),
    }));
  } finally { await fixture.stop(); }
});

test('a second terminal takes control and the first view drops its buffered keys', async ({ page }) => {
  let owner = null, revision = 0; const batches = [];
  const state = (view, generation) => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision, state: !owner ? 'idle' : owner.view === view && owner.generation === generation ? 'owned' : 'busy' });
  await page.context().route('**/api/sessions/wc-tabs-lead/pane*', route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: { pane: 'ready', typing: state(url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) } });
  });
  await page.context().route('**/api/sessions/wc-tabs-lead/typing', async route => {
    const body = route.request().postDataJSON();
    if (body.op === 'acquire') { owner = body; revision++; }
    if (body.op === 'batch') batches.push(body);
    await route.fulfill({ json: { ok: true, typing: state(body.view, body.generation) } });
  });
  const second = await page.context().newPage();
  try {
    await openPage(page, context, '/app/terminal?name=wc-tabs-lead');
    await openPage(second, context, '/app/terminal?name=wc-tabs-lead');
    await expect(page.locator('.xterm-rows')).toContainText('ready');
    await expect(second.locator('.xterm-rows')).toContainText('ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    await second.getByRole('button', { name: 'View only' }).click();
    await expect(second.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
    await expect(page.locator('.tv-guidance')).toContainText('control changed');
    await page.evaluate(() => window.termView._onDataForTest('must not send\r'));
    await second.evaluate(() => window.termView._onDataForTest('x'));
    await expect.poll(() => batches.length).toBe(1);
    expect(batches[0].entries).toEqual([{ text: 'x' }]);
  } finally {
    await second.close();
    await page.context().unroute('**/api/sessions/wc-tabs-lead/pane*');
    await page.context().unroute('**/api/sessions/wc-tabs-lead/typing');
  }
});

test('managed picker accepts direct keys and scopes the labeled Back action', async ({ page }) => {
  await page.setViewportSize({ width: 560, height: 900 });
  let owner = null; const calls = [];
  const typing = () => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owner ? 'owned' : 'idle' });
  await page.route('**/api/sessions/wc-managed-picker/pane*', route => route.fulfill({ json: { pane: PICKER_PANE, permission_prompt: pickerPrompt(), typing: typing() } }));
  await page.route('**/api/sessions/wc-managed-picker/typing', async route => {
    const body = route.request().postDataJSON(); calls.push(body);
    if (body.op === 'acquire') owner = body.generation;
    if (body.op === 'action') return route.fulfill({ status: 409, json: { error: 'prompt changed', guidance: 'The picker changed. Look again before choosing Back.' } });
    await route.fulfill({ json: { ok: true, typing: typing() } });
  });
  await openPage(page, context, '/app/terminal?name=wc-managed-picker');
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  const direct = page.locator('.tv-keys');
  for (const key of ['Up', 'Enter']) {
    const response = page.waitForResponse(response => response.url().endsWith('/typing')
      && response.request().postDataJSON().op === 'batch');
    await direct.getByRole('button', { name: key, exact: true }).click();
    await response;
  }
  expect(calls.filter(c => c.op === 'batch').flatMap(c => c.entries)).toEqual([{ key: 'Up' }, { key: 'Enter' }]);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => calls.some(c => c.op === 'action')).toBe(true);
  expect(calls.find(c => c.op === 'action')).toMatchObject({ keys: 'Escape', permission_prompt: { id: 'picker-1', action: 'cancel', epoch: 4 } });
  await expect(page.locator('.tv-guidance')).toContainText('The picker changed');
  expect(calls.filter(c => c.op === 'batch')).toHaveLength(2);
});

for (const exit of ['disable', 'retarget', 'pagehide']) {
  test(`pending acquire is canceled before machine admission on ${exit}`, async ({ page }) => {
    let admit;
    const admission = new Promise(resolve => { admit = resolve; });
    const machine = terminalMachine({ beforeAcquire: () => admission });
    const fixture = await setupTypingFixture(machine);
    try {
      await openPage(page, fixture, terminalRoute(fixture));
      await expect(page.locator('.xterm-rows')).toContainText('fixture ready');
      await page.getByRole('button', { name: 'View only' }).click();
      await expect.poll(() => machine.calls.find(call => call.op === 'acquire')).toBeTruthy();
      if (exit === 'disable') await page.getByRole('button', { name: 'View only' }).click();
      if (exit === 'retarget') {
        await page.evaluate(() => window.termView.retarget({ base: '/wheelchair/api/sessions/another-pane' }));
      }
      if (exit === 'pagehide') await page.goto(`${fixture.server.url}/app/agents`);
      const canceled = () => machine.calls.find(call => call.op === 'release');
      await expect.poll(canceled).toMatchObject({ ...machine.calls[0], op: 'release', cancel: true });
      admit();
      await expect.poll(() => machine.acquireResults).toEqual(['typing_stale']);
      expect(machine.owner).toBeNull();
    } finally { admit(); await fixture.stop(); }
  });
}

test('a lost acquire reply is canceled with its original revision and retried after an uncertain cancellation', async ({ page }) => {
  let cancels = 0;
  const machine = terminalMachine({
    afterAcquire: () => 'drop',
    beforeCancel: () => (++cancels === 1 ? 'drop' : undefined),
  });
  const fixture = await setupTypingFixture(machine);
  try {
    await openPage(page, fixture, terminalRoute(fixture));
    await expect(page.locator('.xterm-rows')).toContainText('fixture ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect.poll(() => machine.calls.map(call => call.op)).toEqual(['acquire', 'release', 'status', 'release']);
    const [acquire, cancel, status, retry] = machine.calls;
    expect(cancel).toEqual({ ...acquire, op: 'release', cancel: true });
    expect(status).toEqual({ ...acquire, op: 'status' });
    expect(retry).toEqual(cancel);
    await expect.poll(() => machine.owner).toBeNull();
    await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
    await expect(page.locator('.tv-guidance')).toContainText('Could not confirm Typing control');
    await page.evaluate(() => window.termView._onDataForTest('ignored\r'));
    expect(machine.writes).toEqual([]);
  } finally { await fixture.stop(); }
});

test('cancellation for an admitted acquire leaves a newer unrelated owner typing', async ({ page }) => {
  let reply, cancel;
  const replyGate = new Promise(resolve => { reply = resolve; });
  const cancelGate = new Promise(resolve => { cancel = resolve; });
  let acquisitions = 0;
  const machine = terminalMachine({
    afterAcquire: async () => { if (++acquisitions === 1) await replyGate; },
    beforeCancel: () => cancelGate,
  });
  const fixture = await setupTypingFixture(machine);
  const second = await page.context().newPage();
  try {
    const route = terminalRoute(fixture);
    await openPage(page, fixture, route);
    await expect(page.locator('.xterm-rows')).toContainText('fixture ready');
    await page.getByRole('button', { name: 'View only' }).click();
    await expect.poll(() => machine.owner).toBeTruthy();
    await page.getByRole('button', { name: 'View only' }).click();
    await expect.poll(() => machine.calls[1]).toMatchObject({ ...machine.calls[0], op: 'release', cancel: true });
    await openPage(second, fixture, route);
    await expect(second.locator('.xterm-rows')).toContainText('fixture ready');
    await second.getByRole('button', { name: 'View only' }).click();
    await expect(second.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    const newer = machine.owner;
    cancel();
    reply();
    await expect(page.locator('.tv-guidance')).toContainText('control was released');
    expect(machine.owner).toBe(newer);
    await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
    await second.keyboard.insertText('z');
    await expect.poll(() => machine.writes.map(write => write.entries)).toEqual([[{ text: 'z' }]]);
  } finally {
    cancel();
    reply();
    await second.close();
    await fixture.stop();
  }
});

test('expired typing drops the rejected key and requires explicit reacquisition', async ({ page }) => {
  let owner = null, expired = false, revision = 0; const calls = [];
  const state = () => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision, state: expired ? 'expired' : owner ? 'owned' : 'idle' });
  await page.route('**/api/sessions/wc-expire-lead/pane*', route => route.fulfill({ json: { pane: 'ready', typing: state() } }));
  await page.route('**/api/sessions/wc-expire-lead/typing', async route => {
    const body = route.request().postDataJSON(); calls.push(body);
    if (body.op === 'acquire') { owner = body.generation; expired = false; revision++; }
    if (body.op === 'batch' && expired) return route.fulfill({ status: 409, json: { error: 'expired', code: 'typing_expired', typing: state() } });
    return route.fulfill({ json: { ok: true, typing: state() } });
  });
  await openPage(page, context, '/app/terminal?name=wc-expire-lead');
  await expect(page.locator('.xterm-rows')).toContainText('ready');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  expired = true;
  await page.evaluate(() => window.termView._onDataForTest('x\r'));
  await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
  await expect(page.locator('.tv-guidance')).toContainText('Typing timed out. Turn it on to send keys.');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  await page.evaluate(() => window.termView._onDataForTest('z'));
  await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(2);
  expect(calls.filter(c => c.op === 'batch')[1].entries).toEqual([{ text: 'z' }]);
});

test('retarget drops buffered Enter and a late old response cannot affect the new target', async ({ page }) => {
  const calls = []; let releaseOld; const gate = new Promise(resolve => { releaseOld = resolve; });
  const owners = new Map();
  const state = name => ({ session_instance: name, pane_generation: 1, epoch: 'boot', revision: 1, state: owners.has(name) ? 'owned' : 'idle' });
  await page.route('**/api/sessions/wc-retarget-*/pane*', route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-2);
    return route.fulfill({ json: { pane: name, typing: state(name) } });
  });
  await page.route('**/api/sessions/wc-retarget-*/typing', async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-2);
    const body = route.request().postDataJSON(); calls.push({ name, ...body });
    if (body.op === 'acquire') owners.set(name, body.generation);
    if (body.op === 'release' && owners.get(name) === body.generation) owners.delete(name);
    if (body.op === 'batch' && name === 'wc-retarget-old') await gate;
    await route.fulfill({ json: { ok: true, typing: state(name) } });
  });
  await openPage(page, context, '/app/terminal?name=wc-retarget-old');
  await expect(page.locator('.xterm-rows')).toContainText('wc-retarget-old');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  await page.evaluate(() => window.termView._onDataForTest('a'));
  await expect.poll(() => calls.some(c => c.name === 'wc-retarget-old' && c.op === 'batch')).toBe(true);
  await page.evaluate(() => { window.termView._onDataForTest('pending\r'); window.termView.retarget({ base: '/wheelchair/api/sessions/wc-retarget-new', label: 'new' }); });
  await expect(page.locator('.xterm-rows')).toContainText('wc-retarget-new');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  releaseOld();
  await page.evaluate(() => window.termView._onDataForTest('z'));
  await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(2);
  expect(calls.filter(c => c.op === 'batch').map(c => [c.name, c.entries])).toEqual([['wc-retarget-old', [{ text: 'a' }]], ['wc-retarget-new', [{ text: 'z' }]]]);
  expect(owners.has('wc-retarget-new')).toBe(true);
});

test('connection loss retires typing and does not replay buffered Enter after reconnect', async ({ page }) => {
  let owner = null, failPane = false, releaseBatch; const gate = new Promise(resolve => { releaseBatch = resolve; }); const calls = [];
  const state = () => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owner ? 'owned' : 'idle' });
  await page.route('**/api/sessions/wc-reconnect-lead/pane*', route => failPane ? route.abort('failed') : route.fulfill({ json: { pane: 'ready', typing: state() } }));
  await page.route('**/api/sessions/wc-reconnect-lead/typing', async route => {
    const body = route.request().postDataJSON(); calls.push(body);
    if (body.op === 'acquire') owner = body.generation;
    if (body.op === 'release' && owner === body.generation) owner = null;
    if (body.op === 'batch' && calls.filter(c => c.op === 'batch').length === 1) await gate;
    await route.fulfill({ json: { ok: true, typing: state() } });
  });
  await openPage(page, context, '/app/terminal?name=wc-reconnect-lead');
  await expect(page.locator('.xterm-rows')).toContainText('ready');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  await page.evaluate(() => window.termView._onDataForTest('a'));
  await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(1);
  await page.evaluate(() => window.termView._onDataForTest('pending\r'));
  failPane = true;
  await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
  await expect(page.locator('.tv-guidance')).toContainText('Connection lost');
  failPane = false; releaseBatch();
  await expect(page.locator('#term-status')).toHaveText('live');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  await page.evaluate(() => window.termView._onDataForTest('z'));
  await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(2);
  expect(calls.filter(c => c.op === 'batch').map(c => c.entries)).toEqual([[{ text: 'a' }], [{ text: 'z' }]]);
});

test('managed mixed input preserves literals and names control bytes in order', async ({ page, browserName }) => {
  let owner = false; const entries = [];
  const state = () => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owner ? 'owned' : 'idle' });
  await page.route('**/api/sessions/wc-mixed-lead/pane*', route => route.fulfill({ json: { pane: 'ready', typing: state() } }));
  await page.route('**/api/sessions/wc-mixed-lead/typing', async route => {
    const body = route.request().postDataJSON();
    if (body.op === 'acquire') owner = true;
    if (body.op === 'batch') entries.push(...body.entries);
    await route.fulfill({ json: { ok: true, typing: state() } });
  });
  await openPage(page, context, '/app/terminal?name=wc-mixed-lead');
  await expect(page.locator('.xterm-rows')).toContainText('ready');
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
  if (browserName === 'chromium' && process.env.WC_T3_SCREENSHOT) await page.screenshot({ path: process.env.WC_T3_SCREENSHOT });
  await page.evaluate(() => window.termView._onDataForTest('-é;\\🙂\x00\x1c\x1d\x1e\x1f\x7f\r'));
  await expect.poll(() => entries.length).toBe(8);
  expect(entries).toEqual([{ text: '-é;\\🙂' }, { key: 'C-@' }, { key: 'C-\\' }, { key: 'C-]' }, { key: 'C-^' }, { key: 'C-_' }, { key: 'BSpace' }, { key: 'Enter' }]);
});

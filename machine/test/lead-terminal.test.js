'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { makeTempSync } = require('../../test-support/run-dir');
const {
  PRIVATE_TERMINAL_FIELDS,
  sha256,
  getPublicMetadata,
  createLeadTerminalController,
} = require('../lib/lead-terminal');

function createHarness(initialSessions = {}, opts = {}) {
  const dir = opts.dir || makeTempSync('lead-terminal-');
  const sessionsFile = path.join(dir, 'sessions.json');
  if (!fs.existsSync(sessionsFile)) {
    fs.writeFileSync(sessionsFile, JSON.stringify(initialSessions, null, 2));
  }

  let sessions = JSON.parse(fs.readFileSync(sessionsFile, 'utf8'));
  const panes = new Map(Object.entries(opts.panes || {}));
  const sentKeys = [];
  const emittedEvents = [];
  const lockQueues = new Map();
  const hookLocks = new Map();
  let currentNow = opts.nowStart || 1_700_000_000_000;
  let uuidCounter = 0;

  async function withLock(map, name, fn) {
    const prev = map.get(name) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    map.set(name, next);
    try { return await next; } finally {
      if (map.get(name) === next) map.delete(name);
    }
  }

  const controller = createLeadTerminalController({
    getSession: (name) => sessions[name] || null,
    getSessions: () => Object.values(sessions),
    getAdapter: (cli) => opts.adapters?.[cli] || null,
    withSessionLock: (name, fn) => withLock(lockQueues, name, fn),
    withHookLock: (name, fn) => withLock(hookLocks, name, fn),
    persistSessions: async () => {
      if (opts.onPersist) await opts.onPersist(sessions);
      fs.writeFileSync(sessionsFile, JSON.stringify(sessions, null, 2));
    },
    pane: (name) => {
      if (!panes.has(name)) throw new Error(`no pane for ${name}`);
      return panes.get(name);
    },
    tmux: (args) => {
      if (args[0] === 'send-keys') {
        sentKeys.push({ target: args[2], keys: args[3] });
      }
      return opts.tmuxResult || { ok: true, status: 0, stdout: '', stderr: '' };
    },
    emitEvent: async (event) => {
      if (opts.emitEvent) return opts.emitEvent(event, emittedEvents);
      emittedEvents.push(event);
    },
    observePane: opts.observePane,
    checkFreshProviderRun: opts.checkFreshProviderRun,
    archiveFenced: opts.archiveFenced,
    now: () => ++currentNow,
    randomUUID: () => `uuid-${++uuidCounter}`,
  });

  function restart(newOpts = {}) {
    return createHarness(undefined, { ...opts, ...newOpts, dir, panes: Object.fromEntries(panes) });
  }

  return {
    dir,
    sessionsFile,
    get sessions() { return sessions; },
    panes,
    sentKeys,
    emittedEvents,
    controller,
    restart,
  };
}

function makeFakeObserver() {
  return (_session, pane) => {
    const parsed = JSON.parse(pane);
    return parsed;
  };
}

test('initial and replacement permission opens persist epoch and replay across restart without ready frame', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: null,
          action: 'Allow once',
          action_visible: true,
          allowed_actions: ['Allow once', 'Deny'],
          content_text: 'Run bash ls?',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    // Fail first relay to simulate machine crash before hub receives the open.
    emitEvent: async () => { throw new Error('hub down'); },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta1 = getPublicMetadata(h.sessions['wc-1-lead']);
  assert.equal(meta1.permission_prompt.action, 'Allow once');
  assert.equal(meta1.permission_prompt.pane_generation, 1);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.prompt_epoch, 1);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 1);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].type, 'prompt');
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].notification_type, 'permission_prompt');
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].epoch, 1);
  assert.ok(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].delivery_id);

  // Replace prompt directly with another prompt (no intervening ready frame).
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: null,
      action: 'Allow always',
      action_visible: true,
      allowed_actions: ['Allow always', 'Deny'],
      content_text: 'Write file foo.js?',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-1' },
  }));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const firstPromptId = meta1.permission_prompt.id;
  const meta2 = getPublicMetadata(h.sessions['wc-1-lead']);
  assert.notEqual(meta2.permission_prompt.id, firstPromptId);
  assert.equal(meta2.permission_prompt.action, 'Allow always');
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.prompt_epoch, 2);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 2);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[1].supersedes_id, firstPromptId);

  // Restart machine with hub now reachable: both committed opens replay in order.
  const h2 = h.restart({ emitEvent: undefined });
  await h2.controller.reconcileStartup();
  assert.equal(h2.emittedEvents.length, 2);
  assert.equal(h2.emittedEvents[0].type, 'prompt');
  assert.equal(h2.emittedEvents[0].notification_type, 'permission_prompt');
  assert.equal(h2.emittedEvents[0].epoch, 1);
  assert.equal(h2.emittedEvents[1].type, 'prompt');
  assert.equal(h2.emittedEvents[1].notification_type, 'permission_prompt');
  assert.equal(h2.emittedEvents[1].epoch, 2);
  assert.equal(h2.emittedEvents[1].supersedes_id, firstPromptId);
  assert.equal(h2.sessions['wc-1-lead'].lead_terminal.pending_events.length, 0);
});

test('exact selected action mismatch, offscreen action, and prompt ID mismatch send zero keys', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 2,
      terminal_enrolled: true,
      turn_active: true,
      active_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-10',
          action: 'Deny',
          action_visible: true,
          allowed_actions: ['Allow once', 'Deny'],
          content_text: 'Run bash rm?',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });

  // Stale selected action captured at browser ('Allow once' while pane now selects 'Deny')
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Enter',
      permission_prompt: { id: 'req-10', action: 'Allow once', pane_generation: 2 },
    }),
    (err) => err.status === 409 && err.reason === 'selected_action_mismatch' && err.no_effect === true
  );
  assert.equal(h.sentKeys.length, 0);

  // Stale prompt ID
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Enter',
      permission_prompt: { id: 'req-old', action: 'Deny', pane_generation: 2 },
    }),
    (err) => err.status === 409 && err.reason === 'prompt_id_mismatch'
  );
  assert.equal(h.sentKeys.length, 0);

  // Selected action scrolled offscreen (action_visible: false)
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: 'req-10',
      action: 'Deny',
      action_visible: false,
      allowed_actions: ['Allow once', 'Deny'],
      content_text: 'Run bash rm?',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-1' },
  }));
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Enter',
      permission_prompt: { id: 'req-10', action: 'Deny', pane_generation: 2 },
    }),
    (err) => err.status === 409 && err.reason === 'selected_action_not_visible'
  );
  assert.equal(h.sentKeys.length, 0);
  // Turn ownership untouched
  assert.equal(h.sessions['wc-1-lead'].turn_active, true);
});

test('stale displayed run on interrupt sends zero keys', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      active_turn_id: 'turn-2',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: true, turn_id: 'turn-2' },
      }),
    },
  });

  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'displayed_run_mismatch'
  );
  assert.equal(h.sentKeys.length, 0);
});

test('persistence reveals newer run or permission dialog before key and sends zero keys', async () => {
  // Case A: successor run starts during intent persistence
  const h1 = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      active_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    checkFreshProviderRun: async () => ({ turn_id: 'turn-2' }),
  });

  await assert.rejects(
    () => h1.controller.handleKey('wc-1-lead', {
      keys: 'C-c',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'displayed_run_mismatch'
  );
  assert.equal(h1.sentKeys.length, 0);
  assert.equal(h1.sessions['wc-1-lead'].lead_terminal.active_interrupt.status, 'refused');

  // Case B: permission dialog takes focus during intent persistence
  let persistCount = 0;
  const h2 = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      active_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    onPersist: async () => {
      persistCount += 1;
      if (persistCount === 1) {
        h2.panes.set('wc-1-lead', JSON.stringify({
          focus: 'prompt',
          prompt: {
            recognized: true,
            scope: 'permission_prompt',
            request_id: 'req-new',
            action: 'Allow once',
            action_visible: true,
            content_text: 'Dialog appeared!',
          },
          composer: null,
          run: { active: true, turn_id: 'turn-1' },
        }));
      }
    },
  });

  await assert.rejects(
    () => h2.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'dialog_has_focus'
  );
  assert.equal(h2.sentKeys.length, 0);
  assert.equal(h2.sessions['wc-1-lead'].lead_terminal.active_interrupt.status, 'refused');
  assert.equal(h2.sessions['wc-1-lead'].lead_terminal.active_interrupt.outcome, 'dialog_has_focus');
});

test('immediate Claude recall denied from possible_enter and queued_in_provider until consumed', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });

  await h.controller.setClaudeRecallGuard('wc-1-lead', { receipt_id: 'rcpt-1', turn_id: 'turn-1', state: 'possible_enter' });
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', { keys: 'Up' }),
    (err) => err.status === 409 && err.reason === 'claude_recall_protected'
  );
  assert.equal(h.sentKeys.length, 0);

  await h.controller.setClaudeRecallGuard('wc-1-lead', { receipt_id: 'rcpt-1', turn_id: 'turn-1', state: 'queued_in_provider' });
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', { keys: 'C-p' }),
    (err) => err.status === 409 && err.reason === 'claude_recall_protected'
  );
  assert.equal(h.sentKeys.length, 0);

  await h.controller.setClaudeRecallGuard('wc-1-lead', { receipt_id: 'rcpt-1', turn_id: 'turn-2', state: 'consumed' });
  const res = await h.controller.handleKey('wc-1-lead', { keys: 'Up' });
  assert.equal(res.ok, true);
  assert.equal(h.sentKeys.length, 1);
});

test('pending-only interrupt authorized while pending, denied once a run starts', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      pending_input_id: 'rcpt-pending-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: false, turn_id: null, pending_input_id: 'rcpt-pending-1' },
      }),
    },
  });

  const okRes = await h.controller.handleKey('wc-1-lead', {
    keys: 'Escape',
    interrupt: { pane_generation: 1, pending_input_id: 'rcpt-pending-1' },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.kind, 'interrupt');
  assert.equal(h.sentKeys.length, 1);

  // Now a different pending input starts a run (turn_id appears): pending-only key must be refused.
  h.sessions['wc-1-lead'].pending_input_id = 'rcpt-pending-2';
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'composer',
    prompt: null,
    composer: { found: true, focused: true, empty: true, idle_footer: false },
    run: { active: true, turn_id: 'turn-new', pending_input_id: 'rcpt-pending-2' },
  }));
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, pending_input_id: 'rcpt-pending-2' },
    }),
    (err) => err.status === 409 && err.reason === 'pending_only_run_started'
  );
  assert.equal(h.sentKeys.length, 1);
});

test('Antigravity clear with verified restored draft and hidden idle footer survives crash without repeat key', async () => {
  const draftText = 'Please review the attached build report carefully.';
  const draftDigest = sha256(draftText);

  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'agy',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      turn_active: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: null,
          action: 'Run',
          action_visible: true,
          content_text: 'Requesting permission for: ls\nRun this command?',
        },
        composer: null,
        run: { active: true, turn_id: 'agy-turn-1' },
      }),
    },
  });

  await h.controller.setOwnedDraft('wc-1-lead', { receipt_id: 'rcpt-agy-1', draft_digest: draftDigest });
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']);
  assert.ok(meta.permission_prompt);

  // Send permission key; pane stays on prompt briefly (simulating crash right after key sent).
  const keyRes = await h.controller.handleKey('wc-1-lead', {
    keys: 'Enter',
    permission_prompt: meta.permission_prompt,
  });
  assert.equal(keyRes.ok, true);
  assert.equal(keyRes.no_turn_change, true);
  assert.equal(h.sentKeys.length, 1);
  // Turn ownership is unchanged
  assert.equal(h.sessions['wc-1-lead'].turn_active, true);

  // Restart service while pane now shows composer with exact restored draft and hidden idle footer.
  const h2 = h.restart();
  h2.panes.set('wc-1-lead', JSON.stringify({
    focus: 'composer',
    prompt: null,
    composer: {
      found: true,
      focused: true,
      empty: false,
      draft_digest: draftDigest,
      idle_footer: false,
    },
    run: { active: true, turn_id: 'agy-turn-1' },
  }));

  await h2.controller.reconcileStartup();
  // Zero additional keys pressed on restart!
  assert.equal(h2.sentKeys.length, 0);
  assert.equal(getPublicMetadata(h2.sessions['wc-1-lead']).permission_prompt, null);
  const cleared = h2.emittedEvents.find(e => e.type === 'prompt-cleared');
  assert.ok(cleared);
  assert.equal(cleared.prompt_id, meta.permission_prompt.id);
  assert.equal(cleared.receipt_id, 'rcpt-agy-1');
  assert.equal(cleared.reason, 'draft_restored');
});

test('key returns after durability independent of stalled relay', async () => {
  let releaseRelay;
  const relayStalled = new Promise((resolve) => { releaseRelay = resolve; });

  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-stall',
          action: 'Allow once',
          action_visible: true,
          content_text: 'Allow tool?',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    emitEvent: async (event, list) => {
      if (event.type === 'prompt-cleared') await relayStalled;
      list.push(event);
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']);

  // After keypress, pane immediately clears; relay of prompt-cleared is stalled.
  const hKeyPromise = h.controller.handleKey('wc-1-lead', {
    keys: 'Enter',
    permission_prompt: meta.permission_prompt,
  });
  // Switch pane to ready immediately after tmux send-keys? Actually handleKey reads postPane after send-keys,
  // so let's update pane in onPersist when pending_dismissal is written.
  // Better: test clearPromptIfOwned / handleKey with stalled emitEvent.
  const res = await hKeyPromise;
  assert.equal(res.ok, true);

  // Now clear prompt while relay is stalled: clearPromptIfOwned with waitRelay:false returns immediately.
  const clearRes = await h.controller.clearPromptIfOwned('wc-1-lead', {
    prompt_id: meta.permission_prompt.id,
    pane_generation: 1,
    turn_id: 'turn-1',
    reason: 'dismissed',
  }, { waitRelay: false });
  assert.equal(clearRes.cleared, true);
  // Persisted on disk even before relay completes
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.some(e => e.type === 'prompt-cleared'), true);

  releaseRelay();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.emittedEvents.some(e => e.type === 'prompt-cleared'), true);
});

test('guarded no-op, owned draft edit protection, and unowned draft submission guidance', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'codex',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: true },
        run: null,
      }),
    },
  });

  // Empty composer Enter and Codex Tab -> guarded noop, zero keys
  const noopEnter = await h.controller.handleKey('wc-1-lead', { keys: 'Enter' });
  assert.deepEqual(noopEnter, { ok: true, noop: true, compacting: false });
  const noopTab = await h.controller.handleKey('wc-1-lead', { keys: 'Tab' });
  assert.deepEqual(noopTab, { ok: true, noop: true, compacting: false });
  assert.equal(h.sentKeys.length, 0);

  // Unowned draft -> submission refused with copy_to_chat_and_clear guidance, Backspace allowed
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'composer',
    prompt: null,
    composer: { found: true, focused: true, empty: false, idle_footer: true },
    run: null,
  }));
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', { keys: 'Tab' }),
    (err) => err.status === 409 && err.guidance === 'copy_to_chat_and_clear'
  );
  const bsOk = await h.controller.handleKey('wc-1-lead', { keys: 'Backspace' });
  assert.equal(bsOk.ok, true);
  assert.equal(h.sentKeys.length, 1);

  // Owned draft -> Backspace, C-u, and Enter all refused with zero additional keys
  await h.controller.setOwnedDraft('wc-1-lead', { receipt_id: 'rcpt-1', draft_text: 'queued msg' });
  for (const key of ['Backspace', 'C-u', 'a', 'Enter']) {
    await assert.rejects(
      () => h.controller.handleKey('wc-1-lead', { keys: key }),
      (err) => err.status === 409 && err.guidance === 'owned_draft_pending'
    );
  }
  assert.equal(h.sentKeys.length, 1);
});

test('unscoped prompt notification cannot gain an epoch without positive observation, and public metadata omits prompt text', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: true },
        run: null,
      }),
    },
  });

  await h.controller.onUnscopedPromptNotification('wc-1-lead', { waitRelay: true });
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.prompt_epoch, 0);
  assert.equal(h.emittedEvents.length, 0);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_observation, true);

  // Next poll observes the rendered prompt with secret text: epoch becomes 1, public metadata has no prompt text
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: null,
      action: 'Yes',
      action_visible: true,
      content_text: 'SECRET_PROMPT_TEXT_MUST_NOT_LEAK',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-9' },
  }));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']);
  assert.deepEqual(Object.keys(meta.permission_prompt).sort(), ['action', 'action_visible', 'id', 'pane_generation']);
  assert.equal(meta.permission_prompt.action_visible, true);
  assert.equal(JSON.stringify(meta).includes('SECRET_PROMPT_TEXT_MUST_NOT_LEAK'), false);
  assert.equal(JSON.stringify(h.sessions['wc-1-lead'].lead_terminal).includes('SECRET_PROMPT_TEXT_MUST_NOT_LEAK'), false);
  assert.ok(PRIVATE_TERMINAL_FIELDS.includes('lead_terminal'));

  // Old turn completion cannot clear prompt owned by turn-9
  const badClear = await h.controller.clearPromptIfOwned('wc-1-lead', {
    prompt_id: meta.permission_prompt.id,
    pane_generation: 1,
    turn_id: 'turn-old',
  }, { waitRelay: true });
  assert.equal(badClear.cleared, false);
  assert.equal(badClear.reason, 'turn_mismatch');
  assert.ok(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt);
});

test('reconcileInterruption settles on confirmed interruption or attributed successor only', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      active_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: true, idle_footer: false },
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });

  await h.controller.handleKey('wc-1-lead', {
    keys: 'Escape',
    interrupt: { pane_generation: 1, turn_id: 'turn-1' },
  });

  // Unattributed successor cannot settle
  const unattr = await h.controller.reconcileInterruption('wc-1-lead', {
    kind: 'successor_started',
    successor_turn_id: 'turn-2',
  });
  assert.equal(unattr.settled, false);

  // Attributed successor closes only predecessor
  const attr = await h.controller.reconcileInterruption('wc-1-lead', {
    kind: 'successor_started',
    successor_turn_id: 'turn-2',
    successor_receipt_id: 'rcpt-queued-1',
  });
  assert.equal(attr.settled, true);
  assert.equal(attr.closed_turn_id, 'turn-1');
  assert.equal(attr.active_successor_turn_id, 'turn-2');
});

test('public metadata maps shared receipt_turn_id to interrupt.turn_id and exposes action_visible', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 3,
      terminal_enrolled: true,
      receipt_turn_id: 'rcpt-turn-42',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-vis',
          action: 'Allow once',
          action_visible: false,
          content_text: 'Run command?',
        },
        composer: null,
        run: { active: true, receipt_turn_id: 'rcpt-turn-42' },
      }),
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']);
  assert.deepEqual(meta.permission_prompt, {
    id: 'req-vis',
    action: 'Allow once',
    action_visible: false,
    pane_generation: 3,
  });
  assert.deepEqual(meta.interrupt, {
    pane_generation: 3,
    turn_id: 'rcpt-turn-42',
  });
});

test('permission action revalidates fresh pane after durable save and refuses transition during persistence', async () => {
  let mutated = false;
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      enrollment_id: 'enr-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-1',
          action: 'Allow once',
          action_visible: true,
          allowed_actions: ['Allow once', 'Deny'],
          content_text: 'Run git status?',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    onPersist: async (sessions) => {
      // Mutate pane during pending_dismissal persistence: prompt replaced by a new one.
      if (!mutated && sessions['wc-1-lead']?.lead_terminal?.active_prompt?.pending_dismissal) {
        mutated = true;
        h.panes.set('wc-1-lead', JSON.stringify({
          focus: 'prompt',
          prompt: {
            recognized: true,
            scope: 'permission_prompt',
            request_id: 'req-2',
            action: 'Allow once',
            action_visible: true,
            allowed_actions: ['Allow once', 'Deny'],
            content_text: 'Run rm -rf /?',
          },
          composer: null,
          run: { active: true, turn_id: 'turn-1' },
        }));
      }
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const captured = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;

  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Enter',
      permission_prompt: captured,
    }),
    (err) => err.status === 409 && err.refused === true && err.no_effect === true && err.reason === 'prompt_id_mismatch'
  );
  assert.equal(h.sentKeys.length, 0);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.last_refusal?.reason, 'prompt_id_mismatch');
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.active_prompt?.pending_dismissal, null);

  // Replacement open event was not swallowed on refusal.
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.emittedEvents.length, 2);
  assert.equal(h.emittedEvents[1].prompt_id, 'req-2');
  assert.equal(h.emittedEvents[1].supersedes_id, 'req-1');
});

for (const permission of [true, false]) {
  test(`Archive refuses an already-prepared terminal ${permission ? 'permission reply' : 'interrupt'}`, async () => {
    const name = 'wc-1-lead';
    let fenced = false;
    const h = createHarness({ [name]: {
      name, role: 'lead', cli: 'claude', thread_id: 'th-1', status: 'ready',
      pane_generation: 1, terminal_enrolled: true, active_turn_id: 'turn-1',
    } }, {
      observePane: makeFakeObserver(),
      archiveFenced: id => id === 'th-1' && fenced,
      panes: { [name]: JSON.stringify({
        focus: permission ? 'prompt' : 'composer',
        prompt: permission ? {
          recognized: true, scope: 'permission_prompt', request_id: 'req-1',
          action: 'Allow once', action_visible: true, allowed_actions: ['Allow once', 'Deny'],
        } : null,
        composer: { found: true, focused: !permission, empty: true },
        run: { active: true, turn_id: 'turn-1' },
      }) },
      onPersist: sessions => {
        const terminal = sessions[name].lead_terminal;
        if (terminal?.active_prompt?.pending_dismissal || terminal?.active_interrupt?.status === 'persisted') fenced = true;
      },
    });
    await h.controller.observePane(name);
    const request = permission
      ? { keys: 'Enter', permission_prompt: getPublicMetadata(h.sessions[name]).permission_prompt }
      : { keys: 'C-c', interrupt: { pane_generation: 1, turn_id: 'turn-1' } };
    await assert.rejects(() => h.controller.handleKey(name, request), err => err.status === 409 && err.reason === 'thread_archiving');
    assert.equal(h.sentKeys.length, 0);
    const terminal = h.sessions[name].lead_terminal;
    if (permission) assert.equal(terminal.active_prompt.pending_dismissal, null);
    else assert.equal(terminal.active_interrupt.status, 'refused');
  });
}

test('compaction allows positively matched permission response while keeping unrelated keys blocked', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      compacting: { started_at: 1000, baseline_size: 10, cancelling: false },
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-cmp',
          action: 'Allow once',
          action_visible: true,
          allowed_actions: ['Allow once', 'Deny'],
          content_text: 'Approve tool?',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const captured = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;

  // Unrelated keys remain blocked while compacting.
  for (const badReq of [
    { keys: 'a' },
    { keys: 'Enter' },
    { keys: 'Escape', interrupt: { pane_generation: 1, turn_id: 'turn-1' } },
  ]) {
    await assert.rejects(
      () => h.controller.handleKey('wc-1-lead', badReq),
      (err) => err.status === 409 && err.message === 'session is compacting'
    );
  }
  assert.equal(h.sentKeys.length, 0);

  // Mismatched permission response is also refused with zero keys.
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', {
      keys: 'Enter',
      permission_prompt: { ...captured, action: 'Deny' },
    }),
    (err) => err.status === 409 && err.reason === 'selected_action_mismatch'
  );
  assert.equal(h.sentKeys.length, 0);

  // Positively matched permission response succeeds while compaction watcher is paused.
  const res = await h.controller.handleKey('wc-1-lead', {
    keys: 'Enter',
    permission_prompt: captured,
  });
  assert.equal(res.ok, true);
  assert.equal(res.kind, 'permission_response');
  assert.equal(res.compacting, true);
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Enter' }]);
});

test('runtime interrupt rejects unknown focus, ignores stale run fallback, prevents repeat key after crash, and captures latest pane after provider check', async () => {
  // 1. Unknown focus refused
  const hUnknown = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      receipt_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'unknown',
        prompt: null,
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });
  await assert.rejects(
    () => hUnknown.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'focus_unconfirmed'
  );
  assert.equal(hUnknown.sentKeys.length, 0);

  // 2. Stale session.receipt_turn_id cannot authorize interrupt when connector says ended/unknown
  const hEnded = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      receipt_turn_id: 'turn-stale',
      active_turn_id: 'turn-stale',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'runtime',
        prompt: null,
        composer: null,
        run: { active: false, status: 'ended', turn_id: null },
      }),
    },
  });
  await assert.rejects(
    () => hEnded.controller.handleKey('wc-1-lead', {
      keys: 'C-c',
      interrupt: { pane_generation: 1, turn_id: 'turn-stale' },
    }),
    (err) => err.status === 409 && err.reason === 'displayed_run_mismatch'
  );
  assert.equal(hEnded.sentKeys.length, 0);

  // 3. Awaited provider check runs BEFORE capturing latest pane for pre-key classification
  const hAsync = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      receipt_turn_id: 'turn-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'runtime',
        prompt: null,
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    checkFreshProviderRun: async () => {
      // While awaiting provider evidence, a permission dialog takes focus in the pane.
      hAsync.panes.set('wc-1-lead', JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-late',
          action: 'Allow once',
          action_visible: true,
          content_text: 'Late dialog',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }));
      return { active: true, turn_id: 'turn-1' };
    },
  });
  await assert.rejects(
    () => hAsync.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'dialog_has_focus'
  );
  assert.equal(hAsync.sentKeys.length, 0);

  // 4. Crash after keypress before state write (status stays 'persisted'):
  //    restart preserves intent, second request sends NO repeat key, and reconcileInterruption settles original identity only.
  const hCrash = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      receipt_turn_id: 'turn-1',
      lead_terminal: {
        enrolled: true,
        enrollment_id: 'enr-1',
        prompt_epoch: 0,
        active_prompt: null,
        pending_events: [],
        retired_prompt_ids: [],
        active_interrupt: {
          intent_id: 'int-crash-1',
          key: 'Escape',
          pane_generation: 1,
          turn_id: 'turn-1',
          pending_input_id: null,
          status: 'persisted',
          outcome: null,
          created_at: 1000,
          sent_at: null,
          settled_at: null,
        },
        recall_guard: null,
        owned_draft: null,
        last_refusal: null,
        pending_observation: false,
      },
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'runtime',
        prompt: null,
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
  });

  const hCrash2 = hCrash.restart();
  await assert.rejects(
    () => hCrash2.controller.handleKey('wc-1-lead', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    }),
    (err) => err.status === 409 && err.reason === 'interrupt_already_pending' && err.intent_id === 'int-crash-1'
  );
  assert.equal(hCrash2.sentKeys.length, 0);

  // Mismatched turn_id cannot settle int-crash-1
  const wrongTurn = await hCrash2.controller.reconcileInterruption('wc-1-lead', {
    kind: 'provider_interrupted',
    turn_id: 'turn-other',
  });
  assert.equal(wrongTurn.settled, false);

  // Matching turn_id settles int-crash-1
  const rightTurn = await hCrash2.controller.reconcileInterruption('wc-1-lead', {
    kind: 'provider_interrupted',
    turn_id: 'turn-1',
  });
  assert.equal(rightTurn.settled, true);
  assert.equal(rightTurn.closed_turn_id, 'turn-1');
});

test('owned draft fails closed for Space, paste/control variants, and multi-char aliases; prompt actions require scope', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'composer',
        prompt: null,
        composer: { found: true, focused: true, empty: false, draft_digest: sha256('draft') },
        run: null,
      }),
    },
  });

  await h.controller.setOwnedDraft('wc-1-lead', { receipt_id: 'rcpt-1', draft_text: 'draft' });

  for (const unsafeKey of ['Space', 'C-v', 'C-y', 'M-Backspace', 'hello', 'KP_Space', 'Tab', 'a']) {
    await assert.rejects(
      () => h.controller.handleKey('wc-1-lead', { keys: unsafeKey }),
      (err) => err.status === 409 && err.reason === 'owned_draft_protected'
    );
  }
  assert.equal(h.sentKeys.length, 0);

  // Safe navigation keys succeed
  for (const navKey of ['Left', 'Right', 'Home', 'End', 'PageUp']) {
    const res = await h.controller.handleKey('wc-1-lead', { keys: navKey });
    assert.equal(res.ok, true);
  }
  assert.equal(h.sentKeys.length, 5);

  // When focus indicates prompt, unscoped C-c, Escape, and Tab are refused
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: 'req-p',
      action: 'Allow once',
      action_visible: true,
      content_text: 'Approve?',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-1' },
  }));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });

  for (const unscoped of ['C-c', 'Escape', 'Tab']) {
    await assert.rejects(
      () => h.controller.handleKey('wc-1-lead', { keys: unscoped }),
      (err) => err.status === 409 && err.reason === 'prompt_scope_required'
    );
  }
  assert.equal(h.sentKeys.length, 5);
});

test('provider action-aware key validation and two epochs on same turn implicit clear', async () => {
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      enrollment_id: 'enr-1',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: null,
          action: 'Allow once',
          action_visible: true,
          allowed_actions: ['Allow once', 'Deny'],
          action_keys: { 'Allow once': ['Enter', 'C-m'], Deny: ['n', 'Escape'] },
          content_text: 'Prompt epoch 1',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-same' },
      }),
    },
  });

  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const epoch1Prompt = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;

  // 'n' and 'Space' are rejected for 'Allow once' when action_keys only permits Enter/C-m
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', { keys: 'n', permission_prompt: epoch1Prompt }),
    (err) => err.status === 409 && err.reason === 'key_not_permitted_for_action'
  );
  await assert.rejects(
    () => h.controller.handleKey('wc-1-lead', { keys: 'Space', permission_prompt: epoch1Prompt }),
    (err) => err.status === 409 && err.reason === 'key_not_permitted_for_action'
  );
  assert.equal(h.sentKeys.length, 0);

  // Second epoch opens on the exact same turn_id and pane_generation
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: null,
      action: 'Deny',
      action_visible: true,
      allowed_actions: ['Allow once', 'Deny'],
      content_text: 'Prompt epoch 2',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-same' },
  }));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const epoch2Prompt = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  assert.notEqual(epoch2Prompt.id, epoch1Prompt.id);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.prompt_epoch, 2);

  // Delayed implicit clear without prompt_id or with epoch 1's prompt_id cannot clear epoch 2
  const missingId = await h.controller.clearPromptIfOwned('wc-1-lead', {
    pane_generation: 1,
    turn_id: 'turn-same',
  }, { waitRelay: true });
  assert.equal(missingId.cleared, false);
  assert.equal(missingId.reason, 'prompt_id_required');

  const staleEpochClear = await h.controller.clearPromptIfOwned('wc-1-lead', {
    prompt_id: epoch1Prompt.id,
    pane_generation: 1,
    turn_id: 'turn-same',
  }, { waitRelay: true });
  assert.equal(staleEpochClear.cleared, false);
  assert.equal(staleEpochClear.reason, 'prompt_id_mismatch');
  assert.equal(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt.id, epoch2Prompt.id);

  // Implicit clear matching epoch 2's frozen prompt_id, turn_id, and pane_generation succeeds
  const validClear = await h.controller.clearPromptIfOwned('wc-1-lead', {
    prompt_id: epoch2Prompt.id,
    pane_generation: 1,
    turn_id: 'turn-same',
  }, { waitRelay: true });
  assert.equal(validClear.cleared, true);
  assert.equal(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt, null);
});

test('spool handoff ignores post-spool failure only when spool carries matching delivery_id, enrollment_id, and epoch', async () => {
  const spooledIds = new Set();
  let mode = 'post_spool_fail';
  const h = createHarness({
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      enrollment_id: 'enr-42',
    },
  }, {
    observePane: makeFakeObserver(),
    panes: {
      'wc-1-lead': JSON.stringify({
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-sp1',
          action: 'Allow once',
          action_visible: true,
          content_text: 'Spool test 1',
        },
        composer: null,
        run: { active: true, turn_id: 'turn-1' },
      }),
    },
    emitEvent: async (ev) => {
      if (mode === 'post_spool_fail') {
        spooledIds.add(ev.delivery_id);
        throw new Error('drain failed after spool');
      }
      if (mode === 'refusal_4xx') {
        throw Object.assign(new Error('bad request'), { status: 400 });
      }
      if (mode === 'pre_spool_fail') {
        throw new Error('disk full before spool');
      }
    },
  });

  // Override controller with hasSpooledEvent wired
  const ctrl = createLeadTerminalController({
    getSession: (name) => h.sessions[name] || null,
    getSessions: () => Object.values(h.sessions),
    withSessionLock: (_n, fn) => fn(),
    withHookLock: (_n, fn) => fn(),
    persistSessions: async () => fs.writeFileSync(h.sessionsFile, JSON.stringify(h.sessions, null, 2)),
    pane: (name) => h.panes.get(name),
    emitEvent: async (ev) => {
      if (mode === 'post_spool_fail') {
        spooledIds.add(ev.delivery_id);
        throw new Error('drain failed after spool');
      }
      if (mode === 'refusal_4xx') {
        throw Object.assign(new Error('bad request'), { status: 400 });
      }
      if (mode === 'pre_spool_fail') {
        throw new Error('disk full before spool');
      }
    },
    hasSpooledEvent: async (deliveryId) => spooledIds.has(deliveryId),
    observePane: makeFakeObserver(),
  });

  await ctrl.observePane('wc-1-lead', { waitRelay: true });
  // Post-spool drain failure with matching delivery_id in spool clears pending_events
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 0);
  assert.equal(spooledIds.size, 1);

  // 4xx refusal must NOT be swallowed even if spooledIds had anything
  mode = 'refusal_4xx';
  h.panes.set('wc-1-lead', JSON.stringify({
    focus: 'prompt',
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: 'req-sp2',
      action: 'Allow once',
      action_visible: true,
      content_text: 'Spool test 2',
    },
    composer: null,
    run: { active: true, turn_id: 'turn-1' },
  }));
  await ctrl.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 1);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].enrollment_id, 'enr-42');
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events[0].epoch, 2);

  // Pre-spool failure preserves pending_events
  mode = 'pre_spool_fail';
  const relayRes = await ctrl.relayPendingEvents('wc-1-lead');
  assert.equal(relayRes.relayed, 0);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 1);
});

test('connector promptEvidence permits guarded key, retained draft survives restart visibility, and locked methods never re-enter held locks', async () => {
  const heldSessionLocks = new Set();
  const heldHookLocks = new Set();

  const adapter = {
    promptEvidence: (_session, pane) => {
      const parsed = JSON.parse(pane);
      return parsed.prompt || null;
    },
  };

  const sessions = {
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      terminal_enrolled: true,
      enrollment_id: 'enr-9',
    },
  };
  const dir = makeTempSync('lead-terminal-locks-');
  const sessionsFile = path.join(dir, 'sessions.json');
  fs.writeFileSync(sessionsFile, JSON.stringify(sessions, null, 2));
  const panes = new Map();
  panes.set('wc-1-lead', JSON.stringify({
    prompt: {
      recognized: true,
      scope: 'permission_prompt',
      request_id: 'req-conn-1',
      action: 'Allow once',
      action_visible: true,
      allowed_actions: ['Allow once', 'Deny'],
      content_text: 'Connector evidence',
    },
  }));
  const sentKeys = [];

  async function strictSessionLock(name, fn) {
    if (heldSessionLocks.has(name)) throw new Error(`reentrant session lock on ${name}`);
    heldSessionLocks.add(name);
    try { return await fn(); } finally { heldSessionLocks.delete(name); }
  }
  async function strictHookLock(name, fn) {
    if (heldHookLocks.has(name)) throw new Error(`reentrant hook lock on ${name}`);
    heldHookLocks.add(name);
    try { return await fn(); } finally { heldHookLocks.delete(name); }
  }

  const ctrl = createLeadTerminalController({
    getSession: (n) => sessions[n] || null,
    getSessions: () => Object.values(sessions),
    getAdapter: () => adapter,
    withSessionLock: strictSessionLock,
    withHookLock: strictHookLock,
    persistSessions: async () => fs.writeFileSync(sessionsFile, JSON.stringify(sessions, null, 2)),
    pane: (n) => panes.get(n),
    tmux: (args) => { if (args[0] === 'send-keys') sentKeys.push(args[3]); return { ok: true }; },
    emitEvent: async () => {},
  });

  // Positive connector promptEvidence enables guarded permit
  await ctrl.observePane('wc-1-lead', { waitRelay: true });
  const perm = getPublicMetadata(sessions['wc-1-lead']).permission_prompt;
  assert.equal(perm.id, 'req-conn-1');
  const res = await ctrl.handleKey('wc-1-lead', { keys: 'Enter', permission_prompt: perm });
  assert.equal(res.ok, true);
  assert.deepEqual(sentKeys, ['Enter']);

  // Locked methods run cleanly inside already-held non-reentrant locks
  await strictSessionLock('wc-1-lead', () => strictHookLock('wc-1-lead', async () => {
    await ctrl.onUnscopedPromptNotificationLocked(sessions['wc-1-lead']);
    await ctrl.setOwnedDraftLocked(sessions['wc-1-lead'], { receipt_id: 'rcpt-vis', draft_text: 'SECRET_DRAFT_TEXT' });
    await ctrl.setClaudeRecallGuardLocked(sessions['wc-1-lead'], { receipt_id: 'rcpt-vis', state: 'queued_in_provider' });
    const clearRes = await ctrl.clearPromptIfOwnedLocked(sessions['wc-1-lead'], { prompt_id: 'req-conn-1', pane_generation: 1 });
    assert.equal(clearRes.cleared, true);
  }));

  // Retained draft survives restart and remains visible in public metadata without leaking draft text
  const restartedSessions = JSON.parse(fs.readFileSync(sessionsFile, 'utf8'));
  const restartedMeta = getPublicMetadata(restartedSessions['wc-1-lead']);
  assert.deepEqual(restartedMeta.owned_draft, {
    receipt_id: 'rcpt-vis',
    pane_generation: 1,
    possible_enter: false,
  });
  assert.equal(JSON.stringify(restartedMeta).includes('SECRET_DRAFT_TEXT'), false);
});

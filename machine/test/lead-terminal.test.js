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
        sentKeys.push({ target: args[2], keys: args.at(-1) });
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

// Real Codex adapter over synthetic panes derived from the rust-v0.172.0 rate-limit picker snapshot.
const codexAdapter = require('../../connectors/codex/machine');
const pickerPane = name => fs.readFileSync(path.join(__dirname, 'fixtures/codex-picker', name), 'utf8');
const PERMISSION_PANE = 'Would you like to run the following command?\n  ls -la\n› 1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)\nPress enter to confirm or esc to cancel\n';
const IDLE_PANE = '› Ask Codex to do anything\n  ? for shortcuts\n';

function pickerHarness(pane, extra = {}) {
  return createHarness({
    'wc-1-lead': { name: 'wc-1-lead', role: 'lead', cli: 'codex', thread_id: 'th-1', status: 'ready', pane_generation: 3, terminal_enrolled: true },
  }, { adapters: { codex: codexAdapter }, panes: { 'wc-1-lead': pane }, ...extra });
}
const captured = meta => ({ scope: meta.scope, label: meta.label, id: meta.id, action: meta.action, pane_generation: meta.pane_generation, epoch: meta.epoch, action_row: meta.action_row });

test('the model picker is a scoped Back action that never reaches the hub permission-card path', async () => {
  const h = pickerHarness(pickerPane('selected-2.txt'));
  const opened = await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(opened.relayNeeded, false);
  const meta = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  assert.deepEqual({ ...meta, id: 'x' }, { id: 'x', action: 'cancel', action_visible: true, action_row: 10, pane_generation: 3, scope: 'model_picker', label: 'Back', epoch: 1 });
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 0);
  assert.deepEqual(h.emittedEvents, []);
  // Moving the selection invalidates the Back action from the old frame.
  h.panes.set('wc-1-lead', pickerPane('selected-3.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const selected = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  assert.notEqual(selected.id, meta.id);
  assert.equal(selected.epoch, meta.epoch + 1);
  await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: captured(meta) }), err => err.reason === 'prompt_id_mismatch');
  assert.deepEqual(h.sentKeys, []);

  // Explicit Escape closes the picker with exactly one key and relays nothing.
  const done = await h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: captured(selected) });
  assert.equal(done.kind, 'permission_response');
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Escape' }]);
  // Picker clears once the composer returns; no clear event reaches the hub either.
  h.panes.set('wc-1-lead', IDLE_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt, null);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.pending_events.length, 0);
  assert.deepEqual(h.emittedEvents, []);
});

test('Back refuses stale, mismatched, offscreen, unscoped, other-generation, Archive and non-Escape input with zero keys', async () => {
  let fenced = false;
  const h = pickerHarness(pickerPane('selected-1.txt'), { archiveFenced: () => fenced });
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  const refuse = async (request, reason) => {
    await assert.rejects(() => h.controller.handleKey('wc-1-lead', request), err => err.status === 409 && err.no_effect === true && err.reason === reason, `${reason} ${JSON.stringify(request)}`);
    assert.equal(h.sentKeys.length, 0, reason);
  };
  // Unscoped input of any kind, including Escape, Enter and plain text, is blocked.
  for (const keys of ['Escape', 'Enter', 'C-m', 'Down', '2', 'a']) await refuse({ keys }, 'prompt_scope_required');
  // Any key but Escape, even scoped and exact.
  for (const keys of ['Enter', 'C-m', 'Tab', 'Down', '2', 'C-c']) await refuse({ keys, permission_prompt: captured(meta) }, 'key_not_permitted_for_action');
  // Stale id, epoch, generation, action and row.
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), id: 'ep:3:1:old' } }, 'prompt_id_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), epoch: 0 } }, 'prompt_epoch_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), epoch: undefined } }, 'prompt_epoch_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), pane_generation: 2 } }, 'pane_generation_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), action: 'reject' } }, 'selected_action_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), action_row: meta.action_row + 1 } }, 'selected_action_row_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), action_row: undefined } }, 'selected_action_row_mismatch');
  // The captured scope must be the active and live scope, and a label other than Back is not this action.
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), scope: undefined } }, 'prompt_scope_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), scope: 'permission_prompt' } }, 'prompt_scope_mismatch');
  await refuse({ keys: 'Escape', permission_prompt: { ...captured(meta), label: 'Cancel' } }, 'prompt_scope_mismatch');
  // A permission-scoped request cannot answer the picker.
  await refuse({ keys: 'Enter', permission_prompt: { id: meta.id, action: 'approve_once', pane_generation: 3, epoch: 1, action_row: meta.action_row } }, 'selected_action_mismatch');
  // Footer drawn partially: the row is no longer offered.
  const full = pickerPane('selected-1.txt');
  h.panes.set('wc-1-lead', full.replace(/\n  enter select · esc back\n$/, '\n'));
  await refuse({ keys: 'Escape', permission_prompt: captured(meta) }, 'no_recognized_prompt');
  assert.equal(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt, null);
  // The footer moved to a different visible row and the old identity is stale.
  h.panes.set('wc-1-lead', full.replace('\n\n  enter select', '\n\n\n\n  enter select'));
  await refuse({ keys: 'Escape', permission_prompt: captured(meta) }, 'prompt_id_mismatch');
  assert.ok(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt.epoch > meta.epoch);
  // A different picker or an ordinary composer now.
  h.panes.set('wc-1-lead', IDLE_PANE);
  await refuse({ keys: 'Escape', permission_prompt: captured(meta) }, 'no_recognized_prompt');
  // Back on the screen, but the Archive fence is up.
  h.panes.set('wc-1-lead', full);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const live = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  fenced = true;
  await refuse({ keys: 'Escape', permission_prompt: captured(live) }, 'thread_archiving');
  fenced = false;
  // A pane replacement: the old generation's action is refused.
  h.sessions['wc-1-lead'].pane_generation = 4;
  await refuse({ keys: 'Escape', permission_prompt: captured(live) }, 'pane_generation_mismatch');
});

test('a partly drawn picker blocks automated input and offers no key', async () => {
  const h = pickerHarness(pickerPane('selected-1.txt').replace(/\n  enter select · esc back\n$/, '\n'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt, null);
  for (const check of [h.controller.checkComposerForEnterLocked, h.controller.checkComposerForPasteLocked]) {
    const r = check(h.sessions['wc-1-lead'], h.panes.get('wc-1-lead'), codexAdapter, { allowPasteIndicator: true });
    assert.equal(r.ok, false);
  }
  await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: { id: 'ep:3:1:x', action: 'cancel', pane_generation: 3, epoch: 1, action_row: 10 } }), err => err.reason === 'no_recognized_prompt');
  assert.equal(h.sentKeys.length, 0);
});

test('both lead input gates report the picker as blocked, with no composer, and a ready composer still passes', async () => {
  const h = pickerHarness(IDLE_PANE);
  const session = h.sessions['wc-1-lead'];
  for (const name of ['selected-1.txt', 'selected-2.txt', 'selected-3.txt', 'wrapped.txt']) {
    const pane = pickerPane(name);
    const enter = h.controller.checkComposerForEnterLocked(session, pane, codexAdapter, { allowPasteIndicator: true });
    assert.equal(enter.ok, false, name);
    assert.equal(enter.reason, 'prompt_open', name);
    const paste = h.controller.checkComposerForPasteLocked(session, pane, codexAdapter);
    assert.equal(paste.ok, false, name);
  }
  assert.equal(h.controller.checkComposerForPasteLocked(session, IDLE_PANE, codexAdapter).ok, true);
  // A genuine paste indicator remains acceptable for the first Enter.
  assert.equal(h.controller.checkComposerForEnterLocked(session, '› [Pasted Content 4500 chars]\n  ? for shortcuts\n', codexAdapter, { allowPasteIndicator: true }).ok, true);
});

test('an actual Codex permission prompt keeps its card, epoch and key behaviour', async () => {
  const h = pickerHarness(PERMISSION_PANE);
  const opened = await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(opened.relayNeeded, true);
  const meta = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  assert.equal(meta.action, 'approve_once');
  assert.equal(meta.scope, undefined);
  assert.equal(meta.label, undefined);
  assert.equal(h.emittedEvents.filter(e => e.type === 'prompt' && e.notification_type === 'permission_prompt').length, 1);
  await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys: 'Enter' }), err => err.reason === 'prompt_scope_required');
  // Permission answers need no row or epoch.
  const ok = await h.controller.handleKey('wc-1-lead', { keys: 'Enter', permission_prompt: { id: meta.id, action: meta.action, pane_generation: 3 } });
  assert.equal(ok.kind, 'permission_response');
  h.panes.set('wc-1-lead', IDLE_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(h.emittedEvents.filter(e => e.type === 'prompt-cleared').length, 1);
});

test('a partly drawn picker takes no unscoped key of any kind and offers no scoped one', async () => {
  const h = pickerHarness(pickerPane('selected-1.txt').replace(/\n  enter select · esc back\n$/, '\n'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  for (const keys of ['Down', 'Up', 'Left', 'Right', 'Space', 'Tab', 'Home', 'a', '2', 'y', 'Enter', 'C-m', 'Escape', 'C-c', 'C-p']) {
    await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys }), err => err.status === 409 && err.no_effect === true && err.reason === 'prompt_scope_required', keys);
    await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys, interrupt: { pane_generation: 3, turn_id: 't1' } }), err => err.no_effect === true, keys);
  }
  assert.equal(h.sentKeys.length, 0);
  // A full picture drawn partly (no provable Back row) is the same partial picture.
  h.panes.set('wc-1-lead', pickerPane('wrapped-gap.txt'));
  for (const keys of ['Down', 'Space', 'Escape']) {
    await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys }), err => err.reason === 'prompt_scope_required', keys);
  }
  assert.equal(h.sentKeys.length, 0);
  // Other surfaces keep their path: an ordinary composer takes navigation keys.
  h.panes.set('wc-1-lead', IDLE_PANE);
  await h.controller.handleKey('wc-1-lead', { keys: 'Down' });
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Down' }]);
});

test('wrapped footer: Back is the row that exposes "esc back", and an unprovable row authorizes nothing', async () => {
  const h = pickerHarness(pickerPane('wrapped.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  assert.equal(meta.action_row, 14);
  // The "enter select" row (13) is not the action row.
  await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: { ...captured(meta), action_row: 13 } }), err => err.reason === 'selected_action_row_mismatch');
  assert.equal(h.sentKeys.length, 0);
  await h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: captured(meta) });
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Escape' }]);

  const g = pickerHarness(pickerPane('wrapped-after-dot.txt'));
  await g.controller.observePane('wc-1-lead', { waitRelay: true });
  const gm = getPublicMetadata(g.sessions['wc-1-lead']).permission_prompt;
  assert.equal(gm.action_row, 11);
  await assert.rejects(() => g.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: { ...captured(gm), action_row: 10 } }), err => err.reason === 'selected_action_row_mismatch');
  assert.equal(g.sentKeys.length, 0);

  // No provable Back row: no snapshot action, so there is nothing to send.
  const u = pickerHarness(pickerPane('wrapped-gap.txt'));
  await u.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(getPublicMetadata(u.sessions['wc-1-lead']).permission_prompt, null);
  await assert.rejects(() => u.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: { id: 'ep:3:1:x', scope: 'model_picker', label: 'Back', action: 'cancel', pane_generation: 3, epoch: 1, action_row: 14 } }), err => err.reason === 'no_recognized_prompt');
  assert.equal(u.sentKeys.length, 0);
});

test('a picker that changes while the final observation is being saved gets no key', async () => {
  const hooks = {};
  const h = pickerHarness(pickerPane('selected-1.txt'), { onPersist: async s => { await hooks.persist?.(s); } });
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const meta = getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt;
  const lt = () => h.sessions['wc-1-lead'].lead_terminal;
  const moved = pickerPane('selected-1.txt').replace('\n\n  enter select', '\n\n\n\n  enter select');
  const otherModel = pickerPane('selected-1.txt').replace(/gpt-6-luna/g, 'gpt-6-sol');
  const newSelection = pickerPane('selected-2.txt');
  for (const [change, reason] of [[IDLE_PANE, 'no_recognized_prompt'], [moved, 'selected_action_row_mismatch'], [otherModel, 'prompt_content_mismatch'], [newSelection, 'prompt_content_mismatch']]) {
    h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
    let saves = 0;
    // Save 1 (the dismissal) forces the next observation to save too; the screen changes during that second save.
    hooks.persist = async () => {
      saves += 1;
      if (saves === 1) lt().pending_observation = true;
      if (saves === 2) h.panes.set('wc-1-lead', change);
    };
    await assert.rejects(() => h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: captured(meta) }), err => err.status === 409 && err.no_effect === true && err.reason === reason, reason);
    assert.ok(saves >= 2, 'the screen did change during an awaited save');
    assert.equal(h.sentKeys.length, 0, reason);
    hooks.persist = null;
    // Put the original picker back so the next change starts from the same state.
    h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
    await h.controller.observePane('wc-1-lead', { waitRelay: true });
    Object.assign(meta, getPublicMetadata(h.sessions['wc-1-lead']).permission_prompt);
  }
  // With no change during the save, the same request sends exactly one Escape.
  h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
  let saves = 0;
  hooks.persist = async () => { saves += 1; if (saves === 1) lt().pending_observation = true; };
  await h.controller.handleKey('wc-1-lead', { keys: 'Escape', permission_prompt: captured(meta) });
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Escape' }]);
});

test('a picker that replaces a tracked permission prompt leaves its card to the ordinary clear, with no picker events', async () => {
  const h = pickerHarness(PERMISSION_PANE);
  const session = h.sessions['wc-1-lead'];
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const perm = getPublicMetadata(session).permission_prompt;
  const promptEvents = () => h.emittedEvents.filter(e => e.type === 'prompt' || e.type === 'prompt-cleared');
  assert.deepEqual(promptEvents().map(e => [e.type, e.prompt_id]), [['prompt', perm.id]]);

  // The picker replaces it on screen: the snapshot offers Back, the permission card is still tracked, nothing new is relayed.
  h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const back = getPublicMetadata(session).permission_prompt;
  assert.equal(back.scope, 'model_picker');
  assert.notEqual(back.id, perm.id);
  assert.equal(promptEvents().length, 1);
  assert.equal(session.lead_terminal.held_prompt.id, perm.id);

  // The picker clears into a composer: the permission prompt settles through its one ordinary prompt-cleared event.
  h.panes.set('wc-1-lead', IDLE_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(getPublicMetadata(session).permission_prompt, null);
  assert.equal(session.lead_terminal.held_prompt, null);
  assert.deepEqual(promptEvents().map(e => [e.type, e.prompt_id]), [['prompt', perm.id], ['prompt-cleared', perm.id]]);
  assert.equal(h.emittedEvents.some(e => e.prompt_id === back.id), false);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(promptEvents().length, 2);
});

test('a permission prompt covered by a picker settles through the matched clear, and returns without a second card', async () => {
  const h = pickerHarness(PERMISSION_PANE);
  const session = h.sessions['wc-1-lead'];
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const perm = getPublicMetadata(session).permission_prompt;
  h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const back = getPublicMetadata(session).permission_prompt;
  const types = () => h.emittedEvents.filter(e => e.type === 'prompt' || e.type === 'prompt-cleared').map(e => [e.type, e.prompt_id]);

  // The same permission prompt on screen again is the same card: no new epoch event, the permission action is back.
  h.panes.set('wc-1-lead', PERMISSION_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.equal(getPublicMetadata(session).permission_prompt.id, perm.id);
  assert.equal(session.lead_terminal.held_prompt, null);
  assert.deepEqual(types(), [['prompt', perm.id]]);

  // Cover it again and settle it by the matched turn-end clear (the existing service call): picker and card both settle.
  h.panes.set('wc-1-lead', pickerPane('selected-2.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const again = getPublicMetadata(session).permission_prompt;
  assert.equal(again.scope, 'model_picker');
  const active = session.lead_terminal.active_prompt;
  const res = await h.controller.clearPromptIfOwnedLocked(session, { prompt_id: active.id, pane_generation: 3, turn_id: null, epoch: active.epoch, reason: 'turn-ended' });
  assert.equal(res.cleared, true);
  assert.equal(res.relayNeeded, true);
  await h.controller.relayPendingEvents('wc-1-lead');
  assert.deepEqual(types(), [['prompt', perm.id], ['prompt-cleared', perm.id]]);
  assert.equal(session.lead_terminal.held_prompt, null);
  assert.equal(h.emittedEvents.some(e => e.prompt_id === back.id || e.prompt_id === active.id), false);
});

test('a different permission prompt replacing a picker supersedes the prompt the picker covered', async () => {
  const h = pickerHarness(PERMISSION_PANE);
  const session = h.sessions['wc-1-lead'];
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const first = getPublicMetadata(session).permission_prompt;
  h.panes.set('wc-1-lead', pickerPane('selected-1.txt'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  h.panes.set('wc-1-lead', PERMISSION_PANE.replace('ls -la', 'rm -rf build'));
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const next = getPublicMetadata(session).permission_prompt;
  assert.notEqual(next.id, first.id);
  const events = h.emittedEvents.filter(e => e.type === 'prompt' || e.type === 'prompt-cleared');
  assert.deepEqual(events.map(e => [e.type, e.prompt_id, e.supersedes_id]), [['prompt', first.id, null], ['prompt', next.id, first.id]]);
  assert.equal(session.lead_terminal.held_prompt, null);
});

test('a real permission prompt after a picker with nothing before it is an ordinary card with no superseded id', async () => {
  const h = pickerHarness(pickerPane('selected-1.txt'));
  const session = h.sessions['wc-1-lead'];
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.deepEqual(h.emittedEvents, []);
  h.panes.set('wc-1-lead', PERMISSION_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const perm = getPublicMetadata(session).permission_prompt;
  assert.equal(perm.scope, undefined);
  assert.deepEqual(h.emittedEvents.map(e => [e.type, e.prompt_id, e.supersedes_id, e.reason]), [['prompt', perm.id, null, 'observed']]);
  // It answers by its ordinary key path with no row or epoch.
  await h.controller.handleKey('wc-1-lead', { keys: 'Enter', permission_prompt: { id: perm.id, action: perm.action, pane_generation: 3 } });
  assert.deepEqual(h.sentKeys, [{ target: 'wc-1-lead', keys: 'Enter' }]);
  h.panes.set('wc-1-lead', IDLE_PANE);
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  assert.deepEqual(h.emittedEvents.map(e => e.type), ['prompt', 'prompt-cleared']);
});

// The transfer callback is the seam supplied by T5; this fixture deliberately supplies it.
test('manual typing route fences ownership, transports literal batches, and preserves takeover across restart', async () => {
  const http = require('node:http');
  const { MachineService } = require('../service');
  const { createTerminalTyping, LEASE_MS } = require('../lib/terminal-typing');
  const service = Object.create(MachineService.prototype);
  const session = { name: 'wc-test-lead', session_instance: 'instance-a', pane_generation: 3, status: 'ready', thread_id: 'thread' };
  service.sessions = { [session.name]: session };
  service.authorize = async () => {};
  service.managed = name => { if (!service.sessions[name]) throw Object.assign(new Error('missing'), { status: 404 }); return service.sessions[name]; };
  service.archiveInputClosed = () => false;
  service.assertSuccessionInput = () => {};
  service.pane = () => 'opaque pane';
  service.withSessionLock = async (_name, fn) => fn();
  service.withHookLock = async (_name, fn) => fn();
  service.persistSessions = async () => {};
  const sent = [];
  let probes = 0;
  service.tmux = args => {
    if (args[0] === 'display-message') {
      probes++;
      assert.equal(args[3], '=wc-test-lead:');
      return { ok: true, stdout: 'wc-test-lead\t123\t@1\t%2\t0\n' };
    }
    sent.push(args);
    return { ok: true };
  };
  let time = 1000, transfers = 0;
  service.typing = createTerminalTyping(service, { now: () => time, randomUUID: () => 'boot-a', transferForManualLocked: async () => { transfers++; } });
  const server = http.createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/v1/sessions/${session.name}`;
  const get = async suffix => (await fetch(base + suffix)).json();
  const post = async body => { const response = await fetch(base + '/typing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json() }; };
  try {
    const initial = (await get('/pane')).typing;
    const common = { session_instance: initial.session_instance, pane_generation: initial.pane_generation, epoch: initial.epoch, revision: initial.revision, view: 'view-a', generation: 'gen-a' };
    const acquired = await post({ ...common, op: 'acquire' });
    assert.equal(acquired.body.typing.state, 'owned');
    assert.equal(service.typing.isActive(session), true);
    assert.throws(() => service.typing.assertUnattended(session), { code: 'typing_paused' });
    const active = { ...common, revision: acquired.body.typing.revision };
    const delayed = { ...active, view: 'view-delayed', generation: 'candidate' };
    assert.equal((await post({ ...delayed, op: 'release', cancel: true })).status, 200);
    assert.equal((await post({ ...delayed, op: 'acquire' })).body.code, 'typing_stale');
    assert.equal(service.typing.metadata(session, active.view, active.generation).state, 'owned');
    const batch = await post({ ...active, op: 'batch', seq: 1, entries: [{ text: '-hello' }, { text: ';' }, { key: 'Enter' }, { text: '世界\\;' }, { key: 'Escape' }, { key: 'C-[' }, { key: 'F12' }, { key: 'M-a' }] });
    assert.equal(batch.status, 200);
    assert.equal(probes, 2, 'one pane lookup for acquisition and one for the whole batch');
    assert.deepEqual(sent, [
      ['send-keys', '-t', '=wc-test-lead:@1.%2', '-l', '--', '-hello\\;'],
      ['send-keys', '-t', '=wc-test-lead:@1.%2', '--', 'Enter'],
      ['send-keys', '-t', '=wc-test-lead:@1.%2', '-l', '--', '世界\\\\;'],
      ...['Escape', 'C-[', 'F12', 'M-a'].map(key => ['send-keys', '-t', '=wc-test-lead:@1.%2', '--', key]),
    ]);
    assert.equal(transfers, 1);
    assert.equal(service.typing.hasTakenOver(session), true);
    assert.equal((await post({ ...active, op: 'batch', seq: 1, entries: [{ key: 'Enter' }] })).body.code, 'typing_stale');
    const rotation = await post({ ...active, op: 'rotate', next_generation: 'gen-next' });
    assert.equal(rotation.body.typing.state, 'owned');
    assert.equal((await post({ ...active, op: 'batch', seq: 2, entries: [{ key: 'Enter' }] })).body.code, 'typing_not_owner');
    const nextView = { ...active, revision: rotation.body.typing.revision, view: 'view-b', generation: 'gen-b', op: 'acquire' };
    const takeover = await post(nextView);
    assert.equal(takeover.status, 200);
    assert.equal((await post({ ...active, op: 'release' })).body.code, 'typing_not_owner');
    assert.equal((await get('/pane?typing_view=view-a&typing_generation=gen-a')).typing.state, 'busy');
    const b = { ...nextView, revision: takeover.body.typing.revision };
    time += LEASE_MS;
    assert.equal((await get('/pane?typing_view=view-b&typing_generation=gen-b')).typing.state, 'expired');
    assert.equal((await post({ ...b, op: 'batch', seq: 1, entries: [{ key: 'Enter' }] })).body.code, 'typing_expired');
    const lostAck = { ...b, generation: 'no-ack', revision: (await get('/pane')).typing.revision };
    assert.equal((await post({ ...lostAck, op: 'acquire' })).status, 200);
    assert.equal((await post({ ...lostAck, op: 'release', cancel: true })).body.typing.state, 'idle');
    assert.equal((await post({ ...lostAck, op: 'batch', seq: 1, entries: [{ key: 'Enter' }] })).body.code, 'typing_not_owner');
    const replacement = createTerminalTyping(service, { randomUUID: () => 'boot-b', transferForManualLocked: async () => {} });
    assert.equal(replacement.hasTakenOver(session), true);
    assert.equal(replacement.hasTakenOver({ ...session, pane_generation: 4 }), false);
    service.typing = replacement;
    assert.equal((await post({ ...b, op: 'acquire' })).body.code, 'typing_stale');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('manual batch refuses invalid input and rechecks lifecycle before every write', async () => {
  const { createTerminalTyping } = require('../lib/terminal-typing');
  const session = { name: 'wc-test', session_instance: 'one', pane_generation: 1, status: 'ready', thread_id: 'thread' };
  let closed = false; const sent = [];
  const svc = {
    sessions: { [session.name]: session },
    managed: () => session,
    archiveInputClosed: () => closed,
    assertSuccessionInput() {},
    withSessionLock: (_n, f) => f(),
    withHookLock: (_n, f) => f(),
    persistSessions: async () => {},
    tmux: args => {
      if (args[0] === 'display-message') return { ok: true, stdout: 'wc-test\t123\t@1\t%2\t0\n' };
      sent.push(args);
      closed = true;
      return { ok: true };
    },
  };
  const typing = createTerminalTyping(svc, { randomUUID: () => 'boot', transferForManualLocked: async () => {} });
  const a = { session_instance: 'one', pane_generation: 1, epoch: 'boot', revision: 0, view: 'v', generation: 'g' };
  const acquired = await typing.execute(session.name, { ...a, op: 'acquire' });
  const active = { ...a, revision: acquired.typing.revision };
  await assert.rejects(typing.execute(session.name, { ...active, op: 'batch', seq: 1, entries: [{ text: 'x\n' }] }), { status: 400 });
  await assert.rejects(typing.execute(session.name, { ...active, op: 'batch', seq: 1, entries: [{ text: 'a' }, { key: 'Enter' }] }), { code: 'typing_stale' });
  assert.equal(sent.length, 1);
});

test('real isolated tmux preserves literal bytes and keeps a split batch on its original pane', async () => {
  const { spawnSync } = require('node:child_process');
  const { randomUUID } = require('node:crypto');
  const { setTimeout: delay } = require('node:timers/promises');
  const { MachineService } = require('../service');
  const { createTerminalTyping } = require('../lib/terminal-typing');
  const socket = `wc-typing-${randomUUID()}`;
  const dir = makeTempSync('typing-tmux-');
  const first = path.join(dir, 'first');
  const second = path.join(dir, 'second');
  const tmux = (...args) => {
    const result = spawnSync('tmux', ['-L', socket, '-f', '/dev/null', ...args], { encoding: 'utf8', timeout: 2000 });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result.stdout.trim();
  };
  async function waitFor(predicate) {
    const deadline = Date.now() + 2000;
    while (!predicate() && Date.now() < deadline) await delay(10);
    assert.ok(predicate(), 'timed out waiting for isolated pane cat');
  }

  // Run the real service boundary with only the tmux socket selection replaced.
  fs.writeFileSync(path.join(dir, 'tmux'), '#!/bin/sh\nPATH=$WC_TEST_ORIGINAL_PATH\nexport PATH\nexec tmux -L "$WC_TEST_TMUX_SOCKET" -f /dev/null "$@"\n', { mode: 0o700 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, WC_TEST_ORIGINAL_PATH: process.env.PATH, WC_TEST_TMUX_SOCKET: socket };
  const name = 'wc-test-real';
  const session = { name, session_instance: 'real', pane_generation: 1, status: 'ready', thread_id: 'thread', idle_backstop: { submitted_since: false } };
  const svc = Object.create(MachineService.prototype);
  svc.sessions = { [name]: session };
  svc.archiveInputClosed = () => false;
  svc.withSessionLock = (_n, f) => f();
  svc.withHookLock = (_n, f) => f();
  svc.persistSessions = async () => {};
  const activity = [];
  svc.activity = { input: target => activity.push(target) };
  let fenceAtWrite = false;
  let physicalWrites = 0;
  let probes = 0;
  let otherPane;
  svc.tmux = args => {
    const isWrite = args[0] === 'send-keys';
    if (isWrite) physicalWrites++;
    if (args[0] === 'display-message') probes++;
    svc.archiveFenced = () => fenceAtWrite && isWrite;
    const result = MachineService.prototype.tmux.call(svc, args, { env, timeout: 2000 });
    if (isWrite && physicalWrites === 1) {
      assert.equal(session.idle_backstop.submitted_since, false);
      tmux('select-pane', '-t', otherPane);
    }
    return result;
  };
  const typing = createTerminalTyping(svc, { transferForManualLocked: async () => {} });
  const cat = file => ['sh', '-c', 'stty raw -echo && exec cat > "$1"', 'sh', file];
  try {
    tmux('new-session', '-d', '-s', name, ...cat(first));
    otherPane = tmux('split-window', '-d', '-P', '-F', '#{pane_id}', '-t', `=${name}:`, ...cat(second));
    await waitFor(() => fs.existsSync(first) && fs.existsSync(second));
    const common = { ...typing.metadata(session), view: 'real-view', generation: 'first' };
    const acquired = await typing.execute(name, { ...common, op: 'acquire' });
    const active = { ...common, revision: acquired.typing.revision };
    await typing.execute(name, { ...active, op: 'batch', seq: 1,
      entries: [{ text: 'Enter' }, { key: 'Escape' }, { text: '-lead;inside' }, { text: ';' }, { key: 'C-m' }, { text: '世界\\;' }, { key: 'Escape' }, { key: 'C-[' }, { text: 'end\\' }] });
    const expected = Buffer.from('Enter\x1b-lead;inside;\r世界\\;\x1b\x1bend\\');
    await waitFor(() => fs.statSync(first).size >= expected.length);
    assert.deepEqual(fs.readFileSync(first), expected);
    assert.equal(fs.statSync(second).size, 0);
    assert.equal(probes, 2);
    assert.equal(physicalWrites, 8);
    assert.deepEqual(activity, Array(8).fill(name));
    assert.equal(session.idle_backstop.submitted_since, true);

    await assert.rejects(typing.execute(name, { ...active, op: 'batch', seq: 2, entries: [{ key: 'Enter' }] }), { code: 'typing_stale' });
    assert.equal(physicalWrites, 8);
    const next = { ...typing.metadata(session), view: common.view, generation: 'second' };
    const reacquired = await typing.execute(name, { ...next, op: 'acquire' });
    fenceAtWrite = true;
    await assert.rejects(typing.execute(name, { ...next, revision: reacquired.typing.revision, op: 'batch', seq: 1, entries: [{ text: 'blocked' }] }), { status: 409 });
    assert.equal(physicalWrites, 9);
    assert.equal(activity.length, 8);
    assert.equal(fs.statSync(second).size, 0);
    fenceAtWrite = false;
    await assert.rejects(typing.execute(name, { ...next, revision: reacquired.typing.revision, op: 'batch', seq: 2, entries: [{ key: 'Enter' }] }), /rotate typing generation/);
    assert.equal(physicalWrites, 9);
  } finally {
    spawnSync('tmux', ['-L', socket, 'kill-server'], { timeout: 2000 });
  }
});

test('manual scoped action rechecks its ownership fence immediately before the key', async () => {
  const h = createHarness({ 'wc-1-lead': { name: 'wc-1-lead', role: 'lead', cli: 'claude', thread_id: 'th-1', status: 'ready', pane_generation: 2, terminal_enrolled: true, turn_active: true, active_turn_id: 'turn-1' } }, {
    observePane: makeFakeObserver(),
    panes: { 'wc-1-lead': JSON.stringify({ focus: 'prompt', prompt: { recognized: true, scope: 'permission_prompt', request_id: 'req-10', action: 'Deny', action_visible: true, allowed_actions: ['Deny'], content_text: 'Run command?' }, composer: null, run: { active: true, turn_id: 'turn-1' } }) },
  });
  await h.controller.observePane('wc-1-lead', { waitRelay: true });
  const manual = {
    beforeWrite() { throw Object.assign(new Error('ownership changed'), { code: 'typing_not_owner' }); },
    target: '=wc-1-lead:@1.%2',
    capture: () => h.panes.get('wc-1-lead'),
  };
  await assert.rejects(h.controller.handleKeyLocked(h.sessions['wc-1-lead'], { keys: 'Enter', permission_prompt: { id: 'req-10', action: 'Deny', pane_generation: 2 } }, { needed: false }, manual), { code: 'typing_not_owner' });
  assert.equal(h.sentKeys.length, 0);
  assert.equal(h.sessions['wc-1-lead'].lead_terminal.active_prompt.pending_dismissal, null);
  const result = await h.controller.handleKeyLocked(h.sessions['wc-1-lead'], { keys: 'Enter', permission_prompt: { id: 'req-10', action: 'Deny', pane_generation: 2 } }, { needed: false }, { ...manual, beforeWrite() {} });
  assert.equal(result.result.kind, 'permission_response');
  assert.deepEqual(h.sentKeys, [{ target: '=wc-1-lead:@1.%2', keys: 'Enter' }]);
});

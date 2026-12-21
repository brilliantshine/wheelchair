'use strict';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { MachineService } = require('../service.js');
const connectors = require('../../connectors');
const { makeTemp } = require('../../test-support/run-dir');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';

async function write(file, data, mode) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data, { mode });
}

async function port() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

async function setupService(root, { paneText = readyClaude, serviceOptions = {} } = {}) {
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const instance = new MachineService({
    win: noWsl,
    stateDir: state,
    host: '127.0.0.1',
    port: 0,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 25,
    submitVerifyPollMs: 5,
    idleTurnGraceMs: 0,
    ...serviceOptions,
  });
  let currentPane = paneText;
  const tmuxCalls = [];
  let liveSet = new Set(['wc-t-lead']);
  let enterShouldFail = false;
  let pasteShouldFail = false;
  instance.pane = () => currentPane;
  instance.liveTmux = () => liveSet;
  instance.tmux = (args, opts) => {
    tmuxCalls.push({ args, input: opts?.input });
    if (args[0] === 'paste-buffer' && pasteShouldFail) return { ok: false, status: 1, stdout: '', stderr: 'paste failed' };
    if (args[0] === 'send-keys' && args.includes('Enter') && enterShouldFail) return { ok: false, status: 1, stdout: '', stderr: 'enter failed' };
    if (args[0] === 'kill-session') {
      const idx = args.indexOf('-t');
      const target = idx >= 0 ? String(args[idx + 1] || '').replace(/^=/, '') : '';
      if (target) liveSet?.delete(target);
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${instance.server.address().port}`,
    tmuxCalls,
    setPane: v => { currentPane = v; },
    setLive: s => { liveSet = s; },
    setEnterFail: v => { enterShouldFail = v; },
    setPasteFail: v => { pasteShouldFail = v; },
    async close() {
      instance.server.closeAllConnections?.();
      await new Promise(resolve => instance.server.close(resolve));
    },
  };
}

async function api(env, method, endpoint, body, headers = hubHeader) {
  const response = await fetch(`${env.base}${endpoint}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function seedLead(env, overrides = {}) {
  const name = overrides.name || 'wc-t-lead';
  const session = {
    name,
    role: 'lead',
    cli: 'claude',
    account: 'default-claude',
    account_dir: null,
    thread_id: 't',
    token: 'tok-1',
    status: 'ready',
    pane_generation: 1,
    session_instance: 'inst-1',
    worktree: path.dirname(env.state),
    created_at: new Date().toISOString(),
    ...overrides,
  };
  env.instance.sessions[name] = session;
  return session;
}

test('a protocol probe before enrollment preserves the legacy turn and limit hook path', async () => {
  const env = await setupService(await makeTemp('lead-integ-legacy-probe-'));
  try {
    const session = seedLead(env, { turn_active: true });
    const status = await api(env, 'GET', '/v1/lead-input/wc-t-lead');
    assert.equal(status.status, 200);
    assert.equal(status.body.enrolled, false);

    const result = await env.instance.hook(session.name, { type: 'limit-hit', source_id: 'legacy-failure' }, { spooled: true });
    assert.equal(result.ok, true);
    assert.equal(result.event.type, 'limit-hit');
    assert.equal(result.event.turn_end_seq, 1);
    assert.ok(Date.parse(result.event.limited_until) > Date.now());
    assert.equal(session.turn_active, false);
    assert.deepEqual(session.lead_input.pending_candidates, {});
  } finally {
    await env.close();
  }
});

test('pane & keys integration: same-pane metadata, GET /v1/sessions redaction, compaction approval, unscoped legacy prompt invalidation, and archive lock', async () => {
  const root = await makeTemp('lead-integ-1-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origObserve = adapter.observeTerminalState;
  adapter.observeTerminalState = (s, p) => {
    if (p.includes('Do you want to proceed?')) {
      return {
        focus: 'prompt',
        prompt: {
          recognized: true,
          scope: 'permission_prompt',
          request_id: 'req-1',
          action: '1. Yes',
          action_visible: true,
          action_line: 1,
          allowed_actions: ['1. Yes', '2. No'],
          action_keys: { '1. Yes': ['Enter'] },
          content_text: 'Do you want to proceed?',
        },
        composer: null,
        run: null,
      };
    }
    return { focus: 'composer', composer: { found: true, focused: true, empty: true }, run: null };
  };
  try {
    const sess = seedLead(env);
    const enroll = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'enr-1' });
    assert.equal(enroll.status, 200);

    // 1. Ordinary session projection hides lead_input & lead_terminal
    const list = await api(env, 'GET', '/v1/sessions');
    assert.equal(list.status, 200);
    const pub = list.body.find(s => s.name === 'wc-t-lead');
    assert.ok(pub);
    assert.equal('lead_input' in pub, false);
    assert.equal('lead_terminal' in pub, false);

    // 2. Unscoped legacy prompt notification on enrolled session is invalidated (no prompt_open, no unscoped open event)
    const legacyHook = await env.instance.hook('wc-t-lead', { type: 'prompt', notification_type: 'permission_prompt' });
    assert.equal(legacyHook.ignored, true);
    assert.equal(sess.prompt_open, undefined);
    assert.equal(sess.lead_terminal?.pending_observation, true);

    // 3. Authenticated pane endpoint observes the very same captured pane and returns permission_prompt metadata
    const promptPane = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\n';
    env.setPane(`\x1b[32m${promptPane}\x1b[0m`);
    const paneRes = await api(env, 'GET', '/v1/sessions/wc-t-lead/pane');
    assert.equal(paneRes.status, 200);
    assert.ok(paneRes.body.pane.includes('Do you want to proceed?'));
    assert.ok(paneRes.body.permission_prompt);
    assert.equal(paneRes.body.permission_prompt.pane_generation, 1);
    assert.equal(paneRes.body.permission_prompt.action_row, 1);
    const capturedPrompt = paneRes.body.permission_prompt;

    // 4. Missing or old scoped keys are refused with structured refusal/guidance and send zero keys
    const callsBefore = env.tmuxCalls.length;
    const unscoped = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'Enter' });
    assert.equal(unscoped.status, 409);
    assert.equal(unscoped.body.refused, true);
    assert.equal(unscoped.body.no_effect, true);
    assert.equal(unscoped.body.reason, 'prompt_scope_required');
    assert.equal(env.tmuxCalls.length, callsBefore);

    const oldScope = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Enter',
      permission_prompt: { ...capturedPrompt, id: 'stale-prompt-id' },
    });
    assert.equal(oldScope.status, 409);
    assert.equal(oldScope.body.refused, true);
    assert.equal(oldScope.body.no_effect, true);
    assert.equal(env.tmuxCalls.length, callsBefore);

    // 5. Compaction blocks unrelated keys, but allows positively matched permission_prompt approval
    sess.compacting = { started_at: Date.now(), cancelling: false, error: null };
    const unrelatedWhileCompact = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'a' });
    assert.equal(unrelatedWhileCompact.status, 409);

    const approveWhileCompact = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Enter',
      permission_prompt: capturedPrompt,
    });
    assert.equal(approveWhileCompact.status, 200);
    assert.equal(approveWhileCompact.body.kind, 'permission_response');
    assert.equal(approveWhileCompact.body.no_turn_change, true);
    assert.equal(approveWhileCompact.body.compacting, true);
    sess.compacting = null;

    // 6. Prompt clears on next poll/pane capture and relays durable prompt-cleared event
    env.setPane(readyClaude);
    const afterClear = await api(env, 'GET', '/v1/sessions/wc-t-lead/pane');
    assert.equal(afterClear.status, 200);
    assert.equal(afterClear.body.permission_prompt, null);

    // 7. GET /v1/status advertises lead_input_protocol: 1 and Archive admission blocks legacy keys & submits
    const statusRes = await api(env, 'GET', '/v1/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.lead_input_protocol, 1);

    const legacy = seedLead(env, { name: 'wc-t-legacy', thread_id: 't-arch' });
    env.instance.archivingThreads.add('t-arch');
    const archKey = await api(env, 'POST', '/v1/sessions/wc-t-legacy/keys', { keys: 'Enter' });
    assert.equal(archKey.status, 409);
    const archLegacySub = await api(env, 'POST', '/v1/sessions/wc-t-legacy/submit', { text: 'hi' });
    assert.equal(archLegacySub.status, 409);
    const archManagedSub = await api(env, 'POST', '/v1/managed-turns/wc-t-legacy/submit', { text: 'hi', submit_id: 's1' });
    assert.equal(archManagedSub.status, 409);
  } finally {
    adapter.observeTerminalState = origObserve;
    await env.close();
  }
});

test('receipt draft/recall source-of-truth, runtime interrupt stale/modal/successor refusals, restart recovery, and queued recall', async () => {
  const root = await makeTemp('lead-integ-2-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origComposer = adapter.leadInputComposer;
  const origBoundary = adapter.leadInputBoundary;
  const origTurn = adapter.leadInputTurn;
  const origEvidence = adapter.leadInputEvidence;
  const origObserve = adapter.observeTerminalState;
  let mockTurn = { turn_id: 'turn-1', turn_state: 'active' };
  let mockEvidence = { disposition: 'queued', transcript_record: { uuid: 'q-1' } };
  let mockObserve = null;
  let mockComposer = { focused: true, empty: true };
  adapter.leadInputComposer = () => mockComposer;
  adapter.leadInputBoundary = () => ({ kind: 'file', file: path.join(root, 'claude.jsonl'), offset: 0 });
  adapter.leadInputTurn = () => mockTurn;
  adapter.leadInputEvidence = () => mockEvidence;
  adapter.observeTerminalState = (s, p) => mockObserve || { focus: 'composer', composer: { found: true, focused: true, empty: true }, run: { status: mockTurn.turn_state, turn_id: mockTurn.turn_id } };

  try {
    const claudeTx = path.join(root, 'claude-tx.jsonl');
    await write(claudeTx, [
      JSON.stringify({ type: 'user', uuid: 'turn-2', origin: { kind: 'human' }, message: { role: 'user', content: 'start turn 2' } }),
    ].join('\n') + '\n');
    const sess = seedLead(env, { source_transcript: claudeTx, cli_session_id: 'cs-2' });
    const origTmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') mockComposer = { focused: true, empty: false, pasteIndicator: true };
      return origTmux(args, opts);
    };
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'enr-2' });

    // Submit Send now -> queued_in_provider -> Claude Up/C-p recall protected
    const sub = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rec-q1',
      text: 'queued follow-up',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'turn-1',
      pane_generation: 1,
      session_instance: 'inst-1',
      account: 'default-claude',
    });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.disposition, 'queued');

    const recallBlocked = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'Up' });
    assert.equal(recallBlocked.status, 409);
    assert.equal(recallBlocked.body.reason, 'claude_recall_protected');

    // Stale run on interrupt sends zero keys
    const callsBefore = env.tmuxCalls.length;
    const staleInt = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-old' },
    });
    assert.equal(staleInt.status, 409);
    assert.equal(staleInt.body.reason, 'displayed_run_mismatch');
    assert.equal(env.tmuxCalls.length, callsBefore);

    // Noisy modal during persist refuses before sending key
    const origPersist = env.instance.persistSessions.bind(env.instance);
    let modalFlip = true;
    env.instance.persistSessions = async () => {
      if (modalFlip) {
        modalFlip = false;
        mockObserve = { focus: 'modal', composer: { found: false, focused: false, empty: true } };
      }
      return origPersist();
    };
    const modalInt = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    });
    assert.equal(modalInt.status, 409);
    assert.equal(modalInt.body.reason, 'dialog_has_focus');
    assert.equal(env.tmuxCalls.length, callsBefore);
    mockObserve = null;

    // Successor started during persistence refuses before sending key
    let successorFlip = true;
    env.instance.persistSessions = async () => {
      if (successorFlip) {
        successorFlip = false;
        mockTurn = { turn_id: 'turn-2', turn_state: 'active' };
      }
      return origPersist();
    };
    const succInt = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-1' },
    });
    assert.equal(succInt.status, 409);
    assert.equal(succInt.body.reason, 'displayed_run_mismatch');
    assert.equal(env.tmuxCalls.length, callsBefore);
    env.instance.persistSessions = origPersist;

    // Valid interrupt on turn-2 -> sent -> survives restart -> reconciled to idle_confirmed
    const okInt = await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', {
      keys: 'Escape',
      interrupt: { pane_generation: 1, turn_id: 'turn-2' },
    });
    assert.equal(okInt.status, 200);
    assert.equal(okInt.body.kind, 'interrupt');
    assert.equal(okInt.body.status, 'sent');

    // Restart service and reconcile interruption on idle
    await fs.appendFile(claudeTx, `${JSON.stringify({ type: 'system', subtype: 'interrupted' })}\n`);
    await env.close();
    const env2 = await setupService(root);
    mockTurn = { turn_id: 'turn-2', turn_state: 'ended', interrupted: true };
    try {
      await env2.instance.pollReadiness();
      const settled = env2.instance.sessions['wc-t-lead']?.lead_terminal?.active_interrupt;
      assert.equal(settled?.status, 'settled');
    } finally {
      await env2.close();
    }
  } finally {
    adapter.leadInputComposer = origComposer;
    adapter.leadInputBoundary = origBoundary;
    adapter.leadInputTurn = origTurn;
    adapter.leadInputEvidence = origEvidence;
    adapter.observeTerminalState = origObserve;
  }
});

test('enrolled completion atomic snapshot, delayed predecessor non-invalidation, multi-receipt run, and pending-source replay', async () => {
  const root = await makeTemp('lead-integ-3-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origComp = adapter.leadInputCompletion;
  const origTurn = adapter.leadInputTurn;
  let compResult = { disposition: 'pending', turn_id: 'turn-old' };
  adapter.leadInputCompletion = () => compResult;
  adapter.leadInputTurn = () => ({ turn_id: 'turn-new', turn_state: 'active' });

  try {
    const sess = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'enr-3' });
    sess.lead_input.active_turn_id = 'turn-new';
    sess.turn_active = true;
    sess.managed_turn = {
      generation: 'gen-new',
      submit_id: 'rec-new',
      text_digest: 'd',
      in_flight: false,
      genuine_ended: false,
      invalidated: false,
      scan: { file: '/tmp/none', matched_turn_id: 'turn-new' },
    };
    sess.lead_input.receipts['rec-old-1'] = {
      id: 'rec-old-1', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      disposition: 'accepted', turn_id: 'turn-old', turn_state: 'active',
      handoff: { id: 'file-id', file: `${root}/gone.json`, digest: '0'.repeat(64), confirmed_at: null },
    };
    sess.lead_input.receipts['rec-old-2'] = {
      id: 'rec-old-2', kind: 'user', initial_intent: 'send_now', intent: 'send_now',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      disposition: 'accepted', turn_id: 'turn-old', turn_state: 'active',
    };
    sess.lead_input.receipts['rec-new'] = {
      id: 'rec-new', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      disposition: 'accepted', turn_id: 'turn-new', turn_state: 'active',
    };

    // Pending candidate deferred without clearing turn_active or managed_turn
    const staged = await env.instance.hook('wc-t-lead', {
      type: 'turn-ended',
      source_id: 'src-old-1',
      turn_id: 'turn-old',
      observed_at: '2026-12-06T00:00:00.000Z',
    });
    assert.equal(staged.deferred, true);
    assert.equal(sess.turn_active, true);
    assert.equal(sess.managed_turn.invalidated, false);

    // Promote pending candidate while input locks are held (no hub drain round-trip)
    compResult = { disposition: 'complete', turn_id: 'turn-old' };
    let drainCalledUnderLock = false;
    const origDrain = env.instance.drainSpool.bind(env.instance);
    env.instance.drainSpool = async (...args) => {
      drainCalledUnderLock = true;
      return origDrain(...args);
    };
    let settledEvent;
    await env.instance.withSessionLock('wc-t-lead', () =>
      env.instance.withHookLock('wc-t-lead', () =>
        require('../lib/lead-input').revisitPendingCandidates(env.instance, sess)
      )
    );
    assert.equal(drainCalledUnderLock, false);
    assert.equal(sess.lead_input.receipts['rec-old-1'].turn_state, 'ended');
    assert.equal(sess.lead_input.receipts['rec-old-1'].completion_applied, true);
    assert.deepEqual(sess.lead_input.receipts['rec-old-1'].completion.handoff, { id: 'rec-old-1', state: 'missing' });
    assert.equal(sess.lead_input.receipts['rec-old-1'].handoff.state, 'missing');
    settledEvent = sess.lead_input.receipts['rec-old-1'].completion;
    assert.deepEqual(settledEvent.handoff, { id: 'rec-old-1', state: 'missing' });
    const lookedUp = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rec-old-1');
    assert.deepEqual(lookedUp.body.handoff, settledEvent.handoff);
    assert.deepEqual(lookedUp.body.completion.handoff, settledEvent.handoff);
    assert.equal(sess.lead_input.receipts['rec-old-2'].turn_state, 'ended');
    assert.equal(sess.lead_input.receipts['rec-old-2'].completion_applied, true);
    // Newer active turn and managed_turn MUST remain untouched!
    assert.equal(sess.lead_input.receipts['rec-new'].turn_state, 'active');
    assert.equal(sess.lead_input.active_turn_id, 'turn-new');
    assert.equal(sess.turn_active, true);
    assert.equal(sess.managed_turn.invalidated, false);
    assert.equal(sess.managed_turn.generation, 'gen-new');

    // Source event dedup: replaying same source_id does not advance turn_end_seq
    const seqBefore = sess.turn_end_seq;
    await env.instance.hook('wc-t-lead', { type: 'turn-ended', source_id: 'src-old-1', turn_id: 'turn-old' });
    assert.equal(sess.turn_end_seq, seqBefore);

    sess.lead_input.receipts['rec-new'].handoff = { id: 'file-new', file: `${root}/gone.json`, digest: '0'.repeat(64), confirmed_at: new Date().toISOString() };

    // Repeated positive idle observations under grace populate candidate-specific state.stable_idle_turn_id
    const seenStableIdle = [];
    compResult = { disposition: 'pending', turn_id: 'turn-new' };
    adapter.leadInputCompletion = (_s, _ev, state) => {
      seenStableIdle.push(state.stable_idle_turn_id ?? null);
      if (state.stable_idle_turn_id === 'turn-new') return { disposition: 'complete', turn_id: 'turn-new' };
      return { disposition: 'pending', turn_id: 'turn-new' };
    };
    adapter.leadInputTurn = () => ({ turn_id: 'turn-new', turn_state: 'ended' });
    const stagedIdle = await env.instance.hook('wc-t-lead', {
      type: 'turn-ended',
      source_id: 'src-idle-1',
      turn_id: 'turn-new',
    });
    assert.equal(stagedIdle.deferred, true);
    // First pollReadiness: single idle observation is NOT enough
    await env.instance.pollReadiness();
    assert.equal(sess.lead_input.receipts['rec-new'].turn_state, 'active');
    assert.ok(sess.lead_input.pending_candidates['src-idle-1']);
    // Second pollReadiness: repeated idle observation sets state.stable_idle_turn_id and completes
    await env.instance.pollReadiness();
    assert.equal(sess.lead_input.receipts['rec-new'].turn_state, 'ended');
    assert.equal(sess.lead_input.pending_candidates['src-idle-1'], undefined);
    assert.deepEqual(sess.lead_input.receipts['rec-new'].completion.handoff, { id: 'rec-new', state: 'read' });
    assert.equal(seenStableIdle.includes('turn-new'), true);
  } finally {
    adapter.leadInputCompletion = origComp;
    adapter.leadInputTurn = origTurn;
    await env.close();
  }
});

test('stop and discovered-loss reconciliation: Kimi wire log atomic stop, no_completion_due vs unknown, and periodic revisit without queue', async () => {
  const root = await makeTemp('lead-integ-4-');
  const env = await setupService(root);
  try {
    const kimiAcct = path.join(root, 'kimi-acct');
    const worktreeHash = crypto.createHash('md5').update(path.dirname(env.state)).digest('hex');
    const kimiWire = path.join(kimiAcct, 'sessions', worktreeHash, 'k-1', 'wire.jsonl');
    await write(kimiWire, [
      JSON.stringify({ type: 'metadata', protocol_version: '1.1' }),
      JSON.stringify({ type: 'turn.prompt', agentId: 'main', turnId: 1, origin: { kind: 'user' }, prompt: 'hello' }),
    ].join('\n') + '\n');
    const stat = await fs.stat(kimiWire);
    const sess = seedLead(env, {
      name: 'wc-t-kimi',
      cli: 'kimi',
      account: 'default-kimi',
      account_dir: kimiAcct,
      source_transcript: kimiWire,
      kimi_session_id: 'k-1',
      kimi_log_id: { dev: stat.dev, ino: stat.ino },
      kimi_offset: 0,
      lead_input: {
        enrolled: true,
        enrollment_id: 'enr-kimi',
        active_turn_id: 2,
        receipts: {
          'rec-k1': {
            id: 'rec-k1', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
            session_instance: 'inst-1', pane_generation: 1, account: 'default-kimi',
            disposition: 'accepted', turn_id: 1, turn_state: 'active',
          },
          'rec-k2': {
            id: 'rec-k2', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
            session_instance: 'inst-1', pane_generation: 1, account: 'default-kimi',
            disposition: 'accepted', turn_id: 2, turn_state: 'active',
          },
          'rec-k-unk': {
            id: 'rec-k-unk', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
            session_instance: 'inst-1', pane_generation: 1, account: 'default-kimi',
            disposition: 'pending', enter_attempted: true, paste_possible: true,
          },
        },
        prepared_completions: {},
        retired_candidates: {},
        pending_candidates: {},
      },
    });
    env.setLive(new Set(['wc-t-kimi']));
    env.instance.spoolWaiting = async () => false;

    // Append turn.ended for turn 1 to wire log right before stop; stop quiesces pane and runs Kimi poller
    await fs.appendFile(kimiWire, `${JSON.stringify({ type: 'turn.ended', agentId: 'main', turnId: 1, reason: 'completed' })}\n`);
    await api(env, 'DELETE', '/v1/sessions/wc-t-kimi');
    assert.equal(sess.status, 'stopped');
    assert.equal(sess.kimi_last_turn, 1);
    assert.ok(sess.kimi_offset > 0);
    // Unknown acceptance receipt must remain pending on stop!
    assert.equal(sess.lead_input.receipts['rec-k-unk'].disposition, 'pending');
    // Turn 1 got its completion from wire log
    assert.equal(sess.lead_input.receipts['rec-k1'].turn_state, 'ended');
    assert.equal(sess.lead_input.receipts['rec-k1'].completion_applied, true);
    // Turn 2 had no completion in bound wire log -> explicit no_completion_due: true on confirmed stop
    assert.equal(sess.lead_input.receipts['rec-k2'].turn_state, 'ended');
    assert.equal(sess.lead_input.receipts['rec-k2'].no_completion_due, true);
  } finally {
    await env.close();
  }
});

test('real Codex rollout: same-turn Send now, ownedDraft Enter-only ordinary retry retaining generation, and matched abort', async () => {
  const root = await makeTemp('lead-integ-5-');
  const codexHome = path.join(root, 'codex-home');
  const rollout = path.join(codexHome, 'sessions', '2026', '12', '06', 'rollout-1.jsonl');
  const threadId = '019a0000-0000-7000-8000-000000000001';
  await write(rollout, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:00.000Z', type: 'session_meta', payload: { id: threadId } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:01.000Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 'codex-t1' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:01.100Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 'codex-t1', item: { type: 'UserMessage', content: [{ type: 'text', text: 'first prompt' }] } } }),
  ].join('\n') + '\n');

  const env = await setupService(root, { paneText: '› \n  Ask Codex to do anything\n' });
  try {
    const mtKey = await env.instance.getManagedTurnKey();
    const codexAdapter = connectors.machine('codex');
    const sess = seedLead(env, {
      name: 'wc-t-codex',
      cli: 'codex',
      account: 'default-codex',
      account_dir: codexHome,
      codex_thread_id: threadId,
      source_transcript: rollout,
    });
    const base1 = codexAdapter.managedTurnBaseline(sess, '› \n  Ask Codex to do anything\n', 'first prompt', mtKey);
    sess.managed_turn = {
      generation: 'gen-codex-1',
      submit_id: 'rec-c1',
      text_digest: base1.text_digest,
      in_flight: false,
      genuine_ended: false,
      invalidated: false,
      scan: {
        file: rollout,
        dev: base1.dev,
        ino: base1.ino,
        boundary_offset: 0,
        scan_offset: 0,
        scanned_in_line: 0,
        status: 'scanning',
        active_turn_id: null,
        first_candidate_turn_id: null,
        candidate_turn_id: null,
        last_started_turn_id: null,
        last_ended_turn_id: null,
        matched_turn_id: null,
        matched_start: false,
        matched_user: false,
        matched_end: false,
        matched_aborted: false,
        matched_reading: null,
        superseded: false,
      },
      prepared: null,
    };
    await api(env, 'POST', '/v1/lead-input/wc-t-codex/enroll', { enrollment_id: 'enr-codex' });
    sess.lead_input.receipts['rec-c1'] = {
      id: 'rec-c1', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-codex',
      disposition: 'accepted', turn_id: 'codex-t1', turn_state: 'active',
    };
    sess.lead_input.active_turn_id = 'codex-t1';

    // Send now pastes the draft, then sees a picker and withholds Enter.
    const picker = await fs.readFile(path.join(__dirname, 'fixtures/codex-picker/selected-1.txt'), 'utf8');
    const enterCount = () => env.tmuxCalls.filter(({ args }) => args[0] === 'send-keys' && args.includes('Enter')).length;
    const enterBefore = enterCount();
    env.instance.tmux = (args, opts) => {
      env.tmuxCalls.push({ args, input: opts?.input });
      if (args[0] === 'paste-buffer') {
        env.setPane(picker);
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    const sn = await api(env, 'POST', '/v1/lead-input/wc-t-codex/submit', {
      id: 'rec-c2',
      text: 'follow-up draft',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'codex-t1',
      pane_generation: 1,
      session_instance: 'inst-1',
      account: 'default-codex',
    });
    assert.equal(sn.status, 200);
    assert.equal(sn.body.disposition, 'buffered');
    assert.equal(sess.lead_input.receipts['rec-c2'].enter_attempted, false);
    assert.equal(enterCount(), enterBefore);
    assert.equal(sess.managed_turn.generation, 'gen-codex-1');

    // Complete first turn in rollout -> managedRecover succeeds using ownedDraft!
    env.setPane('› follow-up draft\n');
    await fs.appendFile(rollout, [
      JSON.stringify({ timestamp: '2026-12-06T00:00:02.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 'codex-t1' } }),
    ].join('\n') + '\n');
    const recov = await api(env, 'POST', '/v1/managed-turns/wc-t-codex/recover', { generation: 'gen-codex-1' });
    assert.equal(recov.status, 200);
    assert.ok(recov.body.completion);
    assert.equal(recov.body.completion.generation, 'gen-codex-1');
    assert.equal(sess.lead_input.receipts['rec-c1'].turn_state, 'ended');

    // Retry buffered Send now as ordinary (Enter-only)
    env.instance.tmux = (args, opts) => {
      env.tmuxCalls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        fs.appendFile(rollout, [
          JSON.stringify({ timestamp: '2026-12-06T00:00:03.000Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 'codex-t2' } }),
          JSON.stringify({ timestamp: '2026-12-06T00:00:03.100Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 'codex-t2', item: { type: 'UserMessage', content: [{ type: 'text', text: 'follow-up draft' }] } } }),
        ].join('\n') + '\n').catch(() => {});
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    const retry = await api(env, 'POST', '/v1/lead-input/wc-t-codex/submit', {
      id: 'rec-c2',
      text: 'follow-up draft',
      kind: 'user',
      intent: 'ordinary',
      retry: true,
      pane_generation: 1,
      session_instance: 'inst-1',
      account: 'default-codex',
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.disposition, 'accepted');
    assert.equal(retry.body.turn_id, 'codex-t2');
    assert.equal(enterCount(), enterBefore + 1);

    // Bound turn_aborted settles rec-c2 as ended
    await fs.appendFile(rollout, [
      JSON.stringify({ timestamp: '2026-12-06T00:00:04.000Z', type: 'event_msg', payload: { type: 'turn_aborted', turn_id: 'codex-t2' } }),
    ].join('\n') + '\n');
    const recCheck = await api(env, 'GET', '/v1/lead-input/wc-t-codex/receipts/rec-c2');
    assert.equal(recCheck.status, 200);
    assert.equal(recCheck.body.turn_state, 'ended');
  } finally {
    await env.close();
  }
});

test('consultation retry matches exact numeric deadline and never persists consultation text', async () => {
  const root = await makeTemp('lead-integ-6-');
  const env = await setupService(root);
  try {
    seedLead(env, { project_lead: true });
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'enr-cons' });
    const deadline = Date.now() + 10_000;
    env.instance.pendingConsultations = new Map([['wc-t-lead', { request_id: 'req-1', text: 'secret consult', deadline }]]);
    env.setPane('auto mode on\n❯ secret consult\n');
    const adapter = connectors.machine('claude');
    const origComp = adapter.leadInputComposer;
    adapter.leadInputComposer = () => ({ focused: true, empty: false, draft: 'secret consult' });
    try {
      // Mismatched deadline cannot reuse live retry on non-empty composer
      const badDeadline = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
        request_id: 'req-1',
        text: 'secret consult',
        deadline: deadline + 5000,
        pane_generation: 1,
        session_instance: 'inst-1',
      });
      assert.equal(badDeadline.status, 409);

      // Exact deadline succeeds with Enter-only retry
      const ok = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
        request_id: 'req-1',
        text: 'secret consult',
        deadline,
        pane_generation: 1,
        session_instance: 'inst-1',
      });
      assert.equal(ok.status, 200);
      const rawSessions = await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8');
      assert.equal(rawSessions.includes('secret consult'), false);
    } finally {
      adapter.leadInputComposer = origComp;
    }
  } finally {
    await env.close();
  }
});

test('new legacy clear survives restart and enrollment waits for applied acknowledgement', async () => {
  const root = await makeTemp('legacy-clear-replay-');
  let env = await setupService(root);
  let mode = 'staged';
  const received = [];
  const hub = http.createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const event = JSON.parse(data);
    received.push(event);
    if (mode === 'unavailable' && event.type === 'prompt-cleared') {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'hub down' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (mode === 'applied') res.end(JSON.stringify({ applied: true }));
    else if (mode === 'duplicate') res.end(JSON.stringify({ duplicate: true }));
    else if (mode === 'ignored') res.end(JSON.stringify({ ignored: true }));
    else res.end(JSON.stringify({ staged: true }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const session = seedLead(env);
    await env.instance.hook(session.name, { type: 'prompt', notification_type: 'permission_prompt' });
    const promptId = session.lead_input.legacy_prompt_id;
    assert.ok(promptId);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'pending' })).status, 409);
    assert.equal(await env.instance.checkPrompt(session), true);
    const saved = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'));
    const persisted = Object.values(saved).find(s => s?.name === session.name);
    assert.equal(persisted.lead_input.legacy_clears[0].legacy_prompt_id, promptId);
    const delivery = persisted.lead_input.legacy_clears[0].delivery_id;
    await env.close();
    env = await setupService(root);
    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await env.instance.drainSpool('events');
    assert.ok(received.some(e => e.delivery_id === delivery));
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'pending', legacy_prompt_acked: true })).status, 409);
    for (const nonApplied of ['duplicate', 'ignored', 'unavailable']) {
      mode = nonApplied;
      await env.instance.drainSpool('events');
      assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'pending', legacy_prompt_acked: true })).status, 409);
    }
    mode = 'applied';
    await env.instance.drainSpool('events');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'pending' })).status, 200);
    await env.close();
    env = await setupService(root);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.enrolled, true);
    assert.deepEqual(env.instance.sessions['wc-t-lead'].lead_input.legacy_clears, []);
  } finally {
    await env.close();
    await new Promise(resolve => hub.close(resolve));
  }
});

test('staged older legacy clear lets newer open and other events progress, and enrollment waits for superseded replay and exact newer clear apply', async () => {
  const root = await makeTemp('legacy-clear-supersede-');
  const env = await setupService(root);
  env.setLive(new Set(['wc-t-lead', 'wc-t2-lead', 'wc-other-lead']));
  const received = [];
  let clear1Reply = { staged: true };
  let clear2Reply = { duplicate: true };
  let clear2Status = 200;
  let prompt1Id = null;
  let prompt2Id = null;
  let s2Prompt1Id = null;
  let s2Prompt2Id = null;
  let s2Clear1Reply = { staged: true };
  let s2Clear2Reply = { applied: true };
  let rawBodyOverride = null;

  const hub = http.createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const event = JSON.parse(data);
    received.push(event);
    const status = event.type === 'prompt-cleared' && event.legacy_prompt_id === prompt2Id ? clear2Status : 200;
    res.writeHead(status, { 'content-type': 'application/json' });
    if (rawBodyOverride !== null && event.type === 'prompt-cleared') {
      res.end(rawBodyOverride);
      return;
    }
    if (event.type === 'prompt-cleared') {
      if (event.legacy_prompt_id === prompt1Id) { res.end(JSON.stringify(clear1Reply)); return; }
      if (event.legacy_prompt_id === prompt2Id) { res.end(JSON.stringify(clear2Reply)); return; }
      if (event.legacy_prompt_id === s2Prompt1Id) { res.end(JSON.stringify(s2Clear1Reply)); return; }
      if (event.legacy_prompt_id === s2Prompt2Id) { res.end(JSON.stringify(s2Clear2Reply)); return; }
    }
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const s1 = seedLead(env, { name: 'wc-t-lead', thread_id: 't1' });
    const other = seedLead(env, { name: 'wc-other-lead', thread_id: 'other', token: 'tok-other' });
    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;

    // Open prompt 1 and clear it -> clear1 staged on hub
    await env.instance.hook(s1.name, { type: 'prompt', notification_type: 'permission_prompt' });
    prompt1Id = s1.lead_input.legacy_prompt_id;
    assert.ok(prompt1Id);
    assert.equal(await env.instance.checkPrompt(s1), true);
    const clear1Delivery = s1.lead_input.legacy_clears[0].delivery_id;
    assert.ok(clear1Delivery);
    await env.instance.drainSpool('events');
    assert.equal(s1.lead_input.legacy_clears.length, 1);

    // While clear1 is still staged, open prompt 2 and queue an unrelated event on another thread
    env.setPane('Do you want to proceed?\n❯ 1. Yes\n');
    await env.instance.hook(s1.name, { type: 'prompt', notification_type: 'permission_prompt' });
    prompt2Id = s1.lead_input.legacy_prompt_id;
    assert.ok(prompt2Id);
    assert.notEqual(prompt2Id, prompt1Id);
    await env.instance.hook(other.name, { type: 'turn-ended' });
    await env.instance.drainSpool('events');

    assert.ok(received.some(e => e.type === 'prompt' && e.session === s1.name && e.legacy_prompt_id === prompt2Id));
    assert.ok(received.some(e => e.type === 'turn-ended' && e.session === other.name && e.thread_id === 'other'));
    assert.equal(s1.lead_input.legacy_clears.length, 1);
    const olderOpen = received.find(e => e.type === 'prompt' && e.legacy_prompt_id === prompt1Id);
    const newerOpen = received.find(e => e.type === 'prompt' && e.legacy_prompt_id === prompt2Id);
    assert.ok(Date.parse(newerOpen.observed_at) > Date.parse(olderOpen.observed_at));
    assert.equal(s1.lead_input.legacy_clears[0].observed_at, olderOpen.observed_at);

    // Replaying clear1 as superseded while prompt 2 is still open must NOT advance enrollment
    clear1Reply = { superseded: true, legacy_prompt_id: prompt1Id, delivery_id: clear1Delivery };
    await env.instance.drainSpool('events');
    assert.deepEqual(s1.lead_input.legacy_clears, []);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);

    // Clear prompt 2; non-applied / mismatched / invalid responses must NOT allow enrollment
    env.setPane(readyClaude);
    assert.equal(await env.instance.checkPrompt(s1), true);
    const clear2Delivery = s1.lead_input.legacy_clears[0].delivery_id;
    for (const bad of [
      { duplicate: true },
      { ignored: true },
      { ok: true },
      { applied: true, staged: true },
      { applied: true, legacy_prompt_id: prompt1Id },
      { applied: true, delivery_id: clear1Delivery },
    ]) {
      clear2Reply = bad;
      await env.instance.drainSpool('events');
      assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);
    }
    rawBodyOverride = '{not-json';
    await env.instance.drainSpool('events');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' })).status, 409);
    rawBodyOverride = null;
    for (const transientStatus of [408, 429]) {
      clear2Status = transientStatus;
      await env.instance.drainSpool('events');
      assert.equal(s1.lead_input.legacy_clears[0].delivery_id, clear2Delivery);
      assert.equal(s1.lead_input.legacy_clear_rejected, undefined);
    }
    clear2Status = 200;

    // Exact newer clear applied -> enrollment succeeds
    clear2Reply = { applied: true, legacy_prompt_id: prompt2Id, delivery_id: clear2Delivery };
    await env.instance.drainSpool('events');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' })).status, 200);

    // Second session: queue open1 -> clear1 -> open2 -> clear2 while offline, then drain once:
    // strict source order is preserved, clear2 applies while clear1 stays staged, and enrollment
    // still waits until clear1 receives { superseded: true }.
    const s2 = seedLead(env, { name: 'wc-t2-lead', thread_id: 't2', token: 'tok-2' });
    const hubUrl = env.instance.config.hub_url;
    delete env.instance.config.hub_url;
    await env.instance.hook(s2.name, { type: 'prompt', notification_type: 'permission_prompt' });
    s2Prompt1Id = s2.lead_input.legacy_prompt_id;
    assert.equal(await env.instance.checkPrompt(s2), true);
    await env.instance.hook(s2.name, { type: 'prompt', notification_type: 'permission_prompt' });
    s2Prompt2Id = s2.lead_input.legacy_prompt_id;
    assert.equal(await env.instance.checkPrompt(s2), true);
    assert.equal(s2.lead_input.legacy_clears.length, 2);

    env.instance.config.hub_url = hubUrl;
    await env.instance.drainSpool('events');
    // Source order preserved: open1 -> clear1 -> open2 -> clear2
    const s2Sequence = received.filter(e => e.session === s2.name).map(e => `${e.type}:${e.legacy_prompt_id}`);
    assert.deepEqual(s2Sequence, [
      `prompt:${s2Prompt1Id}`,
      `prompt-cleared:${s2Prompt1Id}`,
      `prompt:${s2Prompt2Id}`,
      `prompt-cleared:${s2Prompt2Id}`,
    ]);
    assert.equal(s2.lead_input.legacy_clears.length, 1);
    assert.equal(s2.lead_input.legacy_clears[0].legacy_prompt_id, s2Prompt1Id);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t2-lead/enroll', { enrollment_id: 'e2', legacy_prompt_acked: true })).status, 409);

    s2Clear1Reply = { superseded: true };
    await env.instance.drainSpool('events');
    assert.deepEqual(s2.lead_input.legacy_clears, []);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t2-lead/enroll', { enrollment_id: 'e2' })).status, 200);
  } finally {
    await env.close();
    await new Promise(resolve => hub.close(resolve));
  }
});

test('422 refused tracked legacy clear stays durably replayable across restart until identical envelope is applied, and pre-upgrade untracked clear stays compatible', async () => {
  const root = await makeTemp('legacy-clear-reject-and-preupgrade-');
  let env = await setupService(root);
  env.setLive(new Set(['wc-t-lead', 'wc-other-lead', 'wc-pre-lead']));
  const received = [];
  let rejectClears = true;

  const hub = http.createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const event = JSON.parse(data);
    received.push(event);
    if (rejectClears && event.type === 'prompt-cleared' && event.legacy_prompt_id) {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid prompt clear' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (event.type === 'prompt-cleared' && event.legacy_prompt_id) {
      res.end(JSON.stringify({
        applied: true,
        legacy_prompt_id: event.legacy_prompt_id,
        delivery_id: event.delivery_id,
      }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const s1 = seedLead(env, { name: 'wc-t-lead', thread_id: 't1' });
    const other = seedLead(env, { name: 'wc-other-lead', thread_id: 'other', token: 'tok-other' });
    await env.instance.hook(s1.name, { type: 'prompt', notification_type: 'permission_prompt' });
    assert.equal(await env.instance.checkPrompt(s1), true);
    const clearEnvelope = structuredClone(s1.lead_input.legacy_clears[0]);
    const rejectedDelivery = clearEnvelope.delivery_id;
    const keyCalls = e => e.tmuxCalls.filter(c => c.args[0] === 'send-keys' || c.args[0] === 'paste-buffer');
    assert.equal(keyCalls(env).length, 0);

    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await env.instance.drainSpool('events');
    assert.equal(received.filter(e => e.delivery_id === rejectedDelivery).length, 1);
    const pendingAfter422 = await fs.readdir(path.join(env.state, 'spool', 'events'));
    assert.ok(pendingAfter422.some(f => f.endsWith(`-${rejectedDelivery}.json`)));
    const rejectedDir = await fs.readdir(path.join(env.state, 'spool', 'rejected', 'events')).catch(() => []);
    assert.equal(rejectedDir.some(f => f.endsWith(`-${rejectedDelivery}.json`)), false);
    assert.equal(s1.lead_input.legacy_clears.length, 1);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);

    // Other spool events still proceed while the tracked clear stays queued after 422
    await env.instance.hook(other.name, { type: 'turn-ended' });
    await env.instance.drainSpool('events');
    assert.ok(received.some(e => e.type === 'turn-ended' && e.session === other.name));
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);

    // Across real service restart, 422 state and enrollment fence persist without unfencing or pressing any physical key
    await env.close();
    env = await setupService(root);
    env.setLive(new Set(['wc-t-lead', 'wc-other-lead', 'wc-pre-lead']));
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);
    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await env.instance.drainSpool('events');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true })).status, 409);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.legacy_clears.length, 1);
    assert.equal(keyCalls(env).length, 0);

    // Later positive application of the identical envelope retires the event and unlocks enrollment
    rejectClears = false;
    const beforeReplayCount = received.length;
    await env.instance.drainSpool('events');
    const replayed = received.slice(beforeReplayCount).filter(e => e.delivery_id === rejectedDelivery);
    assert.equal(replayed.length, 1);
    const { prepared: ignoredPrepared, ...expectedWireEnvelope } = clearEnvelope;
    assert.deepEqual(replayed[0], expectedWireEnvelope);
    const pendingAfterApply = await fs.readdir(path.join(env.state, 'spool', 'events'));
    assert.equal(pendingAfterApply.some(f => f.endsWith(`-${rejectedDelivery}.json`)), false);
    assert.deepEqual(env.instance.sessions['wc-t-lead'].lead_input.legacy_clears, []);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.legacy_clear_ack_required, false);
    assert.equal(keyCalls(env).length, 0);
    const enrollRes = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    assert.equal(enrollRes.status, 200);
    assert.equal(enrollRes.body.enrolled, true);

    // Pre-upgrade prompt open before upgrade (no legacy_prompt_id):
    // clears untracked, survives restart before drain, and unlocks on generic 200 { ok: true }.
    const pre = seedLead(env, {
      name: 'wc-pre-lead',
      thread_id: 'pre',
      token: 'tok-pre',
      prompt_open: true,
    });
    await env.instance.persistSessions();
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-pre-lead/enroll', { enrollment_id: 'e-pre' })).status, 409);

    delete env.instance.config.hub_url;
    assert.equal(await env.instance.checkPrompt(pre), true);
    assert.equal(pre.prompt_open, false);
    assert.equal(pre.lead_input.legacy_clear_ack_required, true);
    assert.equal(pre.lead_input.legacy_clears, undefined);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-pre-lead/enroll', { enrollment_id: 'e-pre' })).status, 409);

    await env.close();
    env = await setupService(root);
    env.setLive(new Set(['wc-t-lead', 'wc-other-lead', 'wc-pre-lead']));
    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await env.instance.drainSpool('events');
    assert.ok(received.some(e => e.type === 'prompt-cleared' && e.session === 'wc-pre-lead' && !e.legacy_prompt_id));
    assert.equal(env.instance.sessions['wc-pre-lead'].lead_input.legacy_clear_ack_required, false);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-pre-lead/enroll', { enrollment_id: 'e-pre' })).status, 200);
  } finally {
    await env.close();
    await new Promise(resolve => hub.close(resolve));
  }
});

test('activated idle Codex lead enrolls and submits first initialization envelope', async () => {
  const root = await makeTemp('lead-init-codex-');
  const home = path.join(root, 'account');
  const env = await setupService(root, { paneText: '› \n  Ask Codex to do anything\n' });
  try {
    const session = seedLead(env, { cli: 'codex', account: 'default-codex', account_dir: home, idle_start: true, restart_attempt: 'init-1' });
    const route = `/v1/sessions/${session.name}/succession`;
    assert.equal((await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'init-enroll' })).body.error, 'succession candidate not activated');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, { id: 'before', kind: 'initialize', text: '[wc:init]', intent: 'ordinary', session_instance: session.session_instance, pane_generation: 1, account: session.account })).body.error, 'succession candidate not activated');
    assert.equal((await api(env, 'POST', route, { action: 'activate', thread_id: 't', attempt_id: 'init-1' })).body.state, 'activated');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'init-enroll' })).status, 200);
    const status = await api(env, 'GET', `/v1/lead-input/${session.name}`);
    assert.equal(status.body.idle_boundary.unbound, true);
    env.instance.tmux = (args, opts) => {
      env.tmuxCalls.push({ args, input: opts?.input });
      if (args[0] === 'paste-buffer') env.setPane('› [Pasted Content 2000 chars]\n');
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    const prompt = '[wc:init]\n[wc:context succession]\n{}';
    assert.equal(connectors.machine('claude').firstMessage({ role: 'lead', brief: prompt }), prompt);
    const submitted = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'init-submit', kind: 'initialize', text: prompt, intent: 'ordinary',
      session_instance: session.session_instance, pane_generation: 1, account: session.account,
      idle_boundary: status.body.idle_boundary,
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.disposition, 'pending');
    const text = env.tmuxCalls.find(call => call.args[0] === 'load-buffer').input;
    assert.match(text, /^\[wc:role\] Role: lead\n/);
    assert.ok(text.includes(path.join(env.state, 'prompts', `${session.name}.md`)));
    assert.ok(text.includes(prompt));
    const threadId = '019a0000-0000-7000-8000-000000000001';
    const file = path.join(home, 'sessions', '2026', `rollout-${threadId}.jsonl`);
    const at = new Date(Date.now() + 1000).toISOString();
    await write(file, [
      { timestamp: at, type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
      { timestamp: at, type: 'event_msg', payload: { type: 'user_message', message: text } },
      { timestamp: at, type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
    ].map(JSON.stringify).join('\n') + '\n');
    await env.instance.hook(session.name, { type: 'turn-ended', 'thread-id': threadId, 'turn-id': 't1', 'input-messages': [text] });
    const receipt = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/init-submit`);
    assert.equal(session.codex_thread_id, threadId);
    assert.equal(receipt.body.disposition, 'accepted');
    assert.equal(receipt.body.turn_id, 't1');
    assert.equal(receipt.body.completion?.receipt_turn_id, 't1');
  } finally { await env.close(); }
});

const { createPickerHarness } = require('./helpers/lead-picker-fake');

function ownedDraft(h) {
  return h.session.lead_terminal?.owned_draft || null;
}

test('ordinary submit recaptures the live pane synchronously before paste and refuses a picker that appears during receipt persistence', async () => {
  for (const [label, picker] of [['full', 'PICKER'], ['partial', 'PARTIAL']]) {
    const root = await makeTemp(`lead-pre-paste-${label}-`);
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      h.onPersist(rec => rec.paste_possible && !rec.paste_succeeded, () => { h.pane = h[picker]; });
      const blocked = await h.submit('r-pre', 'hello lead');
      assert.equal(blocked.status, 200);
      assert.equal(blocked.body.disposition, 'no_effect');
      assert.ok(['prompt_open', 'modal_obscured'].includes(blocked.body.reason), blocked.body.reason);
      assert.equal(h.pastes(), 0, 'no pane paste');
      assert.equal(h.keys(), 0, 'no automated key');
      assert.equal(h.count(a => a[0] === 'delete-buffer'), 1, 'temporary buffer discarded');
      const rec = h.session.lead_input.receipts['r-pre'];
      assert.equal(rec.paste_possible, false);
      assert.equal(rec.enter_attempted, false);
      assert.equal(Object.hasOwn(rec, 'text'), false);
      assert.equal(ownedDraft(h), null);

      // The picker clears: the same receipt keeps its identity and is delivered.
      h.pane = h.EMPTY;
      const delivered = await h.submit('r-pre', 'hello lead');
      assert.equal(delivered.body.disposition, 'pending');
      assert.equal(h.pastes(), 1);
      assert.equal(h.enters(), 1);
    } finally {
      await h.close();
    }
  }
});

test('Agents history displays Back on its rendered row and validates Escape against the live picker', async () => {
  const env = await setupService(await makeTemp('lead-picker-history-'));
  try {
    const name = 'wc-t-codex';
    seedLead(env, { name, cli: 'codex', account: 'default-gpt', codex_thread_id: 'thread-1' });
    assert.equal((await api(env, 'POST', `/v1/lead-input/${name}/enroll`, { enrollment_id: 'enr-picker-history' })).status, 200);

    const full = await fs.readFile(path.join(__dirname, 'fixtures/codex-picker/selected-1.txt'), 'utf8');
    const partial = full.replace(/\n  enter select · esc back\n$/, '\n');
    let prefix = 'older output\nmore history\n';
    let displayed = full;
    let live = full;
    env.instance.pane = (_name, _color, history) => history ? prefix + displayed : live;
    const snapshot = () => api(env, 'GET', `/v1/sessions/${name}/pane?history=2000`);
    const back = prompt => api(env, 'POST', `/v1/sessions/${name}/keys`, { keys: 'Escape', permission_prompt: prompt });
    const sent = () => env.tmuxCalls.filter(call => call.args[0] === 'send-keys');
    const first = (await snapshot()).body.permission_prompt;
    assert.equal(first.label, 'Back');
    assert.equal(first.action_row, 10);
    assert.equal(first.action_line, 12);

    prefix += 'one more history row\n';
    const shifted = (await snapshot()).body.permission_prompt;
    assert.equal(shifted.id, first.id);
    assert.equal(shifted.epoch, first.epoch);
    assert.equal(shifted.action_row, 10);
    assert.equal(shifted.action_line, 13);
    assert.equal((await back(first)).status, 200);
    assert.deepEqual(sent().map(call => call.args[3]), ['Escape']);

    live = partial;
    assert.equal((await snapshot()).body.permission_prompt, null, 'a history frame that disagrees with the live pane has no Back');
    displayed = partial;
    assert.equal((await snapshot()).body.permission_prompt, null, 'a partial redraw has no Back');
    assert.equal((await back(shifted)).status, 409);
    assert.equal(sent().length, 1);

    displayed = live = full;
    const reopened = (await snapshot()).body.permission_prompt;
    assert.notEqual(reopened.id, first.id);
    assert.ok(reopened.epoch > first.epoch);
    assert.equal((await back(first)).status, 409);
    assert.equal(sent().length, 1);

    displayed = live = full.replace('\n\n  enter select', '\n\n\n  enter select');
    const moved = (await snapshot()).body.permission_prompt;
    assert.equal(moved.action_row, 11);
    assert.ok(moved.epoch > reopened.epoch);
    assert.equal((await back(reopened)).status, 409);
    assert.equal((await back(moved)).status, 200);
    assert.deepEqual(sent().map(call => call.args[3]), ['Escape', 'Escape']);
    assert.equal(env.tmuxCalls.some(call => call.args[0] === 'paste-buffer'), false);
  } finally {
    await env.close();
  }
});

test('first post-paste observation blocks a picker and keeps the draft buffered with no Enter, then Enter-only retry obeys the live picker', async () => {
  const root = await makeTemp('lead-post-paste-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    h.afterPaste = () => { h.pane = h.PICKER; };
    const first = await h.submit('r-post', 'draft text');
    assert.equal(first.body.disposition, 'buffered');
    assert.equal(first.body.reason, 'prompt_open_after_paste');
    assert.equal(h.pastes(), 1);
    assert.equal(h.enters(), 0);
    const rec = h.session.lead_input.receipts['r-post'];
    assert.equal(rec.enter_attempted, false);
    assert.equal(ownedDraft(h).possible_enter, false);
    assert.equal(h.session.lead_terminal.owned_draft.receipt_id, 'r-post');

    // Picker still open: the Enter-only retry sends nothing and pastes nothing more.
    h.afterPaste = null;
    const stillBlocked = await h.submit('r-post', 'draft text');
    assert.equal(stillBlocked.body.disposition, 'buffered');
    assert.equal(h.enters(), 0);
    assert.equal(h.pastes(), 1);

    // Picker closed, draft restored: the same receipt sends only Enter.
    h.pane = '› draft text\n';
    const retried = await h.submit('r-post', 'draft text');
    assert.equal(retried.body.disposition, 'pending');
    assert.equal(h.pastes(), 1);
    assert.equal(h.enters(), 1);
  } finally {
    await h.close();
  }
});

test('a failed or interrupted Enter stays pending and evidence-only through same-receipt retry until positive evidence', async () => {
  for (const mode of ['fail', 'throw']) {
    const root = await makeTemp(`lead-enter-${mode}-`);
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      h.enterResult = mode;
      const first = await h.submit('r-enter', 'visible draft');
      assert.equal(first.body.disposition, 'pending');
      assert.equal(first.body.reason, 'tmux_enter_uncertain');
      assert.equal(h.pane, '› visible draft\n', 'draft is still visible');
      const rec = h.session.lead_input.receipts['r-enter'];
      assert.equal(rec.enter_attempted, true);
      assert.equal(ownedDraft(h).possible_enter, true);

      h.enterResult = 'ok';
      const retry = await h.submit('r-enter', 'visible draft');
      assert.equal(retry.body.disposition, 'pending');
      assert.equal(h.enters(), 1, 'no second Enter and no generic buffered retry');
      assert.equal(h.pastes(), 1);
      assert.equal(rec.enter_attempted, true);

      h.evidence = { disposition: 'accepted', turn_id: 'turn-9', turn_state: 'active' };
      const settled = await h.api('GET', `/v1/lead-input/${h.name}/receipts/r-enter`);
      assert.equal(settled.body.disposition, 'accepted');
      assert.equal(settled.body.turn_id, 'turn-9');
    } finally {
      await h.close();
    }
  }
});

test('ordinary composer, long paste, compaction, permission, switching, pane generation and Archive guards are unchanged at the final paste checkpoint', async () => {
  const root = await makeTemp('lead-final-guards-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    const plain = await h.submit('r-plain', 'short message');
    assert.equal(plain.body.disposition, 'pending');
    assert.equal(h.pastes(), 1);
    assert.equal(h.enters(), 1);
    h.session.lead_input.receipts['r-plain'].disposition = 'accepted';

    const long = await h.submit('r-long', 'x'.repeat(400));
    assert.equal(long.body.disposition, 'pending');
    assert.equal(h.pastes(), 2);
    assert.equal(h.enters(), 2);
    h.session.lead_input.receipts['r-long'].disposition = 'accepted';

    h.pane = '› typed by the user\n';
    const busy = await h.submit('r-busy', 'blocked');
    assert.equal(busy.body.reason, 'composer_not_empty');
    h.pane = h.EMPTY;

    const cases = [
      ['compacting', 'compacting', () => { h.session.compacting = true; }, () => { h.session.compacting = false; }],
      ['prompt_open', 'prompt_open', () => { h.session.prompt_open = true; }, () => { h.session.prompt_open = false; }],
      ['switching', 'switching', () => { h.session.active_switch = {}; }, () => { delete h.session.active_switch; }],
      ['stale_pane_identity', 'stale_pane_identity', () => { h.session.pane_generation = 2; }, () => { h.session.pane_generation = 1; }],
    ];
    for (const [id, reason, flip, restore] of cases) {
      const pastesBefore = h.pastes();
      const origPersist = h.instance.persistSessions.bind(h.instance);
      h.instance.persistSessions = async () => {
        const rec = h.session.lead_input.receipts[`r-${id}`];
        if (rec?.paste_possible && !rec.paste_succeeded) flip();
        return origPersist();
      };
      const res = await h.submit(`r-${id}`, 'guarded');
      h.instance.persistSessions = origPersist;
      restore();
      assert.equal(res.body.disposition, 'no_effect', id);
      assert.equal(res.body.reason, reason, id);
      assert.equal(h.pastes(), pastesBefore, `${id}: no pane paste`);
    }

    const pastesBefore = h.pastes();
    const origPersist = h.instance.persistSessions.bind(h.instance);
    h.instance.persistSessions = async () => {
      if (h.session.lead_input.receipts['r-archive']?.paste_possible) h.instance.archivingThreads = new Set(['t']);
      return origPersist();
    };
    const archived = await h.submit('r-archive', 'archive race');
    h.instance.persistSessions = origPersist;
    h.instance.archivingThreads = new Set();
    assert.equal(archived.body.disposition, 'unsent');
    assert.equal(archived.body.reason, 'archive_before_paste');
    assert.equal(h.pastes(), pastesBefore);
  } finally {
    await h.close();
  }
});

test('ordinary Enter refuses a stale pane identity, an unrecognized surface, an emptied composer and an altered buffered draft with no keypress', async () => {
  // Each change lands after the early composer check, during the awaited composer read.
  const cases = [
    ['generation', 'stale_pane_identity_before_enter', h => { h.session.pane_generation = 2; }],
    ['instance', 'stale_pane_identity_before_enter', h => { h.session.session_instance = 'inst-2'; }],
    ['unrecognized', 'focus_unconfirmed_before_enter', h => { h.pane = h.UNRECOGNIZED; }],
    ['emptied', 'draft_unverified_before_enter', h => { h.pane = h.EMPTY; }],
    ['picker', 'prompt_open_before_enter', h => { h.pane = h.PICKER; }],
  ];
  for (const [label, reason, change] of cases) {
    const root = await makeTemp(`lead-ordinary-enter-${label}-`);
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      const id = `r-enter-${label}`;
      let fired = false;
      h.afterComposer = () => {
        if (!fired && h.session.lead_input.receipts[id]?.enter_attempted) { fired = true; change(h); }
      };
      const res = await h.submit(id, 'ordinary text');
      assert.equal(res.body.disposition, 'buffered', label);
      assert.equal(res.body.reason, reason, label);
      assert.equal(h.pastes(), 1, label);
      assert.equal(h.enters(), 0, `${label}: no Enter`);
      assert.equal(h.keys(), 0, `${label}: no key`);
      assert.equal(h.session.lead_input.receipts[id].enter_attempted, false);
      assert.equal(ownedDraft(h).possible_enter, false);
    } finally {
      await h.close();
    }
  }
});

test('a stale generation that appears during the persisted Enter write-ahead leaves the new pane untouched', async () => {
  const root = await makeTemp('lead-write-ahead-stale-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    h.onPersist(rec => rec.enter_attempted, () => { h.session.pane_generation = 2; });
    const res = await h.submit('r-wa', 'ordinary text');
    assert.equal(res.body.reason, 'stale_pane_identity_before_enter');
    assert.equal(h.enters(), 0);
    assert.equal(h.keys(), 0);
    assert.equal(h.pastes(), 1);
  } finally {
    await h.close();
  }
});

test('the final Archive check sits after the pane recapture and immediately before the paste', async () => {
  const root = await makeTemp('lead-final-archive-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    // The fence is installed by the load-buffer call itself: after the early
    // Archive check and before the final one.
    h.onTmux = args => { if (args[0] === 'load-buffer') h.instance.archivingThreads = new Set(['t']); };
    const res = await h.submit('r-arch', 'archive between load and paste');
    h.instance.archivingThreads = new Set();
    assert.equal(res.body.disposition, 'unsent');
    assert.equal(res.body.reason, 'archive_before_paste');
    assert.equal(h.pastes(), 0);
    assert.equal(h.keys(), 0);
    assert.equal(h.count(a => a[0] === 'delete-buffer'), 1);
    const rec = h.session.lead_input.receipts['r-arch'];
    assert.equal(rec.permanent, true);
    assert.equal(rec.paste_possible, false);
    assert.equal(ownedDraft(h), null);
  } finally {
    await h.close();
  }
});

test('an unrecognized surface that appears during the awaited persistence also refuses the paste', async () => {
  for (const [label, reason] of [['UNRECOGNIZED', 'focus_unconfirmed'], ['PICKER', 'prompt_open']]) {
    const root = await makeTemp(`lead-pre-paste-surface-${label}-`);
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      h.onPersist(rec => rec.paste_possible && !rec.paste_succeeded, () => { h.pane = h[label]; });
      const res = await h.submit('r-surface', 'text');
      assert.equal(res.body.disposition, 'no_effect', label);
      assert.equal(res.body.reason, reason);
      assert.equal(h.pastes(), 0);
      assert.equal(h.keys(), 0);
    } finally {
      await h.close();
    }
  }
});

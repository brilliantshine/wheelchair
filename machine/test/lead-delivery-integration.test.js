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
  const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen }));
  const instance = new MachineService({
    win: noWsl,
    stateDir: state,
    host: '127.0.0.1',
    port: listen,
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
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${listen}`,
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
    await env.instance.withSessionLock('wc-t-lead', () =>
      env.instance.withHookLock('wc-t-lead', () =>
        require('../lib/lead-input').revisitPendingCandidates(env.instance, sess)
      )
    );
    assert.equal(drainCalledUnderLock, false);
    assert.equal(sess.lead_input.receipts['rec-old-1'].turn_state, 'ended');
    assert.equal(sess.lead_input.receipts['rec-old-1'].completion_applied, true);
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

    // Send now pastes draft while Enter fails -> buffered draft hides idle footer, retains prior generation
    env.setEnterFail(true);
    env.instance.tmux = (args, opts) => {
      env.tmuxCalls.push({ args, input: opts?.input });
      if (args[0] === 'paste-buffer') {
        env.setPane('› follow-up draft\n');
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        return { ok: false, status: 1, stdout: '', stderr: 'enter failed' };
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
    assert.equal(sess.managed_turn.generation, 'gen-codex-1');

    // Complete first turn in rollout -> managedRecover succeeds using ownedDraft!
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

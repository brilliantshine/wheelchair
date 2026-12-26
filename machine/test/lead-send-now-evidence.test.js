'use strict';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service.js');
const claude = require('../../connectors/claude/machine');
const codex = require('../../connectors/codex/machine');
const agy = require('../../connectors/agy/machine');
const { makeTemp } = require('../../test-support/run-dir');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const claudeIdlePane = 'auto mode on\n❯ \n';
const claudeWorkingPane = 'esc to interrupt\nauto mode on\n❯ \n';
const codexWorkingPane = '• Working (esc to interrupt)\n› \n';
const agyWorkingPane = '────────────────────\n> \n────────────────────\n  esc to cancel\n';
const agyIdlePane = '────────────────────\n> \n────────────────────\n  ? for shortcuts\n';

async function write(file, data, mode) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, data, { mode });
}

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

async function setupService(root, { paneText = claudeIdlePane, liveNames = ['wc-t-lead'] } = {}) {
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  const listen = await freePort();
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
  });
  let currentPane = paneText;
  const basePane = paneText;
  const buffers = new Map();
  const tmuxCalls = [];
  const liveSet = new Set(liveNames);
  instance.pane = () => currentPane;
  instance.liveTmux = () => liveSet;
  instance.tmux = (args, opts) => {
    tmuxCalls.push({ args, input: opts?.input });
    if (args[0] === 'load-buffer' && typeof opts?.input === 'string') {
      buffers.set(args[2], opts.input);
    } else if (args[0] === 'paste-buffer') {
      const bufName = args[args.indexOf('-b') + 1];
      const text = buffers.get(bufName) || '';
      if (basePane.includes('❯ ')) currentPane = basePane.replace('❯ ', `❯ ${text}`);
      else if (basePane.includes('› ')) currentPane = basePane.replace('› ', `› ${text}`);
      else if (basePane.includes('> ')) currentPane = basePane.replace('> ', `> ${text}`);
    } else if (args[0] === 'send-keys' && args.includes('Enter')) {
      currentPane = basePane;
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${listen}`,
    tmuxCalls,
    setPane: v => { currentPane = v; },
    async close() {
      await new Promise(resolve => instance.server.close(resolve));
    },
  };
}

async function restartService(oldEnv, root, { paneText, liveNames = ['wc-t-lead'] } = {}) {
  await oldEnv.close();
  const state = path.join(root, 'state');
  const listen = await freePort();
  const cfg = JSON.parse(await fsp.readFile(path.join(state, 'machine.json'), 'utf8'));
  cfg.port = listen;
  await write(path.join(state, 'machine.json'), JSON.stringify(cfg));
  const instance = new MachineService({
    win: noWsl,
    stateDir: state,
    host: '127.0.0.1',
    port: listen,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 25,
    submitVerifyPollMs: 5,
  });
  let currentPane = paneText;
  const liveSet = new Set(liveNames);
  instance.pane = () => currentPane;
  instance.liveTmux = () => liveSet;
  instance.tmux = () => ({ ok: true, status: 0, stdout: '', stderr: '' });
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${listen}`,
    setPane: v => { currentPane = v; },
    async close() {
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
    ...overrides,
  };
  env.instance.sessions[name] = session;
  return session;
}

test('Claude Send now same-run steering uses intended_turn_id across restart and avoids fake tmux acceptance', async () => {
  const root = await makeTemp('wc-send-now-claude-');
  const acctDir = path.join(root, 'claude-acct');
  const projDir = path.join(acctDir, 'projects', 'proj-1');
  fs.mkdirSync(projDir, { recursive: true });
  const logFile = path.join(projDir, 'sess-claude-1.jsonl');
  fs.writeFileSync(logFile, [
    JSON.stringify({ type: 'user', uuid: 'u-base', origin: { kind: 'human' }, message: { content: 'initial task' } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-1', name: 'Read', input: {} }] } }),
  ].join('\n') + '\n');

  let env = await setupService(root, { paneText: claudeWorkingPane });
  try {
    seedLead(env, {
      cli: 'claude',
      account: 'default-claude',
      account_dir: acctDir,
      cli_session_id: 'sess-claude-1',
      source_transcript: logFile,
      pane_generation: 2,
    });
    await env.instance.persistSessions();

    const enroll = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-1',
      session_instance: 'inst-1',
      pane_generation: 2,
    });
    assert.equal(enroll.status, 200);
    assert.equal(enroll.body.enrolled, true);

    const submit = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-claude-steer',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'u-base',
      session_instance: 'inst-1',
      pane_generation: 2,
      account: 'default-claude',
      text: 'steer now',
    });
    assert.equal(submit.status, 200);
    // Tmux succeeded, but no provider log row exists yet -> must NOT fake acceptance.
    assert.equal(submit.body.disposition, 'pending');
    assert.equal(submit.body.turn_id, null);

    // Provider writes queued_command attachment.
    fs.appendFileSync(logFile, JSON.stringify({
      type: 'attachment',
      attachment: { id: 'q-steer-1', type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'steer now' },
    }) + '\n');

    const queuedLookup = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-claude-steer');
    assert.equal(queuedLookup.status, 200);
    assert.equal(queuedLookup.body.disposition, 'queued');

    // Restart MachineService and verify queued attachment + intended_turn_id survive.
    env = await restartService(env, root, { paneText: claudeWorkingPane });
    const afterRestart = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-claude-steer');
    assert.equal(afterRestart.status, 200);
    assert.equal(afterRestart.body.disposition, 'queued');

    // Provider drains queued_command as a positively linked same-run steer.
    fs.appendFileSync(logFile, JSON.stringify({
      type: 'user',
      uuid: 'u-steer-row',
      parentUuid: 'u-base',
      steering: true,
      queued_command_id: 'q-steer-1',
      origin: { kind: 'human' },
      message: { content: 'steer now' },
    }) + '\n');

    const acceptedLookup = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-claude-steer');
    assert.equal(acceptedLookup.status, 200);
    assert.equal(acceptedLookup.body.disposition, 'accepted');
    assert.equal(acceptedLookup.body.turn_id, 'u-base');
    assert.equal(acceptedLookup.body.turn_state, 'active');

    // Intermediate assistant progress does NOT prematurely mark turn ended.
    fs.appendFileSync(logFile, [
      JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Working on steer...' }] } }),
      JSON.stringify({ type: 'progress', data: { step: 1 } }),
    ].join('\n') + '\n');
    const midTurn = await claude.leadInputTurn(env.instance.sessions['wc-t-lead'], claudeWorkingPane, { turn_id: 'u-base' });
    assert.equal(midTurn.turn_id, 'u-base');
    assert.equal(midTurn.turn_state, 'active');

    // Terminal duration marker ends the turn.
    fs.appendFileSync(logFile, JSON.stringify({ type: 'system', subtype: 'turn_duration', durationMs: 1200 }) + '\n');
    env.setPane(claudeIdlePane);
    const endedTurn = await claude.leadInputTurn(env.instance.sessions['wc-t-lead'], claudeIdlePane, { turn_id: 'u-base' });
    assert.equal(endedTurn.turn_id, 'u-base');
    assert.equal(endedTurn.turn_state, 'ended');
  } finally {
    await env.close();
  }
});

test('Claude reconciles a stored queued receipt from an inline model request and settles it with the running turn', async () => {
  const root = await makeTemp('wc-inline-claude-');
  const logFile = path.join(root, 'inline.jsonl');
  const writeRows = (...rows) => fs.appendFileSync(logFile, rows.map(row => JSON.stringify(row) + '\n').join(''));
  writeRows({ type: 'user', uuid: 'original-turn', origin: { kind: 'human' }, message: { content: 'Original task' } });
  let env = await setupService(root, { paneText: claudeWorkingPane });
  try {
    const session = seedLead(env, {
      cli: 'claude',
      account: 'default-claude',
      cli_session_id: 'inline',
      source_transcript: logFile,
    });
    const boundary = await claude.leadInputBoundary(session);
    const prompt = 'Read the results\nand finish';
    const reminder = `The user sent a new message while you were working:\n${prompt}\n\nAddress the message above as you continue this turn.`;
    writeRows({
      type: 'attachment', uuid: 'inline-attachment', sessionId: 'inline', renderedRole: 'system',
      attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, humanTurn: true, prompt },
      rendered: [{ content: `<system-reminder>\n${reminder}\n</system-reminder>` }],
    });
    const receipt = { id: 'inline-receipt', disposition: 'queued', boundary, text: prompt };
    const evidence = await claude.leadInputEvidence(session, receipt, claudeWorkingPane);
    assert.equal(evidence.disposition, 'queued');
    receipt.transcript_record = evidence.transcript_record;
    session.lead_input = { enrolled: true, receipts: { [receipt.id]: receipt } };
    await env.instance.persistSessions();

    env = await restartService(env, root, { paneText: claudeWorkingPane });
    const lookup = () => api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/inline-receipt');
    const request = (sessionId, text) => ({
      type: 'api-request-blob', sessionId,
      message: { role: 'user', content: [{ type: 'tool_result', content: 'Result' }, { type: 'text', text }] },
    });
    writeRows(request('other-session', reminder), request('inline', 'Unrelated request'));
    assert.equal((await lookup()).body.disposition, 'queued');

    writeRows(request('inline', reminder));
    const active = (await lookup()).body;
    assert.equal(active.disposition, 'accepted');
    assert.equal(active.turn_id, 'original-turn');
    assert.equal(active.turn_state, 'active');
    assert.equal(active.transcript_record.uuid, 'inline-attachment');
    assert.equal(active.no_completion_due, undefined);

    writeRows({ type: 'system', subtype: 'stop_hook_summary', preventedContinuation: true });
    env.setPane(claudeIdlePane);
    assert.equal((await lookup()).body.turn_state, 'active');
    writeRows({ type: 'system', subtype: 'stop_hook_summary', preventedContinuation: false });
    const ended = (await lookup()).body;
    assert.equal(ended.turn_state, 'ended');
    assert.equal(ended.no_completion_due, true);

    writeRows({ type: 'system', subtype: 'turn_duration', durationMs: 1200 });
    const recovered = await claude.leadInputEvidence(session, receipt, claudeIdlePane);
    assert.equal(recovered.disposition, 'accepted');
    assert.equal(recovered.turn_id, 'original-turn');
    assert.equal(recovered.turn_state, 'ended');
  } finally {
    await env.close();
  }
});

test('Claude separates intended_turn_id from known later receiver, refuses competing identical human entries and conflicting IDs, and distinguishes ambiguous vs positive discard', async () => {
  const root = await makeTemp('wc-send-now-claude-cases-');
  const acctDir = path.join(root, 'claude-acct');
  const projDir = path.join(acctDir, 'projects', 'proj-1');
  fs.mkdirSync(projDir, { recursive: true });

  // 1. Known later receiver after queued draining (intended_turn_id !== actual receiving run).
  const laterLog = path.join(projDir, 'sess-later.jsonl');
  fs.writeFileSync(laterLog, JSON.stringify({ type: 'user', uuid: 'u-old', origin: { kind: 'human' }, message: { content: 'old' } }) + '\n');
  const laterSess = { name: 'wc-c-later', account: 'a1', account_dir: acctDir, cli_session_id: 'sess-later', source_transcript: laterLog, lead_input: { receipts: {} } };
  const laterBoundary = await claude.leadInputBoundary(laterSess, claudeWorkingPane);
  fs.appendFileSync(laterLog, [
    JSON.stringify({ type: 'system', subtype: 'turn_duration', durationMs: 500 }),
    JSON.stringify({ type: 'attachment', attachment: { id: 'q-later', type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'follow up' } }),
    JSON.stringify({ type: 'user', uuid: 'u-later', parentUuid: 'asst-1', queued_command_id: 'q-later', origin: { kind: 'human' }, message: { content: 'follow up' } }),
  ].join('\n') + '\n');
  const laterEv = await claude.leadInputEvidence(laterSess, {
    id: 'r-later',
    intent: 'send_now',
    intended_turn_id: 'u-old',
    turn_id: null,
    text: 'follow up',
    boundary: laterBoundary,
  }, claudeWorkingPane);
  assert.equal(laterEv.disposition, 'accepted');
  assert.equal(laterEv.turn_id, 'u-later');
  assert.equal(laterEv.same_turn, undefined);

  // 2. Competing identical human entries & conflicting provider IDs remain queued.
  const ambigLog = path.join(projDir, 'sess-ambig.jsonl');
  fs.writeFileSync(ambigLog, '');
  const ambigSess = { name: 'wc-c-ambig', account: 'a1', account_dir: acctDir, cli_session_id: 'sess-ambig', source_transcript: ambigLog, lead_input: { receipts: {} } };
  const ambigBoundary = { kind: 'file', cli: 'claude', cli_session_id: 'sess-ambig', file: ambigLog, dev: fs.statSync(ambigLog).dev, ino: fs.statSync(ambigLog).ino, offset: 0, account: 'a1' };
  fs.writeFileSync(ambigLog, [
    JSON.stringify({ type: 'attachment', attachment: { id: 'q-1', type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'repeat me' } }),
    JSON.stringify({ type: 'user', uuid: 'u-conflict', queued_command_id: 'q-other', origin: { kind: 'human' }, message: { content: 'repeat me' } }),
  ].join('\n') + '\n');
  const conflictEv = await claude.leadInputEvidence(ambigSess, { id: 'r-conf', text: 'repeat me', boundary: ambigBoundary }, claudeWorkingPane);
  assert.equal(conflictEv.disposition, 'queued');

  fs.appendFileSync(ambigLog, [
    JSON.stringify({ type: 'user', uuid: 'u-cand-1', origin: { kind: 'human' }, message: { content: 'repeat me' } }),
    JSON.stringify({ type: 'user', uuid: 'u-cand-2', origin: { kind: 'human' }, message: { content: 'repeat me' } }),
  ].join('\n') + '\n');
  const ambigEv = await claude.leadInputEvidence(ambigSess, { id: 'r-ambig', text: 'repeat me', boundary: ambigBoundary }, claudeWorkingPane);
  assert.equal(ambigEv.disposition, 'queued');

  // Adding a positively linked row resolves the ambiguity.
  fs.appendFileSync(ambigLog, JSON.stringify({ type: 'user', uuid: 'u-linked', queued_command_id: 'q-1', origin: { kind: 'human' }, message: { content: 'repeat me' } }) + '\n');
  const linkedEv = await claude.leadInputEvidence(ambigSess, { id: 'r-linked', text: 'repeat me', boundary: ambigBoundary }, claudeWorkingPane);
  assert.equal(linkedEv.disposition, 'accepted');
  assert.equal(linkedEv.turn_id, 'u-linked');

  // 3. Ambiguous vs positive discard.
  const discLog = path.join(projDir, 'sess-disc.jsonl');
  fs.writeFileSync(discLog, JSON.stringify({ type: 'attachment', attachment: { id: 'q-disc', type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'cancel me' } }) + '\n');
  const discStat = fs.statSync(discLog);
  const discBoundary = { kind: 'file', cli: 'claude', cli_session_id: 'sess-disc', file: discLog, dev: discStat.dev, ino: discStat.ino, offset: 0, account: 'a1' };
  const discSess = { name: 'wc-c-disc', account: 'a1', account_dir: acctDir, cli_session_id: 'sess-disc', source_transcript: discLog, lead_input: { receipts: {} } };

  // Ambiguous discard: missing prompt and missing id.
  fs.appendFileSync(discLog, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded' } }) + '\n');
  const ambigDiscEv = await claude.leadInputEvidence(discSess, { id: 'r-disc', text: 'cancel me', boundary: discBoundary }, claudeIdlePane);
  assert.equal(ambigDiscEv.disposition, 'queued');

  // Conflicting id discard.
  fs.appendFileSync(discLog, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id: 'q-other', prompt: 'cancel me' } }) + '\n');
  const confDiscEv = await claude.leadInputEvidence(discSess, { id: 'r-disc', text: 'cancel me', boundary: discBoundary }, claudeIdlePane);
  assert.equal(confDiscEv.disposition, 'queued');

  // Positive discard: matching queued_command_id and prompt.
  fs.appendFileSync(discLog, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id: 'q-disc', prompt: 'cancel me' } }) + '\n');
  const posDiscEv = await claude.leadInputEvidence(discSess, { id: 'r-disc', text: 'cancel me', boundary: discBoundary }, claudeIdlePane);
  assert.equal(posDiscEv.disposition, 'unsent');
  assert.equal(posDiscEv.reason, 'queued_discarded');
});

test('Codex original intended active rollout with proven same-turn input retains matched provider turn and original generation', async () => {
  const root = await makeTemp('wc-send-now-codex-');
  const acctDir = path.join(root, 'codex-acct');
  const rollout = path.join(acctDir, 'sessions', '2026', '12', '06', 'rollout-2026-12-06T00-00-00-th-codex-1.jsonl');
  fs.mkdirSync(path.dirname(rollout), { recursive: true });
  fs.writeFileSync(rollout, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't-active' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:02Z', type: 'turn_context', payload: { turn_id: 't-active', model: 'gpt-6.1-sol', effort: 'high' } }),
  ].join('\n') + '\n');

  const env = await setupService(root, { paneText: codexWorkingPane });
  try {
    const session = seedLead(env, {
      cli: 'codex',
      account: 'default-codex',
      account_dir: acctDir,
      codex_thread_id: 'th-codex-1',
      source_transcript: rollout,
      pane_generation: 3,
      managed_turn_generation: 7,
    });
    await env.instance.persistSessions();

    const enroll = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-codex-1',
      session_instance: 'inst-1',
      pane_generation: 3,
    });
    assert.equal(enroll.status, 200);

    const submit = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-codex-1',
      kind: 'user',
      intent: 'send_now',
      turn_id: 't-active',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-codex',
      text: 'same turn codex',
    });
    assert.equal(submit.status, 200);
    // No fake acceptance from tmux success alone.
    assert.equal(submit.body.disposition, 'pending');
    assert.equal(submit.body.turn_id, null);

    const boundaryBeforeSameTurn = await codex.leadInputBoundary(session, codexWorkingPane);
    assert.equal(boundaryBeforeSameTurn.pane_generation, 3);

    // Append proven same-turn UserMessage in the active rollout.
    fs.appendFileSync(rollout, JSON.stringify({
      timestamp: '2026-12-06T00:00:03Z',
      type: 'event_msg',
      payload: { type: 'item_completed', turn_id: 't-active', item: { type: 'UserMessage', content: [{ type: 'text', text: 'same turn codex' }] } },
    }) + '\n');

    const receiptLookup = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-codex-1');
    assert.equal(receiptLookup.status, 200);
    assert.equal(receiptLookup.body.disposition, 'accepted');
    assert.equal(receiptLookup.body.turn_id, 't-active');
    assert.equal(receiptLookup.body.turn_state, 'active');

    // Direct adapter check: intended_turn_id (with turn_id: null) proves same_turn and retains pane_generation.
    const directSession = { ...session, lead_input: { receipts: {} } };
    const directEv = await codex.leadInputEvidence(directSession, {
      id: 'rcpt-codex-direct',
      intent: 'send_now',
      intended_turn_id: 't-active',
      turn_id: null,
      text: 'same turn codex',
      boundary: boundaryBeforeSameTurn,
    }, codexWorkingPane);
    assert.equal(directEv.disposition, 'accepted');
    assert.equal(directEv.same_turn, true);
    assert.equal(directEv.turn_id, 't-active');

    // leadInputTurn accepts active_turn_id (the li state shape passed by T8).
    assert.deepEqual(await codex.leadInputTurn(session, codexWorkingPane, { active_turn_id: 't-active' }), {
      turn_id: 't-active',
      turn_state: 'active',
    });

    // If Send now instead landed in a later turn t-next, intended_turn_id is kept separate.
    const boundaryBeforeNext = await codex.leadInputBoundary(session, codexWorkingPane);
    fs.appendFileSync(rollout, [
      JSON.stringify({ timestamp: '2026-12-06T00:00:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't-active' } }),
      JSON.stringify({ timestamp: '2026-12-06T00:00:05Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't-next' } }),
      JSON.stringify({ timestamp: '2026-12-06T00:00:06Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 't-next', item: { type: 'UserMessage', content: [{ type: 'text', text: 'later codex' }] } } }),
    ].join('\n') + '\n');
    const laterEv = await codex.leadInputEvidence(session, {
      id: 'rcpt-codex-later',
      intent: 'send_now',
      intended_turn_id: 't-active',
      turn_id: null,
      text: 'later codex',
      boundary: boundaryBeforeNext,
    }, codexWorkingPane);
    assert.equal(laterEv.disposition, 'accepted');
    assert.equal(laterEv.turn_id, 't-next');
    assert.equal(laterEv.same_turn, undefined);
  } finally {
    await env.close();
  }
});

test('Antigravity active same-turn acceptance, unread prior completion before Send now, and intermediate tool call with draft ambiguity', async () => {
  const root = await makeTemp('wc-send-now-agy-');
  const transcript = path.join(root, 'agy-conv.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'USER_INPUT', content: '[wc:role] Role: lead\nstart', step_index: 1 }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'read_file' }], step_index: 2 }),
  ].join('\n') + '\n');

  const env = await setupService(root, { paneText: agyWorkingPane });
  try {
    const session = seedLead(env, {
      cli: 'agy',
      account: 'default-agy',
      agy_conversation_id: 'conv-agy-1',
      source_transcript: transcript,
      pane_generation: 4,
    });
    await env.instance.persistSessions();

    const enroll = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-agy-1',
      session_instance: 'inst-1',
      pane_generation: 4,
    });
    assert.equal(enroll.status, 200);

    const submit = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-1',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-agy-1:0',
      session_instance: 'inst-1',
      pane_generation: 4,
      account: 'default-agy',
      text: 'steer agy',
    });
    assert.equal(submit.status, 200);
    // No fake acceptance from tmux success alone.
    assert.equal(submit.body.disposition, 'pending');

    fs.appendFileSync(transcript, JSON.stringify({ type: 'USER_INPUT', content: 'steer agy', step_index: 3 }) + '\n');
    const lookup = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-agy-1');
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.disposition, 'accepted');
    assert.equal(lookup.body.turn_id, 'agy:conv-agy-1:0');
    assert.equal(lookup.body.turn_state, 'active');

    // Ambiguous case: intermediate planner tool call + current draft in composer with idle footer does NOT prove completion.
    fs.appendFileSync(transcript, JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'run_command' }], step_index: 4 }) + '\n');
    const statMid = fs.statSync(transcript);
    const draftPane = '────────────────────\n> unfinished draft\n────────────────────\n  ? for shortcuts\n';
    const ambigComp = agy.leadInputCompletion(session, {
      ...agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-agy-1', transcriptPath: transcript }),
      source_id: 'src-agy-ambig',
      source_evidence: {
        provider: 'agy',
        session: 'wc-t-lead',
        session_instance: 'inst-1',
        account: 'default-agy',
        pane_generation: 4,
        provider_ids: { conversation_id: 'conv-agy-1' },
        transcript: { path: transcript, dev: statMid.dev, ino: statMid.ino, complete_offset: statMid.size, last_user_offset: 0 },
      },
    }, session.lead_input, draftPane);
    assert.equal(ambigComp.disposition, 'pending');

    // Positive completion with terminal PLANNER_RESPONSE (no tool_calls) and idle pane.
    fs.appendFileSync(transcript, JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 5 }) + '\n');
    const statDone = fs.statSync(transcript);
    const posComp = agy.leadInputCompletion(session, {
      ...agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-agy-1', transcriptPath: transcript }),
      source_id: 'src-agy-done',
      source_evidence: {
        provider: 'agy',
        session: 'wc-t-lead',
        session_instance: 'inst-1',
        account: 'default-agy',
        pane_generation: 4,
        provider_ids: { conversation_id: 'conv-agy-1' },
        transcript: { path: transcript, dev: statDone.dev, ino: statDone.ino, complete_offset: statDone.size, last_user_offset: 0 },
      },
    }, session.lead_input, agyIdlePane);
    assert.equal(posComp.disposition, 'terminal');
    assert.equal(posComp.turn_id, 'agy:conv-agy-1:0');
  } finally {
    await env.close();
  }

  // Unread prior completion before Send now: refused as intended_turn_ended even when a draft hides idle footer.
  const root2 = await makeTemp('wc-send-now-agy-unread-');
  const transcript2 = path.join(root2, 'agy-unread.jsonl');
  fs.writeFileSync(transcript2, [
    JSON.stringify({ type: 'USER_INPUT', content: '[wc:role] Role: lead\nstart', step_index: 1 }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 2 }),
  ].join('\n') + '\n');
  const env2 = await setupService(root2, { paneText: agyIdlePane });
  try {
    const sess2 = seedLead(env2, {
      cli: 'agy',
      account: 'default-agy',
      agy_conversation_id: 'conv-agy-2',
      source_transcript: transcript2,
      pane_generation: 1,
    });
    await env2.instance.persistSessions();
    await api(env2, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-agy-2',
      session_instance: 'inst-1',
      pane_generation: 1,
    });
    const refused = await api(env2, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-unread',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-agy-2:0',
      session_instance: 'inst-1',
      pane_generation: 1,
      account: 'default-agy',
      text: 'late send now',
    });
    assert.equal(refused.status, 200);
    assert.equal(refused.body.disposition, 'no_effect');
    assert.equal(refused.body.reason, 'intended_turn_ended');

    // Also verify separation when Send now lands after an unread prior completion.
    const boundaryBefore = agy.leadInputBoundary(sess2);
    fs.appendFileSync(transcript2, JSON.stringify({ type: 'USER_INPUT', content: 'late send now', step_index: 3 }) + '\n');
    const laterEv = agy.leadInputEvidence(sess2, {
      id: 'r-agy-later',
      intent: 'send_now',
      intended_turn_id: 'agy:conv-agy-2:0',
      turn_id: null,
      text: 'late send now',
      boundary: boundaryBefore,
    }, agyWorkingPane);
    assert.equal(laterEv.disposition, 'accepted');
    assert.notEqual(laterEv.turn_id, 'agy:conv-agy-2:0');
    assert.equal(laterEv.same_turn, undefined);
  } finally {
    await env2.close();
  }
});

test('Antigravity does not accept a matching input with a conflicting steering target', async () => {
  const root = await makeTemp('wc-send-now-agy-conflict-');
  const file = path.join(root, 'conversation.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'USER_INPUT', content: 'Start work' })}\n`);
  const session = { source_transcript: file, agy_conversation_id: 'bound-conversation', account: 'default-agy' };
  const boundary = agy.leadInputBoundary(session);
  fs.appendFileSync(file, `${JSON.stringify({ type: 'USER_INPUT', content: 'Steer', steering: true, target_turn_id: 'another-turn' })}\n`);

  const evidence = agy.leadInputEvidence(session, {
    id: 'steering-input', intent: 'send_now', intended_turn_id: 'agy:bound-conversation:0', text: 'Steer', boundary,
  }, agyWorkingPane);
  assert.equal(evidence.disposition, 'pending');
});

test('Claude leadInputTurn compares row indices in res.rows space when metadata/assistant precede original and same-run steer follows', async () => {
  const root = await makeTemp('wc-claude-row-coord-');
  const acctDir = path.join(root, 'claude-acct');
  const projDir = path.join(acctDir, 'projects', 'proj-coord');
  fs.mkdirSync(projDir, { recursive: true });
  const logFile = path.join(projDir, 'sess-coord.jsonl');
  fs.writeFileSync(logFile, [
    JSON.stringify({ type: 'system', subtype: 'session_start' }),
    JSON.stringify({ type: 'user', uuid: 'u-meta', isMeta: true, origin: { kind: 'human' }, message: { content: 'meta preamble' } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'preamble' }] } }),
    JSON.stringify({ type: 'user', uuid: 'u-orig', origin: { kind: 'human' }, message: { content: 'original task' } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu-1', name: 'Read', input: {} }] } }),
    JSON.stringify({ type: 'user', uuid: 'u-steer', parentUuid: 'u-orig', steering: true, origin: { kind: 'human' }, message: { content: 'same-run steer' } }),
    JSON.stringify({ type: 'progress', data: { step: 2 } }),
  ].join('\n') + '\n');

  const env = await setupService(root, { paneText: claudeWorkingPane });
  try {
    const session = seedLead(env, {
      cli: 'claude',
      account: 'default-claude',
      account_dir: acctDir,
      cli_session_id: 'sess-coord',
      source_transcript: logFile,
      pane_generation: 2,
    });
    await env.instance.persistSessions();

    // Direct adapter check: original row at res.rows[3] followed by same-run steer at res.rows[5] must stay active (not superseded).
    const activeSameRun = await claude.leadInputTurn(session, claudeWorkingPane, { turn_id: 'u-orig' });
    assert.deepEqual(activeSameRun, { turn_id: 'u-orig', turn_state: 'active' });

    // Intermediate tool_use + progress must not complete the turn even if pane has idle footer.
    const noIntermediateComplete = await claude.leadInputTurn(session, claudeIdlePane, { turn_id: 'u-orig' });
    assert.deepEqual(noIntermediateComplete, { turn_id: 'u-orig', turn_state: 'active' });

    // Active same-run buffered draft retry succeeds under MachineService pre-paste/pre-Enter checks.
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-coord',
      session_instance: 'inst-1',
      pane_generation: 2,
    });
    const origTmux = env.instance.tmux;
    let dropEnterOnce = true;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'send-keys' && args.includes('Enter') && dropEnterOnce) {
        dropEnterOnce = false;
        return { ok: false, status: 1, stdout: '', stderr: 'enter dropped' };
      }
      return origTmux(args, opts);
    };
    const buffered = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-coord-draft',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'u-orig',
      session_instance: 'inst-1',
      pane_generation: 2,
      account: 'default-claude',
      text: 'follow-up steer',
    });
    assert.equal(buffered.status, 200);
    assert.equal(buffered.body.disposition, 'buffered');
    assert.equal(buffered.body.reason, 'tmux_enter_failed');

    const retried = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-coord-draft',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'u-orig',
      session_instance: 'inst-1',
      pane_generation: 2,
      account: 'default-claude',
      text: 'follow-up steer',
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.disposition, 'pending');

    // Distinct non-steering human successor produces expected successor fields and blocks late send_now.
    fs.appendFileSync(logFile, [
      JSON.stringify({ type: 'attachment', attachment: { id: 'q-succ', type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'follow-up steer' } }),
      JSON.stringify({ type: 'user', uuid: 'u-succ', origin: { kind: 'human' }, message: { content: 'follow-up steer' } }),
    ].join('\n') + '\n');
    const succTurn = await claude.leadInputTurn(session, claudeWorkingPane, { turn_id: 'u-orig' });
    assert.deepEqual(succTurn, {
      turn_id: 'u-orig',
      turn_state: 'ended',
      predecessor_terminal: true,
      successor_turn_id: 'u-succ',
      successor_state: 'active',
      attributed_queued: true,
    });

    const settledDraft = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/rcpt-coord-draft');
    assert.equal(settledDraft.status, 200);
    assert.equal(settledDraft.body.disposition, 'accepted');
    assert.equal(settledDraft.body.turn_id, 'u-succ');

    const lateRefused = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-coord-late',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'u-orig',
      session_instance: 'inst-1',
      pane_generation: 2,
      account: 'default-claude',
      text: 'too late',
    });
    assert.equal(lateRefused.status, 200);
    assert.equal(lateRefused.body.disposition, 'no_effect');
    assert.equal(lateRefused.body.reason, 'intended_turn_ended');
  } finally {
    await env.close();
  }
});

test('Antigravity leadInputTurn requires binding/coordinates, distinguishes same-turn vs known successor vs uncorrelated USER_INPUT, and enforces pre-paste/pre-Enter guards', async () => {
  const root = await makeTemp('wc-agy-ownership-');
  const transcript = path.join(root, 'agy-ownership.jsonl');
  const row0 = JSON.stringify({ type: 'USER_INPUT', content: '[wc:role] Role: lead\ninitial', step_index: 1 }) + '\n';
  const row1 = JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'read_file' }], step_index: 2 }) + '\n';
  fs.writeFileSync(transcript, row0 + row1);

  // 1. Unbound session with working pane must return unknown (and pre-paste send_now must refuse).
  const unboundSession = { name: 'wc-agy-unbound', cli: 'agy' };
  assert.deepEqual(agy.leadInputTurn(unboundSession, agyWorkingPane, { turn_id: 'agy:conv-missing:0' }), {
    turn_id: 'agy:conv-missing:0',
    turn_state: 'unknown',
  });

  // 2. Bound session with missing original coordinates and working pane must return unknown.
  const boundSession = {
    name: 'wc-agy-bound',
    cli: 'agy',
    agy_conversation_id: 'conv-own',
    source_transcript: transcript,
    lead_input: { receipts: {} },
  };
  assert.deepEqual(agy.leadInputTurn(boundSession, agyWorkingPane, { turn_id: 'agy:conv-own:9999' }), {
    turn_id: 'agy:conv-own:9999',
    turn_state: 'unknown',
  });

  // Absence of completion with idle footer must not infer active or ended.
  assert.deepEqual(agy.leadInputTurn(boundSession, agyIdlePane, { turn_id: 'agy:conv-own:0' }), {
    turn_id: 'agy:conv-own:0',
    turn_state: 'unknown',
  });

  // 3. Known same-turn (via durable receipt coordinate and direct provider flag) keeps original turn active.
  const steerOffset = fs.statSync(transcript).size;
  const row2SameTurn = JSON.stringify({ type: 'USER_INPUT', content: 'same turn steer', step_index: 3 }) + '\n';
  fs.appendFileSync(transcript, row2SameTurn);
  const sameTurnState = {
    active_turn_id: 'agy:conv-own:0',
    receipts: {
      rSame: {
        id: 'rSame',
        disposition: 'accepted',
        intent: 'send_now',
        intended_turn_id: 'agy:conv-own:0',
        turn_id: 'agy:conv-own:0',
        transcript_record: { offset: steerOffset },
      },
    },
  };
  assert.deepEqual(agy.leadInputTurn(boundSession, agyWorkingPane, sameTurnState), {
    turn_id: 'agy:conv-own:0',
    turn_state: 'active',
  });

  // 3b. Direct provider row evidence (same_turn: true) without receipt keeps original turn active, and unread tail completion with idle pane reports ended.
  const directSameTranscript = path.join(root, 'agy-direct-same.jsonl');
  fs.writeFileSync(directSameTranscript, row0 + row1 + JSON.stringify({ type: 'USER_INPUT', content: 'direct steer', same_turn: true, step_index: 3 }) + '\n');
  const directSameSession = { name: 'wc-agy-ds', cli: 'agy', agy_conversation_id: 'conv-ds', source_transcript: directSameTranscript, lead_input: { receipts: {} } };
  assert.deepEqual(agy.leadInputTurn(directSameSession, agyWorkingPane, { turn_id: 'agy:conv-ds:0' }), {
    turn_id: 'agy:conv-ds:0',
    turn_state: 'active',
  });
  fs.appendFileSync(directSameTranscript, JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 4 }) + '\n');
  assert.deepEqual(agy.leadInputTurn(directSameSession, agyIdlePane, { turn_id: 'agy:conv-ds:0' }), {
    turn_id: 'agy:conv-ds:0',
    turn_state: 'ended',
  });

  // 4. Newer uncorrelated USER_INPUT (no durable receipt, no same_turn/turn_id, no prior completion) returns unknown.
  const uncorrTranscript = path.join(root, 'agy-uncorr.jsonl');
  fs.writeFileSync(uncorrTranscript, row0 + row1 + JSON.stringify({ type: 'USER_INPUT', content: 'uncorrelated input', step_index: 3 }) + '\n');
  const uncorrSession = { name: 'wc-agy-uncorr', cli: 'agy', agy_conversation_id: 'conv-uncorr', source_transcript: uncorrTranscript, lead_input: { receipts: {} } };
  assert.deepEqual(agy.leadInputTurn(uncorrSession, agyWorkingPane, { turn_id: 'agy:conv-uncorr:0' }), {
    turn_id: 'agy:conv-uncorr:0',
    turn_state: 'unknown',
  });

  // 5. Known later receiving run (durable receipt on newer USER_INPUT with distinct turn_id) marks original ended with successor.
  const laterOffset = fs.statSync(transcript).size;
  fs.appendFileSync(transcript, JSON.stringify({ type: 'USER_INPUT', content: 'later run', step_index: 4 }) + '\n');
  const laterTurnId = `agy:conv-own:${laterOffset}`;
  const laterState = {
    active_turn_id: 'agy:conv-own:0',
    receipts: {
      ...sameTurnState.receipts,
      rLater: {
        id: 'rLater',
        disposition: 'accepted',
        intent: 'send_now',
        intended_turn_id: 'agy:conv-own:0',
        turn_id: laterTurnId,
        transcript_record: { offset: laterOffset },
      },
    },
  };
  assert.deepEqual(agy.leadInputTurn(boundSession, agyWorkingPane, laterState), {
    turn_id: 'agy:conv-own:0',
    turn_state: 'ended',
    predecessor_terminal: true,
    successor_turn_id: laterTurnId,
    successor_state: 'active',
  });

  // 6. Unprepared terminal PLANNER_RESPONSE written before a newer uncorrelated USER_INPUT independently proves original ended.
  const endedTranscript = path.join(root, 'agy-ended-before-uncorr.jsonl');
  fs.writeFileSync(endedTranscript, [
    JSON.stringify({ type: 'USER_INPUT', content: '[wc:role] Role: lead\ninitial', step_index: 1 }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 2 }),
    JSON.stringify({ type: 'USER_INPUT', content: 'newer uncorrelated', step_index: 3 }),
  ].join('\n') + '\n');
  const endedSession = { name: 'wc-agy-ended', cli: 'agy', agy_conversation_id: 'conv-ended', source_transcript: endedTranscript, lead_input: { receipts: {} } };
  assert.deepEqual(agy.leadInputTurn(endedSession, agyWorkingPane, { turn_id: 'agy:conv-ended:0' }), {
    turn_id: 'agy:conv-ended:0',
    turn_state: 'ended',
  });

  // 7. Pre-paste and pre-Enter MachineService enforcement on unbound, missing coordinates, and uncorrelated USER_INPUT.
  const unboundEnv = await setupService(root, { paneText: agyWorkingPane });
  try {
    seedLead(unboundEnv, {
      cli: 'agy',
      account: 'default-agy',
      pane_generation: 3,
    });
    await unboundEnv.instance.persistSessions();
    await api(unboundEnv, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-agy-unbound',
      session_instance: 'inst-1',
      pane_generation: 3,
    });
    const unboundBefore = unboundEnv.tmuxCalls.length;
    const unboundPrePaste = await api(unboundEnv, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-unbound',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-unbound:0',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-agy',
      text: 'should not paste unbound',
    });
    assert.equal(unboundPrePaste.status, 200);
    assert.equal(unboundPrePaste.body.disposition, 'no_effect');
    assert.equal(unboundPrePaste.body.reason, 'missing_boundary');
    assert.equal(unboundEnv.tmuxCalls.length, unboundBefore);
  } finally {
    await unboundEnv.close();
  }

  const svcTranscript = path.join(root, 'agy-svc.jsonl');
  fs.writeFileSync(svcTranscript, row0 + row1);
  const env = await setupService(root, { paneText: agyWorkingPane });
  try {
    const svcSession = seedLead(env, {
      cli: 'agy',
      account: 'default-agy',
      agy_conversation_id: 'conv-svc',
      source_transcript: svcTranscript,
      pane_generation: 3,
    });
    await env.instance.persistSessions();
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', {
      enrollment_id: 'enr-agy-svc',
      session_instance: 'inst-1',
      pane_generation: 3,
    });

    // Missing original coordinates -> pre-paste refuses with turn_uncertain and performs no tmux paste/enter.
    svcSession.lead_input.active_turn_id = 'agy:conv-svc:8888';
    const beforeCalls = env.tmuxCalls.length;
    const missingPrePaste = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-missing',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-svc:8888',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-agy',
      text: 'should not paste',
    });
    assert.equal(missingPrePaste.status, 200);
    assert.equal(missingPrePaste.body.disposition, 'no_effect');
    assert.equal(missingPrePaste.body.reason, 'turn_uncertain');
    assert.equal(env.tmuxCalls.length, beforeCalls);

    // Pre-Enter: uncorrelated USER_INPUT arrives after paste succeeds and before Enter -> buffered with turn_uncertain, no Enter sent.
    svcSession.lead_input.active_turn_id = 'agy:conv-svc:0';
    const origTmux = env.instance.tmux;
    let injectUncorrelatedOnPaste = true;
    env.instance.tmux = (args, opts) => {
      const res = origTmux(args, opts);
      if (args[0] === 'paste-buffer' && injectUncorrelatedOnPaste) {
        injectUncorrelatedOnPaste = false;
        fs.appendFileSync(svcTranscript, JSON.stringify({ type: 'USER_INPUT', content: 'intervening uncorrelated', step_index: 3 }) + '\n');
      }
      return res;
    };
    const enterCallsBefore = env.tmuxCalls.filter(c => c.args[0] === 'send-keys').length;
    const preEnterBlocked = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-preenter',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-svc:0',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-agy',
      text: 'race before enter',
    });
    assert.equal(preEnterBlocked.status, 200);
    assert.equal(preEnterBlocked.body.disposition, 'buffered');
    assert.equal(preEnterBlocked.body.reason, 'turn_uncertain');
    const enterCallsAfter = env.tmuxCalls.filter(c => c.args[0] === 'send-keys').length;
    assert.equal(enterCallsAfter, enterCallsBefore);

    // Buffered retry of rcpt-agy-preenter also stays blocked at pre-paste with turn_uncertain and sends no Enter.
    const retryPreEnter = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'rcpt-agy-preenter',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-svc:0',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-agy',
      text: 'race before enter',
    });
    assert.equal(retryPreEnter.status, 200);
    assert.equal(retryPreEnter.body.disposition, 'buffered');
    assert.equal(retryPreEnter.body.reason, 'turn_uncertain');
    assert.equal(env.tmuxCalls.filter(c => c.args[0] === 'send-keys').length, enterCallsBefore);

    // Pre-paste on a clean pane against the now-uncorrelated transcript refuses with no_effect / turn_uncertain.
    const svc2 = seedLead(env, {
      name: 'wc-t-lead-uncorr',
      cli: 'agy',
      account: 'default-agy',
      agy_conversation_id: 'conv-svc',
      source_transcript: svcTranscript,
      pane_generation: 3,
    });
    env.instance.liveTmux().add('wc-t-lead-uncorr');
    env.setPane(agyWorkingPane);
    await env.instance.persistSessions();
    await api(env, 'POST', '/v1/lead-input/wc-t-lead-uncorr/enroll', {
      enrollment_id: 'enr-agy-uncorr',
      session_instance: 'inst-1',
      pane_generation: 3,
    });
    svc2.lead_input.active_turn_id = 'agy:conv-svc:0';
    const callsBeforeUncorr = env.tmuxCalls.length;
    const uncorrPrePaste = await api(env, 'POST', '/v1/lead-input/wc-t-lead-uncorr/submit', {
      id: 'rcpt-agy-uncorr-prepaste',
      kind: 'user',
      intent: 'send_now',
      turn_id: 'agy:conv-svc:0',
      session_instance: 'inst-1',
      pane_generation: 3,
      account: 'default-agy',
      text: 'blocked pre-paste',
    });
    assert.equal(uncorrPrePaste.status, 200);
    assert.equal(uncorrPrePaste.body.disposition, 'no_effect');
    assert.equal(uncorrPrePaste.body.reason, 'turn_uncertain');
    assert.equal(env.tmuxCalls.length, callsBeforeUncorr);
  } finally {
    await env.close();
  }
});

const { createPickerHarness } = require('./helpers/lead-picker-fake');

const sendNow = { intent: 'send_now', turn_id: 'turn-1' };

test('Send now refuses a picker that appears during receipt persistence with no pane input', async () => {
  for (const picker of ['PICKER', 'PARTIAL']) {
    const root = await makeTemp('wc-send-now-pre-paste-');
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      h.onPersist(rec => rec.paste_possible && !rec.paste_succeeded, () => { h.pane = h[picker]; });
      const res = await h.submit('r-sn-pre', 'steer', sendNow);
      assert.equal(res.body.disposition, 'no_effect');
      assert.ok(['prompt_open', 'modal_obscured'].includes(res.body.reason), res.body.reason);
      assert.equal(h.pastes(), 0);
      assert.equal(h.keys(), 0);
      assert.equal(h.count(a => a[0] === 'delete-buffer'), 1);
      assert.equal(h.session.lead_terminal?.owned_draft ?? null, null);
    } finally {
      await h.close();
    }
  }
});

test('Send now recaptures after the awaited turn check and never presses Enter on a picker, including the Enter-only retry', async () => {
  const root = await makeTemp('wc-send-now-pre-enter-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    h.onTurn = () => {
      const rec = h.session.lead_input.receipts['r-sn-enter'];
      if (rec?.enter_attempted && h.flip) h.pane = h.PICKER;
    };
    h.flip = true;
    const first = await h.submit('r-sn-enter', 'steer text', sendNow);
    assert.equal(first.body.disposition, 'buffered');
    assert.equal(first.body.reason, 'prompt_open_before_enter');
    assert.equal(h.pastes(), 1);
    assert.equal(h.enters(), 0);
    const rec = h.session.lead_input.receipts['r-sn-enter'];
    assert.equal(rec.enter_attempted, false);
    assert.equal(h.session.lead_terminal.owned_draft.possible_enter, false);

    // The Enter-only path obeys the same recapture after its own awaited turn check.
    h.pane = '› steer text\n';
    const retryBlocked = await h.submit('r-sn-enter', 'steer text', sendNow);
    assert.equal(retryBlocked.body.disposition, 'buffered');
    assert.equal(h.enters(), 0);
    assert.equal(h.pastes(), 1);

    // With no picker the same receipt finishes by pressing Enter once.
    h.flip = false;
    h.pane = '› steer text\n';
    const delivered = await h.submit('r-sn-enter', 'steer text', sendNow);
    assert.equal(delivered.body.disposition, 'pending');
    assert.equal(h.enters(), 1);
    assert.equal(h.pastes(), 1);
  } finally {
    await h.close();
  }
});

test('Send now failed Enter with a still-visible draft stays pending and evidence-only until positive evidence', async () => {
  const root = await makeTemp('wc-send-now-enter-fail-');
  const h = await createPickerHarness(root);
  try {
    await h.enroll();
    h.enterResult = 'fail';
    const first = await h.submit('r-sn-fail', 'steer again', sendNow);
    assert.equal(first.body.disposition, 'pending');
    assert.equal(first.body.reason, 'tmux_enter_uncertain');
    assert.equal(h.pane, '› steer again\n');
    assert.equal(h.session.lead_terminal.owned_draft.possible_enter, true);

    h.enterResult = 'ok';
    const retry = await h.submit('r-sn-fail', 'steer again', sendNow);
    assert.equal(retry.body.disposition, 'pending');
    assert.equal(h.enters(), 1);
    assert.equal(h.pastes(), 1);

    h.evidence = { disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active' };
    const settled = await h.api('GET', `/v1/lead-input/${h.name}/receipts/r-sn-fail`);
    assert.equal(settled.body.disposition, 'accepted');
  } finally {
    await h.close();
  }
});

test('Send now refuses a stale pane instance or generation that appears during the awaited final turn check or the Enter write-ahead', async () => {
  const flips = [
    ['generation', s => { s.pane_generation = 2; }],
    ['instance', s => { s.session_instance = 'inst-2'; }],
  ];
  for (const where of ['turn_check', 'write_ahead']) {
    for (const [label, flip] of flips) {
      const root = await makeTemp(`wc-send-now-stale-${where}-${label}-`);
      const h = await createPickerHarness(root);
      try {
        await h.enroll();
        const id = `r-sn-stale-${where}-${label}`;
        if (where === 'turn_check') {
          h.onTurn = () => { if (h.session.lead_input.receipts[id]?.enter_attempted) flip(h.session); };
        } else {
          h.onPersist(rec => rec.enter_attempted, () => flip(h.session));
        }
        const res = await h.submit(id, 'steer stale', sendNow);
        assert.equal(res.body.disposition, 'buffered', `${where}/${label}`);
        assert.equal(res.body.reason, 'stale_pane_identity_before_enter');
        assert.equal(h.pastes(), 1, 'the paste happened before the change');
        assert.equal(h.enters(), 0, 'no Enter');
        assert.equal(h.keys(), 0, 'no key to any pane');
        const rec = h.session.lead_input.receipts[id];
        assert.equal(rec.enter_attempted, false);
        assert.equal(h.session.lead_terminal.owned_draft.possible_enter, false);
        // A retry still carrying the old identity is refused before any pane input.
        h.onTurn = null;
        const retry = await h.submit(id, 'steer stale', sendNow);
        assert.equal(retry.status, 409);
        assert.equal(h.keys(), 0);
        assert.equal(h.pastes(), 1);
      } finally {
        await h.close();
      }
    }
  }
});

test('Send now refuses an unrecognized surface or an emptied composer that replaces the earlier valid composer across the awaited turn check', async () => {
  for (const [label, replacement, reason] of [
    ['unrecognized', 'UNRECOGNIZED', 'focus_unconfirmed_before_enter'],
    ['emptied', 'EMPTY', 'draft_unverified_before_enter'],
  ]) {
    const root = await makeTemp(`wc-send-now-composer-${label}-`);
    const h = await createPickerHarness(root);
    try {
      await h.enroll();
      h.onTurn = () => {
        if (h.session.lead_input.receipts['r-sn-comp']?.enter_attempted) h.pane = h[replacement];
      };
      const res = await h.submit('r-sn-comp', 'steer composer', sendNow);
      assert.equal(res.body.disposition, 'buffered', label);
      assert.equal(res.body.reason, reason);
      assert.equal(h.enters(), 0);
      assert.equal(h.keys(), 0);
      const rec = h.session.lead_input.receipts['r-sn-comp'];
      assert.equal(rec.enter_attempted, false);
      assert.equal(h.session.lead_terminal.owned_draft.possible_enter, false);
    } finally {
      await h.close();
    }
  }
});

test('Send now buffered retry refuses an altered draft after the awaited turn check and accepts the exact owned draft, with or without a draft digest', async () => {
  for (const noDigest of [false, true]) {
    for (const altered of [true, false]) {
      const root = await makeTemp('wc-send-now-retry-draft-');
      const h = await createPickerHarness(root);
      try {
        h.noDigest = noDigest;
        h.clientActivity = 1000;
        await h.enroll();
        // First attempt: a picker appears at the final check, leaving a buffered draft.
        h.onTurn = () => {
          if (h.session.lead_input.receipts['r-sn-retry']?.enter_attempted) h.pane = h.PICKER;
        };
        const first = await h.submit('r-sn-retry', 'steer exact', sendNow);
        assert.equal(first.body.reason, 'prompt_open_before_enter');
        assert.equal(h.enters(), 0);

        // Retry: the draft is exact when the early checks run, then it changes
        // (or not) while the turn check awaits.
        h.pane = '› steer exact\n';
        h.onTurn = () => {
          if (h.session.lead_input.receipts['r-sn-retry']?.enter_attempted && altered) {
            h.pane = '› steer exact plus typing\n';
            h.clientActivity = 1001; // typing in the terminal moves tmux's activity clock
          }
        };
        const retry = await h.submit('r-sn-retry', 'steer exact', sendNow);
        const label = `noDigest=${noDigest} altered=${altered}`;
        if (altered) {
          assert.equal(retry.body.disposition, 'buffered', label);
          assert.equal(retry.body.reason, 'foreign_text_before_enter', label);
          assert.equal(h.enters(), 0, label);
          assert.equal(h.session.lead_input.receipts['r-sn-retry'].enter_attempted, false, label);
        } else {
          assert.equal(retry.body.disposition, 'pending', label);
          assert.equal(h.enters(), 1, label);
        }
        assert.equal(h.pastes(), 1, `${label}: the retry never repastes`);
      } finally {
        await h.close();
      }
    }
  }
});

test('Claude binds follow-update discard evidence to the main session on first and saved scans', async () => {
  const root = await makeTemp('wc-follow-discard-session-');
  const file = path.join(root, 'bound.jsonl');
  fs.writeFileSync(file, '');
  const stat = fs.statSync(file);
  const boundary = { kind: 'file', cli: 'claude', cli_session_id: 'main', file, dev: stat.dev, ino: stat.ino, offset: 0 };
  const session = { cli_session_id: 'main', status: 'ready', lead_input: { receipts: {} } };
  const text = '[wc:follow-update follow-1]\nPrivate update';
  const queue = { type: 'attachment', sessionId: 'main', attachment: { type: 'queued_command', id: 'q1', commandMode: 'prompt', origin: { kind: 'human' }, prompt: text } };
  const discard = fields => ({ type: 'attachment', ...fields, attachment: { type: 'queued_command_discarded', queued_command_id: 'q1', prompt: text } });
  const writeRows = rows => fs.writeFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join(''));
  const receipt = { id: 'follow-1', kind: 'follow_update', text, boundary };

  for (const fields of [{ sessionId: 'other' }, { sessionId: 'main', isSidechain: true }]) {
    writeRows([queue]);
    const initialQueue = await claude.leadInputEvidence(session, receipt, claudeIdlePane);
    assert.equal(initialQueue.disposition, 'queued');
    const saved = { ...receipt, disposition: 'queued', transcript_record: initialQueue.transcript_record };
    writeRows([queue, discard(fields)]);
    assert.equal((await claude.leadInputEvidence(session, receipt, claudeIdlePane)).disposition, 'queued');
    assert.equal((await claude.leadInputEvidence(session, saved, claudeIdlePane)).disposition, 'queued');
  }
  for (const fields of [{ sessionId: 'main' }, {}]) {
    writeRows([queue]);
    const queued = await claude.leadInputEvidence(session, receipt, claudeIdlePane);
    const saved = { ...receipt, disposition: 'queued', transcript_record: queued.transcript_record };
    writeRows([queue, discard(fields)]);
    for (const candidate of [receipt, saved]) {
      const evidence = await claude.leadInputEvidence(session, candidate, claudeIdlePane);
      assert.equal(evidence.disposition, 'unsent');
      assert.equal(evidence.reason, 'queued_discarded');
    }
  }
  writeRows([queue, discard({ sessionId: 'other' })]);
  assert.equal((await claude.leadInputEvidence(session, { ...receipt, kind: 'message' }, claudeIdlePane)).reason, 'queued_discarded');
});

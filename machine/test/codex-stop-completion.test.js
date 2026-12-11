'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const adapter = require('../../connectors').machine('codex');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture(t, { realVerifier = false } = {}) {
  const root = await makeTemp('codex-stop-completion-');
  const terminal = new Map();
  const saved = { observation: adapter.structuredStopObservation, verify: adapter.verifyStructuredStop, submission: adapter.submissionOutcome };
  t.after(() => {
    for (const [key, value] of Object.entries({ structuredStopObservation: saved.observation, verifyStructuredStop: saved.verify, submissionOutcome: saved.submission })) {
      if (value === undefined) delete adapter[key]; else adapter[key] = value;
    }
  });
  if (!realVerifier) {
    adapter.structuredStopObservation = raw => ({ session_id: raw.session_id, turn_id: raw.turn_id });
    adapter.verifyStructuredStop = async (pane, obs, cursor) => terminal.get(obs.turn_id) || { status: 'pending', cursor: cursor || { observed_at: obs.observed_at, offset: 0 } };
  }
  const makeService = () => {
    const service = new MachineService({ stateDir: root, pasteSettleMs: 0, submitVerifyTimeoutMs: 0 });
    service.log = () => {};
    service.config = {};
    service.pane = () => '› Ask Codex to do anything\n';
    service.tmux = () => { throw new Error('unexpected paste'); };
    return service;
  };
  const service = makeService();
  const pane = (name, provider) => ({ name, cli: 'codex', role: 'lead', status: 'ready', thread_id: name, account: 'codex-default', pane_generation: 1, hook_transport: 'structured-stop', codex_thread_id: provider, turn_active: true });
  service.sessions = { 'wc-a': pane('wc-a', 'thread-a'), 'wc-b': pane('wc-b', 'thread-b') };
  await service.persistSessions();
  const raw = (name, provider, turn, extra = {}) => service.spool('structured-hooks', { session: name, origin: { account: 'codex-default', generation: 1 }, payload: { session_id: provider, turn_id: turn, ...extra } });
  const evidence = (provider, turn, extra = {}) => ({ status: 'terminal', file: path.join(root, provider + '.jsonl'), dev: 1, ino: 2, turn_id: turn, session_id: provider, terminal_offset: 100, latest_turn_id: turn, outcome: 'success', answer: 'final answer', ...extra });
  const files = kind => fs.readdirSync(path.join(root, 'spool', kind), { withFileTypes: true }).filter(f => f.isFile() && f.name.endsWith('.json')).map(f => path.join(root, 'spool', kind, f.name)).sort();
  const events = () => { try { return files('events').map(f => JSON.parse(fs.readFileSync(f))); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
  const restart = () => { const next = makeService(); next.sessions = JSON.parse(fs.readFileSync(next.sessionsPath)); return next; };
  return { service, terminal, raw, evidence, files, events, restart };
}

test('the next Stop on a long rollout reaches the event spool in one poll', async t => {
  const f = await fixture(t, { realVerifier: true });
  const session = f.service.sessions['wc-a'];
  session.account_dir = f.service.stateDir;
  session.worktree = '/work';
  const dir = path.join(session.account_dir, 'sessions', '2026', '12', '11');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'rollout-2026-12-11T00-00-00-thread-a.jsonl');
  const write = rows => fs.appendFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join(''));
  const event = (type, turn_id, fields = {}) => ({ type: 'event_msg', payload: { type, turn_id, ...fields } });
  write([
    { type: 'session_meta', payload: { id: 'thread-a', cwd: session.worktree } },
    event('task_started', 'turn-a'),
    { type: 'response_item', payload: { content: 'x'.repeat(300000) } },
    event('task_complete', 'turn-a', { last_agent_message: 'first' }),
  ]);
  await f.raw('wc-a', 'thread-a', 'turn-a', { transcript_path: file });
  await f.service.pollStructuredHooks();
  assert.deepEqual(f.events(), []);
  await f.service.pollStructuredHooks();
  assert.deepEqual(f.events().map(item => item.verified_answer), ['first']);

  session.turn_active = true;
  write([event('task_started', 'turn-next')]);
  await f.raw('wc-a', 'thread-a', 'turn-next', { transcript_path: file });
  await f.service.pollStructuredHooks();
  assert.equal(session.turn_active, true);
  assert.equal(f.events().length, 1);
  write([event('task_complete', 'turn-next', { last_agent_message: 'next' })]);
  await f.service.pollStructuredHooks();
  assert.equal(session.turn_active, false);
  assert.deepEqual(f.events().map(item => item.verified_answer), ['first', 'next']);
});

test('offline polling advances another pane and retains a pending Stop across restart', async t => {
  const f = await fixture(t);
  await f.raw('wc-a', 'thread-a', 'turn-a');
  await f.raw('wc-b', 'thread-b', 'turn-b');
  f.terminal.set('turn-b', f.evidence('thread-b', 'turn-b'));
  await f.service.pollStructuredHooks();
  assert.equal(f.files('structured-hooks').length, 0, 'raw observations were retired');
  assert.deepEqual(f.events().map(e => e.provider_turn_id), ['turn-b']);
  const restarted = f.restart();
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a'));
  await restarted.pollStructuredHooks();
  assert.deepEqual(f.events().map(e => e.provider_turn_id).sort(), ['turn-a', 'turn-b']);
  await restarted.pollStructuredHooks();
  assert.equal(f.events().length, 2);
});

test('duplicate raw Stop after preparation and restart reuses original identity and evidence', async t => {
  const f = await fixture(t);
  const reading = { at: '2026-12-06T00:00:00.000Z', quota_bucket: 'ordinary', five_hour: { used: 75, resets_at: '2026-12-07T00:00:00.000Z' }, week: null };
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a', { answer: 'original final', reading }));
  await f.raw('wc-a', 'thread-a', 'turn-a', { last_assistant_message: 'provisional' });
  await f.service.pollStructuredHooks();
  const [original] = f.events();
  assert.ok(original.delivery_id);
  assert.equal(original.provider_turn_id, 'turn-a');
  assert.deepEqual(original.reading, { ...reading, account: 'codex-default' });
  assert.equal(original.verified_answer, 'original final');
  const restarted = f.restart();
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a', { answer: 'later text', reading: { ...reading, five_hour: { ...reading.five_hour, used: 99 } } }));
  await f.raw('wc-a', 'thread-a', 'turn-a', { last_assistant_message: 'different provisional' });
  await restarted.pollStructuredHooks();
  assert.deepEqual(f.events(), [original]);
});

test('non-success receipt lookup and same-ID retry recover acceptance without another paste while relay is paused', async t => {
  const f = await fixture(t);
  const session = f.service.sessions['wc-a'];
  session.accepted_submits = { receipt: { id: 'receipt', state: 'running', accepted: false, generation: 'gen-a' } };
  session.source_transcript = path.join(f.service.stateDir, 'thread-a.jsonl');
  session.protected_submit = { id: 'receipt', state: 'running', pane_generation: 1, turn_id: 'turn-a', thread_id: 'thread-a', transcript_path: session.source_transcript };
  session.protected_submits = { receipt: { ...session.protected_submit } };
  session.managed_turn = { generation: 'gen-a', submit_id: 'receipt', in_flight: true, scan: { turn_id: 'turn-a' } };
  adapter.submissionOutcome = async () => ({ id: 'receipt', state: 'aborted', consumed: true, turn_id: 'turn-a' });
  await f.service.persistSessions();
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a', { outcome: 'interrupted', answer: null }));
  await f.raw('wc-a', 'thread-a', 'turn-a');
  await f.service.pollStructuredHooks();
  const [completion] = f.events();
  assert.equal(completion.provider_turn_id, 'turn-a');
  await f.service.drainSpool('events');
  assert.deepEqual(await f.service.getSubmissionStatus('wc-a', 'receipt'), { submission: { id: 'receipt', state: 'running' } });
  assert.equal(session.accepted_submits.receipt.accepted, true);
  assert.equal(session.accepted_submits.receipt.provider_turn_id, 'turn-a');
  assert.equal(session.managed_turn.generation, 'gen-a');
  assert.equal(session.managed_turn.genuine_ended, undefined);
  const retry = await f.service.managedSubmit('wc-a', { submit_id: 'receipt', text: 'original message' });
  assert.equal(retry.duplicate, true);
  assert.equal(retry.generation, 'gen-a');
  assert.equal(retry.submission.state, 'running');
  assert.deepEqual(f.events(), [completion]);
});

test('structured intake persists another pane while outbound relay is stalled', { timeout: 10_000 }, async t => {
  const f = await fixture(t);
  let entered;
  const receiving = new Promise(resolve => { entered = resolve; });
  const sink = http.createServer((request, response) => { request.resume(); entered(response); });
  await new Promise(resolve => sink.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    sink.closeAllConnections();
    return new Promise(resolve => sink.close(resolve));
  });
  f.service.config.hub_url = `http://127.0.0.1:${sink.address().port}`;
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a'));
  await f.raw('wc-a', 'thread-a', 'turn-a');
  await f.service.pollStructuredHooks();
  const relay = f.service.drainSpool('events');
  const response = await receiving;
  try {
    f.terminal.set('turn-b', f.evidence('thread-b', 'turn-b'));
    await f.raw('wc-b', 'thread-b', 'turn-b');
    await f.service.pollStructuredHooks();
    assert.equal(f.files('structured-hooks').length, 0);
    assert.equal(f.service.sessions['wc-b'].turn_active, false);
    assert.equal(f.events().length, 2);
  } finally {
    response.end('{}');
    sink.closeAllConnections();
    await relay;
  }
});

test('restart replays the prepared payload before retiring a matching raw item', async t => {
  const f = await fixture(t);
  const session = f.service.sessions['wc-a'];
  const raw = await f.raw('wc-a', 'thread-a', 'turn-a');
  const at = '2026-12-06T01:00:00.000Z';
  const reading = { at, quota_bucket: 'ordinary', five_hour: null, week: null, limited_until: '2026-12-06T02:00:00.000Z' };
  const expected = await f.service.prepareStructuredCompletion(session, f.evidence('thread-a', 'turn-a', {
    answer: 'prepared answer', reading,
  }), { rawId: path.basename(raw.file) });
  assert.equal(f.files('structured-hooks').length, 1);
  assert.deepEqual(f.events(), []);
  const restarted = f.restart();
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a', { outcome: 'failure', answer: null }));
  await restarted.pollStructuredHooks();
  assert.equal(f.files('structured-hooks').length, 0);
  assert.deepEqual(f.events(), [expected]);
});
test('a verified first Stop binds the pane even after a newer turn has started', async t => {
  const f = await fixture(t);
  const session = f.service.sessions['wc-a'];
  delete session.codex_thread_id;
  await f.raw('wc-a', 'thread-a', 'old-turn');
  f.terminal.set('old-turn', f.evidence('thread-a', 'old-turn', { latest_turn_id: 'new-turn' }));
  await f.service.pollStructuredHooks();
  assert.equal(session.codex_thread_id, 'thread-a');
  assert.equal(session.turn_active, true);
  assert.equal(f.events()[0].owns_turn, false);
});

test('an older Stop does not advance submit evidence while the new paste is being checked', async t => {
  const f = await fixture(t);
  const session = f.service.sessions['wc-a'];
  f.service.submitting = new Set(['wc-a']);
  await f.raw('wc-a', 'thread-a', 'turn-a');
  f.terminal.set('turn-a', f.evidence('thread-a', 'turn-a'));
  await f.service.pollStructuredHooks();
  assert.equal(session.turn_active, true);
  assert.equal(session.turn_end_seq, undefined);
  assert.equal(f.events().length, 0);
  f.service.submitting.delete('wc-a');
  session.turn_transcript_offset = 100;
  await f.service.pollStructuredHooks();
  assert.equal(session.turn_active, true);
  assert.equal(f.events()[0].owns_turn, false);
});

test('binding the first Stop preserves another pending observation on the same rollout', async () => {
  const root = await makeTemp('stop-binding-');
  const account = path.join(root, 'account');
  const folder = path.join(account, 'sessions');
  const file = path.join(folder, 'rollout-thread.jsonl');
  fs.mkdirSync(folder, { recursive: true });
  const event = (type, payload) => ({ type: 'event_msg', payload: { type, ...payload } });
  const marker = '[wc:role] Role: worker';
  const rows = [
    { type: 'session_meta', payload: { id: 'thread', cwd: root } },
    event('task_started', { turn_id: 'startup' }),
    event('user_message', { message: marker }),
    { type: 'response_item', payload: { content: 'x'.repeat(300_000) } },
    event('task_complete', { turn_id: 'startup', last_agent_message: 'first' }),
    event('task_started', { turn_id: 'successor' }),
    event('task_complete', { turn_id: 'successor', last_agent_message: 'second' }),
  ];
  fs.writeFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join(''));
  const machine = new MachineService({ stateDir: root });
  const pane = machine.sessions['wc-binding'] = { name: 'wc-binding', role: 'worker', cli: 'codex',
    status: 'ready', account: 'codex-default', account_dir: account, thread_id: 'stop-binding',
    pane_generation: 1, hook_transport: 'structured-stop', worktree: root, startup_role_marker: marker,
    turn_active: true };
  for (const turn of ['startup', 'successor']) {
    await machine.spool('structured-hooks', { session: pane.name, origin: { account: pane.account, generation: 1 },
      payload: { session_id: 'thread', turn_id: turn, transcript_path: file } });
  }
  await machine.pollStructuredHooks();
  assert.equal(Object.keys(pane.structured_stops).length, 2);
  for (let pass = 0; pass < 3; pass++) await machine.pollStructuredHooks();
  assert.equal(pane.codex_thread_id, 'thread');
  const events = Object.values(pane.structured_completions).map(item => item.event);
  assert.deepEqual(events.map(item => [item.provider_turn_id, item.verified_answer]), [['startup', 'first'], ['successor', 'second']]);
  assert.equal(events[0].owns_turn, false);
  assert.equal(pane.turn_active, false);
});

test('an in-flight receipt lookup preserves a concurrent terminal acknowledgement', async t => {
  const f = await fixture(t);
  const session = f.service.sessions['wc-a'];
  session.accepted_submits = { receipt: { id: 'receipt', accepted: true, state: 'running' } };
  session.protected_submits = { receipt: { id: 'receipt', turn_id: 'turn-a', pane_generation: 1, state: 'running' } };
  const prepared = await f.service.prepareStructuredCompletion(session, f.evidence('thread-a', 'turn-a', {
    outcome: 'interrupted', answer: null,
  }));
  let beginRead, continueRead;
  const entered = new Promise(resolve => { beginRead = resolve; });
  const gate = new Promise(resolve => { continueRead = resolve; });
  adapter.submissionOutcome = async candidate => {
    beginRead();
    await gate;
    candidate.protected_submit.state = 'aborted';
    return { id: 'receipt', state: 'aborted' };
  };
  const lookup = f.service.getSubmissionStatus(session.name, 'receipt');
  try {
    await entered;
    const { acknowledgeStructuredCompletion } = require('../lib/structured-turns.js');
    await acknowledgeStructuredCompletion(f.service, prepared);
    assert.equal(session.accepted_submits.receipt.state, 'aborted');
  } finally {
    continueRead();
    await lookup;
  }
  assert.deepEqual(await f.service.getSubmissionStatus(session.name, 'receipt'), { submission: { id: 'receipt', state: 'aborted' } });
});

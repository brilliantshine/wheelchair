'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

const IDLE_PANE = '› Ask Codex to do anything\n';
const BUSY_PANE = '› Ask Codex to do anything\n• Working (2s • esc to interrupt)\n';
const DRAFT_PANE = '› unsent terminal draft\n';

function rowStarted(turnId) {
  return JSON.stringify({ type: 'event_msg', payload: { type: 'task_started', turn_id: turnId }, timestamp: '2026-12-06T00:00:01.000Z' }) + '\n';
}
function rowUser(turnId, text) {
  return JSON.stringify({
    type: 'event_msg',
    payload: { type: 'item_completed', turn_id: turnId, item: { type: 'UserMessage', content: [{ type: 'text', text }] } },
    timestamp: '2026-12-06T00:00:01.100Z',
  }) + '\n';
}
function rowTokenCount(usedPercent = 100, reached = false) {
  return JSON.stringify({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      rate_limits: {
        primary: { used_percent: usedPercent, resets_at: 1796550000, window_minutes: 300 },
        secondary: { used_percent: 40, resets_at: 1796900000, window_minutes: 10080 },
        plan_type: 'pro',
        ...(reached ? { rate_limit_reached_type: 'primary' } : {}),
      },
    },
    timestamp: '2026-12-06T00:00:02.000Z',
  }) + '\n';
}
function rowComplete(turnId) {
  return JSON.stringify({ type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId }, timestamp: '2026-12-06T00:00:03.000Z' }) + '\n';
}
function rowAborted(turnId) {
  return JSON.stringify({ type: 'event_msg', payload: { type: 'turn_aborted', turn_id: turnId }, timestamp: '2026-12-06T00:00:03.000Z' }) + '\n';
}

async function setup(options = {}) {
  const root = await makeTemp('codex-mte-');
  const secretFile = path.join(root, 'machine-secret');
  fs.writeFileSync(secretFile, 'test-secret\n', { mode: 0o600 });
  const transcript = path.join(root, 'rollout-2026-12-06T00-00-00-thread-1.jsonl');
  fs.writeFileSync(transcript, rowStarted('t0') + rowUser('t0', '[wc:role] Role: lead') + rowComplete('t0'));

  const traces = [];
  const logs = [];
  const calls = [];
  const events = [];
  // Loading a named buffer and pasting it span an asynchronous save.
  // Preserve each session's draft when two enrollments interleave.
  const panes = new Map(), buffers = new Map(), entered = new Map();
  let tmuxHandler = (args, opts) => {
    const buffer = args[args.indexOf('-b') + 1];
    const target = args[args.indexOf('-t') + 1];
    if (args[0] === 'load-buffer') buffers.set(buffer, opts?.input || '');
    if (args[0] === 'paste-buffer') panes.set(target, `› ${buffers.get(buffer)}\n`);
    if (args[0] === 'delete-buffer' || (args[0] === 'paste-buffer' && args.includes('-d'))) buffers.delete(buffer);
    if (args[0] === 'send-keys' && args.includes('Enter')) {
      entered.set(target, panes.get(target));
      panes.set(target, IDLE_PANE);
    }
    return { ok: true };
  };

  const service = new MachineService({
    stateDir: root,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 0,
    submitMaxRetries: 1,
    idleTurnGraceMs: 0,
    traceLogger: { log: (kind, data) => traces.push({ kind, data }) },
    ...options,
  });
  service.config.secret_file = secretFile;
  service.log = err => logs.push(String(err?.message || err));
  service.pane = name => panes.get(name) ?? IDLE_PANE;
  service.tmux = (args, opts) => { calls.push(args); return tmuxHandler(args, opts); };
  if (!options.realEmit) {
    service.emitEvent = async event => { events.push(event); };
  }

  const session = {
    name: 'wc-t1-lead',
    role: 'lead',
    cli: 'codex',
    status: 'ready',
    thread_id: 't1',
    token: 'agent-tok-1',
    codex_thread_id: 'thread-1',
    source_transcript: transcript,
    created_at: new Date().toISOString(),
  };
  service.sessions[session.name] = session;
  await service.persistSessions();

  const server = http.createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const postHub = async (urlPath, body) => {
    const res = await fetch(`${base}${urlPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const getHub = async (urlPath) => {
    const res = await fetch(`${base}${urlPath}`, { headers: { 'x-wheelchair-machine-secret': 'test-secret' } });
    assert.equal(res.status, 200);
    return res.json();
  };

  const postAgent = async (urlPath, body, token = 'agent-tok-1') => {
    const res = await fetch(`${base}${urlPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': token },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const close = () => new Promise(resolve => server.close(resolve));

  return {
    root, secretFile, transcript, service, session, traces, logs, calls, events,
    entered, pane: v => { panes.set(session.name, v); },
    tmuxHandler: fn => { tmuxHandler = fn; },
    postHub, getHub, postAgent, close,
  };
}

test('(1) bound matched success in observed rollout shape', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'deliver report 1', submit_id: 'sub-1' });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.ok, true);
    assert.ok(typeof sub.body.generation === 'string' && sub.body.generation.length > 0);

    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'deliver report 1') + rowTokenCount(55, false) + rowComplete('t1'));
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(rec.status, 200);
    assert.ok(rec.body.completion);
    assert.equal(rec.body.completion.type, 'turn-ended');
    assert.equal(rec.body.completion.session, 'wc-t1-lead');
    assert.equal(rec.body.completion.thread_id, 't1');
    assert.equal(rec.body.completion.generation, sub.body.generation);
    assert.equal(rec.body.completion.provider_turn_id, 't1');
    assert.equal(rec.body.completion.turn_end_seq, 1);
    assert.ok(rec.body.completion.delivery_id);
    assert.equal(rec.body.completion.reading?.five_hour?.used, 55);
  } finally { await e.close(); }
});

test('(2) open or newer turn declines recovery', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'run task', submit_id: 'sub-2' });
    const gen = sub.body.generation;

    // Open turn (no task_complete)
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'run task'));
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: gen })).body, { completion: null });

    // Complete t1, but pane is still busy
    fs.appendFileSync(e.transcript, rowComplete('t1'));
    e.pane(BUSY_PANE);
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: gen })).body, { completion: null });

    // Newer turn t2 started
    e.pane(IDLE_PANE);
    fs.appendFileSync(e.transcript, rowStarted('t2'));
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: gen })).body, { completion: null });
  } finally { await e.close(); }
});

test('(3) failed/interrupted or partial evidence declines recovery', async () => {
  const e = await setup({ managedMaxRecordBytes: 1024 });
  try {
    // Aborted turn
    const s1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'abort me', submit_id: 's3a' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'abort me') + rowAborted('t1'));
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: s1.body.generation })).body, { completion: null });

    // Partial line at EOF
    const s2 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'partial', submit_id: 's3b' });
    fs.appendFileSync(e.transcript, rowStarted('t2') + rowUser('t2', 'partial') + rowComplete('t2') + '{"type":"event_msg"');
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: s2.body.generation })).body, { completion: null });

    // Oversized record > managedMaxRecordBytes
    const s3 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'big', submit_id: 's3c' });
    fs.appendFileSync(e.transcript, rowStarted('t3') + JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(2048) } }) + '\n' + rowUser('t3', 'big') + rowComplete('t3'));
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: s3.body.generation })).body, { completion: null });
  } finally { await e.close(); }
});

test('(4) missing baseline still acknowledges ordinary submit without generation', async () => {
  const e = await setup();
  try {
    delete e.session.codex_thread_id;
    delete e.session.source_transcript;
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'unbound hello', submit_id: 's4' });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.ok, true);
    assert.equal(Object.hasOwn(sub.body, 'generation'), false);
  } finally { await e.close(); }
});

test('(5) dropped app input then different terminal input declines recovery', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'app report text', submit_id: 's5' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'terminal user typed something else') + rowComplete('t1'));
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(rec.body, { completion: null });
  } finally { await e.close(); }
});

test('(6) confirmed empty Enter while enrolled returns noop:true and retains generation', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'enrolled msg', submit_id: 's6' });
    const k1 = await e.postHub('/v1/sessions/wc-t1-lead/keys', { keys: 'Enter' });
    assert.equal(k1.status, 200);
    assert.equal(k1.body.noop, true);
    const k2 = await e.postHub('/v1/sessions/wc-t1-lead/keys', { keys: 'C-m' });
    assert.equal(k2.status, 200);
    assert.equal(k2.body.noop, true);

    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'enrolled msg') + rowComplete('t1'));
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(rec.body.completion?.generation, sub.body.generation);

    // Non-empty draft Enter invalidates active guard
    e.pane(DRAFT_PANE);
    const k3 = await e.postHub('/v1/sessions/wc-t1-lead/keys', { keys: 'Enter' });
    assert.equal(k3.status, 200);
    assert.equal(k3.body.noop, undefined);
    e.pane(IDLE_PANE);
    const recAfter = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(recAfter.body, { completion: null });
  } finally { await e.close(); }
});

test('(7) long incremental scan including record spanning one scan budget', async () => {
  const e = await setup({ managedScanBudgetBytes: 256, managedMaxRecordBytes: 4096 });
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'long turn', submit_id: 's7' });
    const bigRow = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: 'z'.repeat(600) } }) + '\n';
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'long turn') + bigRow + rowComplete('t1'));

    let completion = null;
    let polls = 0;
    for (let i = 0; i < 10; i++) {
      polls++;
      const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
      if (rec.body.completion) { completion = rec.body.completion; break; }
    }
    assert.ok(polls > 1, 'should take multiple bounded scan polls');
    assert.equal(completion?.generation, sub.body.generation);
    assert.equal(completion?.provider_turn_id, 't1');
  } finally { await e.close(); }
});

test('(8) legacy submit invalidates enrolled generation', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'managed', submit_id: 's8' });
    const leg = await e.postHub('/v1/sessions/wc-t1-lead/submit', { text: 'legacy', submit_id: 'leg-8' });
    assert.equal(leg.status, 200);
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'managed') + rowComplete('t1'));
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(rec.body, { completion: null });
  } finally { await e.close(); }
});

test('(9) genuine hook first attaches top-level generation including guarded send', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'genuine first', submit_id: 's9' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'genuine first') + rowComplete('t1'));
    const h = await e.postAgent('/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'thread-1', 'turn-id': 't1', 'input-messages': ['genuine first'] });
    assert.equal(h.status, 202);
    assert.equal(e.events.length, 1);
    assert.equal(e.events[0].generation, sub.body.generation);

    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation })).body, { completion: null });
  } finally { await e.close(); }
});

test('a genuine hook for another provider turn cannot claim a generation by matching text alone', async () => {
  const e = await setup();
  try {
    const text = 'Repeated synthetic message';
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text, submit_id: 'same-text' });
    assert.ok(sub.body.generation);
    fs.appendFileSync(e.transcript, rowStarted('current') + rowUser('current', text));
    const hook = await e.postAgent('/v1/agent/hooks', {
      type: 'turn-ended',
      'thread-id': 'thread-1',
      'turn-id': 'another-turn',
      'input-messages': [text],
    });
    assert.equal(hook.status, 202);
    assert.equal(e.events.length, 1);
    assert.equal(e.events[0].generation, undefined);
  } finally { await e.close(); }
});

test('(10) old genuine duplicate after inferred while newer active leaves seq/activity unchanged', async () => {
  const e = await setup();
  try {
    const sub1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'turn one', submit_id: 's10-1' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'turn one') + rowComplete('t1'));
    const rec1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub1.body.generation });
    const { generation, delivery_id } = rec1.body.completion;
    assert.equal(e.session.turn_end_seq, 1);

    const sub2 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'turn two', submit_id: 's10-2', guard: { generation, delivery_id } });
    assert.equal(sub2.status, 200);
    assert.equal(e.session.turn_active, true);

    const dup = await e.postAgent('/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'thread-1', 'turn-id': 't1', 'input-messages': ['turn one'] });
    assert.equal(dup.status, 202);
    assert.deepEqual(dup.body, { ignored: true });
    assert.equal(e.session.turn_end_seq, 1);
    assert.equal(e.session.turn_active, true);
    assert.equal(e.events.length, 0);
  } finally { await e.close(); }
});

test('(11) machine restart returns same prepared ID, seq and limit reading after overlapping write', async () => {
  const e = await setup();
  try {
    e.sessions_extra = true;
    e.service.sessions['wc-other'] = { name: 'wc-other', role: 'worker', cli: 'claude', status: 'ready', thread_id: 't2', created_at: new Date().toISOString() };
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'limit turn', submit_id: 's11' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'limit turn') + rowTokenCount(100, true) + rowComplete('t1'));

    const p1 = e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    e.service.sessions['wc-other'].custom_note = 'overlap';
    const p2 = e.service.persistSessions();
    const [rec1] = await Promise.all([p1, p2]);
    const c1 = rec1.body.completion;
    assert.ok(c1.delivery_id);
    assert.equal(c1.turn_end_seq, 1);
    assert.ok(c1.reading?.limited_until);
    await e.close();

    // Restart service from same stateDir
    const restarted = new MachineService({ stateDir: e.root, idleTurnGraceMs: 0 });
    restarted.config.secret_file = e.secretFile;
    restarted.sessions = JSON.parse(fs.readFileSync(path.join(e.root, 'sessions.json'), 'utf8'));
    restarted.pane = () => IDLE_PANE;
    const server2 = http.createServer((req, res) => restarted.handle(req, res));
    await new Promise(resolve => server2.listen(0, '127.0.0.1', resolve));
    try {
      const res2 = await fetch(`http://127.0.0.1:${server2.address().port}/v1/managed-turns/wc-t1-lead/recover`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' },
        body: JSON.stringify({ generation: sub.body.generation }),
      });
      const body2 = await res2.json();
      assert.deepEqual(body2.completion, c1);
    } finally {
      await new Promise(resolve => server2.close(resolve));
    }
  } catch (err) {
    await e.close().catch(() => {});
    throw err;
  }
});

test('(12) replay after new terminal start, guard stale/blocked before submit, and same-ID duplicate before guard', async () => {
  const e = await setup();
  try {
    const sub1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'first', submit_id: 's12-1' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'first') + rowComplete('t1'));
    const rec1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub1.body.generation });
    const { generation, delivery_id } = rec1.body.completion;

    // Temporary obstacle: unsent draft -> 409 temporarily blocked, guard preserved
    e.pane(DRAFT_PANE);
    const blocked = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's12-2', guard: { generation, delivery_id } });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error, 'managed turn guard temporarily blocked');

    // Clear draft -> succeeds
    e.pane(IDLE_PANE);
    const ok2 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's12-2', guard: { generation, delivery_id } });
    assert.equal(ok2.status, 200);
    assert.ok(ok2.body.generation);

    // Same-ID retry succeeds even with stale guard
    const dup2 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's12-2', guard: { generation, delivery_id } });
    assert.equal(dup2.status, 200);
    assert.equal(dup2.body.duplicate, true);
    assert.equal(dup2.body.generation, ok2.body.generation);

    // New terminal start supersedes gen2; replay of t1 is ignored; stale guard returns 409 superseded
    fs.appendFileSync(e.transcript, rowStarted('t-term'));
    const replay = await e.postAgent('/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'thread-1', 'turn-id': 't1' });
    assert.deepEqual(replay.body, { ignored: true });
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: ok2.body.generation })).body, { completion: null });

    const callsBefore = e.calls.length;
    const stale = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'third', submit_id: 's12-3', guard: { generation, delivery_id } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, 'managed turn guard superseded');
    assert.equal(e.calls.length, callsBefore, 'superseded guard must not paste');
  } finally { await e.close(); }
});

test('(13) ineligible sessions return 501 and ordinary events of another session flow', async () => {
  const e = await setup();
  try {
    e.service.sessions['wc-claude'] = { name: 'wc-claude', role: 'lead', cli: 'claude', status: 'ready', thread_id: 't2', token: 'tok-c', created_at: new Date().toISOString() };
    e.service.sessions['wc-pl'] = { name: 'wc-pl', role: 'lead', project_lead: true, cli: 'codex', status: 'ready', thread_id: 't3', token: 'tok-pl', created_at: new Date().toISOString() };

    const r1 = await e.postHub('/v1/managed-turns/wc-claude/submit', { text: 'hi', submit_id: 'i1' });
    assert.equal(r1.status, 501);
    assert.equal(r1.body.error, 'managed turns unsupported');

    const r2 = await e.postHub('/v1/managed-turns/wc-pl/submit', { text: 'hi', submit_id: 'i2' });
    assert.equal(r2.status, 501);
    assert.equal(r2.body.error, 'managed turns unsupported');

    const h = await e.postAgent('/v1/agent/hooks', { type: 'turn-ended', session: 'wc-claude' }, 'tok-c');
    assert.equal(h.status, 202);
    assert.equal(e.events.some(ev => ev.session === 'wc-claude' && ev.type === 'turn-ended'), true);
  } finally { await e.close(); }
});

test('(14) metadata-only diagnostics on rejected rollout or pane observation', async () => {
  const e = await setup();
  try {
    const secretPrompt = 'TOP_SECRET_PROMPT_STRING_12345';
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: secretPrompt, submit_id: 's14' });
    fs.appendFileSync(e.transcript, 'NOT_VALID_JSON_SECRET_ROW\n');
    await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });

    const serialized = JSON.stringify({ traces: e.traces, logs: e.logs });
    assert.equal(serialized.includes(secretPrompt), false);
    assert.equal(serialized.includes('NOT_VALID_JSON_SECRET_ROW'), false);
    assert.equal(serialized.includes('Ask Codex to do anything'), false);
    assert.ok(e.traces.some(t => t.kind === 'managed-turn' && t.data.reason === 'malformed_record'));
  } finally { await e.close(); }
});

test('(15) guard precheck requires caughtUp, bound file identity, and ready pane', async () => {
  const e = await setup({ managedScanBudgetBytes: 256, managedMaxRecordBytes: 4096 });
  try {
    const sub1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'first', submit_id: 's15-1' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'first') + rowComplete('t1'));
    let completion = null;
    for (let i = 0; i < 5; i++) {
      const rec1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub1.body.generation });
      if (rec1.body.completion) { completion = rec1.body.completion; break; }
    }
    assert.ok(completion);
    const { generation, delivery_id } = completion;

    // Append >256 bytes of response_item followed by a newer task_started(t2) hidden beyond one scan budget
    const filler = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: 'x'.repeat(220) } }) + '\n';
    fs.appendFileSync(e.transcript, filler + rowStarted('t2'));

    // First precheck hits scan budget -> temporarily blocked (must not pass while unscanned records remain)
    const r1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's15-2', guard: { generation, delivery_id } });
    assert.equal(r1.status, 409);
    assert.equal(r1.body.error, 'managed turn guard temporarily blocked');

    // Second precheck finishes scan, sees t2 -> superseded
    const r2 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's15-2', guard: { generation, delivery_id } });
    assert.equal(r2.status, 409);
    assert.equal(r2.body.error, 'managed turn guard superseded');
  } finally { await e.close(); }
});

test('(16) transient read failure preserves scan progress', async () => {
  const e = await setup();
  const origOpenSync = fs.openSync;
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'transient', submit_id: 's16' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'transient') + rowComplete('t1'));

    fs.openSync = function(file, ...args) {
      if (file === e.transcript) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return origOpenSync.call(this, file, ...args);
    };
    const r1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(r1.body, { completion: null });
    assert.notEqual(e.session.managed_turn.scan.status, 'declined');

    fs.openSync = origOpenSync;
    const r2 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(r2.body.completion?.generation, sub.body.generation);
  } finally {
    fs.openSync = origOpenSync;
    await e.close();
  }
});

test('(17) distinct start after first unmatched candidate invalidates recovery', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'app prompt', submit_id: 's17' });
    fs.appendFileSync(
      e.transcript,
      rowStarted('t1') + rowUser('t1', 'other terminal prompt') + rowComplete('t1') +
      rowStarted('t2') + rowUser('t2', 'app prompt') + rowComplete('t2')
    );
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(rec.body, { completion: null });
  } finally { await e.close(); }
});

test('(18) failed durable publication does not return unpersisted prepared completion on retry', async () => {
  const e = await setup();
  const origPersist = e.service.persistSessions.bind(e.service);
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'persist fail', submit_id: 's18' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'persist fail') + rowComplete('t1'));

    e.service.persistSessions = async () => { throw new Error('disk full'); };
    const r1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(r1.status, 500);
    const r2 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(r2.status, 500);

    e.service.persistSessions = origPersist;
    const r3 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.equal(r3.status, 200);
    assert.equal(r3.body.completion?.generation, sub.body.generation);
    assert.equal(r3.body.completion?.turn_end_seq, 1);
  } finally {
    e.service.persistSessions = origPersist;
    await e.close();
  }
});

test('(19) empty Enter classifies noop while busy with empty composer, not with draft or overlay', async () => {
  const e = await setup();
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'busy enter', submit_id: 's19' });
    e.pane(BUSY_PANE);
    const kBusy = await e.postHub('/v1/sessions/wc-t1-lead/keys', { keys: 'Enter' });
    assert.equal(kBusy.status, 200);
    assert.equal(kBusy.body.noop, true);

    // Recovery still works after busy empty Enter
    e.pane(IDLE_PANE);
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'busy enter') + rowComplete('t1'));

    // Overlay disqualifies noop
    e.pane('› Ask Codex to do anything\nPress enter to confirm\n');
    const kOverlay = await e.postHub('/v1/sessions/wc-t1-lead/keys', { keys: 'Enter' });
    assert.equal(kOverlay.status, 200);
    assert.equal(kOverlay.body.noop, undefined);

    e.pane(IDLE_PANE);
    const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(rec.body, { completion: null });
  } finally { await e.close(); }
});

test('(20) concurrent first enrollments share one persisted HMAC key across restart', async () => {
  const e = await setup();
  try {
    const transcript2 = path.join(e.root, 'rollout-2026-12-06T00-00-00-thread-2.jsonl');
    fs.writeFileSync(transcript2, rowStarted('t0') + rowUser('t0', '[wc:role] Role: lead') + rowComplete('t0'));
    e.service.sessions['wc-t2-lead'] = {
      name: 'wc-t2-lead',
      role: 'lead',
      cli: 'codex',
      status: 'ready',
      thread_id: 't2',
      token: 'agent-tok-2',
      codex_thread_id: 'thread-2',
      source_transcript: transcript2,
      created_at: new Date().toISOString(),
    };
    await e.service.persistSessions();

    const [sub1, sub2] = await Promise.all([
      e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'msg one', submit_id: 's20-1' }),
      e.postHub('/v1/managed-turns/wc-t2-lead/submit', { text: 'msg two', submit_id: 's20-2' }),
    ]);
    assert.equal(sub1.status, 200, JSON.stringify(sub1.body));
    assert.equal(sub2.status, 200, JSON.stringify(sub2.body));
    assert.equal(e.entered.get('wc-t1-lead'), '› msg one\n');
    assert.equal(e.entered.get('wc-t2-lead'), '› msg two\n');

    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'msg one') + rowComplete('t1'));
    fs.appendFileSync(transcript2, rowStarted('t2a') + rowUser('t2a', 'msg two') + rowComplete('t2a'));
    await e.close();

    // Restart service from same stateDir and verify BOTH sessions recover with the single persisted key
    const restarted = new MachineService({ stateDir: e.root, idleTurnGraceMs: 0 });
    restarted.config.secret_file = e.secretFile;
    restarted.sessions = JSON.parse(fs.readFileSync(path.join(e.root, 'sessions.json'), 'utf8'));
    restarted.pane = () => IDLE_PANE;
    const server2 = http.createServer((req, res) => restarted.handle(req, res));
    await new Promise(resolve => server2.listen(0, '127.0.0.1', resolve));
    try {
      const base2 = `http://127.0.0.1:${server2.address().port}`;
      const [r1, r2] = await Promise.all([
        fetch(`${base2}/v1/managed-turns/wc-t1-lead/recover`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' },
          body: JSON.stringify({ generation: sub1.body.generation }),
        }).then(r => r.json()),
        fetch(`${base2}/v1/managed-turns/wc-t2-lead/recover`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' },
          body: JSON.stringify({ generation: sub2.body.generation }),
        }).then(r => r.json()),
      ]);
      assert.equal(r1.completion?.generation, sub1.body.generation);
      assert.equal(r2.completion?.generation, sub2.body.generation);
    } finally {
      await new Promise(resolve => server2.close(resolve));
    }
  } catch (err) {
    await e.close().catch(() => {});
    throw err;
  }
});

test('(21) pre-submit guard survives temporary read obstacle and refuses without next enrollment', async () => {
  const e = await setup();
  const origOpenSync = fs.openSync;
  try {
    const sub1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'first', submit_id: 's21-1' });
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'first') + rowComplete('t1'));
    const rec1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub1.body.generation });
    const { generation, delivery_id } = rec1.body.completion;

    // 1. Temporary read failure during precheck -> 409 temporarily blocked, guard preserved, no paste
    const callsBefore = e.calls.length;
    fs.openSync = function(file, ...args) {
      if (file === e.transcript) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return origOpenSync.call(this, file, ...args);
    };
    const rBlocked = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's21-2', guard: { generation, delivery_id } });
    assert.equal(rBlocked.status, 409);
    assert.equal(rBlocked.body.error, 'managed turn guard temporarily blocked');
    assert.equal(e.calls.length, callsBefore);

    // 2. Precheck passes, but baseline read fails -> still 409 temporarily blocked (must not proceed without next enrollment)
    let opens = 0;
    fs.openSync = function(file, ...args) {
      if (file === e.transcript && ++opens === 2) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return origOpenSync.call(this, file, ...args);
    };
    const rBaselineBlocked = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's21-2', guard: { generation, delivery_id } });
    assert.equal(rBaselineBlocked.status, 409);
    assert.equal(rBaselineBlocked.body.error, 'managed turn guard temporarily blocked');
    assert.equal(e.calls.length, callsBefore);

    // 3. Read obstacle clears -> retry with same guard succeeds and establishes next generation
    fs.openSync = origOpenSync;
    const rOk = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'second', submit_id: 's21-2', guard: { generation, delivery_id } });
    assert.equal(rOk.status, 200);
    assert.ok(typeof rOk.body.generation === 'string' && rOk.body.generation !== generation);
  } finally {
    fs.openSync = origOpenSync;
    await e.close();
  }
});

test('(22) managed submit and duplicate include turn_end_seq, and preparation advances usage_offset', async () => {
  const e = await setup();
  try {
    e.session.turn_end_seq = 4;
    const sub1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'with usage', submit_id: 's22-1' });
    assert.equal(sub1.status, 200);
    assert.equal(sub1.body.turn_end_seq, 4);
    assert.ok(sub1.body.generation);

    const dup1 = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'with usage', submit_id: 's22-1' });
    assert.equal(dup1.status, 200);
    assert.equal(dup1.body.duplicate, true);
    assert.equal(dup1.body.turn_end_seq, 4);
    assert.equal(dup1.body.generation, sub1.body.generation);

    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'with usage') + rowTokenCount(100, true) + rowComplete('t1'));
    const rec1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub1.body.generation });
    assert.equal(rec1.body.completion?.turn_end_seq, 5);
    assert.ok(rec1.body.completion?.reading?.limited_until);
    assert.equal(e.session.usage_offset, fs.statSync(e.transcript).size);

    // Subsequent genuine hook for a newer turn without new token_count must NOT reuse the inferred reading
    fs.appendFileSync(e.transcript, rowStarted('t2') + rowUser('t2', 'next') + rowComplete('t2'));
    const h2 = await e.postAgent('/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'thread-1', 'turn-id': 't2', 'input-messages': ['next'] });
    assert.equal(h2.status, 202);
    assert.equal(e.events.at(-1).reading, undefined);

    // Missing baseline managed submit also includes turn_end_seq and preserves it on duplicate
    delete e.session.codex_thread_id;
    const subUnbound = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'unbound', submit_id: 's22-2' });
    assert.equal(subUnbound.status, 200);
    assert.equal(subUnbound.body.turn_end_seq, 6);
    assert.equal(Object.hasOwn(subUnbound.body, 'generation'), false);
    const dupUnbound = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'unbound', submit_id: 's22-2' });
    assert.equal(dupUnbound.body.duplicate, true);
    assert.equal(dupUnbound.body.turn_end_seq, 6);
  } finally { await e.close(); }
});

test('(23) dense synthetic rollout reads at most budget per poll and completes', async () => {
  const budget = 256 * 1024;
  const e = await setup();
  const origReadSync = fs.readSync;
  let pollBytes = 0;
  let totalBytes = 0;
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'dense rollout', submit_id: 's23' });
    assert.ok(sub.body.generation);

    const rows = [rowStarted('t1'), rowUser('t1', 'dense rollout')];
    for (let i = 0; i < 3000; i++) {
      rows.push(JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: `ordinary dense row ${i}` } }) + '\n');
    }
    rows.push(rowComplete('t1'));
    fs.appendFileSync(e.transcript, rows.join(''));

    fs.readSync = function(...args) {
      const n = origReadSync.apply(this, args);
      pollBytes += n;
      totalBytes += n;
      return n;
    };

    let completion = null;
    let polls = 0;
    let prevOffset = e.session.managed_turn.scan.scan_offset;
    const perPollBytes = [];
    for (let i = 0; i < 10; i++) {
      pollBytes = 0;
      polls++;
      const rec = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
      perPollBytes.push(pollBytes);
      assert.ok(pollBytes <= budget, `poll ${polls} read ${pollBytes} bytes, exceeding budget ${budget}`);
      if (rec.body.completion) {
        completion = rec.body.completion;
        break;
      }
      const curOffset = e.session.managed_turn.scan.scan_offset;
      assert.ok(curOffset > prevOffset, `poll ${polls} did not advance scan_offset (${curOffset} <= ${prevOffset})`);
      prevOffset = curOffset;
    }
    assert.ok(polls > 1, 'dense rollout >256 KiB should take multiple polls');
    assert.equal(completion?.generation, sub.body.generation);
    assert.equal(completion?.provider_turn_id, 't1');
    assert.ok(totalBytes <= fs.statSync(e.transcript).size, `total bytes read ${totalBytes} exceeded file size`);
  } finally {
    fs.readSync = origReadSync;
    await e.close();
  }
});

test('(24) restart mid-record drops buffered pieces, resumes from saved complete-row offset, and completes', async () => {
  const budget = 256;
  const e = await setup({ managedScanBudgetBytes: budget, managedMaxRecordBytes: 4096 });
  const origReadSync = fs.readSync;
  let pollBytes = 0;
  try {
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'mid-record restart', submit_id: 's24' });
    const bigRow = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: 'm'.repeat(600) } }) + '\n';
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'mid-record restart') + bigRow + rowComplete('t1'));

    fs.readSync = function(...args) {
      const n = origReadSync.apply(this, args);
      pollBytes += n;
      return n;
    };

    // First poll consumes rowStarted + rowUser and stops mid-bigRow
    pollBytes = 0;
    const r1 = await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation });
    assert.deepEqual(r1.body, { completion: null });
    assert.ok(pollBytes <= budget, `pre-restart poll read ${pollBytes} > ${budget}`);
    const savedOffset = e.session.managed_turn.scan.scan_offset;
    assert.ok(e.session.managed_turn.scan.scanned_in_line > 0, 'should be mid-record after first poll');
    await e.close();

    // Restart service from same stateDir (JSON.parse creates a new scan object, dropping in-memory pieces)
    const restarted = new MachineService({
      stateDir: e.root,
      idleTurnGraceMs: 0,
      managedScanBudgetBytes: budget,
      managedMaxRecordBytes: 4096,
    });
    restarted.config.secret_file = e.secretFile;
    restarted.sessions = JSON.parse(fs.readFileSync(path.join(e.root, 'sessions.json'), 'utf8'));
    restarted.pane = () => IDLE_PANE;
    assert.equal(restarted.sessions['wc-t1-lead'].managed_turn.scan.scan_offset, savedOffset);

    const server2 = http.createServer((req, res) => restarted.handle(req, res));
    await new Promise(resolve => server2.listen(0, '127.0.0.1', resolve));
    try {
      const base2 = `http://127.0.0.1:${server2.address().port}`;
      let completion = null;
      let postPolls = 0;
      for (let i = 0; i < 10; i++) {
        pollBytes = 0;
        postPolls++;
        const res = await fetch(`${base2}/v1/managed-turns/wc-t1-lead/recover`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' },
          body: JSON.stringify({ generation: sub.body.generation }),
        });
        const body = await res.json();
        assert.ok(pollBytes <= budget, `post-restart poll ${postPolls} read ${pollBytes} > ${budget}`);
        if (body.completion) { completion = body.completion; break; }
      }
      assert.ok(postPolls > 1, 'post-restart should resume incrementally across polls');
      assert.equal(completion?.generation, sub.body.generation);
      assert.equal(completion?.provider_turn_id, 't1');
    } finally {
      await new Promise(resolve => server2.close(resolve));
    }
  } catch (err) {
    await e.close().catch(() => {});
    throw err;
  } finally {
    fs.readSync = origReadSync;
  }
});

test('(25) managedTurn helpers accept exact ownedDraft when retrying Enter-only and reject mismatched drafts', () => {
  const codex = require('../../connectors/codex/machine');
  const root = path.join(path.dirname(require.resolve('./codex-missed-turn-end.test.js')), '.');
  void root;
  const { makeTempSync } = require('../../test-support/run-dir');
  const dir = makeTempSync('wc-codex-owned-draft-');
  const file = path.join(dir, 'rollout.jsonl');
  fs.writeFileSync(file, rowStarted('t1') + rowUser('t1', 'prior turn') + rowComplete('t1'));
  const session = { codex_thread_id: 'th-1', source_transcript: file };
  const key = 'test-key';
  const draftPane = '› Ask Codex to do anything\n';
  const ownedPane = '› owned retry draft\n  ? for shortcuts\n';
  const wrongPane = '› unrelated user draft\n  ? for shortcuts\n';

  // Baseline without ownedDraft requires empty composer
  assert.ok(codex.managedTurnBaseline(session, draftPane, 'owned retry draft', key));
  assert.equal(codex.managedTurnBaseline(session, ownedPane, 'owned retry draft', key), null);
  // With matching ownedDraft, baseline succeeds; mismatched draft or text fails
  const base = codex.managedTurnBaseline(session, ownedPane, 'owned retry draft', key, { ownedDraft: 'owned retry draft' });
  assert.ok(base);
  assert.equal(codex.managedTurnBaseline(session, wrongPane, 'owned retry draft', key, { ownedDraft: 'owned retry draft' }), null);

  const state = {
    text_digest: base.text_digest,
    scan: { ...base, scan_offset: base.boundary_offset, scanned_in_line: 0, status: 'scanning' },
  };
  assert.equal(codex.managedTurnPreSubmitCheck(session, wrongPane, state, key, { ownedDraft: 'owned retry draft' }).status, 'temporarily-blocked');
  assert.equal(codex.managedTurnPreSubmitCheck(session, ownedPane, state, key, { ownedDraft: 'owned retry draft' }).status, 'ok');
});
test('structured abort retains the attributed generation for the real Stop', async () => {
  const e = await setup();
  try {
    e.session.hook_transport = 'structured-stop';
    const sub = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'interrupt this', submit_id: 'structured-abort' });
    assert.equal(sub.body.hook_transport, 'structured-stop');
    fs.appendFileSync(e.transcript, rowStarted('t1') + rowUser('t1', 'interrupt this') + rowAborted('t1'));
    assert.deepEqual((await e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: sub.body.generation })).body, { completion: null });
    const mt = e.session.managed_turn;
    assert.equal(mt.invalidated, false);
    assert.equal(mt.scan.matched_turn_id, 't1');
    const adapter = require('../../connectors').machine('codex');
    const key = await e.service.getManagedTurnKey();
    assert.equal(adapter.managedTurnMatchHook(e.session, { turn_id: 't1', thread_id: 'thread-1' }, mt, key), true);
    assert.equal(adapter.managedTurnMatchHook(e.session, { turn_id: 't2', thread_id: 'thread-1' }, mt, key), false);
    const duplicate = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'interrupt this', submit_id: 'structured-abort' });
    assert.equal(duplicate.body.hook_transport, 'structured-stop');
    assert.equal(duplicate.body.generation, sub.body.generation);
  } finally { await e.close(); }
});

test('structured scanner prepares an interruption only for the matching enrolled receipt', async () => {
  const { managedRecover, correlateGenuineHook, recordSuppressedTurnId } = require('../lib/managed-turns');
  for (const outcome of ['failure', 'interrupted', 'enrolled-interruption', 'wrong-pane-interruption', 'success', 'limited']) {
    const mt = { generation: 'gen', submit_id: 'sub', scan: {} };
    const session = { name: 'pane', role: 'lead', cli: 'codex', status: 'ready', hook_transport: 'structured-stop', codex_thread_id: 'thread', managed_turn: mt };
    if (outcome.endsWith('-interruption')) {
      session.account = 'original-account';
      session.lead_input = { enrolled: true, receipts: { sub: {
        disposition: 'accepted', turn_id: 'turn', account: 'original-account',
        pane_generation: outcome === 'enrolled-interruption' ? 1 : 2,
      } } };
    }
    const evidence = { status: 'terminal', turn_id: 'turn', session_id: 'thread',
      outcome: outcome.endsWith('-interruption') ? 'interrupted' : outcome, answer: outcome === 'success' ? 'report' : null };
    let prepared = 0;
    const service = { sessions: { pane: session }, managed: () => session, pane: () => IDLE_PANE, getManagedTurnKey: async () => 'key', persistSessions: async () => {}, withSessionLock: async (_, fn) => fn(), withHookLock: async (_, fn) => fn(), idleTurnGraceMs: 0,
      prepareStructuredCompletion: async (pane, verified, options) => { prepared++; assert.equal(pane, session); assert.equal(verified, evidence); assert.deepEqual(options, { recovered: true, managed: mt, ownsTurn: true }); return { generation: 'gen', delivery_id: 'delivery' }; } };
    const adapter = { managedTurnBaseline() {}, managedTurnScan: () => ({ outcome: 'complete', turn_id: 'turn' }), verifyStructuredStop: async (_, ids) => { assert.deepEqual(ids, { session_id: 'thread', turn_id: 'turn' }); return evidence; } };
    const response = await managedRecover(service, 'pane', { generation: 'gen' }, { adapters: { codex: adapter } });
    assert.equal(prepared, ['success', 'limited', 'enrolled-interruption'].includes(outcome) ? 1 : 0);
    assert.equal(Boolean(response.completion), prepared === 1);
    assert.equal(mt.invalidated, undefined);
    if (prepared) {
      mt.prepared = { generation: 'gen', delivery_id: 'delivery' };
      recordSuppressedTurnId(session, 'turn');
      assert.equal(await correlateGenuineHook(service, session, { turn_id: 'turn' }, adapter), 'gen');
      assert.equal(mt.invalidated, undefined);
      assert.equal(mt.prepared.delivery_id, 'delivery');
    }
  }
});

for (const first of ['Stop', 'scanner']) {
  for (const scenario of ['success at quota', 'ordinary limit', 'windowless bucketless limit']) {
    const limited = scenario !== 'success at quota';
    const bucketless = scenario === 'windowless bucketless limit';
    test(`structured ${first}-first ${scenario} prepares one verified completion`, async () => {
      const e = await setup();
      try {
        const { service, session } = e;
        const account = path.join(e.root, 'account');
        const folder = path.join(account, 'sessions', '2026', '12', '06');
        fs.mkdirSync(folder, { recursive: true });
        const file = path.join(folder, path.basename(e.transcript));
        const meta = { type: 'session_meta', payload: { id: session.codex_thread_id, cwd: e.root } };
        fs.writeFileSync(file, JSON.stringify(meta) + '\n' + fs.readFileSync(e.transcript, 'utf8'));
        Object.assign(session, { account_dir: account, source_transcript: file, worktree: e.root, hook_transport: 'structured-stop' });
        const submit = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', { text: 'test original turn', submit_id: 'original' });
        assert.ok(submit.body.generation);
        const raw = () => service.spool('structured-hooks', {
          session: session.name, origin: { account: 'default-gpt', generation: 1 },
          payload: { hook_event_name: 'Stop', session_id: session.codex_thread_id, turn_id: 't1', last_assistant_message: 'provisional' },
        });
        const recover = () => e.postHub('/v1/managed-turns/wc-t1-lead/recover', { generation: submit.body.generation });
        const quota = (id, used) => JSON.stringify({
          type: 'event_msg', timestamp: '2026-12-06T00:00:02.000Z',
          payload: { type: 'token_count', rate_limits: { limit_id: id, primary: { used_percent: used, resets_at: 1796550000, window_minutes: 300 } } },
        }) + '\n';
        const reached = { type: 'event_msg', timestamp: '2026-12-06T00:00:02.000Z',
          payload: { type: 'token_count', rate_limits: { rate_limit_reached_type: 'rate_limit_reached' } } };
        const readings = bucketless ? JSON.stringify(reached) + '\n' : quota('codex', 100) + quota('gpt-reserve', 0);
        fs.appendFileSync(file, rowStarted('t1') + rowUser('t1', 'test original turn') + readings);
        const input = require('../lib/lead-input').ensureLeadInputState(session);
        input.enrolled = true;
        input.active_turn_id = 't1';
        input.receipts.enrolled = {
          id: 'enrolled', disposition: 'accepted', turn_id: 't1', turn_state: 'active',
          account: 'default-gpt', pane_generation: 1, text: 'test original turn',
        };
        input.receipts.predecessor = {
          id: 'predecessor', disposition: 'accepted', turn_id: 't1', turn_state: 'active',
          account: 'default-gpt', pane_generation: 0,
        };
        if (first === 'Stop') {
          await raw();
          await service.pollStructuredHooks();
          assert.equal(session.turn_active, true);
        }
        const complete = { type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1',
          last_agent_message: limited ? null : 'verified final answer' } };
        fs.appendFileSync(file, limited && !bucketless ? rowAborted('t1') : JSON.stringify(complete) + '\n');
        const scanner = first === 'scanner' ? (await recover()).body.completion : null;
        if (first === 'scanner') {
          assert.ok(scanner);
          fs.appendFileSync(file, rowStarted('t2') + JSON.stringify({ type: 'event_msg',
            payload: { type: 'task_complete', turn_id: 't2', last_agent_message: 'answer from another turn' } }) + '\n');
        }
        await raw();
        await service.pollStructuredHooks();
        const spool = path.join(e.root, 'spool', 'events');
        const files = fs.readdirSync(spool);
        assert.equal(files.length, 1);
        const event = JSON.parse(fs.readFileSync(path.join(spool, files[0]), 'utf8'));
        assert.equal(event.provider_turn_id, 't1');
        assert.equal(event.receipt_turn_id, 't1');
        assert.equal(input.receipts.enrolled.completion.delivery_id, event.delivery_id);
        assert.equal(input.receipts.enrolled.turn_state, 'ended');
        assert.equal(input.receipts.predecessor.turn_state, 'active');
        assert.equal(event.verified_answer, limited ? null : 'verified final answer');
        assert.equal(event.reading.five_hour?.used, bucketless ? undefined : 100);
        assert.equal(event.reading.reached, true);
        if (bucketless) assert.equal(event.reading.limited_until, '2026-12-06T01:00:02.000Z');
        assert.equal(event.reading.at, '2026-12-06T00:00:02.000Z');
        assert.equal(event.quota_interrupted === true, limited);
        assert.equal(session.turn_active, false);
        if (scanner) {
          assert.deepEqual(event, scanner);
          assert.deepEqual((await recover()).body.completion, scanner);
          assert.equal(session.managed_turn.prepared.delivery_id, scanner.delivery_id);
        } else {
          assert.equal((await recover()).body.completion, null);
        }
      } finally { await e.close(); }
    });
  }
}

for (const role of ['lead', 'worker']) {
  test(`a structured startup limit guards Continue before pasting a ${role}'s draft`, async () => {
    const e = await setup();
    try {
      const { service, session } = e;
      const account = path.join(e.root, 'account');
      const folder = path.join(account, 'sessions');
      fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, 'rollout-thread-1.jsonl');
      const meta = { type: 'session_meta', payload: { id: 'thread-1', cwd: e.root } };
      const quota = { type: 'event_msg', payload: { type: 'token_count',
        rate_limits: { limit_id: 'codex', rate_limit_reached_type: 'rate_limit_reached' } }};
      const marker = `[wc:role] Role: ${role}`;
      fs.writeFileSync(file, JSON.stringify(meta) + '\n' + rowStarted('startup') + rowUser('startup', marker)
        + JSON.stringify(quota) + '\n' + rowComplete('startup'));
      Object.assign(session, {
        role, account_dir: account, worktree: e.root, hook_transport: 'structured-stop',
        startup_role_marker: marker, turn_active: true,
      });
      delete session.codex_thread_id;
      delete session.source_transcript;
      await service.spool('structured-hooks', { session: session.name, origin: { account: 'default-gpt', generation: 1 },
        payload: { session_id: 'thread-1', turn_id: 'startup' } });
      await service.pollStructuredHooks();
      const prepared = session.managed_turn.prepared;
      assert.equal(prepared.guarded, true);
      const guard = { generation: prepared.generation, delivery_id: prepared.delivery_id };
      const input = { text: 'Continue.', submit_id: 'first-resume', guard };
      e.pane(DRAFT_PANE);
      const blocked = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', input);
      assert.deepEqual(blocked, { status: 409, body: { error: 'managed turn guard temporarily blocked' } });
      assert.equal(e.calls.some(call => call.includes('paste-buffer')), false);
      e.pane(IDLE_PANE);
      const submitted = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', input);
      assert.equal(submitted.body.ok, true);
      const retry = await e.postHub('/v1/managed-turns/wc-t1-lead/submit', input);
      assert.equal(retry.body.duplicate, true);
      assert.equal(e.calls.filter(call => call.includes('paste-buffer')).length, 1);
    } finally { await e.close(); }
  });
}

for (const interrupted of [false, true]) {
  test(`enrolled structured receipt recovers a missed ${interrupted ? 'interrupted' : 'successful'} Stop`, async () => {
    const e = await setup();
    try {
      const { session } = e;
      const account = path.join(e.root, 'account');
      const folder = path.join(account, 'sessions', '2026', '12', '06');
      fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, path.basename(e.transcript));
      const meta = { type: 'session_meta', payload: { id: session.codex_thread_id, cwd: e.root } };
      fs.writeFileSync(file, JSON.stringify(meta) + '\n' + fs.readFileSync(e.transcript, 'utf8'));
      Object.assign(session, { session_instance: 'original-pane', account_dir: account, source_transcript: file,
        worktree: e.root, hook_transport: 'structured-stop' });
      const route = '/v1/lead-input/wc-t1-lead';
      assert.equal((await e.postHub(route + '/enroll', { enrollment_id: 'receipt-enrollment' })).body.enrolled, true);
      const text = 'Ordinary queued message';
      e.tmuxHandler(args => {
        if (args[0] === 'paste-buffer') e.pane('› ' + text + '\n');
        if (args[0] === 'send-keys' && args.at(-1) === 'Enter') {
          fs.appendFileSync(file, rowStarted('t1') + rowUser('t1', text));
          e.pane(BUSY_PANE);
        }
        return { ok: true };
      });
      const input = { id: 'ordinary', text, kind: 'user', intent: 'ordinary',
        session_instance: 'original-pane', pane_generation: 1, account: 'default-gpt' };
      assert.equal((await e.postHub(route + '/submit', input)).body.turn_state, 'active');
      fs.appendFileSync(file, interrupted ? rowAborted('t1') : rowComplete('t1'));
      e.pane(IDLE_PANE);
      const rec = await e.getHub(route + '/receipts/ordinary');
      assert.equal(rec.turn_state, 'ended');
      assert.equal(rec.completion?.receipt_turn_id, 't1');
      assert.equal(Boolean(rec.completion?.interrupted), interrupted);
      assert.equal((await e.getHub(route + '/receipts/ordinary')).completion?.delivery_id, rec.completion.delivery_id);
      assert.equal(e.calls.filter(call => call[0] === 'paste-buffer').length, 1);
      assert.equal(e.calls.filter(call => call[0] === 'send-keys' && call.at(-1) === 'Enter').length, 1);
    } finally { await e.close(); }
  });
}

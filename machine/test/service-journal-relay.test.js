'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const { makeTemp, trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const ownership = require('../../test-support/process-ownership');
const {
  noWsl, createMockGate, hubHeader, agentHeader, readyAuto, readyClaude, trustDialog, readyCodex,
  temp, write, port, fakeBin, hubServer, restoreEnv, withEnv, service, api, start, log, git, project,
  startedWorktree, confirm, settled, release, fastDrain, restartOf, nap, waitFor,
} = require('./helpers/service-fixture');

test('staged tracked clear leaves event FIFO and survives a service restart until its original receipt', async () => {
  const root = await temp(); const calls = []; let opened = false;
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened = true;
      const answer = event.type === 'prompt-cleared'
        ? { delivery_id: event.delivery_id, ...(opened ? { applied: true } : { staged: true }) }
        : { ok: true };
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  let env = await service(root, { config });
  try {
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), [path.basename(clear.file)]);
    await env.close(); env = await service(root, { config });
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    await env.instance.drainSpool('staged-clears');
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), []);
    assert.ok(calls.filter(event => event.type === 'prompt-cleared').every(event => event.delivery_id === clear.payload.delivery_id));
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal worker retries isolate threads and retain order within each thread', async () => {
  const root = await temp(); const gate = createMockGate('journal thread a'); const calls = [];
  const reports = ['a1', 'a2', 'b1'].map(id => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } }));
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card.delivery_id);
      const reply = () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id })); };
      if (card.delivery_id === 'a1') gate.hold().then(reply); else reply();
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; } };
  try {
    const retry = env.instance.retryComparisonWorkerResults(); await gate.waitForReady(retry);
    const deadline = Date.now() + 3000;
    while (!reports[2].result_id && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(reports[2].result_id, 'b1'); assert.ok(!calls.includes('a2'));
    gate.release(); await retry;
    assert.deepEqual(calls.filter(id => id.startsWith('a')), ['a1', 'a2']);
    assert.deepEqual(reports.map(r => r.result_id), ['a1', 'a2', 'b1']);
  } finally { gate.release(); env.instance.comparison.journal = original; await env.close(); await closeHttpServer(hub); }
});

// A hub for the journal tests: authenticated, idempotent by thread and delivery ID, and able to hold or lose a reply.
async function journalHub({ hold = () => null, lose = () => false } = {}) {
  const calls = [], applied = new Map(); let inflight = 0, peak = 0; const perThread = new Map(); let perThreadPeak = 0;
  const server = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', async () => {
      if (request.headers['x-wheelchair-machine-secret'] !== 'correct-secret') { response.writeHead(401); response.end('{}'); return; }
      const card = JSON.parse(body || '{}'); calls.push({ url: request.url, id: card.delivery_id, thread: card.thread_id, kind: card.kind });
      inflight++; peak = Math.max(peak, inflight);
      const now = (perThread.get(card.thread_id) || 0) + 1; perThread.set(card.thread_id, now); perThreadPeak = Math.max(perThreadPeak, now);
      const key = `${card.thread_id}:${card.delivery_id}`; const duplicate = applied.has(key);
      if (!duplicate) applied.set(key, calls.length);
      try {
        const gate = hold(card); if (gate) await gate;
        if (lose(card)) { request.socket.destroy(); return; }
        response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id, ...(duplicate ? { duplicate: true } : {}) }));
      } finally { inflight--; perThread.set(card.thread_id, perThread.get(card.thread_id) - 1); }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, applied, peak: () => peak, perThreadPeak: () => perThreadPeak, close: () => closeHttpServer(server) };
}
const stubReport = (id, created) => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, created_at: created, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } });
function stubJournal(env, reports) {
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; }, rejectWorkerResult: async key => { reports.find(r => r.key === key).abandoned = true; } };
  return () => { env.instance.comparison.journal = original; };
}

test('journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once', async () => {
  const root = await temp(); const gates = { a1: createMockGate('a1'), b1: createMockGate('b1') };
  const hub = await journalHub({ hold: card => gates[card.delivery_id]?.hold() });
  const reports = [stubReport('a1', 1), stubReport('a2', 2), stubReport('a3', 3), stubReport('b1', 4), stubReport('c1', 5), stubReport('d1', 6)];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    const pass = env.instance.drainSpool('cards');
    await waitFor(() => hub.calls.length >= 2); await new Promise(resolve => setTimeout(resolve, 250));
    // A and B hold both slots: nothing else is admitted, and A's next report waits behind a1.
    assert.deepEqual(hub.calls.map(call => call.id), ['a1', 'b1']);
    gates.b1.release();
    await waitFor(() => reports.find(r => r.key === 'c1').result_id);
    // B's slot goes to C at once while A is still stalled, and A's second report still waits.
    assert.equal(reports.find(r => r.key === 'c1').result_id, 'c1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    await waitFor(() => reports.find(r => r.key === 'd1').result_id);
    assert.equal(reports.find(r => r.key === 'd1').result_id, 'd1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    gates.a1.release(); await pass;
    await env.instance.drainSpool('cards');
    // The long queue did not go ahead of the single report of another thread, and each thread was one at a time.
    assert.ok(hub.calls.findIndex(call => call.id === 'd1') < hub.calls.findIndex(call => call.id === 'a2'));
    assert.deepEqual(hub.calls.filter(call => call.thread === 'a').map(call => call.id), ['a1', 'a2', 'a3']);
    assert.ok(hub.peak() <= 2, `peak ${hub.peak()}`); assert.equal(hub.perThreadPeak(), 1);
    assert.deepEqual(reports.map(r => r.result_id), reports.map(r => r.key));
  } finally { gates.a1.release(); gates.b1.release(); restore(); await env.close(); await hub.close(); }
});

test('one journal pass schedules a bounded number of heads and leaves the rest for the next wake', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = Array.from({ length: 40 }, (_, i) => { const r = stubReport(`t${i}`, i + 1); r.scope.thread_id = `t${String(i).padStart(2, '0')}`; return r; });
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 32); assert.equal(reports.filter(r => r.result_id).length, 32);
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 40); assert.equal(reports.filter(r => !r.result_id).length, 0);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them', async () => {
  const root = await temp(); const gate = createMockGate('card c1');
  const hub = await journalHub({ hold: card => (card.kind === 'idea' ? gate.hold() : null) });
  const reports = [];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await start(env, { role: 'lead', thread_id: 't', token: 'tok' });
    const header = { 'x-wheelchair-session-token': 'tok' };
    const first = await env.instance.spool('cards', { kind: 'idea', session: 'wc-t-lead', thread_id: 't' });
    const result = stubReport('t1', env.instance.orderTime()); result.scope.thread_id = 't'; result.scope.reporter = 'wc-t-worker'; reports.push(result);
    const second = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const other = stubReport('u1', env.instance.orderTime()); other.scope.thread_id = 'u'; reports.push(other);
    const pass = env.instance.drainSpool('cards'); await gate.waitForReady(pass);
    // The older card is held at the hub: the thread's result and later card wait, the other thread's result does not.
    await waitFor(() => other.result_id); assert.equal(other.result_id, 'u1'); assert.equal(result.result_id, undefined);
    // A direct-only card is refused truthfully while older items of its thread are pending; another thread is not.
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, header)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'x', text: 'x' }] }, header)).body.spooled, true);
    // A pending journal result alone, with no card file ahead, also refuses a direct-only card and queues an ordinary one.
    await start(env, { role: 'lead', thread_id: 'v', token: 'vtok' });
    const lone = stubReport('v1', env.instance.orderTime()); lone.scope.thread_id = 'v'; lone.scope.reporter = 'wc-v-worker'; reports.push(lone);
    const alone = { 'x-wheelchair-session-token': 'vtok' };
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, alone)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'y', text: 'y' }] }, alone)).body.spooled, true);
    gate.release();
    await pass;
    const drained = await waitFor(async () => {
      await env.instance.drainSpool('cards');
      const files = await fs.readdir(path.join(env.state, 'spool', 'cards'));
      return files.length === 0 && result.result_id && lone.result_id;
    });
    assert.ok(drained, 'the queued cards and both journal receipts settle');
    const order = hub.calls.filter(call => call.thread === 't' && call.url.endsWith('/cards')).map(call => call.id);
    assert.equal(order[0], first.payload.delivery_id); assert.equal(order[1], 't1'); assert.equal(order[2], second.payload.delivery_id);
    assert.equal(order.length, 4); assert.equal(result.result_id, 't1');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { gate.release(); restore(); await env.close(); await hub.close(); }
});

test('real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart', async () => {
  const root = await temp(); const gate = createMockGate('worker a1 at the hub');
  let lost = true;
  // The hub records A's first report durably, holds it, then drops the reply.
  const hub = await journalHub({ hold: card => (card.thread_id === 'ta' && card.comparison_result?.revision && lost ? gate.hold() : null), lose: card => { if (card.thread_id === 'ta' && lost) { return true; } return false; } });
  const config = { hub_url: hub.url };
  const repos = {};
  for (const thread of ['ta', 'tb']) {
    const repo = path.join(root, `repo-${thread}`); await fs.mkdir(repo, { recursive: true });
    git(['-C', repo, 'init', '-q']); git(['-C', repo, 'config', 'user.name', 'Test']); git(['-C', repo, 'config', 'user.email', 'test@example.test']);
    repos[thread] = repo;
  }
  const commit = async (thread, text) => { await fs.writeFile(path.join(repos[thread], 'report.md'), `# Report\n${text}\n`); git(['-C', repos[thread], 'add', 'report.md']); git(['-C', repos[thread], 'commit', '-qm', text]); return git(['-C', repos[thread], 'rev-parse', 'HEAD']).stdout.trim(); };
  let env = await service(root, { config, realGit: true });
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const worker = thread => ({ name: `wc-${thread}-worker`, thread_id: thread, role: 'worker', cli: 'claude', status: 'ready', token: `${thread}-token`, attempt_id: `${thread}-attempt`, started_by: `wc-${thread}-sub`, session_instance: `${thread}-instance`, worktree: repos[thread], comparison_launch: 'started', comparison_build: build, comparison_report: { task: 'T1', acceptance_id: `${thread}-accept` }, created_at: '2026-01-01T00:00:00Z' });
  const arm = async e => {
    e.instance.sessions = { 'wc-ta-worker': worker('ta'), 'wc-tb-worker': worker('tb') };
    e.instance.liveTmux = () => new Set(['wc-ta-worker', 'wc-tb-worker']); e.instance.comparisonPaneMatches = () => true;
    await e.instance.persistSessions();
  };
  const post = (e, thread, body) => api(e, 'POST', '/v1/agent/cards', body, { 'x-wheelchair-session-token': `${thread}-token` });
  const result = (rev, summary) => ({ kind: 'result', task: 'T1', outcome: 'done', summary, report: 'report.md', commit: rev });
  const state = async e => (await e.instance.comparison.journal.status()).reports;
  try {
    await arm(env);
    const a1 = await commit('ta', 'a1'), b1 = await commit('tb', 'b1');
    const heldA = post(env, 'ta', result(a1, 'A one'));
    await gate.waitForReady(heldA);
    // B is a separate thread: it is answered and bound while A is held at the hub.
    const bAnswer = await post(env, 'tb', result(b1, 'B one'));
    assert.equal(bAnswer.status, 200, JSON.stringify(bAnswer.body));
    let reports = await state(env);
    const b = reports.find(r => r.scope.thread_id === 'tb'), a = reports.find(r => r.scope.thread_id === 'ta');
    assert.equal(b.result_id, b.delivery_id); assert.equal(bAnswer.body.id, b.delivery_id); assert.equal(a.result_id, null);
    // A's next result is journaled at once but does not overtake a1 or send while a1 is in flight.
    const a2 = await commit('ta', 'a2');
    const second = await post(env, 'ta', result(a2, 'A two'));
    assert.equal(second.status, 202); assert.equal(second.body.spooled, true);
    assert.equal(hub.calls.filter(call => call.thread === 'ta').length, 1);
    // The hub already has a1; the reply is lost.
    gate.release(); const first = await heldA; assert.equal(first.status, 202); assert.equal(first.body.spooled, true);
    reports = await state(env);
    assert.equal(reports.filter(r => r.scope.thread_id === 'ta' && !r.result_id).length, 2);
    assert.equal(hub.applied.size, 2);
    // Restart: the reports are replayed from disk with the same identities, one hub application each.
    await env.close(); lost = false; env = await service(root, { config, realGit: true }); await arm(env);
    await env.instance.drainSpool('cards');
    reports = await state(env);
    assert.equal(reports.length, 3); assert.ok(reports.every(r => r.result_id === r.delivery_id), JSON.stringify(reports.map(r => [r.scope.thread_id, r.result_id])));
    const aIds = reports.filter(r => r.scope.thread_id === 'ta').map(r => r.delivery_id);
    assert.deepEqual(hub.calls.filter(call => call.thread === 'ta').map(call => call.id), [aIds[0], aIds[0], aIds[1]]);
    assert.equal(hub.applied.size, 3); assert.equal(new Set(hub.calls.map(call => call.id)).size, 3);
    const total = hub.calls.length; await env.instance.drainSpool('cards'); assert.equal(hub.calls.length, total);
    assert.equal(JSON.stringify(hub.calls).includes('A one'), false);
  } finally { gate.release(); await env.close(); await hub.close(); }
});

test('staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart', async () => {
  const root = await temp(); const calls = []; const opened = new Set(); const applied = new Set(); let lose = false;
  const hub = http.createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/api/machine/events') {
      response.writeHead(404); response.end(); return;
    }
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened.add(`${event.legacy_prompt_id}:${event.pane_generation}`);
      let answer = { ok: true };
      if (event.type === 'prompt-cleared') {
        const matched = opened.has(`${event.legacy_prompt_id}:${event.pane_generation}`) || applied.has(event.delivery_id);
        if (matched) applied.add(event.delivery_id);
        answer = { delivery_id: event.delivery_id, legacy_prompt_id: event.legacy_prompt_id, ...(matched ? { applied: true } : { staged: true }) };
        if (matched && lose) { request.socket.destroy(); return; }
      }
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  const staged = e => path.join(e.state, 'spool', 'staged-clears');
  let env = await service(root, { config });
  try {
    const unrelated = await fetch(`${config.hub_url}/unrelated`, { signal: AbortSignal.timeout(5000) });
    assert.equal(unrelated.status, 404);
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    const clears = () => calls.filter(event => event.type === 'prompt-cleared');
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    // The clear left the ordinary FIFO and the event behind it was not held up.
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]); assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'events')), []);
    // An unrelated prompt (another ID, another generation) and repeated passes without a match change nothing.
    for (const open of [{ legacy_prompt_id: 'other', pane_generation: 7 }, { legacy_prompt_id: 'p1', pane_generation: 6 }]) {
      await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', session: 'wc-t-lead', thread_id: 't', prepared: true, ...open });
      await env.instance.drainSpool('events'); await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('staged-clears');
    }
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    assert.ok(clears().length >= 3); assert.ok(clears().every(event => event.delivery_id === clear.payload.delivery_id && event.pane_generation === 7 && event.legacy_prompt_id === 'p1'));
    assert.equal(applied.size, 0);
    // The matching open arrives, but the hub's terminal reply is lost, and the service restarts.
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events'); lose = true;
    await env.instance.drainSpool('staged-clears');
    assert.equal(applied.size, 1); assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    await env.close(); lose = false; env = await service(root, { config });
    await env.instance.drainSpool('staged-clears');
    // The replay is the original clear and ends it terminally, once.
    assert.deepEqual(await fs.readdir(staged(env)), []); assert.deepEqual([...applied], [clear.payload.delivery_id]);
    const total = calls.length; await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('events'); assert.equal(calls.length, total);
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal relay takes one report from each waiting thread before a long queue sends its second', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = ['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'c1', 'd1'].map((id, i) => stubReport(id, i + 1));
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    const order = hub.calls.map(call => call.id);
    assert.deepEqual(new Set(order.slice(0, 4)), new Set(['a1', 'b1', 'c1', 'd1']), order.join());
    assert.deepEqual(order.filter(id => id[0] === 'a'), ['a1', 'a2', 'a3', 'a4', 'a5']);
    assert.ok(hub.peak() <= 2);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('Codex original-turn reader requires exact raw source and ignores later answers', async () => {
  const { readOriginalTurn } = require('../../connectors/codex/original-turn');
  const root = await temp();
  const file = path.join(root, 'sessions', '2026', 'rollout-original-session.jsonl');
  const args = { accountDir: root, file, sessionId: 'original-session', turnId: 'original-turn', cwd: '/checkout' };
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const meta = row('session_meta', { id: 'original-session', cwd: '/checkout' });
  const start = row('event_msg', { type: 'task_started', turn_id: 'original-turn' });
  const finish = row('event_msg', { type: 'task_complete', turn_id: 'original-turn', last_agent_message: 'original report' });
  const later = row('event_msg', { type: 'task_started', turn_id: 'later' })
    + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'later answer' });
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start + finish + later);
  assert.deepEqual(await readOriginalTurn(args), { state: 'found', text: 'original report' });
  assert.equal((await readOriginalTurn({ ...args, baseline: Buffer.byteLength(meta + start) })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, baseline: 1 })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, sourceIdentity: { dev: -1, ino: -1 } })).state, 'unresolved');
  await write(file, meta + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'original-turn' }) + later);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, row('session_meta', { id: 'original-session', session_id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, row('session_meta', { id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'wrong' }) + finish);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
});

test('legacy verifier Stop preserves its original delivery across competing hooks and restart', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const verifierThread = 'originalreport';
  const reporter = 'wc-originalreport-verifier';
  const token = 'verifier-token';
  const auth = { 'x-wheelchair-session-token': token };
  const revision = 'a'.repeat(40);
  const binding = {
    run_id: 'run', approval_id: 'approval', role: 'verifier', reporter, attempt_id: 'attempt',
    started_by: 'wc-originalreport-sub-lead', revision, round_id: 'round', slot: 1, pass: 1,
  };
  const originalId = crypto.randomUUID();
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const events = () => hub.calls.filter(call => call.path.endsWith('/events')).map(call => JSON.parse(call.body));
  try {
    await start(env, { thread_id: verifierThread, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    await env.instance.persistSessions();
    await start(env, { thread_id: 'otherowner', token: 'other-token' });
    const rollout = path.join(session.account_dir, 'sessions', '2026', 'rollout-provider-session.jsonl');
    const stop = (turn, overrides = {}) => ({
      type: 'turn-ended', 'thread-id': 'provider-session', 'turn-id': turn,
      'input-messages': ['[wc:role] Role: verifier\nCheck the build.'],
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
      ...overrides,
    });
    const spoolDir = path.join(env.state, 'spool', 'events');
    const stage = async (turn, deliveryId, offset, overrides = {}) => {
      const filename = `${String(Date.now() + offset).padStart(15, '0')}-${deliveryId}.json`;
      await write(path.join(spoolDir, filename), JSON.stringify({ ...stop(turn, overrides), session: reporter }));
    };
    session.managed_turn = { suppressed_turn_ids: ['suppressed'] };
    // Keep the older original staged until the competing live POST has arrived.
    const drain = env.instance.drainSpool.bind(env.instance);
    env.instance.drainSpool = async () => {};
    await stage('stale', crypto.randomUUID(), -100, { session_instance: crypto.randomUUID() });
    await stage('suppressed', crypto.randomUUID(), -75);
    await stage('original', originalId, -50);
    const later = await api(env, 'POST', '/v1/agent/hooks', stop('live-later'), auth);
    assert.equal(later.status, 202);
    assert.equal(later.body.deferred, true);
    env.instance.drainSpool = drain;
    await stage('raw-later', crypto.randomUUID(), 0);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended' }, { 'x-wheelchair-session-token': 'other-token' });
    await env.instance.drainSpool('events');
    assert.ok(events().some(event => event.thread_id === 'otherowner' && event.type === 'turn-ended'));
    assert.equal(events().some(event => event.session === reporter && event.type === 'turn-ended'), false);

    const request = { thread_id: verifierThread, session: reporter, event_id: originalId, binding };
    const lookup = (body = request, headers = hubHeader) => api(env, 'POST', '/v1/report-lookup', body, headers);
    assert.equal((await lookup()).body.state, 'pending');
    assert.equal((await lookup(request, auth)).status, 401);
    env.instance.closingThreads.set(verifierThread, 1);
    assert.equal((await api(env, 'POST', '/v1/agent/hooks', stop('archived-later'), auth)).body.ignored, true);
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'unresolved');
    env.instance.closingThreads.delete(verifierThread);
    await write(rollout, '');
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    await write(rollout, '{broken json}\n');
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'pending');

    const turn = (id, answer, marker = '') => row('event_msg', { type: 'task_started', turn_id: id })
      + (marker ? row('event_msg', { type: 'user_message', message: marker }) : '')
      + row('event_msg', { type: 'task_complete', turn_id: id, last_agent_message: answer });
    await write(rollout, row('session_meta', { id: 'provider-session', cwd: session.worktree })
      + turn('original', 'VERDICT: PASSED\nOriginal evidence', '[wc:role] Role: verifier\nCheck the build.')
      + turn('live-later', 'Wrong live answer') + turn('raw-later', 'Wrong replay answer'));
    await env.instance.drainSpool('events');
    const completions = events().filter(event => event.session === reporter && event.type === 'turn-ended');
    assert.equal(completions.length, 1);
    assert.deepEqual(completions[0].report_lookup, { event_id: originalId });
    assert.equal(completions[0].delivery_id, originalId);
    assert.doesNotMatch(JSON.stringify(completions), /Original evidence|Wrong live answer|Wrong replay answer|rollout-provider-session/);
    assert.deepEqual((await lookup()).body, { state: 'found', text: 'VERDICT: PASSED\nOriginal evidence' });
    assert.equal((await lookup({ ...request, binding: { ...binding, slot: 2 } })).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: crypto.randomUUID() })).body.state, 'unresolved');
  } finally { await env.close(); await hub.close(); }
});

test('legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const threadId = 'exhaustedreport', reporter = 'wc-exhaustedreport-verifier', token = 'exhausted-token';
  const binding = {
    role: 'verifier', reporter, attempt_id: 'exhausted-attempt', started_by: 'wc-exhaustedreport-sub-lead',
    run_id: 'exhausted-run', approval_id: 'approval', revision: 'b'.repeat(40), round_id: 'round', slot: 1, pass: 1,
  };
  const deliveries = () => hub.calls.filter(call => call.path.endsWith('/events'))
    .map(call => ({ ...JSON.parse(call.body), status: call.status })).filter(event => event.session === reporter);
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  try {
    await start(env, { thread_id: threadId, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision: binding.revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    session.codex_thread_id = 'bound-session';
    session.source_transcript = path.join(session.account_dir, 'sessions', '2026', 'rollout-bound-session.jsonl');
    await write(session.source_transcript, '');
    await env.instance.persistSessions();

    // Exercise the real notify bridge. Its live POST must adopt the raw spool receipt it staged.
    const packet = JSON.stringify({
      type: 'agent-turn-complete', 'thread-id': 'bound-session', 'turn-id': 'original',
      'last-assistant-message': 'Inline answer must stay private.', transcript_path: session.source_transcript,
    });
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), env.state, token, 'codex', reporter], {
        env: { ...process.env, TMUX_PANE: '%4', WHEELCHAIR_ACCOUNT: session.account, WHEELCHAIR_PANE_GENERATION: String(session.pane_generation) },
        stdio: ['pipe', 'ignore', 'inherit'],
      });
      trackChild(child);
      child.on('error', reject);
      child.on('exit', code => code === 0 ? resolve() : reject(new Error(`notify exited ${code}`)));
      child.stdin.end(packet);
    });
    await env.instance.drainSpool('events');
    const original = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(original.phase, 'reserved');
    assert.equal(original.launch.pane_id, '%4');
    assert.equal(original.source.turnId, 'original');
    assert.ok(original.source.sourceIdentity?.ino);
    const spoolDir = path.join(env.state, 'spool', 'events');
    assert.deepEqual((await fs.readdir(spoolDir)).filter(name => name.endsWith('.json')), [original.raw_file]);

    session.compacting = { started_at: new Date().toISOString() };
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.compacting = null;
    session.status = 'switching';
    session.pane_generation += 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.status = 'ready';
    const newer = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'newer-pane-turn',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(newer.body.ignored, true);
    assert.equal((await env.instance.verifierReports.find(threadId, binding)).event_id, original.event_id);
    session.status = 'stopped';
    session.stopped_at = new Date().toISOString();
    await env.instance.persistSessions();
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => original.retry_until - 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    assert.equal(deliveries().some(event => ['turn-ended', 'verifier-report-unresolved'].includes(event.type)), false);

    await write(session.source_transcript, '{unreadable}\n');
    let time = original.retry_until + 1;
    env.instance.verifierReports.now = () => time;
    hub.setStatus(503);
    await env.instance.drainSpool('events');
    const observation = deliveries().find(event => event.type === 'verifier-report-unresolved');
    assert.equal(observation.status, 503);
    assert.notEqual(observation.delivery_id, original.event_id);
    assert.deepEqual(observation.report_lookup, { event_id: original.event_id });
    assert.deepEqual(observation.binding, binding);
    assert.equal(observation.session_instance, session.session_instance);
    assert.equal(Object.hasOwn(observation, 'turn_end_seq'), false);
    assert.doesNotMatch(JSON.stringify(observation), /Inline answer|rollout-bound-session|\{unreadable\}/);
    assert.equal((await fs.readdir(spoolDir)).some(name => name === original.raw_file), false);
    assert.equal(env.instance.sessions[reporter].turn_end_seq || 0, 0);

    await env.close();
    hub.setStatus(200);
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => time;
    const resumed = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(resumed.notice.acknowledged, true);
    const late = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'later', 'last-assistant-message': 'Wrong answer',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(late.status, 202);
    const notices = deliveries().filter(event => event.type === 'verifier-report-unresolved');
    assert.ok(notices.some(event => event.status === 200));
    assert.deepEqual(new Set(notices.map(event => event.delivery_id)), new Set([observation.delivery_id]));

    const request = { thread_id: threadId, session: reporter, event_id: original.event_id, binding };
    const lookup = (body = request) => api(env, 'POST', '/v1/report-lookup', body, hubHeader);
    assert.equal((await lookup()).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: observation.delivery_id })).body.state, 'unresolved');
    const turn = (turn_id, last_agent_message) => row('event_msg', { type: 'task_started', turn_id })
      + row('event_msg', { type: 'task_complete', turn_id, last_agent_message });
    await write(session.source_transcript, row('session_meta', { id: 'bound-session', cwd: session.worktree })
      + turn('original', 'Bound original report') + turn('later', 'Later report'));
    time = resumed.next_probe_at + 1;
    await env.instance.verifierReports.tick();
    assert.ok((await env.instance.verifierReports.find(threadId, binding)).proof?.digest);
    assert.deepEqual((await lookup({ ...request, file: path.join(root, 'wrong.jsonl') })).body, { state: 'found', text: 'Bound original report' });
    assert.equal(deliveries().some(event => event.type === 'turn-ended'), false);
    time = resumed.expires_at;
    assert.deepEqual((await lookup()).body, { state: 'unresolved', reason: 'Original source recovery expired.' });
    const expired = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(expired.event_id, original.event_id);
    assert.equal(expired.phase, 'expired');
    assert.equal(expired.source, undefined);
  } finally { await env.close(); await hub.close(); }
});

test('launch replies before a same-thread ready callback can acquire the hub lock', { timeout: 15000 }, async () => {
  const env = await service(await temp());
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const attempted = new Promise(resolve => { started = resolve; });
  const original = env.instance.drainSpool.bind(env.instance);
  env.instance.drainSpool = async kind => {
    if (kind !== 'events') return original(kind);
    started();
    await pending;
  };
  // Simulate the hub holding the thread lock until POST /sessions answers.
  // The timer only bounds a regression that would otherwise deadlock teardown.
  const fallback = setTimeout(release, 8000);
  let released = false;
  pending.then(() => { released = true; });
  try {
    const lead = await start(env);
    assert.equal(lead.status, 'ready');
    await attempted;
    assert.equal(released, false, 'launch waited for its own event');
    const dir = path.join(env.state, 'spool', 'events');
    const files = (await fs.readdir(dir)).filter(file => file.endsWith('.json'));
    const saved = await Promise.all(files.map(async file => JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'))));
    assert.equal(saved.filter(event => event.type === 'ready' && event.session === lead.name).length, 1);
  } finally {
    clearTimeout(fallback);
    release();
    await env.close();
  }
});

test('one event spool pass reads each large payload once for scheduling and once for dispatch', async t => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  machine.startingUp = false;
  const dir = path.join(stateDir, 'spool', 'events');
  await fs.mkdir(dir, { recursive: true });
  const count = 27;
  for (let i = 0; i < count; i++) await machine.spool('events',
    { prepared: true, thread_id: 'test', order: i, text: 'x'.repeat(256 * 1024) });
  const read = fs.readFile;
  let reads = 0;
  t.mock.method(fs, 'readFile', async (file, ...args) => {
    if (typeof file === 'string' && path.dirname(file) === dir) reads++;
    return read(file, ...args);
  });
  const sent = [];
  machine.drainSpoolNow = async (kind, file) => {
    const target = path.join(dir, file);
    sent.push(JSON.parse(await fs.readFile(target, 'utf8')).order);
    await fs.unlink(target);
    if (sent.length === 2) await machine.spool(kind, { prepared: true, thread_id: 'test', order: count });
  };
  const start = performance.now();
  await machine.drainSpool('events');
  t.diagnostic(JSON.stringify({ files: sent.length, reads, elapsedMs: Math.round(performance.now() - start) }));
  assert.deepEqual(sent, Array.from({ length: count + 1 }, (_, i) => i));
  assert.equal(reads, 2 * sent.length);
});

test('an event with changed ownership cannot use the earlier thread reservation', async () => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  const queued = await machine.spool('events', { prepared: true, thread_id: 'new' });
  for (const old of [null, 'prior']) {
    assert.equal(await machine.drainSpoolNow('events', path.basename(queued.file), old), 'reroute');
    assert.deepEqual(JSON.parse(await fs.readFile(queued.file, 'utf8')), queued.payload);
  }
});

test('failed worker launch removes its newly created orphan worktree and branch', async () => {
  const root = await temp();
  const repo = path.join(root, 'repo');
  const origin = path.join(root, 'origin.git');
  await fs.mkdir(repo, { recursive: true });
  const git = args => {
    const res = require('node:child_process').spawnSync('/usr/bin/git', args, { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout.trim();
  };
  git(['init', '--bare', origin]);
  git(['init', '--initial-branch=main', repo]);
  git(['-C', repo, 'config', 'user.name', 'Test']);
  git(['-C', repo, 'config', 'user.email', 'test@example.test']);
  await write(path.join(repo, 'README.md'), 'hello\n');
  git(['-C', repo, 'add', '.']);
  git(['-C', repo, 'commit', '-m', 'init']);
  git(['-C', repo, 'remote', 'add', 'origin', origin]);
  git(['-C', repo, 'push', '-u', 'origin', 'main']);

  const env = await service(root, { realGit: true });
  try {
    const lead = await start(env, { cli: 'codex', role: 'lead', thread_id: 'orphan', token: 'lead-tok', project_dir: repo, project: 'repo' });
    const workerBranch = 'wc/orphan/w-fail';
    const workerWorktree = path.join(env.state, 'worktrees', 'repo', 'orphan-w-fail');
    const result = await api(env, 'POST', '/v1/sessions', {
      role: 'worker',
      cli: 'codex',
      thread_id: 'orphan',
      token: 'worker-tok',
      started_by: lead.name,
      project_dir: repo,
      project: 'repo',
      branch: workerBranch,
      from_branch: lead.branch,
      worktree: workerWorktree,
      required_native_protocol: 1,
    }, hubHeader);
    assert.equal(result.status, 409, JSON.stringify(result.body));
    await assert.rejects(fs.stat(workerWorktree), { code: 'ENOENT' });
    const branchCheck = require('node:child_process').spawnSync('/usr/bin/git', ['-C', repo, 'rev-parse', '--verify', `refs/heads/${workerBranch}`], { encoding: 'utf8' });
    assert.notEqual(branchCheck.status, 0, 'orphan worker branch should be deleted');
  } finally {
    await env.close();
  }
});

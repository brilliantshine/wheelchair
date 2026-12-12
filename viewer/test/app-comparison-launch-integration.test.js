'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setup, close, thread, card, api, machinePost } = require('./helpers/app');
const { Hub } = require('../app/hub');

async function fixture(t) {
  const ctx = await setup();
  let head = 'a'.repeat(40), heads = [], intercept = null;
  const proxy = http.createServer((req, res) => {
    if (intercept && intercept(req, res)) return;
    if (req.url === '/v1/comparisons/heads' && req.method === 'POST') {
      const chunks = []; req.on('data', x => chunks.push(x)); req.on('end', () => {
        heads.push(JSON.parse(Buffer.concat(chunks)));
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ revision: head }));
      }); return;
    }
    const upstream = http.request({ host: '127.0.0.1', port: ctx.machine.port, method: req.method, path: req.url, headers: req.headers }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on('error', () => res.destroy()); req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await close(ctx); await new Promise(resolve => proxy.close(resolve)); });
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
  const made = await thread(ctx), lead = made.sessions[0].name;
  const approval = await card(ctx, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  const pressed = await api(ctx, `/threads/${made.id}/cards/${approval.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  const builder = await machinePost(ctx, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'builder' });
  assert.equal(builder.status, 200, JSON.stringify(builder.body));
  const name = builder.body.session.name;
  const progress = await card(ctx, made.id, name, { kind: 'progress', done: 0, total: 2, machines: ['hub'], choice_waiting: false, tasks: [{ id: 'T1', title: 'First', status: 'pending' }, { id: 'T2', title: 'Second', status: 'in_progress' }] });
  assert.equal(progress.status, 202, JSON.stringify(progress.body));
  return { ctx, made, lead, name, heads, setHead: value => { head = value; }, setIntercept: value => { intercept = value; }, hub: new Hub({ stateDir: ctx.state }) };
}
const post = (f, data) => machinePost(f.ctx, '/machine/session', { calling_session: f.name, ...data });

test('a different registered machine cannot open or bind another machine’s roster', async t => {
  const f = await fixture(t);
  const machineFile = path.join(f.ctx.state, 'machines.json');
  const registry = JSON.parse(await fs.readFile(machineFile));
  const secret = 'second-machine-fixture-secret';
  registry.far = { ...registry.hub, name: 'far', secret };
  await fs.writeFile(machineFile, JSON.stringify(registry));
  const body = { action: 'verification-open', calling_session: f.name, attempt: 'exact', pass: 1, slots: 1 };
  const forbidden = await api(f.ctx, '/machine/session', { method: 'POST', secret, body });
  assert.equal(forbidden.status, 403, JSON.stringify(forbidden.body));
  assert.equal(f.heads.length, 0);
  assert.equal((await post(f, body)).status, 200);
});

test('HTTP roster replay and exact child bindings survive lost launch response', async t => {
  const f = await fixture(t);
  const opened = await post(f, { action: 'verification-open', attempt: 'open', pass: 1, slots: 1 });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  assert.deepEqual(f.heads, [{ thread_id: f.made.id, session: f.name, attempt_id: 'builder', local_run_id: (await f.hub.thread(f.made.id)).local_run_id }]);
  f.setHead('b'.repeat(40));
  assert.deepEqual((await post(f, { action: 'verification-open', attempt: 'open', pass: 1, slots: 1 })).body, opened.body);
  assert.equal(f.heads.length, 1);
  assert.equal((await post(f, { action: 'verification-open', attempt: 'open', pass: 2, slots: 1 })).status, 409);
  const verifier = { action: 'start', role: 'verifier', attempt_id: 'v1', verification_round: opened.body.round_id, verification_slot: 1 };
  const v = await post(f, verifier); assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(f.ctx.machine.sessions.get(v.body.session.name).comparison_report, { round_id: opened.body.round_id, slot: 1, pass: 1, revision: 'a'.repeat(40), slot_count: 1 });
  assert.equal((await post(f, { ...verifier, attempt_id: 'v2' })).status, 409);
  assert.equal((await post(f, { ...verifier, verification_slot: 2 })).status, 409);
  const blocked = await f.hub.thread(f.made.id);
  Object.assign(blocked.sessions.find(s => s.name === v.body.session.name), { live: false, status: 'blocked' });
  await f.hub.save(blocked);
  const replacement = await post(f, { ...verifier, attempt_id: 'v2', verification_replaces: v.body.session.name });
  assert.equal(replacement.status, 200, JSON.stringify(replacement.body));
  assert.equal(f.ctx.machine.sessions.get(replacement.body.session.name).comparison_report.replaces, v.body.session.name);
  const worker = { action: 'start', role: 'worker', attempt_id: 'w1', task: 'T1' };
  f.ctx.machine.dropNextStart = 1;
  assert.equal((await post(f, worker)).status, 503);
  const saved = await f.hub.thread(f.made.id), pending = saved.sessions.find(s => s.attempt_id === 'w1');
  assert.match(pending.comparison_report.acceptance_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(pending.unanswered_start.body.comparison_report, pending.comparison_report);
  assert.equal((await post(f, { ...worker, task: 'T2' })).status, 409);
  const recovered = await post(f, worker); assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
  assert.deepEqual(f.ctx.machine.sessions.get(recovered.body.session.name).comparison_report, pending.comparison_report);
  const ended = await f.hub.thread(f.made.id), priorWorker = ended.sessions.find(s => s.attempt_id === 'w1');
  Object.assign(priorWorker, { live: false, status: 'stopped' }); await f.hub.save(ended);
  Object.assign(f.ctx.machine.sessions.get(priorWorker.name), { running: false, status: 'stopped' });
  const launchCount = f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length;
  const replay = await post(f, worker);
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.equal(replay.body.duplicate, true);
  assert.equal(replay.body.session.name, priorWorker.name);
  assert.equal(replay.body.session.status, 'stopped');
  assert.equal((await post(f, { ...worker, brief: 'Different request' })).status, 409);
  assert.equal(f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length, launchCount);
  const nextWorker = await post(f, { ...worker, attempt_id: 'w2', replaces: priorWorker.name });
  assert.equal(nextWorker.status, 200, JSON.stringify(nextWorker.body));
  assert.notEqual(f.ctx.machine.sessions.get(nextWorker.body.session.name).comparison_report.acceptance_id, pending.comparison_report.acceptance_id);
  assert.equal((await post(f, { ...worker, attempt_id: 'w2' })).status, 409);
  assert.equal((await post(f, { ...worker, attempt_id: 'missing', task: 'unknown' })).status, 409);
  assert.equal((await post(f, { ...verifier, attempt_id: 'missing-round', verification_round: 'wrong' })).status, 409);
});

test('an ended legacy attempt cannot admit a new worker', async t => {
  const f = await fixture(t);
  const saved = await f.hub.thread(f.made.id);
  saved.sessions.push({ name: `wc-${f.made.id}-worker-legacy`, role: 'worker', started_by: f.name,
    attempt_id: 'legacy', live: false, status: 'stopped' });
  await f.hub.save(saved);
  const before = f.ctx.machine.calls.filter(c => c.path === '/v1/sessions').length;
  const result = await post(f, { action: 'start', role: 'worker', attempt_id: 'legacy', task: 'T1' });
  assert.equal(result.status, 409);
  assert.equal(f.ctx.machine.calls.filter(c => c.path === '/v1/sessions').length, before);
});

test('replacement inherits trusted standalone lineage without requester pointers', async t => {
  const f = await fixture(t), saved = await f.hub.thread(f.made.id);
  const old = saved.sessions.find(s => s.name === f.name);
  const binding = { ...saved.comparison_build, mode: 'standalone' };
  saved.comparison_build = binding; old.comparison_build = binding;
  Object.assign(old, { live: false, status: 'stopped', worktree: saved.worktree });
  const child = { name: `wc-${f.made.id}-verifier-old`, role: 'verifier', started_by: old.name, local_run_id: saved.local_run_id, live: false, status: 'stopped' };
  const foreign = { ...child, name: `wc-${f.made.id}-verifier-foreign`, local_run_id: 'stale' };
  const live = { ...child, name: `wc-${f.made.id}-verifier-live`, live: true, status: 'ready' };
  saved.sessions.push(child, foreign, live); await f.hub.save(saved);
  const result = await machinePost(f.ctx, '/machine/session', { action: 'start', calling_session: f.lead, role: 'sub-lead', attempt_id: 'replacement', comparison_capture_grant: { attacker: true } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const sent = f.ctx.machine.calls.findLast(c => c.path === '/v1/sessions' && c.body.attempt_id === 'replacement').body;
  assert.deepEqual(sent.comparison_build, binding);
  assert.deepEqual(sent.comparison_capture_grant, { thread_id: f.made.id, local_run_id: saved.local_run_id, predecessors: [{ name: old.name, attempt_id: old.attempt_id, reporters: [{ name: child.name }] }] });
  const restored = (await f.hub.thread(f.made.id)).sessions.find(s => s.attempt_id === 'replacement');
  assert.deepEqual(restored.comparison_capture_grant, sent.comparison_capture_grant);
});

test('real launch admission and downstream start delays have separate diagnostics and exact replay', { timeout: 55000 }, async t => {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { emptyThread } = require('../app/threads.js');
  const { setTimeout: delay } = require('node:timers/promises');
  const machineLog = [];
  const launchedWorktrees = [];
  const ctx = await setupRealMachine({
    beforeViewerStart: async ({ state, root, project, instance }) => {
      const saved = emptyThread({ project, machine: 'hub' });
      const name = `wc-${saved.id}-sub-lead`;
      const token = 'isolated-builder-token';
      const workerProbe = path.join(root, 'delay-launch-admission.js');
      await fs.writeFile(workerProbe, `
        const { Hub } = require(${JSON.stringify(require.resolve('../app/hub.js'))});
        const { setTimeout: delay } = require('node:timers/promises');
        const original = Hub.prototype.sessionRequest;
        let held = false;
        Hub.prototype.sessionRequest = function (payload, ...options) {
          if (payload.attempt_id === 'held-admission' && !held) {
            held = true;
            void this.withThread(${JSON.stringify(saved.id)}, () => delay(1250));
          }
          return original.call(this, payload, ...options);
        };
      `);
      saved.branch = 'main';
      saved.worktree = project;
      const author = {
        name, token, role: 'sub-lead', live: true, ready: true, status: 'ready',
        cli: 'claude', provider: 'claude', session_instance: 'fixture-launcher',
        worktree: project, local_run_id: saved.local_run_id, queue: [],
      };
      saved.sessions.push(author);
      await new Hub({ stateDir: state }).save(saved);
      instance.sessions[name] = { ...author, thread_id: saved.id };
      await instance.persistSessions();
      const panes = new Set([name]);
      const start = instance.startIn.bind(instance);
      instance.startIn = async (input, child, ...options) => {
        panes.add(child);
        try {
          const result = await start(input, child, ...options);
          launchedWorktrees.push({ attempt: input.attempt_id, worktree: result.worktree });
          return result;
        }
        catch (error) { panes.delete(child); throw error; }
      };
      instance.liveTmux = () => new Set(panes);
      const tmux = instance.tmux.bind(instance);
      instance.tmux = (args, options) => {
        if (args[0] === 'kill-session') panes.delete(args[args.indexOf('-t') + 1]?.replace(/^=/, ''));
        return tmux(args, options);
      };
      const prepare = instance.prepareLaunch.bind(instance);
      instance.prepareLaunch = async (input, ...args) => {
        if (input.attempt_id === 'slow-machine') await delay(1250);
        return prepare(input, ...args);
      };
      instance.log = line => machineLog.push(String(line));
      return { threadId: saved.id, token, env: { NODE_OPTIONS: `--require=${workerProbe}` } };
    },
  });
  t.after(() => ctx.close());
  ctx.instance.config.hub_url = ctx.server.url;
  let hubLog = '';
  ctx.server.child.stderr.on('data', chunk => { hubLog += chunk; });
  const launch = (attempt_id, brief = '') => ({ action: 'start', role: 'worker', provider: 'claude', attempt_id, brief });
  const agent = async (body, deadline) => {
    const response = await fetch(`http://127.0.0.1:${ctx.machine.port}/v1/agent/session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-wheelchair-session-token': ctx.seeded.token,
        ...(deadline ? { 'x-wheelchair-launch-deadline': String(deadline) } : {}),
      },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    return { status: response.status, body: await response.json() };
  };
  const first = launch('held-admission');
  const [expired, ...copies] = await Promise.all([agent(first, Date.now() + 350), agent(first), agent(first)]);
  assert.equal(expired.status, 503, JSON.stringify(expired.body));
  assert.deepEqual(copies.map(result => result.status), [200, 200], JSON.stringify(copies));
  assert.equal(copies[0].body.session.name, copies[1].body.session.name);
  const admissionTiming = hubLog.match(/launch hop=hub-admission action=start attempt=held-admission elapsed_ms=\d{4,} outcome=admitted/);
  assert.ok(admissionTiming, hubLog);

  const handle = ctx.instance.handle.bind(ctx.instance);
  let lostOnce = false;
  ctx.instance.handle = (request, response) => {
    if (!lostOnce && request.url === '/v1/agent/session') {
      const end = response.end.bind(response);
      response.end = (...args) => {
        if (response.statusCode === 200) { lostOnce = true; response.destroy(); return response; }
        return end(...args);
      };
    }
    return handle(request, response);
  };
  const slow = launch('slow-machine');
  await assert.rejects(agent(slow));
  assert.equal(lostOnce, true, 'lose the first successful reply after hub admission');
  const hub = new Hub({ stateDir: ctx.state });
  const threadState = await hub.thread(ctx.seeded.threadId);
  const original = threadState.sessions.find(session => session.attempt_id === slow.attempt_id);
  assert.ok(original?.launch_confirmed);
  const stopped = await agent({ action: 'stop', name: original.name });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
  const replay = await agent(slow);
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.equal(replay.body.duplicate, true);
  assert.equal(replay.body.session.name, original.name);
  assert.equal(replay.body.session.worktree, original.worktree);
  assert.equal(replay.body.session.live, false);
  assert.match(replay.body.session.status, /^(stopped|ended)$/);
  assert.equal((await agent(launch(slow.attempt_id, 'different brief'))).status, 409);
  assert.equal(Object.values(ctx.instance.sessions).filter(session => session.attempt_id === slow.attempt_id).length, 1);
  assert.equal(Object.values(ctx.instance.sessions).filter(session => session.attempt_id === first.attempt_id).length, 1);
  assert.deepEqual(launchedWorktrees.filter(entry => entry.attempt === slow.attempt_id), [{ attempt: slow.attempt_id, worktree: original.worktree }]);
  assert.ok((await fs.stat(original.worktree)).isDirectory());
  const downstreamTiming = hubLog.match(/launch hop=hub-machine-start action=start attempt=slow-machine elapsed_ms=\d{4,} outcome=success/);
  const machineTiming = machineLog.find(line => /launch hop=machine-start action=start attempt=slow-machine elapsed_ms=\d{4,} outcome=success/.test(line));
  assert.ok(downstreamTiming, hubLog);
  assert.ok(machineTiming);
  t.diagnostic(admissionTiming[0]);
  t.diagnostic(downstreamTiming[0]);
  t.diagnostic(machineTiming);
});

test('a launch whose only caller expires in admission logs that queue outcome without starting', async t => {
  const { admit } = require('../app/launch-admission');
  const { promise: gate, resolve: release } = Promise.withResolvers();
  let work, launched = false;
  const hub = { withThread: (_id, callback) => { work = gate.then(callback); return work; } };
  const diagnostics = [];
  t.mock.method(console, 'error', line => diagnostics.push(line));
  t.after(release);
  const caller = { name: 'isolated-launcher' };
  const payload = { action: 'start', role: 'worker', attempt_id: 'expired-while-queued' };
  const admitted = admit(hub, 'isolated-thread', caller, payload, { deadline: Date.now() + 50 }, async () => { launched = true; });
  await assert.rejects(admitted, { status: 503, message: 'launch receipt pending' });
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /^launch hop=hub-admission action=start attempt=expired-while-queued elapsed_ms=\d+ outcome=queued-deadline$/);
  release();
  await assert.rejects(work, { status: 503 });
  assert.equal(launched, false);
});

test('a queued waiter whose absolute deadline passed cannot win when its timer callback runs late', async t => {
  const { admit } = require('../app/launch-admission');
  const { promise: held, resolve: release } = Promise.withResolvers();
  const hub = { threadLocks: new Map(), withThread: Hub.prototype.withThread };
  const holder = hub.withThread('held-thread', () => held);
  let now = Date.now(), started = false;
  t.mock.method(Date, 'now', () => now);
  const diagnostics = [];
  t.mock.method(console, 'error', line => diagnostics.push(line));
  t.after(release);
  const deadline = now + 1000;
  const outcome = admit(hub, 'held-thread', { name: 'fixture-caller' }, { attempt_id: 'late-timer' }, { deadline }, async () => {
    started = true;
  });
  const rejected = assert.rejects(outcome, { status: 503, message: 'launch receipt pending' });
  now = deadline + 1;
  release();
  await holder;
  await rejected;
  assert.equal(started, false);
  assert.deepEqual(diagnostics, ['launch hop=hub-admission action=start attempt=late-timer elapsed_ms=1001 outcome=queued-deadline']);
});

test('recovery dispatch releases the thread lock before waiting for its receipt', async () => {
  const { admitRecovery } = require('../app/launch-admission');
  const hub = { threadLocks: new Map(), withThread: Hub.prototype.withThread };
  const { promise, resolve } = Promise.withResolvers();
  let dispatched = false, staged = false;
  const launch = admitRecovery(hub, 'recovery', { name: 'owner' }, { attempt_id: 'child' }, {}, {
    prepare: async () => ({ name: 'child' }),
    dispatch: async () => { dispatched = true; return promise; },
    settle: async (_prepared, receipt) => receipt,
  });
  while (!dispatched) await new Promise(resolve => setImmediate(resolve));
  await hub.withThread('recovery', () => { staged = true; });
  assert.equal(staged, true);
  resolve({ state: 'started' });
  assert.deepEqual(await launch, { state: 'started' });
});

test('recovery reservation survives serialization and retains both early events on settlement', () => {
  const recovery = require('../app/comparison-replacement');
  const revision = 'a'.repeat(40);
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const owner = { name: 'owner', attempt_id: 'owner-attempt', role: 'sub-lead', live: true, local_run_id: 'run', comparison_build: build };
  const report = { round_id: 'round', slot: 1, pass: 1, revision };
  const original = { name: 'original', attempt_id: 'old', started_by: 'owner', role: 'verifier', local_run_id: 'run', comparison_build: build, comparison_report: report };
  const child = { name: 'child', attempt_id: 'new', started_by: 'owner', machine: 'machine', revision, replaces: 'original' };
  const replacement = { ...original, name: child.name, attempt_id: child.attempt_id, comparison_report: { ...report, replaces: 'original' } };
  const binding = require('../app/comparison-results').binding({ comparison_build: build, local_run_id: 'run' }, original);
  const childBinding = require('../app/comparison-results').binding({ comparison_build: build, local_run_id: 'run' }, replacement);
  const base = { id: 'thread', machine: 'machine', local_run_id: 'run', comparison_build: build, sessions: [owner, original, replacement], comparison_rounds: [{ id: 'round', starter: 'owner', starter_attempt: 'owner-attempt', build, local_run_id: 'run', revision, pass: 1, sealed: false, slots: [{ slot: 1, children: [{ name: 'original', attempt_id: 'old', machine: 'machine' }] }] }] };
  for (const order of [['completion', 'unresolved'], ['unresolved', 'completion']]) {
    let thread = structuredClone(base);
    const request = { attempt_id: 'new', role: 'verifier' };
    recovery.reserve(thread, thread.sessions[0], { binding, child, request, custody: { state: 'preserved', thread_id: 'thread', binding }, now: 1 });
    assert.throws(() => recovery.guardSelection(thread, binding), { status: 409 });
    for (const kind of order) {
      thread = JSON.parse(JSON.stringify(thread));
      recovery.stage(thread, { binding: childBinding, machine: 'machine', kind, event: { delivery_id: kind } });
    }
    const receipt = { state: 'started', thread_id: 'thread', role: 'verifier', name: 'child', attempt_id: 'new' };
    const settled = recovery.settle(thread, thread.sessions[0], { binding, child, receipt });
    assert.equal(settled.completion.delivery_id, 'completion');
    assert.equal(settled.unresolved.delivery_id, 'unresolved');
    assert.equal(thread.comparison_rounds[0].slots[0].children.at(-1).name, 'child');
  }
  for (const state of ['refused', 'retired']) {
    const thread = structuredClone(base);
    recovery.reserve(thread, thread.sessions[0], { binding, child, request: { attempt_id: 'new' }, custody: { state: 'preserved', thread_id: 'thread', binding }, now: 1 });
    recovery.stage(thread, { binding: childBinding, machine: 'machine', kind: 'completion', event: { delivery_id: 'completion' } });
    recovery.settle(thread, thread.sessions[0], { binding, child, receipt: { state, thread_id: 'thread', role: 'verifier', name: 'child', attempt_id: 'new' }, now: 100000 });
    assert.equal(thread.comparison_rounds[0].slots[0].children.at(-1).name, 'original');
    assert.equal(thread.comparison_rounds[0].slots[0]._recovery.completion.delivery_id, 'completion');
  }
});


for (const ordering of ['completion first', 'observation first', 'observation only']) {
test(`HTTP recovery settles staged early evidence after the exact receipt, ${ordering}`, async t => {
  const f = await fixture(t);
  const opened = await post(f, { action: 'verification-open', attempt: 'open-recovery', pass: 1, slots: 1 });
  const input = { action: 'start', role: 'verifier', provider: 'gpt', attempt_id: 'original-recovery', verification_round: opened.body.round_id, verification_slot: 1 };
  const original = await post(f, input);
  assert.equal(original.status, 200, JSON.stringify(original.body));
  const saved = await f.hub.thread(f.made.id);
  const predecessor = saved.sessions.find(s => s.name === original.body.session.name);
  const binding = require('../app/comparison-results').binding(saved, predecessor);
  saved._report_lookup_work = [{ thread_id: saved.id, session: predecessor.name, event_id: 'old-event', binding, machine: saved.machine, state: 'unresolved', completion: false }];
  await f.hub.save(saved);
  let release, dispatchedResolve;
  const dispatched = new Promise(resolve => { dispatchedResolve = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  let sent;
  const json = (res, value) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
  f.setIntercept((req, res) => {
    if (req.url === '/v1/comparisons/recovery') {
      req.resume(); req.on('end', () => json(res, { state: 'preserved', stop_required: false })); return true;
    }
    if (req.url === '/v1/sessions' && req.method === 'POST') {
      const chunks = []; req.on('data', x => chunks.push(x)); req.on('end', async () => {
        sent = JSON.parse(Buffer.concat(chunks)); dispatchedResolve(); await held;
        json(res, { thread_id: sent.thread_id, role: 'verifier', name: sent.name, status: 'ready' });
      }); return true;
    }
    if (req.method === 'GET' && req.url.includes('/start-receipt?')) {
      json(res, { thread_id: sent.thread_id, role: 'verifier', name: sent.name, attempt_id: sent.attempt_id, state: 'started',
        session_instance: 'proved-child-instance', pane_generation: 1 }); return true;
    }
    return false;
  });
  const replacement = post(f, { ...input, attempt_id: 'replacement-recovery', verification_replaces: predecessor.name });
  await Promise.race([dispatched, new Promise((_, reject) => setTimeout(() => reject(Error('replacement was not dispatched')), 5000))]);
  let current = await f.hub.thread(f.made.id);
  const slot = current.comparison_rounds.find(r => r.id === opened.body.round_id).slots[0];
  assert.equal(slot.children.at(-1).name, predecessor.name);
  assert.deepEqual(sent.recovery_replaces, { binding });
  const child = current.sessions.find(s => s.attempt_id === 'replacement-recovery');
  const childBinding = require('../app/comparison-results').binding(current, child);
  const eventBase = { thread_id: current.id, session: child.name, session_instance: 'proved-child-instance', pane_generation: 1, report_lookup: { event_id: 'child-event' } };
  const completion = { ...eventBase, type: 'turn-ended', delivery_id: 'child-event', turn_end_seq: 1, 'last-assistant-message': 'VERDICT: PASS\nReplacement result.' };
  const unresolved = { ...eventBase, type: 'verifier-report-unresolved', delivery_id: 'child-notice', binding: childBinding };
  const staged = ordering === 'observation only' ? [unresolved] : ordering === 'completion first' ? [completion, unresolved] : [unresolved, completion];
  for (const item of staged) assert.equal((await machinePost(f.ctx, '/machine/events', item)).status, 202);
  current = await f.hub.thread(f.made.id);
  assert.equal(current.comparison_rounds[0].slots[0]._recovery.completion?.delivery_id, ordering === 'observation only' ? undefined : 'child-event');
  assert.equal(current.comparison_rounds[0].slots[0]._recovery.unresolved.delivery_id, 'child-notice');
  assert.equal((await post(f, { ...input, attempt_id: 'competing', verification_replaces: predecessor.name })).status, 409);
  release();
  const result = await replacement;
  assert.equal(result.status, 200, JSON.stringify(result.body));
  current = await f.hub.thread(f.made.id);
  assert.equal(current.comparison_rounds[0].slots[0].children.at(-1).name, child.name);
  const work = current._report_lookup_work.find(item => item.session === child.name);
  assert.equal(work?.state, ordering === 'observation only' ? 'unresolved' : 'settled');
  const selected = current.comparison_rounds[0]._registrations || [];
  assert.equal(selected.length, ordering === 'observation only' ? 0 : 1);
  if (ordering === 'observation only') assert.notEqual(current.sessions.find(item => item.name === child.name).turn_ended, true);
  else assert.equal(selected[0].payload.report_text, completion['last-assistant-message']);
});
}

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');
const { setup, close, sharedSetup, thread, card, api, machinePost } = require('./helpers/app');
const { Hub } = require('../app/hub');

const shared = sharedSetup();

async function fixture(t, options = {}) {
  const hasOptions = options && Object.keys(options).length > 0;
  const ctx = hasOptions ? await setup(options) : await shared.setup();
  let head = 'a'.repeat(40), heads = [], intercept = null;
  const repo = await makeTemp('repair-plan-');
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test');
  const commitRows = async rows => {
    await fs.writeFile(path.join(repo, 'PLAN.md'), `status: verifying\n\n## Implementation Tasks\n\n| ID | Objective | Status |\n| --- | --- | --- |\n${rows.map(([id, status]) => `| ${id} | Repair ${id} | ${status} |`).join('\n')}\n`);
    git('add', 'PLAN.md'); git('commit', '-qm', 'Commit repair evidence');
    return git('rev-parse', 'HEAD');
  };
  await commitRows([['T1', 'pending']]);
  const repairCalls = [];
  let repairOverride = null;
  const proxy = http.createServer((req, res) => {
    if (intercept && intercept(req, res)) return;
    if (req.url === '/v1/comparisons/heads' && req.method === 'POST') {
      const chunks = []; req.on('data', x => chunks.push(x)); req.on('end', () => {
        heads.push(JSON.parse(Buffer.concat(chunks)));
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ revision: head }));
      }); return;
    }
    if (req.url === '/v1/comparison/repair-task' && req.method === 'POST') {
      const chunks = []; req.on('data', x => chunks.push(x)); req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks)); repairCalls.push(body);
        if (repairOverride) {
          const override = repairOverride; repairOverride = null;
          res.writeHead(override.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(override.body)); return;
        }
        const revision = git('rev-parse', 'HEAD'), plan = git('show', `${revision}:PLAN.md`);
        const match = plan.match(new RegExp(`^\\| ${body.task} \\|[^\\n]*\\| (pending|in_progress) \\|$`, 'm'));
        res.writeHead(match ? 200 : 409, { 'content-type': 'application/json' });
        res.end(JSON.stringify(match ? { head: revision, revision, status: 'verifying', task: body.task, task_status: match[1] } : { error: 'ineligible task' }));
      }); return;
    }
    const upstream = http.request({ host: '127.0.0.1', port: ctx.machine.port, method: req.method, path: req.url, headers: req.headers }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on('error', () => res.destroy()); req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => { if (hasOptions) await close(ctx); await new Promise(resolve => proxy.close(resolve)); });
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
  const made = await thread(ctx), lead = made.sessions[0].name;
  const approval = await card(ctx, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  const pressed = await api(ctx, `/threads/${made.id}/cards/${approval.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  const builder = await machinePost(ctx, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'builder' });
  assert.equal(builder.status, 200, JSON.stringify(builder.body));
  const name = builder.body.session.name;
  const progress = await card(ctx, made.id, name, { kind: 'progress', done: 0, total: 2, machines: ['hub'], choice_waiting: false, tasks: [{ id: 'T1', title: 'First', status: 'pending' }, { id: 'T2', title: 'Second', status: 'pending' }] });
  assert.equal(progress.status, 202, JSON.stringify(progress.body));
  return { ctx, made, lead, name, heads, repairCalls, commitRows, overrideRepair: value => { repairOverride = value; }, setHead: value => { head = value; }, setIntercept: value => { intercept = value; }, hub: new Hub({ stateDir: ctx.state }) };
}
const post = (f, data) => machinePost(f.ctx, '/machine/session', { calling_session: f.name, ...data });

test('committed repair task launches through HTTP with Verify pinned', async t => {
  const f = await fixture(t);
  const opened = await post(f, { action: 'verification-open', attempt: 'repair-open', pass: 1, slots: 1 });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const verifier = await post(f, { action: 'start', role: 'verifier', attempt_id: 'repair-verifier', verification_round: opened.body.round_id, verification_slot: 1 });
  assert.equal(verifier.status, 200, JSON.stringify(verifier.body));
  const pin = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
  assert.equal(pin.status, 202, JSON.stringify(pin.body));
  await f.commitRows([['T1', 'done'], ['T3', 'pending'], ['T4', 'blocked']]);
  const before = f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length;
  for (const task of ['T1', 'T2', 'T4']) {
    const attempt_id = `refused-${task}`;
    const lookups = f.repairCalls.length;
    const refused = await post(f, { action: 'start', role: 'worker', attempt_id, task });
    assert.equal(f.repairCalls.length, lookups + 1);
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal((await f.hub.thread(f.made.id)).sessions.some(s => s.attempt_id === attempt_id), false);
  }
  assert.equal(f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length, before);
  const request = { action: 'start', role: 'worker', attempt_id: 'repair-worker', task: 'T3' };
  f.ctx.machine.dropNextStart = 1;
  const lookups = f.repairCalls.length;
  assert.equal((await post(f, request)).status, 503);
  assert.equal(f.repairCalls.length, lookups + 1);
  const pending = (await f.hub.thread(f.made.id)).sessions.find(s => s.attempt_id === request.attempt_id);
  assert.equal(pending.comparison_report.task, 'T3');
  assert.match(pending.comparison_report.acceptance_id, /^[0-9a-f-]{36}$/);
  await f.commitRows([['T1', 'done'], ['T3', 'done'], ['T4', 'blocked']]);
  assert.equal((await post(f, { ...request, task: 'T1' })).status, 409);
  const worker = await post(f, request);
  assert.equal(worker.status, 200, JSON.stringify(worker.body));
  assert.equal(f.repairCalls.length, lookups + 1);
  assert.deepEqual(f.ctx.machine.sessions.get(worker.body.session.name).comparison_report, pending.comparison_report);
  assert.ok(f.repairCalls.some(call => call.task === 'T3'));
  assert.equal((await f.hub.thread(f.made.id)).pinned.progress.id, pin.body.id);
  assert.equal(f.ctx.machine.sessions.get(worker.body.session.name).comparison_report.task, 'T3');
  const revision = await f.commitRows([['T3', 'done']]);
  const accepted = await card(f.ctx, f.made.id, worker.body.session.name, {
    kind: 'result', task: 'T3', outcome: 'done', summary: 'Repair complete.', report: 'reports/T3.md', commit: revision,
    delivery_id: 'repair-result', comparison_result: { key: 'repair-key', id: 'repair-result', revision, report: { path: 'reports/T3.md' } },
  });
  assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
  const after = await f.hub.thread(f.made.id);
  assert.equal(after.pinned.progress.id, pin.body.id);
  const binding = after._comparison_results.find(result => result.id === 'repair-result').binding;
  assert.equal(binding.task, 'T3');
  assert.equal(binding.acceptance_id, pending.comparison_report.acceptance_id);
  assert.equal(binding.reporter, worker.body.session.name);
  assert.equal(binding.revision, revision);
  const updated = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 1, machines: ['hub'], choice_waiting: false });
  assert.equal(updated.status, 202, JSON.stringify(updated.body));
  const pinned = (await f.hub.thread(f.made.id)).pinned.progress;
  assert.equal(pinned.id, updated.body.id);
  assert.equal(pinned.fixed, 1);
  assert.equal(pinned.tasks, undefined);
});

test('HTTP repair evidence refusals and transient failures do not reserve workers', async t => {
  const f = await fixture(t);
  const pin = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
  assert.equal(pin.status, 202, JSON.stringify(pin.body));
  await f.commitRows([['T3', 'pending']]);
  const before = f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length;
  for (const [attempt, override, expected] of [
    ['missing-evidence', { status: 409, body: { error: 'missing plan' } }, 409],
    ['malformed-evidence', { status: 409, body: { error: 'malformed plan' } }, 409],
    ['temporary-evidence', { status: 503, body: { error: 'temporarily unavailable' } }, 503],
    ['malformed-response', { status: 200, body: { status: 'verifying' } }, 503],
  ]) {
    f.overrideRepair(override);
    const lookups = f.repairCalls.length;
    const result = await post(f, { action: 'start', role: 'worker', attempt_id: attempt, task: 'T3' });
    assert.equal(result.status, expected, JSON.stringify(result.body));
    assert.equal(f.repairCalls.length, lookups + 1);
    assert.equal((await f.hub.thread(f.made.id)).sessions.some(s => s.attempt_id === attempt), false);
  }
  assert.equal(f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length, before);
  const retryLookups = f.repairCalls.length;
  const retry = await post(f, { action: 'start', role: 'worker', attempt_id: 'temporary-evidence', task: 'T3' });
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(f.repairCalls.length, retryLookups + 1);
});

test('a saved verifying build starts without a current Build card', async t => {
  const f = await fixture(t);
  const pin = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
  assert.equal(pin.status, 202, JSON.stringify(pin.body));
  await f.commitRows([['T3', 'pending']]);
  const saved = await f.hub.thread(f.made.id);
  saved.cards = saved.cards.filter(c => !(c.kind === 'progress' && !c.stage));
  await f.hub.save(saved);
  const lookups = f.repairCalls.length;
  const result = await post(f, { action: 'start', role: 'worker', attempt_id: 'after-restart', task: 'T3' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(f.repairCalls.length, lookups + 1);
  assert.equal((await f.hub.thread(f.made.id)).pinned.progress.id, pin.body.id);
});

test('successor replacement requires matching predecessor provenance and retains checkout', async t => {
  const f = await fixture(t);
  const pin = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
  assert.equal(pin.status, 202, JSON.stringify(pin.body));
  await f.commitRows([['T3', 'pending'], ['T4', 'pending']]);
  const firstLookups = f.repairCalls.length;
  const first = await post(f, { action: 'start', role: 'worker', attempt_id: 'predecessor', task: 'T3' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(f.repairCalls.length, firstLookups + 1);
  const saved = await f.hub.thread(f.made.id);
  const old = saved.sessions.find(s => s.name === first.body.session.name);
  Object.assign(old, { live: false, status: 'stopped' }); delete old.machine;
  const original = structuredClone(old);
  const priorBuilder = saved.sessions.find(s => s.name === f.name);
  priorBuilder.live = false; priorBuilder.status = 'stopped';
  const successor = { ...structuredClone(priorBuilder), name: `${f.name}-successor`, attempt_id: 'successor', live: true, status: 'ready' };
  saved.sessions.push(successor);
  await f.hub.save(saved);
  Object.assign(f.ctx.machine.sessions.get(old.name), { running: false, status: 'stopped' });
  const send = (attempt_id, task = 'T3') => machinePost(f.ctx, '/machine/session', { calling_session: successor.name, action: 'start', role: 'worker', attempt_id, task, replaces: old.name });
  const count = () => f.ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions').length;
  const before = count();
  for (const [label, mutate] of [
    ['run', s => { s.local_run_id = 'wrong-run'; }],
    ['build', s => { s.comparison_build = { ...s.comparison_build, approval_id: 'wrong-approval' }; }],
    ['machine', s => { s.machine = 'other-machine'; }],
    ['task', s => { s.comparison_report.task = 'T4'; }],
  ]) {
    const state = await f.hub.thread(f.made.id);
    const index = state.sessions.findIndex(s => s.name === old.name);
    state.sessions[index] = structuredClone(original);
    mutate(state.sessions[index]);
    await f.hub.save(state);
    const result = await send(`wrong-${label}`);
    assert.equal(result.status, 409, `${label}: ${JSON.stringify(result.body)}`);
    assert.equal(count(), before);
    assert.equal((await f.hub.thread(f.made.id)).sessions.some(s => s.attempt_id === `wrong-${label}`), false);
  }
  const mismatch = await f.hub.thread(f.made.id);
  mismatch.sessions[mismatch.sessions.findIndex(s => s.name === old.name)] = structuredClone(original);
  mismatch.sessions.find(s => s.name === successor.name).comparison_build = { ...successor.comparison_build, approval_id: 'wrong-active-build' };
  await f.hub.save(mismatch);
  const wrongStarter = await send('wrong-active-starter');
  assert.equal(wrongStarter.status, 409, JSON.stringify(wrongStarter.body));
  assert.equal(count(), before);
  assert.equal((await f.hub.thread(f.made.id)).sessions.some(s => s.attempt_id === 'wrong-active-starter'), false);
  const restored = await f.hub.thread(f.made.id);
  restored.sessions[restored.sessions.findIndex(s => s.name === old.name)] = structuredClone(original);
  restored.sessions.find(s => s.name === successor.name).comparison_build = structuredClone(successor.comparison_build);
  await f.hub.save(restored);
  const restoredSaved = await f.hub.thread(f.made.id);
  const restoredWorker = restoredSaved.sessions.find(s => s.name === old.name);
  assert.equal(restoredWorker.machine, undefined);
  assert.equal(restoredWorker.local_run_id, original.local_run_id);
  assert.deepEqual(restoredWorker.comparison_build, original.comparison_build);
  assert.deepEqual(restoredWorker.comparison_report, original.comparison_report);
  assert.deepEqual(restoredSaved.sessions.find(s => s.name === successor.name).comparison_build, successor.comparison_build);
  const successorLookups = f.repairCalls.length;
  const result = await send('successor-worker');
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(f.repairCalls.length, successorLookups + 1);
  const launched = f.ctx.machine.sessions.get(result.body.session.name);
  assert.equal(launched.worktree, original.worktree);
  assert.equal(launched.comparison_report.task, 'T3');
  assert.notEqual(launched.comparison_report.acceptance_id, original.comparison_report.acceptance_id);
  const after = await f.hub.thread(f.made.id);
  assert.equal(after.sessions.find(s => s.name === result.body.session.name).started_by, successor.name);
  assert.equal(after.pinned.progress.id, pin.body.id);
  const revision = await f.commitRows([['T3', 'done']]);
  const accepted = await card(f.ctx, f.made.id, result.body.session.name, { kind: 'result', task: 'T3', outcome: 'done', summary: 'Replacement repair complete.', report: 'reports/T3.md', commit: revision, delivery_id: 'successor-result', comparison_result: { key: 'successor-key', id: 'successor-result', revision, report: { path: 'reports/T3.md' } } });
  assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
  const binding = (await f.hub.thread(f.made.id))._comparison_results.find(r => r.id === 'successor-result').binding;
  assert.equal(binding.task, 'T3');
  assert.equal(binding.reporter, result.body.session.name);
  assert.equal(binding.acceptance_id, launched.comparison_report.acceptance_id);
  assert.equal(binding.revision, revision);
});

test('Build quota reservations recheck committed Verify evidence before their first dispatch', async t => {
  const scratch = await makeTemp('repair-quota-');
  const flag = path.join(scratch, 'wait');
  const preload = path.join(scratch, 'quota.js');
  await fs.writeFile(preload, `const fs = require('node:fs');
const balancer = require(${JSON.stringify(require.resolve('../app/balancer'))});
const choose = balancer.choose;
balancer.choose = async function(hub, thread, role, tier, input) {
  if (role === 'worker' && fs.existsSync(${JSON.stringify(flag)})) return { wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'fixture quota' } };
  return choose.call(this, hub, thread, role, tier, input);
};`);
  const f = await fixture(t, { env: { NODE_OPTIONS: `--require=${preload}` } });
  await fs.writeFile(flag, 'wait');
  for (const [attempt_id, task] of [['eligible-wait', 'T1'], ['stale-wait', 'T2'], ['transient-wait', 'T1']]) {
    const result = await post(f, { action: 'start', role: 'worker', attempt_id, task });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.session.status, 'waiting');
  }
  const before = await f.hub.thread(f.made.id);
  const bindings = Object.fromEntries(before.sessions.filter(s => s.status === 'waiting').map(s => [s.attempt_id, s.comparison_report]));
  const pin = await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
  assert.equal(pin.status, 202, JSON.stringify(pin.body));
  await f.commitRows([['T1', 'pending'], ['T2', 'done']]);
  await fs.unlink(flag);
  const sessions = require('../app/sessions');
  f.overrideRepair({ status: 503, body: { error: 'temporary read failure' } });
  const firstLookups = f.repairCalls.length;
  await sessions.retryWaiting(f.hub);
  assert.equal(f.repairCalls.length, firstLookups + 3);
  let saved = await f.hub.thread(f.made.id);
  const eligible = saved.sessions.find(s => s.attempt_id === 'eligible-wait');
  assert.equal(eligible.status, 'waiting');
  assert.deepEqual(eligible.comparison_report, bindings['eligible-wait']);
  const secondLookups = f.repairCalls.length;
  await sessions.retryWaiting(f.hub);
  assert.equal(f.repairCalls.length, secondLookups + 1);
  saved = await f.hub.thread(f.made.id);
  const stopped = saved.sessions.find(s => s.attempt_id === 'stale-wait');
  assert.equal(stopped.status, 'stopped');
  for (const key of ['pending_start', 'waiting_until', 'waiting_reason', 'waiting_provider']) assert.equal(stopped[key], undefined, key);
  assert.equal(stopped._launch_failure.status, 409);
  assert.ok(stopped._launch_failure.message);
  assert.equal(stopped.error, stopped._launch_failure.message);
  for (const attempt of ['eligible-wait', 'transient-wait']) {
    const session = saved.sessions.find(s => s.attempt_id === attempt);
    assert.notEqual(session.status, 'waiting');
    assert.deepEqual(session.comparison_report, bindings[attempt]);
    assert.equal(f.ctx.machine.calls.filter(c => c.path === '/v1/sessions' && c.body.attempt_id === attempt).length, 1);
  }
  assert.equal(f.ctx.machine.calls.filter(c => c.path === '/v1/sessions' && c.body.attempt_id === 'stale-wait').length, 0);
  const replay = await post(f, { action: 'start', role: 'worker', attempt_id: 'stale-wait', task: 'T2' });
  assert.equal(replay.status, 409, JSON.stringify(replay.body));
  assert.equal(replay.body.detail, stopped._launch_failure.message);
  assert.equal(f.ctx.machine.calls.filter(c => c.path === '/v1/sessions' && c.body.attempt_id === 'stale-wait').length, 0);
  assert.equal(saved.pinned.progress.id, pin.body.id);
});

test('undispatched waits refuse stale ownership on replay', async t => {
  for (const kind of ['run', 'build', 'stopped-starter', 'starter-build']) {
    await t.test(kind, async t => {
      const scratch = await makeTemp('repair-stale-');
      const flag = path.join(scratch, 'wait');
      const preload = path.join(scratch, 'quota.js');
      await fs.writeFile(preload, `const fs = require('node:fs');
const balancer = require(${JSON.stringify(require.resolve('../app/balancer'))});
const choose = balancer.choose;
balancer.choose = async function(hub, thread, role, tier, input) {
  if (role === 'worker' && fs.existsSync(${JSON.stringify(flag)})) return { wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'fixture quota' } };
  return choose.call(this, hub, thread, role, tier, input);
};`);
      const f = await fixture(t, { env: { NODE_OPTIONS: `--require=${preload}` } });
      await fs.writeFile(flag, 'wait');
      const request = { action: 'start', role: 'worker', attempt_id: `wait-${kind}`, task: 'T1' };
      const waiting = await post(f, request);
      assert.equal(waiting.status, 200, JSON.stringify(waiting.body));
      assert.equal(waiting.body.session.status, 'waiting');
      await card(f.ctx, f.made.id, f.name, { kind: 'progress', stage: 'verify', phase: 'fixing', pass: 1, found: 1, fixed: 0, machines: ['hub'], choice_waiting: false });
      const state = await f.hub.thread(f.made.id);
      const starter = state.sessions.find(s => s.name === f.name);
      if (kind === 'run') state.local_run_id = 'stale-run';
      if (kind === 'build') state.comparison_build = { ...state.comparison_build, approval_id: 'stale-build' };
      if (kind === 'stopped-starter') Object.assign(starter, { live: false, status: 'stopped' });
      if (kind === 'starter-build') starter.comparison_build = { ...starter.comparison_build, approval_id: 'wrong-starter-build' };
      await f.hub.save(state);
      await fs.unlink(flag);
      await require('../app/sessions').retryWaiting(f.hub);
      const stopped = (await f.hub.thread(f.made.id)).sessions.find(s => s.attempt_id === request.attempt_id);
      assert.equal(stopped.status, 'stopped');
      for (const key of ['pending_start', 'waiting_until', 'waiting_reason', 'waiting_provider']) assert.equal(stopped[key], undefined, key);
      assert.equal(stopped._launch_failure.status, 409);
      assert.ok(stopped._launch_failure.message);
      assert.equal(stopped.error, stopped._launch_failure.message);
      const starts = () => f.ctx.machine.calls.filter(c => c.path === '/v1/sessions' && c.body.attempt_id === request.attempt_id).length;
      assert.equal(starts(), 0);
      const replay = await post(f, request);
      assert.equal(replay.status, kind === 'stopped-starter' ? 403 : 409, JSON.stringify(replay.body));
      if (kind !== 'stopped-starter') assert.equal(replay.body.detail, stopped._launch_failure.message);
      else assert.equal(replay.body.detail, 'launch caller changed or ended');
      assert.equal(starts(), 0);
    });
  }
});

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
  // A queued ready event may arrive after the stop acknowledgment.
  const late = await machinePost(ctx, '/machine/events', { thread_id: ctx.seeded.threadId,
    session: original.name, type: 'ready', pane_generation: original.pane_generation });
  assert.ok(late.status >= 200 && late.status < 300, JSON.stringify(late.body));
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

test('an overlapping start from another native caller instance cannot share the pending launch', async () => {
  const { admit } = require('../app/launch-admission');
  const { promise, resolve } = Promise.withResolvers();
  const hub = { withThread: (_id, run) => promise.then(run) };
  const start = nativeInstance => admit(hub, 'thread', { name: 'caller' }, {
    action: 'start', role: 'worker', attempt_id: 'same-attempt',
  }, { nativeInstance }, async () => 'original');
  const accepted = start('original');
  try {
    assert.throws(() => start('replacement'), { status: 409 });
    assert.throws(() => start(undefined), { status: 409 });
  } finally { resolve(); }
  assert.equal(await accepted, 'original');
});

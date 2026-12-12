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
  let head = 'a'.repeat(40), heads = [];
  const proxy = http.createServer((req, res) => {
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
  return { ctx, made, lead, name, heads, setHead: value => { head = value; }, hub: new Hub({ stateDir: ctx.state }) };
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

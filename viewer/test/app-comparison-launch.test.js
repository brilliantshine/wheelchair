'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const planning = require('../app/planning.js');
const { publicSession } = require('../app/sessions.js');

test('direct planning keeps a waiting build bound to its original approval', async () => {
  const first = { id: 'first', kind: 'approval', answered: true, answered_action: 'start-building', answered_at: '2026-01-01T00:00:00Z' };
  const thread = { cards: [first], sessions: [] };
  const press = await planning.assertBuild({}, thread);
  assert.deepEqual(press, { card: 'first', at: first.answered_at });
  thread.cards.push({ id: 'second', kind: 'approval', answered: true, answered_action: 'start-building', answered_at: '2026-01-02T00:00:00Z' });
  await assert.rejects(planning.assertBuild({}, thread, { waiting: { pending_start: { build_press: press } } }), /superseded/);
});

test('session projection removes private comparison bindings', () => {
  const session = publicSession({ name: 'worker', token: 'secret', comparison_build: { run_id: 'private' }, comparison_report: { task: 'private' } });
  assert.deepEqual(session, { name: 'worker' });
});

function recoveryFixture({ receipt, status = { version: 'a'.repeat(40), comparison_launch: 1 } }) {
  const binding = { run_id: 'run', approval_id: 'approval', mode: 'standalone' };
  const body = { thread_id: 'thread', role: 'sub-lead', name: 'wc-thread-sub-lead', attempt_id: 'attempt', token: 'private', comparison_build: binding, expected_version: 'b'.repeat(40) };
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const builder = { name: body.name, role: body.role, attempt_id: body.attempt_id, started_by: lead.name, live: false, status: 'failed', queue: [], local_run_id: 'run', unanswered_start: { body, first_message: false } };
  const thread = { id: 'thread', machine: 'machine', local_run_id: 'run', cards: [], sessions: [lead, builder] };
  const calls = [];
  const saves = [];
  const hub = { codeVersion: 'b'.repeat(40), threadBySession: async () => thread, save: async record => saves.push(structuredClone(record)), client: { startReceipt: async (machine, identity) => { calls.push({ kind: 'receipt', machine, identity }); return receipt; } }, call: async (machine, route, method, input) => { calls.push({ kind: 'call', route, method, input }); if (route === '/v1/status') return status; return { name: body.name, role: body.role, thread_id: body.thread_id, status: 'ready' }; } };
  const run = () => require('../app/sessions.js').sessionRequest(hub, { calling_session: 'lead', action: 'start', role: 'sub-lead', attempt_id: 'attempt' });
  return { body, binding, thread, builder, calls, saves, run };
}

test('a matching receipt is recovered before checking the machine version', async () => {
  const receipt = { status: 200, body: { state: 'started', thread_id: 'thread', role: 'sub-lead', name: 'wc-thread-sub-lead', attempt_id: 'attempt', comparison_build: { run_id: 'run', approval_id: 'approval', mode: 'standalone' }, session: { name: 'wc-thread-sub-lead', role: 'sub-lead', thread_id: 'thread', status: 'ready' } } };
  const f = recoveryFixture({ receipt });
  const result = await f.run();
  assert.equal(result.duplicate, true);
  assert.equal(result.session.name, f.body.name);
  assert.deepEqual(f.calls.map(call => call.kind), ['receipt']);
  assert.equal(f.builder.unanswered_start, undefined);
});

test('authoritative absence permits only a version-matched guarded retry', async () => {
  const f = recoveryFixture({ receipt: { status: 404, body: { error: 'start receipt not found' } }, status: { version: 'b'.repeat(40), comparison_launch: 1 } });
  await f.run();
  assert.deepEqual(f.calls.map(call => call.kind === 'receipt' ? call.kind : call.route), ['receipt', '/v1/status', '/v1/sessions']);
  const sent = f.calls.at(-1).input;
  assert.equal(sent.expected_version, 'b'.repeat(40));
  assert.deepEqual(sent.comparison_build, f.binding);
  assert.equal(sent.attempt_id, 'attempt');
  assert.deepEqual(f.saves[0].sessions[1].unanswered_start.body, sent);
  assert.equal(f.saves.at(-1).sessions[1].unanswered_start, undefined);
});

test('a split-quota comparison retry adopts the exact dispatch and keeps the logical attempt', async () => {
  const receipt = {
    status: 200,
    body: {
      state: 'started', thread_id: 'thread', role: 'sub-lead', name: 'wc-thread-sub-lead',
      attempt_id: 'physical-dispatch', comparison_build: { run_id: 'run', approval_id: 'approval', mode: 'standalone' },
      session: { name: 'wc-thread-sub-lead', role: 'sub-lead', thread_id: 'thread', status: 'ready' },
    },
  };
  const f = recoveryFixture({ receipt });
  Object.assign(f.body, { cli: 'agy', quota_pool: 'third-party', dispatch_attempt_id: 'physical-dispatch' });
  f.builder.unanswered_start.input = { role: 'sub-lead', attempt_id: 'attempt' };
  const result = await f.run();
  assert.equal(result.session.attempt_id, 'attempt');
  assert.equal(f.builder.unanswered_start, undefined);
  assert.deepEqual(f.calls.map(call => call.kind), ['receipt']);
});

test('an old or conflicting receipt keeps the identity pending', async () => {
  for (const [receipt, status] of [[{ status: 404, body: { error: 'start receipt not found' } }, { version: 'b'.repeat(40) }], [{ status: 409 }, { version: 'b'.repeat(40), comparison_launch: 1 }], [{ status: 404, body: { error: 'not found' } }, { version: 'b'.repeat(40), comparison_launch: 1 }]]) {
    const f = recoveryFixture({ receipt, status });
    await assert.rejects(f.run());
    assert.ok(f.builder.unanswered_start);
    assert.equal(f.calls.some(call => call.route === '/v1/sessions'), false);
  }
});

test('direct accepted press persists its exact supported comparison binding', async t => {
  const { setup, close, thread: createThread, card, api, machinePost } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const context = await setup();
  t.after(() => close(context));
  const made = await createThread(context);
  const lead = made.sessions[0].name;
  const posted = await card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202);
  const pressed = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  const saved = await new Hub({ stateDir: context.state }).thread(made.id);
  const started = await machinePost(context, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'direct' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const launched = context.machine.sessions.get(started.body.session.name);
  assert.deepEqual(launched.comparison_build, { run_id: saved.local_run_id, approval_id: posted.body.id, mode: 'comparison' });
  assert.equal(launched.expected_version, context.machine.status.version);
  const progress = await card(context, made.id, launched.name, { kind: 'progress', done: 0, total: 1, machines: ['hub'], choice_waiting: false, tasks: [{ id: 'T1', title: 'Task', status: 'pending' }] });
  assert.equal(progress.status, 202, JSON.stringify(progress.body));
  const worker = await machinePost(context, '/machine/session', { action: 'start', calling_session: launched.name, role: 'worker', attempt_id: 'worker', task: 'T1' });
  assert.equal(worker.status, 200, JSON.stringify(worker.body));
  assert.deepEqual(context.machine.sessions.get(worker.body.session.name).comparison_build, launched.comparison_build);
  const chat = await api(context, `/threads/${made.id}/chat?compact=1`);
  assert.equal(chat.status, 200);
  assert.doesNotMatch(JSON.stringify(chat.body), /_comparison_build|comparison_build|expected_version/);
  assert.deepEqual(saved.cards.find(item => item.id === posted.body.id)._comparison_build, { run_id: saved.local_run_id, approval_id: posted.body.id, mode: 'comparison' });
});

test('an accepted press from a legacy machine stays standalone after upgrade and lost acknowledgment', async t => {
  const { setup, close, thread: createThread, card, api, machinePost } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const context = await setup();
  t.after(() => close(context));
  delete context.machine.status.comparison_launch;
  const made = await createThread(context);
  const lead = made.sessions[0].name;
  const posted = await card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202);
  const pressed = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.body.queued, true, JSON.stringify(pressed.body));
  const hub = new Hub({ stateDir: context.state });
  const request = { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'legacy-press' };
  assert.equal((await machinePost(context, '/machine/session', request)).status, 409);
  const identity = { name: `wc-${made.id}-sub-lead`, role: 'sub-lead', thread_id: made.id, attempt_id: request.attempt_id, token: 'legacy-token' };
  assert.deepEqual(await hub.client.startReceipt('hub', identity), { status: 404, body: { error: 'not found' } });

  context.machine.status.comparison_launch = 1;
  context.machine.dropNextStart = 1;
  assert.equal((await machinePost(context, '/machine/session', request)).status, 503);
  const saved = await hub.thread(made.id);
  const pending = saved.sessions.find(item => item.role === 'sub-lead').unanswered_start;
  assert.deepEqual(pending.body.comparison_build, { run_id: saved.local_run_id, approval_id: posted.body.id, mode: 'standalone' });
  const posts = () => context.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions' && call.body.role === 'sub-lead');
  assert.equal(posts().length, 1);
  context.machine.status.version = 'a'.repeat(40);
  const recovered = await machinePost(context, '/machine/session', request);
  assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
  assert.equal(recovered.body.session.name, pending.body.name);
  assert.equal(recovered.body.session.ready, true);
  assert.equal(posts().length, 1);
  assert.ok(context.machine.calls.some(call => call.method === 'GET' && call.path.endsWith('/start-receipt')));
});

test('the upgraded machine double requires the saved private token for a legacy start', async t => {
  const { startMachine } = require('./helpers/app-machine.js');
  const { MachineClient } = require('../app/machine-client.js');
  const machine = await startMachine();
  t.after(() => machine.stop());
  const identity = { name: 'wc-thread-sub-lead', thread_id: 'thread', role: 'sub-lead', attempt_id: 'attempt', token: 'legacy-token' };
  const { attempt_id, ...legacy } = identity;
  machine.sessions.set(identity.name, { ...legacy, status: 'ready' });
  const client = new MachineClient({ machine: async () => machine });
  assert.equal((await client.startReceipt('hub', { ...identity, token: 'incorrect' })).status, 409);
  const receipt = await client.startReceipt('hub', identity);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.attempt_id, attempt_id);
  assert.equal(receipt.body.session.token, undefined);
  assert.equal(receipt.body.session.status, 'ready');
});

test('start-building reuses ready-check status and never downgrades to standalone on a status failure', async t => {
  const { setup, close, thread: createThread, card, api, machinePost } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const context = await setup();
  t.after(() => close(context));
  const made = await createThread(context);
  const lead = made.sessions[0].name;
  const posted = await card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202);

  // If /v1/status fails during the press, the card stays unanswered with service down rather than
  // silently stamping mode: 'standalone'.
  context.machine.statusOverride = { status: 503, body: { error: 'status changed during probe' } };
  const unavailable = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(unavailable.status, 202, JSON.stringify(unavailable.body));
  assert.equal(unavailable.body.queued, false);
  assert.deepEqual(unavailable.body.ready, { ok: false, missing: ['hub: service down'] });
  const hub = new Hub({ stateDir: context.state });
  const unpressed = (await hub.thread(made.id)).cards.find(item => item.id === posted.body.id);
  assert.equal(unpressed.answered, false);
  assert.equal(unpressed._comparison_build, undefined);

  // Once /v1/status recovers, a single probe serves both readiness and build mode; a second call
  // would fail if press() still probed /v1/status twice.
  let statusCalls = 0;
  context.machine.statusOverride = () => (++statusCalls === 1 ? null : { status: 503, body: { error: 'unexpected second status probe' } });
  const rechecked = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'recheck' } });
  assert.equal(rechecked.status, 202);
  assert.equal(rechecked.body.ready.ok, true);
  statusCalls = 0;
  const pressed = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  assert.equal(pressed.body.queued, true);
  assert.equal(statusCalls, 1);
  const saved = await hub.thread(made.id);
  assert.deepEqual(saved.cards.find(item => item.id === posted.body.id)._comparison_build, {
    run_id: saved.local_run_id, approval_id: posted.body.id, mode: 'comparison',
  });

  // A transient /v1/status failure during builder launch returns 503 instead of a terminal 409.
  context.machine.statusOverride = { status: 503, body: { error: 'status changed during probe' } };
  const blocked = await machinePost(context, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'status-outage' });
  assert.equal(blocked.status, 503, JSON.stringify(blocked.body));
  assert.match(blocked.body.detail || blocked.body.error, /status unavailable/i);

  // Once /v1/status recovers, the same attempt launches under the persisted comparison binding.
  context.machine.statusOverride = null;
  const started = await machinePost(context, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'status-outage' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.deepEqual(context.machine.sessions.get(started.body.session.name).comparison_build, {
    run_id: saved.local_run_id, approval_id: posted.body.id, mode: 'comparison',
  });
});

test('a build in round 2 does not inherit round 1\'s standalone mode or its check', async t => {
  const { setup, close, thread: createThread, card, api, machinePost } = require('./helpers/app.js');
  const { finishedRound } = require('./helpers/finished-round.js');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const context = await setup();
  t.after(() => close(context));
  context.machine.status.comparison_launch = 1;
  const made = await createThread(context);
  const lead = made.sessions[0].name;
  const file = path.join(context.state, 'threads', `${made.id}.json`);
  const saved = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  // Round 1's cards and helpers: one standalone builder, and one from before runs had an id.
  const record = await saved();
  const old = finishedRound();
  const at = Date.now() - 60_000;
  const helpers = old.sessions.filter(s => s.role !== 'lead').map(s => ({ ...s, name: `wc-${made.id}-old-${s.name}`, started_by: lead, launch_confirmed: true, created_at: new Date(at - 60_000).toISOString() }));
  const standalone = { ...helpers.find(s => s.role === 'sub-lead'), name: `wc-${made.id}-old-standalone`, local_run_id: 'run-1', comparison_build: { run_id: 'run-1', approval_id: 'approval', mode: 'standalone' } };
  record.sessions.push(...helpers, standalone);
  record.cards = old.cards.map(c => ({ ...c, session: c.session === 'lead' ? lead : c.session }));
  record.rounds = old.rounds;
  record.round = { ...old.round, started_at: new Date(at).toISOString() };
  await fs.writeFile(file, JSON.stringify(record));

  const request = body => machinePost(context, '/machine/session', { calling_session: lead, ...body });
  const listed = await request({ action: 'list' });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal(listed.body.post_verify, null);

  const posted = await card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202, JSON.stringify(posted.body));
  const pressed = await api(context, `/threads/${made.id}/cards/${posted.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.body.queued, true, JSON.stringify(pressed.body));
  const started = await request({ action: 'start', role: 'sub-lead', attempt_id: 'round-2-build', brief: 'Build' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const after = await saved();
  assert.deepEqual(after.sessions.find(s => s.name === started.body.session.name).comparison_build,
    { run_id: after.local_run_id, approval_id: posted.body.id, mode: 'comparison' });
});

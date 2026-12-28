'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const { helpers } = require('../app/agents.js');
const routes = require('../app/routes.js');
const { api, close, setup, thread: makeThread } = require('./helpers/app.js');

const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const iso = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();
const lead = { name: 'lead', role: 'lead', live: true, turn_ended: true, created_at: iso(100) };
const child = (name, extra = {}) => ({ name, role: 'worker', started_by: 'lead', live: true, turn_ended: false, created_at: iso(90), turn_started_at: iso(30), title: `Task ${name}`, ...extra });
const card = (session, reason, extra = {}) => ({ id: `${reason}-${session}`, kind: 'needs', system: true, session, reason, title: { permission_prompt: 'Permission needed', startup_stuck: 'Session stuck at startup', quiet_agent: 'An agent stopped without reporting' }[reason], answered: false, ...extra });
const fixture = (sessions, cards = [], extra = {}) => ({ id: 't', title: 'Feature', project: '/src/p', sessions: [lead, ...sessions], cards, ...extra });
const names = (thread) => helpers(thread, NOW).helpers.map((h) => h.name);
const one = (thread, name) => helpers(thread, NOW).helpers.find((h) => h.name === name);

test('roster evidence covers idle and terminal launches and expires or rejects mismatched identity', () => {
  const activity = require('../app/native-activity');
  for (const transport of ['native', 'terminal']) {
    const hub = {}, s = child('helper', { transport, turn_ended: true, session_instance: 'instance', pane_generation: 3 });
    const thread = fixture([s], [], { machine: 'machine' });
    const row = { name: s.name, thread_id: thread.id, session_instance: 'instance', pane_generation: 3, running: true, activity_at: NOW - 400000, progress_at: NOW - 500000 };
    activity.remember(hub, thread, s, row, NOW);
    assert.equal(activity.evidence(hub, thread, s, NOW + 44999).activity_at, row.activity_at);
    assert.equal(activity.evidence(hub, thread, { ...s, session_instance: 'new-instance' }, NOW), null);
    assert.equal(activity.evidence(hub, thread, { ...s, pane_generation: 4 }, NOW), null);
    assert.equal(activity.evidence(hub, thread, s, NOW + 45000), null);
    for (const mismatch of [{ session_instance: 'other' }, { pane_generation: 4 }, { thread_id: 'other' }, { name: 'other' }]) {
      activity.remember(hub, thread, s, { ...row, ...mismatch }, NOW);
      assert.equal(activity.evidence(hub, thread, s, NOW), null);
    }
    activity.remember(hub, thread, s, { ...row, activity_at: 'invalid' }, NOW);
    assert.equal(activity.evidence(hub, thread, s, NOW).activity_at, undefined);
  }
});

test('selection leaves out leads, internal subagents, finished, stopped and idle sessions', () => {
  const thread = fixture([
    child('working'), child('done', { finished: true }), child('stopped', { live: false, ended_at: iso(5) }),
    child('idle', { turn_ended: true, quiet_stage: 0 }),
    child('host', { internal_agents: [{ key: 'k', label: 'Inner', started_at: iso(2) }] }),
  ]);
  thread.sessions.unshift({ name: 'old-lead', role: 'lead', live: true, turn_ended: false, created_at: iso(200) });
  thread.lead_succession = [{ to: 'lead', at: iso(100) }];
  assert.deepEqual(names(thread), ['host', 'working']);
  assert.ok(!JSON.stringify(helpers(thread, NOW)).includes('Inner'));
});

test('working, not started and waiting on its own child are shown; waiting on its starter is not', () => {
  const thread = fixture([
    child('working'), child('booting', { status: 'starting', live: true, turn_started_at: undefined }),
    child('sub', { role: 'sub-lead', turn_ended: true, turn_started_at: iso(60) }),
    child('under', { started_by: 'sub', turn_started_at: iso(20) }),
    child('asker', { turn_ended: true, turn_started_at: iso(10), quiet_stage: 1, turn_ended_at: iso(9) }),
  ], [{ kind: 'message', session: 'asker', to: 'lead', asks: true }]);
  const result = Object.fromEntries(helpers(thread, NOW).helpers.map((h) => [h.name, h]));
  assert.deepEqual(Object.keys(result).sort(), ['booting', 'sub', 'under', 'working']);
  assert.equal(result.sub.state, 'waiting'); assert.equal(result.working.state, 'working'); assert.equal(result.booting.state, 'not-started');
  assert.equal(result.asker, undefined, 'waiting on its starter is excluded even though quiet_stage is 1');
});

test('an idle helper that owes a report shows as Quiet with whole minutes', () => {
  const thread = fixture([child('quiet', { turn_ended: true, quiet_stage: 1, turn_ended_at: iso(7) })]);
  thread.sessions[1].turn_ended_at = new Date(NOW - 7 * 60000 - 59000).toISOString();
  const row = one(thread, 'quiet');
  assert.equal(row.state, 'idle'); assert.deepEqual(row.stuck, { reason: 'Quiet 7m' });
  const fallback = fixture([child('q2', { turn_ended: true, quiet_stage: 2, created_at: iso(12) })]);
  assert.deepEqual(one(fallback, 'q2').stuck, { reason: 'Quiet 12m' });
});

test('a permission card names the reason only when open and app-posted, and old stuck-agent cards never do', () => {
  const quiet = child('h', { turn_ended: true, quiet_stage: 3, turn_ended_at: iso(15) });
  assert.equal(one(fixture([quiet], [card('h', 'quiet_agent')]), 'h').stuck.reason, 'Quiet 15m');
  assert.equal(one(fixture([quiet], [card('h', 'startup_stuck')]), 'h').stuck.reason, 'Quiet 15m');
  assert.equal(one(fixture([quiet], [card('h', 'permission_prompt'), card('h', 'quiet_agent')]), 'h').stuck.reason, 'Permission needed');
  assert.equal(one(fixture([child('w')], [card('w', 'permission_prompt')]), 'w').stuck.reason, 'Permission needed');
  assert.deepEqual(one(fixture([quiet], [card('h', 'permission_prompt', { answered: true })]), 'h').stuck, { reason: 'Quiet 15m' });
  assert.deepEqual(one(fixture([quiet], [card('h', 'permission_prompt', { retracted_at: iso(1) })]), 'h').stuck, { reason: 'Quiet 15m' });
  assert.deepEqual(one(fixture([quiet], [card('h', 'permission_prompt', { system: false })]), 'h').stuck, { reason: 'Quiet 15m' });
  assert.deepEqual(one(fixture([quiet], [card('other', 'permission_prompt')]), 'h').stuck, { reason: 'Quiet 15m' });
  const other = { kind: 'needs', system: true, session: 'w', title: 'Other app notice', answered: false };
  assert.deepEqual(one(fixture([child('w')], [other]), 'w').stuck, { reason: other.title });
});

test('a quiet session starting a new turn, or an open quiet card while it works, is not stuck', () => {
  const working = child('w', { turn_ended: false, quiet_stage: 1, turn_ended_at: iso(20) });
  assert.equal(one(fixture([working]), 'w').stuck, null);
  assert.equal(one(fixture([{ ...working, quiet_stage: 3 }], [card('w', 'quiet_agent')]), 'w').stuck, null);
  const ended = { ...working, turn_ended: true };
  assert.equal(one(fixture([ended]), 'w').stuck.reason, 'Quiet 20m');
});

test('a helper whose question is with the user is not stuck; answering brings the flag back after the interval', () => {
  const ask = (extra) => fixture([child('h', { turn_ended: true, quiet_stage: 3, turn_ended_at: iso(20) })], [
    { id: 'm', kind: 'message', session: 'h', to: 'lead', asks: true },
    { id: 'q', kind: 'question', session: 'lead', passes_on: 'm', ...extra },
    { id: 'hold', kind: 'message', session: 'lead', to: 'h', asks: false }, card('h', 'quiet_agent'),
  ]);
  const row = (thread) => helpers(thread, NOW, { quietEscalateMs: 600000 }).helpers.find((h) => h.name === 'h');
  assert.equal(row(ask({})), undefined);
  assert.equal(row(ask({ answered: true, answered_at: iso(5) })), undefined);
  assert.equal(row(ask({ answered: true, answered_at: iso(11) })).stuck.reason, 'Quiet 20m');
});

test('a sub-lead at quiet stage 1 waiting on its workers is not stuck', () => {
  const thread = fixture([
    child('sub', { role: 'sub-lead', turn_ended: true, quiet_stage: 1, turn_ended_at: iso(20) }),
    child('under', { started_by: 'sub', owes_reply: true }),
  ], [card('sub', 'quiet_agent')]);
  assert.equal(one(thread, 'sub').state, 'waiting'); assert.equal(one(thread, 'sub').stuck, null);
});

test('a sub-lead whose live worker ended its turn awaiting the sub-lead answer shows as quiet; the worker is not listed', () => {
  const thread = fixture([
    child('sub', { role: 'sub-lead', turn_ended: true, quiet_stage: 1, turn_ended_at: iso(20) }),
    child('asker', { started_by: 'sub', turn_ended: true, quiet_stage: 1, turn_ended_at: iso(9) }),
  ], [{ kind: 'message', session: 'asker', to: 'sub', asks: true }, card('sub', 'quiet_agent')]);
  const result = Object.fromEntries(helpers(thread, NOW).helpers.map((h) => [h.name, h]));
  assert.equal(result.sub.state, 'waiting');
  assert.deepEqual(result.sub.stuck, { reason: 'Quiet 20m' });
  assert.equal(result.asker, undefined, 'waiting on its starter is excluded');
});

test('a start held for an account shows Waiting for an account and is not stuck', () => {
  const thread = fixture([child('held', { status: 'waiting', turn_ended: true, quiet_stage: 1, turn_ended_at: iso(30), turn_started_at: undefined })], [card('held', 'startup_stuck')]);
  const row = one(thread, 'held');
  assert.equal(row.state, 'not-started'); assert.equal(row.step, 'Waiting for an account'); assert.equal(row.stuck, null);
});

test('a held start problem shows its reason without becoming stuck', () => {
  const thread = fixture([child('held', { status: 'waiting', waiting_kind: 'start_problem', waiting_reason: 'Waiting: Codex is too old.', turn_ended: true, quiet_stage: 1, turn_started_at: undefined })], [card('held', 'startup_stuck')]);
  const row = one(thread, 'held');
  assert.equal(row.step, 'Waiting: Codex is too old.');
  assert.equal(row.waiting_kind, 'start_problem');
  assert.equal(row.stuck, null);
  const confirming = child('confirming', { status: 'waiting', waiting_kind: 'start_problem', waiting_reason: 'blocked', unanswered_start: { body: {} }, turn_started_at: undefined });
  const confirmation = one(fixture([confirming]), 'confirming');
  assert.equal(confirmation.step, 'Waiting for launch confirmation');
  assert.equal(Object.hasOwn(confirmation, 'waiting_kind'), false);
  const account = one(fixture([child('account', { status: 'waiting' })]), 'account');
  assert.equal(account.step, 'Waiting for an account');
  assert.deepEqual(Object.keys(account), ['name', 'title', 'role', 'state', 'step', 'since', 'stuck']);
});

test('archived threads, including package coordinators, return nothing', () => {
  assert.deepEqual(helpers(fixture([child('w')], [], { archived: true }), NOW), { helpers: [] });
  assert.deepEqual(helpers(fixture([child('w')], [], { archived: true, package: { items: [] } }), NOW), { helpers: [] });
  assert.deepEqual(helpers(fixture([child('w')]), NOW).helpers.map((h) => h.name), ['w']);
});

test('rows are ordered by start time and carry exactly the public fields', () => {
  const thread = fixture([
    child('late', { turn_started_at: iso(5) }), child('early', { turn_started_at: iso(50), token: 'secret', brief: 'secret brief' }),
    child('fresh', { turn_started_at: undefined, created_at: iso(20), status: 'starting' }),
  ], [card('early', 'permission_prompt')]);
  const rows = helpers(thread, NOW).helpers;
  assert.deepEqual(rows.map((r) => r.name), ['early', 'fresh', 'late']);
  assert.deepEqual(Object.keys(rows[0]), ['name', 'title', 'role', 'state', 'step', 'since', 'stuck']);
  assert.equal(rows[0].title, 'Task early'); assert.equal(rows[0].since, iso(50)); assert.equal(rows[0].step, 'Thinking');
  assert.equal(rows[1].since, iso(20));
  assert.ok(!JSON.stringify(rows).includes('secret'));
  const stepping = child('s', { steps: [{ id: 'a', kind: 'shell', label: 'Running tests', started_at: iso(1) }] });
  assert.equal(one(fixture([stepping]), 's').step, 'Running tests');
});

test('a working helper from the retired lead appears exactly once next to the current lead', () => {
  const retired = { name: 'old', role: 'lead', live: false, turn_ended: true, created_at: iso(300), superseded_at: iso(100) };
  const thread = fixture([retired, child('old-helper', { started_by: 'old' }), child('new-helper')]);
  thread.lead_succession = [{ to: 'lead', from: 'old', at: iso(100) }];
  assert.deepEqual(names(thread).sort(), ['new-helper', 'old-helper']);
});

test('the route returns the selection through the thread guard and refuses unknown threads', async () => {
  const live = fixture([child('w')]); live.id = 'abc';
  const hub = { threadSnapshot: async (id) => { if (id !== 'abc') throw Object.assign(new Error('thread not found'), { status: 404 }); return live; } };
  const call = async (id) => {
    const out = {}; const response = { writeHead: (status, headers) => { out.status = status; out.headers = headers; }, end: (body) => { out.body = body; }, getHeader: () => undefined };
    try { await routes.handle(hub, { method: 'GET', headers: {} }, response, new URL(`http://x/wheelchair/api/threads/${id}/helpers`), false); } catch (error) { out.error = error; }
    return out;
  };
  const ok = await call('abc');
  assert.equal(ok.status, 200); assert.equal(JSON.parse(ok.body).helpers[0].name, 'w'); assert.equal(ok.headers['cache-control'], 'no-store');
  const missing = await call('nope');
  assert.equal(missing.status, undefined); assert.equal(missing.error.status, 404);
});

test('over the server: browser token succeeds, no credentials is refused, the machine secret matches the chat route, unknown thread is 404', async () => {
  const context = await setup();
  try {
    const made = await makeThread(context);
    const good = await api(context, `/threads/${made.id}/helpers`);
    assert.equal(good.status, 200); assert.deepEqual(Object.keys(good.body), ['helpers']); assert.ok(Array.isArray(good.body.helpers));
    assert.equal((await api(context, '/threads/does-not-exist/helpers')).status, 404);
    const anonymous = await fetch(`${context.server.url}/api/threads/${made.id}/helpers`);
    assert.equal(anonymous.status, 401); await anonymous.text();
    const machine = await api(context, `/threads/${made.id}/helpers`, { secret: context.machine.secret });
    const machineChat = await api(context, `/threads/${made.id}/chat`, { secret: context.machine.secret });
    assert.equal(machine.status, machineChat.status, 'the machine secret is treated as on the other thread routes');
    const chatAnonymous = await fetch(`${context.server.url}/api/threads/${made.id}/chat`);
    assert.equal(chatAnonymous.status, anonymous.status); await chatAnonymous.text();
  } finally { await close(context); }
});

test('native activity follows the exact session and turn, with only counters in both status views', () => {
  const hub = {}, now = Date.now();
  const s = child('builder', { transport: 'native', session_instance: 'instance', pane_generation: 2,
    turn_started_at: new Date(now - 90000).toISOString() });
  const thread = fixture([s]);
  const activity = require('../app/native-activity');
  const remote = { ...s, thread_id: thread.id, running: true, native_activity: { kind: 'shell',
    started: now - 82000, updated: now - 3000, bytes: 42, command: 'private-value',
    progress: { unit: 'tests', done: 4, total: 8 } } };
  activity.remember(hub, thread, s, remote, now);
  const step = helpers(thread, now, hub).helpers[0].step;
  assert.match(step, /^4\/8 tests · 1m 2\ds · last output/);
  assert.ok(!step.includes('private-value'));
  const tree = require('../app/agents').buildAgents([thread], {}, [], { hub });
  assert.equal(tree[0].children[0].activity.current.kind, 'shell');
  const compact = require('../app/polling').projectThread(thread);
  const projected = require('../app/agents').buildAgents([compact], {}, [], { hub });
  assert.equal(projected[0].children[0].activity.current.kind, 'shell');
  delete remote.native_activity.progress;
  remote.native_activity.bytes = 0;
  remote.native_activity.updated = remote.native_activity.started;
  activity.remember(hub, thread, s, remote, now);
  assert.match(helpers(thread, now, hub).helpers[0].step, /^Running command .*no output yet$/);
  assert.equal(activity.current(hub, thread, s, now + 60000), null);
  assert.equal(activity.current(hub, thread, { ...s, turn_started_at: new Date(now).toISOString() }), null);
  activity.remember(hub, thread, s, { ...remote, native_activity: undefined }, now);
  assert.match(helpers(thread, now, hub).helpers[0].step, /^Turn open · /);
  activity.remember(hub, thread, s, { ...remote, session_instance: 'old' }, now);
  assert.equal(activity.current(hub, thread, s), null);
});

test('an unanswered launch is distinct from a provider wait and keeps the request private', () => {
  const session = child('held', { status: 'waiting', unanswered_start: { body: { token: 'private' } }, turn_started_at: undefined });
  const row = one(fixture([session]), 'held');
  assert.equal(row.step, 'Waiting for launch confirmation');
  assert.ok(!JSON.stringify(row).includes('private'));
  session.waiting_provider = 'gemini';
  assert.equal(one(fixture([session]), 'held').step, 'Waiting for an account');
});

test('a live worker running a follow-up turn after a blocked result appears in helpers with its live native step', () => {
  const hub = {}, now = Date.now();
  const blockedAt = new Date(now - 20 * 60_000).toISOString();
  const followAt = new Date(now - 10 * 60_000).toISOString();
  const s = child('worker-5', {
    finished: true,
    turn_ended: false,
    turn_started_at: followAt,
    transport: 'native',
    session_instance: 'inst-h5',
    pane_generation: 1,
  });
  const thread = fixture([s], [{ kind: 'result', session: 'worker-5', outcome: 'blocked', created_at: blockedAt }]);
  const activity = require('../app/native-activity');
  activity.remember(hub, thread, s, {
    ...s, thread_id: thread.id, running: true,
    native_activity: { kind: 'shell', started: now - 8 * 60_000, updated: now - 2_000, bytes: 128 },
  }, now);
  const row = helpers(thread, now, hub).helpers.find(h => h.name === 'worker-5');
  assert.ok(row, 'worker-5 should appear in helpers while running its follow-up turn');
  assert.equal(row.state, 'working');
  assert.match(row.step, /^Running command · /);
});

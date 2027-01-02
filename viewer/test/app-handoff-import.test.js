'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { importHandoff } = require('../app/handoff-import.js');
const file = { format: 'wheelchair-handoff', version: 1, exported_at: '2026-01-01T00:00:00Z', thread: { id: '0123456789ab', title: 'Title', slug: 'title' }, repository: 'github.com/a/b', branch: 'wc/0123456789ab', head: 'a'.repeat(40), stage: 'approved', history: [] };
function fixture(thread, inspect = {}) {
  const calls = [];
  const hub = { state: { machine: async () => {}, addProject: async () => {} }, call: async () => ({ checked: { ok: true, path: '/project' } }), withThread: async (_, fn) => fn(), thread: async () => { if (!thread) { const e = new Error(); e.status = 404; throw e; } return thread; }, client: { handoff: async (machine, body) => { calls.push({ machine, ...body }); return { repository: 'github.com/a/b', remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'same', ...inspect }; } } };
  return { hub, calls };
}
test('validates input before inspecting and reports invalid JSON', async () => {
  const { hub, calls } = fixture();
  await assert.rejects(importHandoff(hub, Buffer.from('{'), 'hub', '/project'), { status: 422 });
  assert.equal(calls.length, 0);
});
test('opens an existing thread on its own machine and project', async () => {
  const { hub, calls } = fixture({ id: file.thread.id, machine: 'other', project: '/else' });
  const result = await importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project');
  assert.equal(result.outcome, 'opened'); assert.match(result.note, /^This thread lives on other, \/else/); assert.equal(calls[0].machine, 'other');
});
test('rejects a mismatched repository and missing branch', async () => {
  for (const inspect of [{ repository: 'github.com/a/c' }, { remote_has_branch: false }]) {
    const { hub } = fixture(null, inspect);
    await assert.rejects(importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project'));
  }
});

test('saved undo opens without inspecting or running it', async () => {
  const thread = { id: file.thread.id, machine: 'hub', project: '/project', handoff_op: { kind: 'undo' } };
  const { hub, calls } = fixture(thread);
  const result = await importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project');
  assert.match(result.note, /undo.*didn't finish/); assert.equal(thread.handoff_op.kind, 'undo'); assert.equal(calls.length, 0);
});
test('checks the file stage at the exported head', async () => {
  for (const [stage, inspect] of [['approved', { plan_status: 'planning' }], ['idea-confirmed', { idea_status: 'confirmed', map_committed: false, plan_status: null }]]) {
    const { hub } = fixture(null, inspect);
    await assert.rejects(importHandoff(hub, Buffer.from(JSON.stringify({ ...file, stage })), 'hub', '/project'), { status: 422 });
  }
});
test('opens older and diverged files without changing the thread', async () => {
  for (const [relation, text] of [['behind', /older/], ['diverged', /separately/]]) {
    const thread = { id: file.thread.id, machine: 'hub', project: '/project' };
    const { hub } = fixture(thread, { relation });
    const result = await importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project');
    assert.equal(result.outcome, 'opened'); assert.match(result.note, text);
  }
});
test('refuses advancing a busy thread', async () => {
  const thread = { id: file.thread.id, machine: 'hub', project: '/project', sessions: [{ role: 'worker', live: true }] };
  const { hub } = fixture(thread, { relation: 'ahead' });
  await assert.rejects(importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project'), { status: 409, message: 'The thread here is busy' });
});
test('refuses an advanced remote tip', async () => {
  const thread = { id: file.thread.id, machine: 'hub', project: '/project' };
  const { hub } = fixture(thread, { relation: 'ahead', remote_tip: 'b'.repeat(40), picked_up_at: 'today' });
  await assert.rejects(importHandoff(hub, Buffer.from(JSON.stringify(file)), 'hub', '/project'), { status: 409, message: /picked up elsewhere on today/ });
});

// A typed double of the machine's Archive identity contract on the handoff actions: which actions take which of the three
// identity fields, their value shapes, and the exact fence they must name.
const WIRE = ['archive_operation_id', 'archive_incarnation', 'next_incarnation'];
const ACCEPTS = { 'reopen-check': [3], 'claim-commit': [0, 3], 'claim-push': [0, 3], reopen: [0, 3], 'fast-forward': [0, 2], 'set-branch': [0, 2] };
function typedWire(input, fence) {
  const refuse = (message, status) => { throw Object.assign(new Error(message), { status }); };
  const given = WIRE.filter((key) => input[key] !== undefined);
  if (!(ACCEPTS[input.action] || [0]).includes(given.length) || !WIRE.slice(0, given.length).every((key) => given.includes(key))
    || given.some((key) => typeof input[key] !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input[key]))) refuse(`invalid archive identity for ${input.action}`, 422);
  if (given.length && (!fence || fence.operation_id !== input.archive_operation_id || fence.incarnation !== input.archive_incarnation)) refuse('no archive fence matches this identity', 409);
}
async function operationFixture(overrides = {}) {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-import-') });
  await hub.state.init();
  hub.client.call = require('./helpers/handoff-plan.js').call();
  hub.state.machine = async () => ({});
  hub.call = async () => ({ checked: { ok: true, path: '/project' } });
  const calls = [], sha = 'b'.repeat(40);
  let restarts = 0;
  hub.restartLead = async () => { restarts++; await hub.withThread(file.thread.id, async () => assert.equal((await hub.thread(file.thread.id)).handoff_op, undefined)); };
  hub.client.handoff = async (_, input) => {
    calls.push(input); typedWire(input, (await hub.thread(file.thread.id).catch(() => null))?._archive_operation);
    const standard = { inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'same', worktree_exists: false }, known: { known: false, local_branch: false, checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, 'fast-forward': { result: 'ok' }, 'reopen-check': { ok: true }, reopen: { result: 'ok' }, status: { branch: file.branch, dirty: false } };
    const reply = overrides[input.action] ?? standard[input.action];
    return typeof reply === 'function' ? reply(input) : reply;
  };
  return { hub, calls, get restarts() { return restarts; }, sha };
}
const bytes = () => Buffer.from(JSON.stringify(file));

test('Create claims in order, persists history, and restarts outside the lock', async () => {
  const f = await operationFixture();
  file.history = [{ at: '2026-01-01T00:00:00Z', who: 'lead', kind: 'message', text: 'history' }];
  try {
    const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
    assert.equal(result.outcome, 'created');
    const thread = await f.hub.thread(file.thread.id);
    assert.deepEqual(thread.imported.history, file.history); assert.equal(f.restarts, 1);
    assert.ok(f.calls.findIndex((c) => c.action === 'claim-commit') < f.calls.findIndex((c) => c.action === 'claim-push'));
  } finally { file.history = []; }
});

test('imports of one ID serialize into Create then Open', async () => {
  const f = await operationFixture();
  const results = await Promise.all([importHandoff(f.hub, bytes(), 'hub', '/project'), importHandoff(f.hub, bytes(), 'hub', '/project')]);
  assert.deepEqual(results.map((r) => r.outcome).sort(), ['created', 'opened']);
  assert.equal(f.calls.filter((c) => c.action === 'claim-commit').length, 1);
});

test('Create refuses occupied machine, checked out and divergent branches', async () => {
  for (const [known, message] of [
    [{ known: true }, /another wheelchair app/],
    [{ known: false, checked_out: ['/else'] }, /checked out in \/else/],
    [{ known: false, checked_out: [], local_branch: true, local_ancestor: false }, /differs from the file/],
  ]) {
    const f = await operationFixture({ known });
    await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status: 409, message });
    await assert.rejects(f.hub.thread(file.thread.id), { status: 404 });
  }
});

test('moved claim abandons the Create record', async () => {
  const f = await operationFixture({ 'claim-push': { result: 'moved', remote_tip: 'c'.repeat(40), picked_up_at: 'today' } });
  await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status: 409, message: /picked up elsewhere/ });
  await assert.rejects(f.hub.thread(file.thread.id), { status: 404 });
});

test('saved Create and Advance validate first and resume without the route inspection', async () => {
  const ops = require('../app/handoff-ops.js');
  for (const kind of ['create', 'advance']) {
    const f = await operationFixture();
    const op = ops.operation(kind, file.head, file); op.claim_landed = true; op.claim_sha = f.sha;
    await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {}, handoff_op: op });
    await assert.rejects(importHandoff(f.hub, Buffer.from('{'), 'hub', '/project'), { status: 422 });
    assert.equal(f.calls.length, 0);
    const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
    assert.equal(result.outcome, kind === 'create' ? 'created' : 'advanced');
    assert.match(result.note, /Finished the earlier import/);
    assert.equal(f.calls.filter((c) => c.action === 'inspect').length, 1);
    assert.equal(f.calls.find((c) => c.action === 'inspect').head, f.sha);
  }
});

test('raw route rejects oversized bodies before invoking import', async () => {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/routes.js');
  const request = Readable.from([Buffer.alloc(10 * 1024 * 1024 + 1)]);
  request.method = 'POST'; request.headers = {};
  let called = false;
  const { EventEmitter } = require('node:events');
  const response = new EventEmitter(); let connection; response.setHeader = (name, value) => { if (name.toLowerCase() === 'connection') connection = value; };
  await assert.rejects(handle({ importHandoff: async () => { called = true; } }, request, response, new URL('http://test/wheelchair/api/threads/import?project=%2Fproject')), { status: 413 });
  assert.equal(called, false); assert.equal(connection, 'close');
  response.emit('finish'); assert.equal(request.destroyed, true);
});

test('invalid file shapes fail before any machine handoff call', async () => {
  for (const edit of [(f) => { f.thread.id = 'bad'; }, (f) => { f.version = 5; }, (f) => { f.unknown = true; }, (f) => { f.history = [{ who: 'bad' }]; }]) {
    const invalid = structuredClone(file); edit(invalid);
    const f = await operationFixture();
    await assert.rejects(importHandoff(f.hub, Buffer.from(JSON.stringify(invalid)), 'hub', '/project'), { status: 422 });
    assert.equal(f.calls.length, 0);
  }
});

test('repository and branch failures precede creating a record', async () => {
  for (const [change, status] of [[{ repository: null }, 422], [{ repository: 'github.com/a/c' }, 422], [{ remote_has_branch: false }, 409], [{ remote_contains_head: false }, 409]]) {
    const base = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved' };
    const f = await operationFixture({ inspect: { ...base, ...change } });
    await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status });
    await assert.rejects(f.hub.thread(file.thread.id), { status: 404 });
  }
});

test('Advance reopens retained and absent worktrees and retracts prior cards', async () => {
  for (const worktree of [null, '/work']) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: Boolean(worktree) } });
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', worktree, archived: true, sessions: [], cards: [{ id: 'old', kind: 'question' }], pinned: { question: 'old' }, queues: {} };
    await f.hub.save(thread);
    const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
    assert.equal(result.outcome, 'advanced');
    const saved = await f.hub.thread(file.thread.id);
    assert.equal(saved.archived, false); assert.equal(saved.cards[0].retracted_by, 'import'); assert.deepEqual(saved.pinned, {});
    assert.ok(f.calls.some((c) => c.action === (worktree ? 'fast-forward' : 'set-branch')));
    assert.equal(f.restarts, 1);
  }
});

test('busy Advance preserves imported state, cards and pins; ended worker queue does not block', async () => {
  for (const scenario of ['worker', 'lead queue', 'sudo', 'upload', 'ended worker']) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], queues: {}, cards: [{ id: 'old', kind: 'question' }], pinned: { question: 'old' }, imported: { history: ['old'] } };
    if (scenario === 'worker') thread.sessions.push({ role: 'worker', live: true });
    if (scenario === 'lead queue') thread.sessions.push({ role: 'lead', live: false, queue: [{}] });
    if (scenario === 'sudo') thread.cards.push({ kind: 'sudo', state: 'running' });
    if (scenario === 'upload') f.hub.uploadsInFlight.set(file.thread.id, 1);
    if (scenario === 'ended worker') thread.sessions.push({ role: 'worker', live: false, status: 'stopped', queue: [{}] });
    await f.hub.save(thread);
    if (scenario === 'ended worker') assert.equal((await importHandoff(f.hub, bytes(), 'hub', '/project')).outcome, 'advanced');
    else {
      await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status: 409, message: 'The thread here is busy' });
      const saved = await f.hub.thread(file.thread.id);
      assert.deepEqual(saved.imported, thread.imported); assert.deepEqual(saved.cards, thread.cards); assert.deepEqual(saved.pinned, thread.pinned);
    }
  }
});

test('own cancelled tip schedules revoke after releasing the lock and Open shows waiting note', async () => {
  const ops = require('../app/handoff-ops.js');
  const cancelled = 'c'.repeat(40);
  const inspect = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: cancelled, plan_status: 'approved', relation: 'same' };
  let notify; const revoked = new Promise((resolve) => { notify = resolve; });
  const f = await operationFixture({ inspect, 'claim-revoke': () => { notify(); return { result: 'revoked' }; } });
  const entry = { thread_id: file.thread.id, machine: 'hub', project: '/project', branch: file.branch, parent: file.head, sha: cancelled, until: new Date(Date.now() + 100000).toISOString() };
  await ops.writeRevokes(f.hub, [entry]);
  await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status: 409, message: ops.TAKING_BACK });
  await Promise.race([revoked, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('revoke deadlocked')), 1000); timer.unref(); })]);
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', sessions: [], cards: [], pinned: {} });
  const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
  assert.match(result.note, /still being taken back/);
});

test('handed-off thread with unchanged tip offers Undo and passes retained checkout and fallback', async () => {
  const f = await operationFixture();
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', worktree: '/retained', handed_off: { head: file.head }, archived: true, sessions: [], cards: [], pinned: {} });
  const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
  assert.match(result.note, /press Undo/);
  const request = f.calls.find((c) => c.action === 'inspect');
  assert.equal(request.worktree, '/retained'); assert.equal(request.fallback_head, file.head);
});

test('dirty Advance refuses before claim and preserves prior imported content', async () => {
  const inspect = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: true };
  const f = await operationFixture({ inspect, status: { branch: file.branch, dirty: true } });
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', worktree: '/work', sessions: [], cards: [{ id: 'old', kind: 'question' }], pinned: { question: 'old' }, imported: { history: ['old'] } });
  const settings = require('../app/settings.js');
  const before = await settings.load(f.hub);
  const incoming = { ...file, version: 3, lessons: [{ role: 'worker', text: 'Not yet', saved_by: 'agent', saved_at: '2026-01-01T00:00:00Z' }] };
  await assert.rejects(importHandoff(f.hub, Buffer.from(JSON.stringify(incoming)), 'hub', '/project'), { status: 409, message: /uncommitted changes/ });
  const after = await settings.load(f.hub);
  assert.deepEqual(after.lessons, before.lessons); assert.deepEqual(after.lesson_waiting, before.lesson_waiting);
  const saved = await f.hub.thread(file.thread.id);
  assert.deepEqual(saved.imported, { history: ['old'] }); assert.deepEqual(saved.pinned, { question: 'old' }); assert.equal(saved.cards[0].retracted_by, undefined); assert.equal(saved.handoff_op, undefined);
  assert.equal(f.calls.some((c) => c.action === 'claim-commit'), false);
});

test('HTTP import returns 413 for an oversized file without recording a thread', async () => {
  const { setup, close } = require('./helpers/app.js');
  const c = await setup();
  try {
    const response = await fetch(`${c.server.url}/api/threads/import?machine=hub&project=%2Fproject`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin }, body: Buffer.alloc(10 * 1024 * 1024 + 1) });
    assert.equal(response.status, 413); assert.equal(response.headers.get('connection'), 'close');
    const { Hub } = require('../app/hub.js');
    assert.deepEqual(await new Hub({ stateDir: c.state }).allThreads(), []);
  } finally { await close(c); }
});

test('invalid picker project returns the createThread sentence', async () => {
  const { hub } = await operationFixture();
  hub.call = async () => ({ checked: { ok: false, path: '/bad', reason: 'is not a git repository' } });
  await assert.rejects(importHandoff(hub, bytes(), 'hub', '/bad'), { status: 400, message: '/bad is not a git repository on hub' });
});

test('Advance stops an idle live lead before restarting', async () => {
  const inspect = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false };
  const f = await operationFixture({ inspect });
  const requests = []; f.hub.call = async (_, route, method) => { requests.push({ route, method }); return route.startsWith('/v1/projects') ? { checked: { ok: true, path: '/project' } } : {}; };
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [{ name: 'lead', role: 'lead', live: true, turn_ended: true, queue: [] }], queues: {}, cards: [], pinned: {} });
  assert.equal((await importHandoff(f.hub, bytes(), 'hub', '/project')).outcome, 'advanced');
  assert.ok(requests.some((r) => r.route === '/v1/sessions/lead' && r.method === 'DELETE'));
  assert.equal((await f.hub.thread(file.thread.id)).sessions[0].live, false); assert.equal(f.restarts, 1);
});

test('Create starts the imported lead with its context and can route a new linked Linear comment', async (t) => {
  const { setup, close, api, event, machinePost, waitForHubEffect } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const { startFakeLinear } = require('./helpers/linear.js');
  const { seedBoardWorkspace } = require('./helpers/linear-service.js');
  const fake = await startFakeLinear();
  t.after(() => fake.close());
  const workspace = fake.workspace({ name: 'Imported workspace', clientId: 'imported-client' });
  fake.approveIn(workspace);
  const data = seedBoardWorkspace(workspace);
  data.issues.push({
    id: 'imported-issue', identifier: 'ABC-31', number: 31, url: 'https://linear.app/import/issue/ABC-31',
    title: 'Imported issue', team: { id: 'team-a' }, state: { id: 'open-a' }, labelIds: [],
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
  });
  const c = await setup({ env: {
    WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_TICK_MS: '100', WHEELCHAIR_LINEAR_CHANGES_GAP_MS: '100'
  } });
  t.after(() => close(c));
  await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const sha = 'b'.repeat(40);
  Object.assign(c.machine.handoffReplies, {
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, local_branch: false, checked_out: [] },
    'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { result: 'ok' },
  });
  const response = await fetch(`${c.server.url}/api/threads/import?machine=hub&project=%2Ftmp%2Fproject`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin }, body: bytes() });
  assert.equal(response.status, 200); assert.equal((await response.json()).outcome, 'created');
  const thread = await new Hub({ stateDir: c.state }).thread(file.thread.id);
  const lead = thread.sessions.find((session) => session.role === 'lead');
  assert.ok(lead); assert.match(lead.queue[0].text, /^\[wc:context import\]/);
  const start = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.method === 'POST');
  assert.deepEqual(start.body.from_remote_branch, { sha });
  assert.equal(Object.hasOwn(start.body, 'base_branch'), false);
  assert.equal((await event(c, thread.id, lead.name, 'ready')).status, 202);
  assert.equal((await event(c, thread.id, lead.name, 'turn-ended')).status, 202);
  await waitForHubEffect(
    () => c.machine.sessions.get(lead.name)?.submits?.some(text => text.startsWith('[wc:context import]')),
    'import context delivery'
  );
  assert.equal((await event(c, thread.id, lead.name, 'turn-ended')).status, 202);

  const target = { machine: 'hub', project: '/tmp/project' };
  const attempt = await api(c, '/settings/linear/sign-in', { method: 'POST', body: {
    project: { machine: target.machine, path: target.project }, client_id: 'imported-client', from: null, waiting: 0
  } });
  assert.equal(attempt.status, 200);
  const authorized = await fetch(attempt.body.url, { redirect: 'manual' });
  assert.equal(authorized.status, 302);
  const returned = new URL(authorized.headers.get('location'));
  const signedIn = await api(c, '/settings/linear/return', {
    method: 'POST', body: Object.fromEntries(returned.searchParams)
  });
  assert.equal(signedIn.body.outcome, 'connected');
  assert.equal((await api(c, '/linear-board/settings', { method: 'PUT', body: {
    ...target, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' }
  } })).status, 200);
  assert.equal((await api(c, '/linear-board/link', { method: 'POST', body: {
    ...target, issue: 'imported-issue', thread: thread.id
  } })).status, 200);
  await waitForHubEffect(() => workspace.requests('ChangedComments').length >= 2, 'imported project watcher registration');
  await waitForHubEffect(() => workspace.requests('MentionNotifications').length >= 2, 'notification baseline');

  const now = new Date().toISOString();
  const body = 'Question on the imported work';
  data.comments.push({
    id: 'imported-comment', issueId: 'imported-issue', body,
    user: { id: 'external-reviewer', name: 'Reviewer' }, createdAt: now, updatedAt: now
  });
  const notice = await waitForHubEffect(
    () => c.machine.sessions.get(lead.name)?.submits?.find(text => text.includes('Linear comment notification')),
    'private comment delivery to imported lead'
  );
  assert.doesNotMatch(notice, /Question on the imported work/);
  const [, ref] = notice.match(/ref: ([A-Za-z0-9._:-]+)/);
  const read = await machinePost(c, '/machine/linear-comment', { calling_session: lead.name, action: 'read', ref });
  assert.equal(read.status, 200);
  assert.equal(read.body.comment.body, body);
});

test('same-head archived thread opens unchanged and null relation explains missing checkout', async () => {
  for (const [relation, expected] of [['same', /already have this thread/], [null, /no checkout to compare with/]]) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation } });
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', archived: true, sessions: [], cards: [], pinned: {} };
    await f.hub.save(thread); const before = await f.hub.thread(file.thread.id);
    const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
    assert.equal(result.outcome, 'opened'); assert.match(result.note, expected);
    assert.deepEqual(await f.hub.thread(file.thread.id), before);
  }
});

test('Undo hint compares the remote tip to the handed-off head', async () => {
  const otherHead = 'c'.repeat(40);
  const { hub } = fixture({ id: file.thread.id, machine: 'hub', project: '/project', handed_off: { head: otherHead } }, { relation: 'same', remote_tip: otherHead });
  const result = await importHandoff(hub, bytes(), 'hub', '/project');
  assert.match(result.note, /press Undo/);
});

test('repository and containment errors use the specified status and sentence', async () => {
  const base = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved' };
  for (const [change, status, message] of [[{ repository: null }, 422, "That project's origin isn't on GitHub"], [{ remote_contains_head: false }, 409, "The branch on GitHub doesn't have the exported work"]]) {
    const f = await operationFixture({ inspect: { ...base, ...change } });
    await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), { status, message });
  }
});

test('imports both history versions and retries interrupted old history before export', async () => {
  const { buildHandoffFile } = require('../app/handoff.js');
  const ops = require('../app/handoff-ops.js');
  for (const [version, who] of [[1, 'collin'], [2, 'user']]) {
    const f = await operationFixture();
    const input = { ...file, version, history: [{ at: file.exported_at, who, kind: 'message', text: 'hello' }] };
    await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/project');
    const saved = await f.hub.thread(file.thread.id);
    assert.equal(saved.imported.history[0].who, 'user');
    const exported = buildHandoffFile(saved, { head: file.head, stage: file.stage, repository: file.repository });
    assert.equal(exported.version, 4); assert.equal(exported.history[0].who, 'user');
  }
  const f = await operationFixture();
  const old = { ...file, history: [{ at: file.exported_at, who: 'collin', kind: 'message', text: 'interrupted' }] };
  const op = ops.operation('create', file.head, old); op.claim_landed = true; op.claim_sha = f.sha;
  await f.hub.save({ id: file.thread.id, title: 'Title', machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {}, handoff_op: op });
  await importHandoff(f.hub, bytes(), 'hub', '/project');
  const saved = await f.hub.thread(file.thread.id);
  const exported = buildHandoffFile(saved, { head: file.head, stage: file.stage, repository: file.repository });
  assert.equal(exported.version, 4); assert.equal(exported.history[0].who, 'user');
});

test('handoff export keeps public notes and omits private Linear comment delivery', () => {
  const { buildHandoffFile } = require('../app/handoff.js');
  const privateRef = 'opaque-linear-ref';
  const privateBody = 'private Linear fixture body';
  const recorded = {
    id: file.thread.id, title: file.thread.title, slug: file.thread.slug, branch: file.branch,
    _linear_comment_offers: { [privateRef]: { ref: privateRef, recipient: 'source-lead' } },
    sent: [
      { at: file.exported_at, source: 'user', text: 'Keep this public note.' },
      { at: file.exported_at, source: 'linear-comment', linear_comment_ref: privateRef, text: `[wc:from app] ${privateRef} ${privateBody}` }
    ]
  };
  const exported = buildHandoffFile(recorded, { head: file.head, stage: file.stage, repository: file.repository });
  assert.deepEqual(exported.history.map(entry => entry.text), ['Keep this public note.']);
  assert.doesNotMatch(JSON.stringify(exported), new RegExp(`${privateRef}|${privateBody}`));
  assert.equal(Object.hasOwn(exported, '_linear_comment_offers'), false);
});

test('v3 imports valid lessons into target scope and ignores malformed entries; v2 imports none', async () => {
  const settings = require('../app/settings.js');
  const lesson = { role: 'worker', text: 'Carry this', project: true, saved_by: 'agent', saved_at: '2026-01-01T00:00:00Z' };
  const f = await operationFixture();
  const incoming = [null, 42, { ...lesson, text: '' }, lesson];
  const input = { ...file, version: 3, lessons: incoming };
  assert.equal((await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/project')).outcome, 'created');
  const saved = await settings.load(f.hub);
  assert.deepEqual(Object.values(saved.lessons).flat().map((item) => item.text), ['Carry this']);
  assert.deepEqual(saved.lesson_history, {}); assert.deepEqual(saved.lesson_waiting, []);
  const direct = await operationFixture();
  const counts = await settings.mergeIncoming(direct.hub, incoming, { source: 'handoff', targetProject: '/project' });
  assert.equal(counts.invalid, 3); assert.equal(counts.added, 1);
  assert.equal(saved.lessons.worker[0].project, '/project');
  assert.equal(saved.lessons.worker[0].thread, file.thread.id);
  const old = await operationFixture();
  assert.equal((await importHandoff(old.hub, Buffer.from(JSON.stringify({ ...file, version: 2 })), 'hub', '/project')).outcome, 'created');
  assert.equal((await settings.load(old.hub)).lessons.worker.length, 0);
});

async function withoutLessonMerge(settings, action) {
  const names = ['mergeIncoming', 'mergeLessons']; const originals = names.map((name) => settings[name]); let calls = 0;
  for (const [i, name] of names.entries()) settings[name] = (...args) => { calls++; return originals[i](...args); };
  try { const result = await action(); assert.equal(calls, 0, 'no lesson merge calls'); return result; }
  finally { for (const [i, name] of names.entries()) settings[name] = originals[i]; }
}

test('opened and pending operation imports do not merge uploaded lessons', async () => {
  const settings = require('../app/settings.js'), ops = require('../app/handoff-ops.js');
  const input = { ...file, version: 3, lessons: [{ role: 'worker', text: 'Do not merge', saved_by: 'agent', saved_at: '2026-01-01T00:00:00Z' }] };
  for (const pending of [false, true]) {
    const f = await operationFixture();
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {} };
    if (pending) { thread.handoff_op = ops.operation('create', file.head, file); thread.handoff_op.claim_landed = true; thread.handoff_op.claim_sha = f.sha; }
    await f.hub.save(thread);
    const before = await settings.load(f.hub);
    const result = await withoutLessonMerge(settings, () => importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/project'));
    assert.equal(result.outcome, pending ? 'created' : 'opened');
    const after = await settings.load(f.hub);
    assert.deepEqual(after.lessons, before.lessons); assert.deepEqual(after.lesson_waiting, before.lesson_waiting);
  }
});

test('Retry of a pending operation does not merge lessons', async () => {
  const settings = require('../app/settings.js'), ops = require('../app/handoff-ops.js');
  const f = await operationFixture();
  const input = { ...file, version: 3, lessons: [{ role: 'worker', text: 'Retry must not merge', saved_by: 'agent', saved_at: file.exported_at }] };
  const op = ops.operation('create', file.head, input); op.claim_landed = true; op.claim_sha = f.sha;
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {}, handoff_op: op });
  const before = await settings.load(f.hub);
  await withoutLessonMerge(settings, () => ops.runOperation(f.hub, file.thread.id));
  const after = await settings.load(f.hub);
  assert.deepEqual(after.lessons, before.lessons); assert.deepEqual(after.lesson_waiting, before.lesson_waiting);
});


test('Advance merges lessons into the existing thread project', async () => {
  const settings = require('../app/settings.js');
  const inspect = { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false };
  const f = await operationFixture({ inspect });
  await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/existing', slug: 'title', sessions: [], cards: [], pinned: {} });
  const input = { ...file, version: 3, lessons: [{ role: 'worker', text: 'Advance lesson', project: true, saved_by: 'agent', saved_at: file.exported_at }] };
  assert.equal((await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/picker')).outcome, 'advanced');
  const lesson = (await settings.load(f.hub)).lessons.worker[0];
  assert.equal(lesson.text, 'Advance lesson'); assert.equal(lesson.project, '/existing'); assert.equal(lesson.thread, file.thread.id);
});

test('exported project lessons are scoped to the destination project', async () => {
  const { buildHandoffFile } = require('../app/handoff.js');
  const settings = require('../app/settings.js');
  const lesson = { text: 'Source lesson', project: '/source/project', thread: file.thread.id, saved_by: 'agent', saved_at: file.exported_at };
  const input = buildHandoffFile({ ...file.thread, project: '/source/project' }, { head: file.head, stage: file.stage, repository: file.repository, lessons: { worker: [lesson, { ...lesson, text: 'Other project', project: '/other/project' }] } });
  assert.deepEqual(input.lessons.map((item) => [item.text, item.project]), [['Source lesson', true]]);
  const f = await operationFixture();
  f.hub.call = async () => ({ checked: { ok: true, path: '/dest/project' } });
  assert.equal((await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/dest/project')).outcome, 'created');
  const saved = (await settings.load(f.hub)).lessons.worker;
  assert.equal(saved.length, 1); assert.equal(saved[0].project, '/dest/project'); assert.equal(saved[0].thread, file.thread.id);
});

test('startCreate and startAdvance do not merge file lessons', async () => {
  const settings = require('../app/settings.js'), ops = require('../app/handoff-ops.js');
  const input = { ...file, version: 3, lessons: [{ role: 'worker', text: 'Do not merge', saved_by: 'agent', saved_at: file.exported_at }] };
  for (const kind of ['create', 'advance']) {
    const f = await operationFixture();
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {} };
    if (kind === 'advance') await f.hub.save(thread);
    const before = await settings.load(f.hub);
    if (kind === 'create') await ops.startCreate(f.hub, { file: input, machine: 'hub', project: '/project' });
    else await ops.startAdvance(f.hub, thread, input);
    const after = await settings.load(f.hub);
    assert.deepEqual(after.lessons, before.lessons); assert.deepEqual(after.lesson_waiting, before.lesson_waiting);
  }
});

test('v4 creates package links and advances replace them; v3 preserves them', async () => {
  const f = await operationFixture();
  const link = { id: 'abcdefabcdef', title: 'Package', item: 'one', item_title: 'Part', scope: 'Scope' };
  const input = { ...file, version: 4, package_of: link };
  await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/project');
  let saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.package_of, link.id); assert.equal(saved.package_item, link.item); assert.deepEqual(saved.package_of_info, { title: link.title, item_title: link.item_title, scope: link.scope });
  const ops = require('../app/handoff-ops.js');
  const v3 = { ...file, version: 3 }; await ops.startAdvance(f.hub, saved, v3);
  saved = await f.hub.thread(file.thread.id); assert.equal(saved.package_of, link.id);
  const pkg = { created_at: file.exported_at, rev: 0, confirmed_rev: null, items: [], finished_at: null };
  await ops.startAdvance(f.hub, saved, { ...file, version: 4, stage: 'package', package: pkg });
  saved = await f.hub.thread(file.thread.id); assert.equal(saved.package.repository, file.repository); assert.equal(saved.package_of, undefined);
});

test('slugless coordinator import and retry preserve carried package; cancel preserves existing links', async () => {
  const ops = require('../app/handoff-ops.js');
  const pkg = { created_at: file.exported_at, rev: 0, confirmed_rev: null, items: [], finished_at: null };
  const input = { ...file, version: 4, thread: { ...file.thread, slug: null }, stage: 'package', package: pkg };
  const f = await operationFixture(); await importHandoff(f.hub, Buffer.from(JSON.stringify(input)), 'hub', '/project');
  assert.equal((await f.hub.thread(file.thread.id)).package.repository, file.repository);
  assert.equal(Object.hasOwn(f.calls.find(c => c.action === 'inspect'), 'slug'), false);
  const g = await operationFixture(); const op = ops.operation('advance', file.head, input); op.claim_landed = true; op.claim_sha = g.sha;
  await g.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: null, sessions: [], cards: [], package_of: 'bbbbbbbbbbbb', handoff_op: op });
  await ops.runOperation(g.hub, file.thread.id); assert.equal((await g.hub.thread(file.thread.id)).package.repository, file.repository);
  const h = await operationFixture(); const pending = ops.operation('advance', file.head, input);
  await h.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', package_of: 'bbbbbbbbbbbb', handoff_op: pending });
  await ops.cancel(h.hub, file.thread.id); assert.equal((await h.hub.thread(file.thread.id)).package_of, 'bbbbbbbbbbbb');
});

test('import of last merged member recomputes its coordinator', async () => {
  const f = await operationFixture();
  const coordinatorId = 'abcdefabcdef';
  const prUrl = 'https://github.com/a/b/pull/1';
  const coordinator = { id: coordinatorId, title: 'Package', machine: 'hub', project: '/project', sessions: [{ name: 'lead', role: 'lead', live: false }], queues: {}, package: { created_at: file.exported_at, rev: 1, confirmed_rev: 1, finished_at: null, items: [{ id: 'one', title: 'Part', scope: 'Scope', needs: [], thread: file.thread.id }] } };
  await f.hub.save(coordinator);
  const member = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', sessions: [], cards: [], pinned: {}, merge_noticed_url: prUrl, handed_off: { head: file.head } };
  await f.hub.save(member);
  await require('../app/handoff-ops.js').startAdvance(f.hub, member, { ...file, version: 4, stage: 'done', pr_url: prUrl, package_of: { id: coordinatorId, title: 'Package', item: 'one', item_title: 'Part', scope: 'Scope' } });
  assert.ok((await f.hub.thread(coordinatorId)).package.finished_at);
});

// --- Archive: imports that were unfinished when the thread was archived, and explicit reimport --------
const ARCHIVE = { operation_id: 'archive-op', incarnation: 'inc-1', rev: 1, stopped: true, legacy_drained: true, released: true, worktrees: [] };
const archivedRecord = (extra = {}) => ({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', archived: true, archived_at: '2026-12-11T00:00:00.000Z', _archive_operation: { ...ARCHIVE }, sessions: [], cards: [], pinned: {}, queues: {}, sent: [], ...extra });
const unfinished = (patch = {}) => ({ ...require('../app/handoff-ops.js').operation('create', file.head, { stage: 'approved', exported_at: 'date', history: [] }), claim_sha: 'b'.repeat(40), push_state: 'sent', ...patch });

test('reimport of a landed claim on an archived thread finishes it in archive mode and never reopens', async () => {
  const f = await operationFixture({ 'claim-state': { result: 'landed', remote_tip: 'b'.repeat(40) } });
  await f.hub.save(archivedRecord({ handoff_op: unfinished() }));
  const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
  assert.equal(result.outcome, 'archived');
  const saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.archived, true); assert.deepEqual(saved._archive_operation, ARCHIVE); assert.equal(saved.handoff_op, undefined); assert.equal(saved.checkout_sha, f.sha);
  assert.equal(f.calls.some((c) => c.action === 'reopen' || c.action === 'claim-push'), false); assert.equal(f.restarts, 0);
});

test('reimport of an uncertain claim on an archived thread keeps the operation and the Archive', async () => {
  const f = await operationFixture({ 'claim-state': { result: 'parent', remote_tip: file.head } });
  await f.hub.save(archivedRecord({ handoff_op: unfinished() }));
  await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), (e) => e.status === 409 && /archived/.test(e.message));
  const saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.archived, true); assert.ok(saved.handoff_op); assert.equal(saved.handoff_op.claim_sha, f.sha);
  assert.equal(f.calls.some((c) => ['reopen', 'claim-push', 'claim-commit'].includes(c.action)), false);
});

test('an explicit reimport after settled Archive reopens once with a new incarnation and no queue migration', async () => {
  const queued = [{ text: 'old message', at: '2026-12-11T00:00:00.000Z', state: 'uncertain', files: [] }];
  const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
  await f.hub.save(archivedRecord({ archived_queue: structuredClone(queued), _archive_incarnation: 'inc-1', sessions: [{ name: 'lead', role: 'lead', live: false, queue: [] }] }));
  const result = await importHandoff(f.hub, bytes(), 'hub', '/project');
  assert.equal(result.outcome, 'advanced');
  const reopen = f.calls.find((c) => c.action === 'reopen');
  assert.deepEqual([reopen.archive_operation_id, reopen.archive_incarnation], ['archive-op', 'inc-1']);
  // The machine confirms this exact reopen before anything is claimed; every scoped write then names the same Archive.
  const scoped = f.calls.filter((c) => ACCEPTS[c.action]);
  assert.deepEqual(scoped.map((c) => c.action), ['reopen-check', 'claim-commit', 'claim-push', 'set-branch', 'reopen']);
  for (const call of scoped) {
    const n = ['fast-forward', 'set-branch'].includes(call.action) ? 2 : 3;
    assert.deepEqual(WIRE.filter((key) => call[key] !== undefined), WIRE.slice(0, n), call.action);
    assert.deepEqual([call.archive_operation_id, call.archive_incarnation], ['archive-op', 'inc-1']); if (n === 3) assert.equal(call.next_incarnation, reopen.next_incarnation);
  }
  const saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.archived, false); assert.equal(saved._archive_operation, undefined); assert.equal(saved._archive_incarnation, reopen.next_incarnation); assert.notEqual(reopen.next_incarnation, 'inc-1');
  assert.deepEqual(saved.archived_queue, queued); assert.deepEqual(saved.queues, {}); assert.deepEqual(saved.sessions[0].queue, []); assert.equal(f.restarts, 1);
});

test('reimport onto an archived thread waits while an export attempt could still change ownership', async () => {
  const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
  await f.hub.save(archivedRecord({ _handoff_exports: { x1: { id: 'x1', head: file.head, file: 'x1.json' } } }));
  await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), (e) => e.status === 409 && /still being settled/.test(e.message));
  const saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.archived, true); assert.equal(saved.handoff_op, undefined); assert.ok(saved._handoff_exports.x1);
  assert.equal(f.calls.some((c) => ['claim-commit', 'reopen'].includes(c.action)), false);
});

test('a reimport onto an archived thread writes nothing unless the machine answers its reopen preflight with exactly { ok: true }', async () => {
  const queued = [{ text: 'old message', at: '2026-12-11T00:00:00.000Z', state: 'uncertain', files: [] }];
  for (const [label, reply] of [['not ok', { ok: false }], ['empty', {}], ['extra field', { ok: true, fence_retired: true }], ['no reply', () => undefined], ['failed', { result: 'failed', error: 'a retained checkout' }], ['error', () => { throw new Error('offline'); }]]) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false }, 'reopen-check': reply });
    await f.hub.save(archivedRecord({ archived_queue: structuredClone(queued), _archive_incarnation: 'inc-1' }));
    await assert.rejects(importHandoff(f.hub, bytes(), 'hub', '/project'), (e) => e.status === 409, label);
    // Import validation may read first; no write of any kind follows a refused preflight.
    assert.deepEqual(f.calls.filter((c) => !['inspect', 'known', 'status'].includes(c.action)).map((c) => c.action), ['reopen-check'], label);
    const saved = await f.hub.thread(file.thread.id);
    assert.equal(saved.archived, true); assert.equal(saved.handoff_op, undefined); assert.deepEqual(saved._archive_operation, ARCHIVE); assert.equal(saved._archive_incarnation, 'inc-1'); assert.deepEqual(saved.archived_queue, queued); assert.equal(f.restarts, 0);
  }
});

test('named import sends and saves the branch and refuses a different local branch', async () => {
  const named = { ...file, branch: `wc/readable/${file.thread.id}` };
  const f = await operationFixture();
  await importHandoff(f.hub, Buffer.from(JSON.stringify(named)), 'hub', '/project');
  assert.equal((await f.hub.thread(file.thread.id)).branch, named.branch);
  for (const action of ['inspect', 'known', 'claim-push', 'set-branch']) {
    const calls = f.calls.filter(c => c.action === action);
    assert.ok(calls.length, action);
    assert.ok(calls.every(c => c.branch === named.branch), action);
  }
  const g = fixture({ id: file.thread.id, machine: 'hub', project: '/project' }, { relation: 'ahead' });
  await assert.rejects(importHandoff(g.hub, Buffer.from(JSON.stringify(named)), 'hub', '/project'), /file branch does not match/);
  assert.equal(g.calls.length, 0);
});

test('advancing a round two handoff carries its Done only in that round', async () => {
  const handoff = require('../app/handoff.js');
  const rounds = require('../app/rounds.js');
  const original = require('./helpers/finished-round.js').finishedRound({ imported: true });
  Object.assign(original, { id: file.thread.id, machine: 'hub', project: '/project', slug: 'second', branch: file.branch, sessions: [], queues: {}, pinned: {} });
  delete original.gallery;
  original.cards = original.cards.filter(c => !c.mockups && c.kind !== 'artifact');
  const receiver = structuredClone(original);
  const pr = 'https://github.com/a/b/pull/2';
  original.cards.push({ id: 'done-2', kind: 'done', title: 'Round two done', pr_url: pr, at: '2026-01-03T00:00:00Z' });
  const exported = handoff.buildHandoffFile(original, { head: file.head, repository: file.repository, stage: handoff.stageFor(original, { plan_status: 'done' }), pr_url: handoff.donePr(original) });
  const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'done', relation: 'ahead', worktree_exists: false } });
  await f.hub.save(receiver);
  assert.equal((await importHandoff(f.hub, Buffer.from(JSON.stringify(exported)), 'hub', '/project')).outcome, 'advanced');
  const saved = await f.hub.thread(file.thread.id);
  assert.equal(saved.imported.round, 2);
  assert.equal(rounds.imported(saved).stage, 'done');
  assert.equal(handoff.donePr(saved), pr);
  assert.equal(handoff.stageFor(saved, { plan_status: 'done' }), 'done');
  const status = require('../app/status.js');
  assert.equal(status.doneBoundary(saved).pr_url, pr);
  assert.equal(status.resolveThreadStatus(saved, 'done').key, 'done');
  saved.cards.push({ id: 'merged-2', kind: 'merged', pr_url: pr, system: true });
  saved.round = { n: 3, card: 'round-3', started_at: '2027-01-01T00:00:00Z' };
  saved.cards.push({ id: 'round-3', kind: 'round' });
  assert.equal(rounds.imported(saved), null);
  assert.equal(handoff.donePr(saved), null);
  assert.equal(status.doneBoundary(saved), null);
  assert.notEqual(status.resolveThreadStatus(saved, null).key, 'done');
});


test('import records its landing round and legacy imports mean round one', async () => {
  const rounds = require('../app/rounds.js');
  const legacy = { imported: { stage: 'approved' } };
  assert.equal(rounds.imported(legacy), legacy.imported);
  for (const round of [1, 2]) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
    const thread = { id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', branch: file.branch, sessions: [], cards: [], queues: {}, pinned: {} };
    if (round === 2) { thread.round = { n: 2, card: 'round-2', started_at: '2026-01-02T00:00:00Z' }; thread.cards.push({ id: 'round-2', kind: 'round' }); }
    await f.hub.save(thread);
    assert.equal((await importHandoff(f.hub, bytes(), 'hub', '/project')).outcome, 'advanced');
    assert.equal((await f.hub.thread(file.thread.id)).imported.round, round);
  }
});

const basedBytes = () => Buffer.from(JSON.stringify({ ...file, version: 6, thread: { ...file.thread, base_branch: 'dev' } }));

test('import keeps the chosen base as the effective base, on create and advance', async () => {
  const created = await operationFixture();
  assert.equal((await importHandoff(created.hub, basedBytes(), 'hub', '/project')).outcome, 'created');
  const made = await created.hub.thread(file.thread.id);
  assert.equal(made.base_branch, 'dev'); assert.equal(made.default_branch, 'dev');
  for (const [upload, recorded, expected] of [[basedBytes(), 'main', 'dev'], [bytes(), 'release', 'release']]) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
    await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', default_branch: recorded, base_branch: recorded, rounds: [{ n: 1 }], round: { n: 2 }, sessions: [], queues: {}, cards: [], pinned: {} });
    assert.equal((await importHandoff(f.hub, upload, 'hub', '/project')).outcome, 'advanced');
    const thread = await f.hub.thread(file.thread.id);
    assert.equal(thread.base_branch, expected); assert.equal(thread.default_branch, expected);
    // The finished round keeps the base it had before the import moved the thread.
    if (expected !== recorded) assert.deepEqual(thread.rounds[0].bases, { primary: recorded });
  }
});

test("the imported lead's start sends the base from the file", async (t) => {
  const { setup, close, api } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const sha = 'b'.repeat(40);
  Object.assign(c.machine.handoffReplies, {
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, local_branch: false, checked_out: [] },
    'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { result: 'ok' },
  });
  const response = await fetch(`${c.server.url}/api/threads/import?machine=hub&project=%2Ftmp%2Fproject`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin }, body: basedBytes() });
  assert.equal(response.status, 200); assert.equal((await response.json()).outcome, 'created');
  const start = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.method === 'POST');
  assert.equal(start.body.base_branch, 'dev');
  const thread = await new Hub({ stateDir: c.state }).thread(file.thread.id);
  assert.equal(thread.base_branch, 'dev'); assert.equal(thread.default_branch, 'dev');
});

test('Linear pickup distinguishes a different origin, missing access and temporary Git failure before claim', async () => {
  const ops = require('../app/handoff-ops.js');
  const incoming = { ...file, version: 7 };
  for (const [inspect, kind, status] of [
    [{ repository: 'github.com/a/other' }, 'repository-mismatch', 422],
    [{ result: 'failed', error: 'remote: Repository not found.' }, 'repository-access', 403],
    [{ result: 'failed', error: 'Could not resolve host: github.com' }, 'repository-unavailable', 503]
  ]) {
    const { hub, calls } = await operationFixture({ inspect });
    await assert.rejects(ops.createLocked(hub, { file: incoming, machine: 'hub', project: '/project', pickup: {} }), { kind, status });
    assert.equal(calls.some(call => call.action.startsWith('claim-')), false);
    await assert.rejects(hub.thread(file.thread.id), { status: 404 });
  }
});

test('HTTP import returns a typed workspace error and keeps the claim SHA private', async t => {
  const { setup, close } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const { createHash } = require('node:crypto');
  const ctx = await setup();
  t.after(() => close(ctx));
  const project = '/tmp/project';
  const incoming = { ...file, version: 7, linear: {
    workspace_id: 'workspace', issue_id: 'issue', assignee_id: 'person', export_id: 'export'
  } };
  const upload = Buffer.from(JSON.stringify(incoming));
  const post = body => fetch(`${ctx.server.url}/api/threads/import?project=${encodeURIComponent(project)}`, {
    method: 'POST', headers: { 'x-graph-token': ctx.server.token, origin: new URL(ctx.server.url).origin }, body
  });
  Object.assign(ctx.machine.handoffReplies, {
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, local_branch: false, checked_out: [] }
  });
  const disconnected = await post(upload);
  assert.equal(disconnected.status, 409);
  assert.deepEqual(await disconnected.json(), {
    code: 'linear-workspace-required', detail: "Connect this project's Linear workspace in Settings, then retry the handoff."
  });
  assert.equal(ctx.machine.calls.some(call => call.body?.action?.startsWith('claim-')), false);
  const invalid = await post('{');
  assert.equal(invalid.status, 422);
  assert.deepEqual(await invalid.json(), { error: 'app-error', detail: "This isn't a handoff file wheelchair can read: invalid JSON" });

  const hub = new Hub({ stateDir: ctx.state });
  const claim = 'b'.repeat(40);
  await hub.save({ ...archivedRecord({ archived: false, _archive_operation: undefined }), project, branch: file.branch,
    _linear_handoff_pickup: { ...incoming.linear, digest: createHash('sha256').update(upload).digest('hex'), claim_sha: claim, resumed: true }
  });
  const reopened = await post(upload);
  assert.equal(reopened.status, 200);
  assert.deepEqual(await reopened.json(), { outcome: 'opened', id: file.thread.id });
  assert.equal((await hub.thread(file.thread.id))._linear_handoff_pickup.claim_sha, claim);
  assert.equal(ctx.machine.calls.some(call => call.body?.action?.startsWith('claim-')), false);
});

for (const mode of ['Undo', 'Retry', 'Archive-owned Retry']) {
  test(`${mode} waits for the transfer owner to invalidate the original export`, async () => {
    const archived = mode === 'Archive-owned Retry';
    const f = await operationFixture({ 'claim-state': { result: 'landed' } });
    const id = file.thread.id, exportId = 'original-export';
    await f.hub.save(archivedRecord({
      ...(archived ? {} : { archived: false, _archive_operation: undefined }),
      handed_off: { head: file.head }, _handed_off_export: { id: exportId, sha256: 'a'.repeat(64) },
      ...(mode === 'Undo' ? {} : { handoff_op: unfinished({ kind: 'undo' }) })
    }));
    let markEntered, release;
    const entered = new Promise(resolve => { markEntered = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    const { deadline } = require('./helpers/linear-board.js');
    const undone = [];
    f.hub.linearHandoffs = { async nativeUndone(...args) {
      undone.push(args);
      markEntered();
      await held;
    } };
    const operation = mode === 'Undo' ? f.hub.undoHandoff(id) : f.hub.runHandoffOperation(id);
    try {
      await deadline(Promise.race([entered, operation.then(() => assert.fail('released before invalidating export'))]));
      assert.deepEqual(undone, [[id, exportId]]);
      const pending = await f.hub.thread(id);
      assert.equal(pending._handed_off_export.id, exportId);
      assert.equal(pending.handed_off.head, file.head);
      assert.equal(f.restarts, 0);
    } finally {
      release();
      await operation;
    }
    assert.deepEqual(await operation, { outcome: archived ? 'archived' : 'undone', id });
    const saved = await f.hub.thread(id);
    assert.equal(saved._handed_off_export, undefined);
    assert.equal(saved.handed_off, null);
    assert.equal(saved.archived, archived);
    assert.equal(f.restarts, archived ? 0 : 1);
  });
}

test('Undo refuses a foreign landed pickup and keeps the original export', async () => {
  const f = await operationFixture({ 'claim-push': { result: 'moved', remote_tip: 'c'.repeat(40), picked_up_at: 'today' } });
  const id = file.thread.id;
  await f.hub.save(archivedRecord({ archived: false, _archive_operation: undefined, handed_off: { head: file.head },
    _handed_off_export: { id: 'original-export', sha256: 'a'.repeat(64) } }));
  const undone = [];
  f.hub.linearHandoffs = { async nativeUndone(...args) { undone.push(args); } };
  await assert.rejects(f.hub.undoHandoff(id), { status: 409, message: /picked up elsewhere/ });
  assert.deepEqual(undone, []);
  assert.equal((await f.hub.thread(id))._handed_off_export.id, 'original-export');
  assert.equal(f.restarts, 0);
});

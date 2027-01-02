'use strict';

process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub');
const { boardRoute, until, deadline, linkedSetup, thread, appRoute, project, ORIGIN } = require('./helpers/linear-board');

async function started(t, state = 'back') {
  const ctx = await linkedSetup(t);
  ctx.fake.data.issues[0].state = { id: state };
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  const take = seen => ctx.hub.linearBoard.takeOn({ ...project, thread: 'linked', seen });
  return { ...ctx, read, take };
}

test('take-on combines owner and needed state despite an unrelated label edit', async t => {
  const ctx = await started(t);
  const seen = (await ctx.read()).issue.seen;
  ctx.fake.data.issues[0].labelIds = ['unrelated'];
  await ctx.take(seen);
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['unrelated']);
  assert.equal((await ctx.read()).lane, 'active');
});

test('a conflicted take-on leaves running work in place on this and the next event', async t => {
  const ctx = await started(t);
  const seen = (await ctx.read()).issue.seen;
  ctx.fake.data.issues[0].assignee = { id: 'third' };
  await ctx.take(seen);
  await until(async () => Boolean((await ctx.read()).issue.problem));
  assert.equal((await ctx.read()).issue.problem.field, 'take-on');
  assert.equal((await ctx.read()).issue.problem.about, 'owner');
  assert.equal((await ctx.read()).lane, 'active');
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.issues[0].labelIds = ['unrelated'];
  ctx.fake.data.issues[0].updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await ctx.read()).lane, 'active');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a take-on stopped by a new state says the issue moved, not that someone has it', async t => {
  const ctx = await started(t);
  const seen = (await ctx.read()).issue.seen;
  ctx.fake.data.issues[0].state = { id: 'next' };
  await ctx.take(seen);
  await until(async () => Boolean((await ctx.read()).issue.problem));
  const { field, kind, about } = (await ctx.read()).issue.problem;
  assert.deepEqual({ field, kind, about }, { field: 'take-on', kind: 'conflict', about: 'lane' });
});

test('take-on behind a successful move out of Active sends work back to Active', async t => {
  const ctx = await started(t, 'open-a');
  const held = ctx.fake.hold('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'backlog' });
  await deadline(held.waitUntilHeld);
  await require('../app/boards').moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'active' }] });
  await ctx.take((await ctx.read()).issue.seen);
  held.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal((await ctx.read()).lane, 'active');
});

test('moving to an unmatched lane while take-on waits suppresses its state', async t => {
  const ctx = await started(t, 'open-a');
  const held = ctx.fake.hold('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'backlog' });
  await deadline(held.waitUntilHeld);
  await ctx.take((await ctx.read()).issue.seen);
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'someday' });
  held.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  const requests = ctx.fake.requests('UpdateIssue');
  assert.equal(requests.length, 2);
  assert.equal(Object.hasOwn(requests[1].body.variables.input, 'stateId'), false);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'back');
  assert.equal((await ctx.read()).lane, 'someday');
});

test('take-on behind a conflicting lane move keeps its own fresh guard', async t => {
  const ctx = await started(t, 'open-a');
  const held = ctx.fake.hold('Issues');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next' });
  await deadline(held.waitUntilHeld);
  const item = await ctx.hub.linearBoard.project(project);
  const saved = (await ctx.hub.linearBoard.store.get(item.key)).issues.first.record;
  ctx.fake.data.issues[0].state = { id: 'back' };
  const record = { ...saved, state_id: 'back', updated_at: '2026-02-01T00:00:00Z' };
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await require('../app/boards').moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'active' }] });
  await ctx.take((await ctx.read()).issue.seen);
  held.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('take-on held before its guard ignores a teammate’s unrelated label', async t => {
  const ctx = await started(t);
  const seen = (await ctx.read()).issue.seen;
  const held = ctx.fake.hold('Issues');
  await ctx.take(seen);
  await deadline(held.waitUntilHeld);
  ctx.fake.data.issues[0].labelIds = ['unrelated'];
  held.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['unrelated']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('retrying a take-on in review assigns me without moving the state back', async t => {
  const ctx = await started(t);
  ctx.fake.data.states.push({ id: 'review', name: 'Review', type: 'started', position: 3, team: { id: 'team-a' } });
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  const seen = (await ctx.read()).issue.seen;
  ctx.fake.data.issues[0].assignee = { id: 'third' };
  ctx.fake.data.issues[0].state = { id: 'review' };
  await ctx.take(seen);
  await until(async () => Boolean((await ctx.read()).issue.problem));
  await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'take-on' });
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'review');
  assert.equal(Object.hasOwn(ctx.fake.requests('UpdateIssue')[0].body.variables.input, 'stateId'), false);
});

test('restart hands over the same saved take-on request and key', async t => {
  const ctx = await started(t);
  const workspace = ctx.hub.linear.items.get('workspace');
  const add = workspace.writes.add;
  workspace.writes.add = async () => { const error = new Error('unavailable'); error.kind = 'linear-error'; throw error; };
  await ctx.take((await ctx.read()).issue.seen);
  const item = await ctx.hub.linearBoard.project(project);
  const sending = (await ctx.hub.linearBoard.store.get(item.key)).changes.first.sending;
  assert.ok(sending.key.startsWith('board:'));
  assert.equal(sending.request.input.state_id, 'open-a');
  workspace.writes.add = add;
  clearInterval(ctx.hub.linearTimer);
  await ctx.hub.close();
  const restarted = new Hub({ stateDir: ctx.hub.stateDir, origins: { loopback: ORIGIN }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  const boards = require('../app/boards');
  await until(async () => !(await boards.getBoard(restarted, project)).items.find(row => row.id === 'linked').issue.waiting);
  const writes = await restarted.linear.forProject({ machine: 'hub', project: '/project' });
  assert.ok(writes.writes.get(sending.key));
  const sent = ctx.fake.requests('UpdateIssue');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.variables.input.stateId, sending.request.input.state_id);
  assert.equal(sent[0].body.variables.input.assigneeId, sending.request.input.assignee_id);
});

test('take-on includes a chosen category when its seen labels still match', async t => {
  const ctx = await started(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  let seen = (await ctx.read()).issue.seen;
  await ctx.hub.linearBoard.takeOn({ ...project, thread: 'linked', seen, category: group.id });
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['label']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('take-on leaves a newly changed matching label alone', async t => {
  const ctx = await started(t);
  const boards = require('../app/boards');
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  const second = (await boards.createGroup(ctx.hub, { ...project, name: 'Second' })).group;
  ctx.fake.data.labels.push({ id: 'second-label', name: 'Second', team: { id: 'team-a' } });
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  const seen = (await ctx.read()).issue.seen;
  ctx.fake.data.issues[0].labelIds = ['label'];
  ctx.fake.data.issues[0].updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await ctx.hub.linearBoard.takeOn({ ...project, thread: 'linked', seen, category: second.id });
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['label']);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('a teammate taking a started item produces a dismissible note and it can be taken back', async t => {
  const ctx = await started(t, 'open-a');
  const item = await ctx.hub.linearBoard.project(project);
  const row = ctx.fake.data.issues[0];
  row.assignee = { id: 'person' };
  row.updatedAt = '2026-02-01T00:00:00Z';
  let record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  row.assignee = { id: 'other' };
  row.updatedAt = '2026-02-02T00:00:00Z';
  record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.deepEqual((await ctx.read()).issue.problem, { field: 'owner', kind: 'taken', name: 'Other' });
  const see = async (assignee, updatedAt) => {
    row.assignee = assignee && { id: assignee };
    row.updatedAt = updatedAt;
    const seen = await (await ctx.hub.linearBoard.handle(item)).issue('first');
    await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record: seen, workspace_id: 'workspace', current: () => true });
    return (await ctx.read()).issue.problem;
  };
  ctx.fake.data.people.push({ id: 'third', name: 'Third', teamIds: ['team-a'] });
  await ctx.hub.linearBoard.sync.request(item);
  assert.equal((await see('third', '2026-02-03T00:00:00Z')).name, 'Third');
  assert.equal(await see('person', '2026-02-04T00:00:00Z'), null);
  assert.equal((await see('other', '2026-02-05T00:00:00Z')).name, 'Other');
  await boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: 'first', field: 'owner' });
  assert.equal((await ctx.read()).issue.problem, null);
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'person', seen: (await ctx.read()).issue.seen });
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(row.assignee.id, 'person');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal((await ctx.read()).issue.problem, null);
});

test('a label event still places a category while a take-on has no category wish', async t => {
  const ctx = await started(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  const seen = (await ctx.read()).issue.seen;
  const held = ctx.fake.hold('Issues');
  await ctx.take(seen);
  await deadline(held.waitUntilHeld);
  ctx.fake.data.issues[0].labelIds = ['label'];
  const saved = (await ctx.hub.linearBoard.store.get(item.key)).issues.first.record;
  const record = { ...saved, label_ids: ['label'], updated_at: '2026-02-01T00:00:00Z' };
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await ctx.read()).group, group.id);
  held.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal((await ctx.read()).group, group.id);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
});

test('a full read also records that a teammate took a started item', async t => {
  const ctx = await started(t, 'open-a');
  const item = await ctx.hub.linearBoard.project(project);
  const row = ctx.fake.data.issues[0];
  row.assignee = { id: 'person' };
  row.updatedAt = '2026-02-01T00:00:00Z';
  let record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  row.assignee = { id: 'other' };
  row.updatedAt = '2026-02-02T00:00:00Z';
  await ctx.hub.linearBoard.sync.request(item);
  assert.equal((await ctx.read()).issue.problem.kind, 'taken');
});

test('take-on uses the state freshly read after an earlier unrelated state edit', async t => {
  const ctx = await started(t, 'open-a');
  const initial = (await ctx.read()).issue.seen;
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.issues[0].state = { id: 'back' };
  ctx.fake.data.issues[0].updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await require('../app/boards').moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'active' }] });
  const fresh = (await ctx.read()).issue.seen;
  assert.notEqual(initial.state_id, fresh.state_id);
  await ctx.take(fresh);
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('moving a thread while its take-on is being sent is not a conflict', async t => {
  const ctx = await started(t);
  const hold = ctx.fake.hold('UpdateIssue');
  const seen = (await ctx.read()).issue.seen;
  await ctx.take(seen);
  await deadline(hold.waitUntilHeld);
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen });
  hold.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal((await ctx.read()).issue.problem, null);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal((await ctx.read()).lane, 'up_next');
});

test('giving the issue back while a take-on waits leaves it with the teammate', async t => {
  const ctx = await started(t, 'open-a');
  const hold = ctx.fake.hold('UpdateIssue');
  const seen = (await ctx.read()).issue.seen;
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen });
  await deadline(hold.waitUntilHeld);
  await ctx.take(seen);
  assert.equal((await ctx.read()).issue.assignee.id, 'person');
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'other', seen });
  assert.equal((await ctx.read()).issue.assignee.id, 'other');
  hold.release();
  await until(async () => !(await ctx.read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'other');
  assert.equal((await ctx.read()).issue.problem, null);
});

function allowThreadCreation(ctx) {
  ctx.hub.call = async (_machine, route) => {
    if (route.startsWith('/v1/projects?check=')) return { checked: { ok: true, path: '/project' } };
    throw Object.assign(new Error('machine unavailable'), { status: 503 });
  };
}

test('starting from an issue links the thread and sends one combined take-on', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  const source = (await board()).items.find(row => row.is_issue);
  ctx.fake.data.issues[0].state = { id: 'back' };
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Start work', linear: { issue_id: 'first', seen: source.issue.seen } });
  assert.equal(result.status, 201);
  const id = result.body.id;
  await until(async () => (await board()).items.find(row => row.id === id)?.issue?.waiting === false);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal((await board()).items.find(row => row.id === id).lane, 'active');
});

test('a changed owner stops a start until the new seen values are accepted', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  const body = { ...project, message: 'Start work', linear: { issue_id: 'first', seen } };
  const conflict = await appRoute(ctx, 'POST', 'threads', body);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error, 'owner-changed');
  assert.equal(conflict.body.owner.id, 'other');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  const accepted = await appRoute(ctx, 'POST', 'threads', { ...body, linear: { issue_id: 'first', seen: conflict.body.seen } });
  assert.equal(accepted.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
});

test('saving an issue for later keeps its lane and sends nothing', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  ctx.fake.data.issues[0].state = { id: 'next' };
  const seen = (await require('../app/boards').getBoard(ctx.hub, project)).items[0].issue.seen;
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, stub: true, message: 'Save idea', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  const row = (await require('../app/boards').getBoard(ctx.hub, project)).items.find(value => value.id === result.body.id);
  assert.equal(row.lane, 'up_next');
  assert.equal(row.issue.id, 'first');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('starting refuses issues that moved, finished, disappeared or were linked', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const row = ctx.fake.data.issues[0];
  const seen = (await require('../app/boards').getBoard(ctx.hub, project)).items[0].issue.seen;
  const request = () => appRoute(ctx, 'POST', 'threads', { ...project, message: 'Start work', linear: { issue_id: 'first', seen } });
  row.team = { id: 'team-b' };
  assert.equal((await request()).body.reason, 'moved');
  row.team = { id: 'team-a' };
  row.state = { id: 'done-a' };
  assert.equal((await request()).body.reason, 'finished');
  row.state = { id: 'open-a' };
  row.trashed = true;
  assert.equal((await request()).body.reason, 'deleted');
  row.trashed = false;
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  assert.equal((await request()).body.reason, 'linked');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('an issue which left the followed set can still be taken while it remains in scope', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const seen = (await require('../app/boards').getBoard(ctx.hub, project)).items[0].issue.seen;
  ctx.fake.data.issues[0].creator = { id: 'other' };
  ctx.fake.data.issues[0].assignee = null;
  const conflict = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen } });
  assert.equal(conflict.body.error, 'owner-changed');
  const accepted = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen: conflict.body.seen } });
  assert.equal(accepted.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
});

test('a category chosen at start is combined with take-on and newer Linear labels win', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const chosen = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  ctx.fake.data.labels.push({ id: 'other-label', name: 'Other category', isGroup: false, team: { id: 'team-a' } });
  const other = (await boards.createGroup(ctx.hub, { ...project, name: 'Other category' })).group;
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  ctx.fake.data.issues[0].labelIds = ['other-label'];
  ctx.fake.data.issues[0].assignee = null;
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', group: chosen.id,
    linear: { issue_id: 'first', seen: { ...seen, assignee_id: null } } });
  assert.equal(result.status, 201);
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id)?.issue?.waiting === false);
  const row = (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === result.body.id);
  assert.equal(row.group, other.id);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['other-label']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(Object.hasOwn(ctx.fake.requests('UpdateIssue')[0].body.variables.input, 'addedLabelIds'), false);
});

test('a link made as a thread starts leaves the new thread unlinked', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  await thread(ctx, 'other-thread');
  const start = ctx.hub.linearBoard.start.bind(ctx.hub.linearBoard);
  ctx.hub.linearBoard.start = async (...args) => {
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'other-thread', issue: 'first' });
    return start(...args);
  };
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  const rows = (await boards.getBoard(ctx.hub, project)).items;
  assert.equal(rows.find(row => row.id === 'other-thread').issue.id, 'first');
  assert.equal(rows.find(row => row.id === result.body.id).issue, undefined);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('an offline start uses the browser guard and sends after Linear returns', async t => {
  const ctx = await linkedSetup(t, { outageWorkspace: true });
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  ctx.fake.data.issues[0].state = { id: 'back' };
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace-outage', current: () => true });
  const source = (await boards.getBoard(ctx.hub, project)).items[0];
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.outage(true);
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen: source.issue.seen } });
  assert.equal(result.status, 201);
  assert.equal((await boards.getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id).issue.waiting, true);
  ctx.fake.outage(false);
  ctx.advance(300000);
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id)?.issue?.waiting === false);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
});

test('a chosen category is sent with the start in one Linear update', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', group: group.id, linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  const sent = ctx.fake.requests('UpdateIssue')[0].body.variables.input;
  assert.equal(sent.assigneeId, 'person');
  assert.deepEqual(sent.addedLabelIds, ['label']);
});

async function linkedIdea(t, { owner = null, state = 'back', extra = {} } = {}) {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  ctx.fake.data.issues[0].state = { id: state };
  ctx.fake.data.issues[0].assignee = owner ? { id: owner } : null;
  await thread(ctx, 'idea', { stub: true, sessions: [], context: 'Idea', ...extra });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea', issue: 'first' });
  return ctx;
}

test('opening a linked idea takes it on once and checks a changed owner', async t => {
  const ctx = await linkedIdea(t);
  const boards = require('../app/boards');
  const seen = (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'idea').issue.seen;
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  const conflict = await appRoute(ctx, 'POST', 'threads/idea/open', { linear: { seen } });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error, 'owner-changed');
  assert.equal((await ctx.hub.thread('idea')).sessions.length, 0);
  const opened = await appRoute(ctx, 'POST', 'threads/idea/open', { linear: { seen: conflict.body.seen } });
  assert.equal(opened.status, 200);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  await until(async () => !(await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'idea').issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('an idea waiting on its parent sends nothing until started anyway', async t => {
  const ctx = await linkedIdea(t, { extra: { depends_on_parent: true, ready: false, parent: 'parent' } });
  await thread(ctx, 'parent');
  const boards = require('../app/boards');
  const lane = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'idea').lane;
  const waiting = await appRoute(ctx, 'POST', 'threads/idea/open', {});
  assert.equal(waiting.body.waiting, true);
  assert.equal(await lane(), 'backlog');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  const opened = await appRoute(ctx, 'POST', 'threads/idea/open', { start_now: true });
  assert.equal(opened.status, 200);
  assert.equal(await lane(), 'active');
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
});

test('opening an idea with a finished issue sends nothing', async t => {
  const ctx = await linkedIdea(t);
  ctx.fake.data.issues[0].state = { id: 'done-a' };
  const result = await appRoute(ctx, 'POST', 'threads/idea/open', {});
  assert.equal(result.status, 200);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a coordinator opens a linked package member in Active and moves its issue forward', async t => {
  for (const state of ['back', 'open-a']) {
    const ctx = await linkedIdea(t, { state });
    const coordinator = await thread(ctx, 'coordinator', { sessions: [{ name: 'package-lead', role: 'lead', live: true }],
      package: { rev: 1, confirmed_rev: 1, items: [{ id: 'part', title: 'Part', scope: 'Scope', needs: [], thread: 'idea' }] } });
    const member = await ctx.hub.thread('idea');
    member.package_of = coordinator.id;
    member.package_item = 'part';
    await ctx.hub.save(member);
    const opened = await require('../app/packages').dispatch(ctx.hub, { calling_session: 'package-lead', action: 'open', item: 'part' });
    assert.equal(opened.thread, 'idea');
    await until(() => ctx.fake.requests('UpdateIssue').length === 1);
    const sent = ctx.fake.requests('UpdateIssue')[0].body.variables.input;
    const row = (await require('../app/boards').getBoard(ctx.hub, project)).items.find(value => value.id === 'idea');
    assert.equal(row.lane, 'active');
    assert.equal(sent.assigneeId, 'person');
    if (state === 'back') assert.equal(sent.stateId, 'open-a');
    else assert.equal(Object.hasOwn(sent, 'stateId'), false);
  }
});

test('the project lead takes an unowned idea but leaves a teammate’s issue alone', async t => {
  for (const owner of [null, 'person', 'other']) {
    const ctx = await linkedIdea(t, { owner });
    await require('../app/settings').update(ctx.hub, value => { value.project_leads = 'on'; });
    await thread(ctx, 'project-lead', { project_lead: true, active_lead: 'project-lead-session',
      sessions: [{ name: 'project-lead-session', role: 'lead', live: true, ready: true, status: 'ready', machine: 'hub', worktree: '/worktrees/project-lead-project-lead' }] });
    const result = await require('../app/project-lead-actions').dispatch(ctx.hub,
      { calling_session: 'project-lead-session', action: 'open-stub', thread: 'idea' }, 'hub');
    assert.equal(result.id, 'idea');
    if (owner !== 'other') await until(() => ctx.fake.requests('UpdateIssue').length === 1);
    else assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
    assert.equal(ctx.fake.data.issues[0].assignee?.id, owner || 'person');
  }
});

test('retrying a failed first launch does not take on the issue again', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const ctx = await linkedSetup(t, { machine });
  machine.startFailure = () => ({ status: 422, body: { error: 'cannot start' } });
  ctx.fake.data.issues[0].state = { id: 'back' };
  ctx.fake.data.issues[0].assignee = null;
  const seen = { assignee_id: null, state_id: 'back', label_ids: [] };
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  assert.equal((await ctx.hub.thread(result.body.id)).sessions[0].status, 'failed');
  machine.startFailure = null;
  const retry = await appRoute(ctx, 'POST', `threads/${result.body.id}/restart`, {});
  assert.equal(retry.status, 201);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('taking anyway succeeds while the locally saved owner is still me', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const before = (await require('../app/boards').getBoard(ctx.hub, project)).items[0].issue.seen;
  assert.equal(before.assignee_id, 'person');
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work',
    linear: { issue_id: 'first', seen: { ...before, assignee_id: 'other' } } });
  assert.equal(result.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
});

test('a changed label set with no match keeps the category chosen at start', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const chosen = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  ctx.fake.data.issues[0].labelIds = ['label'];
  ctx.fake.data.issues[0].assignee = null;
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  const seen = (await boards.getBoard(ctx.hub, project)).items.find(row => row.is_issue).issue.seen;
  ctx.fake.data.issues[0].labelIds = [];
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', group: chosen.id, linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  const row = (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === result.body.id);
  assert.equal(row.group, chosen.id);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, []);
  assert.equal(Object.hasOwn(ctx.fake.requests('UpdateIssue')[0].body.variables.input, 'addedLabelIds'), false);
});

test('an offline start guards with the browser values rather than the saved owner', async t => {
  const ctx = await linkedSetup(t, { outageWorkspace: true });
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  ctx.fake.data.issues[0].state = { id: 'back' };
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace-outage', current: () => true });
  const source = (await boards.getBoard(ctx.hub, project)).items[0];
  assert.equal(source.issue.seen.assignee_id, 'person');
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.outage(true);
  const seen = { ...source.issue.seen, assignee_id: 'other' };
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  ctx.fake.outage(false);
  ctx.advance(300000);
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id)?.issue?.problem);
  const row = (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === result.body.id);
  assert.equal(row.issue.problem.field, 'take-on');
  assert.equal(row.lane, 'active');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  assert.equal(ctx.fake.data.issues[0].state.id, 'back');
});

test('browser input cannot supply checked Linear context', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work',
    _linear_context: { item: { key: 'fake' }, record: { id: 'first' }, seen: {} } });
  assert.equal(result.status, 201);
  const row = (await require('../app/boards').getBoard(ctx.hub, project)).items.find(value => value.id === result.body.id);
  assert.equal(row.issue, undefined);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('starting a permanently deleted issue removes its card and reports deletion', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  ctx.fake.data.issues.splice(0, 1);
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 409);
  assert.equal(result.body.reason, 'deleted');
  assert.equal((await boards.getBoard(ctx.hub, project)).items.some(row => row.issue?.id === 'first'), false);
});

test('a newly added completed state is recognized before starting or opening', async t => {
  for (const opening of [false, true]) {
    const ctx = opening ? await linkedIdea(t) : await linkedSetup(t);
    if (!opening) allowThreadCreation(ctx);
    const boards = require('../app/boards');
    const source = (await boards.getBoard(ctx.hub, project)).items.find(row => opening ? row.id === 'idea' : row.is_issue);
    ctx.fake.data.states.push({ id: 'new-done', name: 'New done', type: 'completed', position: 9, team: { id: 'team-a' } });
    ctx.fake.data.issues[0].state = { id: 'new-done' };
    ctx.fake.data.issues[0].assignee = { id: 'other' };
    const result = opening
      ? await appRoute(ctx, 'POST', 'threads/idea/open', { linear: { seen: source.issue.seen } })
      : await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Work', linear: { issue_id: 'first', seen: source.issue.seen } });
    assert.equal(result.status, opening ? 200 : 409);
    if (!opening) assert.equal(result.body.reason, 'finished');
    assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  }
});

test('saving for later keeps the category on the page when Linear labels changed', async t => {
  const ctx = await linkedSetup(t);
  allowThreadCreation(ctx);
  const boards = require('../app/boards');
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  const chosen = (await boards.createGroup(ctx.hub, { ...project, name: 'Chosen' })).group;
  const seen = (await boards.getBoard(ctx.hub, project)).items[0].issue.seen;
  ctx.fake.data.issues[0].labelIds = ['label'];
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, stub: true, message: 'Save idea', group: chosen.id, linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  assert.equal((await boards.getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id).group, chosen.id);
});

test('an agent opening an idea whose issue is finished sends nothing and does not read Linear', async t => {
  const ctx = await linkedIdea(t, { state: 'done-a' });
  const reads = ctx.fake.requests('Issue').length;
  await ctx.hub.openStub('idea', {});
  assert.equal((await ctx.hub.thread('idea')).sessions.length, 1);
  assert.equal(ctx.fake.requests('Issue').length, reads);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('archiving a linked thread sends nothing', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await ctx.hub.save({ ...await ctx.hub.thread('linked'), archived: true });
  const item = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(item);
  const board = await require('../app/boards').getBoard(ctx.hub, project);
  assert.deepEqual(board.items.map(row => row.id), ['linear:first']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('an unstarted part cannot be linked or started', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart } = require('../app/linear-board/store');
  await owner.store.change(item.key, draft => { draft.updates.parts.c = { p: { ...emptyPart(), issue_id: 'first' } }; });
  const expected = { status: 409, message: "The package's coordinator starts this part." };
  await assert.rejects(owner.link({ ...project, thread: 'linked', issue: 'first' }), expected);
  await assert.rejects(owner.checkStart({ ...project, linear: { issue_id: 'first' } }), expected);
});

test('an unexpected issue read failure lets a linked idea open', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'idea', { stub: true, sessions: [] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea', issue: 'first' });
  const owner = ctx.hub.linearBoard, handle = owner.handle;
  t.after(() => { owner.handle = handle; });
  owner.handle = async item => ({ ...await handle.call(owner, item), issue: async () => { throw Object.assign(new Error('unexpected'), { kind: 'linear-error' }); } });
  const checked = await owner.checkOpen('idea');
  assert.equal(checked.click, true);
  assert.equal(checked.skip, undefined);
  assert.equal(checked.issue, 'first');
});

test('retrying reopen leaves a teammate’s later state alone', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const changes = require('../app/linear-board/changes');
  const raw = ctx.fake.data.issues[0];
  raw.state = { id: 'done-a' };
  await owner.sync.request(item);
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'started', { state_id: 'done-a' }));
  await changes.handOver(owner, item, 'first');
  await until(async () => Boolean((await owner.store.get(item.key)).problems.first));
  raw.state = { id: 'back' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await owner.handle(item)).issue('first');
  await owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await owner.retry({ ...project, issue: 'first', field: 'finish' });
  assert.equal(raw.state.id, 'back');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal((await owner.store.get(item.key)).changes.first.sending, null);
  assert.equal((await owner.store.get(item.key)).problems.first, undefined);
});

test('a finish preserves the state guard of a waiting take-on', () => {
  const changes = require('../app/linear-board/changes');
  const entry = { changes: { first: { sending: { wishes: {} }, waiting: {
    wishes: { take_on: {} }, expect: { state_id: 'open-a', assignee_id: null }, place: null
  }, settled: {} } } };
  changes.finish(entry, 'first', 'completed');
  assert.equal(entry.changes.first.waiting.expect.state_id, 'open-a');
});

test('a newer finish wins when the earlier finish conflicts', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  ctx.fake.data.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team: { id: 'team-a' } });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.sync.request(item);
  const changes = require('../app/linear-board/changes');
  await owner.store.change(item.key, draft => {
    changes.finish(draft, 'first', 'completed');
    changes.finish(draft, 'first', 'canceled');
  });
  const raw = ctx.fake.data.issues[0];
  raw.state = { id: 'next' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  await changes.handOver(owner, item, 'first');
  await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
  assert.equal(raw.state.id, 'cancel');
});

test('a Linear event during a finish does not move the thread', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const boards = require('../app/boards');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'active' }] });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const changes = require('../app/linear-board/changes');
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'completed'));
  const raw = ctx.fake.data.issues[0];
  raw.state = { id: 'back' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await owner.handle(item)).issue('first');
  await owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked').lane, 'active');
});

test('a handoff reservation and ordinary Link and Start compete at the same board boundary', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  const actions = require('../app/linear-board/actions');
  const boardKey = (await owner.project(project)).key;
  const pickup = { board_key: boardKey, workspace_id: 'workspace', issue_id: 'first', assignee_id: 'person', digest: 'file-one' };
  const target = await thread(ctx, 'handoff');
  const ordinary = await thread(ctx, 'ordinary');
  const checked = await owner.checkStart({ ...project, linear: { issue_id: 'first' } });
  assert.equal(checked.failure, undefined);
  const outcomes = await Promise.allSettled([
    actions.admitHandoff(owner, target, pickup),
    actions.admitHandoff(owner, ordinary, { ...pickup, digest: 'file-two' })
  ]);
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(row => row.status === 'rejected').reason.kind, 'linear-link-conflict');
  const [held] = Object.values((await owner.store.get(boardKey)).handoff_reservations);
  const loser = held.thread === target.id ? ordinary : target;
  assert.equal((await owner.checkStart({ ...project, linear: { issue_id: 'first' } })).failure.reason, 'linked');
  await owner.start(loser, checked);
  assert.deepEqual((await owner.store.get(boardKey)).links, {});
  await assert.rejects(owner.link({ ...project, issue: 'first', thread: loser.id }), /handoff is reserving/);

  await actions.releaseHandoff(owner, { id: held.thread }, held);
  await owner.link({ ...project, issue: 'first', thread: loser.id });
  assert.equal((await owner.store.get(boardKey)).links[loser.id].issue_id, 'first');
  await assert.rejects(actions.admitHandoff(owner, { ...project, id: held.thread }, held), { kind: 'linear-link-conflict' });
  const { issue } = require('./helpers/linear-board');
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'));
  await assert.rejects(actions.admitHandoff(owner, loser, { ...pickup, issue_id: 'second' }, { returning: true }), { kind: 'linear-link-conflict' });
});

test('a connected project can bind a downloaded handoff before configuring its board', async t => {
  const { setup, issue } = require('./helpers/linear-board');
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.issues.push(issue('first', 'team-a', 'open-a', 'person', 'person'));
  const owner = ctx.hub.linearBoard;
  const actions = require('../app/linear-board/actions');
  const boardKey = (await owner.project(project)).key;
  assert.equal(await owner.store.get(boardKey), null);
  const target = await thread(ctx, 'download');
  const pickup = { board_key: boardKey, workspace_id: 'workspace', issue_id: 'first', assignee_id: 'person', digest: 'download' };
  await actions.admitHandoff(owner, target, pickup);
  await actions.commitHandoff(owner, target, pickup);
  await actions.releaseHandoff(owner, target, pickup);
  const saved = await owner.store.get(boardKey);
  assert.equal(saved.on, false);
  assert.deepEqual(saved.links[target.id], { issue_id: 'first', round: 1 });
});

test('manual download imports into a connected project following a different team', async t => {
  const { issue } = require('./helpers/linear-board');
  const ctx = await linkedSetup(t);
  ctx.fake.data.states.push({ id: 'back-b', name: 'Backlog', type: 'backlog', position: 0, team: { id: 'team-b' } });
  ctx.fake.data.issues.push(issue('outside', 'team-b', 'back-b', 'person', 'person'));
  const { hub } = ctx;
  const id = '0123456789ae', claim = 'b'.repeat(40);
  const file = { format: 'wheelchair-handoff', version: 7, exported_at: '2026-01-01T00:00:00Z',
    thread: { id, title: 'Outside the followed team', slug: 'handoff' }, repository: 'github.com/o/r',
    branch: `wc/${id}`, head: 'a'.repeat(40), stage: 'approved', history: [],
    linear: { workspace_id: 'workspace', issue_id: 'outside', assignee_id: 'person', export_id: 'export' }
  };
  const ordinary = await thread(ctx, 'ordinary');
  const { key } = await hub.linearBoard.project(project);
  assert.equal((await hub.linearBoard.store.get(key)).follow.id, 'team-a');
  await assert.rejects(hub.linearBoard.link({ ...project, issue: 'outside', thread: ordinary.id }), /outside the followed set/);

  hub.call = async () => ({ checked: { ok: true, path: project.project } });
  hub.client.call = require('./helpers/handoff-plan.js').call();
  hub.client.handoff = async (_, { action }) => ({
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, checked_out: [] }, 'claim-commit': { sha: claim }, 'claim-push': { result: 'landed' },
    running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { result: 'ok' }
  })[action];
  const upload = Buffer.from(JSON.stringify(file));
  hub.linearHandoffs = { async verifyPickup(input) {
    assert.deepEqual(input.linear, file.linear);
    assert.equal(input.digest, require('node:crypto').createHash('sha256').update(upload).digest('hex'));
    return true;
  } };
  let starts = 0;
  hub.restartLead = async () => {
    assert.deepEqual((await hub.linearBoard.store.get(key)).links[id], { issue_id: 'outside', round: 1 });
    starts++;
  };
  const { importHandoff } = require('../app/handoff-import');
  assert.deepEqual(await importHandoff(hub, upload, project.machine, project.project), { outcome: 'created', id, claim_sha: claim });
  assert.equal(starts, 1);
  assert.equal((await require('../app/boards').getBoard(hub, project)).items.find(row => row.id === id).lane, 'active');
  await until(() => ctx.fake.data.issues.find(row => row.id === 'outside').state.id === 'open-b');
  assert.deepEqual((await hub.linearBoard.store.get(key)).handoff_reservations, {});
});

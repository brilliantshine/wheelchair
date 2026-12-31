'use strict';

process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { runDir } = require('../../test-support/run-dir');

const { Readable } = require('node:stream');
const { Hub } = require('../app/hub');
const linearRoutes = require('../app/linear/routes');
const boardRoutes = require('../app/linear-board/routes');
const { startFakeLinear } = require('./helpers/linear');
const ORIGIN = 'http://127.0.0.1:4567';
const project = { machine: 'hub', project: '/project' };

async function setup(t, { machineName = 'hub' } = {}) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-board-'));
  let time = Date.now();
  const now = () => time;
  const fake = await startFakeLinear({ now });
  const holds = [];
  const hold = fake.hold.bind(fake);
  fake.hold = op => {
    const value = hold(op);
    holds.push(value);
    return value;
  };
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const hub = new Hub({ stateDir: dir, origins: { loopback: ORIGIN }, codeVersion: 'test', now, linearTickInterval: 10 });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ [machineName]: { name: machineName, address: '127.0.0.1', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 7374 }));
  hub.linear.baseUrl = fake.url;
  hub.linear.attempts.client.baseUrl = fake.url;
  await hub.init();
  t.after(async () => {
    for (const held of holds) held.release();
    await hub.close();
    await fake.close();
  });
  async function signin(action, value) {
    const req = Readable.from([Buffer.from(JSON.stringify(value))]);
    req.method = 'POST'; req.headers = { origin: ORIGIN };
    let result;
    await linearRoutes.handle(hub, req, {}, new URL(ORIGIN), ['settings', 'linear', action], (_, status, body) => { result = { status, body }; });
    return result.body;
  }
  const start = await signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  return { hub, fake, signin, advance(ms) { time += ms; } };
}
async function boardRoute(ctx, method, action, body = {}) {
  const [route, raw] = action.split('?');
  const query = new URLSearchParams({ ...project, ...Object.fromEntries(new URLSearchParams(raw || '')) });
  let result;
  await boardRoutes.handle(ctx.hub, { method }, {}, new URL(`${ORIGIN}/?${query}`), ['linear-board', ...route.split('/')], body, (_, status, value) => { result = { status, body: value }; });
  return result.body;
}

async function until(check) {
  const deadline = Date.now() + 3000;
  while (!await check()) {
    if (Date.now() >= deadline) throw Error('condition not reached');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
async function deadline(promise, label = 'held request') {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), 5000); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function issue(id, team, state, assignee, creator) {
  return { id, identifier: `ABC-${id}`, url: `https://example.invalid/${id}`, title: `Issue ${id}`, description: 'Description', team: { id: team }, state: { id: state }, assignee: assignee && { id: assignee }, creator: creator && { id: creator }, labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null };
}

async function linkedSetup(t, options) {
  const ctx = await setup(t, options);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 2, team: { id: 'team-a' } }, { id: 'back', name: 'Back', type: 'backlog', position: 3, team: { id: 'team-a' } });
  ctx.fake.data.people.push({ id: 'person', name: 'Person', teamIds: ['team-a'] }, { id: 'other', name: 'Other', teamIds: ['team-a'] });
  ctx.fake.data.issues.push(issue('first', 'team-a', 'open-a', 'person', 'person'));
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const boards = require('../app/boards');
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.length === 1);
  return ctx;
}
async function thread(ctx, id, extra = {}) {
  const record = { ...require('../app/threads').emptyThread(project), id, ...extra };
  await ctx.hub.save(record);
  return record;
}

async function appRoute(ctx, method, route, value = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = method; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../app/routes').handle(ctx.hub, req, response, new URL(ORIGIN + '/wheelchair/api/' + route), false);
  return { status, body };
}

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
  assert.equal((await ctx.read()).lane, 'active');
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.issues[0].labelIds = ['unrelated'];
  ctx.fake.data.issues[0].updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await ctx.read()).lane, 'active');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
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

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { Store } = require('../app/linear-board/store');
const { runDir } = require('../../test-support/run-dir');

test('board store serializes changes and keeps private state in memory', async () => {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-board-store-'));
  const state = new State(dir);
  await state.init();
  const store = new Store({ stateDir: dir, state });
  const key = JSON.stringify(['hub', '/project']);
  await Promise.all(Array.from({ length: 10 }, () => store.change(key, async entry => {
    const rev = entry.rev;
    await new Promise(resolve => setImmediate(resolve));
    entry.rev = rev + 1;
  })));
  assert.equal((await store.get(key)).rev, 10);
  const file = path.join(dir, 'linear', 'boards.json');
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  await fs.writeFile(file, '{}');
  assert.equal((await store.get(key)).rev, 10);
});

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
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL;
  process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, origins: { loopback: ORIGIN }, codeVersion: 'test', now, linearTickInterval: 10 });
  if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL;
  else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous;
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ [machineName]: { name: machineName, address: '127.0.0.1', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 7374 }));
  await hub.init();
  hub.linear.baseUrl = fake.url;
  t.after(async () => { await hub.close(); await fake.close(); });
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

test('settings require a choice and validate revision and per-team lane mappings', async t => {
  const ctx = await setup(t);
  ctx.fake.data.teams.push({ id: 'one', name: 'One', key: 'ONE' }, { id: 'two', name: 'Two', key: 'TWO' });
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['one', 'two'] });
  ctx.fake.data.states.push({ id: 'start', name: 'Doing', type: 'started', position: 1, team: { id: 'one' } },
    { id: 'back', name: 'Backlog', type: 'backlog', position: 2, team: { id: 'one' } },
    { id: 'other', name: 'Other', type: 'started', position: 1, team: { id: 'two' } });
  const base = { ...project, rev: 0, on: true, follow: null };
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', base), { status: 400 });
  const team = await boardRoute(ctx, 'PUT', 'settings', { ...base, follow: { kind: 'team', id: 'one' } });
  assert.equal(team.on, true);
  assert.deepEqual(team.teams[0].lanes, { active: 'start', up_next: null, backlog: 'back', someday: null });
  assert.deepEqual(await boardRoute(ctx, 'GET', 'settings'), team);
  const both = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: team.rev, follow: { kind: 'project', id: 'both' } });
  assert.equal(both.teams.length, 2);
  const lanes = Object.fromEntries(both.teams.map(row => [row.id, row.lanes]));
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, rev: both.rev, follow: { kind: 'project', id: 'both' }, lanes: { ...lanes, one: { ...lanes.one, someday: 'start' } } }), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, rev: both.rev, follow: { kind: 'project', id: 'both' }, lanes: { ...lanes, one: { ...lanes.one, active: 'other' } } }), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, rev: team.rev, follow: { kind: 'team', id: 'one' } }), { status: 409 });
  assert.equal(ctx.fake.requests('UpdateIssue').length + ctx.fake.requests('CreateIssue').length, 0);
});

test('choices read every page of teams and projects', async t => {
  const ctx = await setup(t);
  for (let i = 0; i < 55; i++) {
    ctx.fake.data.teams.push({ id: `t${i}`, name: `Team ${i}`, key: `T${i}` });
    ctx.fake.data.projects.push({ id: `p${i}`, name: `Project ${i}` });
  }
  const choices = await boardRoute(ctx, 'GET', 'choices');
  assert.equal(choices.teams.length, 55);
  assert.equal(choices.projects.length, 55);
  assert.equal(choices.teams[54].id, 't54');
  assert.equal(choices.projects[54].id, 'p54');
});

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

test('full read shows only my open followed issues as board cards', async t => {
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.people.push({ id: 'person', name: 'Person' }, { id: 'other', name: 'Other' });
  ctx.fake.data.issues.push(issue('assigned', 'team-a', 'open-a', 'person', 'other'), issue('created', 'team-a', 'open-a', 'other', 'person'), issue('theirs', 'team-a', 'open-a', 'other', 'other'), issue('done', 'team-a', 'done-a', 'person', 'person'), issue('other-team', 'team-b', 'open-b', 'person', 'person'));
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const boards = require('../app/boards');
  let board;
  await until(async () => { board = await boards.getBoard(ctx.hub, project); return board.items.length === 2; });
  assert.deepEqual(board.items.map(item => item.id).sort(), ['linear:assigned', 'linear:created']);
  assert.equal(board.items[0].is_issue, true);
  assert.equal(board.items[0].stage, 'Linear issue');
  assert.equal(board.linear.me.id, 'person');
  assert.equal((await require('../app/routes').listThreads(ctx.hub, true)).some(row => row.id.startsWith('linear:')), false);
  assert.deepEqual(Object.keys(board.items[0].issue).sort(), ['id', 'identifier', 'url', 'title', 'assignee', 'status', 'waiting', 'problem', 'seen'].sort());
});

test('watcher moves an issue card when its Linear state changes and removes it when finished', async t => {
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 2, team: { id: 'team-a' } });
  ctx.fake.data.issues.push(issue('watch', 'team-a', 'open-a', 'person', 'person'));
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const boards = require('../app/boards');
  const board = () => boards.getBoard(ctx.hub, project);
  await until(async () => (await board()).items.length === 1);
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  const row = ctx.fake.data.issues[0];
  row.state = { id: 'next' }; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await board()).items[0]?.lane === 'up_next');
  row.state = { id: 'done-a' }; row.updatedAt = '2026-01-03T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await board()).items.length === 0);
});

async function linkedSetup(t) {
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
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

test('link and unlink preserve running placement and recreate the issue card', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Local' })).group;
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday', group: group.id }] });
  assert.deepEqual(await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' }), { ok: true });
  let board = await boards.getBoard(ctx.hub, project);
  assert.equal(board.items.length, 1);
  assert.equal(board.items[0].lane, 'someday');
  assert.equal(board.items[0].group, group.id);
  assert.equal(board.items[0].issue.id, 'first');
  assert.equal((await appRoute(ctx, 'GET', 'threads/linked')).body.issue.id, 'first');
  assert.deepEqual(await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'linked' }), { ok: true });
  board = await boards.getBoard(ctx.hub, project);
  assert.equal(board.items.find(row => row.is_issue).lane, 'active');
  assert.equal(ctx.fake.requests('UpdateIssue').length + ctx.fake.requests('CreateIssue').length, 0);
});

test('search, one issue and people only expose issues on the board', async t => {
  const ctx = await linkedSetup(t);
  const first = ctx.fake.data.issues[0]; first.identifier = 'ABC-42'; first.number = 42;
  ctx.fake.data.issues.push({ ...issue('done', 'team-a', 'done-a', 'person', 'person'), title: 'Issue first done' });
  const result = await boardRoute(ctx, 'GET', 'issues?text=first');
  assert.deepEqual(result.items.map(row => row.id), ['first', 'done']);
  assert.deepEqual((await boardRoute(ctx, 'GET', 'issues?text=does-not-exist')).items, []);
  assert.equal(result.items[0].linked_to, null);
  assert.equal((await boardRoute(ctx, 'GET', 'issues?text=ABC-42')).items[0].id, 'first');
  await thread(ctx, 'linked', { title: 'Linked item' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  assert.deepEqual((await boardRoute(ctx, 'GET', 'issues?text=42')).items[0].linked_to, { thread_id: 'linked', title: 'Linked item' });
  assert.equal((await boardRoute(ctx, 'GET', 'issues/first')).description, 'Description');
  assert.deepEqual((await boardRoute(ctx, 'GET', 'people?issue=first')).items.map(row => row.id).sort(), ['other', 'person']);
  await assert.rejects(boardRoute(ctx, 'GET', 'issues/missing'), { status: 404 });
  await assert.rejects(boardRoute(ctx, 'GET', 'people?issue=missing'), { status: 404 });
});

test('linked items follow changed states and matching labels but ignore unrelated labels', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const local = (await boards.createGroup(ctx.hub, { ...project, name: 'Local only' })).group;
  ctx.fake.data.states.push({ id: 'cancel', name: 'Canceled', type: 'canceled', position: 8, team: { id: 'team-a' } });
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = () => boards.getBoard(ctx.hub, project);
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  const row = ctx.fake.data.issues[0];
  row.labelIds = ['label']; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.group === group.id);
  row.labelIds = ['label', 'other']; row.title = 'Unrelated label'; row.updatedAt = '2026-01-03T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.issue.title === 'Unrelated label');
  assert.equal((await read()).items.find(item => item.id === 'linked').group, group.id);
  row.labelIds = []; row.updatedAt = '2026-01-04T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.group === null);
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', group: local.id }] });
  row.labelIds = ['unrelated']; row.title = 'Local category'; row.updatedAt = '2026-01-05T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.issue.title === 'Local category');
  assert.equal((await read()).items.find(item => item.id === 'linked').group, local.id);
  row.state = { id: 'done-a' }; row.updatedAt = '2026-01-06T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.issue.status === 'done');
  row.state = { id: 'cancel' }; row.updatedAt = '2026-01-07T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.issue.status === 'cancelled');
  row.state = { id: 'open-a' }; row.updatedAt = '2026-01-08T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await read()).items.find(item => item.id === 'linked')?.issue.status === 'open');
});

test('slow full read does not undo a watcher update or a new link', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  ctx.fake.data.issues.push(issue('leaving', 'team-a', 'open-a', 'person', 'other'));
  ctx.fake.data.issues.push(issue('not-mine', 'team-a', 'open-a', 'other', 'other'));
  await thread(ctx, 'new-link');
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  const hold = ctx.fake.hold('Labels');
  t.after(() => hold.release());
  const item = await ctx.hub.linearBoard.project(project);
  const reading = ctx.hub.linearBoard.sync.request(item);
  await deadline(hold.waitUntilHeld);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'new-link', issue: 'not-mine' });
  const row = ctx.fake.data.issues[0];
  row.title = 'New title'; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'linked')?.issue?.title === 'New title');
  const leaving = ctx.fake.data.issues.find(issue => issue.id === 'leaving');
  leaving.assignee = { id: 'other' }; leaving.updatedAt = '2026-01-03T00:00:00Z'; ctx.advance(61000);
  await until(async () => !(await boards.getBoard(ctx.hub, project)).items.some(item => item.id === 'linear:leaving'));
  hold.release(); await deadline(reading);
  const board = await boards.getBoard(ctx.hub, project);
  assert.equal(board.items.find(item => item.id === 'linked').issue.title, 'New title');
  assert.equal(board.items.find(item => item.id === 'new-link').issue.id, 'not-mine');
  assert.equal(board.items.filter(item => item.is_issue).length, 0);
});

test('a settings change fences a slow full read', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const hold = ctx.fake.hold('Labels'); t.after(() => hold.release());
  const item = await ctx.hub.linearBoard.project(project);
  const reading = ctx.hub.linearBoard.sync.request(item); await deadline(hold.waitUntilHeld);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: true, follow: { kind: 'team', id: 'team-b' } });
  const next = ctx.fake.hold('Issues'); t.after(() => next.release());
  hold.release(); await deadline(reading); await deadline(next.waitUntilHeld);
  const board = await require('../app/boards').getBoard(ctx.hub, project);
  assert.equal(board.items.length, 0);
  assert.equal(board.linear.followed_name, 'Beta');
  assert.equal((await boardRoute(ctx, 'GET', 'settings')).teams[0].states[0].id, 'open-b');
  next.release();
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  assert.equal((await boardRoute(ctx, 'GET', 'settings')).follow.id, 'team-b');
});

test('link rejects duplicates and out-of-scope issues and frees an archived link', async t => {
  const ctx = await linkedSetup(t);
  ctx.fake.data.issues.push(issue('other', 'team-b', 'open-b', 'person', 'person'));
  ctx.fake.data.issues.push(issue('different', 'team-a', 'open-a', 'other', 'other'));
  await thread(ctx, 'one', { title: 'First item' });
  await thread(ctx, 'two');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'one', issue: 'first' });
  await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: 'two', issue: 'first' }), { status: 409, message: 'Already linked to First item.' });
  await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: 'one', issue: 'different' }), { status: 409 });
  await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: 'two', issue: 'other' }), { status: 422 });
  const archived = await ctx.hub.thread('one'); archived.archived = true; await ctx.hub.save(archived);
  const archivedBoard = await require('../app/boards').getBoard(ctx.hub, project);
  assert.equal(archivedBoard.items.find(row => row.id === 'linear:first').issue.id, 'first');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'two', issue: 'first' });
  archived.archived = false; await ctx.hub.save(archived);
  const board = await require('../app/boards').getBoard(ctx.hub, project);
  assert.equal(board.items.find(row => row.id === 'one').issue, undefined);
  assert.equal(board.items.find(row => row.id === 'two').issue.id, 'first');
});

test('full read distinguishes archived linked issues from deleted ones and clears deletion', async t => {
  const ctx = await linkedSetup(t);
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'), issue('card', 'team-a', 'open-a', 'person', 'person'));
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  await until(async () => (await require('../app/boards').getBoard(ctx.hub, project)).items.some(row => row.id === 'linear:card'));
  await thread(ctx, 'one'); await thread(ctx, 'two');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'one', issue: 'first' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'two', issue: 'second' });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.data.issues[0].archivedAt = '2026-01-02T00:00:00Z';
  const deleted = ctx.fake.data.issues.splice(1, 1)[0];
  ctx.fake.data.issues.splice(ctx.fake.data.issues.findIndex(row => row.id === 'card'), 1);
  const key = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(key);
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  assert.equal((await board()).items.find(row => row.id === 'one').issue.status, 'done');
  assert.equal((await board()).items.find(row => row.id === 'two').issue.status, 'deleted');
  assert.equal((await board()).items.some(row => row.id === 'linear:card'), false);
  ctx.fake.data.issues.push(deleted);
  await ctx.hub.linearBoard.sync.request(key);
  assert.equal((await board()).items.find(row => row.id === 'two').issue.status, 'open');
});

test('missing category labels name the teams with no matching label', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  await boards.createGroup(ctx.hub, { ...project, name: 'Local only' });
  let board = await boards.getBoard(ctx.hub, project);
  assert.deepEqual(board.groups.find(row => row.name === 'Label').missing_label_in, []);
  assert.equal(board.groups.find(row => row.name === 'Local only').missing_everywhere, true);
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['team-a', 'team-b'] });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: true, follow: { kind: 'project', id: 'both' } });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  board = await boards.getBoard(ctx.hub, project);
  assert.deepEqual(board.groups.find(row => row.name === 'Label').missing_label_in, ['Beta']);
  assert.equal(board.groups.find(row => row.name === 'Label').missing_everywhere, false);
});

test('turning the board off hides issues and returning on refreshes them', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  ctx.fake.fail('Teams', { status: 503, times: 10 });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: false, follow: { kind: 'team', id: 'team-a' } });
  ctx.fake.fail('Teams', { status: 503, times: 0 });
  let board = await boards.getBoard(ctx.hub, project);
  assert.deepEqual(board.linear, { on: false });
  assert.equal(board.items[0].issue, undefined);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 2, on: true, follow: { kind: 'team', id: 'team-a' } });
  await until(async () => (await boards.getBoard(ctx.hub, project)).items[0]?.issue?.id === 'first');
});

test('linked issue moving to another team uses that team state', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const row = ctx.fake.data.issues[0];
  ctx.fake.data.states.push({ id: 'next-b', name: 'Next', type: 'unstarted', position: 1, team: { id: 'team-b' } });
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  row.team = { id: 'team-b' }; row.state = { id: 'next-b' }; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await require('../app/boards').getBoard(ctx.hub, project)).items.find(item => item.id === 'linked')?.lane === 'up_next');
});

test('registered local machine name shares one store entry and receives watcher updates', async t => {
  const ctx = await setup(t, { machineName: 'local-name' });
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.issues.push(issue('first', 'team-a', 'open-a', 'person', 'person'));
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const board = () => require('../app/boards').getBoard(ctx.hub, { machine: 'local-name', project: '/project' });
  await until(async () => (await board()).items.length === 1);
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  ctx.fake.data.issues[0].title = 'Updated'; ctx.fake.data.issues[0].updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await board()).items[0].issue.title === 'Updated');
  const data = await ctx.hub.linearBoard.store.load();
  assert.equal(Object.keys(data.projects).length, 1);
  await require('../app/boards').createGroup(ctx.hub, { machine: 'local-name', project: '/project', name: 'Category' });
  assert.equal(Object.keys((await require('../app/boards').load(ctx.hub)).projects).length, 1);
});

test('search reports offline and ended sign-in', async t => {
  const ctx = await linkedSetup(t);
  ctx.fake.fail('Issues', { status: 503, times: 10 });
  const offline = await appRoute(ctx, 'GET', 'linear-board/issues?machine=hub&project=%2Fproject&text=first');
  assert.equal(offline.status, 503);
  assert.equal(offline.body.error, 'linear-offline');
  const signin = ctx.hub.linear.items.get('workspace').signin;
  await signin.exclusive(() => signin.end('expired'));
  const ended = await appRoute(ctx, 'GET', 'linear-board/issues?machine=hub&project=%2Fproject&text=first');
  assert.equal(ended.status, 409);
  assert.equal(ended.body.error, 'linear-ended');
});

test('a failed full-read page keeps the old snapshot and is retried', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  ctx.fake.data.issues[0].title = 'Fresh title';
  ctx.fake.data.issues[0].updatedAt = '2026-01-02T00:00:00Z';
  ctx.fake.fail('Labels', { status: 503, times: 100 });
  const key = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(key);
  assert.equal((await board()).items[0].issue.title, 'Issue first');
  ctx.fake.fail('Labels', { status: 503, times: 0 });
  await until(async () => (await board()).items[0]?.issue.title === 'Fresh title');
});

test('category and label definition changes do not move cards', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  ctx.fake.data.issues[0].labelIds = ['label', 'added-label'];
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const item = () => boards.getBoard(ctx.hub, project).then(board => board.items.find(row => row.id === 'linked'));
  assert.equal((await item()).group, null);
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  const row = ctx.fake.data.issues[0]; row.title = 'After category'; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).issue.title === 'After category');
  assert.equal((await item()).group, null);
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', group: group.id }] });
  await boards.renameGroup(ctx.hub, { ...project, groupRef: group.id, name: 'Renamed' });
  assert.equal((await item()).group, group.id);
  const added = (await boards.createGroup(ctx.hub, { ...project, name: 'Added later' })).group;
  ctx.fake.data.labels.push({ id: 'added-label', name: 'Added later', team: { id: 'team-a' } });
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  assert.equal((await item()).group, group.id);
  assert(added.id);
  const local = (await boards.createGroup(ctx.hub, { ...project, name: 'Local' })).group;
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', group: local.id }] });
  ctx.fake.data.labels.find(row => row.id === 'label').name = 'Renamed';
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  row.title = 'Changed title'; row.updatedAt = '2026-01-03T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).issue.title === 'Changed title');
  assert.equal((await item()).group, local.id);
  await boards.deleteGroup(ctx.hub, { ...project, groupRef: local.id });
  assert.equal((await item()).group, null);
  row.title = 'After delete'; row.updatedAt = '2026-01-04T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).issue.title === 'After delete');
  assert.equal((await item()).group, null);
});

test('a different person sees no saved issues before a fresh read', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const key = JSON.stringify(['hub', '/project']);
  await ctx.hub.linearBoard.store.change(key, entry => {
    entry.changes.first = { waiting: { secret: 'old-change' } };
    entry.problems.first = [{ kind: 'old-problem' }];
    entry.placements.first = { lane: 'someday', group: null };
  });
  const out = await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [key] });
  assert.equal(out.revoked, true);
  ctx.fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  const hold = ctx.fake.hold('Issues'); t.after(() => hold.release());
  assert.equal((await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') })).outcome, 'connected');
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  assert.equal((await board()).items.find(row => row.id === 'linked').issue, undefined);
  await until(async () => (await ctx.hub.linearBoard.store.get(key)).read_person === 'other');
  const disk = JSON.parse(await fs.readFile(ctx.hub.linearBoard.store.file, 'utf8')).projects[key];
  for (const field of ['issues', 'placements', 'changes', 'problems']) assert.deepEqual(disk[field], {});
  assert.deepEqual(disk.people, []);
  assert(!JSON.stringify(disk).includes('Issue first'));
  assert.equal(disk.on, true);
  assert.equal(disk.follow.id, 'team-a');
  assert.equal(disk.links.linked.issue_id, 'first');
  hold.release();
  await until(async () => (await board()).items.find(row => row.id === 'linked')?.issue?.id === 'first');
});

async function moveWorkspace(ctx, path, from, to) {
  const input = { project: { machine: 'hub', path }, from, workspace_id: to, waiting: 0 };
  const req = Readable.from([Buffer.from(JSON.stringify(input))]);
  req.method = 'PUT'; req.headers = { origin: ORIGIN };
  let result;
  await linearRoutes.handle(ctx.hub, req, {}, new URL(ORIGIN), ['settings', 'linear', 'project'], (_, status, body) => { result = { status, body }; });
  assert.equal(result.status, 200);
}

async function appRoute(ctx, method, route, value = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = method; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../app/routes').handle(ctx.hub, req, response, new URL(`${ORIGIN}/wheelchair/api/${route}`), false);
  return { status, body };
}

test('deleting a multi-repo project removes its Linear board entry', async t => {
  const ctx = await linkedSetup(t);
  ctx.hub.call = async (_machine, route, _method, body) => route.endsWith('validate-multi') ? { repos: body.repos } : {};
  const repos = [{ alias: 'one', path: '/one' }, { alias: 'two', path: '/two' }];
  const created = await appRoute(ctx, 'POST', 'multi-repo-projects', { machine: 'hub', name: 'Group', primary: 'one', repos });
  assert.equal(created.status, 201);
  const id = created.body.project.id, multi = { machine: 'hub', project: `multi:${id}` };
  await moveWorkspace(ctx, multi.project, null, 'workspace');
  await boardRoute(ctx, 'PUT', 'settings', { ...multi, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const key = JSON.stringify(['hub', multi.project]);
  assert(await ctx.hub.linearBoard.store.get(key));
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  await ctx.hub.save({ ...require('../app/threads').emptyThread(multi), id: 'multi-linked' });
  await boardRoute(ctx, 'POST', 'link', { ...multi, thread: 'multi-linked', issue: 'first' });
  assert.equal((await appRoute(ctx, 'GET', 'threads/multi-linked')).body.issue.id, 'first');
  const hold = ctx.fake.hold('Labels'); t.after(() => hold.release());
  const pending = ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(multi));
  await deadline(hold.waitUntilHeld);
  assert.equal((await appRoute(ctx, 'DELETE', `multi-repo-projects/${id}`)).status, 200);
  hold.release(); await deadline(pending);
  assert.equal(await ctx.hub.linearBoard.store.get(key), null);
  const orphan = await appRoute(ctx, 'GET', 'threads/multi-linked');
  assert.equal(orphan.status, 200);
  assert.equal(orphan.body.issue, undefined);
});

test('one project failing to read does not prevent another from refreshing', async t => {
  const ctx = await linkedSetup(t);
  const other = { machine: 'hub', project: '/other' };
  await moveWorkspace(ctx, other.project, null, 'workspace');
  await boardRoute(ctx, 'PUT', 'settings', { ...other, rev: 0, on: true, follow: { kind: 'team', id: 'team-b' } });
  ctx.fake.data.issues.push(issue('second', 'team-b', 'open-b', 'person', 'person'));
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const first = await ctx.hub.linearBoard.project(project), second = await ctx.hub.linearBoard.project(other);
  const owner = ctx.hub.linearBoard;
  clearInterval(ctx.hub.linearTimer);
  const original = owner.handle;
  owner.handle = async item => {
    if (item.key === first.key) { const error = new Error('offline'); error.kind = 'offline'; throw error; }
    return original.call(owner, item);
  };
  t.after(() => { owner.handle = original; });
  owner.sync.last.delete(first.key);
  owner.sync.last.delete(second.key);
  await owner.sync.tick();
  await until(() => !owner.sync.running.size);
  const board = await require('../app/boards').getBoard(ctx.hub, other);
  assert.equal(board.items.find(row => row.is_issue)?.issue.id, 'second');
});

test('saved ideas take Linear placement while special conversations cannot be linked', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  ctx.fake.data.issues[0].labelIds = ['label'];
  await thread(ctx, 'idea', { stub: true, sessions: [] });
  await thread(ctx, 'assistant', { assistant: true });
  await thread(ctx, 'lead', { project_lead: true });
  for (const id of ['assistant', 'lead']) await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' }), { status: 404 });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea', issue: 'first' });
  const idea = (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'idea');
  assert.equal(idea.lane, 'active');
  assert.equal(idea.group, group.id);
  assert.equal(idea.group_explicit, true);
});

test('local placement stays until the Linear state changes', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  ctx.fake.data.states.push({ id: 'review', name: 'Review', type: 'started', position: 4, team: { id: 'team-a' } });
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 5, team: { id: 'team-a' } });
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await until(() => ctx.hub.linear.items.get('workspace').changes.data.positions !== null);
  const row = ctx.fake.data.issues[0]; row.state = { id: 'review' }; row.title = 'Review'; row.updatedAt = '2026-01-02T00:00:00Z'; ctx.advance(61000);
  const item = () => boards.getBoard(ctx.hub, project).then(board => board.items.find(row => row.id === 'linked'));
  await until(async () => (await item()).issue.title === 'Review');
  assert.equal((await item()).lane, 'active');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday' }] });
  row.title = 'Updated'; row.updatedAt = '2026-01-03T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).issue.title === 'Updated');
  assert.equal((await item()).lane, 'someday');
  row.state = { id: 'open-a' }; row.title = 'Same lane'; row.updatedAt = '2026-01-04T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).issue.title === 'Same lane');
  assert.equal((await item()).lane, 'someday');
  row.state = { id: 'next' }; row.updatedAt = '2026-01-05T00:00:00Z'; ctx.advance(61000);
  await until(async () => (await item()).lane === 'up_next');
});

test('disconnect and workspace change make the saved switch behave as off', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await moveWorkspace(ctx, '/project', 'workspace', null);
  assert.deepEqual((await boards.getBoard(ctx.hub, project)).linear, { on: false });
  await moveWorkspace(ctx, '/project', null, 'workspace');
  await until(async () => (await boards.getBoard(ctx.hub, project)).linear.on);
  assert.equal((await appRoute(ctx, 'POST', 'projects/remove', { machine: 'hub', path: '/project' })).status, 200);
  assert.deepEqual((await boards.getBoard(ctx.hub, project)).linear, { on: false });
  ctx.hub.call = async () => ({ checked: { ok: true, path: '/project' } });
  assert.equal((await appRoute(ctx, 'POST', 'settings/saved-dirs', { machine: 'hub', path: '/project', name: 'Project' })).status, 201);
  await until(async () => (await boards.getBoard(ctx.hub, project)).linear.on);
});

test('another workspace hides the board until the original workspace is freshly read', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  ctx.fake.workspace({ id: 'other-space', name: 'Other workspace', urlKey: 'other', clientId: 'other-client', person: { id: 'other', name: 'Other' } });
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/other' }, client_id: 'other-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  assert.equal((await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') })).outcome, 'connected');
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  await moveWorkspace(ctx, '/project', 'workspace', 'other-space');
  assert.deepEqual((await board()).linear, { on: false });
  assert.equal((await board()).items.find(row => row.id === 'linked').issue, undefined);
  const hold = ctx.fake.hold('Labels'); t.after(() => hold.release());
  await moveWorkspace(ctx, '/project', 'other-space', 'workspace');
  await deadline(hold.waitUntilHeld);
  assert.equal((await board()).items.find(row => row.id === 'linked').issue, undefined);
  hold.release();
  await until(async () => (await board()).items.find(row => row.id === 'linked')?.issue?.id === 'first');
});

test('multi-repo deletion forgets board data even after its machine is removed', async t => {
  const ctx = await linkedSetup(t);
  ctx.hub.call = async (_machine, route, _method, body) => route.endsWith('validate-multi') ? { repos: body.repos } : {};
  const repos = [{ alias: 'one', path: '/one' }, { alias: 'two', path: '/two' }];
  const created = await appRoute(ctx, 'POST', 'multi-repo-projects', { machine: 'hub', name: 'Group', primary: 'one', repos });
  const id = created.body.project.id, multi = { machine: 'hub', project: `multi:${id}` };
  await moveWorkspace(ctx, multi.project, null, 'workspace');
  await boardRoute(ctx, 'PUT', 'settings', { ...multi, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const key = JSON.stringify(['hub', multi.project]);
  await fs.writeFile(ctx.hub.state.machinesPath, '{}');
  assert.equal((await appRoute(ctx, 'DELETE', `multi-repo-projects/${id}`)).status, 200);
  assert.equal(await ctx.hub.linearBoard.store.get(key), null);
});

test('a full read follows teams added to a Linear project', async t => {
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['team-a'] });
  const record = issue('new-team', 'team-b', 'open-b', 'person', 'person');
  record.project = { id: 'both' }; ctx.fake.data.issues.push(record);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'project', id: 'both' } });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.data.projects[0].teamIds.push('team-b');
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  const settings = await boardRoute(ctx, 'GET', 'settings');
  assert.deepEqual(settings.teams.map(team => team.id), ['team-a', 'team-b']);
  assert.equal(settings.teams[1].lanes.active, 'open-b');
});

test('unexpected refresh errors propagate instead of being retried as Linear outages', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const sync = ctx.hub.linearBoard.sync, read = sync.read;
  sync.read = async () => { throw new Error('internal failure'); };
  try {
    await assert.rejects(sync.request(await ctx.hub.linearBoard.project(project)), /internal failure/);
  } finally {
    sync.read = read;
  }
});

test('custom lanes survive full reads and enabling, and missing states become unmatched', async t => {
  const ctx = await linkedSetup(t);
  const input = { ...project, follow: { kind: 'team', id: 'team-a' } };
  ctx.fake.data.states.push({ id: 'custom', name: 'Custom', type: 'unstarted', position: 5, team: { id: 'team-a' } });
  const custom = { active: null, up_next: null, backlog: 'custom', someday: 'open-a' };
  let settings = await boardRoute(ctx, 'PUT', 'settings', { ...input, rev: 1, on: true, lanes: { 'team-a': custom } });
  assert.deepEqual(settings.teams[0].lanes, custom);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const key = await ctx.hub.linearBoard.project(project);
  await ctx.hub.linearBoard.sync.request(key);
  settings = await boardRoute(ctx, 'GET', 'settings');
  assert.deepEqual(settings.teams[0].lanes, custom);
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...input, rev: settings.rev, on: false });
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...input, rev: settings.rev, on: true });
  assert.deepEqual(settings.teams[0].lanes, custom);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.data.states = ctx.fake.data.states.filter(row => row.id !== 'custom');
  await ctx.hub.linearBoard.sync.request(key);
  settings = await boardRoute(ctx, 'GET', 'settings');
  assert.deepEqual(settings.teams[0].lanes, { ...custom, backlog: null });
});

test('settings reject unknown request fields and lane teams', async t => {
  const ctx = await linkedSetup(t);
  const base = { ...project, rev: 1, on: true, follow: { kind: 'team', id: 'team-a' } };
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, extra: true }), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: 'a', issue: 'b', extra: true }), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'GET', 'issues?unknown=1'), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, lanes: { 'team-b': { active: null, up_next: null, backlog: null, someday: null } } }), { status: 400 });
});

test('search bounds pages, orders open matches and reports whether more exist', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.data.issues = [];
  for (let i = 0; i < 125; i++) ctx.fake.data.issues.push(issue(`done-${i}`, 'team-a', 'done-a', 'person', 'person'));
  for (let i = 0; i < 3; i++) ctx.fake.data.issues.push(issue(`open-${i}`, 'team-a', 'open-a', 'person', 'person'));
  let before = ctx.fake.requests('Issues').length;
  let found = await boardRoute(ctx, 'GET', 'issues?text=Issue');
  assert.equal(found.items.length, 100);
  assert.equal(found.more, true);
  assert.deepEqual(found.items.slice(0, 3).map(row => row.status), ['open', 'open', 'open']);
  assert(found.items.slice(3).every(row => row.status === 'done'));
  assert(ctx.fake.requests('Issues').length - before <= 4);
  assert.deepEqual((await boardRoute(ctx, 'GET', 'issues?text=no-match')).items, []);
  ctx.fake.data.issues = [];
  for (let i = 0; i < 200; i++) ctx.fake.data.issues.push(issue(`open-${i}`, 'team-a', 'open-a', 'person', 'person'));
  before = ctx.fake.requests('Issues').length;
  found = await boardRoute(ctx, 'GET', 'issues');
  assert.equal(found.items.length, 100);
  assert.equal(found.more, true);
  assert(ctx.fake.requests('Issues').length - before <= 2);
});

test('Linear error kinds become their HTTP status codes', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  const original = owner.search;
  t.after(() => { owner.search = original; });
  for (const [kind, status] of Object.entries({ 'not-found': 404, 'not-allowed': 403, 'workspace-changed': 409, 'not-connected': 409 })) {
    owner.search = async () => { const error = new Error('Linear request failed'); error.kind = kind; throw error; };
    const result = await appRoute(ctx, 'GET', 'linear-board/issues?machine=hub&project=%2Fproject');
    assert.equal(result.status, status);
    assert.equal(result.body.error, kind);
  }
});

test('thread reads use saved links and tolerate deleted projects', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await thread(ctx, 'plain');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const boards = require('../app/boards');
  const original = boards.getBoard;
  boards.getBoard = () => { throw new Error('thread read rebuilt the board'); };
  t.after(() => { boards.getBoard = original; });
  assert.equal((await appRoute(ctx, 'GET', 'threads/linked')).body.issue.id, 'first');
  assert.equal((await appRoute(ctx, 'GET', 'threads/plain')).body.issue, undefined);
  const key = JSON.stringify(['hub', '/project']);
  await ctx.hub.linearBoard.store.change(key, entry => {
    entry.machine = 'missing-machine';
    entry.path = 'multi:deleted';
  });
  const result = await appRoute(ctx, 'GET', 'threads/linked');
  assert.equal(result.status, 200);
  assert.equal(result.body.issue, undefined);
});

test('events outside the followed scope avoid Linear and board reads', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  await until(() => !owner.sync.running.size);
  const key = await owner.project(project);
  const record = { ...((await owner.store.get(key.key)).issues.first.record), id: 'elsewhere', team_id: 'team-b', state_id: 'unknown' };
  const boards = require('../app/boards');
  const original = boards.getLocalBoard;
  const handle = owner.handle;
  boards.getLocalBoard = () => { throw new Error('unnecessary board read'); };
  owner.handle = () => { throw new Error('unnecessary Linear read'); };
  try {
    await owner.sync.event(key, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  } finally {
    boards.getLocalBoard = original;
    owner.handle = handle;
  }
});

test('older watcher records cannot replace newer records', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const owner = ctx.hub.linearBoard;
  const item = await owner.project(project);
  const original = (await owner.store.get(item.key)).issues.first.record;
  const event = record => owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await event({ ...original, title: 'Newer', updated_at: '2026-02-01T00:00:00Z' });
  await event({ ...original, title: 'Older', updated_at: '2026-01-15T00:00:00Z' });
  assert.equal((await owner.store.get(item.key)).issues.first.record.title, 'Newer');
});

test('a finished Linear issue does not move its linked item', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday' }] });
  const item = await ctx.hub.linearBoard.project(project);
  const record = (await ctx.hub.linearBoard.store.get(item.key)).issues.first.record;
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record: { ...record, state_id: 'done-a', updated_at: '2026-02-01T00:00:00Z' }, workspace_id: 'workspace', current: () => true });
  const row = (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  assert.equal(row.issue.status, 'done');
  assert.equal(row.lane, 'someday');
});

test('settings save schedules one read and a request during a read schedules another', async t => {
  const ctx = await linkedSetup(t);
  const sync = ctx.hub.linearBoard.sync;
  await until(() => !sync.running.size);
  const item = await ctx.hub.linearBoard.project(project);
  const original = sync.read;
  let count = 0;
  let release;
  let entered;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { entered = resolve; });
  sync.read = async () => {
    count++;
    if (count === 1) { entered(); await gate; }
    sync.last.set(item.key, ctx.hub.now());
  };
  t.after(() => { release(); sync.read = original; });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: true, follow: { kind: 'team', id: 'team-a' } });
  await deadline(held);
  assert.equal(count, 1);
  assert.equal(sync.running.get(item.key).again, false);
  await sync.tick();
  assert.equal(sync.running.get(item.key).again, false);
  sync.request(item);
  assert.equal(sync.running.get(item.key).again, true);
  release();
  await until(() => count === 2 && !sync.running.size);
  assert.equal(count, 2);
});

test('settings baseline applies watcher and single reads without moving until the first full read', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  const boards = require('../app/boards');
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 2, team: { id: 'team-a' } });
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday' }] });
  await until(() => !owner.sync.running.size);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: false, follow: { kind: 'team', id: 'team-a' } });
  const row = ctx.fake.data.issues[0];
  row.state = { id: 'next' }; row.labelIds = ['label']; row.updatedAt = '2026-02-01T00:00:00Z';
  const hold = ctx.fake.hold('Labels'); t.after(() => hold.release());
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 2, on: true, follow: { kind: 'team', id: 'team-a' } });
  await deadline(hold.waitUntilHeld);
  const item = await owner.project(project);
  const record = await (await owner.handle(item)).issue('first');
  await owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  let local = await boards.getLocalBoard(ctx.hub, project);
  assert.equal(local.items.find(row => row.id === 'linked').lane, 'someday');
  assert.equal(local.items.find(row => row.id === 'linked').group, null);
  assert.equal((await owner.store.get(item.key)).issues.first.applied_state, 'next');
  hold.release();
  await until(() => !owner.sync.running.size);
  assert.equal((await owner.store.get(item.key)).baseline, false);
  row.state = { id: 'open-a' }; row.labelIds = []; row.updatedAt = '2026-03-01T00:00:00Z';
  const changed = await (await owner.handle(item)).issue('first');
  await owner.sync.event(item, { type: 'change', kind: 'issue', record: changed, workspace_id: 'workspace', current: () => true });
  local = await boards.getLocalBoard(ctx.hub, project);
  assert.equal(local.items.find(row => row.id === 'linked').lane, 'active');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday', group: group.id }] });
  const nextHold = ctx.fake.hold('Labels'); t.after(() => nextHold.release());
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 3, on: true, follow: { kind: 'team', id: 'team-a' } });
  await deadline(nextHold.waitUntilHeld);
  row.state = { id: 'next' }; row.labelIds = ['label']; row.updatedAt = '2026-04-01T00:00:00Z';
  await owner.oneIssue({ ...project, issue: 'first' });
  local = await boards.getLocalBoard(ctx.hub, project);
  assert.equal(local.items.find(row => row.id === 'linked').lane, 'someday');
  assert.equal(local.items.find(row => row.id === 'linked').group, group.id);
  nextHold.release();
  await until(() => !owner.sync.running.size);
});

test('events fence a person or revision changed during their Linear read', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  await until(() => !owner.sync.running.size);
  clearInterval(ctx.hub.linearTimer);
  const item = await owner.project(project);
  const original = (await owner.store.get(item.key)).issues.first.record;
  for (const field of ['rev', 'read_person']) {
    const hold = ctx.fake.hold('WorkflowStates'); t.after(() => hold.release());
    const event = owner.sync.event(item, { type: 'change', kind: 'issue', record: { ...original, state_id: 'unknown', title: `stale-${field}`, updated_at: '2026-02-01T00:00:00Z' }, workspace_id: 'workspace', current: () => true });
    await deadline(hold.waitUntilHeld);
    await owner.store.change(item.key, entry => { if (field === 'rev') entry.rev++; else entry.read_person = 'other'; });
    hold.release();
    await deadline(event);
    assert.equal((await owner.store.get(item.key)).issues.first.record.title, 'Issue first');
    if (field === 'read_person') await owner.store.change(item.key, entry => { entry.read_person = 'person'; });
  }
});

test('tick unwatches on off and refreshes after an hour', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  const sync = owner.sync;
  clearInterval(ctx.hub.linearTimer);
  await until(() => !sync.running.size);
  const item = await owner.project(project);
  assert(sync.watched.has(item.key));
  const before = ctx.fake.requests('Issues').length;
  ctx.advance(3600001);
  await sync.tick();
  await until(() => !sync.running.size);
  assert(ctx.fake.requests('Issues').length > before);
  const unwatch = ctx.hub.linear.unwatch;
  let calls = 0;
  ctx.hub.linear.unwatch = async input => { calls++; return unwatch.call(ctx.hub.linear, input); };
  t.after(() => { ctx.hub.linear.unwatch = unwatch; });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: false, follow: { kind: 'team', id: 'team-a' } });
  assert.equal(calls, 1);
  assert.equal(sync.watched.has(item.key), false);
});

test('board reports Linear trouble and ended states and marks the current owner', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  await until(() => !owner.sync.running.size);
  const board = () => require('../app/boards').getBoard(ctx.hub, project);
  assert.equal((await board()).items[0].issue.assignee.me, true);
  const item = await owner.project(project);
  const record = (await owner.store.get(item.key)).issues.first.record;
  await owner.sync.event(item, { type: 'change', kind: 'issue', record: { ...record, assignee_id: 'other', creator_id: 'person', updated_at: '2026-02-01T00:00:00Z' }, workspace_id: 'workspace', current: () => true });
  assert.equal((await board()).items[0].issue.assignee.me, false);
  const handle = owner.handle;
  t.after(() => { owner.handle = handle; });
  for (const [state, expected] of [['trouble', 'offline'], ['ended', 'ended']]) {
    owner.handle = async key => {
      const linear = await handle.call(owner, key);
      return { ...linear, status: () => ({ state }) };
    };
    assert.equal((await board()).linear.state, expected);
  }
});

test('the first full read after settings applies changed state and labels as baseline', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard;
  const boards = require('../app/boards');
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 3, team: { id: 'team-a' } });
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'linked', lane: 'someday' }] });
  await until(() => !owner.sync.running.size);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 1, on: false, follow: { kind: 'team', id: 'team-a' } });
  const row = ctx.fake.data.issues[0];
  row.state = { id: 'next' }; row.labelIds = ['label']; row.updatedAt = '2026-02-01T00:00:00Z';
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 2, on: true, follow: { kind: 'team', id: 'team-a' } });
  await until(() => !owner.sync.running.size);
  const placed = (await boards.getLocalBoard(ctx.hub, project)).items.find(item => item.id === 'linked');
  assert.equal(placed.lane, 'someday');
  assert.equal(placed.group, null);
  const entry = await owner.store.get((await owner.project(project)).key);
  assert.equal(entry.issues.first.applied_state, 'next');
  assert.deepEqual(entry.issues.first.applied_labels, ['label']);
  assert.equal(entry.baseline, false);
});

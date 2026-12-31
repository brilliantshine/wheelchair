'use strict';

process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';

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
  const hub = new Hub({ stateDir: dir, origins: { loopback: ORIGIN }, codeVersion: 'test', now, linearTickInterval: 10 });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ [machineName]: { name: machineName, address: '127.0.0.1', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 7374 }));
  hub.linear.baseUrl = fake.url;
  hub.linear.attempts.client.baseUrl = fake.url;
  await hub.init();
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
function issue(id, team, state, assignee, creator) {
  return { id, identifier: `ABC-${id}`, url: `https://example.invalid/${id}`, title: `Issue ${id}`, description: 'Description', team: { id: team }, state: { id: state }, assignee: assignee && { id: assignee }, creator: creator && { id: creator }, labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null };
}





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
  assert.equal(result.more, false);
  assert.deepEqual((await boardRoute(ctx, 'GET', 'issues?text=does-not-exist')).items, []);
  assert.equal(result.items[0].linked_to, null);
  assert.equal((await boardRoute(ctx, 'GET', 'issues?text=ABC-42')).items[0].id, 'first');
  await thread(ctx, 'linked', { title: 'Linked item' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  assert.deepEqual((await boardRoute(ctx, 'GET', 'issues?text=42')).items[0].linked_to, { thread_id: 'linked', title: 'Linked item' });
  assert.equal((await boardRoute(ctx, 'GET', 'issues/first')).description, 'Description');
  assert.deepEqual((await boardRoute(ctx, 'GET', 'people?issue=first')).items.map(row => row.id).sort(), ['other', 'person']);
  ctx.fake.data.people.find(row => row.id === 'person').teamIds = [];
  assert.deepEqual((await boardRoute(ctx, 'GET', 'people?issue=first')).items.map(row => [row.id, row.me]), [['person', true], ['other', false]]);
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







async function appRoute(ctx, method, route, value = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = method; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../app/routes').handle(ctx.hub, req, response, new URL(`${ORIGIN}/wheelchair/api/${route}`), false);
  return { status, body };
}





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

test('saved update records track holders and issues across states', () => {
  const { emptyEntry, emptyUpdates, updatesOf, emptyRun, emptyPart, runOf, partOf,
    holdersOf, trackedIssues, unstartedPart } = require('../app/linear-board/store');
  const old = { links: {} };
  assert.deepEqual(updatesOf(old), emptyUpdates());
  assert.equal(updatesOf(old), old.updates);
  assert.deepEqual(emptyEntry({ machine: 'm', path: 'p' }).updates, emptyUpdates());
  const run = { ...emptyRun(), issue_id: 'earlier' };
  const part = { ...emptyPart(), issue_id: 'shared' };
  old.links.t = { issue_id: 'earlier', round: 2 };
  old.updates.runs.t = { 1: run, 2: { ...emptyRun(), issue_id: 'finished', finished: { state_id: 'done' } },
    3: { ...emptyRun(), issue_id: 'unlinked', unlinked: true }, 4: { ...emptyRun(), issue_id: 'current' } };
  old.updates.parts.c = { one: part, two: { ...emptyPart(), issue_id: 'cancelled', cancelled: true }, three: emptyPart() };
  assert.equal(runOf(old, 't', 1), run);
  assert.equal(runOf(old, 't', 9), null);
  assert.equal(partOf(old, 'c', 'one'), part);
  assert.equal(partOf(old, 'c', 'missing'), null);
  assert.deepEqual(holdersOf(old, 'earlier'), [{ kind: 'link', thread: 't' },
    { kind: 'run', thread: 't', round: 1, record: run }]);
  assert.deepEqual(trackedIssues(old), new Set(['earlier', 'shared']));
  assert.deepEqual(unstartedPart(old, 'shared'), { coordinator: 'c', item: 'one' });
  assert.equal(unstartedPart(old, 'cancelled'), null);
  assert.equal(unstartedPart(old, 'missing'), null);
  assert.notEqual(emptyRun().told.ready, emptyRun().told.ready);
  assert.notEqual(emptyPart().text, emptyPart().text);
});

test('link and unlink mark an existing current run', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'marked');
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyRun } = require('../app/linear-board/store');
  await owner.store.change(item.key, draft => { draft.updates.runs.marked = { 1: { ...emptyRun(), unlinked: true } }; });
  await owner.link({ ...project, thread: 'marked', issue: 'first' });
  let entry = await owner.store.get(item.key);
  assert.deepEqual(entry.links.marked, { issue_id: 'first', round: 1 });
  assert.equal(entry.updates.runs.marked[1].unlinked, false);
  await owner.unlink({ ...project, thread: 'marked' });
  entry = await owner.store.get(item.key);
  assert.equal(entry.updates.runs.marked[1].unlinked, true);
});

test('new issue settings keep their start time and choose a followed team', async t => {
  const ctx = await setup(t);
  ctx.fake.data.teams.push({ id: 'one', name: 'One', key: 'ONE' }, { id: 'two', name: 'Two', key: 'TWO' });
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['one', 'two'] });
  const base = { ...project, on: true, follow: { kind: 'project', id: 'both' } };
  const initial = await boardRoute(ctx, 'GET', 'settings');
  assert.equal(initial.new_issues, false); assert.equal(initial.new_issues_team, null);
  let saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: initial.rev, new_issues: true, new_issues_team: 'two' });
  assert.equal(saved.new_issues, true); assert.equal(saved.new_issues_team, 'two');
  const key = (await ctx.hub.linearBoard.project(project)).key;
  const since = (await ctx.hub.linearBoard.store.get(key)).updates.since;
  assert.equal(since, new Date(ctx.hub.now()).toISOString());
  ctx.advance(1000);
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, new_issues_team: 'unknown' }), { status: 400 });
  await assert.rejects(boardRoute(ctx, 'PUT', 'settings', { ...base, rev: initial.rev, new_issues: false }), { status: 409 });
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, new_issues: true });
  assert.equal((await ctx.hub.linearBoard.store.get(key)).updates.since, since);
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev });
  assert.equal(saved.new_issues, true); assert.equal(saved.new_issues_team, 'two');
  assert.equal((await ctx.hub.linearBoard.store.get(key)).updates.since, since);
  const owner = ctx.hub.linearBoard, handle = owner.handle;
  owner.handle = async function (item) {
    const linear = await handle.call(this, item);
    return new Proxy(linear, { get(target, key) {
      if (key === 'status') return () => ({ state: 'ok' });
      if (key === 'identity') return target.identity.bind(target);
      return typeof target[key] === 'function' ? () => { throw new Error('Linear unreachable'); } : target[key];
    } });
  };
  assert.equal((await boardRoute(ctx, 'GET', 'settings')).state, 'ok');
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, new_issues: false });
  assert.equal(saved.new_issues, false);
  assert.equal((await ctx.hub.linearBoard.store.get(key)).updates.since, null);
  owner.handle = handle;
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, new_issues: true });
  assert.equal((await ctx.hub.linearBoard.store.get(key)).updates.since, new Date(ctx.hub.now()).toISOString());
  assert.notEqual((await ctx.hub.linearBoard.store.get(key)).updates.since, since);
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, on: false });
  assert.equal(saved.new_issues, true);
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, follow: { kind: 'team', id: 'one' } });
  assert.equal(saved.new_issues_team, 'one');
  saved = await boardRoute(ctx, 'PUT', 'settings', { ...base, rev: saved.rev, new_issues: false });
  assert.equal(saved.new_issues, false); assert.equal((await ctx.hub.linearBoard.store.get(key)).updates.since, null);
});

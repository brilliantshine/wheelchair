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

async function setup(t, { machineName = 'hub', outageWorkspace = false } = {}) {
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
  const workspaceId = outageWorkspace ? 'workspace-outage' : 'workspace';
  const clientId = outageWorkspace ? 'outage-client' : 'invented-client';
  if (outageWorkspace) {
    const workspace = fake.workspace({ id: workspaceId, name: 'Workspace', urlKey: 'example',
      clientId, person: { id: 'person', name: 'Person' } });
    fake.data = workspace.data;
    fake.outage = workspace.outage;
  }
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
  const start = await signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: clientId, from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  return { hub, fake, signin, workspaceId, advance(ms) { time += ms; } };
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

test('linked lane moves send once and leave local-only moves in place', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  const seen = (await read()).issue.seen;
  assert.equal((await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen })).status, 200);
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  assert.equal((await read()).lane, 'up_next');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next' });
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'someday' });
  assert.equal((await read()).lane, 'someday');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.issues[0].state = { id: 'done-a' };
  ctx.fake.data.issues[0].updatedAt = '2030-01-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'active' });
  assert.equal((await read()).lane, 'active');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('a stale seen state conflicts after a teammate edit', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  const seen = (await read()).issue.seen;
  const row = ctx.fake.data.issues[0];
  row.state = { id: 'back' }; row.updatedAt = '2026-01-02T00:00:00Z';
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await read()).lane, 'backlog');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen });
  await until(async () => Boolean((await read()).issue.problem));
  assert.equal((await read()).lane, 'backlog');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('project lead moves linked items using saved values and cannot move issue cards', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await require('../app/settings').update(ctx.hub, value => { value.project_leads = 'on'; });
  const lead = await thread(ctx, 'lead', { project_lead: true, active_lead: 'test-lead',
    sessions: [{ name: 'test-lead', role: 'lead', live: true, ready: true, status: 'ready', machine: 'hub', worktree: '/worktree/project-lead-lead' }] });
  assert.ok(lead);
  const dispatch = require('../app/project-lead-actions').dispatch;
  const call = moves => dispatch(ctx.hub, { calling_session: 'test-lead', action: 'board-move', moves }, 'hub');
  await call([{ thread: 'linked', lane: 'up_next' }]);
  const boards = require('../app/boards');
  await until(async () => !(await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked').issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  await assert.rejects(call([{ thread: 'linear:first', lane: 'backlog' }]), { status: 403 });
});

test('issue card category moves preserve unrelated labels and category edits send nothing', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  ctx.fake.data.labels.push({ id: 'second-label', name: 'Second', team: { id: 'team-a' } });
  const first = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const second = (await boards.createGroup(ctx.hub, { ...project, name: 'Second' })).group;
  const raw = ctx.fake.data.issues[0];
  raw.labelIds = ['label', 'unrelated'];
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  assert.equal((await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, group: second.id, seen })).status, 200);
  await until(async () => !(await read()).issue.waiting);
  assert.deepEqual(raw.labelIds.sort(), ['second-label', 'unrelated']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal((await read()).group, second.id);
  await boards.renameGroup(ctx.hub, { ...project, groupRef: first.id, name: 'Renamed' });
  await boards.deleteGroup(ctx.hub, { ...project, groupRef: second.id });
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('moving back while a first lane send is held sends the reversal', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const held = ctx.fake.hold('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next', seen: (await read()).issue.seen });
  await deadline(held.waitUntilHeld);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'active', seen: (await read()).issue.seen });
  assert.equal((await read()).lane, 'active');
  held.release();
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal((await read()).lane, 'active');
});

test('an additional matching label causes a guarded category conflict', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  ctx.fake.data.labels.push({ id: 'second-label', name: 'Second', team: { id: 'team-a' } });
  const first = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const second = (await boards.createGroup(ctx.hub, { ...project, name: 'Second' })).group;
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  ctx.fake.data.issues[0].labelIds = ['label'];
  assert.equal((await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, group: second.id, seen })).status, 200);
  await until(async () => Boolean((await read()).issue.problem));
  assert.equal((await read()).issue.problem.field, 'category');
  assert.equal((await read()).group, first.id);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a stale browser value from this board’s last success uses its settled value', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next', seen });
  await until(async () => !(await read()).issue.waiting);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'backlog', seen });
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.data.issues[0].state.id, 'back');
  assert.equal((await read()).issue.problem, null);
});

test('lane conflict can be retried against the value now shown, and dismissed', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  ctx.fake.data.issues[0].state = { id: 'back' };
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next', seen });
  await until(async () => Boolean((await read()).issue.problem));
  assert.equal((await read()).lane, 'backlog');
  assert.deepEqual(await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'lane' }), { ok: true });
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  assert.equal((await read()).issue.problem, null);
  const stale = (await read()).issue.seen;
  ctx.fake.data.issues[0].state = { id: 'open-a' };
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'backlog', seen: stale });
  await until(async () => Boolean((await read()).issue.problem));
  assert.deepEqual(await boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: 'first', field: 'lane' }), { ok: true });
  assert.equal((await read()).issue.problem, null);
});

test('a refused move preserves a different waiting category and records only its own problem', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const held = ctx.fake.hold('UpdateIssue');
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await deadline(held.waitUntilHeld);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, group: group.id });
  held.release();
  await until(async () => !(await read()).issue.waiting);
  assert.equal((await read()).issue.problem.kind, 'refused');
  assert.equal((await read()).issue.problem.field, 'lane');
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['label']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
});

test('a deleted linked issue drops its waiting changes and remains marked deleted', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const held = ctx.fake.hold('Issues');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next' });
  await deadline(held.waitUntilHeld);
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'backlog' });
  ctx.fake.data.issues.splice(0, 1);
  held.release();
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  await until(async () => (await read()).issue.status === 'deleted');
  assert.equal((await read()).issue.waiting, false);
  assert.equal((await read()).issue.problem, null);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a newer lane waiting behind a refusal is the only reported outcome for that field', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const held = ctx.fake.hold('UpdateIssue');
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await deadline(held.waitUntilHeld);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'backlog' });
  held.release();
  await until(async () => !(await read()).issue.waiting);
  assert.equal((await read()).issue.problem, null);
  assert.equal(ctx.fake.data.issues[0].state.id, 'back');
  assert.equal((await read()).lane, 'backlog');
});

test('an issue card leaving the followed set stays for a problem until dismissed', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = () => boards.getBoard(ctx.hub, project);
  const seen = (await read()).items[0].issue.seen;
  const raw = ctx.fake.data.issues[0];
  raw.creator = { id: 'other' };
  raw.assignee = { id: 'other' };
  raw.state = { id: 'back' };
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next', seen });
  await until(async () => Boolean((await read()).items[0]?.issue.problem));
  assert.equal((await read()).items[0].id, 'linear:first');
  await boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: 'first', field: 'lane' });
  assert.equal((await read()).items.length, 0);
});

test('assigns linked and issue cards to a teammate, nobody and me', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = async id => (await boards.getBoard(ctx.hub, project)).items.find(row => row.issue?.id === id);
  for (const target of ['other', null, 'person']) {
    const seen = (await read('first')).issue.seen;
    assert.deepEqual(await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: target, seen }), { ok: true });
    await until(async () => !(await read('first')).issue.waiting);
    assert.equal(ctx.fake.data.issues[0].assignee?.id || null, target);
  }
  assert.equal(ctx.fake.requests('UpdateIssue').length, 3);
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'linked' });
  assert.equal((await read('first')).id, 'linear:first');
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'other' });
  await until(async () => !(await read('first')).issue.waiting);
  assert.equal((await read('first')).id, 'linear:first');
  assert.equal((await read('first')).issue.assignee.id, 'other');

  ctx.fake.data.issues.push(issue('theirs', 'team-a', 'open-a', 'person', 'other'));
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  assert.ok(await read('theirs'));
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'theirs', assignee_id: 'other' });
  await until(async () => !(await read('theirs')));
  assert.equal(ctx.fake.data.issues.find(row => row.id === 'theirs').assignee.id, 'other');
});

test('owner conflicts show the current owner or nobody and can be retried', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.issue?.id === 'first');
  for (const current of ['other', null]) {
    const seen = (await read()).issue.seen;
    ctx.fake.data.issues[0].assignee = current && { id: current };
    const desired = current === 'other' ? null : 'other';
    await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: desired, seen });
    await until(async () => Boolean((await read()).issue.problem));
    assert.equal((await read()).issue.assignee?.id || null, current);
    assert.equal((await read()).issue.problem.name, current === 'other' ? 'Other' : null);
    await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'owner' });
    await until(async () => !(await read()).issue.waiting);
    assert.equal(ctx.fake.data.issues[0].assignee?.id || null, desired);
    await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'person' });
    await until(async () => !(await read()).issue.waiting);
  }
});

test('an applied move with a lost reply settles without sending twice', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await until(() => ctx.fake.requests('UpdateIssue').length === 1);
  ctx.advance(300000);
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal((await read()).issue.problem, null);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
});

test('restart resumes the saved send and marked latest placement in order', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  clearInterval(ctx.hub.linearTimer);
  const item = await ctx.hub.linearBoard.project(project);
  const changes = require('../app/linear-board/changes');
  let savedKey;
  await ctx.hub.linearBoard.store.change(item.key, draft => {
    const record = draft.issues.first.record;
    const seen = { assignee_id: record.assignee_id, state_id: record.state_id, label_ids: [] };
    changes.wish(draft, 'first', { lane: 'next' }, seen, null);
    changes.promote(draft, 'first');
    savedKey = draft.changes.first.sending.key;
    changes.wish(draft, 'first', { category: ['label'] }, seen, { thread: 'linear:first', lane: 'someday', group: group.id });
  });
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const restarted = new Hub({ stateDir: dir, origins: { loopback: ORIGIN }, codeVersion: 'test', linearTickInterval: 10 });
  ctx.hub = restarted;
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  t.after(() => restarted.close());
  await restarted.init();
  const read = async () => (await boards.getBoard(restarted, project)).items.find(row => row.id === 'linear:first');
  await until(async () => (await read()) && !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.requests('UpdateIssue')[0].body.variables.input.stateId, 'next');
  assert.deepEqual(ctx.fake.data.issues[0].labelIds, ['label']);
  assert.equal((await read()).lane, 'someday');
  assert.equal((await restarted.linearBoard.store.get(item.key)).changes.first.settled.lane.to, 'next');
  assert.ok((await restarted.linear.forProject({ machine: 'hub', project: '/project' })).writes.get(savedKey));
});

test('an account switch while hand-over waits for the queue cannot send as the new person', async t => {
  const ctx = await linkedSetup(t);
  const workspace = ctx.hub.linear.items.get('workspace');
  let release;
  const blocked = workspace.writes.exclusive(() => new Promise(resolve => { release = resolve; }));
  await until(() => Boolean(release));
  const moving = appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await until(async () => (await ctx.hub.linearBoard.store.get(JSON.stringify(['hub', '/project'])))?.changes.first?.sending);
  workspace.signin.record.person.id = 'other';
  release();
  await blocked;
  await moving;
  await ctx.hub.linearBoard.sync.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  assert.equal(workspace.writes.entries.filter(entry => entry.owner.person_id === 'other').length, 0);
  assert.equal((await ctx.hub.linearBoard.store.get(JSON.stringify(['hub', '/project']))).changes.first, undefined);
});

test('unreachable Linear and an ended sign-in retain moves until the same person returns', async t => {
  const ctx = await linkedSetup(t, { outageWorkspace: true });
  const boards = require('../app/boards');
  const read = () => boards.getBoard(ctx.hub, project);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.fake.outage(true);
  const workspace = ctx.hub.linear.items.get(ctx.workspaceId);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await until(async () => (await read()).linear.state === 'offline');
  assert.equal((await read()).linear.waiting, 1);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'active' });
  ctx.fake.outage(false);
  ctx.advance(300000);
  await until(async () => (await read()).linear.waiting === 0);
  assert.equal(ctx.fake.data.issues[0].state.id, 'open-a');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  await workspace.signin.end('expired');
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'backlog' });
  assert.equal((await read()).linear.state, 'ended');
  assert.equal((await read()).linear.waiting, 1);
  const start = await ctx.signin('sign-in', { workspace_id: ctx.workspaceId });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  const result = await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  assert.equal(result.outcome, 'connected');
  ctx.advance(300000);
  await until(async () => (await read()).linear.waiting === 0);
  assert.equal(ctx.fake.data.issues[0].state.id, 'back');
});

test('settlement during a paused full read survives it and repeated delivery', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const item = await ctx.hub.linearBoard.project(project);
  const sending = ctx.fake.hold('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await deadline(sending.waitUntilHeld);
  const key = (await ctx.hub.linearBoard.store.get(item.key)).changes.first.sending.key;
  const held = ctx.fake.hold('Labels');
  const reading = ctx.hub.linearBoard.sync.request(item);
  await deadline(held.waitUntilHeld);
  sending.release();
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  await until(async () => !(await read()).issue.waiting);
  const saved = await ctx.hub.linearBoard.store.get(item.key);
  const record = saved.issues.first.record;
  held.release();
  await deadline(reading);
  assert.equal((await read()).lane, 'up_next');
  assert.equal((await read()).issue.seen.state_id, 'next');
  await require('../app/linear-board/changes').settle(ctx.hub.linearBoard, {
    machine: 'hub', project: '/project', key, ok: true, record
  });
  assert.equal((await read()).lane, 'up_next');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('a settled write reaches the board under the registered local machine name', async t => {
  const ctx = await linkedSetup(t, { machineName: 'local-name' });
  const boards = require('../app/boards');
  const local = { machine: 'local-name', project: '/project' };
  const read = () => boards.getBoard(ctx.hub, local);
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...local, lane: 'up_next' });
  await until(async () => !(await read()).items[0]?.issue.waiting);
  assert.equal((await read()).items[0].lane, 'up_next');
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(Object.keys((await ctx.hub.linearBoard.store.load()).projects).length, 1);
});

test('another person in the workspace clears saved problems and pending work', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = () => boards.getBoard(ctx.hub, project);
  const seen = (await read()).items[0].issue.seen;
  ctx.fake.data.issues[0].state = { id: 'back' };
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next', seen });
  await until(async () => Boolean((await read()).items[0]?.issue.problem));
  const workspace = ctx.hub.linear.items.get('workspace');
  workspace.signin.record.person = { id: 'other', name: 'Other' };
  await ctx.hub.linearBoard.sync.tick();
  const entry = await ctx.hub.linearBoard.store.get(JSON.stringify(['hub', '/project']));
  assert.deepEqual(entry.changes, {});
  assert.deepEqual(entry.problems, {});
  assert.equal(entry.read_person, 'other');
});

test('a category conflict can be retried using the matching labels now shown', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  const second = (await boards.createGroup(ctx.hub, { ...project, name: 'Second' })).group;
  ctx.fake.data.labels.push({ id: 'second-label', name: 'Second', team: { id: 'team-a' } });
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  ctx.fake.data.issues[0].labelIds = ['label', 'unrelated'];
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, group: second.id, seen });
  await until(async () => Boolean((await read()).issue.problem));
  await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'category' });
  await until(async () => !(await read()).issue.waiting);
  assert.equal((await read()).issue.problem, null);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds.sort(), ['second-label', 'unrelated']);
});

test('an unfollowed issue card stays while its move is waiting and leaves on success', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = () => boards.getBoard(ctx.hub, project);
  const held = ctx.fake.hold('UpdateIssue');
  await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  await deadline(held.waitUntilHeld);
  const raw = ctx.fake.data.issues[0];
  raw.assignee = { id: 'other' };
  raw.creator = { id: 'other' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await read()).items[0].issue.waiting, true);
  held.release();
  await until(async () => (await read()).items.length === 0);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('finished linked issues keep category moves local and reject an empty placement', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.issues[0].state = { id: 'done-a' };
  ctx.fake.data.issues[0].updatedAt = '2026-02-01T00:00:00Z';
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  await assert.rejects(appRoute(ctx, 'PUT', 'boards/items/linked', { ...project }), { status: 400 });
  assert.equal((await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, group: group.id })).status, 200);
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === 'linked');
  await until(async () => !(await read()).issue.waiting);
  assert.equal((await read()).group, group.id);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a full read removes a permanently deleted issue card even while its move waits', async t => {
  const ctx = await linkedSetup(t);
  await until(() => !ctx.hub.linearBoard.sync.running.size);
  const writes = ctx.hub.linear.items.get('workspace').writes;
  let release;
  const blocked = writes.exclusive(() => new Promise(resolve => { release = resolve; }));
  await until(() => Boolean(release));
  t.after(() => release());
  const moving = appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane: 'up_next' });
  const item = await ctx.hub.linearBoard.project(project);
  await until(async () => Boolean((await ctx.hub.linearBoard.store.get(item.key)).changes.first?.sending));
  ctx.fake.data.issues.splice(0, 1);
  let board, saved;
  try {
    await ctx.hub.linearBoard.sync.request(item);
    board = await require('../app/boards').getBoard(ctx.hub, project);
    saved = await ctx.hub.linearBoard.store.get(item.key);
  } finally {
    release();
    await blocked;
    await moving;
  }
  assert.equal(board.items.length, 0);
  assert.equal(saved.changes.first, undefined);
  assert.equal(saved.issues.first, undefined);
});

test('reassigning to nobody and back while the first send waits ends with me', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const held = ctx.fake.hold('UpdateIssue');
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: null });
  await deadline(held.waitUntilHeld);
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'person' });
  held.release();
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.data.issues[0].assignee.id, 'person');
});

test('a newly created category can be used before the next Linear refresh', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const item = await ctx.hub.linearBoard.project(project);
  ctx.fake.data.labels.push({ id: 'second-label', name: 'Second', team: { id: 'team-a' } });
  ctx.fake.data.issues[0].labelIds = ['label', 'unrelated'];
  await ctx.hub.linearBoard.sync.request(item);
  await boards.createGroup(ctx.hub, { ...project, name: 'Label' });
  const second = (await boards.createGroup(ctx.hub, { ...project, name: 'Second' })).group;
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linear:first');
  const seen = (await read()).issue.seen;
  assert.equal((await appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, group: second.id, seen })).status, 200);
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues[0].labelIds.sort(), ['second-label', 'unrelated']);
});

test('project-lead batches validate every move before applying linked or local items', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  ctx.fake.data.issues.push(issue('card', 'team-a', 'open-a', 'person', 'person'),
    issue('second', 'team-a', 'open-a', 'person', 'person'));
  await ctx.hub.linearBoard.sync.request(await ctx.hub.linearBoard.project(project));
  await thread(ctx, 'linked');
  await thread(ctx, 'linked-two');
  await thread(ctx, 'local');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked-two', issue: 'second' });
  await require('../app/settings').update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'lead', { project_lead: true, active_lead: 'test-lead',
    sessions: [{ name: 'test-lead', role: 'lead', live: true, ready: true, status: 'ready',
      machine: 'hub', worktree: '/worktree/project-lead-lead' }] });
  const call = moves => require('../app/project-lead-actions').dispatch(ctx.hub,
    { calling_session: 'test-lead', action: 'board-move', moves }, 'hub');
  const read = () => boards.getBoard(ctx.hub, project);
  const before = await read();
  assert.ok(before.items.some(row => row.id === 'linear:card'));
  const invalid = [
    { moves: [{ thread: 'local', lane: 'backlog' }, { thread: 'linked', group: 'missing' }], status: 404 },
    { moves: [{ thread: 'linked', lane: 'up_next' }, { thread: 'linear:card', lane: 'backlog' }], status: 403 }
  ];
  for (const { moves, status } of invalid) {
    await assert.rejects(call(moves), { status });
    assert.deepEqual((await read()).items, before.items);
    assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  }
  const result = await call([{ thread: 'linked', lane: 'up_next' }, { thread: 'local', lane: 'backlog' },
    { thread: 'linked-two', lane: 'backlog' }]);
  assert.deepEqual(result.updated.map(row => row.thread_id), ['linked', 'local', 'linked-two']);
  await until(async () => (await read()).items.filter(row => ['linked', 'linked-two'].includes(row.id))
    .every(row => !row.issue.waiting));
  const board = await read();
  assert.equal(board.items.find(row => row.id === 'linked').lane, 'up_next');
  assert.equal(board.items.find(row => row.id === 'local').lane, 'backlog');
  assert.equal(board.items.find(row => row.id === 'linked-two').lane, 'backlog');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.data.issues.find(row => row.id === 'first').state.id, 'next');
  assert.equal(ctx.fake.data.issues.find(row => row.id === 'second').state.id, 'back');
});

test('project-lead automatic grouping of a linked idea stays on the board', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await thread(ctx, 'idea', { stub: true, sessions: [] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea', issue: 'first' });
  await require('../app/settings').update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'lead', { project_lead: true, active_lead: 'test-lead',
    sessions: [{ name: 'test-lead', role: 'lead', live: true, ready: true, status: 'ready',
      machine: 'hub', worktree: '/worktree/project-lead-lead' }] });
  const result = await require('../app/project-lead-actions').dispatch(ctx.hub,
    { calling_session: 'test-lead', action: 'board-move', moves: [{ thread: 'idea', group: group.id, if_auto: true }] }, 'hub');
  assert.equal(result.updated[0].group, group.id);
  const board = await boards.getBoard(ctx.hub, project);
  assert.equal(board.items.find(row => row.id === 'idea').group, group.id);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('signing into the same workspace as another person drops old changes and notes', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  const seen = (await read()).issue.seen;
  const raw = ctx.fake.data.issues[0];
  raw.state = { id: 'back' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen });
  await until(async () => Boolean((await read()).issue.problem));
  const workspace = ctx.hub.linear.items.get('workspace');
  await workspace.signin.end('expired');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'active' });
  assert.equal((await read()).issue.waiting, true);
  assert.equal((await read()).issue.problem.kind, 'conflict');

  const key = JSON.stringify(['hub', '/project']);
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 1, projects: [key] });
  ctx.fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' },
    client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  const result = await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  assert.equal(result.outcome, 'connected');
  await until(async () => (await read()).issue?.assignee?.id === 'person');
  assert.equal((await read()).issue.waiting, false);
  assert.equal((await read()).issue.problem, null);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('moving again after a teammate moved the issue back is not a conflict', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen: (await read()).issue.seen });
  await until(async () => !(await read()).issue.waiting);
  const row = ctx.fake.data.issues[0];
  row.state = { id: 'open-a' };
  row.updatedAt = new Date(Date.parse(row.updatedAt) + 1).toISOString();
  const item = await ctx.hub.linearBoard.project(project);
  const record = await (await ctx.hub.linearBoard.handle(item)).issue('first');
  await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace', current: () => true });
  assert.equal((await read()).lane, 'active');
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'up_next', seen: (await read()).issue.seen });
  await until(async () => !(await read()).issue.waiting);
  assert.equal((await read()).issue.problem, null);
  assert.equal(row.state.id, 'next');
});

test('a settled reassignment still shows the lane a teammate chose meanwhile', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  assert.equal((await read()).lane, 'active');
  const seen = (await read()).issue.seen;
  ctx.fake.data.issues[0].state = { id: 'next' };
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'other', seen });
  await until(async () => !(await read()).issue.waiting);
  const row = await read();
  assert.equal(row.lane, 'up_next');
  assert.equal(row.issue.assignee.id, 'other');
  assert.equal(row.issue.problem, null);
});

test('moving back to where a held change is heading drops the waiting move', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  const move = lane => appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane });
  const held = ctx.fake.hold('UpdateIssue');
  await move('up_next');
  await deadline(held.waitUntilHeld);
  await move('backlog');
  assert.equal((await boards.getBoard(ctx.hub, project)).linear.waiting, 2);
  await move('up_next');
  assert.equal((await boards.getBoard(ctx.hub, project)).linear.waiting, 1);
  held.release();
  await until(async () => (await boards.getBoard(ctx.hub, project)).linear.waiting === 0);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
});

test('unlinking drops the waiting change and lets the one already queued finish', async t => {
  const ctx = await linkedSetup(t);
  const boards = require('../app/boards');
  await thread(ctx, 'linked');
  const move = lane => appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const held = ctx.fake.hold('UpdateIssue');
  await move('up_next');
  await deadline(held.waitUntilHeld);
  await move('backlog');
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'linked' });
  held.release();
  await until(async () => (await boards.getBoard(ctx.hub, project)).linear.waiting === 0);
  assert.equal(ctx.fake.data.issues[0].state.id, 'next');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('switching the board off lets a queued change finish and hands over nothing new', async t => {
  const ctx = await linkedSetup(t);
  const held = ctx.fake.hold('UpdateIssue');
  const move = lane => appRoute(ctx, 'PUT', 'boards/items/linear:first', { ...project, lane });
  await move('up_next');
  await deadline(held.waitUntilHeld);
  await move('backlog');
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
  held.release();
  await until(() => ctx.fake.data.issues[0].state.id === 'next');
  await ctx.hub.linearBoard.sync.tick();
  const item = await ctx.hub.linearBoard.project(project);
  await until(async () => (await ctx.hub.linearBoard.store.get(item.key)).changes.first?.waiting === null);
  await ctx.hub.linearBoard.sync.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('finish chooses its own guarded update and preserves other waiting wishes', () => {
  const { emptyEntry } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  const entry = emptyEntry({ machine: 'hub', path: '/project' });
  entry.states = [
    { id: 'back', team_id: 't', type: 'backlog', position: 1 },
    { id: 'active', team_id: 't', type: 'started', position: 2 },
    { id: 'done', team_id: 't', type: 'completed', position: 1 },
    { id: 'cancel', team_id: 't', type: 'canceled', position: 1 }
  ];
  entry.lanes.t = { active: 'active' };
  entry.issues.i = { record: { id: 'i', team_id: 't', state_id: 'back', assignee_id: null, label_ids: [] }, applied_labels: [], matching: [] };
  const seen = { state_id: 'back', assignee_id: null, label_ids: [] };
  changes.wish(entry, 'i', { owner: 'person', lane: 'active' }, seen, null);
  changes.finish(entry, 'i', 'completed');
  assert.deepEqual(entry.changes.i.sending.request.input, { state_id: 'done' });
  assert.deepEqual(entry.changes.i.sending.request.expect, { state_id: 'back' });
  assert.equal(entry.changes.i.waiting.wishes.owner.value, 'person');
  assert.equal(entry.changes.i.waiting.wishes.lane, undefined);
  entry.changes.i.sending = null;
  entry.issues.i.record.state_id = 'done';
  changes.finish(entry, 'i', 'started', { state_id: 'done' });
  assert.deepEqual(entry.changes.i.sending.request.input, { state_id: 'active' });
  entry.changes.i.sending = null;
  entry.issues.i.record.state_id = 'cancel';
  changes.finish(entry, 'i', 'started', { state_id: 'done' });
  assert.equal(entry.changes.i.sending.request.input.assignee_id, 'person');
  entry.changes.i.sending = null;
  changes.finish(entry, 'i', 'completed');
  assert.equal(entry.changes.i.sending, null);
  entry.issues.i.record.state_id = 'back';
  changes.finish(entry, 'i', 'canceled');
  assert.equal(entry.changes.i.sending.request.input.state_id, 'cancel');
  entry.changes.i.sending = null;
  entry.states = entry.states.filter(state => state.type !== 'completed');
  changes.finish(entry, 'i', 'completed');
  assert.equal(entry.changes.i.sending, null);
});

test('finish refusal can be retried or dismissed without moving the card', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const changes = require('../app/linear-board/changes');
  const boards = require('../app/boards');
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'linked');
  const lane = (await read()).lane;
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'completed'));
  await changes.handOver(owner, item, 'first');
  await until(async () => (await read()).issue.problem?.field === 'finish');
  assert.equal((await read()).lane, lane);
  await owner.retry({ ...project, issue: 'first', field: 'finish' });
  await until(async () => !(await read()).issue.waiting);
  assert.equal(ctx.fake.data.issues[0].state.id, 'done-a');
  assert.equal((await read()).lane, lane);
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'started', { state_id: 'done-a' }));
  await changes.handOver(owner, item, 'first');
  await until(async () => (await read()).issue.problem?.field === 'finish');
  await owner.dismiss({ ...project, issue: 'first', field: 'finish' });
  assert.equal((await read()).issue.problem, null);
});

test('finish conflicts recalculate closing wishes and drop reopening wishes', async t => {
  for (const type of ['completed', 'canceled', 'started']) {
    await t.test(type, async t => {
      const ctx = await linkedSetup(t);
      await thread(ctx, 'linked');
      await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
      ctx.fake.data.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team: { id: 'team-a' } });
      const owner = ctx.hub.linearBoard, item = await owner.project(project);
      const raw = ctx.fake.data.issues[0];
      raw.state = { id: type === 'started' ? 'done-a' : 'back' };
      await until(() => !owner.sync.running.size);
      await owner.sync.request(item);
      const changes = require('../app/linear-board/changes');
      await owner.store.change(item.key, draft => changes.finish(draft, 'first', type, { state_id: 'done-a' }));
      assert.ok((await owner.store.get(item.key)).changes.first.sending);
      raw.state = { id: type === 'started' ? 'back' : 'next' };
      raw.updatedAt = '2026-02-01T00:00:00Z';
      await changes.handOver(owner, item, 'first');
      await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
      assert.equal(raw.state.id, type === 'started' ? 'back' : type === 'completed' ? 'done-a' : 'cancel');
      assert.equal((await owner.store.get(item.key)).problems.first, undefined);
    });
  }
});

test('finish sends separately from waiting owner and category changes', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const boards = require('../app/boards'), changes = require('../app/linear-board/changes');
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const held = ctx.fake.hold('UpdateIssue');
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'completed'));
  await changes.handOver(owner, item, 'first');
  await deadline(held.waitUntilHeld);
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'other' });
  await appRoute(ctx, 'PUT', 'boards/items/linked', { ...project, lane: 'backlog', group: group.id });
  held.release();
  await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
  const sent = ctx.fake.requests('UpdateIssue');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].body.variables.input, { stateId: 'done-a' });
  assert.equal(sent[1].body.variables.input.assigneeId, 'other');
  assert.deepEqual(sent[1].body.variables.input.addedLabelIds, ['label']);
  assert.equal(sent[1].body.variables.input.stateId, undefined);
});

test('a waiting reopen is dropped if a teammate moved the finished issue', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const raw = ctx.fake.data.issues[0];
  raw.state = { id: 'done-a' };
  await owner.sync.request(item);
  const held = ctx.fake.hold('UpdateIssue');
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'first', assignee_id: 'other' });
  await deadline(held.waitUntilHeld);
  const changes = require('../app/linear-board/changes');
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'started', { state_id: 'done-a' }));
  raw.state = { id: 'back' };
  raw.updatedAt = '2026-02-01T00:00:00Z';
  held.release();
  await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
  assert.equal(raw.state.id, 'back');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('finish refusal for a part without a card is quiet', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart } = require('../app/linear-board/store');
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: { ...emptyPart(), issue_id: 'first' } };
    delete draft.placements.first;
  });
  const changes = require('../app/linear-board/changes');
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await owner.store.change(item.key, draft => changes.finish(draft, 'first', 'completed'));
  await changes.handOver(owner, item, 'first');
  await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
  assert.equal((await owner.store.get(item.key)).problems.first, undefined);
});

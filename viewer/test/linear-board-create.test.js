'use strict';

process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const boards = require('../app/boards');
const { linkedSetup, boardRoute, until, deadline, thread, appRoute, project, issue } = require('./helpers/linear-board');

test('create saves a pending link and sends user text, placement, and the correct assignee', async t => {
  const ctx = await linkedSetup(t);
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await thread(ctx, 'started');
  await thread(ctx, 'idea', { stub: true, sessions: [] });
  await boards.moveItems(ctx.hub, { ...project, moves: [
    { thread: 'started', lane: 'active', group: group.id },
    { thread: 'idea', lane: 'backlog', group: group.id }
  ] });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: 'Human text' });
  await deadline(held.waitUntilHeld);
  const boardResponse = await appRoute(ctx, 'GET', 'boards?machine=hub&project=%2Fproject');
  assert.equal(boardResponse.status, 200);
  let row = boardResponse.body.items.find(item => item.id === 'started');
  assert.equal(row.issue.status, 'creating');
  assert.equal(row.issue.identifier, null);
  held.release();
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'started').issue.status === 'open');
  let sent = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(sent.description, 'Human text');
  assert.equal(sent.teamId, 'team-a');
  assert.equal(sent.stateId, 'open-a');
  assert.equal(sent.assigneeId, 'person');
  assert.deepEqual(sent.labelIds, ['label']);
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'idea', title: 'Idea', description: 'Idea text' });
  await until(() => ctx.fake.requests('CreateIssue').length === 2);
  sent = ctx.fake.requests('CreateIssue')[1].body.variables.input;
  assert.equal(sent.stateId, 'back');
  assert.equal(sent.assigneeId, null);
  assert.deepEqual(sent.labelIds, ['label']);
});

test('refused create keeps its text for retry and can be dismissed', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'started');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: 'Human text' });
  let row;
  await until(async () => (row = (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'started')).create_failed);
  assert.deepEqual({ ...row.create_failed, id: 'id' }, { id: 'id', title: 'Work', description: 'Human text', team_id: 'team-a' });
  assert.equal(row.issue, undefined);
  await boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: row.create_failed.id, field: 'create' });
  assert.equal((await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'started').create_failed, undefined);
});

test('create rejects unknown fields and targets outside the board', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'started');
  await thread(ctx, 'elsewhere', { project: '/another-project' });
  const body = { ...project, thread: 'started', title: 'Work', description: '' };
  await assert.rejects(appRoute(ctx, 'POST', 'linear-board/create', { ...body, extra: true }), { status: 400 });
  await assert.rejects(appRoute(ctx, 'POST', 'linear-board/create', { ...body, thread: 'missing' }), { status: 404 });
  await assert.rejects(appRoute(ctx, 'POST', 'linear-board/create', { ...body, thread: 'elsewhere' }), { status: 404 });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('moves and reassignment while creation is pending are sent after it succeeds', async t => {
  const ctx = await linkedSetup(t);
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await thread(ctx, 'started');
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: '' });
  await deadline(held.waitUntilHeld);
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'started');
  const issue = (await read()).issue;
  await appRoute(ctx, 'PUT', 'boards/items/started', { ...project, lane: 'backlog', group: group.id, seen: issue.seen });
  await boardRoute(ctx, 'POST', 'assign', { ...project, issue: issue.id, assignee_id: 'other', seen: issue.seen });
  held.release();
  await until(async () => (await read()).issue.status === 'open' && !(await read()).issue.waiting);
  const created = ctx.fake.data.issues.find(value => value.id === issue.id);
  assert.equal(created.state.id, 'back');
  assert.equal(created.assignee.id, 'other');
  assert.deepEqual(created.labelIds, ['label']);
  assert.equal((await read()).lane, 'backlog');
  assert.equal((await read()).group, group.id);
});

test('create requires a team for a followed project with multiple teams', async t => {
  const ctx = await linkedSetup(t);
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['team-a', 'team-b'] });
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'project', id: 'both' } });
  await thread(ctx, 'started');
  await thread(ctx, 'idea', { stub: true, sessions: [] });
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'Label' })).group;
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'idea', group: group.id }] });
  const body = { ...project, thread: 'started', title: 'Work', description: '' };
  await assert.rejects(boardRoute(ctx, 'POST', 'create', body), { status: 400 });
  await boardRoute(ctx, 'POST', 'create', { ...body, team_id: 'team-b' });
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  const sent = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(sent.teamId, 'team-b');
  assert.equal(sent.projectId, 'both');
  await boardRoute(ctx, 'POST', 'create', { ...body, thread: 'idea', team_id: 'team-a' });
  await until(() => ctx.fake.requests('CreateIssue').length === 2);
  const idea = ctx.fake.requests('CreateIssue')[1].body.variables.input;
  assert.equal(idea.projectId, 'both');
  assert.equal(idea.assigneeId, null);
  assert.equal(idea.stateId, 'back');
  assert.deepEqual(idea.labelIds, ['label']);
});

test('create refuses settings changed between checking and saving', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'started');
  const board = ctx.hub.linearBoard;
  const store = board.store;
  const touch = board.sync.touch.bind(board.sync);
  const change = store.change.bind(store);
  let intercept = false;
  board.sync.touch = (...args) => {
    intercept = true;
    board.sync.touch = touch;
    return touch(...args);
  };
  store.change = async (...args) => {
    if (intercept) {
      intercept = false;
      store.change = change;
      const settings = await boardRoute(ctx, 'GET', 'settings');
      await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
    }
    return change(...args);
  };
  await assert.rejects(boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: '' }), { status: 409 });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('a watcher observing an unsettled creation keeps its identifier hidden', async t => {
  const ctx = await linkedSetup(t, { outageWorkspace: true });
  await thread(ctx, 'started');
  const held = ctx.fake.holdAfterApplying('CreateIssue');
  try {
    await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: '' });
    await deadline(held.waitUntilHeld);
    const id = ctx.fake.data.issues.at(-1).id;
    const item = await ctx.hub.linearBoard.project(project);
    const record = await (await ctx.hub.linearBoard.handle(item)).issue(id);
    await ctx.hub.linearBoard.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: 'workspace-outage', current: () => true });
    const row = (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === 'started');
    assert.equal(row.issue.status, 'creating');
    assert.equal(row.issue.identifier, null);
    assert.equal(row.issue.url, null);
  } finally { held.release(); }
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === 'started').issue.status === 'open');
});

test('an issue on another team is not accepted as a board issue', async t => {
  const ctx = await linkedSetup(t);
  ctx.fake.data.issues.push(issue('outside', 'team-b', 'open-b', 'person', 'person'));
  await assert.rejects(boardRoute(ctx, 'GET', 'issues/outside'), { status: 404 });
  await assert.rejects(boardRoute(ctx, 'GET', 'people?issue=outside'), { status: 404 });
  await assert.rejects(boardRoute(ctx, 'POST', 'assign', { ...project, issue: 'outside', assignee_id: 'person' }), { status: 404 });
  await assert.rejects(boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: 'outside', field: 'owner' }), { status: 404 });
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('a create failure on an archived item is not a board problem', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'started');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: '' });
  let row;
  await until(async () => (row = (await boards.getBoard(ctx.hub, project)).items.find(value => value.id === 'started')).create_failed);
  const record = await ctx.hub.thread('started');
  record.archived = true;
  await ctx.hub.save(record);
  await assert.rejects(boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: row.create_failed.id, field: 'create' }), { status: 404 });
});

test('opening an idea while its issue is being created takes the issue on once it exists', async t => {
  const ctx = await linkedSetup(t);
  ctx.hub.call = async () => { throw Object.assign(new Error('machine unavailable'), { status: 503 }); };
  await thread(ctx, 'idea', { stub: true, sessions: [], context: 'Idea' });
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'idea', title: 'Idea', description: '' });
  await deadline(held.waitUntilHeld);
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'idea');
  const pending = (await read()).issue;
  const opened = await appRoute(ctx, 'POST', 'threads/idea/open', { linear: { seen: pending.seen } });
  assert.equal(opened.status, 200);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
  held.release();
  await until(async () => (await read()).issue?.status === 'open' && !(await read()).issue.waiting);
  const created = ctx.fake.data.issues.find(value => value.id === pending.id);
  assert.equal(created.assignee?.id, 'person');
  assert.equal(created.state.id, 'open-a');
  assert.equal((await read()).issue.problem, null);
  assert.equal((await read()).lane, 'active');
});

test('a move made while an issue is created without a state is not a conflict', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'started');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'started', lane: 'someday' }] });
  const read = async () => (await boards.getBoard(ctx.hub, project)).items.find(item => item.id === 'started');
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'started', title: 'Work', description: '' });
  await deadline(held.waitUntilHeld);
  const pending = (await read()).issue;
  assert.equal(pending.seen.state_id, null);
  await appRoute(ctx, 'PUT', 'boards/items/started', { ...project, lane: 'up_next', seen: pending.seen });
  held.release();
  await until(async () => (await read()).issue?.status === 'open' && !(await read()).issue.waiting);
  assert.equal((await read()).issue.problem, null);
  assert.equal(ctx.fake.data.issues.find(value => value.id === pending.id).state.id, 'next');
  assert.equal((await read()).lane, 'up_next');
});

test('people can be read for an issue that is still being created', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'idea', { stub: true, sessions: [], context: 'Idea' });
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'idea', title: 'Work', description: '' });
  await deadline(held.waitUntilHeld);
  const id = (await boards.getBoard(ctx.hub, project)).items.find(row => row.id === 'idea').issue.id;
  assert.deepEqual((await boardRoute(ctx, 'GET', `people?issue=${id}`)).items.map(row => row.id).sort(), ['other', 'person']);
  held.release();
});

test('automatic part reservation saves its request and settled text', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart } = require('../app/linear-board/store');
  const { reserveCreate } = require('../app/linear-board/actions');
  const board = await boards.getLocalBoard(ctx.hub, project);
  let id;
  const held = ctx.fake.hold('CreateIssue');
  await owner.store.change(item.key, draft => {
    draft.updates.parts.coordinator = { item: emptyPart() };
    id = reserveCreate(owner, draft, board, { target: { coordinator: 'coordinator', item: 'item' },
      team_id: 'team-a', title: 'Part', description: 'Part text', parent_id: 'first' });
    assert.throws(() => reserveCreate(owner, draft, board, { target: { coordinator: 'coordinator', item: 'item' },
      team_id: 'team-a', title: 'Again', description: 'Text' }), { status: 409 });
    assert.equal(draft.changes[id].sending.request.by_user, undefined);
    assert.equal(require('../app/linear-board/changes').savedIssue(draft, id).record.parent_id, 'first');
  });
  await require('../app/linear-board/changes').handOver(owner, item, id);
  await deadline(held.waitUntilHeld);
  const sent = ctx.fake.requests('CreateIssue').at(-1).body.variables.input;
  assert.equal(sent.assigneeId, null);
  assert.equal(sent.stateId, 'back');
  assert.equal(sent.parentId, 'first');
  assert.equal(sent.labelIds, undefined);
  assert.equal(sent.description, 'Part text\n\nWritten by an agent in Wheelchair.');
  held.release();
  await until(async () => !(await owner.store.get(item.key)).changes[id]?.sending);
  const part = (await owner.store.get(item.key)).updates.parts.coordinator.item;
  assert.equal(part.issue_id, id);
  assert.equal(part.linear.title, 'Part');
  assert.equal(part.linear.description, sent.description);
  assert.deepEqual(part.tried, { title: 'Part', description: 'Part text' });
});

test('a refused parent retries a moved part without losing its link or take-on', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'member', { stub: true, sessions: [] });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart, emptyRun } = require('../app/linear-board/store');
  const actions = require('../app/linear-board/actions');
  const changes = require('../app/linear-board/changes');
  const board = await boards.getLocalBoard(ctx.hub, project);
  const held = ctx.fake.hold('CreateIssue');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  let id;
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: { ...emptyPart(), text: { title: 'Part', description: 'Text' } } };
    id = actions.reserveCreate(owner, draft, board, { target: { coordinator: 'c', item: 'p' }, team_id: 'team-a',
      title: 'Part', description: 'Text', parent_id: 'first' });
  });
  await changes.handOver(owner, item, id);
  await deadline(held.waitUntilHeld);
  await owner.store.change(item.key, draft => {
    const part = draft.updates.parts.c.p;
    draft.updates.runs.member = { 1: { ...emptyRun(), ...part } };
    delete draft.updates.parts.c.p;
    draft.links.member = { issue_id: id, round: 1 };
    changes.wish(draft, id, { take_on: {} }, { assignee_id: null, state_id: 'back', label_ids: [] }, null);
  });
  held.release();
  await until(async () => (await owner.store.get(item.key)).updates.runs.member[1].linear.title === 'Part');
  const entry = await owner.store.get(item.key), run = entry.updates.runs.member[1];
  assert.equal(entry.links.member.issue_id, id);
  assert.equal(run.suffix, 'Part of https://example.invalid/first');
  const sent = ctx.fake.requests('CreateIssue');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].body.variables.input.parentId, 'first');
  assert.equal(sent[1].body.variables.input.parentId, undefined);
  assert.match(sent[1].body.variables.input.description, /Part of https:\/\/example\.invalid\/first/);
  assert.equal(run.tried.description, 'Text\n\nPart of https://example.invalid/first');
  await until(async () => !(await owner.store.get(item.key)).changes[id]?.sending);
  assert.equal(ctx.fake.data.issues.find(issue => issue.id === id).assignee.id, 'person');
});

test('manual and automatic creation racing for one thread reserve only one issue', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'racing');
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const board = await boards.getLocalBoard(ctx.hub, project);
  const { reserveCreate } = require('../app/linear-board/actions');
  const automatic = owner.store.change(item.key, draft => reserveCreate(owner, draft, board, {
    target: { thread: 'racing', round: 1 }, team_id: 'team-a', title: 'Automatic', description: 'Text' }));
  const manual = boardRoute(ctx, 'POST', 'create', { ...project, thread: 'racing', title: 'Manual', description: 'Text' });
  const outcomes = await Promise.allSettled([automatic, manual]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(result => result.status === 'rejected').reason.status, 409);
  const entry = await owner.store.get(item.key);
  assert.equal(Object.keys(entry.changes).length, 1);
  assert.ok(entry.links.racing.issue_id);
});

test('refused create clears all holders after a part moves to its thread', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'member');
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart, emptyRun } = require('../app/linear-board/store');
  const actions = require('../app/linear-board/actions'), changes = require('../app/linear-board/changes');
  const board = await boards.getLocalBoard(ctx.hub, project);
  const held = ctx.fake.hold('CreateIssue');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  let id;
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: emptyPart() };
    id = actions.reserveCreate(owner, draft, board, { target: { coordinator: 'c', item: 'p' }, team_id: 'team-a', title: 'Part', description: 'Text' });
  });
  await changes.handOver(owner, item, id);
  await deadline(held.waitUntilHeld);
  await owner.store.change(item.key, draft => {
    draft.links.member = { issue_id: id, round: 1 };
    draft.updates.runs.member = { 1: { ...emptyRun(), issue_id: id } };
  });
  held.release();
  await until(async () => !(await owner.store.get(item.key)).changes[id]);
  const entry = await owner.store.get(item.key);
  assert.equal(entry.links.member, undefined);
  assert.equal(entry.updates.runs.member[1].issue_id, null);
  assert.equal(entry.updates.parts.c.p.issue_id, null);
  assert.equal(entry.updates.runs.member[1].create_refused, true);
  assert.equal(entry.updates.parts.c.p.create_refused, true);
  assert.equal(entry.problems[id][0].field, 'create');
});

test('a part parent refusal falls back after the hub restarts', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart } = require('../app/linear-board/store');
  const actions = require('../app/linear-board/actions');
  const board = await boards.getLocalBoard(ctx.hub, project);
  clearInterval(ctx.hub.linearTimer);
  let id;
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: emptyPart() };
    id = actions.reserveCreate(owner, draft, board, { target: { coordinator: 'c', item: 'p' }, team_id: 'team-a',
      title: 'Part', description: 'Text', parent_id: 'first' });
  });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await until(async () => (await restarted.linearBoard.store.get(item.key)).updates.parts.c.p.linear.title === 'Part');
  const part = (await restarted.linearBoard.store.get(item.key)).updates.parts.c.p;
  assert.equal(part.issue_id, id);
  assert.equal(part.suffix, 'Part of https://example.invalid/first');
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
  assert.equal(ctx.fake.requests('CreateIssue')[1].body.variables.input.parentId, undefined);
});

test('a settled automatic thread create records Linear text and attempted text on its run', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'automatic');
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyRun } = require('../app/linear-board/store');
  const board = await boards.getLocalBoard(ctx.hub, project);
  const changes = require('../app/linear-board/changes');
  let id;
  await owner.store.change(item.key, draft => {
    id = require('../app/linear-board/actions').reserveCreate(owner, draft, board, {
      target: { thread: 'automatic', round: 1 }, team_id: 'team-a', title: 'Title', description: 'Text' });
    draft.updates.runs.automatic = { 1: { ...emptyRun(), issue_id: id } };
  });
  await changes.handOver(owner, item, id);
  await until(async () => (await owner.store.get(item.key)).updates.runs.automatic[1].linear.title === 'Title');
  const run = (await owner.store.get(item.key)).updates.runs.automatic[1];
  assert.deepEqual(run.tried, { title: 'Title', description: 'Text' });
  assert.deepEqual(run.linear, { title: 'Title', description: 'Text\n\nWritten by an agent in Wheelchair.' });
});

test('a refused unstarted part has no board failure note', async t => {
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart } = require('../app/linear-board/store');
  const board = await boards.getLocalBoard(ctx.hub, project);
  const changes = require('../app/linear-board/changes');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  let id;
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: emptyPart() };
    id = require('../app/linear-board/actions').reserveCreate(owner, draft, board, {
      target: { coordinator: 'c', item: 'p' }, team_id: 'team-a', title: 'Part', description: 'Text' });
  });
  await changes.handOver(owner, item, id);
  await until(async () => !(await owner.store.get(item.key)).changes[id]);
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.parts.c.p.issue_id, null);
  assert.equal(entry.updates.parts.c.p.create_refused, true);
  assert.equal(entry.problems[id], undefined);
});

test('a moved part keeps its waiting take-on when its parent is refused after restart', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'member', { stub: true, sessions: [] });
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const { emptyPart, emptyRun } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  const board = await boards.getLocalBoard(ctx.hub, project);
  clearInterval(ctx.hub.linearTimer);
  let id;
  await owner.store.change(item.key, draft => {
    draft.updates.parts.c = { p: emptyPart() };
    id = require('../app/linear-board/actions').reserveCreate(owner, draft, board, {
      target: { coordinator: 'c', item: 'p' }, team_id: 'team-a', title: 'Part', description: 'Text', parent_id: 'first' });
    draft.updates.runs.member = { 1: { ...emptyRun(), issue_id: id } };
    delete draft.updates.parts.c.p;
    draft.links.member = { issue_id: id, round: 1 };
    changes.wish(draft, id, { take_on: {} }, { assignee_id: null, state_id: 'back', label_ids: [] }, null);
  });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await until(async () => (await restarted.linearBoard.store.get(item.key)).updates.runs.member[1].linear.title === 'Part');
  await until(async () => !(await restarted.linearBoard.store.get(item.key)).changes[id]?.sending);
  const entry = await restarted.linearBoard.store.get(item.key);
  assert.equal(entry.links.member.issue_id, id);
  assert.equal(entry.updates.runs.member[1].suffix, 'Part of https://example.invalid/first');
  assert.equal(ctx.fake.data.issues.find(issue => issue.id === id).assignee.id, 'person');
});

test('internal create carries its id and key, agent line, and settles the reserved link', async t => {
  const ctx = await linkedSetup(t), board = ctx.hub.linearBoard;
  await thread(ctx, 'agent');
  const results = [];
  const registration = [...ctx.hub.linear.handlers.values()].find(value => value.prefix === 'board:');
  const settle = registration.handler;
  registration.handler = async result => { results.push(result); await settle(result); };
  const held = ctx.fake.hold('CreateIssue'), item = await board.project(project);
  await board.create({ ...project, thread: 'agent', title: 'Agent', description: 'Details' },
    { issue_id: '12345678-1234-4234-8234-123456789abc', write_key: 'board:setup:test:1', agent: true });
  await deadline(held.waitUntilHeld);
  assert.equal(board.sendingCreate(await board.store.get(item.key), 'agent'), true);
  const sent = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(sent.id, '12345678-1234-4234-8234-123456789abc');
  assert.match(sent.description, /Written by an agent in Wheelchair\.$/);
  held.release();
  await until(async () => results.length && !board.sendingCreate(await board.store.get(item.key), 'agent'));
  assert.equal(results[0].key, 'board:setup:test:1');
  assert.equal(results[0].ok, true);
  await thread(ctx, 'refused');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await board.create({ ...project, thread: 'refused', title: 'No', description: '' },
    { write_key: 'board:setup:test:2', agent: true });
  await until(async () => results.length === 2 && !(await board.store.get(item.key)).links.refused);
  assert.equal(results[1].key, 'board:setup:test:2');
  assert.equal(results[1].ok, false);
});

test('internal options are refused by the browser and invalid write keys are refused', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'agent');
  const body = { ...project, thread: 'agent', title: 'Agent', description: '' };
  for (const [key, value] of Object.entries({ issue_id: 'id', write_key: 'board:key', agent: true, owner: { workspace_id: 'workspace', person_id: 'person' } })) {
    await assert.rejects(appRoute(ctx, 'POST', 'linear-board/create', { ...body, [key]: value }), { status: 400 });
  }
  await assert.rejects(ctx.hub.linearBoard.create(body, { write_key: 'wrong:key' }), { status: 400 });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('adding a label replaces its record and the next create uses it without sync', async t => {
  const ctx = await linkedSetup(t), board = ctx.hub.linearBoard;
  const group = (await boards.createGroup(ctx.hub, { ...project, name: 'New category' })).group;
  await thread(ctx, 'agent');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'agent', group: group.id }] });
  const record = { id: 'new-label', name: 'New category', color: '#fff', is_group: false, team_id: 'team-a' };
  await board.addLabel(project, { ...record, name: 'Old name' });
  await board.addLabel(project, record);
  const item = await board.project(project);
  assert.deepEqual((await board.store.get(item.key)).labels.filter(label => label.id === record.id), [record]);
  await board.create({ ...project, thread: 'agent', title: 'Agent', description: '' });
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, ['new-label']);
});

test('reservation rejects linked items and stale settings', async t => {
  const ctx = await linkedSetup(t), board = ctx.hub.linearBoard;
  await thread(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const item = await board.project(project), entry = await board.store.get(item.key);
  const fields = { rev: entry.rev, team_id: 'team-a', title: 'Work', description: '' };
  const { reserveIssue } = require('../app/linear-board/actions');
  await assert.rejects(reserveIssue(board, item, 'linked', fields), { status: 409 });
  await thread(ctx, 'unlinked');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: entry.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
  await assert.rejects(reserveIssue(board, item, 'unlinked', fields), { status: 409 });
});

async function reserveForApprover(ctx, name) {
  const board = ctx.hub.linearBoard;
  await thread(ctx, name);
  const item = await board.project(project), entry = await board.store.get(item.key);
  const key = `board:setup:identity:${name}`;
  const id = await require('../app/linear-board/actions').reserveIssue(board, item, name,
    { rev: entry.rev, team_id: 'team-a', title: 'Approved', description: 'Details' },
    { write_key: key, owner: { workspace_id: 'workspace', person_id: 'person' } });
  assert.deepEqual((await board.store.get(item.key)).changes[id].sending.owner,
    { workspace_id: 'workspace', person_id: 'person' });
  return { item, id, key };
}

test('handover refuses a reserved create after the approved person changes', async t => {
  const ctx = await linkedSetup(t);
  clearInterval(ctx.hub.linearTimer);
  const { item, id, key } = await reserveForApprover(ctx, 'approved');
  const workspace = ctx.hub.linear.items.get('workspace');
  workspace.signin.record.person = { id: 'other', name: 'Other' };
  await ctx.hub.linearBoard.store.change(item.key, draft => { draft.read_person = 'other'; });
  await require('../app/linear-board/changes').handOver(ctx.hub.linearBoard, item, id);
  const entry = await ctx.hub.linearBoard.store.get(item.key);
  assert.equal(entry.links.approved, undefined);
  assert.equal(entry.changes[id], undefined);
  assert.equal(workspace.writes.get(key), null);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('resume after restart refuses a reserved create for the previous person', async t => {
  const ctx = await linkedSetup(t);
  clearInterval(ctx.hub.linearTimer);
  const { item, id, key } = await reserveForApprover(ctx, 'restart-owner');
  const workspace = ctx.hub.linear.items.get('workspace');
  await workspace.signin.save({ ...workspace.signin.record, person: { id: 'other', name: 'Other' } });
  await ctx.hub.linearBoard.store.change(item.key, draft => { draft.read_person = 'other'; });
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: require('./helpers/linear-board').ORIGIN }, codeVersion: 'test', linearTickInterval: 60000 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await require('../app/linear-board/changes').resume(restarted.linearBoard, item);
  const entry = await restarted.linearBoard.store.get(item.key);
  assert.equal(entry.links['restart-owner'], undefined);
  assert.equal(entry.changes[id], undefined);
  assert.equal((await restarted.linear.forProject(project)).writes.get(key), null);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('ordinary create sends for the current person and retains its link', async t => {
  const ctx = await linkedSetup(t);
  await thread(ctx, 'ordinary');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'ordinary', title: 'Ordinary', description: 'Details' });
  const item = await ctx.hub.linearBoard.project(project);
  await until(async () => {
    const entry = await ctx.hub.linearBoard.store.get(item.key);
    return entry.links.ordinary && !ctx.hub.linearBoard.sendingCreate(entry, 'ordinary');
  });
  const entry = await ctx.hub.linearBoard.store.get(item.key);
  assert.ok(entry.links.ordinary);
  const workspace = ctx.hub.linear.items.get('workspace');
  const sent = workspace.writes.entries.find(value => value.id === entry.links.ordinary.issue_id);
  assert.equal(sent.owner.person_id, 'person');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('internal link checks its approver after reading Linear', async t => {
  const ctx = await linkedSetup(t); await thread(ctx, 'link-owner');
  const board = ctx.hub.linearBoard, held = ctx.fake.hold('Issues');
  const pending = board.link({ ...project, thread: 'link-owner', issue: 'first' },
    { owner: { workspace_id: 'workspace', person_id: 'person' } });
  await deadline(held.waitUntilHeld);
  ctx.hub.linear.items.get('workspace').signin.record.person = { id: 'other', name: 'Other' };
  held.release();
  await assert.rejects(pending, { kind: 'workspace-changed' });
  assert.equal((await board.store.get((await board.project(project)).key)).links['link-owner'], undefined);
});

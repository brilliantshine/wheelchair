'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyEntry, emptyRun } = require('../app/linear-board/store');
const { scope, ensureRun } = require('../app/linear-updates/runs');

function fixture() {
  const entry = emptyEntry({ machine: 'hub', path: '/project' });
  entry.on = true;
  entry.updates.since = '2026-01-01T00:00:00Z';
  const thread = { id: 't', machine: 'hub', project: '/project', sessions: [{ role: 'lead', created_at: '2026-02-01T00:00:00Z' }] };
  return { entry, thread };
}

test('scope follows start time and keeps existing runs after switching back on', () => {
  const { entry, thread } = fixture();
  assert.equal(scope(entry, thread), 'saved');
  thread.sessions[0].created_at = '2025-01-01T00:00:00Z';
  assert.equal(scope(entry, thread), 'out-of-scope');
  entry.updates.runs.t = { 1: emptyRun() };
  assert.equal(scope(entry, thread), 'saved');
  thread.handed_off = {};
  assert.equal(scope(entry, thread), 'out-of-scope');
  thread.handed_off = null;
  thread.assistant = true;
  assert.equal(scope(entry, thread), 'out-of-scope');
  entry.on = false;
  assert.equal(scope(entry, thread), 'off');
});

test('a later run releases the earlier link and follows its issue', () => {
  const { entry, thread } = fixture();
  entry.links.t = { issue_id: 'old' };
  entry.issues.old = { record: { url: 'https://example.invalid/old' } };
  entry.updates.runs.t = { 1: { ...emptyRun(), issue_id: 'old' } };
  thread.round = { n: 2, started_at: '2026-03-01T00:00:00Z' };
  const run = ensureRun(entry, thread);
  assert.equal(entry.links.t, undefined);
  assert.equal(entry.updates.runs.t[1].issue_id, 'old');
  assert.equal(run.suffix, 'Follows https://example.invalid/old');
});

test('the hub reserves one issue from the lead text', async t => {
  const { linkedSetup, boardRoute, until, thread: addThread, project } = require('./helpers/linear-board');
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2020-01-01T00:00:00Z'; });
  await addThread(ctx, 'new-run', { sessions: [{ name: 'new-run-lead', role: 'lead', created_at: '2026-01-01T00:00:00Z', live: true }], cards: [] });
  await postIssue(ctx, 'new-run', { title: 'Public title' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await postIssue(ctx, 'new-run', { summary: 'Public summary' });
  await ctx.hub.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  const request = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(request.title, 'Public title');
  assert.match(request.description, /Public summary/);
  assert.match(request.description, /Written by an agent in Wheelchair/);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal((await boardRoute(ctx, 'GET', 'settings')).new_issues, true);
});

async function machineRoute(ctx, route, value) {
  const { Readable } = require('node:stream');
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = 'POST'; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../app/routes').handle(ctx.hub, req, response, new URL(`http://127.0.0.1:4567/wheelchair/api/machine/${route}`), true);
  return { status, body };
}

async function liveThread(ctx, id, extra = {}) {
  const { thread } = require('./helpers/linear-board');
  return thread(ctx, id, { sessions: [{ name: `${id}-lead`, role: 'lead', created_at: '2026-01-01T00:00:00Z', live: true }], ...extra });
}

function postIssue(ctx, id, fields) {
  return machineRoute(ctx, 'cards', { thread_id: id, session: `${id}-lead`, kind: 'issue', ...fields });
}

test('real card route saves public text and rejects credentials and non-coordinator parts', async t => {
  const { linkedSetup, project } = require('./helpers/linear-board');
  const ctx = await linkedSetup(t), owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2020-01-01T00:00:00Z'; });
  await liveThread(ctx, 'route');
  await assert.rejects(postIssue(ctx, 'route', { title: 'sk-' + 'Ab12Cd34Ef56Gh78Ij90Kl12Mn34' }), { status: 422 });
  await assert.rejects(postIssue(ctx, 'route', { parts: [{ item: 'x', title: 'A' }] }), { status: 422 });
  assert.deepEqual((await postIssue(ctx, 'route', { title: 'Public', summary: 'Summary' })).body, { ok: true, linear: 'saved' });
  const thread = await ctx.hub.threadSnapshot('route');
  assert.equal(thread.cards.some(card => card.kind === 'issue'), false);
  const run = (await owner.store.get(item.key)).updates.runs.route[1];
  assert.equal(run.text.title, 'Public');
});

async function enabled(t) {
  const { linkedSetup, project } = require('./helpers/linear-board');
  const ctx = await linkedSetup(t), owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2025-01-01T00:00:00Z'; });
  return { ctx, owner, item };
}

test('only threads started after the switch receive a new issue', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'new');
  await liveThread(ctx, 'old', { sessions: [{ name: 'old-lead', role: 'lead', created_at: '2024-01-01T00:00:00Z' }] });
  assert.equal((await postIssue(ctx, 'old', { title: 'Old', summary: 'Old work' })).body.linear, 'out-of-scope');
  await postIssue(ctx, 'new', { title: 'New', summary: 'New work' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
  assert.equal((await owner.store.get(item.key)).updates.runs.old, undefined);
});

test('a saved idea gains a run only when its lead starts', async t => {
  const { ctx, owner, item } = await enabled(t);
  await require('./helpers/linear-board').thread(ctx, 'idea', { stub: true, sessions: [] });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs.idea, undefined);
  const idea = await ctx.hub.thread('idea');
  idea.stub = false;
  idea.sessions.push({ name: 'idea-lead', role: 'lead', created_at: '2026-01-01T00:00:00Z' });
  await ctx.hub.save(idea);
  await postIssue(ctx, 'idea', { title: 'Idea', summary: 'Work' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
});

test('handed-off threads and special threads remain out of scope', async t => {
  const { ctx, owner, item } = await enabled(t);
  for (const [id, extra] of [['assistant', { assistant: true }], ['project-lead', { project_lead: true }], ['away', { handed_off: { at: '2026-01-01' } }]]) {
    await liveThread(ctx, id, extra);
  }
  await ctx.hub.linearUpdates.tick();
  const runs = (await owner.store.get(item.key)).updates.runs;
  for (const id of ['assistant', 'project-lead', 'away']) assert.equal(runs[id], undefined);
});

test('assistant and project lead issue cards are refused by the card route', async t => {
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'assistant', { assistant: true });
  await liveThread(ctx, 'project-lead', { project_lead: true });
  await require('../app/settings').update(ctx.hub, value => { value.project_leads = 'on'; });
  await assert.rejects(postIssue(ctx, 'assistant', { title: 'Public' }), { status: 422 });
  await assert.rejects(postIssue(ctx, 'project-lead', { title: 'Public' }), { status: 422 });
});

test('off and out-of-scope receipts do not create a run', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'outside', { sessions: [{ name: 'outside-lead', role: 'lead', created_at: '2020-01-01T00:00:00Z' }] });
  assert.equal((await postIssue(ctx, 'outside', { title: 'Text' })).body.linear, 'out-of-scope');
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  await liveThread(ctx, 'disabled');
  assert.equal((await postIssue(ctx, 'disabled', { title: 'Text' })).body.linear, 'off');
  const runs = (await owner.store.get(item.key)).updates.runs;
  assert.equal(runs.outside, undefined);
  assert.equal(runs.disabled, undefined);
});

test('session list reports missing text and a reserved issue to the lead only', async t => {
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'listing', { sessions: [
    { name: 'listing-lead', role: 'lead', created_at: '2026-01-01T00:00:00Z' },
    { name: 'listing-worker', role: 'worker', created_at: '2026-01-01T00:00:01Z' }
  ] });
  const list = name => machineRoute(ctx, 'session', { action: 'list', calling_session: name });
  assert.deepEqual((await list('listing-lead')).body.linear.needs, ['title', 'description', 'summary']);
  assert.equal((await list('listing-worker')).body.linear, undefined);
  await postIssue(ctx, 'listing', { title: 'Public' });
  assert.deepEqual((await list('listing-lead')).body.linear.needs, ['description', 'summary']);
  await postIssue(ctx, 'listing', { description: 'Description', summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
  const result = (await list('listing-lead')).body.linear;
  assert.deepEqual(result.needs, []);
  assert.equal(result.issue.made_here, true);
  const { boardRoute, project } = require('./helpers/linear-board');
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'listing' });
  assert.equal((await list('listing-lead')).body.linear.issue, null);
  assert.deepEqual((await list('listing-lead')).body.linear.needs, []);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  assert.equal((await list('listing-lead')).body.linear, undefined);
});

test('linking and unlinking use the existing issue and preserve lead text', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until, issue } = require('./helpers/linear-board');
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'));
  await liveThread(ctx, 'linked');
  await postIssue(ctx, 'linked', { title: 'Public' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await postIssue(ctx, 'linked', { summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  let run = (await owner.store.get(item.key)).updates.runs.linked[1];
  assert.equal(run.issue_id, 'first');
  assert.equal(run.made_here, false);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'linked' });
  assert.equal((await postIssue(ctx, 'linked', { title: 'Ignored' })).body.linear, 'unlinked');
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'second' });
  await ctx.hub.linearUpdates.tick();
  run = (await owner.store.get(item.key)).updates.runs.linked[1];
  assert.equal(run.issue_id, 'second');
  assert.equal(run.text.title, 'Public');
  assert.equal(run.unlinked, false);
  await until(() => ctx.fake.requests('CreateIssue').length === 0);
});

test('a failed create stays refused until the lead changes the title', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'refused');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'refused', { title: 'First', summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  await until(async () => (await owner.store.get(item.key)).updates.runs.refused[1]?.create_refused);
  const boards = require('../app/boards');
  const row = (await boards.getBoard(ctx.hub, require('./helpers/linear-board').project)).items.find(value => value.id === 'refused');
  await require('./helpers/linear-board').boardRoute(ctx, 'POST', 'dismiss', { ...require('./helpers/linear-board').project, issue: row.create_failed.id, field: 'create' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  await postIssue(ctx, 'refused', { title: 'Second' });
  await ctx.hub.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateIssue').length === 2);
});

test('switching off stops creation and switching on resumes an existing run', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'resume');
  await postIssue(ctx, 'resume', { title: 'Public' });
  await ctx.hub.linearUpdates.tick();
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  assert.equal((await postIssue(ctx, 'resume', { summary: 'Summary' })).body.linear, 'off');
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await owner.store.change(item.key, draft => { draft.updates.since = '2027-01-01T00:00:00Z'; });
  await postIssue(ctx, 'resume', { summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
});

test('accepting done clears the saved blocked reason', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'finished');
  await postIssue(ctx, 'finished', { blocked: 'Waiting for a dependency' });
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  const gate = require('../app/pr-gate'), original = gate.checkPr;
  gate.checkPr = async () => ({ ok: true });
  try {
    await machineRoute(ctx, 'cards', { thread_id: 'finished', session: 'finished-lead', kind: 'done', title: 'Done',
      can_do: ['Use it'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head: 'a'.repeat(40), verified: true });
  } finally { gate.checkPr = original; }
  assert.equal((await owner.store.get(item.key)).updates.runs.finished[1].blocked, null);
});

test('a tick still performs a full pass while early visits are pending', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'full-one');
  await liveThread(ctx, 'full-two');
  await ctx.hub.linearUpdates.tick();
  await owner.store.change(item.key, draft => { delete draft.updates.runs['full-two']; });
  ctx.hub.linearUpdates.soon('full-one');
  await ctx.hub.linearUpdates.tick();
  assert.ok((await owner.store.get(item.key)).updates.runs['full-two']);
});

test('with every switch off the pass does not read threads', async t => {
  const { ctx, owner, item } = await enabled(t);
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  const all = ctx.hub.allThreads, snapshot = ctx.hub.threadSnapshot;
  let reads = 0;
  ctx.hub.allThreads = () => { reads++; throw Error('unexpected thread read'); };
  ctx.hub.threadSnapshot = () => { reads++; throw Error('unexpected thread read'); };
  try {
    ctx.hub.linearUpdates.soon('unused');
    await ctx.hub.linearUpdates.tick();
    assert.equal(reads, 0);
  } finally { ctx.hub.allThreads = all; ctx.hub.threadSnapshot = snapshot; }
});

test('unknown roadmap items are refused on the real card route', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'coordinator', { package: { items: [{ id: 'known', title: 'Private' }] } });
  await assert.rejects(postIssue(ctx, 'coordinator', { parts: [{ item: 'unknown', title: 'Public' }] }), { status: 422 });
  assert.equal((await owner.store.get(item.key)).updates.parts.coordinator, undefined);
});

test('a signed-out lead can still save issue text', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'signedout');
  assert.equal((await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] })).revoked, true);
  const receipt = await postIssue(ctx, 'signedout', { title: 'Public text' });
  assert.equal(receipt.body.linear, 'saved');
  assert.equal((await owner.store.get(item.key)).updates.runs.signedout[1].text.title, 'Public text');
});

test('private thread text never goes to Linear', async t => {
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'private', { title: 'PRIVATE_THREAD_MARKER', context: 'PRIVATE_CONTEXT_MARKER PRIVATE_STUB_MARKER',
    cards: [{ id: 'private-card', kind: 'idea', summary: 'PRIVATE_CARD_MARKER' }],
    round: { n: 1, title: 'PRIVATE_ROUND_MARKER' } });
  await postIssue(ctx, 'private', { title: 'Public title', description: 'Public description', summary: 'Public summary' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
  const requests = JSON.stringify(['CreateIssue', 'UpdateIssue', 'CreateComment', 'UpdateComment'].flatMap(op => ctx.fake.requests(op)));
  for (const marker of ['PRIVATE_THREAD_MARKER', 'PRIVATE_CONTEXT_MARKER', 'PRIVATE_CARD_MARKER', 'PRIVATE_ROUND_MARKER', 'PRIVATE_STUB_MARKER']) assert.equal(requests.includes(marker), false);
});

test('done remains accepted when clearing blocked fails', async t => {
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'done-failure');
  const gate = require('../app/pr-gate'), originalGate = gate.checkPr, originalClear = ctx.hub.linearUpdates.clearBlocked;
  gate.checkPr = async () => ({ ok: true });
  ctx.hub.linearUpdates.clearBlocked = async () => { throw Error('test failure'); };
  try {
    const result = await machineRoute(ctx, 'cards', { thread_id: 'done-failure', session: 'done-failure-lead', kind: 'done', title: 'Done',
      can_do: ['Use it'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head: 'a'.repeat(40), verified: true });
    assert.equal(result.body.kind, 'done');
    assert.ok((await ctx.hub.thread('done-failure')).cards.some(card => card.kind === 'done'));
  } finally { gate.checkPr = originalGate; ctx.hub.linearUpdates.clearBlocked = originalClear; }
});

test('manual creation racing the automatic pass reserves one issue', async t => {
  const { ctx } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'race');
  await postIssue(ctx, 'race', { title: 'Automatic' });
  await postIssue(ctx, 'race', { summary: 'Summary' });
  const manual = boardRoute(ctx, 'POST', 'create', { ...project, thread: 'race', title: 'Manual', description: 'Description' });
  const results = await Promise.allSettled([manual, ctx.hub.linearUpdates.tick()]);
  if (results[0].status === 'rejected') assert.equal(results[0].reason.status, 409);
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('restart recovers a reserved automatic create before handover', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'restart');
  clearInterval(ctx.hub.linearTimer);
  const changes = require('../app/linear-board/changes'), original = changes.handOver;
  changes.handOver = async () => {};
  try {
    await postIssue(ctx, 'restart', { title: 'Public', summary: 'Summary' });
    await ctx.hub.linearUpdates.tick();
    assert.ok((await owner.store.get(item.key)).updates.runs.restart[1].issue_id);
    assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  } finally { changes.handOver = original; }
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  await restarted.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

 test('starting from a Linear issue uses its existing link', async t => {
  const { ctx } = await enabled(t);
  const { appRoute, project, until } = require('./helpers/linear-board');
  ctx.hub.call = async (_machine, route) => {
    if (route.startsWith('/v1/projects?check=')) return { checked: { ok: true, path: '/project' } };
    throw Object.assign(new Error('machine unavailable'), { status: 503 });
  };
  const board = await require('../app/boards').getBoard(ctx.hub, project);
  const seen = board.items.find(row => row.is_issue).issue.seen;
  const result = await appRoute(ctx, 'POST', 'threads', { ...project, message: 'Start work', linear: { issue_id: 'first', seen } });
  assert.equal(result.status, 201);
  await until(async () => (await require('../app/boards').getBoard(ctx.hub, project)).items.find(row => row.id === result.body.id)?.issue?.waiting === false);
  const started = await ctx.hub.thread(result.body.id);
  started.sessions.push({ name: `${result.body.id}-lead`, role: 'lead', created_at: '2026-01-01T00:00:00Z', live: true });
  await ctx.hub.save(started);
  await postIssue(ctx, result.body.id, { title: 'Public title', summary: 'Public summary' });
  await ctx.hub.linearUpdates.tick();
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  const entry = await owner.store.get(item.key);
  assert.equal(entry.links[result.body.id].issue_id, 'first');
  assert.equal(entry.updates.runs[result.body.id][1].issue_id, 'first');
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('later runs release old links and create an issue following the earlier issue', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'later');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'later', issue: 'first' });
  await ctx.hub.linearUpdates.tick();
  await owner.store.change(item.key, draft => { delete draft.links.later.round; });
  const thread = await ctx.hub.thread('later');
  thread.rounds = [{ n: 1, prs: [] }];
  thread.round = { n: 2, started_at: '2026-02-01T00:00:00Z' };
  await ctx.hub.save(thread);
  await postIssue(ctx, 'later', { title: 'New work', summary: 'New summary' });
  await ctx.hub.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.runs.later[1].issue_id, 'first');
  assert.notEqual(entry.updates.runs.later[2].issue_id, 'first');
  assert.match(ctx.fake.requests('CreateIssue')[0].body.variables.input.description, /Follows https:\/\/example.invalid\/first/);
});

test('a later run uses an issue linked by hand', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'later-hand', { round: { n: 2, started_at: '2026-02-01T00:00:00Z' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'later-hand', issue: 'first' });
  await postIssue(ctx, 'later-hand', { summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs['later-hand'][2].issue_id, 'first');
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('an import skips its arriving run and creates an issue for the next run', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'imported', { imported: { round: 1 } });
  await postIssue(ctx, 'imported', { title: 'First', summary: 'First summary' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  assert.equal((await owner.store.get(item.key)).updates.runs.imported[1].issue_id, null);
  const thread = await ctx.hub.thread('imported');
  thread.rounds = [{ n: 1, prs: [] }];
  thread.round = { n: 2, started_at: '2026-02-01T00:00:00Z' };
  await ctx.hub.save(thread);
  await postIssue(ctx, 'imported', { title: 'Second', summary: 'Second summary' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
  assert.ok((await owner.store.get(item.key)).updates.runs.imported[2].issue_id);
});

test('a hand link is taken up during an imported arriving run', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'import-link', { imported: { round: 1 } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'import-link', issue: 'first' });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs['import-link'][1].issue_id, 'first');
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('the pass notices and records a local plan without an open page', async t => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const root = await fs.mkdtemp(path.join(require('../../test-support/run-dir').runDir(), 'linear-plan-'));
  execFileSync('git', ['init', '-q', root]);
  await fs.mkdir(path.join(root, 'docs/plans/notice-me'), { recursive: true });
  await fs.writeFile(path.join(root, 'docs/plans/notice-me/PLAN.md'), 'status: implementing\n');
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'plan', { worktree: root });
  await ctx.hub.linearUpdates.tick();
  const saved = await ctx.hub.thread('plan');
  assert.equal(saved.slug, 'notice-me');
  assert.equal(saved.last_status, 'implementing');
});

function issueReminders(thread) {
  return (thread.sessions || []).flatMap(session => session.queue || []).filter(row => row.text?.startsWith('[wc:from app]') && row.text.includes('issue'));
}

test('one issue reminder per run survives a hub restart', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'remind', { round: { n: 1, work: 'fix' } });
  await ctx.hub.linearUpdates.tick();
  let messages = issueReminders(await ctx.hub.thread('remind'));
  assert.equal(messages.length, 1);
  for (const field of ['title', 'description', 'summary']) assert.ok(messages[0].text.includes(field));
  assert.equal((await owner.store.get(item.key)).updates.runs.remind[1].reminded.issue, true);
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await restarted.linearUpdates.tick();
  messages = issueReminders(await restarted.thread('remind'));
  assert.equal(messages.length, 1);
  const next = await restarted.thread('remind');
  next.rounds = [{ n: 1, prs: [] }];
  next.round = { n: 2, work: 'fix', started_at: '2026-02-01T00:00:00Z' };
  await restarted.save(next);
  await restarted.linearUpdates.tick();
  assert.equal(issueReminders(await restarted.thread('remind')).length, 2);
});

test('no reminder is sent when no step or no fields are needed', async t => {
  const { ctx } = await enabled(t);
  await liveThread(ctx, 'no-step');
  await ctx.hub.linearUpdates.tick();
  assert.equal(issueReminders(await ctx.hub.thread('no-step')).length, 0);
  await liveThread(ctx, 'no-needs');
  await postIssue(ctx, 'no-needs', { title: 'Public', description: 'Details', summary: 'Summary' });
  const thread = await ctx.hub.thread('no-needs');
  thread.round = { n: 1, work: 'fix' };
  await ctx.hub.save(thread);
  await ctx.hub.linearUpdates.tick();
  assert.equal(issueReminders(await ctx.hub.thread('no-needs')).length, 0);
});

test('a reminder waits for a live lead and is sent on a later pass', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'waiting-lead', { round: { n: 1, work: 'fix' }, sessions: [{ name: 'waiting-lead-lead', role: 'lead', created_at: '2026-01-01T00:00:00Z', live: false }] });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs['waiting-lead'][1].reminded.issue, false);
  const thread = await ctx.hub.thread('waiting-lead');
  thread.sessions[0].live = true;
  await ctx.hub.save(thread);
  await ctx.hub.linearUpdates.tick();
  assert.equal(issueReminders(await ctx.hub.thread('waiting-lead')).length, 1);
});

test('an old thread begins its own first in-scope later run', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'old-later', { sessions: [{ name: 'old-later-lead', role: 'lead', created_at: '2020-01-01T00:00:00Z', live: true }],
    round: { n: 2, started_at: '2026-02-01T00:00:00Z' } });
  await postIssue(ctx, 'old-later', { title: 'Later work', summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  await require('./helpers/linear-board').until(() => ctx.fake.requests('CreateIssue').length === 1);
  assert.ok((await owner.store.get(item.key)).updates.runs['old-later'][2].issue_id);
});

test('a legacy link without a run is released before the later issue is created', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'legacy', { sessions: [{ name: 'legacy-lead', role: 'lead', created_at: '2020-01-01T00:00:00Z', live: true }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'legacy', issue: 'first' });
  await owner.store.change(item.key, draft => { delete draft.links.legacy.round; });
  const thread = await ctx.hub.thread('legacy');
  thread.round = { n: 2, title: 'PRIVATE_LATER_TITLE', started_at: '2026-02-01T00:00:00Z' };
  thread.rounds = [{ n: 1, prs: [] }];
  thread.cards = [{ id: 'earlier', kind: 'idea', summary: 'PRIVATE_EARLIER_CARD' }];
  await ctx.hub.save(thread);
  await postIssue(ctx, 'legacy', { title: 'Public', summary: 'Summary' });
  await ctx.hub.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.runs.legacy[1], undefined);
  assert.notEqual(entry.links.legacy.issue_id, 'first');
  const traffic = JSON.stringify(['CreateIssue', 'UpdateIssue', 'CreateComment', 'UpdateComment'].flatMap(op => ctx.fake.requests(op)));
  assert.equal(traffic.includes('PRIVATE_LATER_TITLE'), false);
  assert.equal(traffic.includes('PRIVATE_EARLIER_CARD'), false);
});

test('a failed reminder queue leaves its mark unset and retries', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'receipt', { round: { n: 1, work: 'fix' } });
  const enqueue = ctx.hub.enqueue.bind(ctx.hub);
  ctx.hub.enqueue = async () => { throw new Error('queue failed'); };
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs.receipt[1].reminded.issue, false);
  assert.equal(issueReminders(await ctx.hub.thread('receipt')).length, 0);
  ctx.hub.enqueue = enqueue;
  await ctx.hub.linearUpdates.tick();
  assert.equal(issueReminders(await ctx.hub.thread('receipt')).length, 1);
  assert.equal((await owner.store.get(item.key)).updates.runs.receipt[1].reminded.issue, true);
});

test('an archived thread without an issue does not look for a plan', async t => {
  const { ctx, item } = await enabled(t);
  await liveThread(ctx, 'archived-empty');
  const thread = { ...await ctx.hub.threadSnapshot('archived-empty'), archived: true };
  const views = require('../app/views');
  const notice = views.noticePlan, status = views.currentStatus;
  let calls = 0;
  views.noticePlan = async value => { calls++; return value; };
  views.currentStatus = async () => { calls++; return null; };
  try { await ctx.hub.linearUpdates.visit(thread, item, new Map()); }
  finally { views.noticePlan = notice; views.currentStatus = status; }
  assert.equal(calls, 0);
});

test('the outbox hands a saved row to the durable write queue once', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { reserve } = require('../app/linear-updates/outbox');
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'outbox');
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'outbox', sessions: [], round: { n: 1 } });
    run.issue_id = 'first';
    assert.ok(reserve(draft, { thread: 'outbox', round: 1 }, 'moment', 'first', { op: 'createComment', input: { body: 'Saved' } }));
    assert.equal(reserve(draft, { thread: 'outbox', round: 1 }, 'moment', 'missing', { op: 'createComment', input: { body: 'Missing' } }), null);
  });
  await ctx.hub.linearUpdates.tick();
  await until(async () => !(await owner.store.get(item.key)).updates.outbox.length);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('status is created once and rewritten as the run changes', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'status', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'status', { title: 'Public', summary: 'First summary' });
  await ctx.hub.linearUpdates.tick();
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.runs.status[1].status.comment_id); });
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  await postIssue(ctx, 'status', { summary: 'New summary' });
  await ctx.hub.linearUpdates.tick();
  await until(async () => (await owner.store.get(item.key)).updates.runs.status[1].status.body.includes('New summary'));
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  assert.equal(ctx.fake.requests('UpdateComment').length, 1);
});

test('blocked is posted once per transition, not per reason', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'blocked', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'blocked', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.blocked[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  await postIssue(ctx, 'blocked', { blocked: 'First reason' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).told.blocked; });
  await until(() => ctx.fake.requests('CreateComment').length === 2);
  await postIssue(ctx, 'blocked', { blocked: 'Reworded' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.includes('Reworded'); });
  assert.equal(ctx.fake.requests('CreateComment').length, 2);
  await postIssue(ctx, 'blocked', { blocked: null });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return !(await run()).told.blocked; });
  await postIssue(ctx, 'blocked', { blocked: 'Again' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateComment').length === 3; });
});

test('reworded descriptions preserve the suffix and one agent line', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'reword', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'reword', { title: 'Public', summary: 'Summary', description: 'Original' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.reword[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).linear.description); });
  await owner.store.change(item.key, draft => { draft.updates.runs.reword[1].suffix = 'Follows https://example.invalid/old'; });
  await postIssue(ctx, 'reword', { description: 'Revised' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).tried.description?.startsWith('Revised'); });
  const text = (await run()).linear.description;
  assert.match(text, /Revised\n\nFollows https:\/\/example.invalid\/old/);
  assert.equal((text.match(/Written by an agent in Wheelchair\./g) || []).length, 1);
});

test('a frozen earlier run is brought to Done after the next round starts', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'earlier-done', { round: { n: 2, work: 'fix', started_at: '2026-02-01T00:00:00Z' },
    rounds: [{ n: 1, prs: [{ pr_url: 'https://github.com/o/r/pull/1' }] }] });
  await owner.store.change(item.key, draft => {
    const prior = emptyRun(); prior.issue_id = 'first'; prior.summary = 'Summary';
    draft.updates.runs['earlier-done'] = { 1: prior, 2: emptyRun() };
  });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['earlier-done'][1].finished?.state_id === 'done-a'; });
  assert.equal(ctx.fake.data.issues.find(issue => issue.id === 'first').state.id, 'done-a');
  assert.deepEqual((await owner.store.get(item.key)).updates.runs['earlier-done'][1].told.ready, ['https://github.com/o/r/pull/1']);
});

test('unlink removes waiting outbox rows in the same board change', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'unlink-rows');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'unlink-rows', issue: 'first' });
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'unlink-rows', sessions: [], round: { n: 1 } });
    assert.equal(run.issue_id, 'first');
    draft.updates.outbox.push({ key: 'updates:test', owner: { thread: 'unlink-rows', round: 1 }, slot: 'status', issue_id: 'first', request: {} });
  });
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'unlink-rows' });
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.outbox.length, 0);
  assert.equal(entry.updates.runs['unlink-rows'][1].unlinked, true);
});

test('an archived unmerged run posts Stopped and leaves the issue state alone', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'stopped', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'stopped', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.stopped[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  const thread = await ctx.hub.thread('stopped');
  const issue = (await run()).issue_id;
  const before = ctx.fake.data.issues.find(value => value.id === issue).state.id;
  thread.archived = true;
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.startsWith('**Stopped**'); });
  assert.equal(ctx.fake.data.issues.find(value => value.id === issue).state.id, before);
});

test('a teammate title edit is kept while the description follows the lead', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'conflict', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'conflict', { title: 'Initial', description: 'Original', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.conflict[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).linear.title); });
  const issue = ctx.fake.data.issues.find(value => value.id === (owner.store.data.projects[item.key].updates.runs.conflict[1].issue_id));
  issue.title = 'Teammate title';
  await postIssue(ctx, 'conflict', { title: 'Lead title', description: 'Lead description' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.hands_off.includes('title') && value.tried.description === 'Lead description'; });
  assert.equal(issue.title, 'Teammate title');
  assert.match(issue.description, /Lead description/);
  await postIssue(ctx, 'conflict', { title: 'Another title' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(issue.title, 'Teammate title');
});

test('a linked issue is never reworded', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'linked-text', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked-text', issue: 'first' });
  await postIssue(ctx, 'linked-text', { title: 'Lead title', description: 'Lead description', summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.runs['linked-text'][1].status.comment_id); });
  const issue = ctx.fake.data.issues.find(value => value.id === 'first');
  assert.equal(issue.title, 'Issue first');
  assert.equal(issue.description, 'Description');
});

test('an inaccessible status comment is replaced only after the body changes', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'lost-comment', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'lost-comment', { title: 'Public', summary: 'First' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['lost-comment'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  ctx.fake.fail('UpdateComment', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'lost-comment', { summary: 'Second' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.status.body.includes('Second') && !value.status.comment_id; });
  const count = ctx.fake.requests('CreateComment').length;
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateComment').length, count);
  await postIssue(ctx, 'lost-comment', { summary: 'Third' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.status.body.includes('Third') && value.status.comment_id; });
  assert.equal(ctx.fake.requests('CreateComment').length, count + 1);
});

test('a refused status body waits for a different body', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'refused-status', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'refused-status', { title: 'Public', summary: 'First' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['refused-status'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  ctx.fake.fail('UpdateComment', { code: 'INVALID_INPUT' });
  await postIssue(ctx, 'refused-status', { summary: 'Refused' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.includes('Refused'); });
  const count = ctx.fake.requests('UpdateComment').length;
  assert.equal(count, 1);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('UpdateComment').length, count);
  await postIssue(ctx, 'refused-status', { summary: 'Different' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.includes('Different'); });
  assert.equal(ctx.fake.requests('UpdateComment').length, count + 1);
});

test('two rewordings settle in order without conflicting with each other', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until, deadline } = require('./helpers/linear-board');
  await liveThread(ctx, 'two-edits', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'two-edits', { title: 'Initial', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['two-edits'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).linear.title); });
  const hold = ctx.fake.hold('UpdateIssue');
  await postIssue(ctx, 'two-edits', { title: 'First edit' });
  await ctx.hub.linearUpdates.tick();
  await deadline(hold.waitUntilHeld);
  await postIssue(ctx, 'two-edits', { title: 'Second edit' });
  await ctx.hub.linearUpdates.tick();
  hold.release();
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).linear.title === 'Second edit'; });
  assert.equal((await run()).hands_off.includes('title'), false);
  const titles = ctx.fake.requests('UpdateIssue').map(request => request.body.variables.input.title).filter(Boolean);
  assert.deepEqual(titles.slice(-2), ['First edit', 'Second edit']);
});

test('ready and merged comments accompany the final status and Done', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const url = 'https://github.com/o/r/pull/1';
  await liveThread(ctx, 'lifecycle', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'lifecycle', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.lifecycle[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  let thread = await ctx.hub.thread('lifecycle');
  thread.cards.push({ id: 'done-1', kind: 'done', pr_url: url, created_at: '2026-03-01T00:00:00Z' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).told.ready.includes(url); });
  thread = await ctx.hub.thread('lifecycle');
  thread.cards.push({ id: 'merged-1', kind: 'merged', pr_url: url, created_at: '2026-03-02T00:00:00Z' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.finished?.state_id === 'done-a' && value.status.body.startsWith('**Merged**') && value.told.merged; });
  await until(() => ctx.fake.data.comments.length === 3);
  const comments = ctx.fake.data.comments;
  assert.equal(comments.filter(value => value.body.includes('ready for review')).length, 1);
  assert.equal(comments.filter(value => value.body.includes('was merged')).length, 1);
  assert.equal(comments.filter(value => value.body.startsWith('**Merged**')).length, 1);
});

test('a new pull request gets another ready comment but a fix to the same one does not', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const one = 'https://github.com/o/r/pull/1', two = 'https://github.com/o/r/pull/2';
  await liveThread(ctx, 'two-prs', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'two-prs', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['two-prs'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  async function done(id, url) {
    await ctx.hub.withThread('two-prs', async () => {
      const thread = await ctx.hub.thread('two-prs');
      thread.cards.push({ id, kind: 'done', pr_url: url, created_at: new Date().toISOString() });
      await ctx.hub.save(thread);
    });
    await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).told.ready.includes(url); });
  }
  await done('done-one', one);
  await until(() => ctx.fake.data.comments.filter(row => row.body.includes('ready for review')).length === 1);
  await done('done-fix', one);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.data.comments.filter(row => row.body.includes('ready for review')).length, 1);
  await done('done-two', two);
  await until(() => ctx.fake.data.comments.filter(row => row.body.includes('ready for review')).length === 2);
});

test('a finished issue reopens only from its recorded finished state', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'reopen', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'reopen', { title: 'Public', summary: 'Summary' });
  const get = async () => (await owner.store.get(item.key)).updates.runs.reopen[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await get()).status.comment_id); });
  const id = (await get()).issue_id;
  await owner.store.change(item.key, draft => {
    draft.issues[id].record.state_id = 'done-a';
    draft.updates.runs.reopen[1].finished = { state_id: 'done-a' };
  });
  const issue = ctx.fake.data.issues.find(row => row.id === id);
  issue.state = { id: 'done-a' };
  await until(async () => { await ctx.hub.linearUpdates.tick(); return issue.state.id === 'open-a'; });
  assert.equal((await get()).finished, null);
  await owner.store.change(item.key, draft => {
    draft.issues[id].record.state_id = 'next';
    draft.updates.runs.reopen[1].finished = { state_id: 'done-a' };
  });
  issue.state = { id: 'next' };
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await get()).finished === null; });
  assert.equal(issue.state.id, 'next');
});

test('a saved outbox row survives restart before handover', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'row-restart');
  const outbox = require('../app/linear-updates/outbox'), { reserve } = outbox;
  const handOver = outbox.handOver;
  outbox.handOver = async () => {};
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'row-restart', sessions: [], round: { n: 1 } });
    run.issue_id = 'first';
    reserve(draft, { thread: 'row-restart', round: 1 }, 'moment', 'first', { op: 'createComment', input: { body: 'After restart' } });
  });
  const key = (await owner.store.get(item.key)).updates.outbox[0].key;
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  outbox.handOver = handOver;
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  const recovered = (await restarted.linearBoard.store.get(item.key)).updates.outbox;
  assert.ok(!recovered.length || recovered[0].key === key);
  await restarted.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateComment').length === 1);
  await until(async () => !(await restarted.linearBoard.store.get(item.key)).updates.outbox.length);
  await restarted.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

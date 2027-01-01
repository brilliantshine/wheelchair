'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyEntry, emptyRun } = require('../app/linear-board/store');
const { scope, ensureRun } = require('../app/linear-updates/runs');
const { machineRoute, liveThread, postIssue, enabled } = require('./helpers/linear-updates');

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


test('an existing issue and status comment survive conversion to a package', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'becomes-package', { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'becomes-package', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['becomes-package'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run())?.status.comment_id); });
  const original = await run();
  const thread = await ctx.hub.thread('becomes-package');
  thread.package = { rev: 1, confirmed_rev: 1, items: [{ id: 'a', needs: [] }] };
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.startsWith('**Building**'); });
  assert.equal((await run()).issue_id, original.issue_id);
  assert.equal((await run()).status.comment_id, original.status.comment_id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(ctx.fake.data.comments.filter(c => c.issueId === original.issue_id).length, 1);
});

test('parts wait for the package issue create to settle', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until, deadline } = require('./helpers/linear-board');
  await liveThread(ctx, 'held-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', needs: [] }, { id: 'b', needs: [] }] } });
  const held = ctx.fake.hold('CreateIssue');
  t.after(() => held.release());
  await postIssue(ctx, 'held-package', { title: 'Package', summary: 'Summary', parts: [
    { item: 'a', title: 'A', description: 'Details A' }, { item: 'b', title: 'B', description: 'Details B' }] });
  await deadline(held.waitUntilHeld);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  const parts = (await owner.store.get(item.key)).updates.parts['held-package'] || {};
  assert.ok(!parts.a?.issue_id && !parts.b?.issue_id);
  held.release();
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateIssue').length === 3; });
  await until(async () => { const p = (await owner.store.get(item.key)).updates.parts['held-package']; return p?.a?.issue_id && p?.b?.issue_id; });
});

test('a directly created member falls back from a refused parent and stays linked', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'direct-parent', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', needs: [], thread: 'direct-member' }] } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'direct-parent', issue: 'first' });
  await liveThread(ctx, 'direct-member', { package_of: 'direct-parent', package_item: 'a' });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'direct-member', { title: 'Member', description: 'Details', summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateIssue').length === 2; });
  const link = (await owner.store.get(item.key)).links['direct-member'];
  await until(() => ctx.fake.data.issues.some(issue => issue.id === link.issue_id));
  const issue = ctx.fake.data.issues.find(value => value.id === link.issue_id);
  assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.parentId, 'first');
  assert.equal(issue.parent, undefined);
  assert.match(issue.description, /Part of https:\/\/example.invalid\/first(?:\n\nWritten by an agent in Wheelchair\.)?$/);
  assert.equal((await owner.store.get(item.key)).links['direct-member'].issue_id, issue.id);
});

test('an archived thread with saved issue text creates no issue', async t => {
  const { ctx } = await enabled(t);
  ctx.hub.linearUpdates.soon = () => {};
  await liveThread(ctx, 'archived-text', { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'archived-text', { title: 'Public', summary: 'Summary' });
  const thread = await ctx.hub.thread('archived-text');
  thread.archived = true;
  await ctx.hub.save(thread);
  for (let i = 0; i < 3; i++) await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('a refused title is not retried until the title changes', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'refused-title', { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'refused-title', { title: 'Original', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['refused-title'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run())?.status.comment_id); });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'refused-title', { title: 'Refused' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).tried.title === 'Refused'; });
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  for (let i = 0; i < 3; i++) await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  await postIssue(ctx, 'refused-title', { title: 'Different' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).tried.title === 'Different'; });
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
});

test('session list omits missing parts when a package is unlinked or stopped', async t => {
  const { ctx } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'missing-stopped', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', needs: [] }] } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'missing-stopped', issue: 'first' });
  const list = async () => (await machineRoute(ctx, 'session', { action: 'list', calling_session: 'missing-stopped-lead' })).body.linear.parts_missing;
  assert.deepEqual(await list(), ['a']);
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'missing-stopped' });
  assert.deepEqual(await list(), []);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'missing-stopped', issue: 'first' });
  assert.deepEqual(await list(), ['a']);
  const thread = await ctx.hub.thread('missing-stopped');
  thread.package.stopped_at = '2026-02-01T00:00:00Z';
  await ctx.hub.save(thread);
  assert.deepEqual(await list(), []);
});

test('a refused key moment is not sent again on later passes', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'refused-moment', { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'refused-moment', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['refused-moment'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run())?.status.comment_id); });
  ctx.fake.fail('CreateComment', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'refused-moment', { blocked: 'Waiting' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).told.blocked; });
  await until(() => ctx.fake.requests('CreateComment').length === 2);
  for (let i = 0; i < 3; i++) await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateComment').length, 2);
});

test('unlink before the first pass prevents creation until another issue is linked', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, issue } = require('./helpers/linear-board');
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'));
  const soon = ctx.hub.linearUpdates.soon;
  ctx.hub.linearUpdates.soon = () => {};
  await liveThread(ctx, 'early-unlink');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'early-unlink', issue: 'first' });
  assert.equal((await owner.store.get(item.key)).updates.runs['early-unlink'], undefined);
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'early-unlink' });
  ctx.hub.linearUpdates.soon = soon;
  assert.equal((await postIssue(ctx, 'early-unlink', { title: 'Public', summary: 'Summary' })).body.linear, 'unlinked');
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  assert.equal((await owner.store.get(item.key)).updates.runs['early-unlink'][1].issue_id, null);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'early-unlink', issue: 'second' });
  assert.equal((await postIssue(ctx, 'early-unlink', { summary: 'Summary' })).body.linear, 'saved');
  assert.equal((await owner.store.get(item.key)).updates.runs['early-unlink'][1].unlinked, false);
});


test('full passes recover reopened work after the switch was off or a visit failed', async t => {
  const { boardRoute, project, until } = require('./helpers/linear-board');
  for (const missed of ['switch off', 'failed visit']) await t.test(missed, async t => {
    const { ctx, owner, item } = await enabled(t);
    const id = missed === 'switch off' ? 'reopen-off' : 'reopen-failed';
    const progress = { id: 'build', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' };
    await liveThread(ctx, id, { cards: [progress] });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
    await postIssue(ctx, id, { summary: 'Summary' });
    const entry = () => owner.store.get(item.key);
    await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
      thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', at: '2026-01-01T00:00:02Z' });
      const completion = require('../app/completion-merges');
      completion.record(thread, completion.canonical(thread), [{ pr_url: 'https://github.com/o/r/pull/1', head: 'abc', state: 'MERGED' }]);
    }));
    await until(async () => {
      await ctx.hub.linearUpdates.tick();
      const state = await entry(), run = state.updates.runs[id][1];
      return run.finished && run.told.merged && run.status.body?.startsWith('**Merged**') && !state.updates.outbox.length;
    });
    await ctx.hub.linearUpdates.tick();
    if (missed === 'switch off') await owner.store.change(item.key, draft => { draft.updates.since = null; });
    const views = require('../app/views'), original = views.currentStatus;
    if (missed === 'failed visit') views.currentStatus = async () => { throw Error('one failed visit'); };
    try {
      await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
        thread.cards.push({ ...progress, id: 'reopened', at: '2026-01-01T00:00:03Z' });
      }));
      await ctx.hub.linearUpdates.tick();
    } finally { views.currentStatus = original; }
    if (missed === 'switch off') await owner.store.change(item.key, draft => { draft.updates.since = '2027-01-01T00:00:00Z'; });
    await until(async () => {
      await ctx.hub.linearUpdates.tick();
      const state = await entry(), run = state.updates.runs[id][1];
      return run.status.body?.startsWith('**Building**') && !run.finished && state.issues.first.record.state_id === 'open-a';
    });
    assert.equal(ctx.fake.data.issues.find(issue => issue.id === 'first').state.id, 'open-a');
  });
});


test('an out-of-scope current round does not strand a recorded earlier run', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const id = 'earlier-switch';
  await liveThread(ctx, id, { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
    thread.rounds = [{ n: 1, prs: [{ pr_url: 'https://github.com/o/r/pull/1' }] }];
    thread.round = { n: 2, started_at: '2026-02-01T00:00:00Z' };
  }));
  await ctx.hub.linearUpdates.tick();
  await owner.store.change(item.key, draft => { draft.updates.since = '2027-01-01T00:00:00Z'; });
  await until(async () => {
    await ctx.hub.linearUpdates.tick();
    const state = await entry(), run = state.updates.runs[id][1];
    return run.finished && run.told.merged && run.status.body?.startsWith('**Merged**') && !state.updates.outbox.length;
  });
  const state = await entry();
  assert.equal(state.updates.runs[id][2], undefined);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  assert.equal(ctx.fake.data.issues.find(issue => issue.id === 'first').state.id, 'done-a');
  assert.ok(ctx.fake.data.comments.some(comment => comment.body.includes('was merged')));
  const views = require('../app/views'), original = views.currentStatus;
  let calls = 0;
  views.currentStatus = async (...args) => { calls++; return original(...args); };
  try { await ctx.hub.linearUpdates.tick(); await ctx.hub.linearUpdates.tick(); }
  finally { views.currentStatus = original; }
  assert.equal(calls, 0);
});


test('session list associates made_here with the issue shown immediately after relinking', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'relinked-session');
  await postIssue(ctx, 'relinked-session', { title: 'Public', summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const run = (await owner.store.get(item.key)).updates.runs['relinked-session'][1]; return run?.made_here && run.issue_id && (await owner.store.get(item.key)).issues[run.issue_id]; });
  const original = ctx.hub.linearUpdates.soon;
  ctx.hub.linearUpdates.soon = () => {};
  try {
    await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'relinked-session' });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'relinked-session', issue: 'first' });
    const list = await machineRoute(ctx, 'session', { action: 'list', calling_session: 'relinked-session-lead' });
    assert.equal(list.body.linear.issue.identifier, 'ABC-first');
    assert.equal(list.body.linear.issue.made_here, false);
  } finally { ctx.hub.linearUpdates.soon = original; }
});


test('a Duplicate issue records a finish without sending a state change', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const id = 'duplicate-finished';
  await liveThread(ctx, id, { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
  await owner.store.change(item.key, draft => {
    draft.states.push({ id: 'duplicate-a', team_id: 'team-a', type: 'duplicate', name: 'Duplicate', position: 9 });
    draft.issues.first.record.state_id = 'duplicate-a';
  });
  const sent = ctx.fake.requests('UpdateIssue').length;
  await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
    thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', at: '2026-01-01T00:00:02Z' });
    const completion = require('../app/completion-merges');
    completion.record(thread, completion.canonical(thread), [{ pr_url: 'https://github.com/o/r/pull/1', head: 'abc', state: 'MERGED' }]);
  }));
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.body?.startsWith('**Merged**'); });
  assert.deepEqual((await entry()).updates.runs[id][1].finished, { state_id: 'duplicate-a' });
  assert.equal(ctx.fake.requests('UpdateIssue').length, sent);
});


test('link and automatic creation save the current round on their links', async t => {
  assert.equal(typeof require('../app/linear-board/actions').writeLink, 'function');
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  await liveThread(ctx, 'round-link', { round: { n: 2, started_at: '2026-02-01T00:00:00Z' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'round-link', issue: 'first' });
  assert.deepEqual((await owner.store.get(item.key)).links['round-link'], { issue_id: 'first', round: 2 });
  await liveThread(ctx, 'round-create', { round: { n: 2, started_at: '2026-02-01T00:00:00Z' } });
  await postIssue(ctx, 'round-create', { title: 'Public', summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).links['round-create']?.issue_id; });
  const link = (await owner.store.get(item.key)).links['round-create'];
  assert.equal(link.round, 2);
  assert.equal(link.issue_id, (await owner.store.get(item.key)).updates.runs['round-create'][2].issue_id);
});


test('an archived round still reconciles an earlier finished issue with comments owed', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const id = 'archived-earlier';
  await liveThread(ctx, id, { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
  const soon = ctx.hub.linearUpdates.soon;
  ctx.hub.linearUpdates.soon = () => {};
  try {
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
      thread.rounds = [{ n: 1, prs: [{ pr_url: 'https://github.com/o/r/pull/1' }] }];
      thread.round = { n: 2, started_at: '2026-02-01T00:00:00Z' };
    }));
    await postIssue(ctx, id, { summary: 'Next round' });
    await owner.store.change(item.key, draft => { draft.updates.runs[id][1].finished = { state_id: 'done-a' }; });
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => { thread.archived = true; }));
    await until(async () => {
      await ctx.hub.linearUpdates.tick();
      const state = await entry(), run = state.updates.runs[id][1];
      return run.status.body?.startsWith('**Merged**') && run.told.merged && !state.updates.outbox.length;
    });
    assert.ok(ctx.fake.data.comments.some(comment => comment.body.includes('was merged')));
  } finally { ctx.hub.linearUpdates.soon = soon; }
});


test('a deleted issue receives neither a finish nor a reopening', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const id = 'deleted-finish';
  const progress = { id: 'build', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' };
  await liveThread(ctx, id, { cards: [progress] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
  await owner.store.change(item.key, draft => { draft.issues.first.record.trashed = true; });
  const sent = ctx.fake.requests('UpdateIssue').length;
  await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
    thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', at: '2026-01-01T00:00:02Z' });
    const completion = require('../app/completion-merges');
    completion.record(thread, completion.canonical(thread), [{ pr_url: 'https://github.com/o/r/pull/1', head: 'abc', state: 'MERGED' }]);
  }));
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.body?.startsWith('**Merged**'); });
  assert.equal((await entry()).updates.runs[id][1].finished, null);
  await owner.store.change(item.key, draft => { draft.updates.runs[id][1].finished = { state_id: 'open-a' }; });
  await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => { thread.cards.push({ ...progress, id: 'reopen', at: '2026-01-01T00:00:03Z' }); }));
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.body?.startsWith('**Building**'); });
  assert.deepEqual((await entry()).updates.runs[id][1].finished, { state_id: 'open-a' });
  assert.equal(ctx.fake.requests('UpdateIssue').length, sent);
});

test('unlink marks the linked earlier round and stops its pending updates', async t => {
  const { boardRoute, project, until } = require('./helpers/linear-board');
  for (const switchedOff of [false, true]) await t.test(switchedOff ? 'switch off' : 'switch on', async t => {
    const { ctx, owner, item } = await enabled(t);
    ctx.hub.linearUpdates.soon = () => {};
    const id = `unlink-prior-${switchedOff}`;
    await liveThread(ctx, id, { cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
    await postIssue(ctx, id, { summary: 'Summary' });
    await until(async () => { await ctx.hub.linearUpdates.tick(); const entry = await owner.store.get(item.key); return entry.updates.runs[id]?.[1]?.status.comment_id && !entry.updates.outbox.length; });
    const before = ctx.fake.requests('CreateComment').length;
    const { signOut, signIn } = require('./helpers/linear-updates');
    await signOut(ctx, item);
    await postIssue(ctx, id, { blocked: 'Waiting before unlink' });
    await ctx.hub.linearUpdates.tick();
    assert.ok((await owner.store.get(item.key)).updates.outbox.some(row => row.owner.thread === id && row.handed === false));
    await signIn(ctx);
    async function setting(value) {
      const settings = await boardRoute(ctx, 'GET', 'settings');
      await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' }, new_issues: value });
    }
    if (switchedOff) await setting(false);
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
      thread.cards.push({ id: 'round-2', kind: 'round', at: '2026-03-01T00:00:00Z' });
      thread.round = { n: 2, card: 'round-2', work: 'fix', started_at: '2026-03-01T00:00:00Z' };
      thread.rounds = [{ n: 1, prs: [{ pr_url: 'https://github.com/o/r/pull/1' }] }];
    }));
    await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: id });
    const after = await owner.store.get(item.key);
    assert.equal(after.updates.runs[id][1].unlinked, true);
    assert.equal(after.updates.outbox.some(row => row.owner.thread === id), false);
    if (!switchedOff) assert.equal(after.updates.runs[id][2].unlinked, true);
    if (switchedOff) await setting(true);
    await ctx.hub.linearUpdates.tick();
    await ctx.hub.linear.tick();
    assert.equal(ctx.fake.requests('CreateComment').length, before);
    assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'open-a');
  });
});

test('a failed visit after an issue card leaves a settled merged thread due for another look', async t => {
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const { ctx, owner, item } = await enabled(t), id = 'retry-settled';
  const url = 'https://github.com/o/r/pull/1';
  await liveThread(ctx, id, { cards: [
    { id: 'done', kind: 'done', pr_url: url, at: '2026-01-01T00:00:01Z' },
    { id: 'merged', kind: 'merged', pr_url: url, at: '2026-01-01T00:00:02Z' }
  ] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Original' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const entry = await owner.store.get(item.key); const run = entry.updates.runs[id]?.[1]; return run?.finished && run.told.merged && run.status.body?.includes('Original') && !entry.updates.outbox.length; });
  const views = require('../app/views'), currentStatus = views.currentStatus;
  let failed = false;
  views.currentStatus = async (...args) => {
    if (!failed && args[1].id === id) { failed = true; throw new Error('plan read failed'); }
    return currentStatus(...args);
  };
  try {
    await postIssue(ctx, id, { summary: 'Corrected' });
    await ctx.hub.linearUpdates.tick();
    assert.equal(failed, true);
    await ctx.hub.linearUpdates.tick();
    await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs[id][1].status.body?.includes('Corrected'); });
    const allThreads = ctx.hub.allThreads;
    ctx.hub.allThreads = async () => [];
    try {
      await ctx.hub.linearUpdates.tick();
      assert.equal(ctx.hub.linearUpdates.visited.has(id), false);
    } finally { ctx.hub.allThreads = allThreads; }
  } finally { views.currentStatus = currentStatus; }
});

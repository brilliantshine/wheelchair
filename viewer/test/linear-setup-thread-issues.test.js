'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const setup = require('./helpers/linear-setup');
const updates = require('./helpers/linear-updates');

async function ready(t, options) {
  const ctx = await setup.setup(t, options);
  const settings = await setup.boardRoute(ctx, 'GET', 'settings');
  await setup.boardRoute(ctx, 'PUT', 'settings', { ...setup.project, rev: settings.rev, on: true,
    follow: { kind: 'team', id: 'team-a' }, new_issues: true });
  await setup.until(() => !ctx.hub.linearBoard.sync.running.size);
  ctx.hub.linearUpdates.soon = () => {};
  return ctx;
}
async function thread(ctx, id, extra = {}) {
  return updates.liveThread(ctx, id, { sessions: [{ name: `${id}-lead`, role: 'lead',
    created_at: new Date(ctx.hub.now() + 1000).toISOString(), live: true }],
  cards: [{ id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false,
    at: new Date(ctx.hub.now() + 1000).toISOString() }], ...extra });
}
const create = id => ({ item: id, action: 'create', team: 'team-a', title: 'Reviewed title', description: 'Reviewed description' });
async function entry(ctx) { return ctx.hub.linearBoard.store.get(await setup.key(ctx)); }

async function moveWorkspace(ctx, from, to) {
  const { Readable } = require('node:stream');
  const request = Readable.from([Buffer.from(JSON.stringify({ project: { machine: 'hub', path: '/project' }, from, workspace_id: to, waiting: 100 }))]);
  request.method = 'PUT'; request.headers = { origin: setup.ORIGIN };
  let status;
  await require('../app/linear/routes').handle(ctx.hub, request, {}, new URL(setup.ORIGIN), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
}

for (const origin of ['automatic', 'setup']) {
  test(`workspace change releases the ${origin} create's run`, async t => {
    const ctx = await ready(t);
    await thread(ctx, 'work');
    await updates.postIssue(ctx, 'work', { title: 'Public title', summary: 'Public summary' });
    const board = ctx.hub.linearBoard, handle = board.handle.bind(board);
    let rejected;
    board.handle = async (...args) => {
      const linear = await handle(...args);
      if (!linear) return null;
      const add = linear.writes.add;
      linear.writes.add = async request => {
        if (request.op === 'createIssue' && !rejected) {
          rejected = request.id;
          if (origin === 'setup') await ctx.hub.linearUpdates.tick();
          await moveWorkspace(ctx, 'workspace', null);
        }
        return add(request);
      };
      return linear;
    };
    if (origin === 'automatic') await ctx.hub.linearUpdates.tick();
    else {
      await setup.propose(ctx, [create('work')]);
      await setup.until(async () => { await ctx.hub.linearSetup.tick(); return Boolean(rejected); });
    }
    assert.ok(rejected);
    await setup.until(async () => !(await entry(ctx)).changes[rejected]);
    const saved = await entry(ctx);
    assert.equal(saved.links.work, undefined);
    assert.equal(saved.updates.runs.work[1].issue_id, null);
    assert.equal(saved.updates.runs.work[1].create_refused, false);
    assert.equal(saved.problems[rejected], undefined);
    board.handle = handle;
    await moveWorkspace(ctx, null, 'workspace');
    await passUntil(ctx, async () => {
      const link = (await entry(ctx)).links.work;
      return Boolean(link && ctx.fake.data.issues.some(issue => issue.id === link.issue_id));
    });
  });
}

test('setup sees an issue held by an unstarted package part', async t => {
  const ctx = await ready(t);
  await thread(ctx, 'package', { package: { rev: 0, confirmed_rev: null, items: [] } });
  await thread(ctx, 'candidate');
  await thread(ctx, 'other');
  const dispatch = require('../app/packages').dispatch;
  await dispatch(ctx.hub, { action: 'roadmap', calling_session: 'package-lead', items: [
    { id: 'part', title: 'Private roadmap title', scope: 'Private scope', needs: [] }
  ] });
  await ctx.hub.withThread('package', () => ctx.hub.updateThread('package', value => { value.package.confirmed_rev = value.package.rev; }));
  await updates.postIssue(ctx, 'package', { summary: 'Package summary', parts: [
    { item: 'part', title: 'Public part title', description: 'Public part description' }
  ] });
  await setup.boardRoute(ctx, 'POST', 'link', { ...setup.project, thread: 'package', issue: 'first' });
  await setup.until(async () => {
    await ctx.hub.linearUpdates.tick();
    const part = (await entry(ctx)).updates.parts.package?.part;
    return Boolean(part?.issue_id && ctx.fake.data.issues.some(issue => issue.id === part.issue_id));
  });
  const partId = (await entry(ctx)).updates.parts.package.part.issue_id;
  const started = await setup.start(ctx);
  const job = await setup.job(ctx);
  const row = job.rows.find(value => value.item === 'candidate');
  assert.ok(row);
  const listing = await setup.appRoute(ctx, 'GET', 'linear-setup/issues?machine=hub&project=%2Fproject');
  assert.deepEqual(listing.body.items.find(value => value.id === partId).linked_to, { item: null, title: 'Public part title' });
  assert.ok(job.rows.every(value => value.issue?.id !== partId));
  await assert.rejects(setup.appRoute(ctx, 'POST', 'linear-setup/row', { ...setup.project, id: started.id, item: 'candidate',
    row_rev: row.rev, action: 'link', issue: partId }), { status: 409, message: 'This issue is already in use.' });
  const result = await ctx.hub.linearSetup.saveProposals({ ...setup.project, id: started.id, rows: [
    { item: 'candidate', action: 'leave', reason: 'Keep it' }, { ...create('other'), reason: 'Reviewed' }
  ] });
  assert.ok(result.rows.every(value => value.saved));
  await approve(ctx, started);
  const finished = await setup.drive(ctx, value => value.state === 'finished');
  assert.equal(finished.rows.find(value => value.item === 'candidate').result.text, 'Kept.');
  assert.equal(finished.rows.find(value => value.item === 'other').result.status, 'done');
  assert.equal((await entry(ctx)).updates.parts.package.part.issue_id, partId);
  assert.equal((await entry(ctx)).links.candidate, undefined);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
});

async function passUntil(ctx, condition) {
  await setup.until(async () => { ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); return condition(); });
}
async function comment(ctx, id, summary) {
  await passUntil(ctx, () => ctx.fake.data.comments.some(value => value.issueId === id && value.body.includes(summary)));
}
async function proposalBeforeApproval(ctx, proposal) {
  const started = await setup.start(ctx);
  const result = await ctx.hub.linearSetup.saveProposals({ ...setup.project, id: started.id, rows: [{ ...proposal, reason: 'Reviewed' }] });
  assert.equal(result.rows[0].saved, true);
  return started;
}
async function approve(ctx, started) {
  const current = await setup.job(ctx);
  await ctx.hub.linearSetup.approve({ ...setup.project, id: started.id, rev: current.rev });
}
for (const action of ['create', 'link']) {
  test(`setup ${action} before the issue card preserves its text`, async t => {
    const ctx = await ready(t); await thread(ctx, 'work');
    const before = structuredClone(ctx.fake.data.issues.find(value => value.id === 'first'));
    await setup.propose(ctx, [action === 'create' ? create('work') : { item: 'work', action: 'link', issue: 'first' }]);
    await setup.drive(ctx, current => current.state === 'finished');
    const id = (await entry(ctx)).links.work.issue_id;
    await updates.postIssue(ctx, 'work', { title: 'Lead title', description: 'Lead description', summary: 'First summary' });
    await comment(ctx, id, 'First summary');
    await updates.postIssue(ctx, 'work', { title: 'Changed title', description: 'Changed description', summary: 'Changed summary' });
    await comment(ctx, id, 'Changed summary');
    const issue = ctx.fake.data.issues.find(value => value.id === id);
    assert.equal(issue.title, action === 'create' ? 'Reviewed title' : before.title);
    assert.equal(issue.description, action === 'create' ? 'Reviewed description\n\nWritten by an agent in Wheelchair.' : before.description);
    assert.equal(ctx.fake.requests('CreateIssue').length, action === 'create' ? 1 : 0);
    assert.equal(ctx.fake.requests('UpdateIssue').filter(value => Object.hasOwn(value.body.variables.input, 'title') || Object.hasOwn(value.body.variables.input, 'description')).length, 0);
  });
}
for (const action of ['create', 'link']) {
  test(`automatic create wins against a setup ${action} row`, async t => {
    const ctx = await ready(t); await thread(ctx, 'work');
    const original = structuredClone(ctx.fake.data.issues.find(value => value.id === 'first'));
    const started = await proposalBeforeApproval(ctx, action === 'create' ? create('work') : { item: 'work', action: 'link', issue: 'first' });
    const held = ctx.fake.hold('CreateIssue');
    await updates.postIssue(ctx, 'work', { title: 'Automatic title', summary: 'Automatic summary' });
    await ctx.hub.linearUpdates.tick(); await setup.deadline(held.waitUntilHeld);
    const id = (await entry(ctx)).links.work.issue_id;
    await approve(ctx, started);
    held.release();
    const finished = await setup.drive(ctx, current => current.state === 'finished');
    const row = finished.rows.find(value => value.item === 'work');
    assert.equal(row.result.status, 'done');
    assert.match(row.result.text, /^Already has /);
    assert.equal((await entry(ctx)).links.work.issue_id, id);
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    assert.deepEqual(ctx.fake.data.issues.find(value => value.id === 'first'), original);
  });
}
for (const first of ['automatic', 'setup']) {
  test(`concurrent ${first} create reserves one issue`, async t => {
    const ctx = await ready(t); await thread(ctx, 'work');
    const started = await proposalBeforeApproval(ctx, create('work'));
    const held = ctx.fake.hold('CreateIssue');
    if (first === 'automatic') {
      await updates.postIssue(ctx, 'work', { title: 'Automatic title', summary: 'Automatic summary' });
      await ctx.hub.linearUpdates.tick(); await setup.deadline(held.waitUntilHeld);
      await approve(ctx, started);
      await ctx.hub.linearSetup.tick();
    } else {
      await approve(ctx, started); await setup.deadline(held.waitUntilHeld);
      await updates.postIssue(ctx, 'work', { title: 'Automatic title', summary: 'Automatic summary' });
      await ctx.hub.linearUpdates.tick();
    }
    const id = (await entry(ctx)).links.work.issue_id;
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    held.release();
    const finished = await setup.drive(ctx, current => current.state === 'finished');
    assert.equal(finished.rows.find(row => row.item === 'work').result.status, 'done');
    assert.equal((await entry(ctx)).links.work.issue_id, id);
    assert.equal(Object.values((await entry(ctx)).links).filter(link => link.issue_id === id).length, 1);
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.id, id);
  });
}

test('a refused setup create waits for resume before the automatic pass posts status', async t => {
  const ctx = await ready(t); await thread(ctx, 'work');
  const held = ctx.fake.hold('CreateIssue');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await setup.propose(ctx, [create('work')]); await setup.deadline(held.waitUntilHeld);
  await updates.postIssue(ctx, 'work', { title: 'Automatic title', summary: 'Automatic summary' });
  await ctx.hub.linearUpdates.tick();
  held.release();
  const stopped = await setup.drive(ctx, current => current.state === 'stopped');
  await setup.until(async () => !(await entry(ctx)).links.work);
  for (let i = 0; i < 3; i++) await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(ctx.fake.data.comments.length, 0);
  await ctx.hub.linearSetup.resume({ ...setup.project, id: stopped.id, rev: stopped.rev });
  const finished = await setup.drive(ctx, current => current.state === 'finished');
  const id = finished.rows.find(row => row.item === 'work').issue_id;
  await comment(ctx, id, 'Automatic summary');
  assert.equal((await entry(ctx)).links.work.issue_id, id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
});

for (const action of ['create', 'link']) {
  test(`setup ${action} records round two and round three gets a new issue`, async t => {
    const ctx = await ready(t);
    await thread(ctx, 'work', { round: { n: 2, work: 'fix', started_at: new Date(ctx.hub.now() + 1000).toISOString() }, rounds: [{ n: 1, prs: [] }] });
    await setup.propose(ctx, [action === 'create' ? create('work') : { item: 'work', action: 'link', issue: 'first' }]);
    await setup.drive(ctx, current => current.state === 'finished');
    const link = (await entry(ctx)).links.work;
    assert.equal(link.round, 2);
    await updates.postIssue(ctx, 'work', { title: 'Round two title', summary: 'Round two summary' });
    await comment(ctx, link.issue_id, 'Round two summary');
    await ctx.hub.withThread('work', () => ctx.hub.updateThread('work', value => {
      value.rounds.push({ n: 2, prs: [] });
      value.round = { n: 3, work: 'fix', started_at: new Date(ctx.hub.now() + 2000).toISOString() };
    }));
    await updates.postIssue(ctx, 'work', { title: 'Round three title', summary: 'Round three summary' });
    await passUntil(ctx, async () => {
      const current = (await entry(ctx)).links.work;
      return current?.round === 3 && current.issue_id !== link.issue_id;
    });
    assert.notEqual((await entry(ctx)).links.work.issue_id, link.issue_id);
  });
}

test('restart during a setup create keeps one issue and posts the status', async t => {
  const ctx = await ready(t); await thread(ctx, 'work');
  const held = ctx.fake.hold('CreateIssue');
  await setup.propose(ctx, [create('work')]); await setup.deadline(held.waitUntilHeld);
  const id = (await entry(ctx)).links.work.issue_id;
  await updates.postIssue(ctx, 'work', { title: 'Lead title', summary: 'Restart summary' });
  await ctx.hub.linearUpdates.tick();
  await setup.restart(t, ctx, held);
  ctx.hub.linearUpdates.soon = () => {};
  ctx.advance(10000);
  await setup.drive(ctx, current => current.state === 'finished');
  await comment(ctx, id, 'Restart summary');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(ctx.fake.data.issues.filter(value => value.id === id).length, 1);
  assert.equal((await entry(ctx)).links.work.issue_id, id);
});

test('setup excludes unstarted parts and counts the opened member as linked', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const ctx = await ready(t, { machine });
  await thread(ctx, 'package', { package: { rev: 0, confirmed_rev: null, items: [] } });
  await thread(ctx, 'candidate');
  const dispatch = require('../app/packages').dispatch;
  await dispatch(ctx.hub, { action: 'roadmap', calling_session: 'package-lead', items: [
    { id: 'part', title: 'Private title', scope: 'Private scope', needs: [] }
  ] });
  await ctx.hub.withThread('package', () => ctx.hub.updateThread('package', value => { value.package.confirmed_rev = value.package.rev; }));
  await updates.postIssue(ctx, 'package', { summary: 'Package summary', parts: [{ item: 'part', title: 'Public part', description: 'Public description' }] });
  await setup.boardRoute(ctx, 'POST', 'link', { ...setup.project, thread: 'package', issue: 'first' });
  await passUntil(ctx, async () => {
    const part = (await entry(ctx)).updates.parts.package?.part;
    return Boolean(part?.issue_id && ctx.fake.data.issues.some(issue => issue.id === part.issue_id));
  });
  const id = (await entry(ctx)).updates.parts.package.part.issue_id;
  await setup.start(ctx);
  let current = await setup.job(ctx);
  assert.equal(current.rows.some(row => row.item === 'part' || row.title === 'Private title'), false);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  const opened = await dispatch(ctx.hub, { action: 'open', calling_session: 'package-lead', item: 'part' });
  assert.equal((await entry(ctx)).links[opened.thread].issue_id, id);
  const listing = await require('../app/linear-setup/items').list(ctx.hub.linearSetup, setup.project);
  assert.ok(listing.linked.some(row => row.id === opened.thread));
  assert.equal(listing.rows.some(row => row.item === opened.thread), false);
  current = await setup.job(ctx);
  assert.equal(current.rows.some(row => row.item === 'part'), false);
});

test('workspace change releases an unstarted part reservation', async t => {
  const ctx = await ready(t);
  await thread(ctx, 'package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'part', title: 'Private title', scope: 'Private scope', needs: [] }] } });
  await updates.postIssue(ctx, 'package', { summary: 'Package summary', parts: [{ item: 'part', title: 'Public part', description: 'Public description' }] });
  await setup.boardRoute(ctx, 'POST', 'link', { ...setup.project, thread: 'package', issue: 'first' });
  const board = ctx.hub.linearBoard, handle = board.handle.bind(board);
  let rejected;
  board.handle = async (...args) => {
    const linear = await handle(...args);
    if (!linear) return null;
    const add = linear.writes.add;
    linear.writes.add = async request => {
      if (request.op === 'createIssue' && !rejected) {
        rejected = request.id;
        await moveWorkspace(ctx, 'workspace', null);
      }
      return add(request);
    };
    return linear;
  };
  await ctx.hub.linearUpdates.tick();
  assert.ok(rejected);
  let saved = await entry(ctx);
  assert.equal(saved.updates.parts.package.part.issue_id, null);
  assert.equal(saved.updates.parts.package.part.create_refused, false);
  assert.equal(saved.problems[rejected], undefined);
  board.handle = handle;
  await moveWorkspace(ctx, null, 'workspace');
  await passUntil(ctx, async () => {
    saved = await entry(ctx);
    return Boolean(saved.updates.parts.package.part.issue_id && ctx.fake.data.issues.some(value => value.id === saved.updates.parts.package.part.issue_id));
  });
  assert.notEqual(saved.updates.parts.package.part.issue_id, rejected);
});

test('a later issue card replaces a stopped setup refusal without a second issue on resume', async t => {
  const ctx = await ready(t); await thread(ctx, 'work'); await thread(ctx, 'other');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await setup.propose(ctx, [create('work'), { item: 'other', action: 'leave' }]);
  const stopped = await setup.drive(ctx, current => current.state === 'stopped');
  const refused = stopped.rows.find(row => row.item === 'work').issue_id;
  await setup.until(async () => !(await entry(ctx)).links.work && Boolean((await entry(ctx)).problems[refused]));
  await updates.postIssue(ctx, 'work', { title: 'Lead title', summary: 'Lead summary' });
  await passUntil(ctx, async () => {
    const link = (await entry(ctx)).links.work;
    return Boolean(link && ctx.fake.data.issues.some(issue => issue.id === link.issue_id));
  });
  const linked = (await entry(ctx)).links.work.issue_id;
  assert.notEqual(linked, refused);
  assert.equal((await entry(ctx)).problems[refused], undefined);
  await assert.rejects(setup.boardRoute(ctx, 'POST', 'retry', { ...setup.project, issue: refused, field: 'create' }), { status: 404 });
  await ctx.hub.linearSetup.resume({ ...setup.project, id: stopped.id, rev: stopped.rev });
  const finished = await setup.drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows.find(row => row.item === 'work').result.status, 'done');
  assert.match(finished.rows.find(row => row.item === 'work').result.text, /^Already has /);
  assert.equal(finished.rows.find(row => row.item === 'other').result.text, 'Kept.');
  assert.equal((await entry(ctx)).links.work.issue_id, linked);
  assert.equal(ctx.fake.data.issues.filter(issue => issue.id === linked).length, 1);
  assert.equal(ctx.fake.data.issues.some(issue => issue.id === refused), false);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
});

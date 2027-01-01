'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const setup = require('./helpers/linear-setup');
const updates = require('./helpers/linear-updates');

async function ready(t) {
  const ctx = await setup.setup(t);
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

for (const origin of ['automatic', 'setup']) {
  test(`workspace change releases the ${origin} create's run`, async t => {
    const ctx = await ready(t);
    await thread(ctx, 'work');
    await updates.postIssue(ctx, 'work', { title: 'Public title', summary: 'Public summary' });
    const linear = ctx.hub.linear.items.get('workspace');
    const add = linear.writes.add.bind(linear.writes);
    let rejected;
    linear.writes.add = async (key, request) => {
      if (request.op === 'createIssue' && !rejected) {
        rejected = request.id;
        if (origin === 'setup') await ctx.hub.linearUpdates.tick();
        throw Object.assign(new Error('workspace changed'), { kind: 'workspace-changed' });
      }
      return add(key, request);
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
    linear.writes.add = add;
    await setup.until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await entry(ctx)).links.work); });
  });
}

test('setup sees an issue held by an unstarted package part', async t => {
  const ctx = await ready(t);
  await thread(ctx, 'package', { package: { rev: 0, confirmed_rev: null, items: [] } });
  await thread(ctx, 'candidate');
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
  await assert.rejects(ctx.hub.linearSetup.saveRow({ ...setup.project, id: started.id, item: 'candidate',
    row_rev: row.rev, action: 'link', issue: partId }), { status: 409, message: 'This issue is already in use.' });
  const list = await ctx.hub.linearSetup.issues({ ...setup.project, query: '' });
  assert.deepEqual(list.items.find(value => value.id === partId).linked_to, { item: null, title: 'Public part title' });
});

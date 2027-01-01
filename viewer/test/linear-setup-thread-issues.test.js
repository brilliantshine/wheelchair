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

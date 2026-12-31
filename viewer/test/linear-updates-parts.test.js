'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { enabled, liveThread } = require('./helpers/linear-updates');
const { until } = require('./helpers/linear-board');
const { ensureRun } = require('../app/linear-updates/runs');
const outbox = require('../app/linear-updates/outbox');

test('a handed status survives restart ahead of a newer status', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  await liveThread(ctx, 'handed-restart');
  const writes = [...ctx.hub.linear.items.values()][0].writes;
  writes.kick = () => {};
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'handed-restart', sessions: [], round: { n: 1 } });
    run.issue_id = 'first';
    outbox.reserve(draft, { thread: 'handed-restart', round: 1 }, 'status', 'first',
      { op: 'createComment', input: { body: 'Old status' } });
  });
  const row = (await owner.store.get(item.key)).updates.outbox[0];
  const originalHandle = owner.handle.bind(owner);
  owner.handle = async (...args) => {
    const linear = await originalHandle(...args);
    const add = linear.writes.add.bind(linear.writes);
    linear.writes.add = async request => {
      assert.equal((await owner.store.get(item.key)).updates.outbox[0].handed, true);
      return add(request);
    };
    return linear;
  };
  await outbox.handOver(ctx.hub.linearUpdates, item, row);
  owner.handle = originalHandle;
  await owner.store.change(item.key, draft => {
    assert.equal(outbox.reserve(draft, row.owner, 'status', 'first',
      { op: 'createComment', input: { body: 'New status' } }), null);
  });
  const saved = await owner.store.get(item.key);
  assert.equal(saved.updates.outbox[0].key, row.key);
  assert.equal(saved.updates.outbox[0].request.input.body, 'Old status');
  assert.equal(saved.updates.outbox[0].handed, true);
  assert.equal((await originalHandle(item)).writes.get(row.key).status, 'waiting');
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  await until(async () => { restarted.linear.tick(); await restarted.linearUpdates.tick(); return !(await restarted.linearBoard.store.get(item.key)).updates.outbox.length; });
  const run = (await restarted.linearBoard.store.get(item.key)).updates.runs['handed-restart'][1];
  assert.equal(run.status.body, 'Old status');
  await restarted.linearBoard.store.change(item.key, draft => {
    outbox.reserve(draft, row.owner, 'status', 'first',
      { op: 'updateComment', input: { comment_id: run.status.comment_id, body: 'New status' } });
  });
  await until(async () => { restarted.linear.tick(); await restarted.linearUpdates.tick();
    return (await restarted.linearBoard.store.get(item.key)).updates.runs['handed-restart'][1].status.body === 'New status'; });
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  assert.equal(ctx.fake.requests('UpdateComment').length, 1);
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyRun } = require('../app/linear-board/store');
const { ensureRun } = require('../app/linear-updates/runs');
const { liveThread, postIssue, enabled } = require('./helpers/linear-updates');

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

test('a refused finish is not sent again after dismissal or without a card', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until, boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'finish-refusal', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'finish-refusal', issue: 'first' });
  await postIssue(ctx, 'finish-refusal', { summary: 'Public' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['finish-refusal'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  const thread = await ctx.hub.thread('finish-refusal');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).problems.first?.some(p => p.field === 'finish'); });
  const count = ctx.fake.requests('UpdateIssue').length;
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, count);
  await boardRoute(ctx, 'POST', 'dismiss', { ...project, issue: 'first', field: 'finish' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, count);
});

test('a bad outbox row does not stop later rows or thread visits', async t => {
  const { ctx, owner, item } = await enabled(t);
  const updates = ctx.hub.linearUpdates, outbox = require('../app/linear-updates/outbox');
  await updates.close();
  await liveThread(ctx, 'pass-continues');
  await owner.store.change(item.key, draft => {
    draft.updates.outbox.push({ key: 'bad-private-marker' }, { key: 'good' });
  });
  const handOver = outbox.handOver, visit = updates.visit, log = console.error;
  const seen = [], errors = [];
  outbox.handOver = async (_updates, _item, row) => { if (row.key === 'bad-private-marker') throw Error(row.key); seen.push(row.key); };
  updates.visit = async thread => { if (thread.id === 'pass-continues') seen.push(thread.id); };
  console.error = (...args) => errors.push(args.join(' '));
  try { await updates.pass(null); }
  finally { outbox.handOver = handOver; updates.visit = visit; console.error = log; }
  assert.deepEqual(seen, ['good', 'pass-continues']);
  assert.ok(errors.length);
  assert.ok(errors.every(line => !line.includes('bad-private-marker')));
});

test('dropped writes do not mark status or rewording as tried', async t => {
  const { ctx } = await enabled(t);
  const run = emptyRun();
  const status = { slot: 'status', request: { op: 'createComment', input: { body: 'Unsent status' } } };
  const title = { slot: 'title', request: { op: 'updateIssue', input: { title: 'Unsent title' } } };
  ctx.hub.linearUpdates.recordResult(run, status, { ok: false, kind: 'workspace-changed' });
  ctx.hub.linearUpdates.recordResult(run, title, { ok: false, kind: 'workspace-changed' });
  assert.deepEqual(run.status, { comment_id: null, body: null });
  assert.deepEqual(run.tried, {});
});

test('full passes skip settled runs but a thread change visits them again', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'skip-finished', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'skip-finished', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['skip-finished'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  const thread = await ctx.hub.thread('skip-finished');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); const entry = await owner.store.get(item.key); const value = entry.updates.runs['skip-finished'][1]; return value.finished && value.told.merged && value.status.body?.startsWith('**Merged**') && !entry.updates.outbox.length; });
  const views = require('../app/views'), status = views.currentStatus;
  let calls = 0;
  views.currentStatus = async (...args) => { calls++; return status(...args); };
  try {
    await ctx.hub.linearUpdates.tick();
    assert.equal(calls, 0);
    ctx.hub.linearUpdates.soon('skip-finished');
    await ctx.hub.linearUpdates.start(false);
    assert.equal(calls, 1);
  } finally { views.currentStatus = status; }
});

test('current and earlier runs share status and moment scheduling', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'shared-runs', { round: { n: 2, work: 'fix', started_at: '2026-02-01T00:00:00Z' }, rounds: [{ n: 1, prs: [] }] });
  await owner.store.change(item.key, draft => {
    const first = emptyRun(), current = emptyRun();
    first.issue_id = current.issue_id = 'first';
    draft.updates.runs['shared-runs'] = { 1: first, 2: current };
    draft.links['shared-runs'] = { issue_id: 'first', round: 2 };
  });
  const updates = ctx.hub.linearUpdates, original = updates.updateRun, seen = [];
  assert.equal(typeof original, 'function');
  updates.updateRun = function (...args) { seen.push(args[3]); return original.apply(this, args); };
  try { await updates.visit(await ctx.hub.threadSnapshot('shared-runs'), item, new Map()); }
  finally { updates.updateRun = original; }
  assert.deepEqual([...new Set(seen)].sort(), [1, 2]);
});

test('settling a row for a removed board does not recreate it', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { Store } = require('../app/linear-board/store');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, () => Store.DELETE);
  const change = owner.store.change;
  owner.store.change = async () => { throw Error('removed board was changed'); };
  try {
    await require('../app/linear-updates/outbox').settle(ctx.hub.linearUpdates, {
      key: 'updates:removed', machine: item.machine, project: item.path, ok: false, kind: 'workspace-changed'
    });
  } finally { owner.store.change = change; }
  assert.equal(await owner.store.get(item.key), null);
  await require('../app/linear-updates/outbox').settle(ctx.hub.linearUpdates, {
    key: 'updates:removed', machine: item.machine, project: 'multi:removed', ok: false, kind: 'workspace-changed'
  });
});

test('outage sends the first handed-over and newest status and blocked moment', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'outage-moments', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'outage-moments', { title: 'Public', summary: 'Initial' });
  const entry = () => owner.store.get(item.key);
  const run = async () => (await entry()).updates.runs['outage-moments'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  const initialUpdates = ctx.fake.requests('UpdateComment').length;
  ctx.fake.outage(true);
  for (const blocked of ['First', null, 'Middle', null, 'Last']) {
    await postIssue(ctx, 'outage-moments', { blocked, summary: `Summary ${blocked}` });
    await ctx.hub.linearUpdates.tick();
  }
  const pending = (await entry()).updates.outbox;
  assert.equal(pending.filter(row => row.slot === 'moment').length, 1);
  assert.equal(pending.filter(row => row.slot === 'status').length, 1);
  ctx.fake.outage(false);
  ctx.advance(300000);
  await until(async () => {
    await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick();
    return (await run()).status.body?.includes('Last') && !(await entry()).updates.outbox.length;
  });
  const comments = ctx.fake.data.comments;
  const blocked = comments.filter(row => row.body.includes('The work is blocked.'));
  assert.equal(blocked.length, 2);
  assert.match(blocked[0].body, /First/);
  assert.match(blocked[1].body, /Last/);
  assert.equal(comments.filter(row => row.body.startsWith('**Blocked**')).length, 1);
  assert.match(comments.find(row => row.body.startsWith('**Blocked**')).body, /Last/);
  assert.ok(ctx.fake.requests('UpdateComment').length - initialUpdates <= 2);
});

test('blocked transitions while signed out coalesce into the latest unsent moment', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'signed-out-moments', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'signed-out-moments', { title: 'Public', summary: 'Initial' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['signed-out-moments'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  await until(async () => !(await owner.store.get(item.key)).updates.outbox.length);
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] });
  for (const blocked of ['First', null, 'Middle', null, 'Last']) {
    await postIssue(ctx, 'signed-out-moments', { blocked });
    await ctx.hub.linearUpdates.tick();
  }
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.includes('Last') && !(await owner.store.get(item.key)).updates.outbox.length; });
  const blocked = ctx.fake.data.comments.filter(row => row.body.includes('The work is blocked.'));
  assert.equal(blocked.length, 1);
  assert.match(blocked[0].body, /Last/);
});

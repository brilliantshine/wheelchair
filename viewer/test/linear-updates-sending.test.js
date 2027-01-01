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

test('unlink removes waiting rows and a new link gets its own status comment', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { boardRoute, project, issue, until } = require('./helpers/linear-board');
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'));
  await liveThread(ctx, 'unlink-rows', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'unlink-rows', issue: 'first' });
  await postIssue(ctx, 'unlink-rows', { summary: 'Initial status' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs['unlink-rows'][1].status.comment_id; });
  const firstComment = (await entry()).updates.runs['unlink-rows'][1].status.comment_id;
  ctx.fake.outage(true);
  await postIssue(ctx, 'unlink-rows', { summary: 'Waiting update' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.outbox.some(row => row.slot === 'status'); });
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'unlink-rows' });
  assert.equal((await entry()).updates.outbox.length, 0);
  assert.equal((await entry()).updates.runs['unlink-rows'][1].unlinked, true);
  ctx.fake.outage(false); ctx.advance(300000);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'unlink-rows', issue: 'second' });
  await postIssue(ctx, 'unlink-rows', { summary: 'New issue status' });
  await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); const run = (await entry()).updates.runs['unlink-rows'][1]; return run.issue_id === 'second' && run.status.comment_id && run.status.body.includes('New issue status'); });
  const secondComment = (await entry()).updates.runs['unlink-rows'][1].status.comment_id;
  assert.notEqual(secondComment, firstComment);
  assert.equal(ctx.fake.data.comments.filter(row => row.issueId === 'second' && row.body.includes('New issue status')).length, 1);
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
  const count = ctx.fake.requests('CreateComment').length + ctx.fake.requests('UpdateComment').length;
  await owner.store.change(item.key, draft => { draft.updates.since = null; });
  await ctx.hub.linearUpdates.tick();
  await owner.store.change(item.key, draft => { draft.updates.since = '2027-01-01T00:00:00Z'; });
  ctx.hub.linearUpdates.soon('stopped');
  await ctx.hub.linearUpdates.start(false);
  assert.equal((await owner.store.get(item.key)).updates.outbox.length, 0);
  assert.equal(ctx.fake.requests('CreateComment').length + ctx.fake.requests('UpdateComment').length, count);
  assert.equal(ctx.fake.data.comments.filter(value => value.body.startsWith('**Stopped**')).length, 1);
});

test('a teammate title edit during an outage is kept while the description follows the lead', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'conflict', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'conflict', { title: 'Initial', description: 'Original', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.conflict[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).linear.title); });
  const issue = ctx.fake.data.issues.find(value => value.id === (owner.store.data.projects[item.key].updates.runs.conflict[1].issue_id));
  ctx.fake.outage(true);
  await postIssue(ctx, 'conflict', { title: 'Lead title', description: 'Lead description' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.outbox.some(row => row.slot === 'title' && row.handed); });
  issue.title = 'Teammate title';
  ctx.fake.outage(false); ctx.advance(300000);
  await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); const value = await run(); return value.hands_off.includes('title') && value.tried.description === 'Lead description'; });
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

test('two rewordings during an outage settle in order without conflicting with each other', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'two-edits', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'two-edits', { title: 'Initial', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['two-edits'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).linear.title); });
  ctx.fake.outage(true);
  await postIssue(ctx, 'two-edits', { title: 'First edit' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.outbox.some(row => row.slot === 'title' && row.handed); });
  await postIssue(ctx, 'two-edits', { title: 'Second edit' });
  await ctx.hub.linearUpdates.tick();
  ctx.fake.outage(false); ctx.advance(300000);
  await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); return (await run()).linear.title === 'Second edit'; });
  assert.equal((await run()).hands_off.includes('title'), false);
  const titles = ctx.fake.requests('UpdateIssue').map(request => request.body.variables.input.title).filter(Boolean);
  assert.deepEqual(titles.slice(-2), ['First edit', 'Second edit']);
});

test('planning through merge leaves one status and ready and merged comments', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const url = 'https://github.com/o/r/pull/1';
  await liveThread(ctx, 'lifecycle', { round: { n: 1 } });
  await postIssue(ctx, 'lifecycle', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs.lifecycle[1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.startsWith('**Planning**'); });
  let thread = await ctx.hub.thread('lifecycle');
  thread.round.work = 'fix';
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.startsWith('**Building**'); });
  thread = await ctx.hub.thread('lifecycle');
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
  const status = comments.filter(value => value.body.startsWith('**Merged**'));
  assert.equal(status.length, 1);
  assert.equal(status[0].body, `**Merged**\n\nSummary\n\n${url}\n\nWritten by an agent in Wheelchair.`);
  assert.equal(ctx.fake.data.issues.find(value => value.id === (owner.store.data.projects[item.key].updates.runs.lifecycle[1].issue_id)).state.id, 'done-a');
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
  const thread = await ctx.hub.thread('reopen');
  thread.cards.push({ id: 'done-again', kind: 'done', pr_url: 'https://github.com/o/r/pull/2' }, { id: 'merged-again', kind: 'merged', pr_url: 'https://github.com/o/r/pull/2' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await get()).finished?.state_id === 'done-a'; });
  assert.equal(issue.state.id, 'done-a');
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

test('a refused finish is not sent again while shown or after dismissal', async t => {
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
  let key;
  for (const blocked of ['First', null, 'Middle', null, 'Last']) {
    await postIssue(ctx, 'signed-out-moments', { blocked });
    await ctx.hub.linearUpdates.tick();
    const row = (await owner.store.get(item.key)).updates.outbox.find(value => value.slot === 'moment');
    if (blocked) {
      key = row.key;
      assert.equal(row.handed, false);
    } else assert.equal(row, undefined);
  }
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.includes('Last') && !(await owner.store.get(item.key)).updates.outbox.length; });
  const blocked = ctx.fake.data.comments.filter(row => row.body.includes('The work is blocked.'));
  assert.equal(blocked.length, 1);
  assert.match(blocked[0].body, /Last/);
  const handle = await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' });
  assert.equal(handle.writes.get(key).id, blocked[0].id);
});

test('an earlier run whose finish is refused without a card is not retried', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'quiet-refusal', { round: { n: 2, work: 'fix', started_at: '2026-02-01T00:00:00Z' }, rounds: [{ n: 1, prs: [] }] });
  await owner.store.change(item.key, draft => {
    const prior = emptyRun(); prior.issue_id = 'first';
    draft.updates.runs['quiet-refusal'] = { 1: prior, 2: emptyRun() };
    delete draft.placements.first;
  });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['quiet-refusal'][1].finish_refused; });
  assert.equal((await owner.store.get(item.key)).problems.first, undefined);
  const count = ctx.fake.requests('UpdateIssue').length;
  await ctx.hub.linearUpdates.tick();
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('UpdateIssue').length, count);
});

test('a refused issue create queues no comments', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'refused-no-comments', { round: { n: 1, work: 'fix' } });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'refused-no-comments', { title: 'Public', summary: 'Summary', blocked: 'Public reason' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['refused-no-comments'][1].create_refused; });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.outbox.length, 0);
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('a deleted status comment is replaced after the next different body', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'deleted-comment', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'deleted-comment', { title: 'Public', summary: 'First' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['deleted-comment'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  const id = (await run()).status.comment_id;
  const position = ctx.fake.data.comments.findIndex(row => row.id === id);
  assert.notEqual(position, -1);
  ctx.fake.data.comments.splice(position, 1);
  await postIssue(ctx, 'deleted-comment', { summary: 'Second' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.status.body?.includes('Second') && !value.status.comment_id; });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.data.comments.length, 0);
  await postIssue(ctx, 'deleted-comment', { summary: 'Third' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  assert.equal(ctx.fake.data.comments.length, 1);
  assert.notEqual((await run()).status.comment_id, id);
  assert.match(ctx.fake.data.comments[0].body, /Third/);
});

test('a settled send survives restart before the outbox records its result', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const outbox = require('../app/linear-updates/outbox');
  await liveThread(ctx, 'settlement-restart');
  const settle = outbox.settle;
  outbox.settle = async () => { throw Error('hold settlement'); };
  try {
    await owner.store.change(item.key, draft => {
      const run = ensureRun(draft, { id: 'settlement-restart', sessions: [], round: { n: 1 } });
      run.issue_id = 'first';
      outbox.reserve(draft, { thread: 'settlement-restart', round: 1 }, 'moment', 'first', { op: 'createComment', input: { body: 'Sent before restart' } });
    });
    const key = (await owner.store.get(item.key)).updates.outbox[0].key;
    const handle = await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' });
    await until(async () => { await ctx.hub.linearUpdates.tick(); return handle.writes.get(key)?.status === 'settled'; });
    assert.equal((await owner.store.get(item.key)).updates.outbox[0].key, key);
    assert.equal(ctx.fake.data.comments.filter(row => row.body.includes('Sent before restart')).length, 1);
    const dir = ctx.hub.stateDir;
    await ctx.hub.close();
    outbox.settle = settle;
    const { Hub } = require('../app/hub');
    const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
    restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
    ctx.hub = restarted;
    t.after(() => restarted.close());
    await restarted.init();
    await until(async () => { await restarted.linear.tick(); await restarted.linearUpdates.tick(); return !(await restarted.linearBoard.store.get(item.key)).updates.outbox.length; });
    assert.equal(ctx.fake.data.comments.filter(row => row.body.includes('Sent before restart')).length, 1);
    assert.equal(ctx.fake.requests('CreateComment').length, 1);
  } finally { outbox.settle = settle; }
});

test('already done and missing completed state do not send a finish', async t => {
  const { until, boardRoute, project } = require('./helpers/linear-board');
  for (const mode of ['already-done', 'no-completed-state']) await t.test(mode, async t => {
    const { ctx, owner, item } = await enabled(t);
    await liveThread(ctx, mode, { round: { n: 1, work: 'fix' } });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: mode, issue: 'first' });
    await postIssue(ctx, mode, { summary: 'Public' });
    const run = async () => (await owner.store.get(item.key)).updates.runs[mode][1];
    await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
    await owner.store.change(item.key, draft => {
      if (mode === 'already-done') draft.issues.first.record.state_id = 'done-a';
      else draft.states = draft.states.filter(state => state.type !== 'completed');
    });
    if (mode === 'already-done') ctx.fake.data.issues.find(value => value.id === 'first').state = { id: 'done-a' };
    const before = ctx.fake.requests('UpdateIssue').length;
    const thread = await ctx.hub.thread(mode);
    thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
    await ctx.hub.save(thread);
    await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).finished); });
    assert.deepEqual((await run()).finished, { state_id: mode === 'already-done' ? 'done-a' : null });
    assert.equal(ctx.fake.requests('UpdateIssue').length, before);
  });
});

test('a handed-off thread sends no further updates', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'handed-away', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'handed-away', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['handed-away'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  await until(async () => !(await owner.store.get(item.key)).updates.outbox.length);
  const previous = (await run()).status.body;
  const before = ctx.fake.requests('CreateComment').length + ctx.fake.requests('UpdateComment').length;
  const thread = await ctx.hub.thread('handed-away');
  thread.handed_off = { at: '2026-03-01T00:00:00Z' };
  thread.archived = true;
  await ctx.hub.save(thread);
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.outbox.length, 0);
  assert.equal((await run()).status.body, previous);
  assert.equal(ctx.fake.requests('CreateComment').length + ctx.fake.requests('UpdateComment').length, before);
});

test('private thread and card text never reaches Linear through a full lifecycle', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const url = 'https://github.com/o/r/pull/1';
  await liveThread(ctx, 'privacy-lifecycle', { title: 'PRIVATE_THREAD_MARKER', context: 'PRIVATE_STUB_MARKER',
    round: { n: 1, title: 'PRIVATE_ROUND_MARKER' }, cards: [{ id: 'private', kind: 'idea', title: 'PRIVATE_CARD_MARKER', text: 'PRIVATE_TEXT_MARKER' }] });
  await postIssue(ctx, 'privacy-lifecycle', { title: 'Public title', description: 'Public description', summary: 'Public summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['privacy-lifecycle'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.startsWith('**Planning**'); });
  let thread = await ctx.hub.thread('privacy-lifecycle');
  thread.round.work = 'fix';
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body?.startsWith('**Building**'); });
  thread = await ctx.hub.thread('privacy-lifecycle');
  thread.cards.push({ id: 'done', kind: 'done', title: 'PRIVATE_DONE_MARKER', can_do: ['PRIVATE_CAN_DO_MARKER'], pr_url: url });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).told.ready.includes(url); });
  thread = await ctx.hub.thread('privacy-lifecycle');
  thread.cards.push({ id: 'merged', kind: 'merged', title: 'PRIVATE_MERGED_MARKER', pr_url: url });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); const value = await run(); return value.finished && value.status.body?.startsWith('**Merged**') && value.told.merged; });
  await until(async () => !(await owner.store.get(item.key)).updates.outbox.length);
  const writes = ['CreateIssue', 'UpdateIssue', 'CreateComment', 'UpdateComment'].flatMap(op => ctx.fake.requests(op));
  assert.ok(writes.length >= 4);
  assert.doesNotMatch(JSON.stringify(writes.map(row => row.body.variables)), /PRIVATE_(THREAD|STUB|ROUND|CARD|TEXT|DONE|CAN_DO|MERGED)_MARKER/);
});

test('an earlier run interrupted by an outage finishes after the next round starts', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { until, boardRoute, project } = require('./helpers/linear-board');
  const url = 'https://github.com/o/r/pull/1';
  await liveThread(ctx, 'outage-earlier', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'outage-earlier', issue: 'first' });
  await postIssue(ctx, 'outage-earlier', { summary: 'Public summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await entry()).updates.runs['outage-earlier'][1].status.comment_id); });
  ctx.fake.outage(true);
  let thread = await ctx.hub.thread('outage-earlier');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: url }, { id: 'merged', kind: 'merged', pr_url: url });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await entry()).changes.first?.sending?.wishes.finish); });
  thread = await ctx.hub.thread('outage-earlier');
  thread.rounds = [{ n: 1, prs: [{ pr_url: url }] }];
  thread.round = { n: 2, work: 'fix', started_at: '2026-02-01T00:00:00Z' };
  await ctx.hub.save(thread);
  await ctx.hub.linearUpdates.tick();
  assert.equal((await entry()).updates.runs['outage-earlier'][1].finished, null);
  ctx.fake.outage(false); ctx.advance(300000);
  await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); const prior = (await entry()).updates.runs['outage-earlier'][1]; return prior.finished?.state_id === 'done-a' && prior.status.body?.startsWith('**Merged**') && prior.told.merged; });
  assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'done-a');
  assert.equal(ctx.fake.data.comments.filter(row => row.issueId === 'first' && row.body.startsWith('**Merged**')).length, 1);
});

test('two runs sharing an issue keep independent key moment slots', () => {
  const { emptyEntry } = require('../app/linear-board/store');
  const { reserve } = require('../app/linear-updates/outbox');
  const entry = emptyEntry({ machine: 'hub', path: '/project' });
  entry.issues.first = { record: { id: 'first' } };
  const request = { op: 'createComment', input: { body: 'Moment' } };
  const first = reserve(entry, { thread: 'thread', round: 1 }, 'moment', 'first', request);
  const second = reserve(entry, { thread: 'thread', round: 2 }, 'moment', 'first', request);
  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first.key, second.key);
  assert.equal(entry.updates.outbox.length, 2);
});

test('a refused finish marks only the run that requested it', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  const changes = require('../app/linear-board/changes');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    const first = emptyRun(), second = emptyRun();
    first.issue_id = second.issue_id = 'first';
    draft.updates.runs.shared = { 1: first, 2: second };
    delete draft.placements.first;
    changes.finish(draft, 'first', 'completed', { run: { thread: 'shared', round: 1 } });
  });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await changes.handOver(owner, item, 'first');
  await until(async () => (await owner.store.get(item.key)).updates.runs.shared[1].finish_refused);
  assert.equal((await owner.store.get(item.key)).updates.runs.shared[2].finish_refused, undefined);
});

test('the first full pass after a hub restart examines a settled run', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'first-after-restart', { round: { n: 1, work: 'fix' } });
  await postIssue(ctx, 'first-after-restart', { title: 'Public', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['first-after-restart'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  const thread = await ctx.hub.thread('first-after-restart');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); const entry = await owner.store.get(item.key); const value = entry.updates.runs['first-after-restart'][1]; return value.finished && value.told.merged && value.status.body?.startsWith('**Merged**') && !entry.updates.outbox.length; });
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  const views = require('../app/views'), status = views.currentStatus;
  let calls = 0;
  views.currentStatus = async (...args) => { calls++; return status(...args); };
  try {
    await restarted.linearUpdates.tick();
    assert.equal(calls, 1);
    calls = 0;
    await restarted.linearUpdates.tick();
    assert.equal(calls, 0);
  } finally { views.currentStatus = status; }
});

test('unfinished earlier runs and waiting rows prevent skipping a finished run', async t => {
  const { ctx } = await enabled(t);
  const { emptyEntry } = require('../app/linear-board/store');
  const entry = emptyEntry({ machine: 'hub', path: '/project' });
  const current = emptyRun();
  current.issue_id = 'current'; current.finished = { state_id: 'done-a' }; current.told.merged = true; current.status.body = '**Merged**';
  entry.updates.runs.thread = { 2: current };
  entry.links.thread = { issue_id: 'current', round: 2 };
  const thread = { id: 'thread', round: { n: 2 }, cards: [
    { id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', at: '2026-01-01T00:00:01Z' },
    { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1', at: '2026-01-01T00:00:02Z' }
  ] };
  assert.equal(ctx.hub.linearUpdates.settled(entry, thread), true);
  const prior = emptyRun(); prior.issue_id = 'earlier';
  entry.updates.runs.thread[1] = prior;
  assert.equal(ctx.hub.linearUpdates.settled(entry, thread), false);
  prior.finished = { state_id: 'done-a' }; prior.told.merged = true; prior.status.body = '**Merged**';
  assert.equal(ctx.hub.linearUpdates.settled(entry, thread), true);
  entry.updates.outbox.push({ owner: { thread: 'thread', round: 1 } });
  assert.equal(ctx.hub.linearUpdates.settled(entry, thread), false);
});

test('a user can retry a refused finish', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until, boardRoute, project } = require('./helpers/linear-board');
  await liveThread(ctx, 'finish-retry', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'finish-retry', issue: 'first' });
  await postIssue(ctx, 'finish-retry', { summary: 'Public' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['finish-retry'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  const thread = await ctx.hub.thread('finish-retry');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).problems.first?.some(problem => problem.field === 'finish'); });
  await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'finish' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).finished?.state_id === 'done-a'; });
  assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'done-a');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
});

test('an edited confirmed package stays Building while a never confirmed package is Planning', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'edited-package', { package: { rev: 2, confirmed_rev: 1,
    items: [{ id: 'a', needs: [], thread: 'started-part' }] } });
  await postIssue(ctx, 'edited-package', { title: 'Package', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['edited-package'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run())?.status.comment_id); });
  assert.match((await run()).status.body, /^\*\*Building\*\*/);
  const thread = await ctx.hub.thread('edited-package');
  thread.package.confirmed_rev = null;
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.startsWith('**Planning**'); });
});

test('package status omits the parts count until it has items', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'empty-package', { package: { rev: 0, confirmed_rev: null, items: [] } });
  await postIssue(ctx, 'empty-package', { title: 'Package', summary: 'Summary' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['empty-package'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run())?.status.comment_id); });
  assert.doesNotMatch((await run()).status.body, /parts merged/);
  const thread = await ctx.hub.thread('empty-package');
  thread.package.items.push({ id: 'a', needs: [] });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).status.body.includes('0 of 1 parts merged'); });
});

test('handoff drops comments that were never handed to the write queue', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'away-queued', { cards: [{ kind: 'progress', stage: 'build', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'away-queued', { title: 'Public', summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs['away-queued'][1].status.comment_id; });
  await until(async () => !(await entry()).updates.outbox.length);
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] });
  await postIssue(ctx, 'away-queued', { blocked: 'Waiting' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.outbox.some(row => row.slot === 'moment' && !row.handed); });
  await ctx.hub.withThread('away-queued', () => ctx.hub.updateThread('away-queued', thread => { thread.handed_off = { at: '2026-01-01' }; }));
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return !(await entry()).updates.outbox.length; });
  assert.equal(ctx.fake.data.comments.some(row => row.body.includes('The work is blocked.')), false);
});

test('handoff drops never-handed comments when their thread no longer exists', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'missing-row-issue', {});
  await postIssue(ctx, 'missing-row-issue', { title: 'Public', summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).issues.first; });
  await owner.store.change(item.key, draft => {
    draft.updates.outbox.push({ key: 'updates:missing-owner', owner: { thread: 'gone-thread', round: 1 },
      slot: 'moment', issue_id: 'first', request: { op: 'createComment', body: 'Never send this.' }, handed: false });
  });
  const sent = ctx.fake.data.comments.length;
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.outbox.some(row => row.key === 'updates:missing-owner'), false);
  assert.equal(ctx.fake.data.comments.length, sent);
});

test('clearing a blocker while signed out removes its unsent status edit', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { until } = require('./helpers/linear-board');
  await liveThread(ctx, 'cleared-status', { cards: [{ kind: 'progress', stage: 'build', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' }] });
  await postIssue(ctx, 'cleared-status', { title: 'Public', summary: 'Summary' });
  const entry = () => owner.store.get(item.key);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs['cleared-status'][1].status.comment_id; });
  await until(async () => !(await entry()).updates.outbox.length);
  const edits = ctx.fake.requests('UpdateComment').length;
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] });
  await postIssue(ctx, 'cleared-status', { blocked: 'Waiting' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.outbox.some(row => row.slot === 'status' && !row.handed); });
  await postIssue(ctx, 'cleared-status', { blocked: null });
  await ctx.hub.linearUpdates.tick();
  assert.equal((await entry()).updates.outbox.some(row => row.slot === 'status'), false);
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return !(await entry()).updates.outbox.length; });
  assert.equal(ctx.fake.requests('UpdateComment').length, edits);
});

test('reopening cancels a waiting finish or reverses one already sending', async t => {
  const { until, boardRoute, project } = require('./helpers/linear-board');
  const changes = require('../app/linear-board/changes');
  assert.equal(typeof changes.cancelWaitingFinish, 'function');
  for (const waiting of [true, false]) await t.test(waiting ? 'waiting' : 'sending', async t => {
    const { ctx, owner, item } = await enabled(t);
    const id = waiting ? 'waiting-finish' : 'sending-finish';
    const progress = { id: 'build', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:01Z' };
    await liveThread(ctx, id, { cards: [progress] });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
    await postIssue(ctx, id, { summary: 'Summary' });
    const entry = () => owner.store.get(item.key);
    await until(async () => { await ctx.hub.linearUpdates.tick(); return (await entry()).updates.runs[id][1].status.comment_id; });
    await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] });
    if (waiting) await owner.store.change(item.key, draft => {
      changes.wish(draft, 'first', { owner: null }, { assignee_id: 'person', state_id: 'open-a', label_ids: [] }, null);
      changes.promote(draft, 'first');
    });
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
      thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', at: '2026-01-01T00:00:02Z' });
      const completion = require('../app/completion-merges');
      completion.record(thread, completion.canonical(thread), [{ pr_url: 'https://github.com/o/r/pull/1', head: 'abc', state: 'MERGED' }]);
    }));
    await until(async () => { await ctx.hub.linearUpdates.tick(); const c = (await entry()).changes.first; return waiting ? c?.waiting?.wishes.finish : c?.sending?.wishes.finish; });
    await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
      thread.cards.push({ ...progress, id: 'reopen', at: '2026-01-01T00:00:03Z' });
    }));
    await ctx.hub.linearUpdates.tick();
    if (waiting) assert.equal((await entry()).changes.first.waiting?.wishes.finish, undefined);
    const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
    const response = await fetch(start.url, { redirect: 'manual' });
    const redirect = new URL(response.headers.get('location'));
    await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
    await until(async () => { await ctx.hub.linear.tick(); await ctx.hub.linearUpdates.tick(); return !(await entry()).changes.first?.sending && !(await entry()).updates.outbox.length; });
    assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'open-a');
    assert.match((await entry()).updates.runs[id][1].status.body, /^\*\*Building\*\*/);
  });
});

test('ordinary completed post-verification keeps the done stage', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project, until } = require('./helpers/linear-board');
  const cards = [
    { id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', at: '2026-01-01T00:00:01Z' },
    { id: 'verify', kind: 'post_verify', state: 'finished', head: 'def', at: '2026-01-01T00:00:02Z' }
  ];
  await liveThread(ctx, 'ordinary-stage', { cards });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'ordinary-stage', issue: 'first' });
  await postIssue(ctx, 'ordinary-stage', { summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['ordinary-stage'][1].status.comment_id; });
  assert.match((await owner.store.get(item.key)).updates.runs['ordinary-stage'][1].status.body, /^\*\*Pull request ready\*\*/);
  const member = { ...(await ctx.hub.threadSnapshot('ordinary-stage')), package_of: 'coordinator' };
  assert.equal(require('../app/linear-updates').runStep(member, 1, null, {}).step, 'Building');
});

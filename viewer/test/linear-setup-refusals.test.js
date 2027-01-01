'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const boards = require('../app/boards');
const { refusal } = require('../app/linear-setup/runner-state');
const { setup, idea, project, key, job, start, propose, drive } = require('./helpers/linear-setup');
const proposal = item => ({ item, action: 'create', team: 'team-a', title: `Title ${item}`, description: 'Details' });

async function resume(ctx) {
  const current = await job(ctx);
  await ctx.hub.linearSetup.resume({ ...project, id: current.id, rev: current.rev });
}

test('refused label lookup stops setup and resume creates label and issue once', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'lookup-label');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Lookup label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'lookup-label', group: group.id }] });
  ctx.fake.fail('Labels', { code: 'FORBIDDEN', times: 100 });
  await propose(ctx, [proposal('lookup-label')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const text = 'Linear refused the label. Ask a workspace admin or Alpha team owner to create Lookup label, or give you permission to create labels for Alpha.';
  assert.equal(stopped.labels[0].result.status, 'refused');
  assert.equal(stopped.labels[0].result.kind, 'not-allowed');
  assert.equal(stopped.reason, `${text} Then resume.`);
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  ctx.fake.fail('Labels', { times: 0 });
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(ctx.fake.data.labels.filter(row => row.name === 'Lookup label').length, 1);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, [finished.labels[0].id]);
});

test('refused reserved issue lookup stops and resume retains its id', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'lookup-issue');
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 100, match: vars => /^[0-9a-f]{8}-/.test(vars.filter?.id?.in?.[0] || '') });
  await propose(ctx, [proposal('lookup-issue')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const row = stopped.rows[0];
  assert.ok(row.issue_id);
  assert.equal(row.result.kind, 'not-allowed');
  assert.equal(stopped.reason, "Linear refused Title lookup-issue. Ask a workspace admin to give you permission to create issues. If Workspace is on Linear's free plan, it may also have reached its limit of 250 active issues. Then resume.");
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  ctx.fake.fail('Issues', { times: 0 });
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].issue_id, row.issue_id);
  assert.equal(finished.rows[0].attempt, row.attempt + 1);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(ctx.fake.data.issues.filter(issue => issue.id === row.issue_id).length, 1);
});

test('refused link lookup names the issue and resume links it', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'lookup-link');
  const saved = await start(ctx);
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'lookup-link', action: 'link', issue: 'first', reason: 'Reviewed' }] });
  const current = await job(ctx);
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 100, match: vars => vars.filter?.id?.in?.includes('first') });
  await ctx.hub.linearSetup.approve({ ...project, id: saved.id, rev: current.rev });
  const stopped = await drive(ctx, value => value.state === 'stopped');
  assert.equal(stopped.rows[0].result.kind, 'not-allowed');
  assert.equal(stopped.reason, 'Linear would not open ABC-first. Ask a workspace admin to give you access to it. Then resume.');
  ctx.fake.fail('Issues', { times: 0 });
  await resume(ctx);
  const finished = await drive(ctx, value => value.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal((await ctx.hub.linearBoard.store.get(await key(ctx))).links['lookup-link'].issue_id, 'first');
});

test('a refused issue lookup on a row that creates nothing names its item', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'dropped');
  const saved = await start(ctx);
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'dropped', action: 'drop', reason: 'Reviewed' }] });
  const context = await ctx.hub.linearSetup.context(project);
  await refusal(ctx.hub.linearSetup, await key(ctx), await job(ctx), 'row', 0, 'not-allowed', context);
  assert.equal((await job(ctx)).reason, 'Linear would not open the issue for dropped. Ask a workspace admin to give you access to it. Then resume.');
});

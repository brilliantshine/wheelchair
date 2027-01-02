'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const crypto = require('node:crypto');
const { LinearError } = require('../app/linear/client');
const { startFakeLinear } = require('./helpers/linear');
const { runDir } = require('../../test-support/run-dir');
const { AGENT_LINE } = require('../app/linear/writes');
const { seedWorkspace, startService } = require('./helpers/linear-service');
const PROJECT = JSON.stringify(['hub', '/project']);
async function setup(t, initialTime = 1800000000000) {
  let time = initialTime;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-writes-'));
  const fake = await startFakeLinear({ now });
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const hub = { stateDir: dir, now, state: new State(dir, now), revisions: 0, bumpSettingsRevision() { this.revisions++; } };
  const machine = { name: 'hub' };
  hub.state.machines = async () => ({ hub: machine });
  hub.state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const fakeWorkspace = { id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: 'invented-client', person: { id: 'person', name: 'Person' }, grant: () => fake.grant() };
  await seedWorkspace(hub, fakeWorkspace);
  const create = async () => startService(hub, fake, { loopback: 'http://127.0.0.1:4567' });
  let linear = await create();
  await linear.projects.move({ machine: 'hub', path: '/project' }, { from: null, to: 'workspace', waiting: 0 });
  t.after(async () => {
    await linear.close();
    await fake.close();
  });
  return { dir, fake, hub, get linear() { return linear; }, get workspace() { return linear.items.get('workspace'); }, advance(ms) { time += ms; }, async restart() { await linear.close(); linear = await create(); }, async tick() { linear.tick(); await Promise.all([...linear.items.values()].map(w => w.ticking)); } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('condition did not become true');
}
async function held(hold) { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('request was not held')), 2000); timer.unref(); })]); }
async function settled(ctx, key) { return until(() => { const result = ctx.workspace.writes.get(PROJECT, key); return result?.status === 'settled' && result; }); }
async function savedWrites(ctx) { return JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), 'utf8')); }
const queuedEntry = (ctx, key) => ctx.workspace.writes.entries.find(entry => entry.key === key);
const issue = (key, input = {}) => ({ key, op: 'createIssue', input: { team_id: 'team', title: 'Title', ...input } });
const line = text => `${text}\n\n${AGENT_LINE}`;
test('guarded updates send only when expected values hold and report conflicts with records', async t => {
  const ctx = await setup(t);
  const writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('guard-base', { assignee_id: 'old', state_id: 's1', label_ids: ['a', 'outside'] }));
  await settled(ctx, 'guard-base');
  const request = (key, input, expect) => ({ key, op: 'updateIssue', issueId: target.id, input, expect });
  await writes.add(PROJECT, request('guard-send', { assignee_id: 'new' }, { assignee_id: 'old' }));
  assert.equal((await settled(ctx, 'guard-send')).record.assignee_id, 'new');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  for (const [key, input, expect] of [
    ['owner-conflict', { assignee_id: 'next' }, { assignee_id: 'old' }],
    ['state-conflict', { state_id: null }, { state_id: null }],
    ['label-conflict', { add_label_ids: ['b'] }, { labels: { among: ['a', 'b'], present: [] } }]
  ]) {
    await writes.add(PROJECT, request(key, input, expect));
    const result = await settled(ctx, key);
    assert.equal(result.kind, 'conflict');
    assert.equal(result.record.id, target.id);
  }
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  await writes.add(PROJECT, request('already', { assignee_id: 'new' }, { assignee_id: 'old' }));
  assert.equal((await settled(ctx, 'already')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  ctx.fake.data.issues[0].labelIds.push('b');
  await writes.add(PROJECT, request('extra', { add_label_ids: ['b'] }, { labels: { among: ['a', 'b'], present: [] } }));
  assert.equal((await settled(ctx, 'extra')).kind, 'conflict');
  await writes.add(PROJECT, request('outside', { add_label_ids: ['b'] }, { labels: { among: ['a', 'b'], present: ['a'] } }));
  assert.equal((await settled(ctx, 'outside')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});
test('guarded writes reconcile lost replies and ignore unrelated edits', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('guard-lost-base', { assignee_id: 'old' }));
  await settled(ctx, 'guard-lost-base');
  const hold = ctx.fake.hold('Issues');
  await ctx.workspace.writes.add(PROJECT, { key: 'guard-lost', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'new' }, expect: { assignee_id: 'old' } });
  await held(hold);
  const originalUpdatedAt = ctx.fake.data.issues[0].updatedAt;
  ctx.fake.data.issues[0].title = 'Unrelated edit';
  ctx.fake.data.issues[0].updatedAt = new Date(ctx.hub.now() + 1000).toISOString();
  assert.notEqual(ctx.fake.data.issues[0].updatedAt, originalUpdatedAt);
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  hold.release();
  await until(() => ctx.workspace.writes.get(PROJECT, 'guard-lost')?.status === 'uncertain');
  ctx.advance(5000);
  await ctx.tick();
  assert.equal((await settled(ctx, 'guard-lost')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});
test('owner admission and user authored issue text', async t => {
  const ctx = await setup(t);
  const writes = ctx.workspace.writes;
  await assert.rejects(writes.add(PROJECT, { ...issue('wrong-owner'), owner: { workspace_id: 'workspace', person_id: 'other' } }), e => e.kind === 'workspace-changed');
  assert.equal(writes.entries.length, 0);
  await assert.rejects(writes.add(PROJECT, { ...issue('wrong-workspace'), owner: { workspace_id: 'other', person_id: 'person' } }), e => e.kind === 'workspace-changed');
  await writes.add(PROJECT, { ...issue('user-text', { description: 'Plain text' }), by_user: true });
  assert.equal((await settled(ctx, 'user-text')).record.description, 'Plain text');
  await writes.add(PROJECT, issue('agent-text', { description: 'Text' }));
  assert.equal((await settled(ctx, 'agent-text')).record.description, line('Text'));
  await assert.rejects(writes.add(PROJECT, { ...issue('user-text'), owner: { workspace_id: 'workspace', person_id: 'other' } }), e => e.kind === 'workspace-changed');
  for (const extra of [{ owner: {} }, { by_user: false }, { expect: {} }]) {
    await assert.rejects(writes.add(PROJECT, { ...issue('invalid-extra'), ...extra }), e => e.kind === 'invalid');
  }
});
test('conflict record survives restart before delivery', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('conflict-base', { assignee_id: 'other' }));
  await settled(ctx, 'conflict-base');
  await ctx.workspace.writes.add(PROJECT, { key: 'board:conflict', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'me' }, expect: { assignee_id: null } });
  assert.equal((await settled(ctx, 'board:conflict')).record.assignee_id, 'other');
  await ctx.restart();
  assert.equal(ctx.workspace.writes.get(PROJECT, 'board:conflict').record.assignee_id, 'other');
  const results = [];
  ctx.linear.onSettled('board:', result => { results.push(result); });
  await until(() => results.length);
  assert.equal(results[0].record.assignee_id, 'other');
  await until(() => queuedEntry(ctx, 'board:conflict')?.delivered);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'board:conflict').record, undefined);
  assert.equal((await savedWrites(ctx)).entries.find(entry => entry.key === 'board:conflict').record, undefined);
});
test('guard runs again after restart from waiting and sending', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('restart-guard-base', { assignee_id: 'old' }));
  await settled(ctx, 'restart-guard-base');
  const writes = ctx.workspace.writes;
  writes.signin.record.ended = { reason: 'test' };
  await writes.add(PROJECT, { key: 'restart-waiting', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'me' }, expect: { assignee_id: 'old' } });
  writes.signin.record.ended = null;
  const entry = queuedEntry(ctx, 'restart-waiting');
  entry.status = 'sending';
  await writes.save();
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  await ctx.restart();
  const result = await settled(ctx, 'restart-waiting');
  assert.equal(result.kind, 'conflict');
  assert.equal(result.record.assignee_id, 'other');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});
test('renewing sign-in during a guarded send reads again before retrying', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('renew-base', { assignee_id: 'old' }));
  await settled(ctx, 'renew-base');
  const hold = ctx.fake.hold('refresh');
  ctx.fake.fail('UpdateIssue', { status: 401, body: {} });
  await ctx.workspace.writes.add(PROJECT, { key: 'renew-guard', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'me' }, expect: { assignee_id: 'old' } });
  await held(hold);
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  hold.release();
  const result = await settled(ctx, 'renew-guard');
  assert.equal(result.kind, 'conflict');
  assert.equal(result.record.assignee_id, 'other');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});
test('owner is checked after waiting for admission queue', async t => {
  const ctx = await setup(t);
  const writes = ctx.workspace.writes;
  let release;
  const waiting = writes.exclusive(() => new Promise(resolve => { release = resolve; }));
  await until(() => release);
  const pending = writes.add(PROJECT, { ...issue('queued-owner'), owner: { workspace_id: 'workspace', person_id: 'person' } });
  writes.signin.record.person.id = 'other';
  release();
  await waiting;
  await assert.rejects(pending, e => e.kind === 'workspace-changed');
  assert.equal(writes.entries.length, 0);
});
test('unapplied uncertain send conflicts if owner changes before retry', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('unapplied-base', { assignee_id: 'old' }));
  await settled(ctx, 'unapplied-base');
  ctx.fake.fail('UpdateIssue', { status: 500, body: {} });
  await ctx.workspace.writes.add(PROJECT, { key: 'unapplied', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'me' }, expect: { assignee_id: 'old' } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'unapplied')?.status === 'uncertain');
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  ctx.advance(5000);
  await ctx.tick();
  const result = await settled(ctx, 'unapplied');
  assert.equal(result.kind, 'conflict');
  assert.equal(result.record.assignee_id, 'other');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});
test('guard reads waiting entries after restart', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('waiting-base', { state_id: 'old' }));
  await settled(ctx, 'waiting-base');
  const writes = ctx.workspace.writes;
  writes.signin.record.ended = { reason: 'test' };
  await writes.add(PROJECT, { key: 'waiting-restart', op: 'updateIssue', issueId: target.id, input: { state_id: 'new' }, expect: { state_id: 'old' } });
  writes.signin.record.ended = null;
  ctx.fake.data.issues[0].state = { id: 'other' };
  await ctx.restart();
  const result = await settled(ctx, 'waiting-restart');
  assert.equal(result.kind, 'conflict');
  assert.equal(result.record.state_id, 'other');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('guarded refusal settles after a second answered send', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('refusal-base', { assignee_id: 'old' }));
  await settled(ctx, 'refusal-base');
  ctx.fake.fail('UpdateIssue', { code: 'SURPRISE', times: 2 });
  await ctx.workspace.writes.add(PROJECT, { key: 'refusal', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'new' }, expect: { assignee_id: 'old' } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'refusal')?.status === 'uncertain');
  ctx.advance(5000);
  await ctx.tick();
  const refused = await until(() => {
    const pending = queuedEntry(ctx, 'refusal');
    return pending?.refusal === 'linear-error' && pending;
  });
  assert.equal(refused.retryAt - ctx.hub.now(), 10000);
  ctx.advance(10000);
  await ctx.tick();
  assert.equal((await settled(ctx, 'refusal')).kind, 'linear-error');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
});
test('repeated unauthorized guarded sends end sign-in after one renewal', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('unauthorized-base', { assignee_id: 'old' }));
  await settled(ctx, 'unauthorized-base');
  ctx.fake.fail('UpdateIssue', { status: 401, body: {}, times: 10 });
  await ctx.workspace.writes.add(PROJECT, { key: 'unauthorized', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'new' }, expect: { assignee_id: 'old' } });
  await until(() => ctx.workspace.signin.record.ended);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  assert.equal(ctx.fake.requests('refresh').length, 1);
});
test('an answered failure resets the guarded renewal limit', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('renew-again-base', { assignee_id: 'old' }));
  await settled(ctx, 'renew-again-base');
  const hold = ctx.fake.hold('refresh');
  ctx.fake.fail('UpdateIssue', { status: 401, body: {} });
  await ctx.workspace.writes.add(PROJECT, { key: 'renew-again', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'new' }, expect: { assignee_id: 'old' } });
  await held(hold);
  ctx.fake.fail('UpdateIssue', { status: 503, body: {} });
  hold.release();
  await until(() => queuedEntry(ctx, 'renew-again')?.status === 'uncertain');
  ctx.fake.fail('UpdateIssue', { status: 401, body: {} });
  ctx.advance(3600000);
  await ctx.tick();
  assert.equal((await settled(ctx, 'renew-again')).ok, true);
  assert.equal(ctx.fake.requests('refresh').length, 2);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 4);
  assert.equal(ctx.workspace.signin.record.ended, null);
});
test('label guards do not prevent already correct non-label updates', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('already-base', { assignee_id: 'me', label_ids: ['a'] }));
  await settled(ctx, 'already-base');
  await ctx.workspace.writes.add(PROJECT, { key: 'already-owner', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'me' }, expect: { labels: { among: ['a'], present: [] } } });
  assert.equal((await settled(ctx, 'already-owner')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});
test('label removals contribute to the intended set and guard inputs are validated', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('label-base', { label_ids: ['a', 'outside'] }));
  await settled(ctx, 'label-base');
  const request = { op: 'updateIssue', issueId: target.id, input: { remove_label_ids: ['a'], add_label_ids: ['b'] }, expect: { labels: { among: ['a', 'b'], present: ['a'] } } };
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.workspace.writes.add(PROJECT, { key: 'label-send', ...request });
  await until(() => ctx.workspace.writes.get(PROJECT, 'label-send')?.status === 'uncertain');
  ctx.advance(5000);
  await ctx.tick();
  const result = await settled(ctx, 'label-send');
  assert.equal(result.ok, true);
  assert.deepEqual(result.record.label_ids.sort(), ['b', 'outside']);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  for (const input of [{ add_label_ids: ['outside'] }, { remove_label_ids: ['outside'] }]) {
    await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'invalid-label', ...request, input }), e => e.kind === 'invalid');
  }
  await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'empty-expect', ...request, expect: {} }), e => e.kind === 'invalid');
});

test('guarded self-lookups do not establish independent success', async t => {
  const ctx = await setup(t);
  const target = await ctx.workspace.writes.add(PROJECT, issue('self-base', { assignee_id: 'old' }));
  await settled(ctx, 'self-base');
  ctx.fake.fail('UpdateIssue', { status: 503, times: 5 });
  await ctx.workspace.writes.add(PROJECT, { key: 'self', op: 'updateIssue', issueId: target.id, input: { assignee_id: 'new' }, expect: { assignee_id: 'old' } });
  await until(() => queuedEntry(ctx, 'self')?.status === 'uncertain');
  ctx.advance(86400000);
  await ctx.tick();
  await until(() => !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'self').status, 'uncertain');
  ctx.advance(5000);
  await ctx.workspace.reads.teams();
  ctx.advance(5000);
  await ctx.tick();
  assert.equal((await settled(ctx, 'self')).kind, 'linear-error');
});

test('caller-selected creation ids are checked and repeated hand-over stays idempotent', async t => {
  const ctx = await setup(t);
  const writes = ctx.workspace.writes;
  const id = require('node:crypto').randomUUID();
  const request = { ...issue('chosen-id'), id };
  assert.equal((await writes.add(PROJECT, request)).id, id);
  assert.equal((await writes.add(PROJECT, request)).id, id);
  assert.equal((await settled(ctx, request.key)).record.id, id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  await assert.rejects(writes.add(PROJECT, { ...issue('invalid-id'), id: 'invalid' }), { kind: 'invalid' });
  await assert.rejects(writes.add(PROJECT, { key: 'update-id', op: 'updateIssue', issueId: id, id, input: { title: 'Other' } }), { kind: 'invalid' });
});

test('guarded text edits preserve concurrent changes and compare admitted descriptions', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('text-base', { description: 'Original' }));
  await settled(ctx, target.key);
  const request = (key, input, expect) => ({ key, op: 'updateIssue', issueId: target.id, input, expect });
  await writes.add(PROJECT, request('title-send', { title: 'New title' }, { title: 'Title' }));
  assert.equal((await settled(ctx, 'title-send')).record.title, 'New title');
  await writes.add(PROJECT, request('title-conflict', { title: 'Another' }, { title: null }));
  assert.equal((await settled(ctx, 'title-conflict')).record.title, 'New title');
  assert.equal((await settled(ctx, 'title-conflict')).kind, 'conflict');
  writes.signin.record.ended = { reason: 'test' };
  await writes.add(PROJECT, request('description-wait', { description: 'Desired' }, { description: line('Original') }));
  assert.equal(queuedEntry(ctx, 'description-wait').input.description, line('Desired'));
  ctx.fake.data.issues[0].description = 'Edited in Linear';
  writes.signin.record.ended = null;
  await ctx.tick();
  const conflict = await settled(ctx, 'description-wait');
  assert.equal(conflict.kind, 'conflict');
  assert.equal(conflict.record.description, 'Edited in Linear');
  await writes.add(PROJECT, request('description-send', { description: 'Desired' }, { description: 'Edited in Linear' }));
  assert.equal((await settled(ctx, 'description-send')).record.description, line('Desired'));
  const count = ctx.fake.requests('UpdateIssue').length;
  await writes.add(PROJECT, request('description-already', { description: 'Desired' }, { description: null }));
  assert.equal((await settled(ctx, 'description-already')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, count);
  for (const expect of [{ title: 1 }, { description: false }]) {
    await assert.rejects(writes.add(PROJECT, request('bad-text', { title: 'X' }, expect)), { kind: 'invalid' });
  }
  await writes.add(PROJECT, request('empty-expect-text', { title: 'Last' }, { title: '' }));
  assert.equal((await settled(ctx, 'empty-expect-text')).kind, 'conflict');
});

const guardedComment = (key, issueId, id, guard = { claim_id: `claim-${key}`, source_id: 'src-1', revision: 'rev-1' }, input = {}) => ({
  key, op: 'createComment', issueId, id, guard, input: { body: 'Reply text', ...input }
});

test('guarded comment validation, exclusive admission, and exact replay across compaction', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('gc-base'));
  await settled(ctx, target.key);
  const id = crypto.randomUUID();
  const publicBase = { key: 'pub-comment', op: 'createComment', issueId: target.id, input: { body: 'Hi' } };
  await assert.rejects(writes.add(PROJECT, { ...publicBase, id }), { kind: 'invalid' });
  await assert.rejects(writes.add(PROJECT, { ...publicBase, guard: { claim_id: 'c', source_id: 's', revision: 'r' } }), { kind: 'invalid' });
  for (const bad of [
    guardedComment('bad-op', target.id, id),
    guardedComment('bad-id', target.id, 'not-a-uuid'),
    { ...guardedComment('no-guard', target.id, id), guard: undefined },
    guardedComment('empty-claim', target.id, id, { claim_id: '', source_id: 's', revision: 'r' }),
    guardedComment('extra-key', target.id, id, { claim_id: 'c', source_id: 's', revision: 'r', extra: 'x' }),
    guardedComment('missing-rev', target.id, id, { claim_id: 'c', source_id: 's' })
  ]) {
    const req = bad.key === 'bad-op' ? { ...bad, op: 'createIssue', issueId: undefined, input: { team_id: 'team', title: 'T' } } : bad;
    await assert.rejects(writes.addGuardedComment(PROJECT, req), { kind: 'invalid' }, bad.key);
  }
  await assert.rejects(writes.addGuardedComment(PROJECT, { ...guardedComment('with-expect', target.id, id), expect: { title: 'x' } }), { kind: 'invalid' });
  const req = guardedComment('gc-exact', target.id, id, { claim_id: 'claim-1', source_id: 'src-1', revision: 'rev-1' }, { body: 'Exact reply', parent_id: 'root-1' });
  writes.setCommentGuard(async () => () => true);
  assert.deepEqual(await writes.addGuardedComment(PROJECT, req), { key: 'gc-exact', id });
  assert.deepEqual(await writes.addGuardedComment(PROJECT, req), { key: 'gc-exact', id });
  await settled(ctx, 'gc-exact');
  let delivered = false;
  ctx.linear.onSettled('gc-exact', () => { delivered = true; });
  await until(() => delivered && queuedEntry(ctx, 'gc-exact')?.delivered);
  const receipt = (await savedWrites(ctx)).entries.find(e => e.key === 'gc-exact');
  assert.equal(Object.hasOwn(receipt, 'input'), false);
  assert.deepEqual(receipt.guard, req.guard);
  assert.equal(receipt.issueId, target.id);
  assert.equal(typeof receipt.payload_hash, 'string');
  await ctx.restart();
  assert.deepEqual(await ctx.workspace.writes.addGuardedComment(PROJECT, req), { key: 'gc-exact', id });
  for (const changed of [
    { ...req, id: crypto.randomUUID() },
    { ...req, issueId: 'other-issue' },
    { ...req, guard: { ...req.guard, claim_id: 'claim-2' } },
    { ...req, guard: { ...req.guard, source_id: 'src-2' } },
    { ...req, guard: { ...req.guard, revision: 'rev-2' } },
    { ...req, input: { ...req.input, body: 'Different reply' } },
    { ...req, input: { ...req.input, parent_id: 'root-2' } }
  ]) {
    await assert.rejects(ctx.workspace.writes.addGuardedComment(PROJECT, changed), { kind: 'invalid' });
  }
  await assert.rejects(ctx.workspace.writes.addGuardedComment(PROJECT, { ...req, key: 'other-key' }), { kind: 'invalid' });
  await assert.rejects(ctx.workspace.writes.addGuardedComment(PROJECT, { ...req, key: 'other-key', id: crypto.randomUUID() }), { kind: 'invalid' });
  await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'gc-exact', op: 'createComment', issueId: target.id, input: { body: 'Hi' } }), { kind: 'invalid' });
  await assert.rejects(ctx.workspace.writes.addGuardedComment(PROJECT, guardedComment('gc-base', target.id, crypto.randomUUID())), { kind: 'invalid' });
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('durable outgoing comment index persists atomically, seeds old entries, and outlives expiry', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('idx-base'));
  await settled(ctx, target.key);
  assert.equal(writes.hasOutgoingComment(target.id), false);
  const origQueued = ctx.hub.state.queued.bind(ctx.hub.state);
  const failedId = crypto.randomUUID();
  ctx.hub.state.queued = async () => { throw new Error('disk full'); };
  try {
    await assert.rejects(writes.addGuardedComment(PROJECT, guardedComment('idx-fail', target.id, failedId)), { kind: 'linear-error', sent: false });
  } finally { ctx.hub.state.queued = origQueued; }
  assert.equal(writes.hasOutgoingComment(failedId), false);
  writes.setCommentGuard(async () => () => true);
  const guardedId = crypto.randomUUID();
  await writes.addGuardedComment(PROJECT, guardedComment('idx-guarded', target.id, guardedId));
  const plain = await writes.add(PROJECT, { key: 'idx-plain', op: 'createComment', issueId: target.id, input: { body: 'Plain' } });
  await settled(ctx, 'idx-guarded'); await settled(ctx, 'idx-plain');
  assert.equal(writes.hasOutgoingComment(guardedId), true);
  assert.equal(writes.hasOutgoingComment(plain.id), true);
  assert.deepEqual((await savedWrites(ctx)).outgoingComments.sort(), [guardedId, plain.id].sort());
  const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json');
  const legacy = await savedWrites(ctx);
  delete legacy.outgoingComments;
  await fs.writeFile(file, JSON.stringify(legacy));
  await ctx.restart();
  assert.equal(ctx.workspace.writes.hasOutgoingComment(guardedId), true);
  assert.equal(ctx.workspace.writes.hasOutgoingComment(plain.id), true);
  assert.equal(ctx.workspace.writes.needsCompaction, true);
  ctx.advance(31 * 86400000);
  await ctx.tick();
  assert.equal(ctx.workspace.writes.entries.length, 0);
  assert.equal(ctx.workspace.writes.hasOutgoingComment(guardedId), true);
  assert.equal(ctx.workspace.writes.hasOutgoingComment(plain.id), true);
  assert.deepEqual((await savedWrites(ctx)).outgoingComments.sort(), [guardedId, plain.id].sort());
});

test('unregistered guard holds guarded comments without blocking unrelated issues or sending', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('unreg-base'));
  await settled(ctx, target.key);
  const id = crypto.randomUUID();
  await writes.addGuardedComment(PROJECT, guardedComment('unreg-reply', target.id, id));
  const unrelated = await writes.add(PROJECT, issue('unreg-other'));
  assert.equal((await settled(ctx, unrelated.key)).ok, true);
  assert.equal(writes.get(PROJECT, 'unreg-reply').status, 'waiting');
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
  let called = 0;
  writes.setCommentGuard(async entry => { called++; assert.equal(entry.id, id); return 'not-a-fn'; });
  await until(() => called === 1 && queuedEntry(ctx, 'unreg-reply')?.retryAt > ctx.hub.now());
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
  writes.setCommentGuard(async () => { called++; return () => true; });
  ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'unreg-reply')).ok, true);
  assert.equal(called, 2);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('guard refusals settle source deleted or edited without sending', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('refuse-base'));
  await settled(ctx, target.key);
  for (const [key, kind] of [['src-deleted', 'not-found'], ['src-edited', 'not-allowed'], ['src-invalid', 'invalid']]) {
    writes.setCommentGuard(async () => { throw new LinearError(kind); });
    await writes.addGuardedComment(PROJECT, guardedComment(key, target.id, crypto.randomUUID()));
    assert.equal((await settled(ctx, key)).kind, kind);
  }
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('local fence flip during client slot wait forces fresh guard without settling', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('fence-base'));
  await settled(ctx, target.key);
  for (const reason of ['account', 'link', 'notification']) {
    let calls = 0, current = true;
    writes.setCommentGuard(async () => {
      calls++;
      if (calls === 1) return () => current;
      throw new LinearError('not-allowed');
    });
    const hold = ctx.fake.hold('Viewer');
    const beforeViewers = ctx.fake.requests('Viewer').length;
    const busy = Array.from({ length: 4 }, () => ctx.workspace.reads.viewer());
    await held(hold);
    await until(() => ctx.fake.requests('Viewer').length === beforeViewers + 4);
    const id = crypto.randomUUID();
    await writes.addGuardedComment(PROJECT, guardedComment(`fence-${reason}`, target.id, id));
    await until(() => ctx.workspace.client.waiters.length === 1);
    current = false;
    hold.release();
    await Promise.all(busy);
    const result = await settled(ctx, `fence-${reason}`);
    assert.equal(result.kind, 'not-allowed', reason);
    assert.equal(calls, 2, reason);
  }
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('guard rate limit holds and retriable errors back off without sending or uncertainty', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('limit-base'));
  await settled(ctx, target.key);
  let calls = 0;
  writes.setCommentGuard(async () => {
    calls++;
    if (calls === 1) throw new LinearError('busy', { retry_at: ctx.hub.now() + 10000, sent: false });
    if (calls === 2) throw new LinearError('offline', { sent: false });
    return () => true;
  });
  await writes.addGuardedComment(PROJECT, guardedComment('guard-limit', target.id, crypto.randomUUID()));
  await until(() => calls === 1 && queuedEntry(ctx, 'guard-limit')?.retryAt === ctx.hub.now() + 10000);
  assert.equal(writes.get(PROJECT, 'guard-limit').status, 'waiting');
  ctx.advance(10000); await ctx.tick();
  await until(() => calls === 2 && queuedEntry(ctx, 'guard-limit')?.retryAt > ctx.hub.now());
  assert.equal(writes.get(PROJECT, 'guard-limit').status, 'waiting');
  ctx.advance(10000); await ctx.tick();
  assert.equal((await settled(ctx, 'guard-limit')).ok, true);
  assert.equal(calls, 3);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('renewed token returns guarded createComment to queue for a fresh guard decision', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('renew-gc-base'));
  await settled(ctx, target.key);
  let calls = 0;
  writes.setCommentGuard(async () => {
    calls++;
    if (calls === 2) throw new LinearError('not-allowed');
    return () => true;
  });
  ctx.fake.fail('CreateComment', { status: 401, body: {} });
  await writes.addGuardedComment(PROJECT, guardedComment('renew-gc-refused', target.id, crypto.randomUUID()));
  assert.equal((await settled(ctx, 'renew-gc-refused')).kind, 'not-allowed');
  assert.equal(calls, 2);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  assert.equal(ctx.fake.requests('refresh').length, 1);

  let okCalls = 0;
  writes.setCommentGuard(async () => { okCalls++; return () => true; });
  const id = crypto.randomUUID();
  ctx.fake.fail('CreateComment', { status: 401, body: {} });
  await writes.addGuardedComment(PROJECT, guardedComment('renew-gc-ok', target.id, id));
  const result = await settled(ctx, 'renew-gc-ok');
  assert.equal(result.ok, true);
  assert.equal(result.id, id);
  assert.equal(okCalls, 2);
  assert.deepEqual(ctx.fake.requests('CreateComment').slice(1).map(r => r.body.variables.input.id), [id, id]);
});

test('restart and lost success reconcile via reserved id before calling guard again', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const target = await writes.add(PROJECT, issue('recon-gc-base'));
  await settled(ctx, target.key);
  writes.setCommentGuard(async () => () => true);
  const id = crypto.randomUUID();
  ctx.fake.dropReplyAfterApplying('CreateComment');
  await writes.addGuardedComment(PROJECT, guardedComment('recon-gc-lost', target.id, id));
  await until(() => writes.get(PROJECT, 'recon-gc-lost')?.status === 'uncertain');
  await ctx.restart();
  let guardCalledAfterRestart = false;
  ctx.workspace.writes.setCommentGuard(async () => { guardCalledAfterRestart = true; throw new LinearError('not-allowed'); });
  ctx.advance(5000); await ctx.tick();
  const result = await settled(ctx, 'recon-gc-lost');
  assert.equal(result.ok, true);
  assert.equal(result.id, id);
  assert.equal(guardCalledAfterRestart, false);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  assert.deepEqual(ctx.fake.data.comments.filter(c => c.id === id).map(c => c.id), [id]);

  const unappliedId = crypto.randomUUID();
  ctx.workspace.writes.setCommentGuard(async () => () => true);
  ctx.fake.fail('CreateComment', { status: 503, body: {} });
  await ctx.workspace.writes.addGuardedComment(PROJECT, guardedComment('recon-gc-unapplied', target.id, unappliedId));
  await until(() => ctx.workspace.writes.get(PROJECT, 'recon-gc-unapplied')?.status === 'uncertain');
  await ctx.restart();
  let resendGuardCalls = 0;
  ctx.workspace.writes.setCommentGuard(async () => { resendGuardCalls++; return () => true; });
  ctx.advance(5000); await ctx.tick();
  const unappliedResult = await settled(ctx, 'recon-gc-unapplied');
  assert.equal(unappliedResult.ok, true);
  assert.equal(unappliedResult.id, unappliedId);
  assert.equal(resendGuardCalls, 1);
  assert.deepEqual(ctx.fake.requests('CreateComment').slice(1).map(r => r.body.variables.input.id), [unappliedId, unappliedId]);
});

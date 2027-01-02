'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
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
  const machine = { name: 'hub' }; hub.state.machines = async () => ({ hub: machine }); hub.state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const fakeWorkspace = { id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: 'invented-client', person: { id: 'person', name: 'Person' }, grant: () => fake.grant() };
  await seedWorkspace(hub, fakeWorkspace);
  const create = async () => startService(hub, fake, { loopback: 'http://127.0.0.1:4567' });
  let linear = await create();
  await linear.projects.move({ machine: 'hub', path: '/project' }, { from: null, to: 'workspace', waiting: 0 });
  t.after(async () => { await linear.close(); await fake.close(); });
  return { dir, fake, hub, get linear() { return linear; }, get workspace() { return linear.items.get('workspace'); }, advance(ms) { time += ms; }, async restart() { await linear.close(); linear = await create(); }, async tick() { linear.tick(); await Promise.all([...linear.items.values()].map(w => w.ticking)); } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
async function held(hold) { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('request was not held')), 2000); timer.unref(); })]); }
async function settled(ctx, key) { return until(() => { const result = ctx.workspace.writes.get(PROJECT, key); return result?.status === 'settled' && result; }); }
async function savedWrites(ctx) { return JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), 'utf8')); }
const queuedEntry = (ctx, key) => ctx.workspace.writes.entries.find(entry => entry.key === key);
const issue = (key, input = {}) => ({ key, op: 'createIssue', input: { team_id: 'team', title: 'Title', ...input } });
const comment = (key, issueId, input = {}) => ({ key, op: 'createComment', issueId, input: { body: 'Comment', ...input } });
const line = text => `${text}\n\n${AGENT_LINE}`;

test('1 all operations add the agent line once and preserve omitted description', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  await ctx.linear.changed(); const revision = ctx.hub.revisions, hold = ctx.fake.hold('CreateIssue');
  const first = await writes.add(PROJECT, issue('create', { description: 'Description' })); await held(hold);
  assert(ctx.hub.revisions > revision); const waitingRevision = ctx.hub.revisions; hold.release();
  assert.equal((await settled(ctx, 'create')).record.description, line('Description'));
  await until(() => ctx.hub.revisions > waitingRevision);
  await writes.add(PROJECT, { key: 'update', op: 'updateIssue', issueId: first.id, input: { title: 'New' } });
  assert.equal((await settled(ctx, 'update')).record.description, line('Description'));
  const reply = await writes.add(PROJECT, comment('comment', first.id, { body: line('Already') }));
  const posted = await settled(ctx, 'comment'); assert.equal(posted.record.body, line('Already')); assert.equal(posted.record.author.id, 'person');
  await writes.add(PROJECT, { key: 'edit', op: 'updateComment', issueId: first.id, input: { comment_id: reply.id, body: 'Edited' } });
  assert.equal((await settled(ctx, 'edit')).record.body, line('Edited'));
  const noText = await writes.add(PROJECT, issue('no-text')); assert.equal((await settled(ctx, 'no-text')).record.description, null); assert(noText.id);
  for (const [key, description] of [['empty', ''], ['null', null], ['whitespace', ' \t\n']]) {
    await writes.add(PROJECT, { key, op: 'updateIssue', issueId: first.id, input: { description } });
    assert.equal((await settled(ctx, key)).record.description, description);
    await writes.add(PROJECT, issue(`create-${key}`, { description }));
    assert.equal((await settled(ctx, `create-${key}`)).record.description, description);
  }
  const before = await savedWrites(ctx);
  for (const body of ['', ' \t\n']) {
    await assert.rejects(writes.add(PROJECT, comment('blank', first.id, { body })), e => e instanceof LinearError && e.kind === 'invalid');
    await assert.rejects(writes.add(PROJECT, { key: 'blank-edit', op: 'updateComment', issueId: first.id, input: { comment_id: reply.id, body } }), e => e instanceof LinearError && e.kind === 'invalid');
  }
  assert.deepEqual(await savedWrites(ctx), before);
});

test('2 same key is shared across concurrent calls, settlement and restart, expires after 30 days', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue');
  const [one, two] = await Promise.all([ctx.workspace.writes.add(PROJECT, issue('same')), ctx.workspace.writes.add(PROJECT, issue('same', { title: 'Other' }))]);
  assert.deepEqual(one, two); await held(hold); hold.release(); await settled(ctx, 'same');
  assert.deepEqual(await ctx.workspace.writes.add(PROJECT, issue('same')), one);
  await ctx.restart(); assert.deepEqual(await ctx.workspace.writes.add(PROJECT, issue('same')), one);
  assert.deepEqual(await ctx.workspace.writes.add(PROJECT, { key: 'same', op: 'changed', input: null }), one);
  ctx.advance(30 * 86400000); const next = await ctx.workspace.writes.add(PROJECT, issue('same')); assert.notEqual(next.id, one.id);
});

test('3 UUID is saved before the request', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); const added = await ctx.workspace.writes.add(PROJECT, issue('uuid'));
  await held(hold); const saved = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), 'utf8'));
  assert.match(added.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(saved.entries[0].id, added.id); assert.equal(saved.entries[0].status, 'sending'); hold.release();
});

test('4 and 5 dropped create replies are reconciled using the original id', async t => {
  const ctx = await setup(t);
  ctx.fake.dropReplyAfterApplying('CreateIssue'); const first = await ctx.workspace.writes.add(PROJECT, issue('lost'));
  await until(() => ctx.workspace.writes.get(PROJECT, 'lost')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'lost')).id, first.id); assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  ctx.fake.dropReplyAfterApplying('CreateComment'); const second = await ctx.workspace.writes.add(PROJECT, comment('lost-comment', first.id));
  await until(() => ctx.workspace.writes.get(PROJECT, 'lost-comment')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'lost-comment')).id, second.id); assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('6 updates reconcile a lost reply and protect a teammate edit', async t => {
  const ctx = await setup(t); const target = await ctx.workspace.writes.add(PROJECT, issue('base')); await settled(ctx, 'base');
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.workspace.writes.add(PROJECT, { key: 'updated', op: 'updateIssue', issueId: target.id, input: { title: 'Changed', add_label_ids: ['a'] } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'updated')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'updated')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  const hold = ctx.fake.hold('UpdateIssue'); await ctx.workspace.writes.add(PROJECT, { key: 'conflict', op: 'updateIssue', issueId: target.id, input: { title: 'Mine' } }); await held(hold);
  ctx.fake.dropReplyAfterApplying('UpdateIssue'); hold.release(); await until(() => ctx.workspace.writes.get(PROJECT, 'conflict')?.status === 'uncertain');
  const row = ctx.fake.data.issues[0]; row.title = 'Teammate'; row.updatedAt = new Date(Date.parse(row.updatedAt) + 1000).toISOString();
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'conflict')).kind, 'conflict'); assert.equal(row.title, 'Teammate');
  const reply = await ctx.workspace.writes.add(PROJECT, comment('update-target', target.id)); await settled(ctx, 'update-target');
  ctx.fake.dropReplyAfterApplying('UpdateComment');
  await ctx.workspace.writes.add(PROJECT, { key: 'comment-update', op: 'updateComment', issueId: target.id, input: { comment_id: reply.id, body: 'Changed comment' } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'comment-update')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'comment-update')).record.body, line('Changed comment')); assert.equal(ctx.fake.requests('UpdateComment').length, 1);
});

test('8 and 9 issue order and failed create dependencies', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue');
  const parent = await ctx.workspace.writes.add(PROJECT, issue('parent')); await held(hold);
  const child = await ctx.workspace.writes.add(PROJECT, comment('child', parent.id));
  await ctx.workspace.writes.add(PROJECT, comment('reply', parent.id, { parent_id: child.id }));
  hold.release(); assert.equal((await settled(ctx, 'reply')).ok, true);
  assert.deepEqual(ctx.fake.requests('CreateComment').map(c => c.body.variables.input.id), [child.id, ctx.workspace.writes.get(PROJECT, 'reply').id]);
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' }); const failed = await ctx.workspace.writes.add(PROJECT, issue('bad'));
  const nested = await ctx.workspace.writes.add(PROJECT, comment('dependent', failed.id)); await ctx.workspace.writes.add(PROJECT, comment('dependent-reply', failed.id, { parent_id: nested.id }));
  assert.equal((await settled(ctx, 'bad')).kind, 'not-allowed'); assert.equal((await settled(ctx, 'dependent')).kind, 'parent-failed'); assert.equal((await settled(ctx, 'dependent-reply')).kind, 'parent-failed');
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await ctx.workspace.writes.add(PROJECT, { key: 'failed-update', op: 'updateIssue', issueId: parent.id, input: { title: 'Refused' } });
  await ctx.workspace.writes.add(PROJECT, comment('after-update', parent.id));
  assert.equal((await settled(ctx, 'failed-update')).kind, 'not-allowed'); assert.equal((await settled(ctx, 'after-update')).ok, true);
});

test('10 rate limit holds all posts until its retry time', async t => {
  const ctx = await setup(t); ctx.fake.limit({ retryAfter: 10 });
  await ctx.workspace.writes.add(PROJECT, issue('limited')); await until(() => ctx.workspace.writes.get(PROJECT, 'limited')?.status === 'waiting');
  await until(() => ctx.fake.requests('CreateIssue').length === 1); await ctx.workspace.writes.add(PROJECT, issue('other'));
  await ctx.tick(); assert.equal(ctx.fake.requests('CreateIssue').length, 1); assert.equal(ctx.fake.requests('Issues').length, 0);
  ctx.advance(10000); await ctx.tick(); assert.equal((await settled(ctx, 'other')).ok, true); assert.equal(ctx.fake.requests('Issues').length, 0);
});

test('12 permanent errors settle with their kind and invalid inputs save nothing', async t => {
  const ctx = await setup(t); await assert.rejects(ctx.workspace.writes.add(PROJECT, null), e => e.kind === 'invalid');
  await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('', {})), e => e.kind === 'invalid');
  await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'bad', op: 'unknown', input: {} }), e => e.kind === 'invalid');
  ctx.fake.fail('CreateIssue', { code: 'INPUT_ERROR' }); await ctx.workspace.writes.add(PROJECT, issue('invalid'));
  assert.equal((await settled(ctx, 'invalid')).kind, 'invalid');
});

test('13 ended accepts a post and signed out refuses it', async t => {
  const ctx = await setup(t); await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  await ctx.workspace.writes.add(PROJECT, issue('ended')); assert.equal(ctx.workspace.writes.get(PROJECT, 'ended').status, 'waiting');
  await ctx.workspace.signin.signout({ waiting: 1, projects: [PROJECT] }); await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('signedout')), e => e.kind === 'workspace-changed');
});

test('16 handlers retry until resolved without blocking another prefix', async t => {
  const ctx = await setup(t); let attempts = 0, other = 0;
  ctx.linear.onSettled('retry', async () => { attempts++; if (attempts === 1) throw new Error('injected'); });
  ctx.linear.onSettled('other', async () => { other++; });
  await ctx.workspace.writes.add(PROJECT, issue('retry')); await ctx.workspace.writes.add(PROJECT, issue('other'));
  await until(() => attempts >= 1 && other === 1); await ctx.tick(); await until(() => attempts >= 2);
  assert.equal((await settled(ctx, 'other')).ok, true);
});

test('17 close aborts a held request and no file is written after return', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); await ctx.workspace.writes.add(PROJECT, issue('held')); await held(hold);
  await ctx.linear.close(); const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'); const before = await fs.readFile(file, 'utf8'); hold.release();
  await until(() => ctx.fake.data.issues.length === 1); await until(() => !ctx.workspace.writes.sending); assert.equal(await fs.readFile(file, 'utf8'), before);
});

test('18 a failed save rejects add and sends nothing', async t => {
  const ctx = await setup(t); ctx.hub.state.queued = async () => { throw new Error('injected save failure at /private/example'); };
  await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('failed')), error => {
    assert(error instanceof LinearError);
    assert.equal(error.kind, 'linear-error');
    assert.equal(error.sent, false);
    assert.equal(error.message, 'Linear could not complete the request.');
    assert.equal(error.cause, undefined);
    return true;
  });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(ctx.workspace.writes.get(PROJECT, 'failed'), null);
  assert.deepEqual(ctx.workspace.writes.entries, []);
});

test('14 sign-out during token acquisition cannot deadlock or send after the fence', async t => {
  const ctx = await setup(t); const idle = ctx.workspace.writes.idle.bind(ctx.workspace.writes); ctx.workspace.writes.idle = () => idle(500);
  const original = ctx.workspace.reads.createIssue.bind(ctx.workspace.reads);
  let resume, arrived; const gate = new Promise(resolve => { resume = resolve; }); const ready = new Promise(resolve => { arrived = resolve; });
  ctx.workspace.reads.createIssue = async input => { arrived(); await gate; return original(input); };
  await ctx.workspace.writes.add(PROJECT, issue('race')); await held({ waitUntilHeld: ready });
  const signout = ctx.workspace.signin.signout({ waiting: 1, projects: [PROJECT] }); await until(() => ctx.workspace.signin.record?.signing_out); resume();
  let timer;
  try { await Promise.race([signout, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('sign-out deadlocked')), 250); })]); }
  finally { clearTimeout(timer); }
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(ctx.workspace.writes.get(PROJECT, 'race'), null);
});

test('11 repeated 5xx requires a successful call since the failure window began, including after restart', async t => {
  const ctx = await setup(t, 0); ctx.fake.fail('CreateIssue', { status: 503, times: 20 });
  await ctx.workspace.writes.add(PROJECT, issue('failing')); await until(() => ctx.workspace.writes.get(PROJECT, 'failing')?.status === 'uncertain');
  ctx.advance(5000); await ctx.workspace.reads.teams(); await ctx.restart();
  ctx.fake.fail('Issues', { status: 503, times: 2 }); ctx.advance(86400000); await ctx.tick();
  await until(() => ctx.fake.requests('Issues').length === 1 && !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'failing').status, 'uncertain');
  await ctx.workspace.reads.teams(); ctx.advance(10000); await ctx.tick();
  assert.equal((await settled(ctx, 'failing')).kind, 'linear-error');
  ctx.fake.fail('CreateIssue', { status: 503, times: 20 }); ctx.fake.fail('Issues', { status: 503, times: 20 });
  await ctx.workspace.writes.add(PROJECT, issue('outage')); await until(() => ctx.workspace.writes.get(PROJECT, 'outage')?.status === 'uncertain');
  const lookups = ctx.fake.requests('Issues').length;
  ctx.advance(86400000); await ctx.tick(); await until(() => ctx.fake.requests('Issues').length > lookups && !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'outage').status, 'uncertain');
});

test('15 other owners cannot see earlier entries, but results are delivered', async t => {
  const ctx = await setup(t); await ctx.workspace.writes.add(PROJECT, issue('original')); await settled(ctx, 'original');
  const original = ctx.workspace.writes.get(PROJECT, 'original').id; let delivered = 0;
  await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, person: { id: 'another', name: 'Another' } });
  ctx.linear.onSettled('original', () => { delivered++; }); await ctx.tick();
  assert.equal(ctx.workspace.writes.get(PROJECT, 'original'), null); assert.equal(delivered, 1);
  const second = await ctx.workspace.writes.add(PROJECT, issue('original')); assert.notEqual(second.id, original); await settled(ctx, 'original');
});

test('14 sign-out rejects added-after-count and keeps settled keys', async t => {
  const ctx = await setup(t); const done = await ctx.workspace.writes.add(PROJECT, issue('done')); await settled(ctx, 'done');
  const hold = ctx.fake.hold('CreateIssue'); await ctx.workspace.writes.add(PROJECT, issue('pending')); await held(hold);
  const idle = ctx.workspace.writes.idle.bind(ctx.workspace.writes); ctx.workspace.writes.idle = () => idle(500);
  try { await assert.rejects(ctx.workspace.signin.signout({ waiting: 0, projects: [PROJECT] }), e => e.status === 409 && e.waiting === 1); }
  catch (error) { hold.release(); throw error; }
  const signingOut = ctx.workspace.signin.signout({ waiting: 1, projects: [PROJECT] }); await until(() => ctx.workspace.signin.record?.signing_out);
  await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('too-late')), e => e.kind === 'workspace-changed');
  hold.release(); await signingOut;
  const saved = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), 'utf8'));
  assert(saved.entries.some(e => e.key === 'done' && e.id === done.id)); assert(!saved.entries.some(e => e.key === 'too-late'));
});

test('16 settled result redelivers after restart and unsubscribe stops delivery', async t => {
  const ctx = await setup(t); let attempts = 0;
  const unsubscribe = ctx.linear.onSettled('event', () => { attempts++; throw new Error('injected'); });
  await ctx.workspace.writes.add(PROJECT, issue('event')); await until(() => attempts >= 1); unsubscribe();
  await ctx.restart(); let received;
  ctx.linear.onSettled('event', result => { received = result; }); await until(() => received);
  assert.equal(received.ok, true); assert.equal(received.key, 'event');
});

test('18 unreadable storage reports ended before writing or renewing', async t => {
  const ctx = await setup(t); ctx.workspace.writes.unreadable = true;
  await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('unreadable')), e => e.kind === 'ended');
  await assert.rejects(ctx.workspace.signin.renew(), e => e.kind === 'ended');
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('14 sign-out does not deadlock if an in-flight write needs renewal', async t => {
  const ctx = await setup(t); const idle = ctx.workspace.writes.idle.bind(ctx.workspace.writes); ctx.workspace.writes.idle = () => idle(500);
  const hold = ctx.fake.hold('CreateIssue'); await ctx.workspace.writes.add(PROJECT, issue('auth-race')); await held(hold);
  ctx.fake.revokeAll(); const signout = ctx.workspace.signin.signout({ waiting: 1, projects: [PROJECT] }); await until(() => ctx.workspace.signin.record?.signing_out); hold.release();
  let timer;
  try { await Promise.race([signout, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('renewal deadlocked sign-out')), 250); })]); }
  finally { clearTimeout(timer); }
  assert.equal(ctx.workspace.writes.get(PROJECT, 'auth-race'), null);
});

test('4 and 5 lost before applying retries the original ids and refusal looks again', async t => {
  const ctx = await setup(t), reads = ctx.workspace.reads;
  const original = reads.createIssue.bind(reads); let once = true;
  reads.createIssue = async input => { if (once) { once = false; throw new LinearError('offline', { sent: true }); } return original(input); };
  const created = await ctx.workspace.writes.add(PROJECT, issue('before')); await until(() => ctx.workspace.writes.get(PROJECT, 'before')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'before')).id, created.id);
  assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.id, created.id);
  const originalComment = reads.createComment.bind(reads); once = true;
  reads.createComment = async input => { if (once) { once = false; throw new LinearError('offline', { sent: true }); } return originalComment(input); };
  const reply = await ctx.workspace.writes.add(PROJECT, comment('before-comment', created.id)); await until(() => ctx.workspace.writes.get(PROJECT, 'before-comment')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'before-comment')).id, reply.id);
  assert.equal(ctx.fake.requests('CreateComment')[0].body.variables.input.id, reply.id);
  ctx.fake.dropReplyAfterApplying('CreateIssue'); const duplicated = await ctx.workspace.writes.add(PROJECT, issue('refused'));
  await until(() => ctx.workspace.writes.get(PROJECT, 'refused')?.status === 'uncertain');
  const lookup = reads.issue.bind(reads); let miss = true;
  reads.issue = async id => { if (id === duplicated.id && miss) { miss = false; throw new LinearError('not-found'); } return lookup(id); };
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'refused')).ok, true);
  assert.equal(ctx.fake.data.issues.filter(row => row.id === duplicated.id).length, 1);
  ctx.fake.dropReplyAfterApplying('CreateComment'); const duplicatedComment = await ctx.workspace.writes.add(PROJECT, comment('refused-comment', created.id));
  await until(() => ctx.workspace.writes.get(PROJECT, 'refused-comment')?.status === 'uncertain');
  ctx.fake.data.comments.find(row => row.id === duplicatedComment.id).archivedAt = new Date(ctx.hub.now()).toISOString();
  const findComment = reads.comment.bind(reads); let missComment = true;
  reads.comment = async id => { if (id === duplicatedComment.id && missComment) { missComment = false; throw new LinearError('not-found'); } return findComment(id); };
  const beforeResend = ctx.fake.requests('CreateComment').length; ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'refused-comment')).ok, true); assert.equal(ctx.fake.requests('CreateComment').length, beforeResend + 1);
  assert.equal(ctx.fake.data.comments.filter(row => row.id === duplicatedComment.id).length, 1);
  let attempts = 0; reads.createIssue = async () => { attempts++; throw new LinearError('linear-error', { sent: true }); };
  const unrecognised = await ctx.workspace.writes.add(PROJECT, issue('unrecognised')); await until(() => ctx.workspace.writes.get(PROJECT, 'unrecognised')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); await until(() => attempts === 2);
  await until(() => ctx.workspace.writes.entries.find(e => e.key === 'unrecognised')?.refusal === 'linear-error');
  const findIssue = reads.issue.bind(reads); let failLookup = true;
  reads.issue = async id => { if (id === unrecognised.id && failLookup) { failLookup = false; throw new LinearError('linear-error', { sent: true }); } return findIssue(id); };
  ctx.advance(10000); await ctx.tick(); await until(() => ctx.workspace.writes.entries.find(e => e.key === 'unrecognised')?.retryAt === ctx.hub.now() + 20000);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'unrecognised').status, 'uncertain');
  ctx.advance(20000); await ctx.tick(); assert.equal((await settled(ctx, 'unrecognised')).kind, 'linear-error'); assert.equal(attempts, 2);
});

test('6 update resends unchanged targets and compares removed and set labels', async t => {
  const ctx = await setup(t); const created = await ctx.workspace.writes.add(PROJECT, issue('labels', { label_ids: ['a', 'b'] })); await settled(ctx, 'labels');
  const reads = ctx.workspace.reads, original = reads.updateIssue.bind(reads); let first = true;
  reads.updateIssue = async (...args) => { if (first) { first = false; throw new LinearError('offline', { sent: true }); } return original(...args); };
  await ctx.workspace.writes.add(PROJECT, { key: 'retry-update', op: 'updateIssue', issueId: created.id, input: { remove_label_ids: ['a'], add_label_ids: ['c'] } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'retry-update')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.deepEqual((await settled(ctx, 'retry-update')).record.label_ids.sort(), ['b', 'c']);
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.workspace.writes.add(PROJECT, { key: 'set-labels', op: 'updateIssue', issueId: created.id, input: { label_ids: ['c', 'c', 'z'] } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'set-labels')?.status === 'uncertain');
  ctx.fake.data.issues[0].labelIds = ['z', 'c'];
  ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'set-labels')).ok, true); assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.workspace.writes.add(PROJECT, { key: 'changed-labels', op: 'updateIssue', issueId: created.id, input: { remove_label_ids: ['c'], add_label_ids: ['x'] } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'changed-labels')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'changed-labels')).ok, true); assert.equal(ctx.fake.requests('UpdateIssue').length, 3);
});

test('8 a 5xx on one issue does not hold another issue', async t => {
  const ctx = await setup(t); ctx.fake.fail('CreateIssue', { status: 503 });
  await ctx.workspace.writes.add(PROJECT, issue('trouble')); await until(() => ctx.workspace.writes.get(PROJECT, 'trouble')?.status === 'uncertain');
  await ctx.workspace.writes.add(PROJECT, issue('independent')); assert.equal((await settled(ctx, 'independent')).ok, true);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'trouble').status, 'uncertain');
});

test('13 reconnecting the same owner sends a post accepted while ended', async t => {
  const ctx = await setup(t); await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  const added = await ctx.workspace.writes.add(PROJECT, issue('reconnect')); const pair = ctx.fake.grant();
  await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); assert.equal((await settled(ctx, 'reconnect')).id, added.id);
});

test('4 archived creates are found when the reply is lost', async t => {
  const ctx = await setup(t); ctx.fake.dropReplyAfterApplying('CreateIssue'); const item = await ctx.workspace.writes.add(PROJECT, issue('archived'));
  await until(() => ctx.workspace.writes.get(PROJECT, 'archived')?.status === 'uncertain'); ctx.fake.data.issues[0].archivedAt = new Date(ctx.hub.now()).toISOString();
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'archived')).id, item.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('10 offline uses saved exponential backoff and holds all issues across restart', async t => {
  const ctx = await setup(t);
  ctx.workspace.reads.createIssue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.workspace.writes.add(PROJECT, issue('offline')); await until(() => ctx.workspace.writes.entries[0].retryAt > 0);
  let entry = ctx.workspace.writes.entries[0]; assert.equal(entry.retryAt - ctx.hub.now(), 5000);
  ctx.advance(5000); await ctx.tick(); await until(() => ctx.workspace.writes.entries[0].backoff === 20000);
  entry = ctx.workspace.writes.entries[0]; assert.equal(entry.retryAt - ctx.hub.now(), 10000);
  await ctx.workspace.writes.add(PROJECT, issue('also-waiting')); await ctx.restart(); await ctx.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); ctx.advance(10000); await ctx.tick();
  assert.equal((await settled(ctx, 'also-waiting')).ok, true);
});

test('12 permanent refusals and a missing update settle with their respective kinds', async t => {
  const ctx = await setup(t);
  for (const [key, code, kind] of [['forbidden', 'FORBIDDEN', 'not-allowed'], ['missing', 'ENTITY_NOT_FOUND', 'not-found']]) {
    ctx.fake.fail('CreateIssue', { code }); await ctx.workspace.writes.add(PROJECT, issue(key)); assert.equal((await settled(ctx, key)).kind, kind);
  }
  await ctx.workspace.writes.add(PROJECT, { key: 'gone', op: 'updateIssue', issueId: 'missing-id', input: { title: 'No target' } });
  assert.equal((await settled(ctx, 'gone')).kind, 'not-found');
});

test('15 waiting entries stay private and unsent for a different owner', async t => {
  const ctx = await setup(t); await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  await ctx.workspace.writes.add(PROJECT, issue('private')); const pair = ctx.fake.grant();
  await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null, person: { id: 'other', name: 'Other' } });
  let called = false; ctx.linear.onSettled('private', () => { called = true; }); await ctx.tick();
  assert.equal(ctx.workspace.writes.get(PROJECT, 'private'), null); assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(called, false);
});

test('14 a cleared in-flight entry cannot reappear after sign-out', async t => {
  const ctx = await setup(t), original = ctx.workspace.reads.createIssue.bind(ctx.workspace.reads);
  let release, arrive; const gate = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
  ctx.workspace.reads.createIssue = async input => { const result = await original(input); arrive(); await gate; return result; };
  ctx.workspace.writes.idle = async () => {}; await ctx.workspace.writes.add(PROJECT, issue('late')); await held({ waitUntilHeld: arrived });
  await ctx.workspace.signin.signout({ waiting: 1, projects: [PROJECT] }); release(); await until(() => !ctx.workspace.writes.sending);
  const data = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), 'utf8'));
  assert.equal(data.entries.find(entry => entry.key === 'late').kind, 'workspace-changed'); assert.equal(ctx.fake.data.issues.length, 1);
});

test('18 unreadable storage fences an in-flight result and reconciles it later', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); const added = await ctx.workspace.writes.add(PROJECT, issue('unreadable-flight')); await held(hold);
  const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'), before = await fs.readFile(file, 'utf8');
  ctx.workspace.signin.unreadable = true; hold.release(); await until(() => !ctx.workspace.writes.sending);
  assert.equal(await fs.readFile(file, 'utf8'), before);
  ctx.workspace.signin.unreadable = false; await ctx.tick(); assert.equal((await settled(ctx, 'unreadable-flight')).id, added.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  let release, arrive, calls = 0; const gate = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
  ctx.linear.onSettled('unreadable-flight', async () => { calls++; arrive(); if (calls === 1) await gate; });
  await held({ waitUntilHeld: arrived }); const settledFile = await fs.readFile(file, 'utf8'); ctx.workspace.signin.unreadable = true; release();
  await until(() => ctx.workspace.writes.delivering.size === 0); assert.notEqual(await fs.readFile(file, 'utf8'), settledFile);
  ctx.workspace.signin.unreadable = false; await ctx.tick(); assert.equal(calls, 1);
});

test('17 close fences new posts immediately while shutdown waits', async t => {
  const ctx = await setup(t), close = ctx.workspace.signin.close.bind(ctx.workspace.signin);
  let arrive, release; const entered = new Promise(resolve => { arrive = resolve; }), gate = new Promise(resolve => { release = resolve; });
  ctx.workspace.signin.close = async () => { arrive(); await gate; await close(); };
  const closing = ctx.linear.close(); await held({ waitUntilHeld: entered });
  try { await assert.rejects(ctx.workspace.writes.add(PROJECT, issue('late-close')), e => e.kind === 'signed-out'); }
  finally { release(); await closing; }
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('4 a refused reconciliation lookup cannot settle a lost create or spin after a refused resend', async t => {
  const ctx = await setup(t);
  ctx.fake.dropReplyAfterApplying('CreateIssue');
  const item = await ctx.workspace.writes.add(PROJECT, issue('lost-refused'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.fake.fail('Issues', { code: 'FORBIDDEN' });
  ctx.advance(5000); await ctx.tick();
  await until(() => !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, item.key).status, 'uncertain');
  assert.equal(queuedEntry(ctx, item.key).retryAt, ctx.hub.now() + 10000);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);

  const resend = ctx.fake.hold('CreateIssue');
  try {
    ctx.fake.fail('Issues', { code: 'ENTITY_NOT_FOUND' });
    ctx.advance(10000); await ctx.tick(); await held(resend);
    ctx.fake.fail('Issues', { code: 'INVALID_INPUT' });
  } finally { resend.release(); }
  await until(() => !ctx.workspace.writes.sending);
  assert.equal(queuedEntry(ctx, item.key).status, 'uncertain');
  assert.equal(queuedEntry(ctx, item.key).retryAt, ctx.hub.now() + 20000);
  assert.equal(ctx.fake.requests('Issues').length, 3);
  ctx.advance(20000); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).ok, true);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('11 an unanswered attempt resets the day of answered failures', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503 });
  const item = await ctx.workspace.writes.add(PROJECT, issue('day-reset'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(5000); await ctx.workspace.reads.teams();
  const original = ctx.workspace.reads.issue.bind(ctx.workspace.reads);
  ctx.workspace.reads.issue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.tick(); await until(() => !ctx.workspace.writes.sending);
  assert.equal(queuedEntry(ctx, item.key).serverSince, undefined);
  ctx.advance(86400000); await ctx.workspace.reads.teams();
  ctx.workspace.reads.issue = original; ctx.fake.fail('Issues', { code: 'FORBIDDEN' });
  await ctx.tick(); await until(() => !ctx.workspace.writes.sending);
  assert.equal(queuedEntry(ctx, item.key).serverSince, ctx.hub.now());
  assert.equal(ctx.workspace.writes.get(PROJECT, item.key).status, 'uncertain');
  ctx.advance(86400000); await ctx.workspace.reads.teams(); ctx.fake.fail('Issues', { code: 'INVALID_INPUT' });
  await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
});

test('11 successful self-lookups neither prove other calls work nor reset the failure window', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503, times: 5 });
  const item = await ctx.workspace.writes.add(PROJECT, issue('own-lookup'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(86400000); await ctx.tick(); await until(() => !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, item.key).status, 'uncertain');
  assert.equal(ctx.fake.requests('Issues').length, 1);
  ctx.advance(5000); await ctx.workspace.reads.teams(); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
});

test('11 answered failures before a mutation are retried and can exhaust the failure window', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('refresh', { status: 503 });
  await assert.rejects(ctx.workspace.signin.renew(true), e => e instanceof LinearError && e.sent === false && e.answered === true);
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 2 });
  const item = await ctx.workspace.writes.add(PROJECT, { key: 'preflight', op: 'updateIssue', issueId: 'target', input: { title: 'Edit' } });
  await until(() => queuedEntry(ctx, item.key)?.retryAt > ctx.hub.now());
  assert.equal(ctx.workspace.writes.get(PROJECT, item.key).status, 'waiting');
  ctx.advance(86400000); await ctx.workspace.reads.teams(); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('11 successful signed-in reads finish while the write queue is held', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503 });
  await ctx.workspace.writes.add(PROJECT, issue('broken'));
  await until(() => !ctx.workspace.writes.sending);
  let release;
  const heldQueue = ctx.workspace.writes.exclusive(() => new Promise(resolve => { release = resolve; }));
  await until(() => release);
  let completed = false;
  const read = ctx.workspace.reads.teams().then(() => { completed = true; });
  try {
    await until(() => completed);
    assert.equal(ctx.workspace.client.lastSuccessAt, ctx.hub.now());
    assert(!Object.hasOwn(await savedWrites(ctx), 'successCount'));
  } finally { release(); await heldQueue; await read; }
  await ctx.restart();
  assert.equal(ctx.workspace.client.lastSuccessAt, null);
});

test('9 a failed comment create settles edits and nested replies in the same pass', async t => {
  const ctx = await setup(t);
  const parent = await ctx.workspace.writes.add(PROJECT, issue('issue')); await settled(ctx, parent.key);
  const hold = ctx.fake.hold('CreateComment');
  const unrelated = ctx.fake.hold('CreateIssue');
  const child = await ctx.workspace.writes.add(PROJECT, comment('comment', parent.id));
  try {
    await held(hold);
    ctx.fake.fail('CreateComment', { code: 'FORBIDDEN' });
    await ctx.workspace.writes.add(PROJECT, { key: 'edit-child', op: 'updateComment', issueId: parent.id, input: { comment_id: child.id, body: 'Edit' } });
    await ctx.workspace.writes.add(PROJECT, issue('unrelated'));
    let replyTo = child.id;
    for (const key of ['reply', 'nested', 'deep', 'last']) {
      replyTo = (await ctx.workspace.writes.add(PROJECT, comment(key, parent.id, { parent_id: replyTo }))).id;
    }
    hold.release();
    await held(unrelated);
    assert.equal(ctx.workspace.writes.get(PROJECT, child.key).kind, 'not-allowed');
    for (const key of ['edit-child', 'reply', 'nested', 'deep', 'last']) assert.equal(ctx.workspace.writes.get(PROJECT, key).kind, 'parent-failed', key);
  } finally { hold.release(); unrelated.release(); }
  assert.equal(ctx.fake.requests('Comments').length, 0);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('16 settlement drops input and delivery saves only the receipt in memory and on disk', async t => {
  const ctx = await setup(t);
  const added = await ctx.workspace.writes.add(PROJECT, issue('receipt', { description: 'Issue content' }));
  await settled(ctx, added.key);
  assert(!Object.hasOwn(queuedEntry(ctx, added.key), 'input'));
  assert(!Object.hasOwn((await savedWrites(ctx)).entries[0], 'input'));
  let received;
  ctx.linear.onSettled(added.key, event => { received = event; });
  await until(() => queuedEntry(ctx, added.key).delivered);
  assert.equal(received.record.description, line('Issue content'));
  const receipt = (await savedWrites(ctx)).entries[0];
  assert.deepEqual(receipt, queuedEntry(ctx, added.key));
  assert.deepEqual(Object.keys(receipt).sort(), ['delivered', 'id', 'key', 'ok', 'op', 'owner', 'project', 'settledAt', 'status']);
  assert.deepEqual(ctx.workspace.writes.get(PROJECT, added.key), { ...added, status: 'settled', ok: true, record: null });
  await ctx.restart();
  assert.deepEqual(await ctx.workspace.writes.add(PROJECT, issue(added.key)), added);
  assert.equal(ctx.workspace.writes.get(PROJECT, added.key).record, null);
});

test('10 a successful read resets the saved shared offline backoff', async t => {
  const ctx = await setup(t);
  ctx.workspace.reads.createIssue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.workspace.writes.add(PROJECT, issue('waiting'));
  await until(() => ctx.workspace.writes.holdBackoff === 10000);
  assert.equal((await savedWrites(ctx)).holdBackoff, 10000);
  await ctx.workspace.reads.teams();
  await until(() => ctx.workspace.writes.holdBackoff === 5000);
  assert.equal((await savedWrites(ctx)).holdBackoff, 5000);
  await ctx.restart();
  assert.equal(ctx.workspace.writes.holdBackoff, 5000);
});

test('7 restart after saving sending but before issuing the request', async t => {
  const ctx = await setup(t);
  const create = ctx.workspace.reads.createIssue.bind(ctx.workspace.reads);
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  ctx.workspace.reads.createIssue = async input => { enter(); await gate; return create(input); };
  const item = await ctx.workspace.writes.add(PROJECT, issue('before-request'));
  try {
    await held({ waitUntilHeld: entered });
    assert.equal((await savedWrites(ctx)).entries[0].status, 'sending');
    assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  } finally {
    const restarting = ctx.restart();
    release();
    await restarting;
  }
  await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('Issues').length, 1);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

function failSaveFor(ctx, shouldFail) {
  const writes = ctx.workspace.writes;
  const save = writes.save.bind(writes);
  writes.save = (entries, ...args) => {
    if (shouldFail(entries?.[0], writes.entries[0])) throw new Error('save failed');
    return save(entries, ...args);
  };
}

test('7 restart with sending saved after the post applied and the settlement save failed', async t => {
  const ctx = await setup(t);
  failSaveFor(ctx, entry => entry?.status === 'settled');
  const item = await ctx.workspace.writes.add(PROJECT, issue('applied'));
  await until(() => !ctx.workspace.writes.sending && ctx.fake.data.issues.length === 1);
  assert.equal((await savedWrites(ctx)).entries[0].status, 'sending');
  await ctx.restart(); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('Issues').length, 1);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('7 restart with uncertainty saved after the reply was lost', async t => {
  const ctx = await setup(t);
  ctx.fake.dropReplyAfterApplying('CreateIssue');
  const item = await ctx.workspace.writes.add(PROJECT, issue('uncertain'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  assert.equal((await savedWrites(ctx)).entries[0].status, 'uncertain');
  await ctx.restart(); await ctx.tick();
  assert.equal(ctx.fake.requests('Issues').length, 0);
  ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('7 restart after reconciliation saved a resend but before the resend could start', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503 });
  failSaveFor(ctx, (next, previous) => next?.status === 'sending' && previous?.resent);
  const item = await ctx.workspace.writes.add(PROJECT, issue('resend'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); await until(() => !ctx.workspace.writes.sending);
  const saved = (await savedWrites(ctx)).entries[0];
  assert.equal(saved.status, 'waiting'); assert.equal(saved.resent, true);
  assert.equal(ctx.fake.requests('Issues').length, 1);
  assert.equal(ctx.fake.data.issues.length, 0);
  await ctx.restart(); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('Issues').length, 1);
  assert.deepEqual(ctx.fake.requests('CreateIssue').map(call => call.body.variables.input.id), [item.id, item.id]);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('7 restart with a waiting post, then with its result settled but undelivered', async t => {
  const ctx = await setup(t);
  const pair = ctx.fake.grant();
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  const item = await ctx.workspace.writes.add(PROJECT, issue('waiting-result'));
  assert.equal((await savedWrites(ctx)).entries[0].status, 'waiting');
  await ctx.restart();
  await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); await settled(ctx, item.key);
  const saved = (await savedWrites(ctx)).entries[0];
  assert.equal(saved.status, 'settled'); assert.equal(saved.delivered, undefined);
  await ctx.restart();
  let result;
  ctx.linear.onSettled(item.key, event => { result = event; }); await until(() => result);
  assert.equal(result.id, item.id); assert.equal(result.ok, true); assert.equal(result.record.id, item.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('10 a 429 pauses reads and all queued posts across a restart without a lookup', async t => {
  const ctx = await setup(t);
  ctx.fake.limit({ retryAfter: 20 });
  await ctx.workspace.writes.add(PROJECT, issue('limited'));
  await until(() => queuedEntry(ctx, 'limited')?.retryAt > ctx.hub.now());
  await ctx.workspace.writes.add(PROJECT, issue('behind-limit'));
  await ctx.restart();
  assert.equal(ctx.workspace.writes.get(PROJECT, 'limited').status, 'waiting');
  await assert.rejects(ctx.workspace.reads.teams(), e => e.kind === 'busy' && e.retry_at === ctx.hub.now() + 20000);
  ctx.advance(19999); await ctx.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(ctx.fake.requests('Teams').length, 0);
  ctx.advance(1); await ctx.tick();
  assert.equal((await settled(ctx, 'limited')).ok, true);
  assert.equal((await settled(ctx, 'behind-limit')).ok, true);
  assert.equal(ctx.fake.requests('Issues').length, 0);
  assert.equal(ctx.fake.data.issues.length, 2);
});

test('10 an immediate Retry-After cannot cause a tight retry loop', async t => {
  const ctx = await setup(t);
  ctx.fake.limit({ retryAfter: 0, times: 2 });
  const item = await ctx.workspace.writes.add(PROJECT, issue('limited-now'));
  await until(() => !ctx.workspace.writes.sending);
  assert.equal(ctx.workspace.writes.get(PROJECT, item.key).status, 'waiting');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  const firstRetry = queuedEntry(ctx, item.key).retryAt;
  assert(firstRetry > ctx.hub.now());
  ctx.advance(firstRetry - ctx.hub.now()); await ctx.tick(); await until(() => !ctx.workspace.writes.sending);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
  ctx.advance(queuedEntry(ctx, item.key).retryAt - ctx.hub.now()); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('Issues').length, 0);
});

test('settled results are delivered while another owner is signed in', async t => {
  const ctx = await setup(t), original = structuredClone(ctx.workspace.signin.record);
  const first = await ctx.workspace.writes.add(PROJECT, issue('owner-result')); await settled(ctx, first.key);
  const expired = await ctx.workspace.writes.add(PROJECT, issue('owner-expired')); await settled(ctx, expired.key);
  await ctx.workspace.signin.save({ ...original, person: { id: 'other', name: 'Other' } });
  const received = [];
  ctx.linear.onSettled('owner-result', result => received.push(result));
  ctx.linear.onSettled('owner-expired', result => received.push(result));
  await ctx.tick(); await until(() => received.length === 2);
  await ctx.workspace.signin.save(original); await ctx.tick();
  assert.deepEqual(received.map(result => result.id).sort(), [first.id, expired.id].sort());
});

test('a result without a handler expires after 30 days', async t => {
  const ctx = await setup(t), original = structuredClone(ctx.workspace.signin.record);
  const item = await ctx.workspace.writes.add(PROJECT, issue('expires-undelivered')); await settled(ctx, item.key);
  await ctx.workspace.signin.save({ ...original, person: { id: 'other', name: 'Other' } });
  const received = [];
  ctx.advance(30 * 86400000); await ctx.tick();
  ctx.linear.onSettled(item.key, result => received.push(result));
  await ctx.workspace.signin.save(original); await ctx.tick();
  assert.deepEqual(received, []); assert.equal(ctx.workspace.writes.get(PROJECT, item.key), null);
  assert.equal(queuedEntry(ctx, item.key), undefined);
});

test('one failing post doubles its retry delay up to five minutes', async t => {
  const ctx = await setup(t);
  ctx.workspace.reads.createIssue = async () => { throw new LinearError('linear-error', { sent: false, answered: true }); };
  const item = await ctx.workspace.writes.add(PROJECT, issue('retry-cap'));
  for (const delay of [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000]) {
    await until(() => !ctx.workspace.writes.sending && queuedEntry(ctx, item.key)?.retryAt > ctx.hub.now());
    assert.equal(queuedEntry(ctx, item.key).retryAt - ctx.hub.now(), delay);
    ctx.advance(delay); await ctx.tick();
  }
});

test('project keys are separate and dropping one leaves the other to send', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  for (const name of ['a', 'b']) await ctx.linear.projects.move({ machine: 'hub', path: `/${name}` }, { from: null, to: 'workspace', waiting: 0 });
  const A = JSON.stringify(['hub', '/a']), B = JSON.stringify(['hub', '/b']);
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  const a = await w.add(A, issue('same')), b = await w.add(B, issue('same'));
  assert.notEqual(a.id, b.id); assert.equal(w.get(A, 'same').id, a.id); assert.equal(w.get(B, 'same').id, b.id);
  const received = []; ctx.linear.onSettled('same', result => received.push(result));
  await w.exclusive(() => w.drop(e => e.project === A));
  await until(() => received.length === 1); assert.equal(received[0].kind, 'workspace-changed');
  assert.equal(received[0].workspace_id, 'workspace'); assert.equal(received[0].machine, 'hub'); assert.equal(received[0].project, '/a');
  assert.equal(w.waiting(B), 1); assert(!JSON.stringify((await savedWrites(ctx)).entries.find(e => e.project === A)).includes('Title'));
  const pair = ctx.fake.grant(); await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); await until(() => w.get(B, 'same').status === 'settled'); assert.equal(w.get(B, 'same').ok, true);
});

test('drop marks only sending and uncertain posts as possibly present and preserves receipts', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  for (const key of ['waiting', 'sending', 'uncertain']) await w.add(PROJECT, issue(key));
  await w.exclusive(async () => { await w.save(w.entries.map(e => e.key === 'waiting' ? e : { ...e, status: e.key })); });
  const results = []; ctx.linear.onSettled('', e => results.push(e));
  await w.exclusive(() => w.drop(() => true)); await until(() => results.length === 3);
  await until(() => w.entries.every(e => e.delivered));
  assert.equal(results.find(e => e.key === 'waiting').may_exist, undefined);
  for (const key of ['sending', 'uncertain']) assert.equal(results.find(e => e.key === key).may_exist, true);
  await ctx.restart(); assert.equal(ctx.workspace.writes.get(PROJECT, 'sending').may_exist, true);
  assert.equal((await ctx.workspace.writes.add(PROJECT, issue('sending'))).id, results.find(e => e.key === 'sending').id);
});

test('drop during a held send ignores the late success even after returning', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('CreateIssue');
  const item = await w.add(PROJECT, issue('held-drop')); await held(hold);
  let using = false; w.projects = { uses: () => using, readable: () => true, parts: project => ({ machine: 'hub', project }) };
  await w.exclusive(() => w.drop(() => true)); using = true; hold.release(); await until(() => !w.sending);
  assert.equal(w.get(PROJECT, item.key).kind, 'workspace-changed'); assert.equal(w.get(PROJECT, item.key).may_exist, true);
  await ctx.tick(); assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('dropLeft respects unreadable choices and settles left posts before a tick sends', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  await w.add(PROJECT, issue('left')); let readable = false;
  w.projects = { uses: () => false, readable: () => readable, parts: project => ({ machine: 'hub', project }) };
  const pair = ctx.fake.grant(); await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); assert.equal(w.waiting(), 1); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  readable = true; await ctx.tick(); assert.equal(w.get(PROJECT, 'left').kind, 'workspace-changed');
  assert.equal(w.get(PROJECT, 'left').may_exist, undefined); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('a post waiting for a client place is refused after its project leaves', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('Viewer');
  const busy = Array.from({ length: 4 }, () => ctx.workspace.reads.viewer()); await held(hold);
  await until(() => ctx.fake.requests('Viewer').length === 4);
  let using = true; w.projects = { uses: () => using, readable: () => true, parts: project => ({ machine: 'hub', project }) };
  await w.add(PROJECT, issue('slot')); await until(() => w.entries[0].status === 'sending');
  using = false; hold.release(); await Promise.all(busy); await until(() => !w.sending);
  assert.equal(w.entries[0].status, 'waiting'); assert.equal(w.entries[0].retryAt, 0); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await w.dropLeft(); assert.equal(w.get(PROJECT, 'slot').kind, 'workspace-changed'); assert.equal(w.get(PROJECT, 'slot').may_exist, undefined);
});

test('a post held for renewal is not sent after it is dropped', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, access = ctx.workspace.signin.accessToken.bind(ctx.workspace.signin);
  let release, arrive; const gate = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { arrive = resolve; });
  ctx.workspace.signin.accessToken = async () => { arrive(); await gate; return access(); };
  await w.add(PROJECT, issue('renewal')); await held({ waitUntilHeld: entered });
  await w.exclusive(() => w.drop(() => true)); release(); await until(() => !w.sending);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(w.get(PROJECT, 'renewal').may_exist, true);
});

test('settled results deliver without a sign-in and while signing out', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  await w.add(PROJECT, issue('signed-out-result')); await settled(ctx, 'signed-out-result');
  await w.add(PROJECT, issue('signing-out-result')); await settled(ctx, 'signing-out-result');
  ctx.workspace.signin.record.signing_out = true; const received = [];
  ctx.linear.onSettled('signing-out-result', e => received.push(e)); await until(() => received.length === 1);
  ctx.workspace.signin.record = null;
  ctx.linear.onSettled('signed-out-result', e => received.push(e)); await until(() => received.length === 2);
  assert.deepEqual(received.map(e => e.key).sort(), ['signed-out-result', 'signing-out-result']);
});

test('only a dropped create that cannot have landed fails its dependent comment', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('CreateIssue');
  const parent = await w.add(PROJECT, issue('possibly-landed')); await held(hold);
  await w.exclusive(() => w.drop(e => e.key === parent.key)); hold.release(); await until(() => !w.sending);
  await w.add(PROJECT, comment('after-possible', parent.id)); assert.equal((await settled(ctx, 'after-possible')).ok, true);
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  const never = await w.add(PROJECT, issue('never-sent')); await w.exclusive(() => w.drop(e => e.key === never.key));
  await w.add(PROJECT, comment('after-never', never.id));
  const pair = ctx.fake.grant(); await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); assert.equal((await settled(ctx, 'after-never')).kind, 'parent-failed');
});

test('a late 401 after a drop does not retry the post', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('CreateIssue');
  await w.add(PROJECT, issue('late-401')); await held(hold);
  ctx.fake.fail('CreateIssue', { status: 401 }); await w.exclusive(() => w.drop(() => true));
  hold.release(); await until(() => !w.sending);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1); assert.equal(w.get(PROJECT, 'late-401').kind, 'workspace-changed');
});

test('restart drops posts for projects that left before sending any', async t => {
  const ctx = await setup(t); await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  await ctx.workspace.writes.add(PROJECT, issue('restart-left')); await ctx.restart();
  const w = ctx.workspace.writes; w.projects = { uses: () => false, readable: () => true, parts: project => ({ machine: 'hub', project }) };
  const pair = ctx.fake.grant(); await ctx.workspace.signin.save({ ...ctx.workspace.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); assert.equal(w.get(PROJECT, 'restart-left').kind, 'workspace-changed'); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('dropping uncertain work waiting for a lookup gives one result and sends nothing further', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  ctx.fake.dropReplyAfterApplying('CreateIssue'); await w.add(PROJECT, issue('lookup-drop'));
  await until(() => w.get(PROJECT, 'lookup-drop')?.status === 'uncertain');
  const hold = ctx.fake.hold('Viewer'), busy = Array.from({ length: 4 }, () => ctx.workspace.reads.viewer());
  await held(hold); await until(() => ctx.fake.requests('Viewer').length === 4);
  ctx.advance(5000); await ctx.tick(); await until(() => ctx.workspace.client.waiters.length === 1);
  const results = []; ctx.linear.onSettled('lookup-drop', e => results.push(e)); await w.exclusive(() => w.drop(() => true));
  hold.release(); await Promise.all(busy); await until(() => !w.sending); await until(() => results.length === 1);
  assert.equal(results[0].may_exist, true); assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('dropping a post waiting for a client place prevents the request', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('Viewer');
  const busy = Array.from({ length: 4 }, () => ctx.workspace.reads.viewer()); await held(hold); await until(() => ctx.fake.requests('Viewer').length === 4);
  await w.add(PROJECT, issue('slot-drop')); await until(() => ctx.workspace.client.waiters.length === 1);
  await w.exclusive(() => w.drop(() => true)); hold.release(); await Promise.all(busy); await until(() => !w.sending);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(w.get(PROJECT, 'slot-drop').may_exist, true);
});

test('a stored entry without a project makes the queue unreadable', async t => {
  const ctx = await setup(t); await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired'));
  await ctx.workspace.writes.add(PROJECT, issue('missing-project')); const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json');
  const data = await savedWrites(ctx); delete data.entries[0].project; await fs.writeFile(file, JSON.stringify(data));
  await ctx.restart(); assert.equal(ctx.workspace.writes.unreadable, true);
});

test('admission rejects a project that no longer uses this workspace', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  w.projects = { uses: () => false, readable: () => true, parts: project => ({ machine: 'hub', project }) };
  await assert.rejects(w.add(PROJECT, issue('wrong-workspace')), e => e.kind === 'workspace-changed');
  assert.equal(w.entries.length, 0); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('a failed drop save leaves the queue and disk unchanged', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes;
  await ctx.workspace.signin.exclusive(() => ctx.workspace.signin.end('expired')); await w.add(PROJECT, issue('save-drop'));
  const before = await savedWrites(ctx), original = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = async () => { throw new Error('injected'); };
  try { await assert.rejects(w.exclusive(() => w.drop(() => true))); } finally { ctx.hub.state.queued = original; }
  assert.deepEqual(await savedWrites(ctx), before); assert.equal(w.get(PROJECT, 'save-drop').status, 'waiting');
});

test('a late success stays dropped while the project remains away', async t => {
  const ctx = await setup(t), w = ctx.workspace.writes, hold = ctx.fake.hold('CreateIssue');
  await w.add(PROJECT, issue('late-away')); await held(hold);
  w.projects = { uses: () => false, readable: () => true, parts: project => ({ machine: 'hub', project }) };
  await w.exclusive(() => w.drop(() => true)); hold.release(); await until(() => !w.sending);
  assert.equal(w.get(PROJECT, 'late-away').kind, 'workspace-changed'); await ctx.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('issue parents are sent, read, and refused through the existing queue', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes;
  const parent = await writes.add(PROJECT, issue('parent-existing'));
  await settled(ctx, parent.key);
  const child = await writes.add(PROJECT, issue('child', { parent_id: parent.id }));
  assert.equal((await settled(ctx, child.key)).record.parent_id, parent.id);
  assert.equal(ctx.fake.requests('CreateIssue').at(-1).body.variables.input.parentId, parent.id);
  assert.equal((await ctx.workspace.reads.issue(parent.id)).parent_id, null);
  assert.equal((await ctx.workspace.reads.issue(child.id)).parent_id, parent.id);
  assert.equal((await ctx.workspace.reads.issues()).items.find(row => row.id === child.id).parent_id, parent.id);
  assert.equal((await ctx.workspace.reads.changedIssues()).items.find(row => row.id === child.id).parent_id, parent.id);
  const root = await writes.add(PROJECT, issue('null-parent', { parent_id: null }));
  assert.equal((await settled(ctx, root.key)).record.parent_id, null);
  assert.equal(ctx.fake.requests('CreateIssue').at(-1).body.variables.input.parentId, null);
  await assert.rejects(writes.add(PROJECT, { key: 'parent-update', op: 'updateIssue', issueId: child.id, input: { parent_id: parent.id } }), { kind: 'invalid' });
  await assert.rejects(writes.add(PROJECT, issue('bad-parent', { parent_id: 42 })), { kind: 'invalid' });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await writes.add(PROJECT, issue('refused-child', { parent_id: parent.id }));
  assert.equal((await settled(ctx, 'refused-child')).kind, 'not-allowed');
  assert.equal(ctx.fake.requests('CreateIssue').at(-1).body.variables.input.parentId, parent.id);
});

test('a child issue follows a queued parent and fails when the parent is refused', async t => {
  const ctx = await setup(t), writes = ctx.workspace.writes, hold = ctx.fake.hold('CreateIssue');
  const parent = await writes.add(PROJECT, issue('queued-parent'));
  await held(hold);
  const child = await writes.add(PROJECT, issue('queued-child', { parent_id: parent.id }));
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  hold.release();
  assert.equal((await settled(ctx, parent.key)).kind, 'not-allowed');
  assert.equal((await settled(ctx, child.key)).kind, 'parent-failed');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('attachment writes reconcile lost create, receipt update and removal by stable identity', async t => {
  const ctx = await setup(t);
  const project = { machine: 'hub', project: '/project' };
  let { files } = await ctx.linear.forProject(project);
  const assetUrl = 'https://uploads.linear.app/workspace/approved-export';
  const approved = { issueId: 'export-issue', assigneeId: 'teammate', assetUrl, title: 'Wheelchair handoff', metadata: { export: 'approved-json' } };
  ctx.fake.data.issues.push({ id: approved.issueId, assignee: { id: approved.assigneeId } }, { id: 'other-issue' });
  ctx.fake.data.attachments.push({ id: 'neighboring-attachment', issue: { id: 'other-issue' }, url: assetUrl });
  ctx.fake.data.nextAttachmentId = 'actual-attachment';
  ctx.fake.dropReplyAfterApplying('PublishAttachment');
  const proposed = await files.publish({ ...approved, key: 'publish-handoff' });
  await until(() => files.receipt('publish-handoff')?.status === 'uncertain');
  ctx.fake.data.issues[0].assignee = { id: 'different-teammate' };
  ctx.advance(5000);
  await ctx.restart();
  ({ files } = await ctx.linear.forProject(project));
  await ctx.tick();
  const published = await settled(ctx, 'publish-handoff');
  assert.equal(published.record.id, 'actual-attachment');
  assert.notEqual(proposed.id, published.id);
  assert.equal(ctx.fake.requests('PublishAttachment').length, 1);
  assert.deepEqual(await files.publish({ ...approved, key: 'publish-handoff' }), { key: 'publish-handoff', id: published.id });
  await assert.rejects(files.publish({ ...approved, key: 'publish-handoff', title: 'Conflicting intent' }), { kind: 'conflict' });
  ctx.fake.data.issues[0].assignee = { id: approved.assigneeId };
  const receipt = { ...approved, attachmentId: published.id, subtitle: 'Picked up', metadata: { export: 'approved-json', claim: 'synthetic-claim' } };
  ctx.fake.dropReplyAfterApplying('UpdateAttachmentReceipt');
  await files.updateReceipt({ ...receipt, key: 'pickup-receipt' });
  await until(() => files.receipt('pickup-receipt')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick();
  assert.deepEqual((await settled(ctx, 'pickup-receipt')).record.metadata, receipt.metadata);
  assert.deepEqual(ctx.fake.requests('UpdateAttachmentReceipt').map(r => r.body.variables.id), [published.id]);
  await files.remove({ ...approved, attachmentId: 'neighboring-attachment', key: 'wrong-issue' });
  assert.equal((await settled(ctx, 'wrong-issue')).kind, 'conflict');
  ctx.fake.dropReplyAfterApplying('RemoveAttachment');
  ctx.fake.data.issues[0].assignee = null;
  await files.remove({ ...approved, assigneeId: null, key: 'remove-handoff' });
  await until(() => files.receipt('remove-handoff')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick();
  assert.deepEqual((await settled(ctx, 'remove-handoff')).record, { id: published.id, issue_id: approved.issueId, asset_url: assetUrl, removed: true });
  assert.deepEqual(ctx.fake.requests('RemoveAttachment').map(r => r.body.variables.id), [published.id]);
  assert.deepEqual(ctx.fake.data.attachments.map(row => row.id), ['neighboring-attachment']);
});

test('a retry rechecks live assignment instead of publishing to the former assignee', async t => {
  const ctx = await setup(t);
  const { files } = await ctx.linear.forProject({ machine: 'hub', project: '/project' });
  const row = { id: 'moving-issue', assignee: { id: 'original-assignee' } };
  ctx.fake.data.issues.push(row);
  ctx.fake.fail('PublishAttachment', { status: 503 });
  await files.publish({ key: 'publish-moving', issueId: row.id, assigneeId: row.assignee.id,
    assetUrl: 'https://uploads.linear.app/workspace/moving', title: 'Reviewed handoff', metadata: {} });
  await until(() => files.receipt('publish-moving')?.status === 'uncertain');
  row.assignee = { id: 'new-assignee' };
  ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'publish-moving')).kind, 'conflict');
  assert.equal(ctx.fake.requests('PublishAttachment').length, 1);
  assert.equal(ctx.fake.requests('FileIssueAssignee').length, 2);
  assert.deepEqual(ctx.fake.data.attachments, []);
});

test('leaving a workspace while its attachment preflight is held stops the queued mutation', async t => {
  const ctx = await setup(t);
  const project = { machine: 'hub', project: '/project' };
  const { files } = await ctx.linear.forProject(project);
  ctx.fake.data.issues.push({ id: 'old-issue', assignee: { id: 'recipient' } });
  const hold = ctx.fake.hold('FileIssueAssignee');
  try {
    await files.publish({ key: 'old-workspace-attachment', issueId: 'old-issue', assigneeId: 'recipient',
      assetUrl: 'https://uploads.linear.app/workspace/old', title: 'Old workspace attachment', metadata: {} });
    await held(hold);
    await ctx.linear.projects.move({ machine: 'hub', path: '/project' }, { from: 'workspace', to: null, waiting: 1 });
  } finally { hold.release(); }
  await ctx.workspace.writes.sending;
  assert.throws(() => files.receipt('old-workspace-attachment'), { kind: 'workspace-changed' });
  assert.equal((await settled(ctx, 'old-workspace-attachment')).kind, 'workspace-changed');
  assert.equal(ctx.fake.requests('PublishAttachment').length, 0);
  assert.deepEqual(ctx.fake.data.attachments, []);
});

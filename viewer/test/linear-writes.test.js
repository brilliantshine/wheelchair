'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { Linear } = require('../app/linear');
const { LinearError } = require('../app/linear/client');
const { startFakeLinear } = require('./helpers/linear');
const { runDir } = require('../../test-support/run-dir');
const { AGENT_LINE } = require('../app/linear/writes');

async function setup(t, initialTime = 1800000000000) {
  let time = initialTime;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-writes-'));
  const fake = await startFakeLinear({ now });
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const hub = { stateDir: dir, now, state: new State(dir, now), revisions: 0, bumpSettingsRevision() { this.revisions++; } };
  const create = async () => { const linear = new Linear(hub, { loopback: 'http://127.0.0.1:4567' }); linear.client.baseUrl = fake.url; await linear.init(); return linear; };
  let linear = await create();
  const pair = fake.grant();
  await linear.signin.save({ person: { id: 'person', name: 'Person' }, workspace: { id: 'workspace', name: 'Workspace', url_key: 'example' }, client_id: 'invented-client', ...pair, expires_at: now() + 86400000, ended: null, signing_out: false });
  t.after(async () => { await linear.close(); await fake.close(); });
  return { dir, fake, hub, get linear() { return linear; }, advance(ms) { time += ms; }, async restart() { await linear.close(); linear = await create(); }, async tick() { await linear.tick(); } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
async function held(hold) { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('request was not held')), 2000); timer.unref(); })]); }
async function settled(ctx, key) { return until(() => { const result = ctx.linear.writes.get(key); return result?.status === 'settled' && result; }); }
async function savedWrites(ctx) { return JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'writes.json'), 'utf8')); }
const queuedEntry = (ctx, key) => ctx.linear.writes.entries.find(entry => entry.key === key);
const issue = (key, input = {}) => ({ key, op: 'createIssue', input: { team_id: 'team', title: 'Title', ...input } });
const comment = (key, issueId, input = {}) => ({ key, op: 'createComment', issueId, input: { body: 'Comment', ...input } });
const line = text => `${text}\n\n${AGENT_LINE}`;

test('1 all operations add the agent line once and preserve omitted description', async t => {
  const ctx = await setup(t), writes = ctx.linear.writes;
  await ctx.linear.changed(); const revision = ctx.hub.revisions, hold = ctx.fake.hold('CreateIssue');
  const first = await writes.add(issue('create', { description: 'Description' })); await held(hold);
  assert(ctx.hub.revisions > revision); const waitingRevision = ctx.hub.revisions; hold.release();
  assert.equal((await settled(ctx, 'create')).record.description, line('Description')); assert(ctx.hub.revisions > waitingRevision);
  await writes.add({ key: 'update', op: 'updateIssue', issueId: first.id, input: { title: 'New' } });
  assert.equal((await settled(ctx, 'update')).record.description, line('Description'));
  const reply = await writes.add(comment('comment', first.id, { body: line('Already') }));
  const posted = await settled(ctx, 'comment'); assert.equal(posted.record.body, line('Already')); assert.equal(posted.record.author.id, 'person');
  await writes.add({ key: 'edit', op: 'updateComment', issueId: first.id, input: { comment_id: reply.id, body: 'Edited' } });
  assert.equal((await settled(ctx, 'edit')).record.body, line('Edited'));
  const noText = await writes.add(issue('no-text')); assert.equal((await settled(ctx, 'no-text')).record.description, null); assert(noText.id);
  for (const [key, description] of [['empty', ''], ['null', null], ['whitespace', ' \t\n']]) {
    await writes.add({ key, op: 'updateIssue', issueId: first.id, input: { description } });
    assert.equal((await settled(ctx, key)).record.description, description);
    await writes.add(issue(`create-${key}`, { description }));
    assert.equal((await settled(ctx, `create-${key}`)).record.description, description);
  }
  const before = await savedWrites(ctx);
  for (const body of ['', ' \t\n']) {
    await assert.rejects(writes.add(comment('blank', first.id, { body })), e => e instanceof LinearError && e.kind === 'invalid');
    await assert.rejects(writes.add({ key: 'blank-edit', op: 'updateComment', issueId: first.id, input: { comment_id: reply.id, body } }), e => e instanceof LinearError && e.kind === 'invalid');
  }
  assert.deepEqual(await savedWrites(ctx), before);
});

test('2 same key is shared across concurrent calls, settlement and restart, expires after 30 days', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue');
  const [one, two] = await Promise.all([ctx.linear.writes.add(issue('same')), ctx.linear.writes.add(issue('same', { title: 'Other' }))]);
  assert.deepEqual(one, two); await held(hold); hold.release(); await settled(ctx, 'same');
  assert.deepEqual(await ctx.linear.writes.add(issue('same')), one);
  await ctx.restart(); assert.deepEqual(await ctx.linear.writes.add(issue('same')), one);
  assert.deepEqual(await ctx.linear.writes.add({ key: 'same', op: 'changed', input: null }), one);
  ctx.advance(30 * 86400000); const next = await ctx.linear.writes.add(issue('same')); assert.notEqual(next.id, one.id);
});

test('3 UUID is saved before the request', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); const added = await ctx.linear.writes.add(issue('uuid'));
  await held(hold); const saved = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'writes.json'), 'utf8'));
  assert.match(added.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(saved.entries[0].id, added.id); assert.equal(saved.entries[0].status, 'sending'); hold.release();
});

test('4 and 5 dropped create replies are reconciled using the original id', async t => {
  const ctx = await setup(t);
  ctx.fake.dropReplyAfterApplying('CreateIssue'); const first = await ctx.linear.writes.add(issue('lost'));
  await until(() => ctx.linear.writes.get('lost')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'lost')).id, first.id); assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  ctx.fake.dropReplyAfterApplying('CreateComment'); const second = await ctx.linear.writes.add(comment('lost-comment', first.id));
  await until(() => ctx.linear.writes.get('lost-comment')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'lost-comment')).id, second.id); assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('6 updates reconcile a lost reply and protect a teammate edit', async t => {
  const ctx = await setup(t); const target = await ctx.linear.writes.add(issue('base')); await settled(ctx, 'base');
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.linear.writes.add({ key: 'updated', op: 'updateIssue', issueId: target.id, input: { title: 'Changed', add_label_ids: ['a'] } });
  await until(() => ctx.linear.writes.get('updated')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'updated')).ok, true);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  const hold = ctx.fake.hold('UpdateIssue'); await ctx.linear.writes.add({ key: 'conflict', op: 'updateIssue', issueId: target.id, input: { title: 'Mine' } }); await held(hold);
  ctx.fake.dropReplyAfterApplying('UpdateIssue'); hold.release(); await until(() => ctx.linear.writes.get('conflict')?.status === 'uncertain');
  const row = ctx.fake.data.issues[0]; row.title = 'Teammate'; row.updatedAt = new Date(Date.parse(row.updatedAt) + 1000).toISOString();
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'conflict')).kind, 'conflict'); assert.equal(row.title, 'Teammate');
  const reply = await ctx.linear.writes.add(comment('update-target', target.id)); await settled(ctx, 'update-target');
  ctx.fake.dropReplyAfterApplying('UpdateComment');
  await ctx.linear.writes.add({ key: 'comment-update', op: 'updateComment', issueId: target.id, input: { comment_id: reply.id, body: 'Changed comment' } });
  await until(() => ctx.linear.writes.get('comment-update')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'comment-update')).record.body, line('Changed comment')); assert.equal(ctx.fake.requests('UpdateComment').length, 1);
});

test('8 and 9 issue order and failed create dependencies', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue');
  const parent = await ctx.linear.writes.add(issue('parent')); await held(hold);
  const child = await ctx.linear.writes.add(comment('child', parent.id));
  await ctx.linear.writes.add(comment('reply', parent.id, { parent_id: child.id }));
  hold.release(); assert.equal((await settled(ctx, 'reply')).ok, true);
  assert.deepEqual(ctx.fake.requests('CreateComment').map(c => c.body.variables.input.id), [child.id, ctx.linear.writes.get('reply').id]);
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' }); const failed = await ctx.linear.writes.add(issue('bad'));
  const nested = await ctx.linear.writes.add(comment('dependent', failed.id)); await ctx.linear.writes.add(comment('dependent-reply', failed.id, { parent_id: nested.id }));
  assert.equal((await settled(ctx, 'bad')).kind, 'not-allowed'); assert.equal((await settled(ctx, 'dependent')).kind, 'parent-failed'); assert.equal((await settled(ctx, 'dependent-reply')).kind, 'parent-failed');
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await ctx.linear.writes.add({ key: 'failed-update', op: 'updateIssue', issueId: parent.id, input: { title: 'Refused' } });
  await ctx.linear.writes.add(comment('after-update', parent.id));
  assert.equal((await settled(ctx, 'failed-update')).kind, 'not-allowed'); assert.equal((await settled(ctx, 'after-update')).ok, true);
});

test('10 rate limit holds all posts until its retry time', async t => {
  const ctx = await setup(t); ctx.fake.limit({ retryAfter: 10 });
  await ctx.linear.writes.add(issue('limited')); await until(() => ctx.linear.writes.get('limited')?.status === 'waiting');
  await until(() => ctx.fake.requests('CreateIssue').length === 1); await ctx.linear.writes.add(issue('other'));
  await ctx.tick(); assert.equal(ctx.fake.requests('CreateIssue').length, 1); assert.equal(ctx.fake.requests('Issues').length, 0);
  ctx.advance(10000); await ctx.tick(); assert.equal((await settled(ctx, 'other')).ok, true); assert.equal(ctx.fake.requests('Issues').length, 0);
});

test('12 permanent errors settle with their kind and invalid inputs save nothing', async t => {
  const ctx = await setup(t); await assert.rejects(ctx.linear.writes.add(null), e => e.kind === 'invalid');
  await assert.rejects(ctx.linear.writes.add(issue('', {})), e => e.kind === 'invalid');
  await assert.rejects(ctx.linear.writes.add({ key: 'bad', op: 'unknown', input: {} }), e => e.kind === 'invalid');
  ctx.fake.fail('CreateIssue', { code: 'INPUT_ERROR' }); await ctx.linear.writes.add(issue('invalid'));
  assert.equal((await settled(ctx, 'invalid')).kind, 'invalid');
});

test('13 ended accepts a post and signed out refuses it', async t => {
  const ctx = await setup(t); await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  await ctx.linear.writes.add(issue('ended')); assert.equal(ctx.linear.writes.get('ended').status, 'waiting');
  await ctx.linear.signin.signout(1); await assert.rejects(ctx.linear.writes.add(issue('signedout')), e => e.kind === 'signed-out');
});

test('16 handlers retry until resolved without blocking another prefix', async t => {
  const ctx = await setup(t); let attempts = 0, other = 0;
  ctx.linear.writes.onSettled('retry', async () => { attempts++; if (attempts === 1) throw new Error('injected'); });
  ctx.linear.writes.onSettled('other', async () => { other++; });
  await ctx.linear.writes.add(issue('retry')); await ctx.linear.writes.add(issue('other'));
  await until(() => attempts >= 1 && other === 1); await ctx.tick(); await until(() => attempts >= 2);
  assert.equal((await settled(ctx, 'other')).ok, true);
});

test('17 close aborts a held request and no file is written after return', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); await ctx.linear.writes.add(issue('held')); await held(hold);
  await ctx.linear.close(); const file = path.join(ctx.dir, 'linear', 'writes.json'); const before = await fs.readFile(file, 'utf8'); hold.release();
  await until(() => ctx.fake.data.issues.length === 1); await until(() => !ctx.linear.writes.sending); assert.equal(await fs.readFile(file, 'utf8'), before);
});

test('18 a failed save rejects add and sends nothing', async t => {
  const ctx = await setup(t); ctx.hub.state.queued = async () => { throw new Error('injected save failure at /private/example'); };
  await assert.rejects(ctx.linear.writes.add(issue('failed')), error => {
    assert(error instanceof LinearError);
    assert.equal(error.kind, 'linear-error');
    assert.equal(error.sent, false);
    assert.equal(error.message, 'Linear could not complete the request.');
    assert.equal(error.cause, undefined);
    return true;
  });
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(ctx.linear.writes.get('failed'), null);
  assert.deepEqual(ctx.linear.writes.entries, []);
});

test('14 sign-out during token acquisition cannot deadlock or send after the fence', async t => {
  const ctx = await setup(t); const idle = ctx.linear.writes.idle.bind(ctx.linear.writes); ctx.linear.writes.idle = () => idle(500);
  const original = ctx.linear.reads.createIssue.bind(ctx.linear.reads);
  let resume, arrived; const gate = new Promise(resolve => { resume = resolve; }); const ready = new Promise(resolve => { arrived = resolve; });
  ctx.linear.reads.createIssue = async input => { arrived(); await gate; return original(input); };
  await ctx.linear.writes.add(issue('race')); await ready;
  const signout = ctx.linear.signin.signout(1); await until(() => ctx.linear.signin.record?.signing_out); resume();
  let timer;
  try { await Promise.race([signout, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('sign-out deadlocked')), 250); })]); }
  finally { clearTimeout(timer); }
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(ctx.linear.writes.get('race'), null);
});

test('11 repeated 5xx requires a successful call since the failure window began, including after restart', async t => {
  const ctx = await setup(t, 0); ctx.fake.fail('CreateIssue', { status: 503, times: 20 });
  await ctx.linear.writes.add(issue('failing')); await until(() => ctx.linear.writes.get('failing')?.status === 'uncertain');
  ctx.advance(5000); await ctx.linear.reads.teams(); await ctx.restart();
  ctx.fake.fail('Issues', { status: 503, times: 2 }); ctx.advance(86400000); await ctx.tick();
  await until(() => ctx.fake.requests('Issues').length === 1 && !ctx.linear.writes.sending);
  assert.equal(ctx.linear.writes.get('failing').status, 'uncertain');
  await ctx.linear.reads.teams(); ctx.advance(10000); await ctx.tick();
  assert.equal((await settled(ctx, 'failing')).kind, 'linear-error');
  ctx.fake.fail('CreateIssue', { status: 503, times: 20 }); ctx.fake.fail('Issues', { status: 503, times: 20 });
  await ctx.linear.writes.add(issue('outage')); await until(() => ctx.linear.writes.get('outage')?.status === 'uncertain');
  const lookups = ctx.fake.requests('Issues').length;
  ctx.advance(86400000); await ctx.tick(); await until(() => ctx.fake.requests('Issues').length > lookups && !ctx.linear.writes.sending);
  assert.equal(ctx.linear.writes.get('outage').status, 'uncertain');
});

test('15 other owners cannot see, deliver, or send earlier entries', async t => {
  const ctx = await setup(t); await ctx.linear.writes.add(issue('original')); await settled(ctx, 'original');
  const original = ctx.linear.writes.get('original').id; let delivered = 0;
  await ctx.linear.signin.save({ ...ctx.linear.signin.record, person: { id: 'another', name: 'Another' } });
  ctx.linear.writes.onSettled('original', () => { delivered++; }); await ctx.tick();
  assert.equal(ctx.linear.writes.get('original'), null); assert.equal(delivered, 0);
  const second = await ctx.linear.writes.add(issue('original')); assert.notEqual(second.id, original); await settled(ctx, 'original');
});

test('14 sign-out rejects added-after-count and keeps settled keys', async t => {
  const ctx = await setup(t); const done = await ctx.linear.writes.add(issue('done')); await settled(ctx, 'done');
  const hold = ctx.fake.hold('CreateIssue'); await ctx.linear.writes.add(issue('pending')); await held(hold);
  const idle = ctx.linear.writes.idle.bind(ctx.linear.writes); ctx.linear.writes.idle = () => idle(500);
  try { await assert.rejects(ctx.linear.signin.signout(0), e => e.status === 409 && e.waiting === 1); }
  catch (error) { hold.release(); throw error; }
  const signingOut = ctx.linear.signin.signout(1); await until(() => ctx.linear.signin.record?.signing_out);
  await assert.rejects(ctx.linear.writes.add(issue('too-late')), e => e.kind === 'signed-out');
  hold.release(); await signingOut;
  const saved = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'writes.json'), 'utf8'));
  assert(saved.entries.some(e => e.key === 'done' && e.id === done.id)); assert(!saved.entries.some(e => e.key === 'too-late'));
});

test('16 settled result redelivers after restart and unsubscribe stops delivery', async t => {
  const ctx = await setup(t); let attempts = 0;
  const unsubscribe = ctx.linear.writes.onSettled('event', () => { attempts++; throw new Error('injected'); });
  await ctx.linear.writes.add(issue('event')); await until(() => attempts >= 1); unsubscribe();
  await ctx.restart(); let received;
  ctx.linear.writes.onSettled('event', result => { received = result; }); await until(() => received);
  assert.equal(received.ok, true); assert.equal(received.key, 'event');
});

test('18 unreadable storage reports ended before writing or renewing', async t => {
  const ctx = await setup(t); ctx.linear.writes.unreadable = true;
  await assert.rejects(ctx.linear.writes.add(issue('unreadable')), e => e.kind === 'ended');
  await assert.rejects(ctx.linear.signin.renew(), e => e.kind === 'ended');
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('14 sign-out does not deadlock if an in-flight write needs renewal', async t => {
  const ctx = await setup(t); const idle = ctx.linear.writes.idle.bind(ctx.linear.writes); ctx.linear.writes.idle = () => idle(500);
  const hold = ctx.fake.hold('CreateIssue'); await ctx.linear.writes.add(issue('auth-race')); await held(hold);
  ctx.fake.revokeAll(); const signout = ctx.linear.signin.signout(1); await until(() => ctx.linear.signin.record?.signing_out); hold.release();
  let timer;
  try { await Promise.race([signout, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('renewal deadlocked sign-out')), 250); })]); }
  finally { clearTimeout(timer); }
  assert.equal(ctx.linear.writes.get('auth-race'), null);
});

test('4 and 5 lost before applying retries the original ids and refusal looks again', async t => {
  const ctx = await setup(t), reads = ctx.linear.reads;
  const original = reads.createIssue.bind(reads); let once = true;
  reads.createIssue = async input => { if (once) { once = false; throw new LinearError('offline', { sent: true }); } return original(input); };
  const created = await ctx.linear.writes.add(issue('before')); await until(() => ctx.linear.writes.get('before')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'before')).id, created.id);
  assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.id, created.id);
  const originalComment = reads.createComment.bind(reads); once = true;
  reads.createComment = async input => { if (once) { once = false; throw new LinearError('offline', { sent: true }); } return originalComment(input); };
  const reply = await ctx.linear.writes.add(comment('before-comment', created.id)); await until(() => ctx.linear.writes.get('before-comment')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'before-comment')).id, reply.id);
  assert.equal(ctx.fake.requests('CreateComment')[0].body.variables.input.id, reply.id);
  ctx.fake.dropReplyAfterApplying('CreateIssue'); const duplicated = await ctx.linear.writes.add(issue('refused'));
  await until(() => ctx.linear.writes.get('refused')?.status === 'uncertain');
  const lookup = reads.issue.bind(reads); let miss = true;
  reads.issue = async id => { if (id === duplicated.id && miss) { miss = false; throw new LinearError('not-found'); } return lookup(id); };
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'refused')).ok, true);
  assert.equal(ctx.fake.data.issues.filter(row => row.id === duplicated.id).length, 1);
  ctx.fake.dropReplyAfterApplying('CreateComment'); const duplicatedComment = await ctx.linear.writes.add(comment('refused-comment', created.id));
  await until(() => ctx.linear.writes.get('refused-comment')?.status === 'uncertain');
  ctx.fake.data.comments.find(row => row.id === duplicatedComment.id).archivedAt = new Date(ctx.hub.now()).toISOString();
  const findComment = reads.comment.bind(reads); let missComment = true;
  reads.comment = async id => { if (id === duplicatedComment.id && missComment) { missComment = false; throw new LinearError('not-found'); } return findComment(id); };
  const beforeResend = ctx.fake.requests('CreateComment').length; ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'refused-comment')).ok, true); assert.equal(ctx.fake.requests('CreateComment').length, beforeResend + 1);
  assert.equal(ctx.fake.data.comments.filter(row => row.id === duplicatedComment.id).length, 1);
  let attempts = 0; reads.createIssue = async () => { attempts++; throw new LinearError('linear-error', { sent: true }); };
  const unrecognised = await ctx.linear.writes.add(issue('unrecognised')); await until(() => ctx.linear.writes.get('unrecognised')?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); await until(() => attempts === 2);
  await until(() => ctx.linear.writes.entries.find(e => e.key === 'unrecognised')?.refusal === 'linear-error');
  const findIssue = reads.issue.bind(reads); let failLookup = true;
  reads.issue = async id => { if (id === unrecognised.id && failLookup) { failLookup = false; throw new LinearError('linear-error', { sent: true }); } return findIssue(id); };
  ctx.advance(10000); await ctx.tick(); await until(() => ctx.linear.writes.entries.find(e => e.key === 'unrecognised')?.retryAt === ctx.hub.now() + 20000);
  assert.equal(ctx.linear.writes.get('unrecognised').status, 'uncertain');
  ctx.advance(20000); await ctx.tick(); assert.equal((await settled(ctx, 'unrecognised')).kind, 'linear-error'); assert.equal(attempts, 2);
});

test('6 update resends unchanged targets and compares removed and set labels', async t => {
  const ctx = await setup(t); const created = await ctx.linear.writes.add(issue('labels', { label_ids: ['a', 'b'] })); await settled(ctx, 'labels');
  const reads = ctx.linear.reads, original = reads.updateIssue.bind(reads); let first = true;
  reads.updateIssue = async (...args) => { if (first) { first = false; throw new LinearError('offline', { sent: true }); } return original(...args); };
  await ctx.linear.writes.add({ key: 'retry-update', op: 'updateIssue', issueId: created.id, input: { remove_label_ids: ['a'], add_label_ids: ['c'] } });
  await until(() => ctx.linear.writes.get('retry-update')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.deepEqual((await settled(ctx, 'retry-update')).record.label_ids.sort(), ['b', 'c']);
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.linear.writes.add({ key: 'set-labels', op: 'updateIssue', issueId: created.id, input: { label_ids: ['c', 'c', 'z'] } });
  await until(() => ctx.linear.writes.get('set-labels')?.status === 'uncertain');
  ctx.fake.data.issues[0].labelIds = ['z', 'c'];
  ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'set-labels')).ok, true); assert.equal(ctx.fake.requests('UpdateIssue').length, 2);
  ctx.fake.dropReplyAfterApplying('UpdateIssue');
  await ctx.linear.writes.add({ key: 'changed-labels', op: 'updateIssue', issueId: created.id, input: { remove_label_ids: ['c'], add_label_ids: ['x'] } });
  await until(() => ctx.linear.writes.get('changed-labels')?.status === 'uncertain'); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, 'changed-labels')).ok, true); assert.equal(ctx.fake.requests('UpdateIssue').length, 3);
});

test('8 a 5xx on one issue does not hold another issue', async t => {
  const ctx = await setup(t); ctx.fake.fail('CreateIssue', { status: 503 });
  await ctx.linear.writes.add(issue('trouble')); await until(() => ctx.linear.writes.get('trouble')?.status === 'uncertain');
  await ctx.linear.writes.add(issue('independent')); assert.equal((await settled(ctx, 'independent')).ok, true);
  assert.equal(ctx.linear.writes.get('trouble').status, 'uncertain');
});

test('13 reconnecting the same owner sends a post accepted while ended', async t => {
  const ctx = await setup(t); await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  const added = await ctx.linear.writes.add(issue('reconnect')); const pair = ctx.fake.grant();
  await ctx.linear.signin.save({ ...ctx.linear.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); assert.equal((await settled(ctx, 'reconnect')).id, added.id);
});

test('4 archived creates are found when the reply is lost', async t => {
  const ctx = await setup(t); ctx.fake.dropReplyAfterApplying('CreateIssue'); const item = await ctx.linear.writes.add(issue('archived'));
  await until(() => ctx.linear.writes.get('archived')?.status === 'uncertain'); ctx.fake.data.issues[0].archivedAt = new Date(ctx.hub.now()).toISOString();
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'archived')).id, item.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('10 offline uses saved exponential backoff and holds all issues across restart', async t => {
  const ctx = await setup(t);
  ctx.linear.reads.createIssue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.linear.writes.add(issue('offline')); await until(() => ctx.linear.writes.entries[0].retryAt > 0);
  let entry = ctx.linear.writes.entries[0]; assert.equal(entry.retryAt - ctx.hub.now(), 5000);
  ctx.advance(5000); await ctx.tick(); await until(() => ctx.linear.writes.entries[0].backoff === 20000);
  entry = ctx.linear.writes.entries[0]; assert.equal(entry.retryAt - ctx.hub.now(), 10000);
  await ctx.linear.writes.add(issue('also-waiting')); await ctx.restart(); await ctx.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0); ctx.advance(10000); await ctx.tick();
  assert.equal((await settled(ctx, 'also-waiting')).ok, true);
});

test('12 permanent refusals and a missing update settle with their respective kinds', async t => {
  const ctx = await setup(t);
  for (const [key, code, kind] of [['forbidden', 'FORBIDDEN', 'not-allowed'], ['missing', 'ENTITY_NOT_FOUND', 'not-found']]) {
    ctx.fake.fail('CreateIssue', { code }); await ctx.linear.writes.add(issue(key)); assert.equal((await settled(ctx, key)).kind, kind);
  }
  await ctx.linear.writes.add({ key: 'gone', op: 'updateIssue', issueId: 'missing-id', input: { title: 'No target' } });
  assert.equal((await settled(ctx, 'gone')).kind, 'not-found');
});

test('15 waiting entries stay private and unsent for a different owner', async t => {
  const ctx = await setup(t); await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  await ctx.linear.writes.add(issue('private')); const pair = ctx.fake.grant();
  await ctx.linear.signin.save({ ...ctx.linear.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null, person: { id: 'other', name: 'Other' } });
  let called = false; ctx.linear.writes.onSettled('private', () => { called = true; }); await ctx.tick();
  assert.equal(ctx.linear.writes.get('private'), null); assert.equal(ctx.fake.requests('CreateIssue').length, 0); assert.equal(called, false);
});

test('14 a cleared in-flight entry cannot reappear after sign-out', async t => {
  const ctx = await setup(t), original = ctx.linear.reads.createIssue.bind(ctx.linear.reads);
  let release, arrive; const gate = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
  ctx.linear.reads.createIssue = async input => { const result = await original(input); arrive(); await gate; return result; };
  ctx.linear.writes.idle = async () => {}; await ctx.linear.writes.add(issue('late')); await arrived;
  await ctx.linear.signin.signout(1); release(); await until(() => !ctx.linear.writes.sending);
  const data = JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'writes.json'), 'utf8'));
  assert.equal(data.entries.some(entry => entry.key === 'late'), false); assert.equal(ctx.fake.data.issues.length, 1);
});

test('18 unreadable storage fences an in-flight result and reconciles it later', async t => {
  const ctx = await setup(t); const hold = ctx.fake.hold('CreateIssue'); const added = await ctx.linear.writes.add(issue('unreadable-flight')); await held(hold);
  const file = path.join(ctx.dir, 'linear', 'writes.json'), before = await fs.readFile(file, 'utf8');
  ctx.linear.signin.unreadable = true; hold.release(); await until(() => !ctx.linear.writes.sending);
  assert.equal(await fs.readFile(file, 'utf8'), before);
  ctx.linear.signin.unreadable = false; await ctx.tick(); assert.equal((await settled(ctx, 'unreadable-flight')).id, added.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  let release, arrive, calls = 0; const gate = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
  ctx.linear.writes.onSettled('unreadable-flight', async () => { calls++; arrive(); if (calls === 1) await gate; });
  await arrived; const settledFile = await fs.readFile(file, 'utf8'); ctx.linear.signin.unreadable = true; release();
  await until(() => ctx.linear.writes.delivering.size === 0); assert.equal(await fs.readFile(file, 'utf8'), settledFile);
  ctx.linear.signin.unreadable = false; await ctx.tick(); await until(() => calls === 2);
});

test('17 close fences new posts immediately while shutdown waits', async t => {
  const ctx = await setup(t), close = ctx.linear.signin.close.bind(ctx.linear.signin);
  let arrive, release; const entered = new Promise(resolve => { arrive = resolve; }), gate = new Promise(resolve => { release = resolve; });
  ctx.linear.signin.close = async () => { arrive(); await gate; await close(); };
  const closing = ctx.linear.close(); await entered;
  try { await assert.rejects(ctx.linear.writes.add(issue('late-close')), e => e.kind === 'signed-out'); }
  finally { release(); await closing; }
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
});

test('4 a refused reconciliation lookup cannot settle a lost create or spin after a refused resend', async t => {
  const ctx = await setup(t);
  ctx.fake.dropReplyAfterApplying('CreateIssue');
  const item = await ctx.linear.writes.add(issue('lost-refused'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.fake.fail('Issues', { code: 'FORBIDDEN' });
  ctx.advance(5000); await ctx.tick();
  await until(() => !ctx.linear.writes.sending);
  assert.equal(ctx.linear.writes.get(item.key).status, 'uncertain');
  assert.equal(queuedEntry(ctx, item.key).retryAt, ctx.hub.now() + 10000);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);

  const resend = ctx.fake.hold('CreateIssue');
  try {
    ctx.fake.fail('Issues', { code: 'ENTITY_NOT_FOUND' });
    ctx.advance(10000); await ctx.tick(); await held(resend);
    ctx.fake.fail('Issues', { code: 'INVALID_INPUT' });
  } finally { resend.release(); }
  await until(() => !ctx.linear.writes.sending);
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
  const item = await ctx.linear.writes.add(issue('day-reset'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(5000); await ctx.linear.teams();
  const original = ctx.linear.reads.issue.bind(ctx.linear.reads);
  ctx.linear.reads.issue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.tick(); await until(() => !ctx.linear.writes.sending);
  assert.equal(queuedEntry(ctx, item.key).serverSince, undefined);
  ctx.advance(86400000); await ctx.linear.teams();
  ctx.linear.reads.issue = original; ctx.fake.fail('Issues', { code: 'FORBIDDEN' });
  await ctx.tick(); await until(() => !ctx.linear.writes.sending);
  assert.equal(queuedEntry(ctx, item.key).serverSince, ctx.hub.now());
  assert.equal(ctx.linear.writes.get(item.key).status, 'uncertain');
  ctx.advance(86400000); await ctx.linear.teams(); ctx.fake.fail('Issues', { code: 'INVALID_INPUT' });
  await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
});

test('11 successful self-lookups neither prove other calls work nor reset the failure window', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503, times: 5 });
  const item = await ctx.linear.writes.add(issue('own-lookup'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(86400000); await ctx.tick(); await until(() => !ctx.linear.writes.sending);
  assert.equal(ctx.linear.writes.get(item.key).status, 'uncertain');
  assert.equal(ctx.fake.requests('Issues').length, 1);
  ctx.advance(5000); await ctx.linear.teams(); ctx.advance(5000); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
});

test('11 answered failures before a mutation are retried and can exhaust the failure window', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('refresh', { status: 503 });
  await assert.rejects(ctx.linear.signin.renew(true), e => e instanceof LinearError && e.sent === false && e.answered === true);
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 2 });
  const item = await ctx.linear.writes.add({ key: 'preflight', op: 'updateIssue', issueId: 'target', input: { title: 'Edit' } });
  await until(() => queuedEntry(ctx, item.key)?.retryAt > ctx.hub.now());
  assert.equal(ctx.linear.writes.get(item.key).status, 'waiting');
  ctx.advance(86400000); await ctx.linear.teams(); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).kind, 'linear-error');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
});

test('11 successful signed-in reads finish while the write queue is held', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateIssue', { status: 503 });
  await ctx.linear.writes.add(issue('broken'));
  await until(() => !ctx.linear.writes.sending);
  let release;
  const heldQueue = ctx.linear.writes.exclusive(() => new Promise(resolve => { release = resolve; }));
  await until(() => release);
  let completed = false;
  const read = ctx.linear.teams().then(() => { completed = true; });
  try {
    await until(() => completed);
    assert.equal(ctx.linear.client.lastSuccessAt, ctx.hub.now());
    assert(!Object.hasOwn(await savedWrites(ctx), 'successCount'));
  } finally { release(); await heldQueue; await read; }
  await ctx.restart();
  assert.equal(ctx.linear.client.lastSuccessAt, null);
});

test('9 a failed comment create settles edits and nested replies in the same pass', async t => {
  const ctx = await setup(t);
  const parent = await ctx.linear.writes.add(issue('issue')); await settled(ctx, parent.key);
  const hold = ctx.fake.hold('CreateComment');
  const unrelated = ctx.fake.hold('CreateIssue');
  const child = await ctx.linear.writes.add(comment('comment', parent.id));
  try {
    await held(hold);
    ctx.fake.fail('CreateComment', { code: 'FORBIDDEN' });
    await ctx.linear.writes.add({ key: 'edit-child', op: 'updateComment', issueId: parent.id, input: { comment_id: child.id, body: 'Edit' } });
    await ctx.linear.writes.add(issue('unrelated'));
    let replyTo = child.id;
    for (const key of ['reply', 'nested', 'deep', 'last']) {
      replyTo = (await ctx.linear.writes.add(comment(key, parent.id, { parent_id: replyTo }))).id;
    }
    hold.release();
    await held(unrelated);
    assert.equal(ctx.linear.writes.get(child.key).kind, 'not-allowed');
    for (const key of ['edit-child', 'reply', 'nested', 'deep', 'last']) assert.equal(ctx.linear.writes.get(key).kind, 'parent-failed', key);
  } finally { hold.release(); unrelated.release(); }
  assert.equal(ctx.fake.requests('Comments').length, 0);
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
});

test('16 settlement drops input and delivery saves only the receipt in memory and on disk', async t => {
  const ctx = await setup(t);
  const added = await ctx.linear.writes.add(issue('receipt', { description: 'Issue content' }));
  await settled(ctx, added.key);
  assert(!Object.hasOwn(queuedEntry(ctx, added.key), 'input'));
  assert(!Object.hasOwn((await savedWrites(ctx)).entries[0], 'input'));
  let received;
  ctx.linear.writes.onSettled(added.key, event => { received = event; });
  await until(() => queuedEntry(ctx, added.key).delivered);
  assert.equal(received.record.description, line('Issue content'));
  const receipt = (await savedWrites(ctx)).entries[0];
  assert.deepEqual(receipt, queuedEntry(ctx, added.key));
  assert.deepEqual(Object.keys(receipt).sort(), ['delivered', 'id', 'key', 'ok', 'op', 'owner', 'settledAt', 'status']);
  assert.deepEqual(ctx.linear.writes.get(added.key), { ...added, status: 'settled', ok: true, record: null });
  await ctx.restart();
  assert.deepEqual(await ctx.linear.writes.add(issue(added.key)), added);
  assert.equal(ctx.linear.writes.get(added.key).record, null);
});

test('10 a successful read resets the saved shared offline backoff', async t => {
  const ctx = await setup(t);
  ctx.linear.reads.createIssue = async () => { throw new LinearError('offline', { sent: false }); };
  await ctx.linear.writes.add(issue('waiting'));
  await until(() => ctx.linear.writes.holdBackoff === 10000);
  assert.equal((await savedWrites(ctx)).holdBackoff, 10000);
  await ctx.linear.teams();
  await until(() => ctx.linear.writes.holdBackoff === 5000);
  assert.equal((await savedWrites(ctx)).holdBackoff, 5000);
  await ctx.restart();
  assert.equal(ctx.linear.writes.holdBackoff, 5000);
});

test('7 restart after saving sending but before issuing the request', async t => {
  const ctx = await setup(t);
  const create = ctx.linear.reads.createIssue.bind(ctx.linear.reads);
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  ctx.linear.reads.createIssue = async input => { enter(); await gate; return create(input); };
  const item = await ctx.linear.writes.add(issue('before-request'));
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
  const writes = ctx.linear.writes;
  const save = writes.save.bind(writes);
  writes.save = (entries, ...args) => {
    if (shouldFail(entries?.[0], writes.entries[0])) throw new Error('save failed');
    return save(entries, ...args);
  };
}

test('7 restart with sending saved after the post applied and the settlement save failed', async t => {
  const ctx = await setup(t);
  failSaveFor(ctx, entry => entry?.status === 'settled');
  const item = await ctx.linear.writes.add(issue('applied'));
  await until(() => !ctx.linear.writes.sending && ctx.fake.data.issues.length === 1);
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
  const item = await ctx.linear.writes.add(issue('uncertain'));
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
  const item = await ctx.linear.writes.add(issue('resend'));
  await until(() => queuedEntry(ctx, item.key)?.status === 'uncertain');
  ctx.advance(5000); await ctx.tick(); await until(() => !ctx.linear.writes.sending);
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
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  const item = await ctx.linear.writes.add(issue('waiting-result'));
  assert.equal((await savedWrites(ctx)).entries[0].status, 'waiting');
  await ctx.restart();
  await ctx.linear.signin.save({ ...ctx.linear.signin.record, ...pair, expires_at: ctx.hub.now() + 86400000, ended: null });
  await ctx.tick(); await settled(ctx, item.key);
  const saved = (await savedWrites(ctx)).entries[0];
  assert.equal(saved.status, 'settled'); assert.equal(saved.delivered, undefined);
  await ctx.restart();
  let result;
  ctx.linear.writes.onSettled(item.key, event => { result = event; }); await until(() => result);
  assert.equal(result.id, item.id); assert.equal(result.ok, true); assert.equal(result.record.id, item.id);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.deepEqual(ctx.fake.data.issues.map(row => row.id), [item.id]);
});

test('10 a 429 pauses reads and all queued posts across a restart without a lookup', async t => {
  const ctx = await setup(t);
  ctx.fake.limit({ retryAfter: 20 });
  await ctx.linear.writes.add(issue('limited'));
  await until(() => queuedEntry(ctx, 'limited')?.retryAt > ctx.hub.now());
  await ctx.linear.writes.add(issue('behind-limit'));
  await ctx.restart();
  assert.equal(ctx.linear.writes.get('limited').status, 'waiting');
  await assert.rejects(ctx.linear.teams(), e => e.kind === 'busy' && e.retry_at === ctx.hub.now() + 20000);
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
  const item = await ctx.linear.writes.add(issue('limited-now'));
  await until(() => !ctx.linear.writes.sending);
  assert.equal(ctx.linear.writes.get(item.key).status, 'waiting');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  const firstRetry = queuedEntry(ctx, item.key).retryAt;
  assert(firstRetry > ctx.hub.now());
  ctx.advance(firstRetry - ctx.hub.now()); await ctx.tick(); await until(() => !ctx.linear.writes.sending);
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
  ctx.advance(queuedEntry(ctx, item.key).retryAt - ctx.hub.now()); await ctx.tick();
  assert.equal((await settled(ctx, item.key)).id, item.id);
  assert.equal(ctx.fake.requests('Issues').length, 0);
});

test('undelivered results wait until their owner returns', async t => {
  const ctx = await setup(t), original = structuredClone(ctx.linear.signin.record);
  const first = await ctx.linear.writes.add(issue('owner-result')); await settled(ctx, first.key);
  const expired = await ctx.linear.writes.add(issue('owner-expired')); await settled(ctx, expired.key);
  await ctx.linear.signin.save({ ...original, person: { id: 'other', name: 'Other' } });
  const received = [];
  ctx.linear.writes.onSettled('owner-result', result => received.push(result));
  ctx.linear.writes.onSettled('owner-expired', result => received.push(result));
  await ctx.tick(); assert.deepEqual(received, []);
  await ctx.linear.signin.save(original); await ctx.tick();
  await until(() => received.length === 2);
  assert.deepEqual(received.map(result => result.id).sort(), [first.id, expired.id].sort());
});

test('an undelivered result is discarded at 30 days while another owner is signed in', async t => {
  const ctx = await setup(t), original = structuredClone(ctx.linear.signin.record);
  const item = await ctx.linear.writes.add(issue('expires-undelivered')); await settled(ctx, item.key);
  await ctx.linear.signin.save({ ...original, person: { id: 'other', name: 'Other' } });
  const received = []; ctx.linear.writes.onSettled(item.key, result => received.push(result));
  await ctx.tick(); assert.deepEqual(received, []);
  ctx.advance(30 * 86400000); await ctx.tick();
  await ctx.linear.signin.save(original); await ctx.tick();
  assert.deepEqual(received, []); assert.equal(ctx.linear.writes.get(item.key), null);
  assert.equal(queuedEntry(ctx, item.key), undefined);
});

test('one failing post doubles its retry delay up to five minutes', async t => {
  const ctx = await setup(t);
  ctx.linear.reads.createIssue = async () => { throw new LinearError('linear-error', { sent: false, answered: true }); };
  const item = await ctx.linear.writes.add(issue('retry-cap'));
  for (const delay of [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000]) {
    await until(() => !ctx.linear.writes.sending && queuedEntry(ctx, item.key)?.retryAt > ctx.hub.now());
    assert.equal(queuedEntry(ctx, item.key).retryAt - ctx.hub.now(), delay);
    ctx.advance(delay); await ctx.tick();
  }
});

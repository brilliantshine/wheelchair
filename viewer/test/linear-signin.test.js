'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { Linear } = require('../app/linear');
const { seedWorkspace, startService } = require('./helpers/linear-service');
const PROJECT = JSON.stringify(['hub', '/project']);
const { startFakeLinear } = require('./helpers/linear');
const { runDir } = require('../../test-support/run-dir');

const ORIGIN = 'http://127.0.0.1:4567';
const SERVED = 'https://invented.example.invalid';
async function setup(t, options = {}) {
  let time = 1800000000000;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-'));
  const fake = await startFakeLinear({ now });
  const hub = { stateDir: dir, now, state: new State(dir, now), revisions: 0, bumpSettingsRevision() { this.revisions++; } };
  const machine = { name: 'hub' }; hub.state.machines = async () => ({ hub: machine }); hub.state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const fakeWorkspace = { id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: 'invented-client', person: { id: 'person', name: 'Person' }, grant: () => fake.grant() };
  fake.identity(fakeWorkspace.person, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  await seedWorkspace(hub, fakeWorkspace, options.origins ?? { served: SERVED, loopback: ORIGIN });
  const create = async (origins = options.origins ?? { served: SERVED, loopback: ORIGIN }) => startService(hub, fake, origins);
  let service = await create();
  await service.projects.move({ machine: 'hub', path: '/project' }, { from: null, to: 'workspace', waiting: 0 });
  const restart = async origins => { await service.close(); service = await create(origins); return service; };
  t.after(async () => { await service.close(); await fake.close(); });
  return { dir, fake, hub, get service() { return service; }, get linear() { return service.items.get('workspace'); }, restart, advance(ms) { time += ms; } };
}
async function connect() {}
async function waitHeld(hold) {
  let timer;
  try { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request was not sent')), 1000); })]); }
  finally { clearTimeout(timer); }
}
const saved = (ctx, name) => fs.readFile(path.join(ctx.dir, 'linear', 'workspaces', 'workspace', `${name}.json`), 'utf8');
const owner = linear => ({ workspace_id: linear.signin.identity().workspace.id, person_id: linear.signin.identity().person.id });
async function seedWrites(ctx, entries) {
  const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', 'writes.json'); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, JSON.stringify({ version: 1, entries }), { mode: 0o600 }); await ctx.linear.writes.init();
}
const entry = (owner, status = 'waiting') => ({ key: 'key', id: 'invented-id', op: 'createIssue', project: PROJECT, owner, status, ...(status === 'waiting' ? { issueId: 'invented-id', input: { team_id: 'invented-team', title: 'Invented issue' }, retryAt: 0, backoff: 5000 } : { settledAt: 1800000000000, ok: false, kind: 'invalid' }) });

test('12 due renewal runs on tick and shares concurrent calls', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000);
  const hold = ctx.fake.hold('refresh'); const tick = ctx.linear.tick(); await waitHeld(hold);
  const calls = [ctx.linear.reads.viewer(), ctx.linear.reads.viewer()]; hold.release(); await tick; await Promise.all(calls); assert.equal(ctx.fake.requests('refresh').length, 1);
  ctx.advance(23 * 3600000); await ctx.linear.reads.viewer(); assert.equal(ctx.fake.requests('refresh').length, 2);
});

test('13 interrupted and lost renewal replies retry with the old refresh token', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000);
  const original = JSON.parse(await saved(ctx, 'signin')); const firstSave = ctx.linear.signin.save.bind(ctx.linear.signin);
  ctx.linear.signin.save = async value => { await firstSave(value); if (value.renewing_since) throw new Error('injected stop'); };
  await ctx.linear.tick(); assert.equal(ctx.fake.requests('refresh').length, 0); await ctx.restart(); await ctx.linear.tick();
  assert.equal(ctx.fake.requests('refresh')[0].body.refresh_token, original.refresh_token);
  ctx.advance(23 * 3600000); const beforeDrop = JSON.parse(await saved(ctx, 'signin')); ctx.fake.dropReplyAfterApplying('refresh');
  await ctx.linear.tick(); assert.equal(JSON.parse(await saved(ctx, 'signin')).refresh_token, beforeDrop.refresh_token); assert(JSON.parse(await saved(ctx, 'signin')).renewing_since);
  await ctx.restart(); await ctx.linear.tick(); assert.notEqual(JSON.parse(await saved(ctx, 'signin')).refresh_token, beforeDrop.refresh_token);
  assert.equal(ctx.fake.requests('refresh')[1].body.refresh_token, ctx.fake.requests('refresh')[2].body.refresh_token);
});

test('14 temporary renewal failures back off and keep access', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000);
  for (const delay of [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000]) {
    ctx.fake.fail('refresh', { status: 503 }); await ctx.linear.tick();
    assert.equal(ctx.linear.status().state, 'trouble'); assert.equal(ctx.linear.status().retry_at, ctx.hub.now() + delay);
    const calls = ctx.fake.requests('refresh').length; await ctx.linear.reads.viewer(); assert.equal(ctx.fake.requests('refresh').length, calls); ctx.advance(delay);
  }
});

test('15 invalid grants and repeated authorization failures end with the correct reason', async t => {
  for (const [code, reason] of [['invalid_grant', 'expired'], ['invalid_client', 'registration']]) {
    const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); ctx.fake.fail('refresh', { status: 400, body: { error: code } });
    await ctx.linear.tick(); assert.equal(ctx.linear.status().reason, reason); assert(!('access_token' in JSON.parse(await saved(ctx, 'signin'))));
  }
  const ctx = await setup(t); await connect(ctx); ctx.fake.revokeAll();
  await assert.rejects(ctx.linear.reads.viewer()); assert.equal(ctx.linear.status().reason, 'expired');
  const other = await setup(t); await connect(other); other.fake.fail('Viewer', { status: 401, body: {}, times: 2 });
  await assert.rejects(other.linear.reads.viewer()); assert.equal(other.linear.status().reason, 'revoked');
});

test('16 first tick after a clock jump renews', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); await ctx.linear.tick(); assert.equal(ctx.fake.requests('refresh').length, 1);
});

test('17 checks are background, rate limited, and retried after trouble', async t => {
  const ctx = await setup(t); await connect(ctx); const initial = ctx.fake.requests('Viewer').length;
  ctx.linear.status(); assert.equal(ctx.fake.requests('Viewer').length, initial);
  ctx.fake.fail('Viewer', { status: 503 }); await ctx.linear.check(); await ctx.linear.checkPromise;
  assert.equal(ctx.linear.status().state, 'trouble'); const count = ctx.fake.requests('Viewer').length;
  await ctx.linear.check(); if (ctx.linear.checkPromise) await ctx.linear.checkPromise; assert.equal(ctx.fake.requests('Viewer').length, count);
  ctx.advance(5000); await ctx.linear.tick(); if (ctx.linear.checkPromise) await ctx.linear.checkPromise;
  assert.equal(ctx.linear.status().state, 'connected'); assert.equal(ctx.fake.requests('Viewer').length, count + 1);
  await ctx.linear.check(); if (ctx.linear.checkPromise) await ctx.linear.checkPromise; assert.equal(ctx.fake.requests('Viewer').length, count + 1);
  ctx.advance(30000); await ctx.linear.check(); if (ctx.linear.checkPromise) await ctx.linear.checkPromise;
  assert.equal(ctx.fake.requests('Viewer').length, count + 2);
});

test('18 sign-out checks the count, revokes once and settles waiting writes', async t => {
  const ctx = await setup(t); await connect(ctx); const own = owner(ctx.linear);
  await seedWrites(ctx, [entry(own), { ...entry(own, 'settled'), key: 'settled' }]);
  const before = await saved(ctx, 'signin'); await assert.rejects(ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }), e => e.status === 409 && e.waiting === 1);
  assert.equal(await saved(ctx, 'signin'), before); assert.equal(ctx.fake.requests('revoke').length, 0);
  assert.equal(await ctx.linear.signin.signout({ waiting: 1, projects: [PROJECT] }), true); assert.equal(ctx.fake.requests('revoke').length, 1);
  assert.equal(ctx.linear.signedIn(), false); await ctx.linear.writes.tick();
  const entries = JSON.parse(await saved(ctx, 'writes')).entries;
  assert.deepEqual(entries.map(e => e.key), ['key', 'settled']); assert.equal(entries[0].kind, 'workspace-changed'); assert.equal(entries[0].status, 'settled'); assert(!Object.hasOwn(entries[0], 'input')); assert(await saved(ctx, 'registration'));
  const other = await setup(t); await connect(other); other.fake.fail('revoke', { status: 503 }); assert.equal(await other.linear.signin.signout({ waiting: 0, projects: [PROJECT] }), false); assert.equal(other.linear.signedIn(), false);
});

test('sign-out reports an already revoked token could not be told', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.revokeAll();
  assert.equal(await ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }), false);
  assert.equal(ctx.linear.signedIn(), false);
});

test('19 sign-out waits for sent renewal but bypasses a paused client', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh');
  const renewal = ctx.linear.tick(); await waitHeld(hold); const signout = ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }); assert.equal(ctx.fake.requests('revoke').length, 0);
  hold.release(); await renewal; assert.equal(await signout, true);
  const other = await setup(t); await connect(other); other.advance(23 * 3600000); other.linear.client.pause('60'); await other.linear.tick();
  assert.equal(await other.linear.signin.signout({ waiting: 0, projects: [PROJECT] }), true); assert.equal(other.fake.requests('refresh').length, 0); assert.equal(other.fake.requests('revoke').length, 1);
});

test('20 restart finishes each interrupted sign-out step and preserves settled keys', async t => {
  for (const step of ['revoke', 'clear', 'remove']) {
    const ctx = await setup(t); await connect(ctx); const own = owner(ctx.linear);
    await seedWrites(ctx, [entry(own), { ...entry(own, 'settled'), key: 'kept' }]);
    if (step === 'revoke') ctx.linear.writes.idle = async () => { throw new Error('injected stop'); };
    if (step === 'clear') ctx.linear.writes.clearWaiting = async () => { throw new Error('injected stop'); };
    if (step === 'remove') ctx.linear.signin.remove = async () => { throw new Error('injected stop'); };
    await assert.rejects(ctx.linear.signin.signout({ waiting: 1, projects: [PROJECT] })); assert.equal(ctx.linear.status().state, 'signing-out');
    await ctx.restart(); await ctx.linear.tick();
    const entries = JSON.parse(await saved(ctx, 'writes')).entries;
    assert.deepEqual(entries.map(e => e.key), ['key', 'kept']); assert.equal(entries[0].kind, 'workspace-changed'); assert.equal(entries[0].status, 'settled'); assert(!Object.hasOwn(entries[0], 'input'));
    await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  }
});

test('21 malformed files survive startup and sign-out clears them', async t => {
  for (const name of ['registration', 'signin', 'writes']) {
    const ctx = await setup(t); await fs.mkdir(path.join(ctx.dir, 'linear'), { recursive: true, mode: 0o700 }); const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', `${name}.json`);
    await fs.writeFile(file, '{broken'); await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), '{broken');
    await ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }); await assert.rejects(fs.readFile(file), e => e.code === 'ENOENT');
  }
});

test('22 revision changes only when status changes', async t => {
  const ctx = await setup(t); const before = ctx.hub.revisions; await ctx.service.changed(); assert.equal(ctx.hub.revisions, before);
  await ctx.linear.signin.end('expired'); assert.equal(ctx.hub.revisions, before + 1); await ctx.service.changed(); assert.equal(ctx.hub.revisions, before + 1);
});

test('23 status contains exactly the public fields', async t => {
  const ctx = await setup(t); assert.deepEqual(Object.keys(ctx.linear.status()), ['state', 'reason', 'since', 'retry_at', 'waiting']);
});

test('24 closing during renewal prevents later writes', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh'); const tick = ctx.linear.tick(); await waitHeld(hold);
  await ctx.linear.close(); const before = await saved(ctx, 'signin'); hold.release(); await tick; assert.equal(await saved(ctx, 'signin'), before);
});

test('25 idle service without origins creates no Linear folder or requests', async t => {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-idle-'));
  const hub = { stateDir: dir, now: Date.now, state: new State(dir, Date.now), bumpSettingsRevision() {} };
  const service = new Linear(hub, {}); t.after(() => service.close()); await service.init(); service.tick();
  assert.deepEqual(service.registration.addresses, []); assert.deepEqual(await service.workspaces(), []);
  await assert.rejects(fs.stat(path.join(dir, 'linear')), e => e.code === 'ENOENT');
});

test('renewal save failure retries the old token after restart', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000);
  const savedBefore = JSON.parse(await saved(ctx, 'signin')); const original = ctx.linear.signin.save.bind(ctx.linear.signin); let calls = 0;
  ctx.linear.signin.save = async value => { if (++calls === 2) throw new Error('injected failure'); return original(value); };
  await ctx.linear.tick(); assert.equal(JSON.parse(await saved(ctx, 'signin')).refresh_token, savedBefore.refresh_token);
  await ctx.restart(); await ctx.linear.tick(); assert.equal(ctx.fake.requests('refresh')[1].body.refresh_token, savedBefore.refresh_token);
  assert.notEqual(JSON.parse(await saved(ctx, 'signin')).refresh_token, savedBefore.refresh_token);
});

test('a successful check does not bypass renewal backoff', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); ctx.fake.fail('refresh', { status: 503 }); await ctx.linear.tick();
  const calls = ctx.fake.requests('refresh').length; await ctx.linear.check(); if (ctx.linear.checkPromise) await ctx.linear.checkPromise;
  assert.equal(ctx.fake.requests('refresh').length, calls); await ctx.linear.tick(); assert.equal(ctx.fake.requests('refresh').length, calls);
});

test('restart completes sign-out after waiting writes were settled', async t => {
  const ctx = await setup(t); await connect(ctx); const own = owner(ctx.linear); await seedWrites(ctx, [entry(own), { ...entry(own, 'settled'), key: 'kept' }]);
  ctx.linear.signin.remove = async () => { throw new Error('injected stop'); }; await assert.rejects(ctx.linear.signin.signout({ waiting: 1, projects: [PROJECT] })); await ctx.restart(); await ctx.linear.tick();
  const entries = JSON.parse(await saved(ctx, 'writes')).entries;
  assert.deepEqual(entries.map(e => e.key), ['key', 'kept']); assert.equal(entries[0].kind, 'workspace-changed'); assert.equal(entries[0].status, 'settled'); assert(!Object.hasOwn(entries[0], 'input')); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
});

test('agent attribution requires a final paragraph and is added only once', () => {
  const { AGENT_LINE, withAgentLine, isAgentWritten } = require('../app/linear/writes');
  assert.equal(withAgentLine('hello'), `hello\n\n${AGENT_LINE}`); assert.equal(withAgentLine(withAgentLine('hello')), `hello\n\n${AGENT_LINE}`);
  assert.equal(isAgentWritten(`prefix ${AGENT_LINE}`), false); assert.equal(isAgentWritten(`hello\n\n${AGENT_LINE}`), true);
});

test('wrong-shape persisted records report unreadable without replacing bytes', async t => {
  for (const [name, data] of [['registration', { client_id: 'lin_invented', addresses: [] }], ['signin', { person: {}, workspace: {} }], ['writes', { version: 1, entries: [{}] }]]) {
    const ctx = await setup(t); const file = path.join(ctx.dir, 'linear', 'workspaces', 'workspace', `${name}.json`); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); const bytes = JSON.stringify(data); await fs.writeFile(file, bytes);
    await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), bytes);
  }
});

test('concurrent rejected tokens share renewal and stale final rejection keeps the new account', async t => {
  const ctx = await setup(t); await connect(ctx); const old = ctx.linear.signin.record.access_token;
  const tokens = await Promise.all([ctx.linear.signin.rejected(old), ctx.linear.signin.rejected(old)]);
  assert.equal(tokens[0], tokens[1]); assert.equal(ctx.fake.requests('refresh').length, 1);
  assert.equal(await ctx.linear.signin.rejected(old, { final: true }), tokens[0]); assert.equal(ctx.linear.status().state, 'connected');
});

test('the real hub timer renews and close waits for in-flight Linear work', async t => {
  const { Hub } = require('../app/hub'); const ctx = await setup(t); await connect(ctx); await ctx.linear.close(); ctx.advance(23 * 3600000);
  const hub = new Hub({ stateDir: ctx.dir, now: ctx.hub.now, origins: { loopback: ORIGIN }, linearTickInterval: 10, codeVersion: 'invented' });
  hub.linear.baseUrl = ctx.fake.url; const hold = ctx.fake.hold('refresh'); t.after(async () => { hold.release(); await hub.close(); });
  await hub.init(); await waitHeld(hold); await hub.close(); const before = await saved(ctx, 'signin'); hold.release();
  assert.equal(await saved(ctx, 'signin'), before); assert.equal(ctx.fake.requests('refresh').length, 1);
});

test('an existing Linear folder is made owner-only before use', async t => {
  const ctx = await setup(t); const root = path.join(ctx.dir, 'linear'), parent = path.join(root, 'workspaces'), dir = path.join(parent, 'workspace');
  for (const folder of [root, parent, dir]) await fs.chmod(folder, 0o755);
  await ctx.restart(); for (const folder of [root, parent, dir]) assert.equal((await fs.stat(folder)).mode & 0o777, 0o700);
});

test('startup does not wait for a revoke and a later tick retries a failed delete', async t => {
  const { Hub } = require('../app/hub'); const ctx = await setup(t); await connect(ctx);
  ctx.linear.signin.remove = async () => { throw new Error('injected delete failure'); }; await assert.rejects(ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }));
  await ctx.linear.close(); const hold = ctx.fake.hold('revoke');
  const hub = new Hub({ stateDir: ctx.dir, now: ctx.hub.now, origins: { loopback: ORIGIN }, codeVersion: 'invented' });
  hub.linear.baseUrl = ctx.fake.url; t.after(async () => { hold.release(); await hub.close(); });
  let timer;
  try { await Promise.race([hub.init(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('hub startup waited for revoke')), 1000); })]); } finally { clearTimeout(timer); }
  await waitHeld(hold); assert.notEqual(hub.linear.items.get('workspace').status().state, 'connected');
  const workspace = hub.linear.items.get('workspace'); const original = workspace.signin.remove.bind(workspace.signin); let attempts = 0;
  workspace.signin.remove = async () => { if (++attempts === 1) throw new Error('injected delete failure'); return original(); };
  hold.release(); await workspace.ticking; assert.equal(attempts, 1); assert.notEqual(hub.linear.items.get('workspace').status().state, 'connected');
  hub.linear.tick(); await workspace.ticking; assert.equal(attempts, 2); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
});

test('token errors are fixed LinearErrors and say the caller was not sent', async t => {
  const { LinearError } = require('../app/linear/client'); const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000);
  ctx.linear.signin.save = async () => { throw new Error('/invented/private/path'); };
  for (const call of [() => ctx.linear.signin.accessToken(), () => ctx.linear.signin.rejected(ctx.linear.signin.record.access_token), () => ctx.linear.signin.rejected(ctx.linear.signin.record.access_token, { final: true })]) {
    await assert.rejects(call(), error => error instanceof LinearError && error.sent === false && !error.message.includes('/invented/private/path'));
  }
});

test('closing during revoke preserves sign-out intent for the next start', async t => {
  const ctx = await setup(t); await connect(ctx); const hold = ctx.fake.hold('revoke');
  const signout = ctx.linear.signin.signout({ waiting: 0, projects: [PROJECT] }); await waitHeld(hold); await ctx.linear.close(); await signout;
  assert.equal(JSON.parse(await saved(ctx, 'signin')).signing_out, true); hold.release(); await ctx.restart();
  assert.notEqual(ctx.linear.status().state, 'connected'); await ctx.linear.tick(); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  assert.equal(ctx.fake.requests('revoke').length, 2);
});

test('startup survives a chmod failure and retries on tick', async t => {
  const ctx = await setup(t); await connect(ctx); await ctx.linear.close();
  const chmod = fs.chmod; const dir = path.join(ctx.dir, 'linear', 'workspaces', 'workspace');
  try {
    fs.chmod = async (file, mode) => { if (file === dir) throw new Error('injected chmod failure'); return chmod(file, mode); };
    await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable');
  } finally { fs.chmod = chmod; }
  await ctx.linear.tick(); assert.equal(ctx.linear.status().state, 'connected');
});


async function approval(service, input, origin = ORIGIN) {
  const url = await service.attempts.start(input, origin);
  const response = await fetch(url, { redirect: 'manual' });
  const result = new URL(response.headers.get('location'));
  return { url: new URL(url), state: result.searchParams.get('state'), code: result.searchParams.get('code'), error: result.searchParams.get('error') };
}

test('new sign-in uses PKCE, saves a workspace and shares repeated returns', async t => {
  const x = await setup(t), { service, fake } = x;
  const input = { project: { machine: 'hub', path: '/with spaces' }, client_id: 'invented-client', from: null, waiting: 0 };
  const a = await approval(service, input, SERVED);
  assert.equal(a.url.searchParams.get('redirect_uri'), `${SERVED}/wheelchair/app/linear-return`);
  assert.equal(a.url.searchParams.get('code_challenge_method'), 'S256'); assert.equal(a.url.searchParams.get('scope'), 'read,write');
  assert.equal(a.url.searchParams.get('prompt'), 'consent');
  const [one, two] = await Promise.all([service.attempts.returned(a, SERVED), service.attempts.returned(a, SERVED)]);
  assert.deepEqual(one, two); assert.equal(one.outcome, 'connected');
  assert.equal(one.next, '/wheelchair/app/projects?machine=hub&project=%2Fwith%20spaces&tab=settings#linear');
  assert.equal(fake.requests('token').length, 1); assert.equal((await service.projectView(input.project)).workspace.id, 'workspace');
  assert.equal((await service.projectView(input.project)).setup, null);
});

test('cancelled, refused, unknown, expired and replaced attempts keep their notices', async t => {
  const x = await setup(t), { service, fake } = x;
  const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  fake.denyNext('access_denied'); let a = await approval(service, input);
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'cancelled');
  assert.equal((await service.projectView(input.project)).notice.kind, 'cancelled');
  fake.denyNext('other'); a = await approval(service, input);
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'refused');
  a = await approval(service, input); x.advance(600001);
  const expired = await service.attempts.returned(a, ORIGIN);
  assert.equal(expired.outcome, 'start-again'); assert.match(expired.next, /project=%2Fnew/);
  assert.equal((await service.attempts.returned({ state: 'unknown' }, ORIGIN)).next, '/wheelchair/app/settings#linear');
  const old = await approval(service, input); await approval(service, input);
  assert.equal((await service.attempts.returned(old, ORIGIN)).outcome, 'start-again');
  assert.equal((await service.projectView(input.project)).notice.kind, 'unfinished');
  assert.deepEqual((await service.projectView(input.project)).setup, { client_id: 'invented-client' });
  await x.restart(); assert.deepEqual((await x.service.projectView(input.project)).setup, { client_id: 'invented-client' });
});

test('different person is refused and reconnect retains the existing person', async t => {
  const x = await setup(t), { service, fake } = x;
  const before = service.items.get('workspace').signin.record;
  fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  const a = await approval(service, input); const result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'different-person'); assert.equal(fake.requests('revoke').length, 1);
  assert.equal(service.items.get('workspace').signin.record.access_token, before.access_token);
  assert.deepEqual((await service.projectView(input.project)).notice, { kind: 'different-person', person: { name: 'Other' }, workspace: { name: 'Workspace' }, other_person: { name: 'Person' }, other_workspace: null });
});

test('a new workspace is saved even when the project choice becomes stale', async t => {
  const x = await setup(t), { service, fake } = x;
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const project = { machine: 'hub', path: '/project' };
  const a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 0 });
  await service.projects.move(project, { from: 'workspace', to: null, waiting: 0 });
  const result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'choose-again'); assert.equal(service.projects.current(PROJECT), null);
  assert.equal(service.items.get('new-space').signin.record.person.id, 'new-person');
  assert.deepEqual((await service.projectView(project)).notice.workspace, { name: 'New Space' });
});

test('a sign-in that moves the project reports the lost workspace after its locks are released', async t => {
  const x = await setup(t), { service, fake } = x, lost = [];
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const a = await approval(service, { project: { machine: 'hub', path: '/project' }, client_id: 'client-new', from: 'workspace', waiting: 0 });
  let timer;
  service.onWorkspaceLost(async key => {
    const locks = Promise.all([service.items.get('new-space').signin.exclusive(() => {}), service.attempts.exclusive(() => {}), service.projects.exclusive(() => {})]);
    lost.push([key, await Promise.race([locks.then(() => 'free'), new Promise(resolve => { timer = setTimeout(() => resolve('held'), 2000); })])]);
    clearTimeout(timer);
  });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.deepEqual(lost, [[PROJECT, 'free']]);
});

test('signing out the old workspace adjusts an open move but signing out its target rejects the pair', async t => {
  const x = await setup(t), { service, fake } = x;
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const project = { machine: 'hub', path: '/project' };
  let a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 0 });
  await service.items.get('workspace').signin.signout({ waiting: 0, projects: [PROJECT] });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.equal(service.projects.current(PROJECT), 'new-space');
  a = await approval(service, { project, client_id: 'client-new', from: 'new-space', waiting: 0 });
  await service.items.get('new-space').signin.signout({ waiting: 0, projects: [PROJECT] });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'start-again');
  assert.equal(service.items.get('new-space').signedIn(), false); assert.equal(fake.requests('revoke').length, 3);
});

test('reconnect requires an ended workspace and saves a replacement client only on success', async t => {
  const x = await setup(t), { service, fake } = x, workspace = service.items.get('workspace');
  await assert.rejects(service.attempts.start({ workspace_id: 'workspace' }, ORIGIN), e => e.status === 409);
  await workspace.signin.end('registration');
  await assert.rejects(service.attempts.start({ workspace_id: 'workspace' }, ORIGIN), e => e.status === 400 && e.message === 'Enter a client ID first');
  fake.denyNext('access_denied');
  let a = await approval(service, { workspace_id: 'workspace', client_id: 'invented-client', project: { machine: 'hub', path: '/project' } });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'cancelled');
  assert.equal((await service.workspaces())[0].notice.kind, 'cancelled');
  a = await approval(service, { workspace_id: 'workspace', client_id: 'invented-client', project: { machine: 'hub', path: '/project' } });
  const result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'connected'); assert.match(result.next, /project=%2Fproject/);
  assert.equal(workspace.status().state, 'connected'); assert.equal((await service.workspaces())[0].notice, null);
});

test('a held exchange replaced by a new attempt saves nothing and close waits for the exchange', async t => {
  const x = await setup(t), { service, fake } = x;
  const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  const a = await approval(service, input), hold = fake.hold('token');
  const returning = service.attempts.returned(a, ORIGIN); await waitHeld(hold);
  await approval(service, input);
  hold.release(); assert.equal((await returning).outcome, 'start-again');
  assert.equal(service.projects.current(JSON.stringify(['hub', '/new'])), null);
  const b = await approval(service, input), hold2 = fake.hold('token');
  const returning2 = service.attempts.returned(b, ORIGIN); await waitHeld(hold2);
  let closed = false; const closing = service.close().then(() => { closed = true; }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false); hold2.release(); await returning2; await closing; assert.equal(closed, true);
});

test('a changed waiting count yields choose-again and a disconnected project goes to main settings', async t => {
  const x = await setup(t), { service, fake, linear, hub } = x;
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const project = { machine: 'hub', path: '/project' };
  await linear.signin.end('expired');
  let a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 0 });
  await linear.writes.add(PROJECT, { key: 'new-waiting', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'choose-again');
  assert.equal(service.projects.current(PROJECT), 'workspace'); assert.equal(service.items.get('new-space').signedIn(), true);
  a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 1 });
  hub.state.settings = async () => ({ agy_order_split: true, disconnected_projects: [project] });
  const result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'connected'); assert.equal(result.next, '/wheelchair/app/settings#linear');
  assert.equal(service.projects.current(PROJECT), 'workspace');
});

test('stale choice and waiting count reject a new attempt without changing setup', async t => {
  const x = await setup(t), { service, linear } = x, project = { machine: 'hub', path: '/project' };
  await linear.signin.end('expired');
  await linear.writes.add(PROJECT, { key: 'waiting', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
  const before = await fs.readFile(service.projects.file, 'utf8');
  for (const [from, waiting] of [[null, 1], ['workspace', 0]]) {
    await assert.rejects(service.attempts.start({ project, client_id: 'invented-client', from, waiting }, ORIGIN), e => e.status === 409 && e.workspace_id === 'workspace' && e.waiting === 1);
    assert.equal(await fs.readFile(service.projects.file, 'utf8'), before);
  }
  await assert.rejects(service.attempts.start({ project, client_id: 'lin_api_secret', from: 'workspace', waiting: 1 }, ORIGIN), e => e.status === 400 && !e.message.includes('secret'));
  assert.equal(await fs.readFile(service.projects.file, 'utf8'), before);
});

test('a failed choice save retains its existing project notice', async t => {
  const x = await setup(t), { service, hub, fake } = x;
  const project = { machine: 'hub', path: '/new' }, key = JSON.stringify(['hub', '/new']);
  fake.denyNext('access_denied'); const a = await approval(service, { project, client_id: 'invented-client', from: null, waiting: 0 });
  await service.attempts.returned(a, ORIGIN); const original = hub.state.queued.bind(hub.state);
  hub.state.queued = (file, work) => file === service.projects.file ? Promise.reject(new Error('save failed')) : original(file, work);
  await assert.rejects(service.projects.move(project, { from: null, to: 'workspace', waiting: 0 }));
  assert.equal(service.attempts.projectNotice(key).kind, 'cancelled');
  hub.state.queued = original;
  await service.projects.move(project, { from: null, to: 'workspace', waiting: 0 });
  assert.equal(service.attempts.projectNotice(key), null);
});

test('reconnect to a different workspace saves only an existing same-person sign-in', async t => {
  const x = await setup(t), { service, fake, hub } = x;
  const other = fake.workspace({ id: 'other-space', name: 'Other Space', clientId: 'other-client', person: { id: 'other', name: 'Other' } });
  await seedWorkspace(hub, other, { served: SERVED, loopback: ORIGIN }); await service.createWorkspace(other.id);
  const original = service.items.get('other-space').signin.record.access_token;
  await service.items.get('workspace').signin.end('expired');
  other.signInAs({ id: 'third', name: 'Third' }); fake.landIn(other); let a = await approval(service, { workspace_id: 'workspace' });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'different-workspace');
  assert.equal(service.items.get('other-space').signin.record.access_token, original);
  assert.equal(fake.requests('revoke').length, 1);
  assert.deepEqual((await service.workspaces()).find(w => w.id === 'workspace').notice.other_workspace, { name: 'Other Space' });
  other.signInAs({ id: 'other', name: 'Other' }); fake.landIn(other);
  a = await approval(service, { workspace_id: 'workspace' });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'different-workspace');
  assert.notEqual(service.items.get('other-space').signin.record.access_token, original);
  assert.equal(fake.requests('revoke').length, 1);
});

test('a refused pair revoke holds no workspace and exchanged credentials remain redacted', async t => {
  const x = await setup(t), { service, fake } = x;
  fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  const a = await approval(service, input), identityHold = fake.hold('Viewer');
  const returning = service.attempts.returned(a, ORIGIN); await waitHeld(identityHold);
  assert.equal(service.attempts.secrets().length, 2);
  assert(service.attempts.secrets().every(secret => service.secretsToRedact().includes(secret)));
  const revokeHold = fake.hold('revoke'); identityHold.release(); await waitHeld(revokeHold);
  const workspace = service.items.get('workspace');
  let timer;
  try { await Promise.race([workspace.signin.exclusive(async () => {}), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('workspace held')), 1000); })]); }
  finally { clearTimeout(timer); revokeHold.release(); }
  assert.equal((await returning).outcome, 'different-person');
});

test('registration link and address acknowledgement survive sign-out', async t => {
  const x = await setup(t), { service, linear } = x;
  const link = new URL(service.registration.link());
  assert.equal(link.searchParams.get('oauth.client_name'), 'Wheelchair');
  assert.equal(link.searchParams.get('developer.name'), 'Wheelchair');
  assert.equal(link.searchParams.get('oauth.grant_types'), 'authorization_code');
  assert.deepEqual(link.searchParams.getAll('oauth.redirect_uris'), [`${SERVED}/wheelchair/app/linear-return`, `${ORIGIN}/wheelchair/app/linear-return`]);
  linear.registration.record.addresses = []; assert.equal(linear.registration.changed().missing.length, 2);
  await linear.registration.added(); assert.equal(linear.registration.changed(), null);
  await linear.signin.signout({ waiting: 0, projects: [PROJECT] });
  const view = await service.projectView({ machine: 'hub', path: '/project' });
  assert(view.remembered.some(r => r.name === 'Workspace' && r.client_id === 'invented-client'));
});

test('unreadable sign-in preserves another person’s posts if saving fails and drops them after success', async t => {
  const x = await setup(t), { service, linear, hub } = x;
  await linear.signin.end('expired');
  await linear.writes.add(PROJECT, { key: 'prior-person', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
  await fs.writeFile(linear.signin.file, '{broken'); await x.restart();
  const workspace = x.service.items.get('workspace');
  x.fake.identity({ id: 'new-person', name: 'New Person' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const original = hub.state.queued.bind(hub.state);
  hub.state.queued = (file, work) => file === workspace.signin.file ? Promise.reject(new Error('save failed')) : original(file, work);
  let a = await approval(x.service, { workspace_id: 'workspace' });
  assert.equal((await x.service.attempts.returned(a, ORIGIN)).outcome, 'start-again');
  assert.equal(workspace.writes.waiting(PROJECT), 1);
  hub.state.queued = original;
  a = await approval(x.service, { workspace_id: 'workspace' });
  assert.equal((await x.service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.equal(workspace.writes.waiting(PROJECT), 0);
  assert.equal(workspace.writes.entries.find(e => e.key === 'prior-person').kind, 'workspace-changed');
  assert.equal(x.fake.requests('CreateIssue').length, 0);
  assert.equal(service.closed, true);
});

test('restart finishes owner cleanup interrupted after saving a replacement sign-in', async t => {
  const x = await setup(t), { linear, hub } = x;
  await linear.signin.end('expired');
  await linear.writes.add(PROJECT, { key: 'old-owner', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
  await fs.writeFile(linear.signin.file, '{broken'); await x.restart();
  let workspace = x.service.items.get('workspace');
  x.fake.identity({ id: 'new-owner', name: 'New Owner' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const queued = hub.state.queued.bind(hub.state); let failing = true;
  hub.state.queued = (file, work) => file === workspace.writes.file && failing ? Promise.reject(new Error('drop failed')) : queued(file, work);
  const a = await approval(x.service, { workspace_id: 'workspace' });
  assert.equal((await x.service.attempts.returned(a, ORIGIN)).outcome, 'start-again');
  assert.equal(workspace.signin.record.cleaning_owner, true); assert.equal(workspace.signin.working(), false);
  failing = false; await x.restart(); workspace = x.service.items.get('workspace');
  if (workspace.ticking) await workspace.ticking; await workspace.tick();
  assert.equal(workspace.signin.record.cleaning_owner, undefined); assert.equal(workspace.signin.working(), true);
  assert.equal(workspace.writes.entries.find(e => e.key === 'old-owner').kind, 'workspace-changed');
  assert.equal(x.fake.requests('CreateIssue').length, 0);
});

test('remembered pre-update client is offered and forgotten after use', async t => {
  const x = await setup(t), { service, hub } = x, file = path.join(hub.stateDir, 'linear', 'registration.json');
  await fs.writeFile(file, JSON.stringify({ client_id: 'invented-client', addresses: [`${ORIGIN}/wheelchair/app/linear-return`] }));
  const project = { machine: 'hub', path: '/new' };
  assert((await service.projectView(project)).remembered.some(r => r.name === 'From before the update'));
  const a = await approval(service, { project, client_id: 'invented-client', from: null, waiting: 0 });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  await assert.rejects(fs.stat(file), e => e.code === 'ENOENT');
  assert(!(await service.projectView(project)).remembered.some(r => r.name === 'From before the update'));
});

test('a replacement registration ID is saved only after successful reconnect', async t => {
  const x = await setup(t), { service, linear, fake } = x;
  const app = fake.workspace({ id: 'app-owner', name: 'App Owner', clientId: 'replacement-client', person: { id: 'unused', name: 'Unused' } });
  await linear.signin.end('registration');
  const input = { workspace_id: 'workspace', client_id: app.clientId };
  fake.denyNext('access_denied'); let a = await approval(service, input);
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'cancelled');
  assert.equal(linear.registration.record.client_id, 'invented-client');
  const target = fake.workspace({ id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: app.clientId, person: { id: 'person', name: 'Person' } });
  fake.landIn(target); a = await approval(service, input);
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.equal(linear.registration.record.client_id, 'replacement-client');
});

test('a return while its target is signing out is revoked without saving', async t => {
  const x = await setup(t), { service, fake, linear } = x;
  const project = { machine: 'hub', path: '/new' };
  const a = await approval(service, { project, client_id: 'invented-client', from: null, waiting: 0 });
  const hold = fake.hold('revoke'); const signingOut = linear.signin.signout({ waiting: 0, projects: [PROJECT] });
  await waitHeld(hold);
  const returning = service.attempts.returned(a, ORIGIN);
  const deadline = Date.now() + 1000;
  while (fake.requests('revoke').length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  try { assert.equal(fake.requests('revoke').length, 2); } finally { hold.release(); }
  const result = await returning; await signingOut;
  assert.equal(result.outcome, 'start-again'); assert.equal(linear.signedIn(), false);
  assert.equal(service.projects.current(JSON.stringify(['hub', '/new'])), null);
});

test('a newer attempt opens while an earlier return waits for a workspace sign-in queue', async t => {
  const x = await setup(t), { service, fake, linear } = x;
  let release, entered; const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { entered = resolve; });
  const busy = linear.signin.exclusive(async () => { entered(); await gate; }); await ready;
  const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  const first = await approval(service, input), returning = service.attempts.returned(first, ORIGIN);
  const deadline = Date.now() + 1000; while (fake.requests('Viewer').length < 1 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fake.requests('Viewer').length, 1);
  let timer;
  try {
    await Promise.race([approval(service, input), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('new attempt blocked')), 1000); })]);
  } finally { clearTimeout(timer); release(); await busy; }
  assert.equal((await returning).outcome, 'start-again');
  assert.equal(service.projects.current(JSON.stringify(['hub', '/new'])), null);
});

test('a failed setup clear keeps the notice when choosing the same workspace', async t => {
  const x = await setup(t), { service, hub } = x, project = { machine: 'hub', path: '/project' };
  const a = await approval(service, { project, client_id: 'invented-client', from: 'workspace', waiting: 0 });
  await service.attempts.returned({ state: a.state, error: 'access_denied' }, ORIGIN);
  const original = hub.state.queued.bind(hub.state);
  hub.state.queued = (file, work) => file === service.projects.file ? Promise.reject(new Error('save failed')) : original(file, work);
  await assert.rejects(service.projects.move(project, { from: 'workspace', to: 'workspace', waiting: 0, clearSetup: true }));
  assert.equal(service.attempts.projectNotice(PROJECT).kind, 'cancelled');
  hub.state.queued = original;
});

test('multi-repo return paths are encoded and a deleted project returns to main settings', async t => {
  const x = await setup(t), { service, hub, fake } = x;
  let projects = [{ id: 'group', name: 'Group', machine: 'hub' }, { id: 'gone', name: 'Gone', machine: 'hub' }];
  hub.state.settings = async () => ({ agy_order_split: true, multi_repo_projects: projects });
  const input = { project: { machine: 'hub', path: 'multi:group' }, client_id: 'invented-client', from: null, waiting: 0 };
  let a = await approval(service, input);
  let result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'connected'); assert.match(result.next, /project=multi%3Agroup/);
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  a = await approval(service, { ...input, project: { machine: 'hub', path: 'multi:gone' }, client_id: 'client-new' });
  projects = projects.filter(p => p.id !== 'gone');
  result = await service.attempts.returned(a, ORIGIN);
  assert.equal(result.outcome, 'connected'); assert.equal(result.next, '/wheelchair/app/settings#linear');
  assert.equal(service.items.get('new-space').signedIn(), true);
});

test('signing out the old workspace does not rescue a project that already stopped', async t => {
  const x = await setup(t), { service, fake, linear } = x;
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const project = { machine: 'hub', path: '/project' };
  const a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 0 });
  await service.projects.move(project, { from: 'workspace', to: null, waiting: 0 });
  await linear.signin.signout({ waiting: 0, projects: [] });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'choose-again');
  assert.equal(service.projects.current(PROJECT), null); assert.equal(service.items.get('new-space').signedIn(), true);
});

test('signing out an unrelated workspace does not close a project attempt', async t => {
  const x = await setup(t), { service, fake, hub } = x;
  const other = fake.workspace({ id: 'unrelated', name: 'Unrelated', clientId: 'other-client', person: { id: 'other', name: 'Other' } });
  await seedWorkspace(hub, other, { served: SERVED, loopback: ORIGIN }); await service.createWorkspace('unrelated');
  const project = { machine: 'hub', path: '/new' }, a = await approval(service, { project, client_id: 'invented-client', from: null, waiting: 0 });
  await service.items.get('unrelated').signin.signout({ waiting: 0, projects: [] });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.equal((await service.projectView(project)).workspace.id, 'workspace');
});

test('reconnect with its remembered ID keeps same-person waiting posts', async t => {
  const x = await setup(t), { service, linear } = x;
  await linear.signin.end('expired');
  await linear.writes.add(PROJECT, { key: 'same-person', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
  const a = await approval(service, { workspace_id: 'workspace' });
  assert.equal(a.url.searchParams.get('client_id'), 'invented-client');
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  const entry = linear.writes.entries.find(e => e.key === 'same-person');
  assert.notEqual(entry.kind, 'workspace-changed');
});

test('switching the project before old-workspace sign-out leaves its new choice intact', async t => {
  const x = await setup(t), { service, fake, hub, linear } = x;
  const third = fake.workspace({ id: 'third', name: 'Third', clientId: 'third-client', person: { id: 'third-person', name: 'Third Person' } });
  await seedWorkspace(hub, third, { served: SERVED, loopback: ORIGIN }); await service.createWorkspace(third.id);
  fake.workspace({ id: 'new-space', name: 'New Space', clientId: 'client-new', person: { id: 'new-person', name: 'New Person' } });
  const project = { machine: 'hub', path: '/project' };
  const a = await approval(service, { project, client_id: 'client-new', from: 'workspace', waiting: 0 });
  await service.projects.move(project, { from: 'workspace', to: 'third', waiting: 0 });
  await linear.signin.signout({ waiting: 0, projects: [] });
  assert.equal(service.attempts.attempt.from, 'workspace');
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'choose-again');
  assert.equal(service.projects.current(PROJECT), 'third'); assert.equal(service.items.get('new-space').signedIn(), true);
});

test('reconnect rejection for a connected workspace leaves its files unchanged', async t => {
  const x = await setup(t), { service, linear } = x;
  const before = await Promise.all([fs.readFile(linear.signin.file, 'utf8'), fs.readFile(linear.registration.file, 'utf8'), fs.readFile(service.projects.file, 'utf8')]);
  await assert.rejects(service.attempts.start({ workspace_id: 'workspace', client_id: 'replacement-client' }, ORIGIN), e => e.status === 409);
  const after = await Promise.all([fs.readFile(linear.signin.file, 'utf8'), fs.readFile(linear.registration.file, 'utf8'), fs.readFile(service.projects.file, 'utf8')]);
  assert.deepEqual(after, before);
});

test('a failed sign-in save restores the previous registration', async t => {
  const x = await setup(t), { service, linear, fake, hub } = x;
  const app = fake.workspace({ id: 'app-owner', name: 'App Owner', clientId: 'replacement-client', person: { id: 'unused', name: 'Unused' } });
  const target = fake.workspace({ id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: app.clientId, person: { id: 'person', name: 'Person' } });
  await linear.signin.end('registration'); const before = await fs.readFile(linear.registration.file, 'utf8');
  const queued = hub.state.queued.bind(hub.state);
  hub.state.queued = (file, work) => file === linear.signin.file ? Promise.reject(new Error('save failed')) : queued(file, work);
  fake.landIn(target); const a = await approval(service, { workspace_id: 'workspace', client_id: app.clientId });
  assert.equal((await service.attempts.returned(a, ORIGIN)).outcome, 'start-again');
  assert.equal(await fs.readFile(linear.registration.file, 'utf8'), before);
  assert.equal(linear.registration.record.client_id, 'invented-client');
  hub.state.queued = queued;
});

test('reconnecting with the saved client retains unacknowledged addresses', async t => {
  const x = await setup(t), workspace = x.linear;
  await workspace.registration.store({ ...workspace.registration.record, addresses: [] });
  await workspace.signin.end('expired');
  const a = await approval(x.service, { workspace_id: 'workspace' });
  assert.equal((await x.service.attempts.returned(a, ORIGIN)).outcome, 'connected');
  assert.deepEqual(workspace.registration.record.addresses, []);
  assert.equal(workspace.registration.changed().missing.length, 2);
  await workspace.registration.added(); assert.equal(workspace.registration.changed(), null);
});

test('replaced and expired in-flight returns do not revoke their new pairs', async t => {
  for (const mode of ['replaced', 'expired']) {
    const x = await setup(t), input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
    const a = await approval(x.service, input), hold = x.fake.hold('Viewer');
    const pending = x.service.attempts.returned(a, ORIGIN); await waitHeld(hold);
    if (mode === 'replaced') await approval(x.service, input); else x.advance(600001);
    hold.release(); assert.equal((await pending).outcome, 'start-again'); assert.equal(x.fake.requests('revoke').length, 0);
  }
});


test('queued returns replaced or expired save and revoke nothing; sign-out takes precedence', async t => {
  for (const mode of ['replaced', 'expired', 'replaced-signout', 'expired-signout']) {
    const x = await setup(t), { service, fake, linear } = x;
    const input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
    const a = await approval(service, input), before = await saved(x, 'signin');
    let release; const gate = new Promise(resolve => { release = resolve; });
    let entered; const queued = new Promise(resolve => { entered = resolve; });
    const busy = linear.signin.exclusive(() => gate);
    const original = linear.signin.exclusive.bind(linear.signin);
    linear.signin.exclusive = work => { entered(); return original(work); };
    const hold = fake.hold('Viewer');
    const returning = service.attempts.returned(a, ORIGIN);
    let timer;
    try {
      await waitHeld(hold); hold.release();
      await Promise.race([queued, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('return did not enter queue')), 1000); })]);
      if (mode.startsWith('replaced')) await approval(service, input); else x.advance(600001);
      if (mode.endsWith('signout')) service.attempts.signedOut('workspace');
    } finally { clearTimeout(timer); hold.release(); linear.signin.exclusive = original; release(); await busy; }
    assert.equal((await returning).outcome, 'start-again'); assert.equal(await saved(x, 'signin'), before);
    assert.equal(fake.requests('revoke').length, mode.endsWith('signout') ? 1 : 0);
  }
});

test('closing during a held exchange sends no subsequent Linear request', async t => {
  const x = await setup(t), input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
  const a = await approval(x.service, input), hold = x.fake.hold('token'); t.after(() => hold.release());
  const returning = x.service.attempts.returned(a, ORIGIN); await waitHeld(hold);
  const closing = x.service.close(); hold.release(); await closing; await returning;
  assert.equal(x.fake.requests('Viewer').length, 0); assert.equal(x.fake.requests('revoke').length, 0);
});

test('sign-out takes precedence over replacement or expiry before the workspace queue', async t => {
  for (const mode of ['replaced', 'expired']) {
    const x = await setup(t), input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
    const a = await approval(x.service, input), hold = x.fake.hold('Viewer');
    const returning = x.service.attempts.returned(a, ORIGIN); await waitHeld(hold);
    if (mode === 'replaced') await approval(x.service, input); else x.advance(600001);
    x.service.attempts.signedOut('workspace'); hold.release();
    assert.equal((await returning).outcome, 'start-again'); assert.equal(x.fake.requests('revoke').length, 1);
  }
});

test('registration chooses addresses for the client being saved', async t => {
  const x = await setup(t), registration = x.linear.registration;
  await registration.store({ ...registration.record, addresses: [] });
  await registration.forSignin({ client_id: 'invented-client', workspace_name: 'Workspace' }, async () => {});
  assert.deepEqual(registration.record.addresses, []);
  await registration.forSignin({ client_id: 'different-client', workspace_name: 'Workspace' }, async () => {});
  assert.deepEqual(registration.record.addresses, registration.addresses);
});

test('obsolete return with invalid workspace identity does not revoke', async t => {
  for (const mode of ['replaced', 'expired']) {
    const x = await setup(t), input = { project: { machine: 'hub', path: '/new' }, client_id: 'invented-client', from: null, waiting: 0 };
    x.fake.identity({ id: 'person', name: 'Person' }, { id: 'invalid/id', name: 'Invalid', urlKey: 'invalid' });
    const a = await approval(x.service, input), hold = x.fake.hold('Viewer');
    const returning = x.service.attempts.returned(a, ORIGIN); await waitHeld(hold);
    if (mode === 'replaced') await approval(x.service, input); else x.advance(600001);
    hold.release(); assert.equal((await returning).outcome, 'start-again'); assert.equal(x.fake.requests('revoke').length, 0);
  }
});

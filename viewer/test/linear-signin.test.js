'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { Linear } = require('../app/linear');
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
  const create = async (origins = options.origins ?? { served: SERVED, loopback: ORIGIN }) => { const service = new Linear(hub, origins); service.client.baseUrl = fake.url; await service.init(); return service; };
  let linear = await create();
  const restart = async origins => { await linear.close(); linear = await create(origins); return linear; };
  t.after(async () => { await linear.close(); await fake.close(); });
  return { dir, fake, hub, get linear() { return linear; }, restart, advance(ms) { time += ms; } };
}
async function register(ctx) { await ctx.linear.signin.register({ client_id: 'invented-client' }); }
async function authorize(ctx, origin = ORIGIN) {
  const url = await ctx.linear.signin.start(origin);
  const response = await fetch(url, { redirect: 'manual' });
  assert.equal(response.status, 302);
  return new URL(response.headers.get('location'));
}
async function connect(ctx) {
  await register(ctx); const result = await authorize(ctx);
  assert.equal(await ctx.linear.signin.returned({ state: result.searchParams.get('state'), code: result.searchParams.get('code') }, ORIGIN), 'connected');
}
async function waitHeld(hold) {
  let timer;
  try { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request was not sent')), 1000); })]); }
  finally { clearTimeout(timer); }
}
const input = url => ({ state: url.searchParams.get('state'), code: url.searchParams.get('code') });
const saved = (ctx, name) => fs.readFile(path.join(ctx.dir, 'linear', `${name}.json`), 'utf8');
const owner = linear => ({ workspace_id: linear.identity().workspace.id, person_id: linear.identity().person.id });
async function seedWrites(ctx, entries) {
  const file = path.join(ctx.dir, 'linear', 'writes.json'); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, JSON.stringify({ version: 1, entries }), { mode: 0o600 }); await ctx.linear.writes.init();
}
const entry = (owner, status = 'waiting') => ({ key: 'key', id: 'invented-id', op: 'createIssue', project: 'project', owner, status, ...(status === 'waiting' ? { issueId: 'invented-id', input: { team_id: 'invented-team', title: 'Invented issue' }, retryAt: 0, backoff: 5000 } : { settledAt: 1800000000000, ok: false, kind: 'invalid' }) });

test('1 registration link lists the parameters and both addresses', async t => {
  const ctx = await setup(t); const url = new URL(ctx.linear.status().registration_url);
  assert.equal(url.origin + url.pathname, 'https://linear.app/settings/api/applications/new');
  for (const [k, v] of [['oauth.client_name', 'Wheelchair'], ['developer.name', 'Wheelchair'], ['oauth.grant_types', 'authorization_code']]) assert.equal(url.searchParams.get(k), v);
  assert.deepEqual(url.searchParams.getAll('oauth.redirect_uris'), ctx.linear.status().addresses); assert.equal(ctx.linear.status().addresses.length, 2);
});

test('2 client ids are validated and keys never stored or echoed', async t => {
  const ctx = await setup(t);
  for (const id of ['short', 'bad id here', 'lin_invented-key']) await assert.rejects(ctx.linear.signin.register({ client_id: id }), e => e.status === 400 && !e.message.includes(id));
  await assert.rejects(saved(ctx, 'registration'), e => e.code === 'ENOENT');
  await ctx.linear.signin.register({ client_id: '  invented-client  ' }); assert.equal(ctx.linear.status().client_id, 'invented-client');
});

test('3 changing registration fences attempts, preserves writes and requires sign-out', async t => {
  const ctx = await setup(t); await register(ctx); await seedWrites(ctx, [entry({ person_id: 'p', workspace_id: 'w' })]);
  const attempt = await authorize(ctx); await ctx.linear.signin.register({ client_id: 'other-client' });
  assert.equal(await ctx.linear.signin.returned(input(attempt), ORIGIN), 'start-again'); assert.equal(ctx.linear.status().waiting_writes, 1);
  await ctx.linear.signin.register({ client_id: 'invented-client' }); await ctx.linear.signin.signout(1); await connect(ctx);
  await assert.rejects(ctx.linear.signin.register({ client_id: 'other-client' }), e => e.status === 409);
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired')); await ctx.linear.signin.register({ client_id: 'other-client' }); assert.equal(ctx.linear.status().client_id, 'other-client');
});

test('4 changed addresses can be acknowledged', async t => {
  const ctx = await setup(t); await register(ctx);
  const newOrigin = 'https://new.example.invalid'; await ctx.restart({ served: newOrigin, loopback: ORIGIN });
  assert.deepEqual(ctx.linear.status().address_changed, { missing: [`${newOrigin}/wheelchair/app/linear-return`] });
  await ctx.linear.signin.register({ addresses_added: true }); assert.equal(ctx.linear.status().address_changed, null);
});

test('5 complete flow carries authorization parameters and stores private files', async t => {
  const ctx = await setup(t); await register(ctx); const url = new URL(await ctx.linear.signin.start(ORIGIN));
  for (const [key, value] of Object.entries({ response_type: 'code', client_id: 'invented-client', redirect_uri: `${ORIGIN}/wheelchair/app/linear-return`, scope: 'read,write', code_challenge_method: 'S256', prompt: 'consent' })) assert.equal(url.searchParams.get(key), value);
  assert(url.searchParams.get('state')); assert(url.searchParams.get('code_challenge'));
  const response = await fetch(url, { redirect: 'manual' }); const result = new URL(response.headers.get('location'));
  assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected');
  assert.equal(ctx.linear.status().state, 'connected'); assert.equal((await fs.stat(path.join(ctx.dir, 'linear'))).mode & 0o777, 0o700); assert.equal((await fs.stat(path.join(ctx.dir, 'linear', 'signin.json'))).mode & 0o777, 0o600);
});

test('6 return origin follows the originating browser', async t => {
  const ctx = await setup(t); await register(ctx); const result = await authorize(ctx, SERVED);
  assert.equal(result.origin, SERVED); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'start-again');
  assert.equal(await ctx.linear.signin.returned(input(result), SERVED), 'connected');
});

test('7 cancellations, failures, unknown and expired attempts', async t => {
  const ctx = await setup(t); await register(ctx);
  for (const [error, outcome] of [['access_denied', 'cancelled'], ['other', 'refused']]) {
    ctx.fake.denyNext(error); const result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned({ state: result.searchParams.get('state'), error }, ORIGIN), outcome);
  }
  let result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned({ state: 'unknown', error: 'access_denied' }, ORIGIN), 'start-again'); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected');
  await ctx.linear.signin.signout(0); result = await authorize(ctx); ctx.advance(600001); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'start-again');
  result = await authorize(ctx); const hold = ctx.fake.hold('token'); const pending = ctx.linear.signin.returned(input(result), ORIGIN); await waitHeld(hold);
  ctx.advance(600001); hold.release(); assert.equal(await pending, 'start-again'); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  result = await authorize(ctx); ctx.fake.fail('token', { status: 503 }); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'start-again');
  result = await authorize(ctx); await ctx.restart(); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'start-again');
});

test('8 repeated and concurrent returns share one exchange', async t => {
  const ctx = await setup(t); await register(ctx); const result = await authorize(ctx); const hold = ctx.fake.hold('token');
  const one = ctx.linear.signin.returned(input(result), ORIGIN); await waitHeld(hold);
  const two = ctx.linear.signin.returned(input(result), ORIGIN); hold.release(); assert.deepEqual(await Promise.all([one, two]), ['connected', 'connected']);
  assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected'); assert.equal(ctx.fake.requests('token').length, 1);
});

test('9 in-flight exchange cannot undo replacement, registration or sign-out', async t => {
  for (const action of ['attempt', 'registration', 'signout']) {
    const ctx = await setup(t); await register(ctx); const result = await authorize(ctx); const hold = ctx.fake.hold('token');
    const pending = ctx.linear.signin.returned(input(result), ORIGIN); await waitHeld(hold);
    if (action === 'attempt') await ctx.linear.signin.start(ORIGIN);
    if (action === 'registration') await ctx.linear.signin.register({ client_id: 'other-client' });
    if (action === 'signout') await ctx.linear.signin.signout(0);
    hold.release(); assert.equal(await pending, 'start-again'); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  }
});

test('10 waiting writes stay with their owner and a different account is revoked', async t => {
  const ctx = await setup(t); await connect(ctx); const original = owner(ctx.linear);
  await seedWrites(ctx, [entry(original)]); await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  let result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected');
  assert.equal(ctx.linear.status().waiting_writes, 1);
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  const beforeSignin = await saved(ctx, 'signin'), beforeWrites = await saved(ctx, 'writes');
  ctx.fake.identity({ id: 'different-person', name: 'Other' }, { id: 'different-workspace', name: 'Elsewhere', url_key: 'other' });
  result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'different-account');
  assert.equal(await saved(ctx, 'signin'), beforeSignin); assert.equal(await saved(ctx, 'writes'), beforeWrites); assert.equal(ctx.fake.requests('revoke').length, 1);
  await ctx.linear.signin.signout(1); result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected'); assert.equal(ctx.linear.identity().person.id, 'different-person');
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired')); ctx.fake.identity({ id: 'third-person', name: 'Third' }, { id: 'third-workspace', name: 'Third workspace', url_key: 'third' });
  result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected'); assert.equal(ctx.linear.identity().person.id, 'third-person');
});

test('11 unfinished notice survives expiry and clears on another outcome', async t => {
  const ctx = await setup(t); await register(ctx); await authorize(ctx); ctx.advance(600001); await ctx.linear.tick();
  assert.equal(ctx.linear.status().notice.kind, 'unfinished'); ctx.fake.denyNext('access_denied');
  const result = await authorize(ctx); await ctx.linear.signin.returned({ state: result.searchParams.get('state'), error: 'access_denied' }, ORIGIN); assert.equal(ctx.linear.status().notice.kind, 'cancelled');
});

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
  const before = await saved(ctx, 'signin'); await assert.rejects(ctx.linear.signin.signout(0), e => e.status === 409 && e.waiting === 1);
  assert.equal(await saved(ctx, 'signin'), before); assert.equal(ctx.fake.requests('revoke').length, 0);
  assert.equal(await ctx.linear.signin.signout(1), true); assert.equal(ctx.fake.requests('revoke').length, 1);
  assert.equal(ctx.linear.status().state, 'signed-out'); await ctx.linear.writes.tick();
  const entries = JSON.parse(await saved(ctx, 'writes')).entries;
  assert.deepEqual(entries.map(e => e.key), ['key', 'settled']); assert.equal(entries[0].kind, 'workspace-changed'); assert.equal(entries[0].status, 'settled'); assert(!Object.hasOwn(entries[0], 'input')); assert(await saved(ctx, 'registration'));
  const other = await setup(t); await connect(other); other.fake.fail('revoke', { status: 503 }); assert.equal(await other.linear.signin.signout(0), false); assert.equal(other.linear.status().state, 'signed-out');
});

test('sign-out reports an already revoked token could not be told', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.revokeAll();
  assert.equal(await ctx.linear.signin.signout(0), false);
  assert.equal(ctx.linear.status().state, 'signed-out');
});

test('19 sign-out waits for sent renewal but bypasses a paused client', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh');
  const renewal = ctx.linear.tick(); await waitHeld(hold); const signout = ctx.linear.signin.signout(0); assert.equal(ctx.fake.requests('revoke').length, 0);
  hold.release(); await renewal; assert.equal(await signout, true);
  const other = await setup(t); await connect(other); other.advance(23 * 3600000); other.linear.client.pause('60'); await other.linear.tick();
  assert.equal(await other.linear.signin.signout(0), true); assert.equal(other.fake.requests('refresh').length, 0); assert.equal(other.fake.requests('revoke').length, 1);
});

test('20 restart finishes each interrupted sign-out step and preserves settled keys', async t => {
  for (const step of ['revoke', 'clear', 'remove']) {
    const ctx = await setup(t); await connect(ctx); const own = owner(ctx.linear);
    await seedWrites(ctx, [entry(own), { ...entry(own, 'settled'), key: 'kept' }]);
    if (step === 'revoke') ctx.linear.writes.idle = async () => { throw new Error('injected stop'); };
    if (step === 'clear') ctx.linear.writes.clearWaiting = async () => { throw new Error('injected stop'); };
    if (step === 'remove') ctx.linear.signin.remove = async () => { throw new Error('injected stop'); };
    await assert.rejects(ctx.linear.signin.signout(1)); assert.equal(ctx.linear.status().state, 'signed-out');
    await ctx.restart(); assert.equal(ctx.linear.status().state, 'signed-out'); await ctx.linear.tick();
    const entries = JSON.parse(await saved(ctx, 'writes')).entries;
    assert.deepEqual(entries.map(e => e.key), ['key', 'kept']); assert.equal(entries[0].kind, 'workspace-changed'); assert.equal(entries[0].status, 'settled'); assert(!Object.hasOwn(entries[0], 'input'));
    await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  }
});

test('21 malformed files survive startup and sign-out clears them', async t => {
  for (const name of ['registration', 'signin', 'writes']) {
    const ctx = await setup(t); await fs.mkdir(path.join(ctx.dir, 'linear'), { recursive: true, mode: 0o700 }); const file = path.join(ctx.dir, 'linear', `${name}.json`);
    await fs.writeFile(file, '{broken'); await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), '{broken');
    if (name === 'registration') { await ctx.linear.signin.register({ client_id: 'invented-client' }); assert.equal(ctx.linear.status().state, 'signed-out'); }
    else { await ctx.linear.signin.signout(0); await assert.rejects(fs.readFile(file), e => e.code === 'ENOENT'); }
  }
});

test('22 revision changes only when status changes', async t => {
  const ctx = await setup(t); assert.equal(ctx.hub.revisions, 0); await ctx.linear.changed(); assert.equal(ctx.hub.revisions, 0);
  await register(ctx); assert.equal(ctx.hub.revisions, 1); await ctx.linear.changed(); assert.equal(ctx.hub.revisions, 1);
});

test('23 status contains exactly the public fields', async t => {
  const ctx = await setup(t); assert.deepEqual(Object.keys(ctx.linear.status()), ['state', 'reason', 'notice', 'since', 'retry_at', 'person', 'workspace', 'waiting_writes', 'client_id', 'registration_url', 'addresses', 'address_changed']);
});

test('24 closing during renewal prevents later writes', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh'); const tick = ctx.linear.tick(); await waitHeld(hold);
  await ctx.linear.close(); const before = await saved(ctx, 'signin'); hold.release(); await tick; assert.equal(await saved(ctx, 'signin'), before);
});

test('25 idle service without origins creates no Linear folder or requests', async t => {
  const ctx = await setup(t, { origins: {} }); await ctx.linear.tick(); assert.deepEqual(ctx.linear.status().addresses, []);
  const { Hub } = require('../app/hub'); const hub = new Hub({ stateDir: ctx.dir, now: ctx.hub.now, codeVersion: 'invented' });
  try { await hub.init(); await hub.linear.tick(); assert.deepEqual(hub.linear.status().addresses, []); } finally { await hub.close(); }
  await assert.rejects(fs.stat(path.join(ctx.dir, 'linear')), e => e.code === 'ENOENT'); assert.equal(ctx.fake.requests('Viewer').length, 0); assert.equal(ctx.fake.requests('token').length, 0);
});

test('routes validate bodies, methods, limits and report the updated waiting count', async t => {
  const { Readable } = require('node:stream'); const routes = require('../app/linear/routes');
  const ctx = await setup(t); await connect(ctx); await seedWrites(ctx, [entry(owner(ctx.linear))]);
  const call = async (method, action, payload) => {
    const request = Readable.from(payload === undefined ? [] : [Buffer.from(payload)]); request.method = method; request.headers = { origin: ORIGIN };
    let result; await routes.handle({ linear: ctx.linear }, request, {}, new URL('http://example.invalid'), ['settings', 'linear', action], (_response, status, body) => { result = { status, body }; }); return result;
  };
  for (const [action, payload] of [['registration', '{"client_id":"valid-client","extra":1}'], ['return', '{"state":"x","error":"x","code":"x"}'], ['sign-out', '{"waiting":-1}'], ['check', '{"unexpected":true}']]) await assert.rejects(call(action === 'registration' ? 'PUT' : 'POST', action, payload), e => e.status === 400);
  await assert.rejects(call('POST', 'registration', '{}'), e => e.status === 405);
  await assert.rejects(call('POST', 'sign-out', ' '.repeat(16385)), e => e.status === 413);
  const response = await call('POST', 'sign-out', '{"waiting":0}'); assert.equal(response.status, 409); assert.equal(response.body.waiting, 1); assert.equal(ctx.linear.status().state, 'connected');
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
  ctx.linear.signin.remove = async () => { throw new Error('injected stop'); }; await assert.rejects(ctx.linear.signin.signout(1)); await ctx.restart(); await ctx.linear.tick();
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
    const ctx = await setup(t); const file = path.join(ctx.dir, 'linear', `${name}.json`); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); const bytes = JSON.stringify(data); await fs.writeFile(file, bytes);
    await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), bytes);
  }
});

test('concurrent rejected tokens share renewal and stale final rejection keeps the new account', async t => {
  const ctx = await setup(t); await connect(ctx); const old = ctx.linear.signin.record.access_token;
  const tokens = await Promise.all([ctx.linear.signin.rejected(old), ctx.linear.signin.rejected(old)]);
  assert.equal(tokens[0], tokens[1]); assert.equal(ctx.fake.requests('refresh').length, 1);
  assert.equal(await ctx.linear.signin.rejected(old, { final: true }), tokens[0]); assert.equal(ctx.linear.status().state, 'connected');
});

test('unexpected storage failures return a fixed route error', async t => {
  const { Readable } = require('node:stream'); const routes = require('../app/linear/routes'); const ctx = await setup(t);
  ctx.linear.registration.store = async () => { throw new Error('invented-sensitive-marker'); };
  const request = Readable.from([Buffer.from('{"client_id":"invented-client"}')]); request.method = 'PUT'; request.headers = { origin: ORIGIN };
  await assert.rejects(routes.handle({ linear: ctx.linear }, request, {}, new URL('http://example.invalid'), ['settings', 'linear', 'registration'], () => {}), error => error.status === 500 && !error.message.includes('invented-sensitive-marker'));
});


test('a turned-away account revoke does not hold the account queue', async t => {
  const ctx = await setup(t); await connect(ctx); await seedWrites(ctx, [entry(owner(ctx.linear))]);
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired'));
  ctx.fake.identity({ id: 'other-person', name: 'Other' }, { id: 'other-workspace', name: 'Elsewhere', url_key: 'other' });
  const result = await authorize(ctx); const hold = ctx.fake.hold('revoke'); const returned = ctx.linear.signin.returned(input(result), ORIGIN);
  try {
    await waitHeld(hold);
    let timer; try { await Promise.race([ctx.linear.signin.start(ORIGIN), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('account queue held')), 1000); })]); } finally { clearTimeout(timer); }
  } finally { hold.release(); }
  assert.equal(await returned, 'different-account');
});

test('the real hub timer renews and close waits for in-flight Linear work', async t => {
  const { Hub } = require('../app/hub'); const ctx = await setup(t); await connect(ctx); await ctx.linear.close(); ctx.advance(23 * 3600000);
  const hub = new Hub({ stateDir: ctx.dir, now: ctx.hub.now, origins: { loopback: ORIGIN }, linearTickInterval: 10, codeVersion: 'invented' });
  hub.linear.client.baseUrl = ctx.fake.url; const hold = ctx.fake.hold('refresh'); t.after(async () => { hold.release(); await hub.close(); });
  await hub.init(); await waitHeld(hold); await hub.close(); const before = await saved(ctx, 'signin'); hold.release();
  assert.equal(await saved(ctx, 'signin'), before); assert.equal(ctx.fake.requests('refresh').length, 1);
});

test('an existing Linear folder is made owner-only before use', async t => {
  const ctx = await setup(t); const dir = path.join(ctx.dir, 'linear'); await fs.mkdir(dir, { mode: 0o755 }); await fs.chmod(dir, 0o755);
  await ctx.restart(); assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
});

test('a fresh sign-in is not held by an earlier renewal backoff', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(23 * 3600000); ctx.fake.fail('refresh', { status: 503 }); await ctx.linear.tick();
  await ctx.linear.signin.exclusive(() => ctx.linear.signin.end('expired')); const result = await authorize(ctx);
  assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), 'connected'); const token = ctx.linear.signin.record.access_token;
  assert.notEqual(await ctx.linear.signin.rejected(token), token);
});

async function route(ctx, method, action, value) {
  const { Readable } = require('node:stream'); const routes = require('../app/linear/routes');
  const request = Readable.from([Buffer.from(JSON.stringify(value))]); request.method = method; request.headers = { origin: ORIGIN };
  let result; await routes.handle({ linear: ctx.linear }, request, {}, new URL('http://example.invalid'), ['settings', 'linear', action], (_response, status, body) => { result = { status, body }; }); return result;
}

test('unreadable files allow registration, reconnect and sign-out through routes', async t => {
  for (const name of ['registration', 'signin', 'writes']) for (const action of ['registration', 'reconnect', 'signout']) {
    const ctx = await setup(t); await connect(ctx); const file = path.join(ctx.dir, 'linear', `${name}.json`);
    await fs.writeFile(file, '{broken'); await ctx.restart();
    assert.equal(ctx.linear.status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), '{broken');
    if (action === 'registration') {
      const response = await route(ctx, 'PUT', 'registration', { client_id: 'different-client' }); assert.equal(response.status, 200);
    } else if (action === 'reconnect') {
      if (name === 'registration') await route(ctx, 'PUT', 'registration', { client_id: 'invented-client' });
      const start = await route(ctx, 'POST', 'sign-in', {}); const response = await fetch(start.body.url, { redirect: 'manual' });
      const result = await route(ctx, 'POST', 'return', input(new URL(response.headers.get('location'))));
      assert.equal(result.body.outcome, 'connected'); assert.equal(ctx.linear.status().state, 'connected');
    } else {
      const response = await route(ctx, 'POST', 'sign-out', { waiting: 0 }); assert.equal(response.status, 200);
      assert.equal(response.body.status.state, name === 'registration' ? 'setup' : 'signed-out');
      await assert.rejects(fs.readFile(file), error => error.code === 'ENOENT');
    }
  }
});

test('waiting entry owner governs reconnection when saved sign-in is unreadable', async t => {
  for (const different of [false, true]) {
    const ctx = await setup(t); await connect(ctx); await seedWrites(ctx, [entry(owner(ctx.linear))]);
    await fs.writeFile(path.join(ctx.dir, 'linear', 'signin.json'), '{broken'); await ctx.restart();
    if (different) ctx.fake.identity({ id: 'other-person', name: 'Other' }, { id: 'other-workspace', name: 'Elsewhere', url_key: 'other' });
    const result = await authorize(ctx); assert.equal(await ctx.linear.signin.returned(input(result), ORIGIN), different ? 'different-account' : 'connected');
    assert.equal(ctx.linear.status().waiting_writes, 1); assert.equal(ctx.fake.requests('revoke').length, different ? 1 : 0);
    if (different) assert.equal(await saved(ctx, 'signin'), '{broken');
  }
});

test('startup does not wait for a revoke and a later tick retries a failed delete', async t => {
  const { Hub } = require('../app/hub'); const ctx = await setup(t); await connect(ctx);
  ctx.linear.signin.remove = async () => { throw new Error('injected delete failure'); }; await assert.rejects(ctx.linear.signin.signout(0));
  await ctx.linear.close(); const hold = ctx.fake.hold('revoke');
  const hub = new Hub({ stateDir: ctx.dir, now: ctx.hub.now, origins: { loopback: ORIGIN }, codeVersion: 'invented' });
  hub.linear.client.baseUrl = ctx.fake.url; t.after(async () => { hold.release(); await hub.close(); });
  let timer;
  try { await Promise.race([hub.init(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('hub startup waited for revoke')), 1000); })]); } finally { clearTimeout(timer); }
  await waitHeld(hold); assert.notEqual(hub.linear.status().state, 'connected');
  const original = hub.linear.signin.remove.bind(hub.linear.signin); let attempts = 0;
  hub.linear.signin.remove = async () => { if (++attempts === 1) throw new Error('injected delete failure'); return original(); };
  hold.release(); await hub.linearPromise; assert.equal(attempts, 1); assert.notEqual(hub.linear.status().state, 'connected');
  await hub.linear.tick(); assert.equal(attempts, 2); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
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
  const signout = ctx.linear.signin.signout(0); await waitHeld(hold); await ctx.linear.close(); await signout;
  assert.equal(JSON.parse(await saved(ctx, 'signin')).signing_out, true); hold.release(); await ctx.restart();
  assert.notEqual(ctx.linear.status().state, 'connected'); await ctx.linear.tick(); await assert.rejects(saved(ctx, 'signin'), e => e.code === 'ENOENT');
  assert.equal(ctx.fake.requests('revoke').length, 2);
});

test('startup survives a chmod failure and retries on tick', async t => {
  const ctx = await setup(t); await connect(ctx); await ctx.linear.close();
  const chmod = fs.chmod; const dir = path.join(ctx.dir, 'linear');
  try {
    fs.chmod = async (file, mode) => { if (file === dir) throw new Error('injected chmod failure'); return chmod(file, mode); };
    await ctx.restart(); assert.equal(ctx.linear.status().reason, 'unreadable');
  } finally { fs.chmod = chmod; }
  await ctx.linear.tick(); assert.equal(ctx.linear.status().state, 'connected');
});

test('route passes new application validation errors without duplicating their messages', async t => {
  const { appError } = require('../app/state'); const ctx = await setup(t);
  ctx.linear.registration.store = async () => { throw appError(400, 'A new validation sentence'); };
  await assert.rejects(route(ctx, 'PUT', 'registration', { client_id: 'invented-client' }), error => error.status === 400 && error.message === 'A new validation sentence');
});

test('redaction includes stored and exchanged pairs while in memory', async t => {
  const ctx = await setup(t); await register(ctx); const result = await authorize(ctx); const hold = ctx.fake.hold('Viewer');
  const pending = ctx.linear.signin.returned(input(result), ORIGIN);
  try {
    await waitHeld(hold); const secrets = ctx.linear.secretsToRedact();
    assert.equal(secrets.length, 2); assert(secrets.includes(ctx.fake.requests('Viewer')[0].headers.authorization.slice(7)));
  } finally { hold.release(); }
  assert.equal(await pending, 'connected');
  assert.deepEqual(new Set(ctx.linear.secretsToRedact()), new Set([ctx.linear.signin.record.access_token, ctx.linear.signin.record.refresh_token]));
  await ctx.linear.signin.signout(0); assert.deepEqual(ctx.linear.secretsToRedact(), []);
});

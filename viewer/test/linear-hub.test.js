'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { Hub } = require('../app/hub');
const routes = require('../app/linear/routes');
const { startFakeLinear } = require('./helpers/linear');
const { runDir } = require('../../test-support/run-dir');

const ORIGIN = 'http://127.0.0.1:4567';
async function setup(t) {
  let time = 1800000000000;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-hub-'));
  const fake = await startFakeLinear({ now });
  const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL;
  process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, now, origins: { loopback: ORIGIN }, linearTickInterval: 10, codeVersion: 'invented' });
  if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous;
  await hub.init();
  t.after(async () => { await hub.close(); await fake.close(); });
  return { hub, fake, dir, advance(ms) { time += ms; } };
}
async function route(ctx, method, action, value = {}, origin = ORIGIN) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]); req.method = method; req.headers = { origin };
  let result;
  await routes.handle(ctx.hub, req, {}, new URL(ORIGIN), ['settings', 'linear', action], (_, status, body) => { result = { status, body }; });
  return result;
}
async function authorize(ctx) {
  const start = await route(ctx, 'POST', 'sign-in');
  const reply = await fetch(start.body.url, { redirect: 'manual' });
  const url = new URL(reply.headers.get('location'));
  return { state: url.searchParams.get('state'), code: url.searchParams.get('code') };
}
async function connect(ctx) {
  await route(ctx, 'PUT', 'registration', { client_id: 'invented-client' });
  assert.equal((await route(ctx, 'POST', 'return', await authorize(ctx))).body.outcome, 'connected');
}
async function until(check) {
  const deadline = Date.now() + 3000;
  while (!await check()) { if (Date.now() >= deadline) throw Error('condition not reached'); await new Promise(resolve => setTimeout(resolve, 10)); }
}
const saved = ctx => fs.readFile(path.join(ctx.dir, 'linear/signin.json'), 'utf8');

test('hub timer renews idle sign-in, uses saved pair and stops writes on close', async t => {
  const ctx = await setup(t); await connect(ctx); const before = JSON.parse(await saved(ctx));
  ctx.advance(23 * 3600000);
  await until(async () => JSON.parse(await saved(ctx)).access_token !== before.access_token);
  const renewed = JSON.parse(await saved(ctx));
  await ctx.hub.linear.reads.viewer();
  assert.equal(ctx.fake.requests('Viewer').at(-1).headers.authorization, `Bearer ${renewed.access_token}`);
  ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh'); t.after(() => hold.release());
  await until(() => ctx.fake.requests('refresh').length === 2);
  await ctx.hub.close(); const atClose = await saved(ctx); hold.release();
  await until(() => !ctx.hub.linearPromise); assert.equal(await saved(ctx), atClose);
});

test('new route attempt fences an exchange already in flight', async t => {
  const ctx = await setup(t); await route(ctx, 'PUT', 'registration', { client_id: 'invented-client' });
  const first = await authorize(ctx); const hold = ctx.fake.hold('token'); t.after(() => hold.release());
  const pending = route(ctx, 'POST', 'return', first); await until(() => ctx.fake.requests('token').length === 1);
  const second = await authorize(ctx); hold.release();
  assert.equal((await pending).body.outcome, 'start-again');
  await assert.rejects(saved(ctx), error => error.code === 'ENOENT');
  assert.equal((await route(ctx, 'POST', 'return', second)).body.outcome, 'connected');
});

test('hub timer retries a failed check without an open page', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.fail('Viewer', { status: 503 });
  await route(ctx, 'POST', 'check'); await until(() => ctx.hub.linear.status().state === 'trouble');
  const count = ctx.fake.requests('Viewer').length; ctx.advance(5000);
  await until(() => ctx.hub.linear.status().state === 'connected');
  assert.equal(ctx.fake.requests('Viewer').length, count + 1);
});

test('sign-out route bypasses a rate limit while renewal is due', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(22 * 3600000 - 30000); ctx.fake.limit({ retryAfter: 60 });
  await route(ctx, 'POST', 'check');
  await until(() => ctx.hub.linear.status().state === 'trouble');
  ctx.advance(31000);
  await until(() => ctx.hub.linear.signin.record.renewing_since != null && ctx.hub.linear.signin.renewRetryAt != null);
  assert.equal(ctx.fake.requests('refresh').length, 0);
  assert(ctx.hub.linear.client.pausedUntil());
  assert(ctx.hub.linear.signin.renewRetryAt > 0);
  const before = Date.now(); const result = await route(ctx, 'POST', 'sign-out', { waiting: 0 });
  assert.equal(result.body.revoked, true); assert.equal(ctx.fake.requests('revoke').length, 1); assert(Date.now() - before < 3000);
});

test('a successful read clears trouble once without another check', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.fail('Viewer', { status: 503 });
  await route(ctx, 'POST', 'check'); await until(() => ctx.hub.linear.status().state === 'trouble');
  const checks = ctx.fake.requests('Viewer').length, revision = ctx.hub.settingsRevs.linear;
  assert(ctx.hub.linear.status().retry_at > ctx.hub.now());
  await ctx.hub.linear.teams();
  assert.equal(ctx.hub.linear.status().state, 'connected');
  assert.equal(ctx.hub.settingsRevs.linear, revision + 1);
  assert.equal(ctx.fake.requests('Viewer').length, checks);
});


test('connected sign-in is rejected without changing the stored sign-in', async t => {
  const ctx = await setup(t); await connect(ctx); const before = await saved(ctx);
  await assert.rejects(route(ctx, 'POST', 'sign-in'), error => error.status === 409);
  assert.equal(await saved(ctx), before); assert.equal(ctx.hub.linear.status().state, 'connected');
});

test('cancelled and refused returns preserve an ended sign-in', async t => {
  const ctx = await setup(t); await connect(ctx);
  await ctx.hub.linear.signin.exclusive(() => ctx.hub.linear.signin.end('expired'));
  const before = await saved(ctx);
  for (const [error, outcome] of [['access_denied', 'cancelled'], ['other_refusal', 'refused']]) {
    const attempt = await authorize(ctx);
    assert.equal((await route(ctx, 'POST', 'return', { state: attempt.state, error })).body.outcome, outcome);
    assert.equal(await saved(ctx), before);
  }
});

test('a return from another origin cannot consume the original attempt', async t => {
  const ctx = await setup(t); await route(ctx, 'PUT', 'registration', { client_id: 'invented-client' });
  const attempt = await authorize(ctx), count = ctx.fake.requests('token').length;
  const wrong = await route(ctx, 'POST', 'return', attempt, 'http://127.0.0.1:9999');
  assert.equal(wrong.body.outcome, 'start-again'); assert.equal(ctx.fake.requests('token').length, count);
  assert.equal((await route(ctx, 'POST', 'return', attempt)).body.outcome, 'connected');
  assert.equal(ctx.fake.requests('token').length, count + 1);
});

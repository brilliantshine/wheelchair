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
  const fake = await startFakeLinear({ now }); fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL;
  process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, now, origins: { loopback: ORIGIN }, linearTickInterval: 10, codeVersion: 'invented' });
  if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous;
  await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  await hub.init(); hub.linear.baseUrl = fake.url;
  t.after(async () => { await hub.close(); await fake.close(); });
  return { hub, fake, dir, advance(ms) { time += ms; } };
}
async function route(ctx, method, action, value = {}, origin = ORIGIN) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]); req.method = method; req.headers = { origin };
  let result;
  await routes.handle(ctx.hub, req, {}, new URL(action.startsWith('project?') ? `${ORIGIN}/?${action.split('?')[1]}` : ORIGIN), action ? ['settings', 'linear', action.split('?')[0]] : ['settings', 'linear'], (_, status, body) => { result = { status, body }; });
  return result;
}
async function authorize(ctx) {
  const start = await route(ctx, 'POST', 'sign-in', ctx.signinInput || { project: PROJECT, client_id: 'invented-client', from: null, waiting: 0 });
  const reply = await fetch(start.body.url, { redirect: 'manual' });
  const url = new URL(reply.headers.get('location'));
  return { state: url.searchParams.get('state'), code: url.searchParams.get('code') };
}
async function connect(ctx) {
  assert.equal((await route(ctx, 'POST', 'return', await authorize(ctx))).body.outcome, 'connected');
}
async function until(check) {
  const deadline = Date.now() + 3000;
  while (!await check()) { if (Date.now() >= deadline) throw Error('condition not reached'); await new Promise(resolve => setTimeout(resolve, 10)); }
}
const PROJECT = { machine: 'hub', path: '/project' };
const KEY = JSON.stringify(['hub', '/project']);
const saved = ctx => fs.readFile(path.join(ctx.dir, 'linear/workspaces/workspace/signin.json'), 'utf8');

test('hub timer renews idle sign-in, uses saved pair and stops writes on close', async t => {
  const ctx = await setup(t); await connect(ctx); const before = JSON.parse(await saved(ctx));
  ctx.advance(23 * 3600000);
  await until(async () => JSON.parse(await saved(ctx)).access_token !== before.access_token);
  const renewed = JSON.parse(await saved(ctx));
  await ctx.hub.linear.items.get('workspace').reads.viewer();
  assert.equal(ctx.fake.requests('Viewer').at(-1).headers.authorization, `Bearer ${renewed.access_token}`);
  ctx.advance(23 * 3600000); const hold = ctx.fake.hold('refresh'); t.after(() => hold.release());
  await until(() => ctx.fake.requests('refresh').length === 2);
  await ctx.hub.close(); const atClose = await saved(ctx); hold.release();
  await until(() => !ctx.hub.linearPromise); assert.equal(await saved(ctx), atClose);
});

test('new route attempt fences an exchange already in flight', async t => {
  const ctx = await setup(t);
  const first = await authorize(ctx); const hold = ctx.fake.hold('token'); t.after(() => hold.release());
  const pending = route(ctx, 'POST', 'return', first); await until(() => ctx.fake.requests('token').length === 1);
  const second = await authorize(ctx); hold.release();
  assert.equal((await pending).body.outcome, 'start-again');
  await assert.rejects(saved(ctx), error => error.code === 'ENOENT');
  assert.equal((await route(ctx, 'POST', 'return', second)).body.outcome, 'connected');
});

test('hub timer retries a failed check without an open page', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.fail('Viewer', { status: 503 });
  await route(ctx, 'POST', 'check', { workspace_id: 'workspace' }); await until(() => ctx.hub.linear.items.get('workspace').status().state === 'trouble');
  const count = ctx.fake.requests('Viewer').length; ctx.advance(5000);
  await until(() => ctx.hub.linear.items.get('workspace').status().state === 'connected');
  assert.equal(ctx.fake.requests('Viewer').length, count + 1);
});

test('sign-out route bypasses a rate limit while renewal is due', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.advance(22 * 3600000 - 30000); ctx.fake.limit({ retryAfter: 60 });
  await route(ctx, 'POST', 'check', { workspace_id: 'workspace' });
  await until(() => ctx.hub.linear.items.get('workspace').status().state === 'trouble');
  ctx.advance(31000);
  await until(() => ctx.hub.linear.items.get('workspace').signin.record.renewing_since != null && ctx.hub.linear.items.get('workspace').signin.renewRetryAt != null);
  assert.equal(ctx.fake.requests('refresh').length, 0);
  assert(ctx.hub.linear.items.get('workspace').client.pausedUntil());
  assert(ctx.hub.linear.items.get('workspace').signin.renewRetryAt > 0);
  const before = Date.now(); const result = await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [KEY] });
  assert.equal(result.body.revoked, true); assert.equal(ctx.fake.requests('revoke').length, 1); assert(Date.now() - before < 3000);
});

test('a successful read clears trouble once without another check', async t => {
  const ctx = await setup(t); await connect(ctx); ctx.fake.fail('Viewer', { status: 503 });
  await route(ctx, 'POST', 'check', { workspace_id: 'workspace' }); await until(() => ctx.hub.linear.items.get('workspace').status().state === 'trouble');
  const checks = ctx.fake.requests('Viewer').length, revision = ctx.hub.settingsRevs.linear;
  assert(ctx.hub.linear.items.get('workspace').status().retry_at > ctx.hub.now());
  await (await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' })).teams();
  assert.equal(ctx.hub.linear.items.get('workspace').status().state, 'connected');
  await until(() => ctx.hub.settingsRevs.linear === revision + 1);
  assert.equal(ctx.fake.requests('Viewer').length, checks);
});


test('connected sign-in is rejected without changing the stored sign-in', async t => {
  const ctx = await setup(t); await connect(ctx); const before = await saved(ctx);
  await assert.rejects(route(ctx, 'POST', 'sign-in', { workspace_id: 'workspace' }), error => error.status === 409);
  assert.equal(await saved(ctx), before); assert.equal(ctx.hub.linear.items.get('workspace').status().state, 'connected');
});

test('cancelled and refused returns preserve an ended sign-in', async t => {
  const ctx = await setup(t); await connect(ctx);
  await ctx.hub.linear.items.get('workspace').signin.exclusive(() => ctx.hub.linear.items.get('workspace').signin.end('expired'));
  const before = await saved(ctx); ctx.signinInput = { workspace_id: 'workspace', project: PROJECT };
  for (const [error, outcome] of [['access_denied', 'cancelled'], ['other_refusal', 'refused']]) {
    const attempt = await authorize(ctx);
    assert.equal((await route(ctx, 'POST', 'return', { state: attempt.state, error })).body.outcome, outcome);
    assert.equal(await saved(ctx), before);
  }
});

test('a return from another origin cannot consume the original attempt', async t => {
  const ctx = await setup(t);
  const attempt = await authorize(ctx), count = ctx.fake.requests('token').length;
  const wrong = await route(ctx, 'POST', 'return', attempt, 'http://127.0.0.1:9999');
  assert.equal(wrong.body.outcome, 'start-again'); assert.equal(ctx.fake.requests('token').length, count);
  assert.equal((await route(ctx, 'POST', 'return', attempt)).body.outcome, 'connected');
  assert.equal(ctx.fake.requests('token').length, count + 1);
});

test('workspace and project answers expose exactly the named fields', async t => {
  const ctx = await setup(t); await connect(ctx);
  const list = (await route(ctx, 'GET', '')).body;
  assert.deepEqual(Object.keys(list).sort(), ['addresses', 'registration_url', 'workspaces']);
  const row = list.workspaces[0];
  assert.deepEqual(Object.keys(row).sort(), ['address_changed', 'id', 'name', 'needs_client_id', 'notice', 'person', 'projects', 'reason', 'retry_at', 'since', 'state', 'waiting']);
  assert.deepEqual(row.person, { name: 'Person' }); assert.deepEqual(row.projects, [{ key: KEY, name: 'project', machine: 'hub', disconnected: false }]);
  const item = ctx.hub.linear.items.get('workspace'), originalStatus = item.status.bind(item);
  item.status = () => ({ ...originalStatus(), private_field: 'private-marker' });
  ctx.hub.linear.attempts.notices.set(ctx.hub.linear.attempts.projectKey(KEY), { kind: 'cancelled', person: { name: 'Person', private_field: 'private-marker' }, workspace: null, other_person: null, other_workspace: null, private_field: 'private-marker' });
  const view = (await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject')).body;
  assert(!JSON.stringify(view).includes('private-marker')); assert.deepEqual(view.notice, { kind: 'cancelled', person: { name: 'Person' }, workspace: null, other_person: null, other_workspace: null });
  assert.deepEqual(Object.keys(view).sort(), ['addresses', 'choices', 'notice', 'registration_url', 'remembered', 'setup', 'waiting', 'workspace']);
  assert.deepEqual(view.workspace, row); assert.deepEqual(view.choices, [row]);
  assert.deepEqual((await route(ctx, 'POST', 'check', { workspace_id: 'workspace' })).body, { ok: true });
  assert.deepEqual((await route(ctx, 'POST', 'addresses', { workspace_id: 'workspace' })).body, { ok: true });
  assert.deepEqual((await route(ctx, 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: 'workspace', waiting: 0 })).body.workspace, row);
});

test('routes validate bodies, methods, limits, unknown workspaces and project admission', async t => {
  const ctx = await setup(t); await connect(ctx);
  const actions = ['', 'project', 'check', 'sign-in', 'return', 'addresses', 'sign-out'];
  for (const action of actions) await assert.rejects(route(ctx, 'PATCH', action), e => e.status === 405);
  await assert.rejects(route(ctx, 'PUT', 'registration', { client_id: 'invented-client' }), e => e.status === 404);
  for (const action of actions.slice(1)) {
    const method = action === 'project' ? 'PUT' : 'POST';
    await assert.rejects(route(ctx, method, action, { extra: true }), e => e.status === 400);
    await assert.rejects(route(ctx, method, action, { extra: 'x'.repeat(16385) }), e => e.status === 413);
  }
  for (const action of ['check', 'addresses', 'sign-in', 'sign-out']) {
    const input = { workspace_id: 'missing', ...(action === 'sign-out' ? { waiting: 0, projects: [] } : {}) };
    await assert.rejects(route(ctx, 'POST', action, input), e => e.status === 404);
  }
  await assert.rejects(route(ctx, 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: 'missing', waiting: 0 }), e => e.status === 404);
  await assert.rejects(route(ctx, 'GET', 'project?machine=missing&path=%2Fproject'), e => e.status === 404 && e.message === 'Unknown machine');
  const settings = require('../app/settings'); await settings.update(ctx.hub, value => { value.disconnected_projects = [PROJECT]; });
  for (const [method, action, input] of [['GET', 'project?machine=hub&path=%2Fproject'], ['PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }], ['POST', 'sign-in', { project: PROJECT, client_id: 'invented-client', from: 'workspace', waiting: 0 }]]) {
    await assert.rejects(route(ctx, method, action, input), e => e.status === 409 && /disconnect/i.test(e.message));
  }
});

test('route conflicts return current values without changing disk', async t => {
  const ctx = await setup(t); await connect(ctx); const item = ctx.hub.linear.items.get('workspace');
  await item.signin.end('expired');
  await item.writes.add(KEY, { key: 'waiting', op: 'createIssue', input: { team_id: 'team', title: 'Test' } });
  const files = ['projects.json', 'workspaces/workspace/signin.json', 'workspaces/workspace/writes.json'];
  const disk = () => Promise.all(files.map(file => fs.readFile(path.join(ctx.dir, 'linear', file), 'utf8')));
  const before = await disk();
  for (const [action, input] of [['project', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }], ['sign-in', { project: PROJECT, client_id: 'invented-client', from: null, waiting: 1 }]]) {
    const result = await route(ctx, action === 'project' ? 'PUT' : 'POST', action, input);
    assert.deepEqual(result, { status: 409, body: { error: 'conflict', detail: 'The project or waiting posts changed', waiting: 1, workspace_id: 'workspace' } }); assert.deepEqual(await disk(), before);
  }
  const result = await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [] });
  assert.deepEqual(result, { status: 409, body: { error: 'conflict', detail: 'The projects or waiting posts changed', waiting: 1, projects: [{ key: KEY, name: 'project', machine: 'hub', disconnected: false }] } });
  assert.deepEqual(await disk(), before);
  item.signin.signingOut = true;
  await assert.rejects(route(ctx, 'PUT', 'project', { project: { machine: 'hub', path: '/other' }, from: null, workspace_id: 'workspace', waiting: 0 }), e => e.status === 409 && e.message === 'Workspace is signing out');
  item.signin.signingOut = false; assert.deepEqual(await disk(), before);
});

test('unexpected storage failures return a fixed route error', async t => {
  const ctx = await setup(t); await connect(ctx); const old = ctx.hub.linear.projects.save;
  ctx.hub.linear.projects.save = async () => { throw Error('private storage detail'); };
  await assert.rejects(route(ctx, 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }), e => e.status === 500 && e.message === 'Linear could not complete the request.');
  ctx.hub.linear.projects.save = old;
});

test('linear revision follows workspace, setup, notice and choice changes only', async t => {
  const ctx = await setup(t), rev = () => ctx.hub.settingsRevs.linear;
  const initial = rev(); await route(ctx, 'GET', ''); assert.equal(rev(), initial);
  const a = await authorize(ctx); assert(rev() > initial); const attempted = rev();
  await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject'); assert.equal(rev(), attempted);
  await route(ctx, 'POST', 'return', { state: a.state, error: 'access_denied' }); assert(rev() > attempted);
  const notice = rev(); await connect(ctx); assert(rev() > notice);
  const connected = rev(); await route(ctx, 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: 'workspace', waiting: 0 }); assert.equal(rev(), connected);
  await route(ctx, 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }); assert(rev() > connected);
});

test('unreadable sign-in can reconnect and sign out through routes', async t => {
  const ctx = await setup(t); await connect(ctx); const item = ctx.hub.linear.items.get('workspace');
  await fs.writeFile(path.join(ctx.dir, 'linear/workspaces/workspace/signin.json'), '{'); await item.signin.init();
  assert.equal(item.status().reason, 'unreadable');
  ctx.signinInput = { workspace_id: 'workspace' }; const a = await authorize(ctx);
  assert.equal((await route(ctx, 'POST', 'return', a)).body.outcome, 'connected');
  assert.equal(item.status().state, 'connected');
  assert.deepEqual((await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [KEY] })).body, { revoked: true });
  assert.deepEqual((await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject')).body.remembered, [{ name: 'Workspace', client_id: 'invented-client' }]);
});

test('every route turns unexpected failures into fixed text', async t => {
  const ctx = await setup(t); await connect(ctx); const linear = ctx.hub.linear, item = linear.items.get('workspace');
  const cases = [
    [linear, 'workspaces', 'GET', ''], [linear, 'projectView', 'GET', 'project?machine=hub&path=%2Fproject'],
    [linear.projects, 'move', 'PUT', 'project', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }],
    [item, 'check', 'POST', 'check', { workspace_id: 'workspace' }],
    [linear.attempts, 'start', 'POST', 'sign-in', { workspace_id: 'workspace' }],
    [linear.attempts, 'returned', 'POST', 'return', { state: 's', code: 'c' }],
    [item.registration, 'added', 'POST', 'addresses', { workspace_id: 'workspace' }],
    [item.signin, 'signout', 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [KEY] }]
  ];
  for (const [owner, name, method, action, input] of cases) {
    const old = owner[name]; owner[name] = async () => { throw Error('private storage detail'); };
    try { await assert.rejects(route(ctx, method, action, input), e => e.status === 500 && e.message === 'Linear could not complete the request.'); }
    finally { owner[name] = old; }
  }
});

test('workspace lists are sorted, exclude signing-out choices and offer remembered clients', async t => {
  const ctx = await setup(t); await connect(ctx);
  const linear = ctx.hub.linear, current = linear.items.get('workspace');
  ctx.fake.workspace({ id: 'alpha', name: 'Alpha', clientId: 'alpha-client', person: { id: 'alpha-person', name: 'Alpha Person' } });
  ctx.signinInput = { project: { machine: 'hub', path: '/other' }, client_id: 'alpha-client', from: null, waiting: 0 };
  assert.equal((await route(ctx, 'POST', 'return', await authorize(ctx))).body.outcome, 'connected');
  assert.deepEqual((await route(ctx, 'GET', '')).body.workspaces.map(w => w.name), ['Alpha', 'Workspace']);
  current.signin.signingOut = true;
  let view = (await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject')).body;
  assert.equal(view.workspace.id, 'workspace'); assert.deepEqual(view.choices.map(w => w.id), ['alpha']);
  current.signin.signingOut = false;
  await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [KEY] });
  await fs.writeFile(path.join(ctx.dir, 'linear/registration.json'), JSON.stringify({ client_id: 'legacy-client', addresses: [] }));
  view = (await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject')).body;
  assert.deepEqual(view.remembered, [{ name: 'Workspace', client_id: 'invented-client' }, { name: 'From before the update', client_id: 'legacy-client' }]);
});

test('route passes application validation messages without copying them', async t => {
  const ctx = await setup(t);
  for (const [client_id, message] of [['lin_invented', 'That is a key, not a client ID'], ['short', 'Enter a valid client ID']]) {
    await assert.rejects(route(ctx, 'POST', 'sign-in', { project: PROJECT, client_id, from: null, waiting: 0 }), e => e.status === 400 && e.message === message);
  }
  await connect(ctx); const item = ctx.hub.linear.items.get('workspace'); await item.signin.end('registration');
  await assert.rejects(route(ctx, 'POST', 'sign-in', { workspace_id: 'workspace' }), e => e.status === 400 && e.message === 'Enter a client ID first');
});

test('all other conflict fences leave Linear files unchanged', async t => {
  const ctx = await setup(t); await connect(ctx); const linear = ctx.hub.linear, item = linear.items.get('workspace');
  const files = ['projects.json', 'workspaces/workspace/signin.json', 'workspaces/workspace/registration.json'];
  const disk = () => Promise.all(files.map(file => fs.readFile(path.join(ctx.dir, 'linear', file), 'utf8')));
  let before = await disk();
  await assert.rejects(route(ctx, 'POST', 'sign-in', { workspace_id: 'workspace' }), e => e.status === 409 && e.message === 'Sign-in has not ended');
  linear.attempts.closed = true;
  await assert.rejects(route(ctx, 'POST', 'sign-in', { workspace_id: 'workspace' }), e => e.status === 409 && e.message === 'Sign-in is unavailable');
  linear.attempts.closed = false; assert.deepEqual(await disk(), before);
  ctx.hub.removingProjects.add(KEY);
  await assert.rejects(route(ctx, 'GET', 'project?machine=hub&path=%2Fproject'), e => e.status === 409 && e.message === 'This project is being removed');
  ctx.hub.removingProjects.delete(KEY); assert.deepEqual(await disk(), before);
  const conflict = await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [] });
  assert.deepEqual(conflict.body, { error: 'conflict', detail: 'The projects or waiting posts changed', waiting: 0, projects: [{ key: KEY, name: 'project', machine: 'hub', disconnected: false }] });
  assert.deepEqual(await disk(), before);
  await item.signin.end('expired'); before = await disk();
  const stale = await route(ctx, 'PUT', 'project', { project: PROJECT, from: null, workspace_id: null, waiting: 0 });
  assert.deepEqual(stale.body, { error: 'conflict', detail: 'The project or waiting posts changed', waiting: 0, workspace_id: 'workspace' });
  assert.deepEqual(await disk(), before);
});

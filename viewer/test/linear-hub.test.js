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
  await hub.init();
  if (hub.linearPromise) await hub.linearPromise; hub.linear.baseUrl = fake.url;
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
  assert.deepEqual(Object.keys(view).sort(), ['addresses', 'choices', 'notice', 'registration_url', 'remembered', 'routing_notices', 'setup', 'waiting', 'workspace']);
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

test('every route rejects malformed fields without writing Linear state', async t => {
  const ctx = await setup(t); await connect(ctx);
  const snapshot = async dir => Object.fromEntries((await Promise.all((await fs.readdir(dir, { withFileTypes: true })).map(async e => {
    const file = path.join(dir, e.name); return [e.name, e.isDirectory() ? await snapshot(file) : await fs.readFile(file, 'utf8')];
  }))));
  const before = await snapshot(path.join(ctx.dir, 'linear'));
  const cases = [
    ['project', 'PUT', { project: PROJECT, from: 'workspace', workspace_id: null, waiting: 0 }, { project: [null, {}, { machine: 'hub' }, { path: '/project' }, { ...PROJECT, extra: 1 }, { machine: 1, path: '/project' }, { machine: 'hub', path: 1 }], from: [1, ''], workspace_id: [1, ''], waiting: [-1, 0.5, '0'] }],
    ['sign-in', 'POST', { project: PROJECT, client_id: 'invented-client', from: null, waiting: 0 }, { project: [null, { machine: 'hub' }, { path: '/project' }, { machine: 1, path: '/project' }, { machine: 'hub', path: 1 }, { ...PROJECT, extra: 1 }], client_id: [1, null], from: [1, ''], waiting: [-1, 0.5, '0'] }],
    ['sign-in', 'POST', { workspace_id: 'workspace', client_id: 'invented-client', project: PROJECT }, { workspace_id: [1, ''], client_id: [1, null], project: [null, { machine: 'hub' }, { path: '/project' }, { machine: 1, path: '/project' }, { machine: 'hub', path: 1 }, { ...PROJECT, extra: 1 }] }],
    ['return', 'POST', { state: 'state', code: 'code' }, { state: [1, ''], code: [1, ''] }],
    ['return', 'POST', { state: 'state', error: 'error' }, { state: [null, ''], error: [1, ''] }],
    ['check', 'POST', { workspace_id: 'workspace' }, { workspace_id: [null, 1, ''] }],
    ['addresses', 'POST', { workspace_id: 'workspace' }, { workspace_id: [null, 1, ''] }],
    ['sign-out', 'POST', { workspace_id: 'workspace', waiting: 0, projects: [KEY] }, { workspace_id: [1, ''], waiting: [-1, 0.5, '0'], projects: [null, 'x', [1]] }]
  ];
  for (const [action, method, valid, fields] of cases) {
    const bodies = [{ ...valid, extra: true }, ...Object.entries(fields).flatMap(([key, values]) => values.map(value => ({ ...valid, [key]: value })))];
    for (const key of Object.keys(valid)) {
      if (action === 'sign-in' && valid.workspace_id && key !== 'workspace_id') continue;
      const body = { ...valid }; delete body[key]; bodies.push(body);
    }
    if (action === 'return') bodies.push({ state: 'state', code: 'code', error: 'error' });
    for (const body of bodies) {
      await assert.rejects(route(ctx, method, action, body), e => e.status === 400, `${action}: ${JSON.stringify(body)}`);
      assert.deepEqual(await snapshot(path.join(ctx.dir, 'linear')), before);
    }
  }
});

test('route forwards an owner validation sentence unchanged', async t => {
  const ctx = await setup(t); const owner = ctx.hub.linear.attempts, start = owner.start;
  owner.start = async () => { throw Object.assign(new Error('An invented validation sentence.'), { status: 400 }); };
  try { await assert.rejects(route(ctx, 'POST', 'sign-in', { project: PROJECT, client_id: 'invented-client', from: null, waiting: 0 }), e => e.status === 400 && e.message === 'An invented validation sentence.'); }
  finally { owner.start = start; }
});

test('setup and notice alone each advance the Linear revision', async t => {
  const ctx = await setup(t), linear = ctx.hub.linear, rev = () => ctx.hub.settingsRevs.linear;
  let before = rev(); await linear.projects.saveSetup(PROJECT, 'invented-client'); assert(rev() > before);
  const attempt = await authorize(ctx); before = rev();
  await route(ctx, 'POST', 'return', { state: attempt.state, error: 'access_denied' }); assert(rev() > before);
});

test('each unreadable workspace file supports reconnect and sign-out through routes', async t => {
  for (const file of ['registration', 'signin', 'writes']) for (const action of ['reconnect', 'sign-out']) {
    const ctx = await setup(t); await connect(ctx); const item = ctx.hub.linear.items.get('workspace');
    const owner = file === 'registration' ? item.registration : item[file];
    await fs.writeFile(owner.file, '{'); await owner.init();
    assert.equal(item.status().reason, 'unreadable', `${file} ${action}`);
    if (action === 'reconnect') {
      ctx.signinInput = { workspace_id: 'workspace', client_id: 'invented-client' };
      const result = await route(ctx, 'POST', 'return', await authorize(ctx));
      assert.equal(result.body.outcome, 'connected', file); assert.equal(item.status().state, 'connected', file);
    } else {
      const result = await route(ctx, 'POST', 'sign-out', { workspace_id: 'workspace', waiting: 0, projects: [KEY] });
      assert.equal(result.status, 200, file); assert.equal(item.signedIn(), false, file);
    }
  }
});

test('route answers include saved setup, real workspace notice and return destination', async t => {
  const ctx = await setup(t); await connect(ctx);
  const item = ctx.hub.linear.items.get('workspace'); ctx.fake.revokeAll();
  await item.check(); await until(() => item.status().state === 'ended');
  ctx.fake.denyNext('access_denied');
  const start = await route(ctx, 'POST', 'sign-in', { workspace_id: 'workspace', project: PROJECT });
  assert.deepEqual(Object.keys(start.body), ['url']);
  const url = new URL((await fetch(start.body.url, { redirect: 'manual' })).headers.get('location'));
  const result = await route(ctx, 'POST', 'return', { state: url.searchParams.get('state'), error: url.searchParams.get('error') });
  assert.deepEqual(result.body, { outcome: 'cancelled', next: '/wheelchair/app/projects?machine=hub&project=%2Fproject&tab=settings#linear' });
  const row = (await route(ctx, 'GET', '')).body.workspaces[0];
  assert.deepEqual(row.notice, { kind: 'cancelled', person: null, workspace: null, other_person: null, other_workspace: null });
  assert.deepEqual(Object.keys(row).sort(), ['address_changed', 'id', 'name', 'needs_client_id', 'notice', 'person', 'projects', 'reason', 'retry_at', 'since', 'state', 'waiting']);
  const fresh = await route(ctx, 'POST', 'sign-in', { project: PROJECT, client_id: 'invented-client', from: 'workspace', waiting: 0 });
  assert.deepEqual(Object.keys(fresh.body), ['url']);
  const view = (await route(ctx, 'GET', 'project?machine=hub&path=%2Fproject')).body;
  assert.deepEqual(view.setup, { client_id: 'invented-client' });
  assert.deepEqual(Object.keys(view).sort(), ['addresses', 'choices', 'notice', 'registration_url', 'remembered', 'routing_notices', 'setup', 'waiting', 'workspace']);
});

test('a watcher registered after the hub starts receives reset and later changes', async t => {
  const ctx = await setup(t); await connect(ctx);
  const events = [];
  await ctx.hub.linear.watch({ machine: 'hub', project: '/project', name: 'board' }, event => events.push(event));
  await until(() => events.length === 1); assert.equal(events[0].type, 'reset');
  await ctx.hub.linear.items.get('workspace').reads.createIssue({ id: 'hub-change', team_id: 'team', title: 'Hub change' });
  ctx.advance(60000); await until(() => events.length === 2);
  assert.equal(events[1].type, 'change'); assert.equal(events[1].record.id, 'hub-change');
});

test('hub close fences a held check and handler without modifying changes afterwards', { timeout: 3000 }, async t => {
  const ctx = await setup(t); await connect(ctx); const events = [];
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  await ctx.hub.linear.watch({ machine: 'hub', project: '/project', name: 'board' }, event => { events.push(event); return held; });
  await until(() => events.length === 1); const hold = ctx.fake.hold('ChangedIssues'); t.after(() => hold.release());
  const beforeCount = ctx.fake.requests('ChangedIssues').length; ctx.advance(60000);
  await until(() => ctx.fake.requests('ChangedIssues').length > beforeCount);
  const file = path.join(ctx.dir, 'linear/workspaces/workspace/changes.json');
  const before = await fs.readFile(file), stat = await fs.stat(file);
  await ctx.hub.close(); assert.equal(events[0].current(), false);
  release(); hold.release(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await fs.readFile(file), before); assert.equal((await fs.stat(file)).mtimeMs, stat.mtimeMs);
});

function seedIssue(ctx) {
  ctx.fake.data.issues.push({
    id: 'first', identifier: 'ABC-1', url: 'https://example.invalid/first', title: 'Original',
    team: { id: 'team' }, state: { id: 'state' }, assignee: { id: 'person' }, creator: { id: 'person' },
    labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null
  });
}

test('an unavailable issue read marks trouble and the timer clears it after Linear answers', async t => {
  const ctx = await setup(t); await connect(ctx); seedIssue(ctx);
  const workspace = ctx.hub.linear.items.get('workspace');
  const linear = await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' });
  ctx.fake.fail('Issues', { status: 503, times: 2 });
  await assert.rejects(linear.issue('first'), { kind: 'offline' });
  assert.equal(workspace.status().state, 'trouble');
  assert.equal(workspace.status().retry_at, ctx.hub.now() + 5000);
  await assert.rejects(linear.issue('first'), { kind: 'offline' });
  assert.equal(workspace.status().retry_at, ctx.hub.now() + 5000);
  assert.equal(workspace.signin.backoff, 10000);
  const checks = ctx.fake.requests('Viewer').length;
  ctx.advance(5000);
  await until(() => workspace.status().state === 'connected');
  assert.equal(ctx.fake.requests('Viewer').length, checks + 1);
});

test('an unavailable queued write marks trouble and clears after Linear answers', async t => {
  const ctx = await setup(t); await connect(ctx); seedIssue(ctx);
  const workspace = ctx.hub.linear.items.get('workspace');
  const linear = await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' });
  ctx.fake.fail('UpdateIssue', { status: 503 });
  await linear.writes.add({ key: 'unavailable-write', op: 'updateIssue', issueId: 'first', input: { title: 'Changed' } });
  await until(() => workspace.writes.get(KEY, 'unavailable-write')?.status === 'uncertain');
  assert.equal(workspace.status().state, 'trouble');
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
  ctx.advance(5000);
  await until(() => workspace.status().state === 'connected');
  await until(() => workspace.writes.get(KEY, 'unavailable-write')?.status === 'settled');
  assert.equal(ctx.fake.data.issues[0].title, 'Changed');
});

test('a refused write and rate-limited read do not mark the workspace offline', async t => {
  const ctx = await setup(t); await connect(ctx); seedIssue(ctx);
  const workspace = ctx.hub.linear.items.get('workspace');
  const linear = await ctx.hub.linear.forProject({ machine: 'hub', project: '/project' });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await linear.writes.add({ key: 'refused-write', op: 'updateIssue', issueId: 'first', input: { title: 'Changed' } });
  await until(() => workspace.writes.get(KEY, 'refused-write')?.status === 'settled');
  assert.equal(workspace.writes.get(KEY, 'refused-write').kind, 'not-allowed');
  assert.equal(workspace.status().state, 'connected');
  await assert.rejects(workspace.reads.send('Issues', { filter: { id: { in: ['first'] } }, archived: true },
    { check: () => false }), { kind: 'workspace-changed' });
  assert.equal(workspace.status().state, 'connected');
  ctx.fake.limit({ retryAfter: 60 });
  await assert.rejects(linear.issue('first'), { kind: 'busy' });
  assert.equal(workspace.status().state, 'connected');
  assert.equal(workspace.status().retry_at, null);
});

test('a failed workspace check records one retry delay', async t => {
  const ctx = await setup(t); await connect(ctx);
  const workspace = ctx.hub.linear.items.get('workspace');
  ctx.fake.fail('Viewer', { status: 503 });
  const before = ctx.hub.now();
  await workspace.check();
  await until(() => workspace.status().state === 'trouble');
  assert.equal(workspace.status().retry_at, before + 5000);
  assert.equal(workspace.signin.backoff, 10000);
});


const {
  makeThread, seedBoardProject, seedFakeIssue, seedFakeComment, seedNotification,
  setupComments, startHubOn, connectWorkspace, commentRoute, initRealFeeds,
  pollNotifications, pollChanges, queuedCommentEntries, commentRef, seedClaimedComments,
} = require('./helpers/linear-comments');
const settings = require('../app/settings');
const outbox = require('../app/linear-updates/outbox');
const projectLead = require('../app/project-lead');
const lcd = require('../app/linear-comment-delivery');

test('real feeds join arrival orders, route via scoped tool/Writes, and suppress edited agent posts across restart', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  seedFakeIssue(ctx.fake, { id: 'issue-1', projectId: 'proj-1', teamId: 'team-1', updatedAt: ctx.iso(0) });
  const linked = makeThread({ id: 't-linked', project: '/project', ready: false });
  const pl = makeThread({ id: 't-pl', project: '/project', projectLead: true, ready: false });
  await ctx.hub.save(linked); await ctx.hub.save(pl);
  const key = await seedBoardProject(ctx.hub, {
    links: { 't-linked': { issue_id: 'issue-1', round: 1 } },
    issues: { 'issue-1': { record: { id: 'issue-1', identifier: 'ABC-1', url: 'https://linear.app/example/issue/ABC-1', team_id: 'team-1', project_id: 'proj-1' } } },
    runs: { 't-linked': { 1: { issue_id: 'issue-1', made_here: true, text: {}, linear: {}, tried: {}, hands_off: [], suffix: null, summary: null, blocked: null, status: { comment_id: null, body: null }, told: { ready: [], blocked: false, merged: false }, unlinked: false, create_refused: false, reminded: { issue: false, parts_rev: null }, finished: null } } },
    updatesSince: ctx.iso(0),
  });
  const ws = ctx.hub.linear.items.get('workspace');
  assert.equal((await initRealFeeds(ctx, ws)).cycle, 1);

  // Order 1: comment arrives first via real Changes watcher with plain @ text -> waits 2 real T1 cycles (1 -> 3).
  seedFakeComment(ctx.fake, { id: 'c-plain', body: '@Person please check', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-plain']));
  await ctx.hub.linearComments.tick();
  assert.equal(queuedCommentEntries(await ctx.hub.thread('t-linked')).length, 0);
  assert.equal((await pollNotifications(ctx, ws)).cycle, 2);
  await ctx.hub.linearComments.tick();
  assert.equal(queuedCommentEntries(await ctx.hub.thread('t-linked')).length, 0);
  assert.equal((await pollNotifications(ctx, ws)).cycle, 3);
  await ctx.hub.linearComments.tick();
  const linkedEntries = queuedCommentEntries(await ctx.hub.thread('t-linked'));
  assert.equal(linkedEntries.length, 1);
  assert.ok(!linkedEntries[0].text.includes('@Person please check'));

  // Order 2: scrubbed real IssueNotification arrives first, comment second -> routes immediately to PL.
  seedNotification(ctx.fake, { id: 'n-tag', commentId: 'c-tag', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) });
  await pollNotifications(ctx, ws);
  seedFakeComment(ctx.fake, { id: 'c-tag', body: 'Need PL answer', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) });
  await pollChanges(ctx, ws);
  await until(async () => queuedCommentEntries(await ctx.hub.thread('t-pl')).length === 1);
  assert.equal(ctx.fake.requests('MentionNotifications').length >= 4, true);
  assert.equal(ctx.fake.requests('ChangedComments').length >= 2, true);

  // Scoped role route reads & replies through real Writes.addGuardedComment; body never hits thread state.
  const plRef = commentRef(ctx.hub, 'workspace', 'c-tag');
  const readRes = await commentRoute(ctx, { calling_session: pl.active_lead, action: 'read', ref: plRef });
  assert.equal(readRes.status, 200);
  assert.equal(readRes.body.comment.id, 'c-tag');
  assert.equal(readRes.body.issue.id, 'issue-1');
  assert.ok(!JSON.stringify(await ctx.hub.thread('t-pl')).includes('Need PL answer'));
  const replyRes = await commentRoute(ctx, { calling_session: pl.active_lead, action: 'reply', ref: plRef, body: 'PL answer' });
  assert.equal(replyRes.status, 200);
  await until(() => ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-tag'].status === 'posted');

  // Real automatic status comment producer via linearUpdates outbox + Writes.add.
  let statusRow;
  await ctx.hub.linearBoard.store.change(key, draft => {
    statusRow = outbox.reserve(draft, { thread: 't-linked', round: 1 }, 'status', 'issue-1', { op: 'createComment', input: { body: 'Status update' } });
  });
  await outbox.handOver(ctx.hub.linearUpdates, { key, machine: 'hub', path: '/project' }, statusRow);
  await until(() => ctx.fake.data.comments.some(c => c.body.includes('Status update')));
  const statusComment = ctx.fake.data.comments.find(c => c.body.includes('Status update'));
  const replyComment = ctx.fake.data.comments.find(c => c.id === replyRes.body.id);
  assert.equal(replyComment.parentId, 'c-tag');
  assert.equal(Object.hasOwn(JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear', 'comments.json'), 'utf8')), 'outgoing_ids'), false);

  // Edit both agent posts to drop AGENT_LINE, add a human comment from the same account, restart Hub.
  statusComment.body = 'Status edited without suffix'; statusComment.updatedAt = ctx.iso(5000);
  replyComment.body = 'Reply edited without suffix'; replyComment.updatedAt = ctx.iso(5001);
  seedFakeComment(ctx.fake, { id: 'c-human', userId: 'person', userName: 'Person', body: 'My own note', createdAt: ctx.iso(5002), updatedAt: ctx.iso(5002) });
  await ctx.hub.close();

  const startupHold = ctx.fake.hold('MentionNotifications'); t.after(() => startupHold.release());
  const restarted = await startHubOn(t, ctx.dir, ctx.fake, ctx.now);
  await restarted.linearComments.syncWatchers();
  const ws2 = restarted.linear.items.get('workspace');
  await startupHold.waitUntilHeld;
  const beforeRestartCycle = ws2.notifications.status().cycle;
  assert.equal(ws2.notifications.status().ready, false);
  // Observe c-human while post-restart notification poll is still in flight (ready=false): captures cycle, waits +2 (not +3).
  await pollChanges({ hub: restarted, now: ctx.now, advance: ctx.advance }, ws2);
  await until(() => Boolean(restarted.linearComments.store.data.workspaces.workspace?.comments?.['c-human']));
  assert.equal(ws2.writes.hasOutgoingComment(statusComment.id), true);
  assert.equal(ws2.writes.hasOutgoingComment(replyComment.id), true);
  assert.equal(restarted.linearComments.store.data.workspaces.workspace.comments[statusComment.id], undefined);
  assert.equal(restarted.linearComments.store.data.workspaces.workspace.comments[replyComment.id], undefined);
  assert.equal(restarted.linearComments.store.data.workspaces.workspace.comments['c-human'].wait_until_cycle, beforeRestartCycle + 2);
  startupHold.release();
  await until(() => ws2.notifications.status().cycle === beforeRestartCycle + 1 && ws2.notifications.status().ready);
  await restarted.linearComments.tick();
  assert.equal(queuedCommentEntries(await restarted.thread('t-linked')).length, 1);
  assert.equal((await pollNotifications(ctx, ws2)).cycle, beforeRestartCycle + 2);
  await restarted.linearComments.tick();
  assert.equal(queuedCommentEntries(await restarted.thread('t-linked')).length, 2);
});

test('real T1 matching covers wrong recipient, read/archived, incomplete/failed poll, late tag, and edit/delete before send', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const linked = makeThread({ id: 't-linked', ready: false });
  const pl = makeThread({ id: 't-pl', projectLead: true, ready: false });
  await ctx.hub.save(linked); await ctx.hub.save(pl);
  await seedBoardProject(ctx.hub, { links: { 't-linked': { issue_id: 'issue-1', round: 1 } } });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);

  // Wrong recipient, wrong issue, read notification, and archived notification through real MentionNotifications.
  seedNotification(ctx.fake, { id: 'n-wrong-user', commentId: 'c-wrong', issueId: 'issue-1', personId: 'other-person', createdAt: ctx.iso(1000) });
  seedNotification(ctx.fake, { id: 'n-wrong-issue', commentId: 'c-wrong', issueId: 'issue-other', personId: 'person', createdAt: ctx.iso(1001) });
  seedNotification(ctx.fake, { id: 'n-read', commentId: 'c-read', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(1002), readAt: ctx.iso(1003) });
  seedNotification(ctx.fake, { id: 'n-arch', commentId: 'c-arch', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(1004), archivedAt: ctx.iso(1005) });
  seedFakeComment(ctx.fake, { id: 'c-wrong', body: '@Person look', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  seedFakeComment(ctx.fake, { id: 'c-read', body: 'read tag', createdAt: ctx.iso(1002), updatedAt: ctx.iso(1002) });
  seedFakeComment(ctx.fake, { id: 'c-arch', body: 'archived tag', createdAt: ctx.iso(1004), updatedAt: ctx.iso(1004) });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-arch']?.status === 'offered');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-read'].owner.role, 'project');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-arch'].owner.role, 'project');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-wrong'].mention_verified, false);

  // Unavailable/incomplete poll holds positive mention and captures completed cycle (baseCycle + 2, not +3).
  const baseCycle = ws.notifications.status().cycle;
  ctx.fake.fail('MentionNotifications', { status: 503 });
  assert.equal((await pollNotifications(ctx, ws)).ready, false);
  seedNotification(ctx.fake, { id: 'n-hold', commentId: 'c-hold-pos', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(2000) });
  seedFakeComment(ctx.fake, { id: 'c-hold-pos', body: 'hold me', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) });
  seedFakeComment(ctx.fake, { id: 'c-ord', body: 'ordinary during failure', createdAt: ctx.iso(2001), updatedAt: ctx.iso(2001) });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-ord']));
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-ord'].wait_until_cycle, baseCycle + 2);
  const notifHold = ctx.fake.hold('MentionNotifications'); t.after(() => notifHold.release());
  ctx.advance(60000);
  const inFlightPoll = ws.notifications.check();
  await notifHold.waitUntilHeld;
  assert.equal(ws.notifications.status().ready, false);
  await ctx.hub.linearComments.tick();
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-hold-pos'].status, 'pending');
  notifHold.release();
  await inFlightPoll;
  assert.equal(ws.notifications.status().cycle, baseCycle + 1);
  await ctx.hub.linearComments.tick();
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-hold-pos'].owner.role, 'project');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-ord'].status, 'pending');
  await pollNotifications(ctx, ws);
  assert.equal(ws.notifications.status().cycle, baseCycle + 2);
  await ctx.hub.linearComments.tick();
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-ord'].owner.role, 'thread');

  // Late tag arrives while due notification poll runs on thread lead reply: invalidates draft & promotes to PL.
  const ordRef = commentRef(ctx.hub, 'workspace', 'c-ord');
  seedNotification(ctx.fake, { id: 'n-late', commentId: 'c-ord', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(3000) });
  ctx.advance(60000);
  const lateReply = await commentRoute(ctx, { calling_session: linked.active_lead, action: 'reply', ref: ordRef, body: 'Should block' });
  assert.equal(lateReply.status, 409);
  await until(async () => { await ctx.hub.linearComments.tick(); return ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-ord'].owner?.role === 'project'; });
  const ordRec = ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-ord'];
  assert.equal(ordRec.claim, null);
  assert.equal(ordRec.owner.role, 'project');
  assert.equal(ctx.fake.requests('CreateComment').length, 0);

  // Edit and deletion before send cancel reply through real Writes + guard with zero CreateComment sent.
  const readRef = commentRef(ctx.hub, 'workspace', 'c-read');
  ctx.fake.data.comments.find(c => c.id === 'c-read').updatedAt = ctx.iso(9000);
  assert.equal((await commentRoute(ctx, { calling_session: pl.active_lead, action: 'reply', ref: readRef, body: 'Stale' })).status, 409);
  const archRef = commentRef(ctx.hub, 'workspace', 'c-arch');
  ctx.fake.data.comments = ctx.fake.data.comments.filter(c => c.id !== 'c-arch');
  assert.equal((await commentRoute(ctx, { calling_session: pl.active_lead, action: 'reply', ref: archRef, body: 'Gone' })).status, 410);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-arch'].status, 'closed');
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('delivery uses thread lock, coalesces via T3 receipt, ignores text substring, and enforces tri-state canDeliver', async t => {
  const ctx = await setupComments(t, { withMachine: true }); await connectWorkspace(ctx);
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const linked = makeThread({ id: 't-linked', leadName: 'wc-t-linked-lead-1', sessionInstance: 'inst-1', ready: false, turnEnded: true });
  await ctx.hub.save(linked);
  await seedBoardProject(ctx.hub, { links: { 't-linked': { issue_id: 'issue-1', round: 1 } } });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);

  seedFakeComment(ctx.fake, { id: 'c-del', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-del']));
  await pollNotifications(ctx, ws);
  await pollNotifications(ctx, ws);
  await ctx.hub.linearComments.tick();
  await until(async () => queuedCommentEntries(await ctx.hub.thread('t-linked')).length === 1);
  const ref = commentRef(ctx.hub, 'workspace', 'c-del');
  const offerId = ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-del'].active_offer.offer_id;
  assert.equal(lcd.hasOffered(await ctx.hub.thread('t-linked'), (await ctx.hub.thread('t-linked')).sessions[0], ref, offerId), true);

  // Crash after enqueue left the queue while T3 ledger persists; user text containing ref must not suppress replay.
  const afterCrash = await ctx.hub.thread('t-linked');
  afterCrash.sessions[0].queue = [{ id: 'user-mention', source: 'user', text: `mentioning ${ref} literally`, at: ctx.iso(2000) }];
  afterCrash.queues['wc-t-linked-lead-1'] = afterCrash.sessions[0].queue;
  await ctx.hub.save(afterCrash);
  await ctx.hub.linearComments.store.mutate(tx => { tx.workspace('workspace').comments['c-del'].active_offer.delivery_state = 'pending'; return true; });
  const submitsBefore = ctx.machine.submits().length;
  const dedup = await ctx.hub.linearComments.deliverOffer('workspace', 'c-del', offerId, { force: true });
  assert.deepEqual({ ok: dedup.ok, deduplicated: dedup.deduplicated, submits: ctx.machine.submits().length, queued: queuedCommentEntries(await ctx.hub.thread('t-linked')).length }, { ok: true, deduplicated: true, submits: submitsBefore, queued: 0 });

  // Fresh offer still enqueues even when a user queue entry contains its ref substring.
  const cSub = seedFakeComment(ctx.fake, { id: 'c-sub', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) });
  await ctx.hub.linearComments.onWatcherEvent({ type: 'change', kind: 'comment', workspace_id: 'workspace', machine: 'hub', project: '/project', name: 'comments', record: cSub, current: () => true });
  await pollNotifications(ctx, ws);
  await pollNotifications(ctx, ws);
  await ctx.hub.linearComments.tick();
  const subRef = commentRef(ctx.hub, 'workspace', 'c-sub');
  const subOfferId = ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-sub'].active_offer.offer_id;
  await ctx.hub.linearComments.store.mutate(tx => { tx.workspace('workspace').comments['c-sub'].active_offer.delivery_state = 'pending'; return true; });
  const tSub = await ctx.hub.thread('t-linked');
  tSub.sessions[0].queue = [{ id: 'user-sub', source: 'user', text: `literal ${subRef}`, at: ctx.iso(2100) }];
  tSub.queues['wc-t-linked-lead-1'] = tSub.sessions[0].queue;
  delete tSub._linear_comment_offers[subRef];
  await ctx.hub.save(tSub);
  const reEnq = await ctx.hub.linearComments.deliverOffer('workspace', 'c-sub', subOfferId, { force: true });
  assert.equal(reEnq.ok, true);
  assert.equal(Boolean(reEnq.deduplicated), false);
  assert.equal(queuedCommentEntries(await ctx.hub.thread('t-linked')).length, 1);

  // Tri-state canDeliver returns null (not false) and retains queued offer across temporary outages.
  const origLoad = settings.load;
  settings.load = async () => { throw new Error('settings unavailable'); };
  t.after(() => { settings.load = origLoad; });
  assert.equal(await ctx.hub.linearComments.canDeliver(tSub, 'wc-t-linked-lead-1', subRef), null);
  await ctx.hub.linearComments.tick();
  const heldAfterLoadErr = await ctx.hub.thread('t-linked');
  await require('../app/sessions/delivery-gates').filterDeliveryHead(ctx.hub, heldAfterLoadErr, heldAfterLoadErr.sessions[0]);
  assert.equal(queuedCommentEntries(heldAfterLoadErr).length, 1);
  assert.equal(commentRef(ctx.hub, 'workspace', 'c-sub'), subRef);
  settings.load = origLoad;
  for (const [obj, prop] of [[ctx.hub.linearComments.store, 'unreadable'], [ctx.hub.linear.projects, 'unreadable']]) {
    obj[prop] = true; assert.equal(await ctx.hub.linearComments.canDeliver(tSub, 'wc-t-linked-lead-1', subRef), null); obj[prop] = false;
  }
  const origBoardGet = ctx.hub.linearBoard.store.get.bind(ctx.hub.linearBoard.store);
  ctx.hub.linearBoard.store.get = async () => { throw new Error('board unavailable'); };
  assert.equal(await ctx.hub.linearComments.canDeliver(tSub, 'wc-t-linked-lead-1', subRef), null);
  ctx.hub.linearBoard.store.get = origBoardGet;
  assert.equal(await ctx.hub.linearComments.canDeliver(tSub, 'wc-t-linked-lead-1', subRef), true);
  // Unfinished import (handoff.frozen) never marks pending offer enqueued.
  const tCur = await ctx.hub.thread('t-linked');
  tCur.handoff_op = { id: 'op-1' }; await ctx.hub.save(tCur);
  await ctx.hub.linearComments.store.mutate(tx => { tx.workspace('workspace').comments['c-sub'].active_offer.delivery_state = 'pending'; return true; });
  assert.equal(await ctx.hub.linearComments.canDeliver(tCur, 'wc-t-linked-lead-1', subRef), null);
  assert.equal((await ctx.hub.linearComments.deliverOffer('workspace', 'c-sub', subOfferId, { force: true })).ok, false);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-sub'].active_offer.delivery_state, 'pending');
  delete tCur.handoff_op; await ctx.hub.save(tCur);
});

test('lead replacement re-offers, concurrent handoff blocks stale save/wake, and board-off closes routes', async t => {
  const ctx = await setupComments(t, { withMachine: true }); await connectWorkspace(ctx);
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const linked = makeThread({ id: 't-linked', leadName: 'wc-t-linked-lead-1', sessionInstance: 'inst-1', ready: false, turnEnded: true });
  await ctx.hub.save(linked);
  const key = await seedBoardProject(ctx.hub, { links: { 't-linked': { issue_id: 'issue-1', round: 1 } } });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);
  seedFakeComment(ctx.fake, { id: 'c-sub', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-sub']));
  await pollNotifications(ctx, ws); await pollNotifications(ctx, ws);
  await ctx.hub.linearComments.tick();
  const subRef = commentRef(ctx.hub, 'workspace', 'c-sub');

  const replaced = await ctx.hub.thread('t-linked');
  replaced.sessions[0].live = false; replaced.sessions[0].status = 'ended';
  replaced.sessions.push({ name: 'wc-t-linked-lead-2', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, session_instance: 'inst-2', created_at: ctx.iso(3000), queue: [] });
  replaced.active_lead = 'wc-t-linked-lead-2';
  await ctx.hub.save(replaced);
  await ctx.hub.linearComments.tick();
  assert.equal(await ctx.hub.linearComments.canDeliver(replaced, 'wc-t-linked-lead-1', subRef), false);
  assert.equal(queuedCommentEntries(await ctx.hub.thread('t-linked'), 'wc-t-linked-lead-2').length, 1);

  const handoffRef = commentRef(ctx.hub, 'workspace', 'c-sub');
  const handoffOfferId = ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-sub'].active_offer.offer_id;
  await ctx.hub.linearComments.store.mutate(tx => { tx.workspace('workspace').comments['c-sub'].active_offer.delivery_state = 'pending'; return true; });
  let releaseLock, locked;
  const lockReady = new Promise(r => { locked = r; }), lockHold = new Promise(r => { releaseLock = r; });
  const holder = ctx.hub.withThread('t-linked', async () => {
    locked(); await lockHold;
    const tNow = await ctx.hub.thread('t-linked');
    tNow.handed_off = { at: ctx.iso(4000), head: 'abc' }; tNow.sessions[1].ready = true;
    await ctx.hub.save(tNow);
  });
  await lockReady;
  const submitsBefore = ctx.machine.submits().length;
  const offerAttempt = ctx.hub.linearComments.deliverOffer('workspace', 'c-sub', handoffOfferId, { force: true });
  releaseLock(); await holder;
  const offerResult = await offerAttempt;
  assert.deepEqual({ ok: offerResult.ok, stale: offerResult.stale, handedOff: Boolean((await ctx.hub.thread('t-linked')).handed_off), submits: ctx.machine.submits().length }, { ok: false, stale: true, handedOff: true, submits: submitsBefore });
  assert.equal(await ctx.hub.linearComments.canDeliver(replaced, 'wc-t-linked-lead-2', handoffRef), false);
  await ctx.hub.linearComments.boardTurnedOff(key);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-sub'].close_reason, 'board-off');
});

test('reconcileClaim fences claims to bound workspace across switching workspaces and reconnecting (same and rotated account)', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  const w2 = ctx.fake.workspace({ id: 'workspace-2', name: 'Workspace 2', clientId: 'w2-client', person: { id: 'person-w2', name: 'Other' } });
  const w1 = ctx.hub.linear.items.get('workspace');
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) }); seedFakeIssue(w2, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const key = await seedBoardProject(ctx.hub, {}), rev = ctx.iso(1000);
  const ids = { samePosted: '00000000-0000-4000-8000-000000000101', sameMissing: '00000000-0000-4000-8000-000000000102', rotPosted: '00000000-0000-4000-8000-000000000103', rotMissing: '00000000-0000-4000-8000-000000000104' };
  seedFakeComment(ctx.fake, { id: 'c-same-p', createdAt: rev, updatedAt: rev });
  seedFakeComment(ctx.fake, { id: ids.samePosted, issueId: 'issue-1', parentId: 'c-same-p', userId: 'person', body: 'Posted in W1', createdAt: rev, updatedAt: rev });
  seedFakeComment(ctx.fake, { id: ids.rotPosted, issueId: 'issue-1', parentId: 'c-rot-p', userId: 'person', body: 'Posted earlier in W1', createdAt: rev, updatedAt: rev });
  seedFakeComment(w2, { id: 'c-same-p', createdAt: rev, updatedAt: rev });
  await seedClaimedComments(ctx.hub, 'workspace', key, rev, [
    ['c-same-p', ids.samePosted, 'person', true, true],
    ['c-same-m', ids.sameMissing, 'person', true, true],
    ['c-rot-p', ids.rotPosted, 'person', false, true],
    ['c-rot-m', ids.rotMissing, 'person', false, true],
  ]);
  await w1.writes.save([], w1.writes.holdUntil, w1.writes.holdBackoff, w1.writes.limitedUntil, new Set(Object.values(ids)));

  // Switch project to workspace-2: reconcileClaim must NOT touch W2 or release W1 claims.
  await connectWorkspace(ctx, { clientId: 'w2-client', from: 'workspace', waiting: 0, approveIn: w2 });
  const w2CommentsBefore = w2.requests('Comments').length;
  for (const cid of ['c-same-p', 'c-same-m', 'c-rot-p', 'c-rot-m']) {
    await ctx.hub.linearComments.reconcileClaim('workspace', cid);
    assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments[cid].status, 'claimed');
  }
  assert.equal(w2.requests('Comments').length, w2CommentsBefore);

  // Reconnect project to W1 (same account): posted claim settles posted; unapplied may_exist stays claimed.
  await ctx.hub.linear.projects.move(ctx.hub.linear.projects.parts(key), { from: 'workspace-2', to: 'workspace', waiting: 0 });
  await ctx.hub.linearComments.reconcileClaim('workspace', 'c-same-p');
  await ctx.hub.linearComments.reconcileClaim('workspace', 'c-same-m');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-same-p'].status, 'posted');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-same-p'].posted_id, ids.samePosted);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-same-m'].status, 'claimed');

  // Rotate account in W1 to person-2: posted claim settles posted; missing outgoing-recorded claim retains claim (no second UUID).
  w1.signin.record.person = { id: 'person-2', name: 'Rotated' };
  await ctx.hub.linearComments.reconcileClaim('workspace', 'c-rot-p');
  await ctx.hub.linearComments.reconcileClaim('workspace', 'c-rot-m');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-rot-p'].status, 'posted');
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-rot-p'].posted_id, ids.rotPosted);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-rot-m'].status, 'claimed');
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('store transaction rolls back failed saves and unreadable store fails closed without reset', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  await seedBoardProject(ctx.hub, {});
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);
  const c1 = seedFakeComment(ctx.fake, { id: 'c-tx', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  const beforeData = structuredClone(ctx.hub.linearComments.store.data);
  const beforeFence = ctx.hub.linearComments.store.getFence('workspace', 'c-tx');

  // Store transaction rollback on write failure, replay, and fail-closed unreadable store.
  const origQueued = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = async (file, fn) => { if (file === ctx.hub.linearComments.store.file) throw new Error('disk full'); return origQueued(file, fn); };
  await assert.rejects(ctx.hub.linearComments.onWatcherEvent({ type: 'change', kind: 'comment', workspace_id: 'workspace', machine: 'hub', project: '/project', name: 'comments', record: c1, current: () => true }), /disk full/);
  assert.deepEqual(ctx.hub.linearComments.store.data, beforeData);
  assert.equal(ctx.hub.linearComments.store.getFence('workspace', 'c-tx'), beforeFence);
  ctx.hub.state.queued = origQueued;
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-tx']));
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-tx'].revision, c1.updated_at);
  const corrupt = '{not-json';
  await fs.writeFile(ctx.hub.linearComments.store.file, corrupt);
  await ctx.hub.linearComments.store.init();
  assert.equal(ctx.hub.linearComments.store.unreadable, true);
  assert.deepEqual(ctx.hub.linearComments.notices(settings.projectKey('hub', '/project')), []);
  await assert.rejects(ctx.hub.linearComments.onWatcherEvent({ type: 'change', kind: 'comment', workspace_id: 'workspace', machine: 'hub', project: '/project', name: 'comments', record: seedFakeComment(ctx.fake, { id: 'c-after', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) }), current: () => true }), /unavailable/);
  assert.equal(await fs.readFile(ctx.hub.linearComments.store.file, 'utf8'), corrupt);
});

test('held client-slot fence blocks writes on thread/board changes and guard rejects edited/deleted/mismatched metadata', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const pl = makeThread({ id: 't-pl', projectLead: true, sessionInstance: 'pl-1', ready: false });
  await ctx.hub.save(pl);
  const key = await seedBoardProject(ctx.hub, {});
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);

  seedNotification(ctx.fake, { id: 'n-s', commentId: 'c-slot', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(1000) });
  seedFakeComment(ctx.fake, { id: 'c-slot', body: 'Original', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-slot']?.active_offer?.delivery_state === 'enqueued');
  const plRef = commentRef(ctx.hub, 'workspace', 'c-slot');

  const wrongPl = structuredClone(pl); wrongPl.sessions[0].session_instance = 'pl-other';
  await ctx.hub.save(wrongPl);
  assert.equal((await commentRoute(ctx, { calling_session: pl.active_lead, action: 'read', ref: plRef })).status, 403);
  await ctx.hub.save(pl);
  assert.equal((await commentRoute(ctx, { calling_session: pl.active_lead, action: 'reply', ref: plRef, body: 'Hi', parent_id: 'x' })).status, 400);

  const rec = await ctx.hub.linearComments.store.read(data => data.workspaces.workspace.comments['c-slot']);
  await ctx.hub.linearComments.store.mutate(tx => {
    const cur = tx.workspace('workspace').comments['c-slot'];
    cur.status = 'claimed';
    cur.claim = { claim_id: 'cl-slot', outgoing_id: '00000000-0000-4000-8000-000000000010', revision: rec.revision, issue_id: 'issue-1', parent_id: 'c-slot', project_key: key, account_person_id: 'person', owner: { ...cur.owner }, session_name: pl.active_lead, session_instance: 'pl-1' };
    return true;
  });
  const guardEntry = {
    key: 'comment:cl-slot', id: '00000000-0000-4000-8000-000000000010', op: 'createComment', issueId: 'issue-1',
    input: { body: 'Draft', parent_id: 'c-slot' },
    guard: { claim_id: 'cl-slot', source_id: 'c-slot', revision: rec.revision },
    owner: { workspace_id: 'workspace', person_id: 'person' }, project: key,
  };
  await assert.rejects(ctx.hub.linearComments.guard({ ...guardEntry, input: { body: 'Draft', parent_id: 'wrong' } }), { kind: 'invalid' });
  const fresh = await ctx.hub.linearComments.guard(guardEntry);
  assert.equal(fresh(), true);

  const slotHolds = [ctx.fake.hold('Teams'), ctx.fake.hold('Projects'), ctx.fake.hold('Labels'), ctx.fake.hold('WorkflowStates')];
  const slotFillers = [ws.reads.teams(), ws.reads.projects(), ws.reads.labels(), ws.reads.workflowStates()];
  t.after(() => slotHolds.forEach(h => h.release()));
  await Promise.all(slotHolds.map(h => h.waitUntilHeld));
  const pendingWrite = ws.reads.createComment({ id: guardEntry.id, issue_id: 'issue-1', parent_id: 'c-slot', body: 'Draft' }, { check: fresh }).then(() => null, err => err);
  pl.sessions[0].live = false; pl.sessions[0].status = 'ended';
  await ctx.hub.save(pl);
  assert.equal(fresh(), false);
  slotHolds.forEach(h => h.release());
  await Promise.all(slotFillers);
  const writeErr = await pendingWrite;
  assert.equal(writeErr?.kind, 'workspace-changed');
  assert.equal(writeErr?.sent, false);
  assert.equal(ctx.fake.requests('CreateComment').length, 0);

  pl.sessions[0].live = true; pl.sessions[0].status = 'ready';
  await ctx.hub.save(pl);
  const fresh2 = await ctx.hub.linearComments.guard(guardEntry);
  await ctx.hub.linearBoard.store.change(key, draft => { draft.rev += 1; });
  assert.equal(fresh2(), false);
  ctx.fake.data.comments[0].updatedAt = ctx.iso(9000);
  await assert.rejects(ctx.hub.linearComments.guard(guardEntry), { kind: 'not-allowed' });
  await ctx.hub.linearComments.store.mutate(tx => {
    const cur = tx.workspace('workspace').comments['c-slot'];
    cur.revision = ctx.iso(9000);
    cur.claim.revision = cur.revision;
    return true;
  });
  guardEntry.guard.revision = ctx.iso(9000);
  ctx.fake.data.comments = [];
  await assert.rejects(ctx.hub.linearComments.guard(guardEntry), { kind: 'not-found' });
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-slot'].status, 'closed');
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('project lead wake respects real explicit stop, safe notice URLs, real CommentIds notice clearing, and no cache fallback', async t => {
  const ctx = await setupComments(t); await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await ctx.hub.linear.projects.saveSetup({ machine: 'hub', path: '/other' }, 'invented-client');
  await ctx.hub.linear.projects.move({ machine: 'hub', path: '/other' }, { from: null, to: 'workspace', waiting: 0 });
  seedFakeIssue(ctx.fake, { id: 'issue-bad', identifier: 'BAD-1', url: 'javascript:alert(1)', projectId: 'proj-1', updatedAt: ctx.iso(0) });
  seedFakeIssue(ctx.fake, { id: 'issue-tie', identifier: 'ABC-9', url: 'https://linear.app/example/issue/ABC-9', projectId: 'proj-1', updatedAt: ctx.iso(0) });
  const keyA = await seedBoardProject(ctx.hub, { project: '/project', follow: { kind: 'project', id: 'proj-1' } });
  const keyB = await seedBoardProject(ctx.hub, { project: '/other', follow: { kind: 'project', id: 'proj-1' } });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);

  const rev0 = ctx.hub.settingsRevs.linear;
  seedNotification(ctx.fake, { id: 'n-b', commentId: 'c-bad', issueId: 'issue-bad', personId: 'person', createdAt: ctx.iso(1000) });
  seedNotification(ctx.fake, { id: 'n-t', commentId: 'c-tie', issueId: 'issue-tie', personId: 'person', createdAt: ctx.iso(1000) });
  seedFakeComment(ctx.fake, { id: 'c-bad', issueId: 'issue-bad', body: 'SECRET BODY', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  seedFakeComment(ctx.fake, { id: 'c-tie', issueId: 'issue-tie', body: 'SECRET BODY', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => ctx.hub.linearComments.notices(keyA).length === 1);
  assert.deepEqual(ctx.hub.linearComments.notices(keyA), [{ kind: 'competing-scopes', identifier: 'ABC-9', url: 'https://linear.app/example/issue/ABC-9' }]);
  assert.deepEqual(ctx.hub.linearComments.notices(keyB), [{ kind: 'competing-scopes', identifier: 'ABC-9', url: 'https://linear.app/example/issue/ABC-9' }]);
  assert(!JSON.stringify(ctx.hub.linearComments.notices(keyA)).includes('SECRET BODY'));
  assert(ctx.hub.settingsRevs.linear > rev0);

  // Real T1 CommentIds failure keeps open notice; deleting last source clears it.
  ctx.fake.fail('CommentIds', { status: 503 });
  await ctx.hub.linearComments.tick();
  assert.equal(ctx.hub.linearComments.notices(keyA).length, 1);
  ctx.fake.data.comments = ctx.fake.data.comments.filter(c => c.id !== 'c-tie');
  await ctx.hub.linearComments.tick();
  assert.deepEqual(ctx.hub.linearComments.notices(keyA), []);
  assert.equal(ctx.fake.requests('CommentIds').length >= 2, true);

  // Disabled board (on: false) excluded; explicit stop stays held without ensure(); quiet exit wakes via startLead.
  await ctx.hub.linearBoard.store.change(keyB, draft => { draft.on = false; });
  seedFakeIssue(ctx.fake, { id: 'issue-1', projectId: 'proj-1', updatedAt: ctx.iso(0) });
  const pl = makeThread({ id: 't-pl', projectLead: true, live: false, status: 'stopped', ready: false });
  await ctx.hub.save(pl);
  const origEnsure = projectLead.ensure;
  let ensureCalled = false;
  projectLead.ensure = async (...args) => { ensureCalled = true; return origEnsure(...args); };
  t.after(() => { projectLead.ensure = origEnsure; });
  seedNotification(ctx.fake, { id: 'n-s1', commentId: 'c-stop', issueId: 'issue-1', personId: 'person', createdAt: ctx.iso(2000) });
  seedFakeComment(ctx.fake, { id: 'c-stop', issueId: 'issue-1', createdAt: ctx.iso(2000), updatedAt: ctx.iso(2000) });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-stop']?.hold_reason === 'stopped');
  assert.equal(ensureCalled, false);

  pl.sessions[0].status = 'ended';
  await ctx.hub.save(pl);
  const origStartLead = projectLead.startLead;
  let startLeadCalls = 0;
  projectLead.startLead = async (hub, current) => {
    startLeadCalls++;
    current.sessions.push({ name: 'wc-t-pl-lead-2', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, created_at: ctx.iso(3000), queue: [] });
    current.active_lead = 'wc-t-pl-lead-2';
    await hub.save(current);
    return { lead: current.sessions.at(-1), first: false };
  };
  t.after(() => { projectLead.startLead = origStartLead; });
  await ctx.hub.linearComments.tick();
  assert.equal(startLeadCalls, 1);
  const plEntries = queuedCommentEntries(await ctx.hub.thread('t-pl'), 'wc-t-pl-lead-2');
  assert.ok(plEntries.some(e => e.linear_comment_ref === commentRef(ctx.hub, 'workspace', 'c-stop')));

  // Transient handle.issue failure never falls back to stale board cache.
  await ctx.hub.linearBoard.store.change(keyA, draft => {
    draft.issues['issue-cache'] = { record: { id: 'issue-cache', identifier: 'OLD-1', url: 'https://linear.app/example/issue/OLD-1', project_id: 'proj-1', team_id: 'team-1' } };
  });
  ctx.fake.fail('Issues', { status: 503 });
  seedNotification(ctx.fake, { id: 'n-c', commentId: 'c-cache', issueId: 'issue-cache', personId: 'person', createdAt: ctx.iso(4000) });
  seedFakeComment(ctx.fake, { id: 'c-cache', issueId: 'issue-cache', createdAt: ctx.iso(4000), updatedAt: ctx.iso(4000) });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.['c-cache']));
  assert.equal(commentRef(ctx.hub, 'workspace', 'c-cache'), null);
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments['c-cache'].status, 'pending');
});

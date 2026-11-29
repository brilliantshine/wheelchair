'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { makeDir, freePort, startServer } = require('./helpers/server');
const { trackChild } = require('../../test-support/run-dir');

async function fixture() {
  const root = await makeDir('reset-'), home = path.join(root, 'home'), state = path.join(root, 'state'), cache = path.join(root, 'cache');
  await Promise.all([home, state, cache].map(p => fs.mkdir(p)));
  const port = await freePort();
  const machine = http.createServer((req, res) => {
    if (req.url.startsWith('/v1/projects?check=')) {
      if (machine.delay) return machine.delay(() => { res.end(JSON.stringify({ checked: { path: '/tmp/project', ok: true } })); });
      return res.end(JSON.stringify({ checked: { path: '/tmp/project', ok: true } }));
    }
    res.end('{}');
  });
  await new Promise(resolve => machine.listen(0, '127.0.0.1', resolve));
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret: 'secret' } }));
  const child = spawn(process.execPath, ['viewer/server.js', '--port', String(port), '--state-dir', state, '--cache-root', cache, '--allow-test-reset'], { env: { ...process.env, HOME: home, WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: path.join(root, 'models') }, stdio: ['ignore', 'pipe', 'pipe'] });
  trackChild(child);
  await new Promise((resolve, reject) => { let err = ''; child.stderr.on('data', x => { err += x; }); child.stdout.once('data', resolve); child.once('exit', code => reject(new Error(`exit ${code}: ${err}`))); });
  const token = (await fs.readFile(path.join(cache, '.token'), 'utf8')).trim(), origin = `http://127.0.0.1:${port}`;
  async function api(route, { method = 'GET', body, headers = {} } = {}) {
    const response = await fetch(`${origin}/wheelchair/api${route}${method === 'GET' ? `?token=${token}` : ''}`, { method, headers: { 'x-graph-token': token, origin, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  async function stop() { if (child.exitCode === null) { const done = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await done; } await new Promise(resolve => machine.close(resolve)); }
  return { root, home, state, cache, child, machine, api, origin, token, stop };
}

test('disabled reset is hidden and leaves hub uninitialized', async () => {
  const ctx = await startServer();
  try {
    const response = await fetch(`${ctx.url}/api/_test/reset`, { method: 'POST' });
    assert.equal(response.status, 404);
    assert.deepEqual(await fs.readdir(ctx.stateDir), []);
  } finally { await ctx.stop(); }
});

test('unsafe fixture roots are refused before creating user storage', async () => {
  const root = await makeDir('reset-guard-'), home = path.join(root, 'home'), state = path.join(root, 'state'), cache = path.join(root, 'cache');
  await Promise.all([home, state, cache].map(p => fs.mkdir(p)));
  await fs.symlink(home, path.join(root, 'link'));
  const cases = [ ['--service', '--state-dir', state, '--cache-root', cache], ['--cache-root', cache], ['--state-dir', state], ['--state-dir', path.join(home, '.local/state/wheelchair'), '--cache-root', cache], ['--state-dir', home, '--cache-root', cache], ['--state-dir', path.join(root, 'link', '.local'), '--cache-root', cache], ['--state-dir', state, '--cache-root', path.join(home, '.cache/agent-graphs')], ['--state-dir', state, '--cache-root', path.join(state, 'nested')] ];
  for (const args of cases) {
    const result = spawnSync(process.execPath, ['viewer/server.js', '--allow-test-reset', ...args], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 5000 });
    assert.notEqual(result.status, 0, args.join(' ')); assert.match(result.stderr, /Refusing test reset/);
  }
  assert.deepEqual(await fs.readdir(home), []);
});

test('auth, path validation and clean state swap', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.api('/_test/reset', { method: 'POST', headers: { 'x-graph-token': '' } })).status, 401);
    assert.equal((await f.api('/_test/reset', { method: 'POST', headers: { origin: 'http://evil.test' } })).status, 403);
    assert.equal((await f.api('/_test/reset', { method: 'POST', body: { stateDir: f.root } })).status, 400);
    const defaults = (await f.api('/settings')).body;
    assert.equal((await f.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } })).status, 200);
    const created = await f.api('/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const card = await f.api('/machine/cards', { method: 'POST', headers: { 'x-wheelchair-machine-secret': 'secret' }, body: { thread_id: created.body.id, session: created.body.sessions[0].name, kind: 'idea', bullets: [{ id: 'one', text: 'Before reset' }] } });
    assert.equal(card.status, 202, JSON.stringify(card.body));
    const next = path.join(f.state, 'seeded'); await fs.mkdir(next);
    await fs.copyFile(path.join(f.state, 'machines.json'), path.join(next, 'machines.json'));
    const reset = await f.api('/_test/reset', { method: 'POST', body: { stateDir: next } }); assert.equal(reset.status, 200);
    assert.ok(reset.body.stateDir.startsWith(f.state + path.sep));
    const threads = await f.api('/threads'); assert.equal(threads.status, 200); assert.equal(threads.body.threads.length, 0);
    const fresh = await f.api('/settings'); assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.body.balancing, defaults.balancing);
    assert.equal((await f.api('/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } })).status, 201);
    assert.equal((await f.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } })).status, 200);
  } finally { await f.stop(); }
});

test('reset waits for an admitted thread creation', async () => {
  const f = await fixture();
  try {
    let release, entered; const arrived = new Promise(resolve => { entered = resolve; });
    f.machine.delay = resume => { release = resume; entered(); };
    const creation = f.api('/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    await arrived;
    let done = false; const reset = f.api('/_test/reset', { method: 'POST' }).then(result => { done = true; return result; });
    await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(done, false);
    release(); assert.equal((await creation).status, 201); assert.equal((await reset).status, 200);
    assert.equal((await f.api('/threads')).body.threads.length, 0);
  } finally { await f.stop(); }
});

test('SIGTERM drains an active request and removes the server record', async () => {
  const f = await fixture();
  try {
    let release, entered; const arrived = new Promise(resolve => { entered = resolve; });
    f.machine.delay = resume => { release = resume; entered(); };
    const creation = f.api('/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } }); await arrived;
    const exit = new Promise(resolve => f.child.once('exit', (code, signal) => resolve({ code, signal })));
    f.child.kill('SIGTERM'); release(); assert.equal((await creation).status, 201);
    assert.deepEqual(await exit, { code: 0, signal: null });
    await assert.rejects(fs.stat(path.join(f.cache, '.server')), { code: 'ENOENT' });
  } finally { await f.stop(); }
});

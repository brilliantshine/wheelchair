'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const update = require('../app/auto-update.js');
const settings = require('../app/settings.js');

function fixture(data = {}) {
  let saved = { auto_update: { enabled: true, channel: 'release' } }, seq = 0;
  const calls = [];
  const hub = { codeVersion: 'a', pending_auto_update: false, deferred_reason: null,
    state: { settings: async value => value === null ? saved : (saved = value) },
    settingsRevisions: () => ({ updates: `boot:${seq}` }), bumpSettingsRevision: () => { seq++; },
    allThreads: async () => data.threads || [],
    client: { passThrough: async (...args) => { calls.push(args); if (data.call) return data.call(...args); return { status: 200, body: { state: 'up_to_date', boot_sha: 'a', channel: 'release', serving: true } }; } },
  };
  return { hub, calls, set: value => { saved.auto_update = value; } };
}

test('active turns include live work and asides but exclude waiting and held queues', async () => {
  const idle = { live: true, ready: true, turn_ended: true };
  for (const patch of [{ ready: false }, { turn_ended: false }, { queue: ['x'] }, { steps: [{}] }, { turns: [{}] }]) {
    const { hub } = fixture({ threads: [{ id: 't', sessions: [{ ...idle, ...patch }] }] });
    assert.equal((await update.activeTurns(hub)).count, 1);
  }
  for (const patch of [{ status: 'waiting', ready: false }, { queue: ['x'], permission_open: true }, { queue: ['x'], switching: true }, { queue: ['x'], needs_open: true }, { queue: ['x'], limited_until: new Date(Date.now() + 60000).toISOString() }]) {
    const { hub } = fixture({ threads: [{ id: 't', sessions: [{ ...idle, ...patch }] }, { archived: true, sessions: [{ live: true }] }] });
    assert.equal((await update.activeTurns(hub)).count, 0);
  }
  const { hub } = fixture({ threads: [{ id: 't', asides: [{ turn: {} }, { status: 'open', pending: ['x'] }, { status: 'open', pending: ['x'], failed: true }] }] });
  assert.equal((await update.activeTurns(hub)).count, 2);
});

test('status verifies both running versions and hides stale channel checks', async () => {
  let machine = { state: 'succeeded', to_sha: 'a', boot_sha: 'a', channel: 'release' };
  const { hub } = fixture({ call: async () => ({ status: 200, body: machine }) });
  assert.equal((await update.status(hub)).state, 'up_to_date');
  machine = { ...machine, boot_sha: 'b' }; assert.equal((await update.status(hub)).error_phase, 'run');
  machine = { state: 'update_available', channel: 'main', target_sha: 'b', update_available: true }; assert.equal((await update.status(hub)).state, 'idle');
  machine = { state: 'updating', channel: 'main' }; assert.equal((await update.status(hub)).state, 'updating');
  machine = { state: 'error', error_phase: 'run', channel: 'main' }; assert.equal((await update.status(hub)).error_phase, 'run');
  hub.client.passThrough = async () => { throw Error('offline'); }; assert.equal((await update.status(hub)).machine_unreachable, true);
});

test('run checks before gating and force applies; periodic defers then follows through', async () => {
  let busy = true;
  const calls = [];
  const { hub } = fixture({ call: async (name, suffix) => { calls.push(suffix); return suffix.endsWith('/check') ? { status: 200, body: { update_available: true, serving: true, target_sha: 'b' } } : suffix.endsWith('/apply') ? { status: 202, body: {} } : { status: 200, body: { state: 'updating' } }; } });
  hub.allThreads = async () => busy ? [{ id: 't', sessions: [{ live: true, ready: false }] }] : [];
  assert.equal((await update.run(hub)).body.error, 'active_turns');
  assert.equal((await update.run(hub, true)).status, 202);
  await update.periodicTick(hub); assert.equal(hub.pending_auto_update, true);
  busy = false; await update.flushPending(hub); assert.equal(hub.pending_auto_update, false);
  assert.ok(calls.includes('/v1/update/apply'));
});

test('run relays refusals, rejects channel changes and skips unavailable targets', async () => {
  let mode = 'refuse';
  let fix;
  fix = fixture({ call: async (name, suffix) => {
    if (suffix.endsWith('/status')) return { status: 200, body: { state: 'idle' } };
    if (mode === 'refuse') return { status: 409, body: { error: 'dirty_tree', message: 'dirty' } };
    if (mode === 'changed') { fix.set({ enabled: true, channel: 'main' }); return { status: 200, body: { update_available: true, target_sha: 'b' } }; }
    return { status: 200, body: { update_available: false } };
  } });
  assert.deepEqual((await update.run(fix.hub)).body, { error: 'dirty_tree', message: 'dirty' });
  mode = 'changed'; assert.equal((await update.run(fix.hub)).body.error, 'channel_changed');
  mode = 'empty'; assert.equal((await update.run(fix.hub)).status, 200);
});

test('periodic checks skip disabled, non-serving, attempted and changed preferences', async () => {
  let mode = 'normal', fix, calls = [];
  fix = fixture({ call: async (name, suffix) => {
    calls.push(suffix);
    if (mode === 'changed') fix.set({ enabled: false, channel: 'release' });
    return { status: 200, body: { update_available: true, serving: mode !== 'non-serving', target_sha: 'b', last_attempted_sha: mode === 'attempted' ? 'b' : null } };
  } });
  fix.set({ enabled: false, channel: 'release' }); fix.hub.pending_auto_update = true;
  await update.periodicTick(fix.hub); assert.equal(fix.hub.pending_auto_update, false); assert.equal(calls.length, 0);
  for (mode of ['non-serving', 'attempted', 'changed']) {
    fix.set({ enabled: true, channel: 'release' }); calls = [];
    await update.periodicTick(fix.hub); assert.deepEqual(calls, ['/v1/update/check']);
  }
});

test('settings update routes validate force and relay machine refusals', async () => {
  const { Hub } = require('../app/hub.js');
  const { invokeSettings } = require('../app/routes.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const hub = new Hub({ stateDir: await makeTemp('update-routes-'), codeVersion: 'a' });
  await hub.state.init();
  hub.allThreads = async () => [];
  hub.client.passThrough = async (name, suffix) => suffix.endsWith('/check') ? { status: 409, body: { error: 'update_in_progress', message: 'busy' } } : { status: 200, body: { state: 'idle' } };
  assert.equal((await invokeSettings(hub, 'GET', '/updates')).body.state, 'idle');
  assert.equal((await invokeSettings(hub, 'POST', '/updates/check')).body.error, 'update_in_progress');
  await assert.rejects(invokeSettings(hub, 'POST', '/updates/run', { force: 'yes' }), { status: 400 });
  assert.equal((await invokeSettings(hub, 'POST', '/updates/run')).status, 409);
  hub.pending_auto_update = true; hub.deferred_reason = 'waiting';
  await invokeSettings(hub, 'PUT', '/preferences', { auto_update: { enabled: false } });
  assert.equal(hub.pending_auto_update, false); assert.equal(hub.deferred_reason, null);
  await hub.close();
});

test('service boot starts update scheduler without an HTTP request', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const { makeTemp, trackChild } = require('../../test-support/run-dir');
  const { freePort, ROOT } = require('./helpers/server.js');
  const state = await makeTemp('update-service-state-'), cache = await makeTemp('update-service-cache-');
  let onCheck;
  const checked = new Promise(resolve => { onCheck = resolve; });
  const machine = http.createServer((req, res) => { if (req.url === '/v1/update/check') onCheck(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ update_available: false })); });
  await new Promise(resolve => machine.listen(0, '127.0.0.1', resolve));
  await fs.writeFile(path.join(state, 'settings.json'), JSON.stringify({ auto_update: { enabled: true, channel: 'release' } }));
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret: 'test' } }));
  const child = spawn(process.execPath, ['viewer/server.js', '--service', '--port', String(await freePort()), '--cache-root', cache, '--state-dir', state], { cwd: ROOT, env: { ...process.env, WHEELCHAIR_UPDATE_CHECK_MS: '30', WHEELCHAIR_AGY: '', WHEELCHAIR_NO_BROWSER: '1' }, stdio: 'ignore' });
  trackChild(child);
  let timer;
  try { await Promise.race([checked, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('scheduler did not check')), 5000); })]); }
  finally { clearTimeout(timer); child.kill('SIGTERM'); await new Promise(resolve => child.once('exit', resolve)); await new Promise(resolve => machine.close(resolve)); }
});

test('busy predicates agree with active turn counts', async () => {
  const sessions = [{ live: true, ready: false }, { live: true, ready: true, turn_ended: true }];
  const asides = [{ turn: {} }, { status: 'open', pending: [] }];
  assert.deepEqual(sessions.map(update.sessionBusy), [true, false]);
  assert.deepEqual(asides.map(update.asideBusy), [true, false]);
  assert.equal((await update.activeTurns(fixture({ threads: [{ id: 't', sessions, asides }] }).hub)).count, 2);
});

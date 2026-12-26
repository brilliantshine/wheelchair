'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { WinBridge } = require('../lib/win');
const { readState, writeState } = require('../lib/win-sync');
require('./fixtures/win/wslpath-standin');

function fixture(wsl = true) {
  const root = makeTempSync('win-bridge-');
  const procRoot = path.join(root, 'proc');
  const etcRoot = path.join(root, 'etc');
  fs.mkdirSync(path.join(procRoot, 'sys/kernel'), { recursive: true });
  fs.mkdirSync(path.join(procRoot, 'sys/fs/binfmt_misc'), { recursive: true });
  fs.mkdirSync(etcRoot);
  fs.writeFileSync(path.join(procRoot, 'sys/kernel/osrelease'), wsl ? 'microsoft' : 'linux');
  if (wsl) fs.writeFileSync(path.join(procRoot, 'sys/fs/binfmt_misc/WSLInterop'), 'enabled\n');
  const session = { name: 'wc-test-lead', thread_id: 'test', role: 'lead', cli: 'claude', worktree: path.join(root, 'work'), status: 'ready' };
  const service = { stateDir: path.join(root, 'state'), sessions: { [session.name]: session }, liveTmux: () => new Set([session.name]), archivingThreads: new Set(), archivedThreads: new Set(), closingThreads: new Set(), log() {} };
  const winEnv = { localAppData: async () => 'C:\\Users\\Test', toLinux: p => path.join(root, 'drive', p.replace(/[:\\]/g, '/')), toWindows: p => `W:${p}`, versions: async () => ({ ok: true }) };
  const bridge = new WinBridge(service, { procRoot, etcRoot, winEnv, apps: {} });
  return { root, session, service, bridge };
}

test('availability, role, session and argument checks are ordered', async () => {
  const off = fixture(false);
  await assert.rejects(off.bridge.handle(off.session, { op: 'info', args: [] }), { status: 422, message: 'the Windows bridge only works when Wheelchair runs in WSL' });
  off.session.role = 'researcher';
  await assert.rejects(off.bridge.handle(off.session, { op: 'info', args: [] }), { status: 422, message: 'the Windows bridge only works when Wheelchair runs in WSL' });
  const { bridge, session } = fixture();
  session.role = 'researcher';
  await assert.rejects(bridge.handle(session, { op: 'info', args: [] }), { status: 403, message: 'researchers cannot use the Windows bridge' });
  session.role = 'reviewer';
  await assert.rejects(bridge.handle(session, { op: 'info', args: [] }), { status: 403 });
  session.role = 'mapper';
  await assert.rejects(bridge.handle(session, { op: 'info', args: [] }), { status: 403 });
  session.role = 'lead';
  session.status = 'stopped';
  await assert.rejects(bridge.handle(session, { op: 'bogus', args: [] }), { status: 409 });
  session.status = 'ready';
  await assert.rejects(bridge.handle(session, { op: 'bogus', args: [] }), { status: 400 });
  session.cli = 'codex';
  await assert.rejects(bridge.handle(session, { op: 'run', args: ['--', 'cmd.exe'] }), { status: 403 });
  await assert.rejects(bridge.handle(session, { op: 'start', args: ['--', 'cmd.exe'] }), { status: 403 });
  assert.equal((await bridge.handle(session, { op: 'info', args: [] })).sandboxed, true);
});

test('session environment applies to tool roles without creating state', async () => {
  const { bridge, session, root } = fixture();
  const env = await bridge.sessionEnv(session, { WSLENV: 'OTHER/p' });
  assert.match(env.WHEELCHAIR_WINDOWS_PROJECT, /Wheelchair/);
  assert.equal(env.WSLENV, 'OTHER/p:WHEELCHAIR_WINDOWS_PROJECT');
  assert.equal(fs.existsSync(path.join(root, 'state')), false);
  session.role = 'mapper';
  assert.deepEqual(await bridge.sessionEnv(session), {});
  assert.deepEqual(await fixture(false).bridge.sessionEnv(session), {});
});

const { spawnSync } = require('node:child_process');
const { createWinEnv } = require('../lib/win-env');
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function realFixture(role = 'lead') {
  const f = fixture();
  const mount = path.join(f.root, 'mnt');
  const drive = path.join(mount, 'c');
  const powershell = path.join(drive, 'Windows/System32/WindowsPowerShell/v1.0/powershell.exe');
  const gitExe = path.join(drive, 'tools/git.exe');
  fs.mkdirSync(path.dirname(powershell), { recursive: true });
  fs.mkdirSync(path.dirname(gitExe), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'fixtures/win/powershell.exe'), powershell);
  fs.copyFileSync(path.join(__dirname, 'fixtures/win/git.exe'), gitExe);
  fs.mkdirSync(f.session.worktree);
  git(f.session.worktree, 'init');
  fs.writeFileSync(path.join(f.session.worktree, 'file'), 'base\n');
  git(f.session.worktree, 'add', '.');
  git(f.session.worktree, 'commit', '-m', 'base');
  f.session.role = role;
  const winEnv = createWinEnv({ mount, env: { ...process.env, WC_FAKE_MOUNT: mount, WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe' } });
  const calls = [];
  const apps = {
    async run(session, args) { calls.push(args); return { exit_code: null, timed_out: true, output: '', log: 'log' }; },
    async start(session, args) { calls.push(args); return { id: '1', pid: 1, log: 'log' }; },
    status() { return { apps: [], exited: ['1'] }; },
    async stop() { return { stopped: 1, wasRunning: true, copyKeys: [] }; },
    async windows() { return { windows: [] }; },
    async shot() { return { path: 'shot' }; }
  };
  f.bridge = new WinBridge(f.service, { procRoot: path.join(f.root, 'proc'), etcRoot: path.join(f.root, 'etc'), winEnv, apps });
  return { ...f, apps, calls };
}

test('run timeout syncs, status syncs an exit and launch environment excludes the token', async () => {
  const { bridge, session, calls } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(info.copy_linux, 'win-file'), 'windows');
  const result = await bridge.handle(session, { op: 'run', args: ['--env', 'SAFE=yes', '--', 'test.exe'] });
  assert.equal(result.timed_out, true);
  assert.equal(fs.readFileSync(path.join(session.worktree, 'win-file'), 'utf8'), 'windows');
  assert.deepEqual(calls[0].env, [['SAFE', 'yes']]);
  const originalToken = process.env.WHEELCHAIR_SESSION_TOKEN;
  process.env.WHEELCHAIR_SESSION_TOKEN = 'session-secret';
  try {
    await bridge.handle(session, { op: 'start', args: ['--env', 'SAFE=yes', '--', 'test.exe'] });
    assert.deepEqual(calls[1].env, [['SAFE', 'yes']]);
  } finally {
    if (originalToken === undefined) delete process.env.WHEELCHAIR_SESSION_TOKEN;
    else process.env.WHEELCHAIR_SESSION_TOKEN = originalToken;
  }
  await assert.rejects(bridge.handle(session, { op: 'start', args: ['--env', 'WHEELCHAIR_SESSION_TOKEN=secret', '--', 'test.exe'] }), { status: 400 });
  fs.writeFileSync(path.join(session.worktree, 'file'), 'linux\n');
  fs.writeFileSync(path.join(info.copy_linux, 'file'), 'windows\n');
  const status = await bridge.handle(session, { op: 'status', args: [] });
  assert.equal(status.sync.conflicts.length, 1);
  assert.equal('exited' in status, false);
});

test('readying times out without blocking launch and does not create copies for ordinary sessions', async () => {
  const { bridge, session, root } = realFixture();
  const ctx = await bridge.context(session);
  assert.equal(fs.existsSync(ctx.copy.linux), false);
  await bridge.beforeLaunch(session, { windowsTools: false });
  assert.equal(fs.existsSync(path.join(root, 'state')), false);
  assert.equal(fs.existsSync(ctx.copy.linux), false);
  bridge.readyTimeoutMs = 5;
  let release;
  const original = bridge.create.bind(bridge);
  const gate = new Promise(resolve => { release = resolve; });
  bridge.create = async (...args) => { await gate; return original(...args); };
  await bridge.beforeLaunch(session, { windowsTools: true });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  assert.equal(info.ready, false);
  assert.match(info.reason, /still being readied/);
  const ready = [...bridge.readying.values()][0];
  release();
  await ready;
  assert.equal((await bridge.handle(session, { op: 'info', args: [] })).ready, true);
});

test('worker merge cleanup deletes its copy and stop does not reconcile', async () => {
  const { bridge, session, apps } = realFixture('worker');
  apps.killSession = async () => ({ wasRunning: false, copyKeys: [] });
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(info.copy_linux, 'new-file'), 'windows');
  const ctx = await bridge.context(session);
  const state = readState(bridge.stateDir, ctx.key);
  state.used_since_ok = true;
  writeState(bridge.stateDir, ctx.key, state);
  assert.equal(readState(bridge.stateDir, ctx.key).used_since_ok, true);
  let reconciles = 0;
  const originalSync = bridge.syncLocked.bind(bridge);
  bridge.syncLocked = async (...args) => { reconciles++; return originalSync(...args); };
  bridge.onStop(session);
  await bridge.onWorktreeRemoved(session, { kind: 'merge' });
  assert.equal(reconciles, 0);
  assert.equal(fs.existsSync(path.join(session.worktree, 'new-file')), false);
  assert.equal(fs.existsSync(info.copy_linux), false);
});

test('verifier stop returns immediately and deletes after its apps stop', async () => {
  const { bridge, session, apps } = realFixture('verifier');
  let release;
  let calls = 0;
  apps.killSession = () => { calls++; return new Promise(resolve => { release = () => resolve({ wasRunning: false, copyKeys: [] }); }); };
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  session.status = 'stopped';
  assert.equal(bridge.onStop(session), undefined);
  assert.equal(bridge.onStop(session), undefined);
  assert.equal(calls, 1);
  assert.equal(fs.existsSync(info.copy_linux), true);
  release();
  for (let i = 0; i < 100 && fs.existsSync(info.copy_linux); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fs.existsSync(info.copy_linux), false);
});

test('failed copies survive ordinary removal and archive, but verifier and merge removal delete them', async () => {
  for (const kind of ['other', 'archive', 'verifier', 'merge']) {
    const { bridge, session } = realFixture();
    await bridge.handle(session, { op: 'sync', args: [] });
    const info = await bridge.handle(session, { op: 'info', args: [] });
    fs.writeFileSync(path.join(session.worktree, 'Case'), 'a');
    fs.writeFileSync(path.join(session.worktree, 'case'), 'b');
    await assert.rejects(bridge.handle(session, { op: 'sync', args: [] }));
    if (kind === 'archive') await bridge.archiveFinish(session.thread_id);
    else await bridge.onWorktreeRemoved(session, { kind });
    assert.equal(fs.existsSync(info.copy_linux), kind === 'other' || kind === 'archive', kind);
  }
});

test('archive waits for successful final sync then deletes the copy', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(info.copy_linux, 'final'), 'windows');
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  await Promise.all([...bridge.copyLocks.values()]);
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, []);
  assert.equal(fs.readFileSync(path.join(session.worktree, 'final'), 'utf8'), 'windows');
  await bridge.archiveFinish(session.thread_id);
  assert.equal(fs.existsSync(info.copy_linux), false);
  assert.equal(fs.existsSync(path.dirname(info.copy_linux)), false, 'the thread copies folder is removed too');
});

test('archive removes the thread folder when the copy went with its worktree first', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  await bridge.onWorktreeRemoved(session, { kind: 'other' });
  for (let i = 0; i < 100 && fs.existsSync(info.copy_linux); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fs.existsSync(info.copy_linux), false);
  const sibling = path.join(path.dirname(path.dirname(info.copy_linux)), 'other-thread');
  fs.mkdirSync(sibling, { recursive: true });
  await bridge.archiveFinish(session.thread_id);
  assert.equal(fs.existsSync(path.dirname(info.copy_linux)), false);
  assert.equal(fs.existsSync(sibling), true, 'other threads and the copies root stay');
  await bridge.archiveFinish('.');
  assert.equal(fs.existsSync(path.dirname(sibling)), true);
});

test('archive waits once for a final sync and retains a failed copy', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(session.worktree, 'Case'), 'a');
  fs.writeFileSync(path.join(session.worktree, 'case'), 'b');
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  await Promise.allSettled([...bridge.copyLocks.values()]);
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, []);
  await bridge.archiveFinish(session.thread_id);
  assert.equal(fs.existsSync(info.copy_linux), true);
  assert.equal(fs.existsSync(path.dirname(info.copy_linux)), true);
});

test('a Windows copy waits for the exact native owner to exit even with no agent pane', async () => {
  const { bridge, session, service, apps } = realFixture();
  apps.sweep = async () => ({ copyKeys: [] });
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(info.copy_linux, 'pending-edit'), 'windows');
  const file = path.join(session.worktree, 'pending-edit');
  service.liveTmux = () => new Set();
  const native = { ...session, name: 'wc-next-lead', transport: 'native', session_instance: 'next', pane_generation: 2 };
  service.sessions[native.name] = native;
  const owners = service.nativeOwners = new (require('../lib/native/owners').NativeOwners)(service);
  const owner = { launch: { name: native.name, instance: 'next', generation: 2 }, thread: native.thread_id, seen: Date.now() };
  owners.owners.set(native.name, owner);
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  owner.seen = 0;
  native.status = 'stopped';
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  delete service.sessions[native.name];
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  owner.thread = 'another-thread';
  owner.workerCheckout = session.worktree;
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  await bridge.onWorktreeRemoved(session, { kind: 'merge' });
  assert.ok(fs.existsSync(path.join(info.copy_linux, 'pending-edit')));
  owner.thread = native.thread_id;
  delete owner.workerCheckout;
  owners.owners.delete(native.name);
  owners.invalid.add('unreadable-owner');
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  owners.invalid.clear();
  owners.owners.set(native.name, owner);
  service.sessions[native.name] = native;
  owner.stopped = true;
  owner.launch.generation = 1;
  await bridge.sweep();
  assert.equal(fs.existsSync(file), false);
  owner.launch.generation = 2;
  await bridge.sweep();
  assert.equal(fs.readFileSync(file, 'utf8'), 'windows');
});

test('sweep reconciles a dead lead with no apps', async () => {
  const { bridge, session, service, apps } = realFixture();
  apps.sweep = async () => ({ copyKeys: [] });
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(info.copy_linux, 'new-file'), 'windows');
  service.liveTmux = () => new Set();
  await bridge.sweep();
  assert.equal(fs.readFileSync(path.join(session.worktree, 'new-file'), 'utf8'), 'windows');
});

test('sweep marks dead app copies and reconciles a shared thread worktree after a worker registered', async () => {
  const { bridge, session, service, apps } = realFixture('sub-lead');
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session);
  const worker = { ...session, name: 'wc-test-worker', role: 'worker' };
  service.sessions[worker.name] = worker;
  service.liveTmux = () => new Set([session.name, worker.name]);
  await bridge.handle(worker, { op: 'info', args: [] });
  await bridge.sync(ctx);
  const { readState } = require('../lib/win-sync');
  assert.equal(readState(service.stateDir, ctx.key).thread_worktree, true);
  assert.equal(readState(service.stateDir, ctx.key).used_since_ok, false);
  fs.writeFileSync(path.join(ctx.copy.linux, 'dead-app'), 'windows');
  service.liveTmux = () => new Set();
  apps.sweep = async live => { assert.equal(live.size, 0); return { copyKeys: [ctx.key] }; };
  const originalSync = bridge.sync.bind(bridge);
  bridge.sync = async copy => {
    assert.equal(readState(service.stateDir, ctx.key).used_since_ok, true);
    return originalSync(copy);
  };
  await bridge.sweep();
  assert.equal(fs.readFileSync(path.join(session.worktree, 'dead-app'), 'utf8'), 'windows');
});

test('tracker close callback marks the copy used', async () => {
  const f = realFixture();
  const Module = require('node:module');
  const originalLoad = Module._load;
  let onAppClosed;
  try {
    Module._load = function (request, ...args) {
      if (request === './win-apps') return { AppTracker: class { constructor(options) { onAppClosed = options.onAppClosed; } } };
      return originalLoad.call(this, request, ...args);
    };
    const bridge = new WinBridge(f.service, { procRoot: path.join(f.root, 'proc'), etcRoot: path.join(f.root, 'etc'), winEnv: f.bridge.winEnv });
    await f.bridge.handle(f.session, { op: 'sync', args: [] });
    const ctx = await bridge.context(f.session);
    const { readState } = require('../lib/win-sync');
    assert.equal(readState(f.service.stateDir, ctx.key).used_since_ok, false);
    onAppClosed({ copyKey: ctx.key });
    assert.equal(readState(f.service.stateDir, ctx.key).used_since_ok, true);
  } finally { Module._load = originalLoad; }
});

test('sessions sharing a worktree share the copy and Windows tool use triggers stop sync', async () => {
  const { bridge, session, service, apps } = realFixture();
  apps.killSession = async () => ({ wasRunning: false, copyKeys: [] });
  await bridge.beforeLaunch(session, { windowsTools: true });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  const other = { ...session, name: 'wc-other-worker', role: 'worker' };
  service.sessions[other.name] = other;
  service.liveTmux = () => new Set([session.name, other.name]);
  assert.equal((await bridge.handle(other, { op: 'info', args: [] })).copy_linux, info.copy_linux);
  fs.writeFileSync(path.join(info.copy_linux, 'tool-edit'), 'tool');
  service.liveTmux = () => new Set([session.name]);
  bridge.onStop(session);
  const copied = path.join(session.worktree, 'tool-edit');
  for (let i = 0; i < 500; i++) {
    try {
      if (fs.readFileSync(copied, 'utf8') === 'tool') break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(fs.readFileSync(copied, 'utf8'), 'tool');
});

test('archive deletes copies while retaining conflict refs', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  fs.writeFileSync(path.join(session.worktree, 'file'), 'linux\n');
  fs.writeFileSync(path.join(info.copy_linux, 'file'), 'windows\n');
  const conflict = await bridge.handle(session, { op: 'sync', args: [] });
  const ref = conflict.conflicts[0].ref;
  assert.deepEqual(conflict.unresolved, ['file']);
  const before = git(session.worktree, 'for-each-ref', '--format=%(refname)', 'refs/wheelchair/conflicts').split('\n');
  await bridge.archiveFinish(session.thread_id);
  assert.equal(fs.existsSync(info.copy_linux), false);
  assert.equal(git(session.worktree, 'show', `${ref}:file`), 'windows');
  const after = git(session.worktree, 'for-each-ref', '--format=%(refname)', 'refs/wheelchair/conflicts').split('\n');
  const saved = after.filter(item => !before.includes(item));
  assert.equal(saved.length, 1);
  assert.equal(git(session.worktree, 'show', `${saved[0]}:file`), 'windows');
});

test('cleanup removes a vanished linked worktree copy without a reconcile', async () => {
  const { bridge, session } = realFixture();
  const main = session.worktree;
  const linked = `${main}-linked`;
  git(main, 'worktree', 'add', '-b', 'linked', linked);
  session.worktree = linked;
  await bridge.handle(session, { op: 'sync', args: [] });
  const info = await bridge.handle(session, { op: 'info', args: [] });
  git(main, 'worktree', 'remove', '--force', linked);
  await bridge.onWorktreeRemoved(session, { kind: 'other' });
  assert.equal(fs.existsSync(info.copy_linux), false);
});

test('info reports a PowerShell startup failure and environment names are case insensitive', async () => {
  const { bridge, session } = fixture();
  bridge.winEnv.localAppData = async () => { throw new Error('PowerShell unavailable'); };
  const info = await bridge.handle(session, { op: 'info', args: [] });
  assert.equal(info.ok, false);
  assert.equal(info.ready, false);
  assert.equal(info.reason, 'PowerShell unavailable');
  await assert.rejects(bridge.handle(session, { op: 'run', args: ['--env', 'wheelchair_session_token=secret', '--', 'cmd.exe'] }), { status: 400 });
});

test('launch and restart mark existing copies used and recover only live copies', async () => {
  const { bridge, session, service } = fixture();
  const ctx = await bridge.context(session);
  fs.mkdirSync(path.join(ctx.copy.linux, '.git'), { recursive: true });
  bridge.register(ctx, session);
  writeState(bridge.stateDir, ctx.key, { ...readState(bridge.stateDir, ctx.key), used_since_ok: false });
  bridge.afterLaunch(session);
  assert.equal(readState(bridge.stateDir, ctx.key).used_since_ok, true);
  writeState(bridge.stateDir, ctx.key, { ...readState(bridge.stateDir, ctx.key), used_since_ok: false });
  const missing = { ...session, name: 'wc-missing', worktree: session.worktree + '-missing' };
  service.sessions[missing.name] = missing;
  service.liveTmux = () => new Set([session.name, missing.name]);
  bridge.apps = { startup: async () => {}, sweep: async () => ({ copyKeys: [] }) };
  bridge.runBridgeProbe = () => {};
  await bridge.startup();
  clearInterval(bridge.healthTimer);
  assert.equal(bridge.toolSessions.has(session.name), true);
  assert.equal(bridge.toolSessions.has(missing.name), false);
  assert.equal(readState(bridge.stateDir, ctx.key).used_since_ok, true);
});


test('launch marking causes a final reconcile after readying', async () => {
  const { bridge, session, service, apps } = realFixture();
  apps.killSession = async () => ({ wasRunning: false, copyKeys: [] });
  await bridge.beforeLaunch(session, { windowsTools: true });
  const ctx = await bridge.context(session);
  writeState(service.stateDir, ctx.key, { ...readState(service.stateDir, ctx.key), used_since_ok: false });
  let reconciles = 0;
  const sync = bridge.sync.bind(bridge);
  bridge.sync = async (...args) => { reconciles++; return sync(...args); };
  bridge.afterLaunch(session);
  bridge.onStop(session);
  await bridge.stopTasks.get(session.name).task;
  assert.equal(reconciles, 1);
});

test('without launch marking, readying does not cause a final reconcile', async () => {
  const { bridge, session, service, apps } = realFixture();
  apps.killSession = async () => ({ wasRunning: false, copyKeys: [] });
  await bridge.beforeLaunch(session, { windowsTools: true });
  const ctx = await bridge.context(session);
  writeState(service.stateDir, ctx.key, { ...readState(service.stateDir, ctx.key), used_since_ok: false });
  let reconciles = 0;
  const sync = bridge.sync.bind(bridge);
  bridge.sync = async (...args) => { reconciles++; return sync(...args); };
  bridge.onStop(session);
  await bridge.stopTasks.get(session.name).task;
  assert.equal(reconciles, 0);
});

test('restart recovery tracks a live lead and reconciles on stop', async () => {
  const { bridge, session, service, apps } = realFixture();
  await bridge.beforeLaunch(session, { windowsTools: true });
  const ctx = await bridge.context(session);
  writeState(service.stateDir, ctx.key, { ...readState(service.stateDir, ctx.key), used_since_ok: false });
  bridge.toolSessions.clear();
  apps.startup = async () => {};
  apps.sweep = async () => ({ copyKeys: [] });
  apps.killSession = async () => ({ wasRunning: false, copyKeys: [] });
  bridge.runBridgeProbe = () => {};
  await bridge.startup();
  clearInterval(bridge.healthTimer);
  assert.equal(bridge.toolSessions.has(session.name), true);
  let reconciles = 0;
  const sync = bridge.sync.bind(bridge);
  bridge.sync = async (...args) => { reconciles++; return sync(...args); };
  bridge.onStop(session);
  await bridge.stopTasks.get(session.name).task;
  assert.equal(reconciles, 1);
});

test('editor and interactive start serialize by copy and reuse the same editor', async () => {
  const f = realFixture();
  const unity = require('../lib/win-unity');
  const saved = { discover: unity.discover, readVersion: unity.readVersion, resolveEditor: unity.resolveEditor };
  fs.mkdirSync(path.join(f.session.worktree, 'ProjectSettings'));
  fs.writeFileSync(path.join(f.session.worktree, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
  let processRow = null, launches = 0;
  const apps = [];
  f.bridge.apps = {
    apps,
    async launchEditor(session, options) {
      launches++;
      processRow = { pid: 123, created: '42', state: 'starting' };
      const app = { id: 'editor', kind: 'editor', running: true, copyKey: options.copyKey, session: session.name, pid: 123, created: '42', events: [] };
      apps.push(app); return app;
    },
    async reconcileEditor(app) { return { state: 'starting', app }; },
    async reuseEditor(app) { return { state: 'starting', app }; },
  };
  f.bridge.create = async (ctx, session) => f.bridge.register(ctx, session);
  f.bridge.syncLocked = async () => ({});
  unity.discover = async () => ({ editor: processRow, batch: [], ambiguous: false });
  unity.readVersion = () => '2022.3.1f1'; unity.resolveEditor = () => 'C:\\Unity.exe';
  try {
    const ctx = await f.bridge.context(f.session);
    const other = { ...f.session, name: 'wc-other' };
    f.service.sessions[other.name] = other;
    f.service.liveTmux = () => new Set([f.session.name, other.name]);
    const [first, second] = await Promise.all([
      f.bridge.handle(f.session, { op: 'editor', args: [] }),
      f.bridge.handle(other, { op: 'start', args: ['--', 'C:\\Unity.exe', '-projectPath', ctx.copy.windows] }),
    ]);
    assert.equal(launches, 1);
    assert.equal(first.pid, 123); assert.equal(second.pid, 123);
    assert.equal(first.owned, true); assert.equal(second.owned, true);
    assert.equal(readState(f.bridge.stateDir, ctx.key).unity_used, true);
  } finally { Object.assign(unity, saved); }
});

test('editor worker handoff accepts only a registered live direct worker', async () => {
  const { bridge, session, service } = fixture();
  const worker = { ...session, name: 'wc-child', role: 'worker', started_by: session.name };
  service.sessions[worker.name] = worker;
  service.liveTmux = () => new Set([session.name, worker.name]);
  bridge.registry = () => [{ worktree: worker.worktree, threadId: worker.thread_id }];
  bridge.editor = async target => ({ target: target.name });
  assert.deepEqual(await bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { target: worker.name });
  worker.started_by = 'wc-other';
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 403 });
  worker.started_by = session.name; worker.thread_id = 'other';
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 403 });
  worker.thread_id = session.thread_id; worker.role = 'verifier';
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 403 });
  worker.role = 'worker'; worker.started_by_instance = 'old'; session.session_instance = 'new';
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 403 });
  delete worker.started_by_instance;
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', 'wc-missing'] }), { status: 403 });
  service.liveTmux = () => new Set([session.name]);
  bridge.apps = { killSession: async () => ({ wasRunning: false }) };
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 409 });
  service.liveTmux = () => new Set([session.name, worker.name]);
  bridge.registry = () => [];
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 409 });
  session.cli = 'codex';
  await assert.rejects(bridge.handle(session, { op: 'editor', args: ['--for-worker', worker.name] }), { status: 403 });
});

test('a running job releases the copy lock for status and stop', async () => {
  const { bridge, session, apps } = realFixture();
  let started, finish;
  const ready = new Promise(resolve => { started = resolve; });
  apps.run = async (_session, args) => { args.onStarted(); started(); return new Promise(resolve => { finish = resolve; }); };
  apps.status = () => ({ apps: [], exited: [] });
  apps.stop = async () => { finish({ exit_code: 0 }); return { stopped: ['job'], wasRunning: true, copyKeys: [] }; };
  const job = bridge.handle(session, { op: 'run', args: ['--', 'fake.exe'] });
  await ready;
  const status = await bridge.handle(session, { op: 'status', args: [] });
  assert.deepEqual(status.apps, []);
  const stop = await bridge.handle(session, { op: 'stop', args: [] });
  assert.deepEqual(stop.stopped, ['job']);
  await job;
});

test('archive waits for a status lock then performs final sync', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session);
  fs.writeFileSync(path.join(ctx.copy.linux, 'final-after-status'), 'windows');
  bridge.markKey(ctx.key);
  let release, entered;
  const held = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; });
  const status = bridge.withCopyLock(ctx.key, async () => { entered(); await held; });
  await ready;
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  release(); await status;
  assert.deepEqual(bridge.archiveCheck(session.thread_id).pending, [session.name]);
  await Promise.all([...bridge.copyLocks.values()]);
  assert.equal(fs.readFileSync(path.join(session.worktree, 'final-after-status'), 'utf8'), 'windows');
});


test('checkout refusal is not recorded as a retirement gate refusal', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session);
  const state = readState(bridge.stateDir, ctx.key);
  state.retire = { reason: 'earlier prompt', kind: 'verifier', session: session.name };
  writeState(bridge.stateDir, ctx.key, state);
  const result = await bridge.retire(session, { kind: 'verifier', destroy: async () => ({ gone: false, reason: 'checkout dirty' }) });
  assert.equal(result.kept, true); assert.match(result.reason, /checkout dirty/);
  assert.equal(readState(bridge.stateDir, ctx.key).retire, undefined);
  assert.ok(fs.existsSync(ctx.copy.linux));
});

test('native ownership retains a plain copy without preventing checkout removal', async () => {
  const { bridge, session } = realFixture();
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session);
  bridge.nativeSharing = () => true;
  let destroyed = false;
  const result = await bridge.retire(session, { kind: 'merge', destroy: async () => { destroyed = true; return { gone: true }; } });
  assert.equal(destroyed, true); assert.equal(result.kept, false);
  assert.ok(fs.existsSync(ctx.copy.linux));
});

test('Godot gates scan only enabled copies and never request quit while a game runs', async () => {
  const { bridge, session } = fixture();
  fs.mkdirSync(session.worktree, { recursive: true });
  const ctx = await bridge.context(session);
  const { engines } = require('../lib/win-engines');
  const original = engines.godot.discover;
  let scans = 0, requests = 0;
  bridge.apps = { apps: [], quitEditor: async () => { requests++; return 'requested'; } };
  engines.godot.discover = async () => { scans++; return { editor: null, games: [{ pid: 3 }], batch: [], ambiguous: false }; };
  try {
    assert.deepEqual(bridge.gateList(ctx), []);
    assert.equal(await bridge.quitGate(ctx, { prepare: true }), null);
    assert.equal(scans, 0);
    session.editor_tools = ['godot']; bridge.register(ctx, session);
    const blocked = await bridge.quitGate(ctx, { prepare: true });
    assert.equal(`${blocked.reason} ${blocked.action}`, 'The game is still running from this copy. Close it and retry.');
    assert.equal(blocked.engine, 'godot'); assert.equal(scans, 1); assert.equal(requests, 0);
  } finally { engines.godot.discover = original; }
});

test('Godot gate checks fresh evidence after exit and retains its engine on refusals', async () => {
  const { bridge, session } = fixture();
  fs.mkdirSync(session.worktree, { recursive: true });
  session.editor_tools = ['godot'];
  const ctx = await bridge.context(session);
  bridge.register(ctx, session);
  const { engines } = require('../lib/win-engines');
  const discover = engines.godot.discover;
  const app = { kind: 'editor', engine: 'godot', copyKey: ctx.key, running: true, pid: 1 };
  const editor = { pid: 1, state: 'open' };
  const empty = () => ({ editor: null, games: [], batch: [], ambiguous: false });
  let scan, quit, waited, requests, gameInterrupted;
  bridge.apps = {
    apps: [app],
    reconcileEditor: async () => ({ state: 'open' }),
    quitEditor: async () => { requests++; return quit; },
    waitForExit: async () => { app.running = false; return waited; },
    gameInterruptedQuit: () => { gameInterrupted++; },
  };
  engines.godot.discover = async () => scan.shift();
  try {
    for (const [result, reason] of [['missing-window', 'window is missing'], ['refused', 'refused the quit'], ['game-running', 'game is still running']]) {
      app.running = true; requests = 0; quit = result; scan = [{ ...empty(), editor }];
      const blocked = await bridge.quitGate(ctx);
      assert.equal(blocked.engine, 'godot'); assert.match(blocked.reason, new RegExp(reason)); assert.equal(requests, 1);
    }
    for (const [field, value, reason] of [['games', [{}], 'game is still running'], ['batch', [{}], 'Godot command'], ['editor', { pid: 2 }, 'Godot is still open'], ['ambiguous', true, 'Multiple Godot']]) {
      app.running = true; requests = 0; gameInterrupted = 0; quit = 'requested'; waited = true;
      scan = [{ ...empty(), editor }, { ...empty(), [field]: value }];
      const blocked = await bridge.quitGate(ctx);
      assert.equal(blocked.engine, 'godot'); assert.match(blocked.reason, new RegExp(reason)); assert.equal(requests, 1);
      assert.equal(gameInterrupted, field === 'games' ? 1 : 0);
    }
    app.running = true; quit = 'gone'; requests = 0;
    scan = [{ ...empty(), editor }, { ...empty(), editor: { pid: 2 } }];
    assert.match((await bridge.quitGate(ctx)).reason, /Godot is still open/);
  } finally { engines.godot.discover = discover; }
});

test('nested Godot status and close follow the record while new launches follow engine choice', async () => {
  const { bridge, session } = realFixture();
  const { engines } = require('../lib/win-engines');
  fs.mkdirSync(path.join(session.worktree, 'game'), { recursive: true });
  fs.writeFileSync(path.join(session.worktree, 'game/project.godot'), 'config/features=PackedStringArray("4.8")');
  session.editor_tools = ['godot'];
  const ctx = await bridge.context(session);
  const wanted = path.win32.join(ctx.copy.windows, 'game');
  const oldGodot = engines.godot.discover, oldUnity = engines.unity.discover, oldPrepare = engines.godot.prepareOpen, oldUnityPrepare = engines.unity.prepareOpen;
  let folder = wanted, alive = false, launched = 0, quit = 0;
  const scan = () => ({ editor: alive ? { pid: 1, created: '100', project_windows: folder, state: 'open', name: 'Godot.exe' } : null, games: [], batch: [], ambiguous: false });
  engines.godot.discover = async () => scan();
  engines.unity.discover = async () => ({ editor: null, games: [], batch: [], ambiguous: false });
  engines.godot.prepareOpen = async () => ({ program: 'Godot.exe', project_windows: wanted });
  bridge.create = async () => {}; bridge.syncLocked = async () => ({});
  bridge.apps = {
    apps: [],
    reconcileEditor: async app => alive ? { state: 'open' } : (app.running = false, { state: 'gone', scan: scan() }),
    launchEditor: async (_session, options) => { launched++; alive = true; const app = { id: 'one', kind: 'editor', copyKey: ctx.key, engine: options.engine, running: true, pid: 1, program: options.program, events: [] }; bridge.apps.apps.push(app); return app; },
    reuseEditor: async () => {}, editorEvent: () => {},
    quitEditor: async () => { quit++; return 'requested'; },
  };
  try {
    assert.equal((await bridge.editor(session, ctx, { status: true })).project_windows, wanted);
    const opened = await bridge.editor(session, ctx, {}); assert.equal(opened.project_windows, wanted); assert.equal(launched, 1);
    assert.equal((await bridge.editor(session, ctx, { status: true })).project_windows, wanted);
    folder = path.win32.join(ctx.copy.windows, 'other');
    assert.match((await bridge.editor(session, ctx, {})).reason, /Godot is open on/);
    assert.match((await bridge.editor(session, ctx, { status: true })).reason, /Godot is open on/);
    assert.match((await bridge.editor(session, ctx, { close: true })).reason, /Quit requested/); assert.equal(quit, 1);
    folder = wanted;
    fs.mkdirSync(path.join(session.worktree, 'other'), { recursive: true });
    fs.writeFileSync(path.join(session.worktree, 'other/project.godot'), '');
    assert.match((await bridge.editor(session, ctx, { status: true })).reason, /Several Godot projects/);
    assert.match((await bridge.editor(session, ctx, { close: true })).reason, /Quit requested/); assert.equal(quit, 2);
    fs.mkdirSync(path.join(session.worktree, 'ProjectSettings'), { recursive: true });
    fs.writeFileSync(path.join(session.worktree, 'ProjectSettings/ProjectVersion.txt'), '2022');
    session.editor_tools = [];
    assert.equal((await bridge.editor(session, ctx, {})).reason, 'Godot is still open on this copy; close it first.');
    alive = false;
    engines.unity.prepareOpen = async () => ({ program: 'Unity.exe' });
    assert.equal((await bridge.editor(session, ctx, {})).state, 'starting');
    assert.equal(launched, 2);
  } finally { engines.godot.discover = oldGodot; engines.unity.discover = oldUnity; engines.godot.prepareOpen = oldPrepare; engines.unity.prepareOpen = oldUnityPrepare; }
});

test('interactive Godot starts redirect to the nested managed editor', async () => {
  const { bridge, session, root } = realFixture();
  const { AppTracker } = require('../lib/win-apps');
  const fakeDir = path.join(root, 'fake'); fs.mkdirSync(fakeDir);
  fs.mkdirSync(path.join(session.worktree, 'game'), { recursive: true });
  fs.writeFileSync(path.join(session.worktree, 'game/project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  session.editor_tools = ['godot'];
  const winEnv = createWinEnv({ mount: path.join(root, 'mnt'), env: { ...process.env, WC_FAKE_MOUNT: path.join(root, 'mnt'), WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe', WC_FAKE_APP_DIR: fakeDir } });
  bridge.winEnv = winEnv; bridge.apps = new AppTracker({ winEnv, stateDir: path.join(root, 'mnt/c/state') });
  const godotFile = path.join(fakeDir, 'godot.json'), unityFile = path.join(fakeDir, 'unity.json');
  const candidate = { path: 'C:\\Godot.exe', productName: 'Godot Engine', productVersion: '4.8.stable', fileVersion: '4.8', build: 0 };
  fs.writeFileSync(godotFile, JSON.stringify({ processes: [], candidates: [candidate] }));
  fs.writeFileSync(unityFile, JSON.stringify({ processes: [] }));
  const ctx = await bridge.context(session), wanted = path.win32.join(ctx.copy.windows, 'game');
  const ps = winEnv.ps.bind(winEnv); let launches = 0;
  winEnv.ps = async (script, options) => {
    const result = await ps(script, options);
    if (script.startsWith('# wc:unitylaunch ')) {
      launches++;
      const row = { name: 'Godot.exe', pid: 900, parent: 1, created: '133000000000000001', commandLine: `Godot.exe --editor --path "${wanted}"`, handle: '1', title: 'Game - Godot Engine' };
      fs.writeFileSync(godotFile, JSON.stringify({ processes: [row], candidates: [candidate] }));
      fs.writeFileSync(unityFile, JSON.stringify({ processes: [row] }));
    }
    return result;
  };
  const start = args => bridge.handle(session, { op: 'start', args: ['--', 'C:\\Godot.exe', ...args] });
  const first = await start(['-e', '--path', 'game']);
  assert.equal(first.state, 'starting', JSON.stringify(first)); assert.equal(first.project_windows, wanted);
  assert.equal((await start(['game/project.godot'])).pid, first.pid); assert.equal(launches, 1);
  await assert.rejects(start(['-e']), { status: 400, message: `This copy's game is at ${wanted}; Godot cannot be started on ${ctx.copy.windows}.` });
  await assert.rejects(start(['-e', '--path', 'other']), { status: 400, message: `This copy's game is at ${wanted}; Godot cannot be started on ${path.win32.join(ctx.copy.windows, 'other')}.` });
  await assert.rejects(bridge.handle(session, { op: 'run', args: ['--', 'C:\\Godot.exe', '-e', '--path', 'game'] }), { status: 400, message: 'Use win editor for an interactive Godot editor.' });
  const headless = await start(['--headless', '--path', 'game', JSON.stringify({ duration: 10000 })]);
  assert.ok(headless.id); assert.equal(launches, 1);
  await bridge.killSession(session.name);
  assert.equal(bridge.apps.apps.find(a => a.kind === 'editor').running, true);
});

test('status without a record chooses the current project, not historical Unity use', async () => {
  const { bridge, session } = realFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  session.editor_tools = ['godot'];
  const ctx = await bridge.context(session);
  writeState(bridge.stateDir, ctx.key, { unity_used: true, godot_tool: true });
  const { engines } = require('../lib/win-engines');
  const original = engines.godot.discover;
  engines.godot.discover = async () => ({ editor: null, batch: [], games: [], ambiguous: false });
  try {
    const status = await bridge.editor(session, ctx, { status: true });
    assert.equal(status.state, 'absent'); assert.equal(status.project_windows, ctx.copy.windows);
  } finally { engines.godot.discover = original; }
});

test('saved custom Godot executable redirects root -e and reports multiple projects', async () => {
  const { bridge, session, root } = realFixture();
  const { AppTracker } = require('../lib/win-apps');
  const fakeDir = path.join(root, 'fake'); fs.mkdirSync(fakeDir);
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  session.editor_tools = ['godot'];
  const winEnv = createWinEnv({ mount: path.join(root, 'mnt'), env: { ...process.env, WC_FAKE_MOUNT: path.join(root, 'mnt'), WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe', WC_FAKE_APP_DIR: fakeDir } });
  bridge.winEnv = winEnv; bridge.apps = new AppTracker({ winEnv, stateDir: path.join(root, 'mnt/c/state') });
  fs.writeFileSync(path.join(fakeDir, 'godot.json'), JSON.stringify({ processes: [], candidates: [{ path: 'C:\\Custom.exe', productName: 'Godot Engine', productVersion: '4.8.stable.official', fileVersion: '4.8', build: 0 }] }));
  fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [] }));
  fs.mkdirSync(bridge.stateDir, { recursive: true });
  fs.writeFileSync(path.join(bridge.stateDir, 'godot.json'), JSON.stringify({ path: 'C:\\Custom.exe', version: '4.8', dotnet: false }));
  const start = () => bridge.handle(session, { op: 'start', args: ['--', 'C:\\Custom.exe', '-e'] });
  const ctx = await bridge.context(session);
  const launched = await start();
  assert.equal(launched.state, 'starting');
  assert.equal(launched.project_windows, ctx.copy.windows);
  assert.equal(bridge.apps.apps.find(a => a.kind === 'editor').engine, 'godot');
  fs.rmSync(path.join(session.worktree, 'project.godot'));
  for (const name of ['one', 'two']) {
    fs.mkdirSync(path.join(session.worktree, name));
    fs.writeFileSync(path.join(session.worktree, name, 'project.godot'), '');
  }
  await assert.rejects(start(), { status: 400, message: 'Several Godot projects found: one/project.godot, two/project.godot. Wheelchair needs one, or one at the top of the repository.' });
});

// Exercise the real bridge and tracker over the executable Windows fixture.
function lifecycleFixture({ tool = true, worker = true } = {}) {
  const f = realFixture(worker ? 'worker' : 'lead');
  const { AppTracker } = require('../lib/win-apps');
  const fakeDir = path.join(f.root, 'fake'); fs.mkdirSync(fakeDir);
  const mount = path.join(f.root, 'mnt');
  const winEnv = createWinEnv({ mount, env: { ...process.env, WC_FAKE_MOUNT: mount, WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe', WC_FAKE_APP_DIR: fakeDir } });
  f.bridge.winEnv = winEnv;
  f.bridge.apps = new AppTracker({ winEnv, stateDir: path.join(mount, 'c/state') });
  const calls = [], ps = winEnv.ps.bind(winEnv);
  winEnv.ps = async (script, options) => { calls.push(script.match(/^# wc:([a-z]+)/)?.[1]); return ps(script, options); };
  const writeGodot = (processes = [], fields = {}) => fs.writeFileSync(path.join(fakeDir, 'godot.json'), JSON.stringify({ processes, candidates: [{ path: 'C:\\Godot.exe', productName: 'Godot Engine', productVersion: '4.8.stable.official', fileVersion: '4.8', build: 0 }], ...fields }));
  writeGodot(); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [] }));
  if (tool) f.session.editor_tools = ['godot'];
  if (worker) f.session.created_worktree = true;
  return { ...f, fakeDir, calls, writeGodot };
}

test('unused engines add no Godot discovery to bridge operations or merge gates', async () => {
  const { bridge, session, root, calls } = lifecycleFixture({ tool: false });
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  const { lead, head } = unmergedWorker(session, root);
  const trace = path.join(root, 'git-trace'); const prior = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  try {
    assert.equal((await bridge.handle(session, { op: 'editor', args: [] })).state, 'blocked');
    assert.equal((await bridge.handle(session, { op: 'editor', args: ['--status'] })).state, 'blocked');
    await bridge.handle(session, { op: 'sync', args: [] });
    await bridge.handle(session, { op: 'status', args: [] });
    await bridge.handle(session, { op: 'windows', args: [] });
    await assert.rejects(bridge.handle(session, { op: 'shot', args: ['1'] }), /unknown window/);
    const job = await bridge.handle(session, { op: 'start', args: ['--', 'Godot.exe'] });
    await bridge.handle(session, { op: 'stop', args: [job.id] });
    const ctx = await bridge.context(session);
    assert.equal((await bridge.prepareMerge(session, ctx)).state, 'ready');
    assert.equal(await bridge.withMergeCheck(session, lead, [head], async () => 'merged'), 'merged');
    assert.equal((await bridge.retire(session, { kind: 'other', destroy: async () => ({ gone: true }) })).kept, false);
    assert.equal(calls.some(x => x === 'godotscan' || x === 'godotfind'), false, calls.join(','));
    assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /git ls-files/);
  } finally { if (prior === undefined) delete process.env.GIT_TRACE; else process.env.GIT_TRACE = prior; }
});

test('synced but unopened Unity copy does not scan during merge gates', async () => {
  const { bridge, session, root, calls } = lifecycleFixture({ tool: false });
  fs.mkdirSync(path.join(session.worktree, 'ProjectSettings'));
  fs.writeFileSync(path.join(session.worktree, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.0f1\n');
  const { lead, head } = unmergedWorker(session, root);
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session); calls.length = 0;
  assert.equal((await bridge.prepareMerge(session, ctx)).state, 'ready');
  assert.equal(await bridge.withMergeCheck(session, lead, [head], async () => 'merged'), 'merged');
  assert.equal(calls.includes('unityscan'), false);
  assert.equal(calls.includes('godotscan'), false);
});

// A lead checkout without the worker's new commit, so the merge check really reaches that worker's copy.
function unmergedWorker(session, root) {
  const lead = path.join(root, 'lead'); git(root, 'clone', '--shared', session.worktree, lead);
  fs.writeFileSync(path.join(session.worktree, 'worker.txt'), 'worker\n');
  git(session.worktree, 'add', '.'); git(session.worktree, 'commit', '-m', 'worker');
  return { lead, head: git(session.worktree, 'rev-parse', 'HEAD') };
}

function godotProcess(copy, overrides = {}) {
  return { name: 'Godot.exe', pid: 900, parent: 1, created: '133000000000000001', commandLine: `Godot.exe --editor --path "${copy}"`, handle: '1', title: 'Game - Godot Engine', ...overrides };
}

test('hand-opened Godot blocks preparation, merge and retirement even with a Unity marker', async () => {
  for (const unityMarker of [false, true]) {
    const { bridge, session, root, calls, writeGodot } = lifecycleFixture();
    const lead = path.join(root, 'lead'); git(root, 'clone', '--shared', session.worktree, lead);
    fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
    fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
    if (unityMarker) { fs.mkdirSync(path.join(session.worktree, 'ProjectSettings')); fs.writeFileSync(path.join(session.worktree, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.0f1\n'); }
    git(session.worktree, 'add', '.'); git(session.worktree, 'commit', '-m', 'project');
    await bridge.handle(session, { op: 'sync', args: [] });
    const ctx = await bridge.context(session); writeGodot([godotProcess(ctx.copy.windows)]);
    const prep = await bridge.prepareMerge(session, ctx);
    assert.equal(prep.state, 'blocked'); assert.match(prep.reason, /external Godot editor/);
    const head = git(session.worktree, 'rev-parse', 'HEAD');
    const state = readState(bridge.stateDir, ctx.key);
    state.merge_ready = { thread: session.thread_id, copy: ctx.key, branch: git(session.worktree, 'branch', '--show-current'), head };
    writeState(bridge.stateDir, ctx.key, state);
    await assert.rejects(bridge.withMergeCheck(session, lead, [head], async () => 'merged'), /external Godot editor/);
    const retired = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
    assert.equal(retired.kept, true); assert.match(retired.reason, /external Godot editor/);
    assert.equal(fs.existsSync(ctx.copy.linux), true); assert.equal(calls.includes('unityquit'), false);
  }
});

test('a running Godot record survives tool removal and a new Unity marker', async () => {
  const { bridge, session, fakeDir, calls, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  const ctx = await bridge.context(session);
  assert.equal((await bridge.editor(session, ctx, {})).state, 'starting');
  const proc = godotProcess(ctx.copy.windows);
  writeGodot([proc]); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [proc] }));
  session.editor_tools = [];
  fs.mkdirSync(path.join(session.worktree, 'ProjectSettings'));
  fs.writeFileSync(path.join(session.worktree, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.0f1\n');
  const exe = bridge.winEnv.toLinux('C:\\Program Files\\Unity\\Hub\\Editor\\2022.3.0f1\\Editor\\Unity.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true }); fs.writeFileSync(exe, '');
  const status = await bridge.editor(session, ctx, { status: true });
  assert.equal(status.pid, 900); assert.equal(status.owned, true); assert.match(status.reason, /Godot/);
  assert.equal((await bridge.editor(session, ctx, {})).reason, 'Godot is still open on this copy; close it first.');
  assert.match((await bridge.editor(session, ctx, { close: true })).reason, /Quit requested/);
  bridge.retireTimeoutMs = 0;
  const kept = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
  assert.equal(kept.kept, true); assert.equal(kept.engine, 'godot'); assert.equal(fs.existsSync(ctx.copy.linux), true);
  assert.equal(calls.filter(x => x === 'unityquit').length, 1);
  writeGodot([]); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [] }));
  const opened = await bridge.editor(session, ctx, {});
  assert.equal(opened.state, 'starting'); assert.match(opened.reason, /Unity editor launched/);
  assert.equal(bridge.apps.apps.find(a => a.running && a.kind === 'editor').engine, undefined);
});

test('Godot restart during quit wait or gone reply preserves ownership and retries once', async () => {
  for (const mode of ['wait', 'gone']) {
    const { bridge, session, fakeDir, writeGodot } = lifecycleFixture();
    fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
    fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
    const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
    const old = godotProcess(ctx.copy.windows), replacement = godotProcess(ctx.copy.windows, { pid: 901, parent: 900, created: '133000000000000002', commandLine: `Godot.exe --path "${ctx.copy.windows}" -e res://main.tscn` });
    const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
    set([old]); bridge.retireTimeoutMs = 0;
    const ps = bridge.winEnv.ps.bind(bridge.winEnv); let requests = 0;
    bridge.winEnv.ps = async (script, options) => {
      if (script.startsWith('# wc:unityquit ')) {
        requests++;
        if (requests === 1 && mode === 'gone') set([replacement]);
        const result = await ps(script, options);
        if (requests === 1 && mode === 'wait') set([replacement]);
        if (requests === 2) set([]);
        return result;
      }
      return ps(script, options);
    };
    const first = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
    const app = bridge.apps.apps.find(a => a.kind === 'editor');
    assert.equal(first.kept, true); assert.equal(fs.existsSync(ctx.copy.linux), true);
    assert.equal(app.running, true); assert.equal(app.pid, 901); assert.equal(app.owned !== false, true); assert.equal(app.quitOutstanding, false);
    assert.equal(requests, 1);
    const second = await bridge.retire(session, { kind: 'other', destroy: async () => ({ gone: true }) });
    assert.equal(second.kept, false); assert.equal(requests, 2); assert.equal(app.running, false);
  }
});

test('an unrelated editor found after a quit stays open and keeps the copy', async () => {
  const { bridge, session, fakeDir, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
  const old = godotProcess(ctx.copy.windows), unrelated = godotProcess(ctx.copy.windows, { pid: 902, parent: 1, created: '133000000000000003' });
  const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
  set([old]); bridge.retireTimeoutMs = 0; let requests = 0;
  const ps = bridge.winEnv.ps.bind(bridge.winEnv);
  bridge.winEnv.ps = async (script, options) => { const result = await ps(script, options); if (script.startsWith('# wc:unityquit ')) { requests++; set([unrelated]); } return result; };
  const retired = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
  assert.equal(retired.kept, true); assert.match(retired.reason, /Godot is still open/);
  assert.equal(bridge.apps.apps[0].running, false); assert.equal(requests, 1); assert.equal(fs.existsSync(ctx.copy.linux), true);
  const retry = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
  assert.match(retry.reason, /external Godot editor/); assert.equal(requests, 1);
});

test('cancelled Godot save prompt is not requested again by retirement but explicit close retries', async () => {
  const { bridge, session, fakeDir, calls, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
  const proc = godotProcess(ctx.copy.windows, { title: '(*) main.tscn - Game - Godot Engine' });
  writeGodot([proc]); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [proc] }));
  bridge.retireTimeoutMs = 0;
  const retire = () => bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
  assert.equal((await retire()).kept, true); assert.equal(calls.filter(x => x === 'unityquit').length, 1);
  assert.equal((await retire()).kept, true); assert.equal(calls.filter(x => x === 'unityquit').length, 1);
  assert.match((await bridge.editor(session, ctx, { close: true })).reason, /Quit requested/);
  assert.equal(calls.filter(x => x === 'unityquit').length, 2); assert.equal(fs.existsSync(ctx.copy.linux), true);
});

test('running Godot game blocks close, preparation and retirement until it ends', async () => {
  const { bridge, session, fakeDir, calls, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
  const editor = godotProcess(ctx.copy.windows), game = godotProcess(ctx.copy.windows, { pid: 901, parent: 900, commandLine: `Godot.exe --path "${ctx.copy.windows}" --remote-debug tcp://127.0.0.1:6007 --editor-pid 900 --scene res://main.tscn`, title: 'Game (DEBUG)', handle: '0' });
  const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
  set([editor, game]); bridge.retireTimeoutMs = 0;
  assert.match((await bridge.editor(session, ctx, { close: true })).reason, /game is still running/);
  assert.match((await bridge.prepareMerge(session, ctx)).reason, /game is still running/);
  const retire = () => bridge.retire(session, { kind: 'other', destroy: async () => ({ gone: true }) });
  assert.equal((await retire()).kept, true); assert.equal(fs.existsSync(ctx.copy.linux), true);
  assert.equal(calls.filter(x => x === 'unityquit').length, 0);
  set([editor]); const ps = bridge.winEnv.ps.bind(bridge.winEnv);
  bridge.winEnv.ps = async (script, options) => { const result = await ps(script, options); if (script.startsWith('# wc:unityquit ')) set([]); return result; };
  assert.equal((await retire()).kept, false); assert.equal(calls.filter(x => x === 'unityquit').length, 1);
});

test('a game starting right after a close request blocks it, and the next close asks again', async () => {
  const { bridge, session, fakeDir, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
  const editor = godotProcess(ctx.copy.windows), game = godotProcess(ctx.copy.windows, { pid: 901, parent: 900, commandLine: `Godot.exe --path "${ctx.copy.windows}" --editor-pid 900 --scene res://main.tscn`, title: '', handle: '0' });
  const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
  set([editor]); let requests = 0;
  const ps = bridge.winEnv.ps.bind(bridge.winEnv);
  bridge.winEnv.ps = async (script, options) => { const result = await ps(script, options); if (script.startsWith('# wc:unityquit ')) { requests++; if (requests === 1) set([editor, game]); } return result; };
  const app = bridge.apps.apps.find(a => a.kind === 'editor');
  const close = () => bridge.editor(session, ctx, { close: true });
  assert.match((await close()).reason, /game is still running/); assert.equal(app.quitOutstanding, false);
  assert.match((await close()).reason, /game is still running/); assert.equal(requests, 1);
  set([editor]); assert.match((await close()).reason, /Quit requested/); assert.equal(requests, 2);
});

test('a game starting after Godot quit and a surviving batch each block retirement', async () => {
  for (const hazard of ['game', 'batch']) {
    const { bridge, session, fakeDir, calls, writeGodot } = lifecycleFixture();
    fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
    fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
    const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
    const editor = godotProcess(ctx.copy.windows);
    const other = godotProcess(ctx.copy.windows, { pid: 901, parent: 900, commandLine: hazard === 'game' ? `Godot.exe --path "${ctx.copy.windows}" --editor-pid 900 --scene res://main.tscn` : `Godot.exe --headless --path "${ctx.copy.windows}" --import`, handle: '0', title: '' });
    const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
    set([editor]); bridge.retireTimeoutMs = 0; let requests = 0;
    const ps = bridge.winEnv.ps.bind(bridge.winEnv);
    bridge.winEnv.ps = async (script, options) => { const result = await ps(script, options); if (script.startsWith('# wc:unityquit ')) { requests++; set(requests === 1 ? (hazard === 'game' ? [editor, other] : [other]) : []); } return result; };
    const retire = () => bridge.retire(session, { kind: 'other', destroy: async () => ({ gone: true }) });
    const blocked = await retire(); assert.equal(blocked.kept, true); assert.match(blocked.reason, hazard === 'game' ? /game is still running/ : /Godot command/);
    assert.equal(fs.existsSync(ctx.copy.linux), true); assert.equal(requests, 1);
    if (hazard === 'game') {
      set([editor]); assert.equal((await retire()).kept, false); assert.equal(requests, 2);
    } else { assert.equal((await retire()).kept, true); assert.equal(requests, 1); }
    assert.equal(calls.filter(x => x === 'unityquit').length, requests);
  }
});

test('failed final sync retains Godot engine on a Godot-only copy', async () => {
  const { bridge, session } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  await bridge.handle(session, { op: 'sync', args: [] });
  const ctx = await bridge.context(session); bridge.markKey(ctx.key);
  fs.writeFileSync(path.join(session.worktree, 'Case'), 'a'); fs.writeFileSync(path.join(session.worktree, 'case'), 'b');
  const retired = await bridge.retire(session, { kind: 'other', destroy: async () => { throw new Error('must keep checkout'); } });
  assert.equal(retired.kept, true); assert.match(retired.reason, /Final Windows sync failed/);
  assert.equal(retired.engine, 'godot'); assert.equal(readState(bridge.stateDir, ctx.key).retire.engine, 'godot');
  assert.equal(fs.existsSync(ctx.copy.linux), true);
});

test('win stop names a refused Godot quit and user errors have no generic suffix', async () => {
  const { bridge, session, fakeDir, writeGodot } = lifecycleFixture();
  fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
  const ctx = await bridge.context(session);
  const error = await bridge.editor(session, ctx, {});
  assert.equal(error.state, 'blocked'); assert.equal(error.reason, 'Add .godot/ to .gitignore first.');
  fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
  await bridge.editor(session, ctx, {});
  const proc = godotProcess(ctx.copy.windows); writeGodot([proc]);
  fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: [proc], quit: 'refused' }));
  const app = bridge.apps.apps.find(a => a.kind === 'editor');
  const stopped = await bridge.handle(session, { op: 'stop', args: [app.id] });
  assert.equal(stopped.editors[0].result, 'blocked: Godot refused the quit request; close the editor or resolve its window and retry.');
});

test('verifier retirement sweep retries a restarted Godot once but not a cancelled prompt', async () => {
  for (const restarted of [true, false]) {
    const { bridge, session, service, fakeDir, calls, writeGodot } = lifecycleFixture();
    fs.writeFileSync(path.join(session.worktree, 'project.godot'), 'config/features=PackedStringArray("4.8")');
    fs.writeFileSync(path.join(session.worktree, '.gitignore'), '.godot/\n');
    const ctx = await bridge.context(session); await bridge.editor(session, ctx, {});
    const old = godotProcess(ctx.copy.windows), next = godotProcess(ctx.copy.windows, { pid: 901, parent: 900, created: '133000000000000002' });
    const set = rows => { writeGodot(rows); fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows })); };
    set([old]); bridge.retireTimeoutMs = 0;
    const ps = bridge.winEnv.ps.bind(bridge.winEnv); let requests = 0;
    bridge.winEnv.ps = async (script, options) => { const result = await ps(script, options); if (script.startsWith('# wc:unityquit ')) { requests++; if (restarted) set(requests === 1 ? [next] : []); } return result; };
    const retire = () => bridge.retire(session, { kind: 'verifier', destroy: async () => ({ gone: true }) });
    assert.equal((await retire()).kept, true); assert.equal(fs.existsSync(ctx.copy.linux), true);
    service.retryWindowsRetirement = async () => retire();
    await bridge.sweep();
    assert.equal(requests, restarted ? 2 : 1); assert.equal(calls.filter(x => x === 'unityquit').length, requests);
    assert.equal(fs.existsSync(ctx.copy.linux), !restarted);
    if (!restarted) { assert.match((await bridge.editor(session, ctx, { close: true })).reason, /Quit requested/); assert.equal(requests, 2); }
  }
});

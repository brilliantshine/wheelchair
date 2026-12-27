'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const { createWinEnv } = require('../lib/win-env');
const { PROXY } = require('../lib/win-tool-wrap');
require('./fixtures/win/wslpath-standin');
function write(p, data, mode) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data, { mode }); }
function fixture() {
  const root = makeTempSync('ready-service-'), bin = path.join(root, 'bin'), mount = path.join(root, 'mnt'), state = path.join(root, 'state'), procRoot = path.join(root, 'proc'), etcRoot = path.join(root, 'etc');
  write(path.join(procRoot, 'sys/kernel/osrelease'), 'microsoft'); write(path.join(procRoot, 'sys/fs/binfmt_misc/WSLInterop'), 'enabled\n'); write(path.join(etcRoot, 'wsl.conf'), `[automount]\nroot = ${mount}\n`);
  for (const [src, dest] of [['powershell.exe', 'c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'], ['git.exe', 'c/tools/git.exe']]) { const p = path.join(mount, dest); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'fixtures/win', src), p); fs.chmodSync(p, 0o755); }
  const exe = path.join(mount, 'c/tools/tool.exe'); write(exe, '', 0o755);
  const log = path.join(root, 'tmux.log');
  write(path.join(bin, 'tmux'), `#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nif [ "$1" = new-session ]; then cat "$FAKE_READY" > "$FAKE_LOG"; exit "${'${FAKE_FAIL:-0}'}"; fi\nexit 0\n`, 0o755);
  write(path.join(bin, 'systemd-run'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 1\n', 0o755);
  const prior = { ...process.env }; Object.assign(process.env, { PATH: `${bin}:${prior.PATH}`, FAKE_LOG: log, FAKE_READY: path.join(state, 'win-ready/wc-test-worker'), WC_FAKE_MOUNT: mount, WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe' });
  const worktree = path.join(root, 'work'); fs.mkdirSync(worktree);
  const git = (...args) => { const r = spawnSync('git', args, { cwd: worktree, env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@t' }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git('init'); write(path.join(worktree, 'file'), 'base'); git('add', '.'); git('commit', '-m', 'base'); write(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: exe, args: ['serve'] } } }));
  const winEnv = createWinEnv({ mount, env: { ...process.env } });
  const machine = new MachineService({ stateDir: state, win: { procRoot, etcRoot, winEnv, readyTimeoutMs: 10, apps: { killSession: async () => ({ wasRunning: false, copyKeys: [] }) } } });
  machine.config = { host: '127.0.0.1', port: 1 }; machine.checkReady = async () => {}; machine.persistSessions = async () => {}; machine.createWorktree = async () => ({ worktree }); machine.liveTmux = () => new Set(); machine.screens.killSession = () => {};
  const name = 'wc-test-worker', ready = path.join(state, 'win-ready', name), config = path.join(state, 'settings', `${name}.mcp.json`);
  let release; const wait = new Promise(r => { release = r; }); const create = machine.win.create.bind(machine.win); machine.win.create = async (...args) => { await wait; return create(...args); };
  return { machine, name, ready, config, log, worktree, release, restore() { for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key]; Object.assign(process.env, prior); } };
}
async function start(f) { return f.machine.start({ name: f.name, role: 'worker', cli: 'claude', thread_id: 'test', token: 'token', worktree: f.worktree }); }
async function until(check, ms = 5000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try { if (check()) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw Error(`condition not met within ${ms} ms`);
}
async function finish(f) { await until(() => f.machine.win.readying.size > 0); assert.ok(f.machine.win.readying.size > 0); f.release(); await Promise.allSettled([...f.machine.win.readying.values(), ...f.machine.win.stopTasks.values()].map(v => v.task || v)); f.restore(); }
test('WSL Claude writes wrapped config and waiting before tmux; stop removes both', async () => {
  const f = fixture(); try {
    const session = await start(f); assert.equal(JSON.parse(fs.readFileSync(f.log)).state, 'waiting');
    assert.equal(fs.statSync(f.config).mode & 0o777, 0o600); const entry = JSON.parse(fs.readFileSync(f.config)).mcpServers.windows;
    assert.equal(entry.command, process.execPath); assert.equal(entry.args[0], PROXY); assert.ok(session.command.includes('--mcp-config')); assert.ok(session.command.includes(f.config));
    await f.machine.stop(f.name); await f.machine.win.readyQueues.get(f.name); assert.equal(fs.existsSync(f.config), false); assert.equal(fs.existsSync(f.ready), false);
  } finally { await finish(f); }
  assert.equal(fs.existsSync(f.ready), false);
});
for (const mode of ['tmux failure', 'cancelled start']) test(`${mode} removes both files and late readying cannot recreate them`, async () => {
  const f = fixture(); try {
    if (mode === 'tmux failure') process.env.FAKE_FAIL = '1';
    else { const before = f.machine.win.beforeLaunch.bind(f.machine.win); f.machine.win.beforeLaunch = async (...args) => { await before(...args); f.machine.cancelledStarts.add(f.name); }; }
    await assert.rejects(start(f)); assert.equal(fs.existsSync(f.config), false); assert.equal(fs.existsSync(f.ready), false);
    await until(() => f.machine.win.readying.size > 0); assert.ok(f.machine.win.readying.size > 0);
  } finally { await finish(f); }
  assert.equal(fs.existsSync(f.ready), false);
});

test('folder entries detect symlinked Windows programs and carry proxy options', () => {
  const f = fixture(); try {
    const folder = require('../lib/folder-tools');
    const exe = path.join(process.env.WC_FAKE_MOUNT, 'c/tools/tool.exe');
    const dir = path.join(f.worktree, 'tools'); fs.mkdirSync(dir); fs.symlinkSync(exe, path.join(dir, 'alias'));
    const row = { name: 'example', dir, tool: { kind: 'server', transport: 'stdio', start: ['alias', 'serve'], keys: [] } };
    assert.equal(folder.resolveProgram('alias', dir, dir), exe);
    assert.equal(folder.isWindowsExecutable(row, dir, process.env.WC_FAKE_MOUNT), true);
    assert.equal(folder.shouldWrapWindowsProxy(row, dir, process.env.WC_FAKE_MOUNT), true);
    const wrapped = folder.serverEntry(f.worktree, row, { win: true, winReadyFile: f.ready, winListCache: '/cache' });
    assert.equal(wrapped.windows, true); assert.equal(wrapped.wrapped, true); assert.ok(wrapped.entry.args.includes('--win-list-cache'));
    row.tool.start.push('mcp-for-unity'); assert.equal(folder.shouldWrapWindowsProxy(row, dir, process.env.WC_FAKE_MOUNT), false);
    const godotRow = { ...row, tool: { ...row.tool, start: ['alias', 'godot-ai', 'attach'] } };
    assert.equal(folder.shouldWrapWindowsProxy(godotRow, dir, process.env.WC_FAKE_MOUNT), false);
    const godot = folder.serverEntry(f.worktree, godotRow, { win: true });
    assert.deepEqual([godot.windows, godot.wrapped, godot.engine], [true, false, 'godot']);
    const unity = folder.serverEntry(f.worktree, row, { win: true, unity: true });
    assert.equal(unity.wrapped, false); assert.equal(unity.unity, true);
    assert.match(require('../lib/win-prompt').promptLines({ wsl: true, loaded: [unity], cli: 'claude' }).join('\n'), /Unity/);
    const script = { ...row, windows: true, tool: { kind: 'script', run: ['alias'], keys: [] } };
    const bridge = folder.bridgeEntry(f.worktree, [script], { winReadyFile: f.ready });
    assert.equal(bridge.windows, true); assert.deepEqual(bridge.entry.args.slice(-3), ['--tool', dir, '--win']);
  } finally { f.restore(); }
});

test('folder servers and scripts receive Windows wiring at service launch', async () => {
  const f = fixture(); try {
    const exe = path.join(process.env.WC_FAKE_MOUNT, 'c/tools/tool.exe');
    const { projectIdentity, writeKeyStore } = require('../lib/project-keys');
    await writeKeyStore(f.machine.stateDir, await projectIdentity(f.worktree), { set: { TOKEN: 'secretvalue' } });
    for (const [name, details] of Object.entries({ normal: { kind: 'server', start: [exe, 'serve'] }, keyed: { kind: 'server', start: [exe], keys: ['TOKEN'] }, unity: { kind: 'server', start: [exe, 'mcp-for-unity'], keys: ['TOKEN'] }, script: { kind: 'script', run: [exe], inputs: {} } })) write(path.join(f.worktree, '.wheelchair/tools', name, 'tool.json'), JSON.stringify({ name, description: name, ...details }));
    await start(f);
    const entries = JSON.parse(fs.readFileSync(f.config)).mcpServers;
    assert.ok(entries.normal.args.includes('--win-list-cache')); assert.ok(entries.normal.args.includes('--win-ready-file'));
    assert.ok(entries.keyed.args.includes('--win-ready-file')); assert.ok(!entries.keyed.args.includes('--win-list-cache'));
    assert.ok(entries.unity.args.includes('--key')); assert.ok(entries.unity.args.includes('--win')); assert.ok(!entries.unity.args.includes('--win-ready-file'));
    assert.ok(entries['wheelchair-tools'].args.includes('--win-ready-file')); assert.ok(entries['wheelchair-tools'].args.includes('--win'));
    await f.machine.stop(f.name);
  } finally { await finish(f); }
});

test('Windows HTTP folder tools forward without WSL interop', async () => {
  const f = fixture(); try {
    f.machine.win.detected.wsl = false;
    f.machine.win.forwards.get = async port => { assert.equal(port, 3210); return 4321; };
    const { projectIdentity, writeKeyStore } = require('../lib/project-keys');
    await writeKeyStore(f.machine.stateDir, await projectIdentity(f.worktree), { set: { TOKEN: 'secretvalue' } });
    write(path.join(f.worktree, '.wheelchair/tools/keyhttp/tool.json'), JSON.stringify({ name: 'keyhttp', description: 'http', kind: 'server', url: 'http://localhost:3210/mcp', windows: true, keys: ['TOKEN'], headers: { Authorization: 'Bearer ${TOKEN}' } }));
    write(path.join(f.worktree, '.wheelchair/tools/http/tool.json'), JSON.stringify({ name: 'http', description: 'http', kind: 'server', url: 'http://localhost:3210/mcp', windows: true }));
    await start(f);
    const entry = JSON.parse(fs.readFileSync(f.config)).mcpServers.http;
    assert.equal(entry.url, 'http://127.0.0.1:4321/mcp');
    const keyed = JSON.parse(fs.readFileSync(f.config)).mcpServers.keyhttp; assert.deepEqual(keyed.args.slice(-2), ['--url-override', 'http://127.0.0.1:4321/mcp']);
    await f.machine.stop(f.name);
  } finally { f.release(); f.restore(); }
});

test('keyed Windows bridge waits for readiness and forwards environment names', async () => {
  const { spawn } = require('node:child_process');
  const readline = require('node:readline');
  const { writeSharedKeys } = require('../lib/shared-keys');
  const root = makeTempSync('win-bridge-'), dir = path.join(root, 'demo'), state = path.join(root, 'state'), ready = path.join(root, 'ready');
  write(path.join(dir, 'tool.json'), JSON.stringify({ name: 'demo', description: 'demo', kind: 'script', run: [process.execPath, 'run.js'], inputs: {}, keys: ['TOKEN'], timeout_seconds: 5 }));
  write(path.join(dir, 'run.js'), "console.log(JSON.stringify({ project: process.env.WHEELCHAIR_WINDOWS_PROJECT, wslenv: process.env.WSLENV, hasKey: !!process.env.TOKEN }))");
  await writeSharedKeys(state, { set: { TOKEN: 'secretvalue' } });
  const child = spawn(process.execPath, [path.join(__dirname, '../lib/tool-bridge.js'), '--project-dir', root, '--state-dir', state, '--win-ready-file', ready, '--tool', dir, '--win', '--key-store', 'shared', '--key', 'TOKEN'], { env: { ...process.env, WSLENV: 'OTHER/u' } });
  const lines = readline.createInterface({ input: child.stdout });
  try {
    const response = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('bridge response timed out')), 5000); lines.once('line', line => { clearTimeout(timer); resolve(JSON.parse(line)); }); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'demo', arguments: {} } }) + '\n');
    await new Promise(resolve => setTimeout(resolve, 150));
    write(ready, JSON.stringify({ state: 'ready', copy: 'C:\\project' }));
    const result = await response; assert.equal(result.result.isError, false);
    assert.deepEqual(JSON.parse(result.result.content[0].text), { project: 'C:\\project', wslenv: 'OTHER/u:WHEELCHAIR_WINDOWS_PROJECT:TOKEN', hasKey: true });
  } finally { child.stdin.end(); lines.close(); }
});

test('keyed folder entries forward Windows variables and omit the tool-list cache', async () => {
  const f = fixture(); try {
    const { writeSharedKeys } = require('../lib/shared-keys');
    await writeSharedKeys(f.machine.stateDir, { set: { TOKEN: 'secretvalue' } });
    f.machine.sessions = f.machine.sessions || {};
    const exe = path.join(process.env.WC_FAKE_MOUNT, 'c/tools/tool.exe');
    const dir = path.join(f.worktree, '.wheelchair/tools/keyed');
    write(path.join(dir, 'tool.json'), JSON.stringify({ name: 'keyed', description: 'keyed', kind: 'server', start: [exe], keys: ['TOKEN'] }));
    const folder = require('../lib/folder-tools');
    const row = { name: 'keyed', dir, key_store: 'shared', tool: { kind: 'server', transport: 'stdio', start: [exe], keys: ['TOKEN'] } };
    const extra = folder.serverEntry(f.worktree, row, { stateDir: f.machine.stateDir, win: true, winReadyFile: f.ready });
    assert.ok(!extra.entry.args.includes('--win-list-cache'));
    const codex = require('../../connectors/codex/machine');
    const built = codex.command({ role: 'worker' }, { name: f.name, codex_mode: 'unrestricted' }, f.worktree, { tools: true, extraServers: [extra], wsl: true });
    assert.ok(built.argv.some(arg => arg.includes('env_vars=["WHEELCHAIR_WINDOWS_PROJECT","WSLENV"]')));
    assert.deepEqual(built.loaded.find(e => e.name === 'keyed'), { name: 'keyed', windows: true, wrapped: true, unity: false });
  } finally { f.restore(); }
});

test('keyed unwrapped Windows launcher forwards declared names through WSLENV', async () => {
  const { spawn } = require('node:child_process');
  const { writeSharedKeys } = require('../lib/shared-keys');
  const root = makeTempSync('win-launch-'), dir = path.join(root, 'unity'), state = path.join(root, 'state');
  write(path.join(dir, 'tool.json'), JSON.stringify({ name: 'unity', description: 'unity', kind: 'server', start: [process.execPath, 'run.js', 'mcp-for-unity'], keys: ['TOKEN'] }));
  write(path.join(dir, 'run.js'), "console.log(JSON.stringify({wslenv:process.env.WSLENV,hasKey:!!process.env.TOKEN})); setInterval(()=>{},1000)");
  await writeSharedKeys(state, { set: { TOKEN: 'secretvalue' } });
  const child = spawn(process.execPath, [path.join(__dirname, '../lib/tool-launch.js'), '--project-dir', root, '--tool', dir, '--win', '--state-dir', state, '--key-store', 'shared', '--key', 'TOKEN'], { env: { ...process.env, WSLENV: 'OTHER/u:TOKEN/u' } });
  const readline = require('node:readline').createInterface({ input: child.stdout });
  try {
    const result = await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('launcher response timed out')), 5000); readline.once('line', line => { clearTimeout(timer); resolve(JSON.parse(line)); }); });
    assert.deepEqual(result, { wslenv: 'OTHER/u:TOKEN/u', hasKey: true });
  } finally { child.stdin.end(); readline.close(); }
});

test('keyed HTTP folder entry carries the forwarded URL', () => {
  const { serverEntry } = require('../lib/folder-tools');
  const entry = serverEntry('/project', { name: 'http', dir: '/tool', key_store: 'shared', tool: { transport: 'http', keys: ['TOKEN'], url: 'http://localhost:3210/mcp' } }, { stateDir: '/state', urlOverride: 'http://127.0.0.1:4321/mcp' });
  assert.equal(entry.windows, false); assert.equal(entry.wrapped, false);
  assert.deepEqual(entry.entry.args.slice(-2), ['--url-override', 'http://127.0.0.1:4321/mcp']);
});

for (const alongside of [false, true]) test(`Godot prepares its copy${alongside ? ' alongside a ready-file proxy' : ' without a ready-file proxy'}`, async () => {
  const f = fixture(); try {
    const exe = path.join(process.env.WC_FAKE_MOUNT, 'c/tools/tool.exe');
    const servers = { godot: { command: exe, args: ['godot-ai', 'attach'] }, ...(alongside ? { windows: { command: exe, args: ['serve'] } } : {}) };
    write(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: servers }));
    let observed; const before = f.machine.win.beforeLaunch.bind(f.machine.win);
    f.machine.win.beforeLaunch = async (session, options) => { observed = { tools: session.editor_tools, ...options }; return before(session, options); };
    const session = await start(f);
    assert.deepEqual(observed, { tools: ['godot'], windowsTools: true, wrappedTools: alongside });
    assert.deepEqual(session.editor_tools, ['godot']);
    const entries = JSON.parse(fs.readFileSync(f.config)).mcpServers;
    assert.equal(entries.godot.args[0], path.join(__dirname, '../lib/godot-guard.js'));
    if (alongside) assert.equal(entries.windows.args[0], PROXY);
    await f.machine.stop(f.name);
  } finally { await finish(f); }
});

test('HTTP entries with stray args do not acquire Godot behavior', async () => {
  const f = fixture(); try {
    const servers = { number: { type: 'http', url: 'https://example.test/mcp', args: 5 }, text: { type: 'http', url: 'https://example.test/mcp', args: 'godot-ai attach' } };
    write(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: servers }));
    const session = await start(f);
    assert.deepEqual(session.editor_tools, []);
    const config = JSON.parse(fs.readFileSync(f.config));
    assert.ok(!Object.hasOwn(config.mcpServers, 'number'));
    assert.ok(!Object.hasOwn(config.mcpServers, 'text'));
    await f.machine.stop(f.name);
  } finally { f.release(); f.restore(); }
});

test('native Windows launch writes waiting and passes values to CLI and shell before role', async t => {
  const f = fixture();
  const http = require('node:http').createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ instance: 'native-instance', cwd: f.worktree }));
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  const executable = path.join(f.worktree, 'claude');
  write(executable, `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('cli-env', JSON.stringify({ project: process.env.WHEELCHAIR_WINDOWS_PROJECT, wslenv: process.env.WSLENV, argv: process.argv.slice(2) }));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
  if (input.type === 'user') { fs.writeFileSync('role-seen', 'yes'); console.log(JSON.stringify({ ...input, isReplay: true })); }
});
`, 0o755);
  const service = f.machine;
  Object.assign(service.options, { nativePilotProject: f.worktree, nativeShellProjects: [f.worktree], nativePilotProviders: ['claude'] });
  service.cliStatus = () => ({ version: '2.1.358' });
  service.launchEnv = () => [['PATH', `${f.worktree}:${process.env.PATH}`], ['WHEELCHAIR_MACHINE_ORIGIN', `http://127.0.0.1:${http.address().port}`]];
  const session = { name: f.name, role: 'lead', cli: 'claude', model: 'test', account: 'fixture', thread_id: 'test', token: 'fixture-token', worktree: f.worktree, native_project: f.worktree, permission_mode: 'bypass', session_instance: 'native-instance', pane_generation: 1 };
  const after = service.win.afterLaunch.bind(service.win);
  let calls = 0;
  service.win.afterLaunch = s => { calls++; assert.equal(fs.existsSync(path.join(f.worktree, 'role-seen')), false); return after(s); };
  try {
    const starting = require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: f.worktree },
      { ...require('../../connectors').machine('claude'), resolveCli: () => executable }, '/unreadable', 'Fixture role.', 'lead');
    await until(() => fs.existsSync(f.ready));
    assert.equal(JSON.parse(fs.readFileSync(f.ready)).state, 'waiting');
    assert.equal(fs.existsSync(path.join(f.worktree, 'cli-env')), false);
    f.release();
    await starting;
    await until(() => fs.existsSync(path.join(f.worktree, 'role-seen')));
    assert.equal(calls, 1);
    const capture = JSON.parse(fs.readFileSync(path.join(f.worktree, 'cli-env')));
    assert.ok(capture.project);
    assert.match(capture.wslenv, /WHEELCHAIR_WINDOWS_PROJECT/);
    const own = JSON.parse(capture.argv[capture.argv.indexOf('--mcp-config') + 1]);
    const descriptor = JSON.parse(fs.readFileSync(own.mcpServers.wheelchair.args.at(-1)));
    const owner = service.nativeOwners.owners.get(f.name);
    const result = await require('../lib/native/runner').call({ ...owner, key: descriptor.key }, { op: 'agent', id: 'shell-env', name: 'wheelchair_shell', args: { command: 'printf "%s\\n%s" "$WHEELCHAIR_WINDOWS_PROJECT" "$WSLENV"' } });
    assert.equal(JSON.parse(result).output, `${capture.project}\n${capture.wslenv}`);
  } finally {
    f.release();
    await service.nativeOwners.stopThread('test');
    await Promise.allSettled([...service.win.readying.values()].map(v => v.task || v));
    await new Promise(resolve => http.close(resolve));
    f.restore();
  }
});

test('native Windows copy finishing after launch timeout publishes ready', async () => {
  const f = fixture(), service = f.machine;
  const executable = path.join(f.worktree, 'claude');
  write(executable, `#!${process.execPath}
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, 0o755);
  Object.assign(service.options, { nativePilotProject: f.worktree, nativeShellProjects: [f.worktree], nativePilotProviders: ['claude'] });
  service.cliStatus = () => ({ version: '2.1.358' });
  service.launchEnv = () => [['PATH', `${f.worktree}:${process.env.PATH}`]];
  const before = service.win.beforeLaunch.bind(service.win);
  service.win.beforeLaunch = (session, options) => before(session, { ...options, timeoutMs: 50 });
  const session = { name: f.name, role: 'lead', cli: 'claude', model: 'test', account: 'fixture', thread_id: 'test', token: 'fixture-token', worktree: f.worktree, native_project: f.worktree, permission_mode: 'bypass', session_instance: 'native-instance', pane_generation: 1 };
  try {
    await require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: f.worktree, idle_start: true },
      { ...require('../../connectors').machine('claude'), resolveCli: () => executable }, '/unreadable', 'Fixture role.', 'lead');
    assert.equal(JSON.parse(fs.readFileSync(f.ready)).state, 'waiting');
    assert.ok(service.win.readying.size);
    f.release();
    await until(() => JSON.parse(fs.readFileSync(f.ready)).state === 'ready');
    assert.ok(JSON.parse(fs.readFileSync(f.ready)).copy);
  } finally {
    f.release();
    await Promise.allSettled([...service.win.readying.values()].map(v => v.task || v));
    await service.nativeOwners.stopThread('test');
    f.restore();
  }
});

for (const starting of [false, true]) test(`native ${starting ? 'starting' : 'saved'} Windows runner keeps ready file and ports across machine restart`, async () => {
  const f = fixture(), service = f.machine, root = path.dirname(f.worktree), state = service.stateDir;
  const net = require('node:net'), servers = [], originalServer = net.createServer;
  net.createServer = (...args) => { const server = originalServer(...args); servers.push(server); return server; };
  const executable = path.join(f.worktree, 'claude'), release = path.join(root, 'release-cli');
  write(executable, `#!${process.execPath}
const fs = require('node:fs');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type !== 'control_request') return;
  const reply = () => console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
  if (!${starting}) return reply();
  fs.writeFileSync(${JSON.stringify(path.join(root, 'cli-waiting'))}, 'yes');
  const timer = setInterval(() => { if (fs.existsSync(${JSON.stringify(release)})) { clearInterval(timer); reply(); } }, 10);
});
`, 0o755);
  const cfg = JSON.parse(fs.readFileSync(path.join(f.worktree, '.mcp.json')));
  cfg.mcpServers.forward = { type: 'http', url: 'http://localhost:12345/mcp' };
  cfg.wheelchair = { windows: ['forward'] };
  write(path.join(f.worktree, '.mcp.json'), JSON.stringify(cfg));
  Object.assign(service.options, { nativePilotProject: f.worktree, nativeShellProjects: [f.worktree], nativePilotProviders: ['claude'] });
  service.persistSessions = MachineService.prototype.persistSessions.bind(service);
  service.cliStatus = () => ({ version: '2.1.358' });
  service.launchEnv = () => [['PATH', `${f.worktree}:${process.env.PATH}`]];
  const session = { name: f.name, role: 'lead', cli: 'claude', model: 'test', account: 'fixture', thread_id: 'test', token: 'fixture-token', worktree: f.worktree, native_project: f.worktree, permission_mode: 'bypass', session_instance: 'native-instance', pane_generation: 1 };
  let replacement, launch;
  try {
    f.release();
    launch = require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: f.worktree, idle_start: true },
      { ...require('../../connectors').machine('claude'), resolveCli: () => executable }, '/unreadable', 'Fixture role.', 'lead');
    if (starting) await until(() => fs.existsSync(path.join(root, 'cli-waiting'))); else await launch;
    const owner = service.nativeOwners.owners.get(f.name);
    assert.ok(owner);
    const saved = fs.existsSync(path.join(state, 'sessions.json')) ? JSON.parse(fs.readFileSync(path.join(state, 'sessions.json'))) : {};
    assert.equal(Boolean(saved[f.name]), !starting);
    const forward = JSON.parse(fs.readFileSync(path.join(state, 'win/forwards.json'))).forwards[0];
    assert.equal(forward.tool_port, 12345);
    const old = new Date(Date.now() - 120000); fs.utimesSync(f.ready, old, old);
    await Promise.all(servers.filter(s => s.listening).map(s => new Promise(resolve => s.close(resolve))));
    const mount = path.join(root, 'mnt'), procRoot = path.join(root, 'proc'), etcRoot = path.join(root, 'etc');
    const winEnv = createWinEnv({ mount, env: { ...process.env } });
    replacement = new MachineService({ stateDir: state, win: { procRoot, etcRoot, winEnv } });
    replacement.liveTmux = () => new Set();
    replacement.checkVersion = () => {};
    await replacement.init();
    replacement.sweepAgyTools();
    assert.ok(fs.existsSync(f.ready));
    assert.ok(replacement.heldNativeNames().has(f.name));
    const socket = net.connect(forward.private_port, '127.0.0.1');
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); }); socket.destroy();
    const journal = path.join(owner.directory, 'events.jsonl'), moved = journal + '.held';
    fs.renameSync(journal, moved);
    try {
      assert.doesNotThrow(() => replacement.sweepAgyTools()); assert.ok(replacement.heldNativeNames().has(f.name)); assert.ok(fs.existsSync(f.ready));
      write(journal, '{changing');
      assert.doesNotThrow(() => replacement.sweepAgyTools()); assert.ok(replacement.heldNativeNames().has(f.name)); assert.ok(fs.existsSync(f.ready));
    } finally { fs.rmSync(journal, { force: true }); fs.renameSync(moved, journal); }
    if (starting) { write(release, 'go'); await launch; }
    await service.nativeOwners.stop(owner.launch);
    await until(() => service.nativeOwners.saved(owner).process === 'stopped');
    await Promise.all(servers.filter(s => s.listening).map(s => new Promise(resolve => s.close(resolve))));
    const stopped = new MachineService({ stateDir: state, win: { procRoot, etcRoot, winEnv } });
    stopped.liveTmux = () => new Set(); stopped.nativeOwners.load();
    await stopped.win.forwards.restore(stopped.heldNativeNames());
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(state, 'win/forwards.json'))).forwards, []);
  } finally {
    write(release, 'go');
    if (launch) await launch.catch(() => {});
    await service.nativeOwners.stopThread('test');
    if (replacement) {
      for (const key of ['pollTimer', 'stepsTimer', 'nativeTimer', 'kimiTimer', 'trustTimer', 'agyToolsTimer', 'winTimer', 'screenTimer', 'copyHashesTimer', 'tmpCleanupTimer']) clearInterval(replacement[key]);
      clearInterval(replacement.win.healthTimer);
    }
    await Promise.all(servers.filter(s => s.listening).map(s => new Promise(resolve => s.close(resolve))));
    net.createServer = originalServer;
    f.restore();
  }
});

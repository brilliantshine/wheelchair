'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const { createWinEnv } = require('../lib/win-env');

function write(file, data, mode) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data, { mode }); }
function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' } });
  assert.equal(r.status, 0, r.stderr); return r.stdout.trim();
}
async function port() { const s = http.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }
async function service(wsl = true, options = {}) {
  const root = makeTempSync('win-service-'), bin = path.join(root, 'bin'), mount = path.join(root, 'mnt'), state = path.join(mount, 'c/state'), home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  const procRoot = path.join(root, 'proc'), etcRoot = path.join(root, 'etc'), runRoot = path.join(root, 'run');
  write(path.join(procRoot, 'sys/kernel/osrelease'), wsl ? 'microsoft' : 'linux');
  if (wsl) write(path.join(procRoot, 'sys/fs/binfmt_misc/WSLInterop'), 'enabled\n');
  write(path.join(etcRoot, 'wsl.conf'), `[automount]\nroot = ${mount}\n`);
  write(path.join(runRoot, 'WSL/1_interop'), '');
  const powershell = path.join(mount, 'c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe');
  const exe = path.join(mount, 'c/tools/git.exe');
  for (const [src, dest] of [['powershell.exe', powershell], ['git.exe', exe]]) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'fixtures/win', src), dest); fs.chmodSync(dest, 0o755); }
  const log = path.join(root, 'tmux.log');
  write(path.join(bin, 'tmux'), `#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nprintf '%s\\n' "$*" >> "$FAKE_LOG"\ncase "$1" in\n capture-pane) printf 'auto mode on\\n❯ Try anything\\n';;\n list-sessions) printf '%s\\n' $FAKE_SESSIONS;;\nesac\n`, 0o755);
  write(path.join(bin, 'systemd-run'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 1\n', 0o755);
  const prior = { ...process.env };
  // Keep adapter.prepare() (Antigravity's ~/.gemini/config/hooks.json) off the real home.
  Object.assign(process.env, { HOME: home, PATH: `${bin}:${prior.PATH}`, FAKE_LOG: log, FAKE_SESSIONS: '', WC_FAKE_MOUNT: mount, WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe', WC_FAKE_APP_DIR: path.join(root, 'apps'), WHEELCHAIR_SESSION_TOKEN: 'secret-not-for-windows' });
  const secret = path.join(root, 'secret'); write(secret, 'correct-secret\n');
  const listen = await port();
  write(path.join(state, 'machine.json'), JSON.stringify({ agent_transport: 'terminal' }));
  const winEnv = createWinEnv({ mount, runRoot, env: { ...process.env } });
  const instance = new MachineService({ stateDir: state, host: '127.0.0.1', port: listen, secretFile: secret, win: { procRoot, etcRoot, runRoot, winEnv, ...options } });
  const tmux = instance.tmux.bind(instance);
  instance.tmux = args => {
    const result = tmux(args);
    if (result.ok && args[0] === 'kill-session' && args[1] === '-t' && args[2]?.startsWith('=')) {
      const name = args[2].slice(1);
      process.env.FAKE_SESSIONS = process.env.FAKE_SESSIONS.split(/\s+/).filter(entry => entry && entry !== name).join(' ');
    }
    return result;
  };
  await instance.listen();
  return { root, state, mount, exe, log, instance, base: `http://127.0.0.1:${listen}`, async close() { await Promise.allSettled([...instance.win.stopTasks.values()].map(v => v.task)); await Promise.allSettled([...instance.win.readying.values(), ...instance.win.running.values()]); await new Promise(r => instance.server.close(r)); for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key]; Object.assign(process.env, prior); } };
}
async function api(e, route, body, token = 'correct-secret', hub = false) {
  const r = await fetch(e.base + route, { method: 'POST', headers: { 'content-type': 'application/json', [hub ? 'x-wheelchair-machine-secret' : 'x-wheelchair-session-token']: token }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
function repo(root, name = 'repo') { const dir = path.join(root, name); fs.mkdirSync(dir); git(dir, 'init'); write(path.join(dir, 'file'), 'base\n'); git(dir, 'add', '.'); git(dir, 'commit', '-m', 'base'); return dir; }
async function start(e, role, worktree, extra = {}) {
  const token = `${role}-token`; const thread_id = extra.thread_id || 'test';
  const r = await api(e, '/v1/sessions', { role, cli: 'claude', thread_id, token, worktree, ...extra }, 'correct-secret', true);
  assert.equal(r.status, 201, JSON.stringify(r.body)); process.env.FAKE_SESSIONS += ` ${r.body.name}`; return r.body;
}
async function win(e, token, op, args = []) { return api(e, '/v1/agent/win', { op, args }, token); }

test('route authentication, role restrictions and non-WSL tool filtering', async () => {
  for (const wsl of [true, false]) {
    const e = await service(wsl); try {
      const dir = repo(e.root); write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: '/mnt/c/tool.exe' }, linux: { command: 'node' } } }));
      const lead = await start(e, 'lead', dir); const reviewer = await start(e, 'reviewer', dir);
      assert.equal((await win(e, 'wrong', 'info')).status, 401);
      assert.equal((await win(e, 'lead-token', 'info')).status, wsl ? 200 : 422);
      if (wsl) assert.equal((await win(e, 'reviewer-token', 'info')).status, 403);
      const log = fs.readFileSync(e.log, 'utf8'); const leadLine = log.split('\n').find(line => line.includes('new-session') && line.includes(lead.name));
      const reviewerLine = log.split('\n').find(line => line.includes('new-session') && line.includes(reviewer.name));
      assert.equal(leadLine.includes('WHEELCHAIR_WINDOWS_PROJECT='), wsl); assert.equal(leadLine.includes('WSLENV='), wsl);
      assert.doesNotMatch(reviewerLine, /WHEELCHAIR_WINDOWS_PROJECT=|WSLENV=/);
      if (!wsl) { const settings = JSON.parse(fs.readFileSync(path.join(e.state, 'settings', `${lead.name}.json`))); assert.deepEqual(settings.disabledMcpjsonServers, ['windows']); assert.equal(settings.enableAllProjectMcpServers, true); assert.deepEqual(lead.project_tools.clis.claude.lines, []); assert.doesNotMatch(JSON.stringify(lead.project_tools), /windows/); }
    } finally { await e.close(); }
  }
});

test('Windows tools ready before launch, timeout remains bounded, and program environment excludes token', async () => {
  const e = await service(); try {
    const dir = repo(e.root); write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: e.exe } } }));
    await start(e, 'lead', dir); const info = await win(e, 'lead-token', 'info'); assert.equal(info.body.ready, true); assert.ok(fs.existsSync(path.join(info.body.copy_linux, '.git')));
    const run = await win(e, 'lead-token', 'run', ['--', 'fake.exe', JSON.stringify({ echoEnv: true })]); assert.equal(run.status, 200, JSON.stringify(run.body)); assert.match(run.body.output, /"wrapper":null,"program":null/);
    const dir2 = repo(e.root, 'second'); write(path.join(dir2, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: e.exe } } }));
    e.instance.win.readyTimeoutMs = 10;
    let release; const gate = new Promise(r => { release = r; }); const original = e.instance.win.create.bind(e.instance.win); e.instance.win.create = async (...args) => { await gate; return original(...args); };
    await start(e, 'worker', dir2); assert.equal((await win(e, 'worker-token', 'info')).body.ready, false); release(); await Promise.all([...e.instance.win.readying.values()]);
  } finally { await e.close(); }
});

test('stop and merge remove copies and archive waits for final reconciliation', async () => {
  const e = await service(); try {
    const main = repo(e.root); git(main, 'config', 'user.name', 'Test'); git(main, 'config', 'user.email', 'test@example.com');
    const verifierDir = path.join(e.root, 'verifier'); git(main, 'worktree', 'add', '-b', 'verify', verifierDir);
    const verifier = await start(e, 'verifier', verifierDir); e.instance.sessions[verifier.name].created_worktree = true;
    const vi = await win(e, 'verifier-token', 'sync'); assert.equal(vi.status, 200, JSON.stringify(vi.body)); const vc = (await win(e, 'verifier-token', 'info')).body.copy_linux;
    let releaseKill, killStarted;
    const killGate = new Promise(resolve => { releaseKill = resolve; });
    const started = new Promise(resolve => { killStarted = resolve; });
    const kill = e.instance.win.killSession.bind(e.instance.win);
    e.instance.win.killSession = async name => { killStarted(); await killGate; return kill(name); };
    const stopping = e.instance.stop(verifier.name);
    await started;
    assert.equal(fs.existsSync(vc), true);
    assert.equal(fs.existsSync(verifierDir), true);
    releaseKill();
    await stopping;
    await e.instance.win.stopTasks.get(verifier.name)?.task;
    e.instance.win.killSession = kill;
    assert.equal(fs.existsSync(vc), false);
    const workerDir = path.join(e.root, 'worker'); git(main, 'worktree', 'add', '-b', 'worker', workerDir);
    const sub = await start(e, 'sub-lead', main); const worker = await start(e, 'worker', workerDir); e.instance.sessions[worker.name].created_worktree = true;
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200); const copy = (await win(e, 'worker-token', 'info')).body.copy_linux;
    assert.equal(e.instance.tmux(['kill-session', '-t', `=${worker.name}`]).ok, true);
    e.instance.sessions[worker.name].status = 'stopped';
    const removed = await e.instance.removeWorkerWorktree(sub, worker.name, main); assert.equal(removed.ok, true); assert.equal(fs.existsSync(copy), false);
    assert.equal((await win(e, 'sub-lead-token', 'sync')).status, 200); const leadCopy = (await win(e, 'sub-lead-token', 'info')).body.copy_linux;
    let done; const syncGate = new Promise(r => { done = r; }); const original = e.instance.win.sync.bind(e.instance.win); e.instance.win.sync = async ctx => { await syncGate; return original(ctx); };
    const first = await e.instance.archive('test'); assert.equal(first.pending, true); assert.ok(first.pending_sessions.includes(sub.name)); done(); await Promise.all([...e.instance.win.stopTasks.values()].map(v => v.task));
    const second = await e.instance.archive('test'); assert.notEqual(second.pending, true); assert.equal(fs.existsSync(leadCopy), false);
  } finally { await e.close(); }
});


test('Codex launch passes bridge environment names to a Windows tool', async () => {
  const e = await service(); try {
    const dir = repo(e.root);
    write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: e.exe } } }));
    const session = await start(e, 'lead', dir, { cli: 'codex' });
    const line = fs.readFileSync(e.log, 'utf8').split('\n').find(line => line.includes('new-session') && line.includes(session.name));
    assert.match(line, /mcp_servers\.project_windows\.env_vars=.*WHEELCHAIR_WINDOWS_PROJECT.*WSLENV/);
  } finally { await e.close(); }
});

test('readying uses the adapter loaded entries', async () => {
  const e = await service(); try {
    const dir = repo(e.root);
    write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: e.exe } } }));
    const seen = [];
    e.instance.win.beforeLaunch = async (session, opts) => { seen.push([session.cli, opts.windowsTools]); };
    write(path.join(e.root, 'bin/pi'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 0\n', 0o755);
    write(path.join(e.root, 'bin/kimi'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\necho 2.6.3\n', 0o755);
    for (const cli of ['claude', 'codex', 'agy', 'pi', 'kimi']) {
      await start(e, 'lead', dir, { cli, ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}) });
    }
    assert.deepEqual(seen, [['claude', true], ['codex', true], ['agy', true], ['pi', false], ['kimi', false]]);
    assert.ok(fs.existsSync(path.join(e.root, 'home/.gemini/config/hooks.json')));
  } finally { await e.close(); }
});


test('Codex readying follows the override budget', async () => {
  const e = await service(); try {
    const dir = repo(e.root);
    const servers = {};
    for (let i = 0; i < 20; i++) servers[`windows_${i}`] = { command: '/mnt/c/a.exe', args: ["'".repeat(1000)] };
    const json = JSON.stringify({ mcpServers: servers });
    assert.ok(Buffer.byteLength(json) < 32 * 1024);
    write(path.join(dir, '.mcp.json'), json);
    let ready;
    e.instance.win.beforeLaunch = async (session, opts) => { ready = opts.windowsTools; };
    await start(e, 'lead', dir, { cli: 'codex' });
    assert.equal(ready, false);
  } finally { await e.close(); }
});

test('start writes Unity and cached bridge lines after the role prompt', async () => {
  const e = await service(); try {
    const dir = repo(e.root);
    write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { unity: { command: e.exe, args: ['mcp-for-unity'] } } }));
    write(path.join(dir, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
    const editor = path.join(e.mount, 'c/Program Files/Unity/Hub/Editor/2022.3.1f1/Editor/Unity.exe');
    write(editor, '');
    e.instance.win.bridgeHealth = () => ({ ok: false, reason: 'x' });
    const first = await start(e, 'lead', dir);
    const prompt = fs.readFileSync(path.join(e.state, 'prompts', `${first.name}.md`), 'utf8');
    const copy = (await e.instance.win.sessionEnv(e.instance.sessions[first.name])).WHEELCHAIR_WINDOWS_PROJECT;
    assert.ok(prompt.indexOf('Windows bridge:') > 0);
    assert.match(prompt, /Windows bridge: not working.*\(x\)/);
    assert.ok(prompt.includes(copy));
    assert.match(prompt, /win editor --status/);
    assert.ok(prompt.includes('C:\\Program Files\\Unity\\Hub\\Editor\\2022.3.1f1\\Editor\\Unity.exe'));
    fs.unlinkSync(editor);
    e.instance.win.bridgeHealth = () => ({ ok: null });
    const second = await start(e, 'worker', dir);
    const fallback = fs.readFileSync(path.join(e.state, 'prompts', `${second.name}.md`), 'utf8');
    assert.match(fallback, /win editor --status/);
    assert.match(fallback, /"<Unity.exe>" -batchmode/);
    assert.doesNotMatch(fallback, /Windows bridge: not working/);
    write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { other: { command: e.exe } } }));
    const third = await start(e, 'sub-lead', dir);
    const ordinary = fs.readFileSync(path.join(e.state, 'prompts', `${third.name}.md`), 'utf8');
    assert.match(ordinary, /Unity: your project copy/);
    assert.doesNotMatch(ordinary, /Before any other Unity MCP call/);
  } finally { await e.close(); }
});

test('start does not wait for an unresolved bridge probe', async () => {
  const e = await service(); try {
    const dir = repo(e.root);
    e.instance.win.health = { ok: null };
    e.instance.win.winEnv.probe = () => new Promise(() => {});
    e.instance.win.runBridgeProbe();
    const startTime = Date.now();
    const session = await start(e, 'lead', dir);
    assert.ok(Date.now() - startTime < 5000);
    assert.doesNotMatch(fs.readFileSync(path.join(e.state, 'prompts', `${session.name}.md`), 'utf8'), /Windows bridge: not working/);
  } finally { await e.close(); }
});

async function editorSetup() {
  const e = await service();
  try {
    const dir = repo(e.root);
    write(path.join(dir, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
    git(dir, 'add', '.'); git(dir, 'commit', '-m', 'Unity project');
    write(path.join(e.mount, 'c/Program Files/Unity/Hub/Editor/2022.3.1f1/Editor/Unity.exe'), 'fake');
    const unityFile = path.join(e.root, 'apps/unity.json');
    write(unityFile, JSON.stringify({ processes: [] }));
    const lead = await start(e, 'lead', dir);
    const worker = await start(e, 'worker', dir);
    const ctx = await e.instance.win.context(e.instance.sessions[lead.name]);
    const originalPs = e.instance.win.winEnv.ps.bind(e.instance.win.winEnv);
    let launches = 0;
    e.instance.win.winEnv.ps = async (script, options) => {
      const result = await originalPs(script, options);
      if (script.startsWith('# wc:unitylaunch ')) {
        launches++;
        const metadata = JSON.parse(Buffer.from(script.split(' ')[2].split('\n')[0], 'base64').toString());
        const project = metadata.argv[metadata.argv.indexOf('-projectPath') + 1];
        write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${project}"`, handle: '0', title: '' }] }));
      }
      return result;
    };
    return { e, dir, unityFile, lead, worker, ctx, get launches() { return launches; } };
  } catch (err) { await e.close(); throw err; }
}

async function launchShared(f) {
  const { e, ctx } = f;
  const [a, b] = await Promise.all([win(e, 'lead-token', 'editor'), win(e, 'worker-token', 'start', ['--', 'C:\\Unity.exe', '-projectPath', ctx.copy.windows])]);
  assert.equal(a.body.state, 'starting', JSON.stringify(a));
  assert.equal(b.body.state, 'starting', JSON.stringify(b));
  assert.equal(a.body.pid, b.body.pid); assert.equal(f.launches, 1);
}

async function restartEditor(f) {
  const { e } = f;
  const { WinBridge } = require('../lib/win');
  const originalBridge = e.instance.win;
  const restored = new WinBridge(e.instance, { procRoot: path.join(e.root, 'proc'), etcRoot: path.join(e.root, 'etc'), runRoot: path.join(e.root, 'run'), winEnv: originalBridge.winEnv });
  await restored.startup(); e.instance.win = restored; clearInterval(originalBridge.healthTimer);
  return restored;
}

test('concurrent editor and direct start share one launch', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
  } finally { await e.close(); }
});

test('different copies launch different editors', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
    const secondDir = repo(e.root, 'other-repo');
    write(path.join(secondDir, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
    git(secondDir, 'add', '.'); git(secondDir, 'commit', '-m', 'Unity project');
    await start(e, 'sub-lead', secondDir);
    write(unityFile, JSON.stringify({ processes: [] }));
    const different = await win(e, 'sub-lead-token', 'editor');
    assert.equal(different.body.state, 'starting'); assert.notEqual(different.body.copy, ctx.copy.windows);
    assert.equal(f.launches, 2);
  } finally { await e.close(); }
});

test('stop, sweep and restart preserve the editor', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
    const restored = await restartEditor(f);
    assert.equal(restored.apps.apps.find(item => item.pid === 900).running, true);
    await restored.sweep();
    assert.equal(restored.apps.apps.find(item => item.pid === 900).running, true);
    restored.onStop(e.instance.sessions[lead.name]);
    await restored.stopTasks.get(lead.name).task;
    process.env.FAKE_SESSIONS = process.env.FAKE_SESSIONS.split(/\s+/).filter(name => name !== lead.name).join(' ');
    await restored.sweep();
    assert.equal(restored.apps.apps.find(app => app.pid === 900).running, true);
    assert.equal((await win(e, 'worker-token', 'editor', ['--status'])).body.pid, 900);
  } finally { await e.close(); }
});

test('ten-minute status does not relaunch', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
    const app = e.instance.win.apps.apps.find(item => item.pid === 900);
    app.events.find(event => event.type === 'launch-intent').at = new Date(Date.now() - 601000).toISOString();
    assert.match((await win(e, 'worker-token', 'editor', ['--status'])).body.reason, /seconds/);
    assert.equal(f.launches, 1);
  } finally { await e.close(); }
});

test('close, cancelled save prompt and reuse permit a later explicit close', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
    const app = e.instance.win.apps.apps.find(item => item.pid === 900);
    const processRow = { pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity 2022.3' };
    write(unityFile, JSON.stringify({ processes: [processRow] }));
    const close = await win(e, 'worker-token', 'editor', ['--close']);
    assert.equal(close.body.state, 'open'); assert.match(close.body.reason, /Quit requested/);
    assert.equal(app.running, true);
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'open');
    const stopAll = await win(e, 'worker-token', 'stop');
    assert.match(stopAll.body.editors[0].result, /still open/);
    assert.equal((await win(e, 'worker-token', 'editor', ['--close'])).body.state, 'open');
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 2);
    write(unityFile, JSON.stringify({ fail: true, processes: [processRow] }));
    assert.equal((await win(e, 'worker-token', 'editor', ['--status'])).body.state, 'blocked');
    assert.equal((await win(e, 'worker-token', 'status')).status, 200);
  } finally { await e.close(); }
});

test('unresolved launch intent remains blocked after restart', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile, lead, worker } = f;
  try {
    await launchShared(f);
    const restored = await restartEditor(f);
    const app = restored.apps.apps.find(item => item.pid === 900); app.running = false;
    const intent = { id: require('node:crypto').randomUUID(), kind: 'editor', copyKey: ctx.key, session: worker.name, projectPath: ctx.copy.windows, pid: null, created: null, running: true, events: [] };
    restored.apps.apps.push(intent); restored.apps.save();
    const files = restored.apps.editorFiles(intent);
    write(files.claimed, ''); write(files.launcher, JSON.stringify({ pid: 999, created: '1234' }));
    write(unityFile, JSON.stringify({ processes: [{ pid: 999, parent: 1, created: '1234', commandLine: 'Unity.exe -projectPath C:\\other', handle: '0', title: '' }] }));
    await restartEditor(f);
    const unresolved = await win(e, 'worker-token', 'editor', ['--status']);
    assert.equal(unresolved.body.state, 'blocked'); assert.match(unresolved.body.reason, /unresolved/);
    assert.equal(f.launches, 1);
  } finally { await e.close(); }
});

test('missing window and refused quit are blocked for close and stop', async () => {
  const f = await editorSetup(); const { e, ctx, unityFile } = f;
  try {
    await launchShared(f);
    const app = e.instance.win.apps.apps.find(item => item.pid === 900);
    const row = { pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '0', title: '' };
    for (const [data, reason] of [[{ processes: [row] }, /window is missing/], [{ processes: [{ ...row, handle: '1', title: 'Unity' }], quit: 'refused' }, /refused/]]) {
      write(unityFile, JSON.stringify(data));
      const close = await win(e, 'lead-token', 'editor', ['--close']);
      assert.equal(close.body.state, 'blocked'); assert.match(close.body.reason, reason);
      const stop = await win(e, 'lead-token', 'stop', [app.id]);
      assert.match(stop.body.editors[0].result, /blocked/); assert.match(stop.body.editors[0].result, reason);
    }
  } finally { await e.close(); }
});

test('worker handoff requires a synced copy and launches and closes that copy', async () => {
  const f = await editorSetup(); const { e, lead, worker, unityFile } = f;
  try {
    const workerDir = repo(e.root, 'worker-copy');
    write(path.join(workerDir, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
    git(workerDir, 'add', '.'); git(workerDir, 'commit', '-m', 'Unity project');
    const target = e.instance.sessions[worker.name]; target.worktree = workerDir; target.started_by = lead.name;
    const before = await win(e, 'lead-token', 'editor', ['--for-worker', worker.name]);
    assert.equal(before.status, 409); assert.match(before.body.error, /win sync/);
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    const launched = await win(e, 'lead-token', 'editor', ['--for-worker', worker.name]);
    assert.equal(launched.body.state, 'starting');
    const ctx = await e.instance.win.context(target);
    assert.equal(launched.body.copy, ctx.copy.windows);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity 2022.3' }] }));
    const close = await win(e, 'lead-token', 'editor', ['--for-worker', worker.name, '--close']);
    assert.equal(close.body.state, 'open'); assert.match(close.body.reason, /Quit requested/);
  } finally { await e.close(); }
});

test('relative project path is guarded and launched as an absolute copy path', async () => {
  const f = await editorSetup(); const { e, ctx } = f;
  try {
    const direct = await win(e, 'lead-token', 'start', ['--', 'C:\\Unity.exe', '-projectPath', '.']);
    assert.equal(direct.body.state, 'starting');
    assert.equal((await win(e, 'worker-token', 'editor')).body.pid, direct.body.pid);
    assert.equal(f.launches, 1);
    const launch = JSON.parse(fs.readFileSync(path.join(e.root, 'apps/launch.json'), 'utf8'));
    assert.equal(launch.argv[launch.argv.indexOf('-projectPath') + 1], ctx.copy.windows);
  } finally { await e.close(); }
});

test('editor status polls Unity once', async () => {
  const f = await editorSetup(); const { e } = f;
  try {
    await launchShared(f);
    let scans = 0; const ps = e.instance.win.winEnv.ps;
    e.instance.win.winEnv.ps = async (...args) => { if (args[0].startsWith('# wc:unityscan ')) scans++; return ps(...args); };
    assert.equal((await win(e, 'lead-token', 'editor', ['--status'])).status, 200);
    assert.equal(scans, 1);
  } finally { await e.close(); }
});

test('external editor and batch job are copy scoped and scan errors stay local', async () => {
  const e = await service();
  try {
    const dir = repo(e.root);
    write(path.join(dir, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
    git(dir, 'add', '.'); git(dir, 'commit', '-m', 'Unity project');
    const lead = await start(e, 'lead', dir);
    const ctx = await e.instance.win.context(e.instance.sessions[lead.name]);
    const unityFile = path.join(e.root, 'apps/unity.json');
    const row = { pid: 42, parent: 1, created: '123', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity 2022.3' };
    write(unityFile, JSON.stringify({ processes: [row] }));
    const external = await win(e, 'lead-token', 'editor', ['--status']);
    assert.equal(external.body.state, 'open'); assert.equal(external.body.owned, false); assert.equal(external.body.pid, 42);
    const externalApp = e.instance.win.apps.apps.find(item => item.pid === 42);
    assert.equal(externalApp.events.filter(event => event.type === 'reuse').length, 0);
    await win(e, 'lead-token', 'editor', ['--status']);
    assert.equal(externalApp.events.filter(event => event.type === 'reuse').length, 0);
    const explicitStop = await win(e, 'lead-token', 'stop', [externalApp.id]);
    assert.match(explicitStop.body.editors[0].result, /outside Wheelchair.*hand/);
    const close = await win(e, 'lead-token', 'editor', ['--close']);
    assert.equal(close.body.state, 'blocked'); assert.equal(close.body.owned, false); assert.match(close.body.reason, /outside Wheelchair.*hand/);
    const old = e.instance.win.apps.apps.find(item => item.pid === row.pid && item.running);
    write(unityFile, JSON.stringify({ processes: [{ ...row, created: '456' }] }));
    const reused = await win(e, 'lead-token', 'editor', ['--status']);
    assert.equal(reused.body.state, 'open'); assert.equal(reused.body.owned, false);
    assert.equal(old.running, false);
    assert.equal(e.instance.win.apps.apps.find(item => item.running && item.pid === row.pid).created, '456');
    write(unityFile, JSON.stringify({ processes: [{ ...row, commandLine: row.commandLine + ' -batchmode' }] }));
    const batch = await win(e, 'lead-token', 'editor');
    assert.equal(batch.body.state, 'blocked'); assert.match(batch.body.reason, /batch/);
    assert.equal((await win(e, 'lead-token', 'run', ['--', 'C:\\Unity.exe', '-projectPath', ctx.copy.windows])).status, 400);
    let passed;
    e.instance.win.apps.run = async (_session, args) => { passed = args; return { exit_code: 0 }; };
    const job = await win(e, 'lead-token', 'run', ['--', 'C:\\Unity.exe', '-batchmode', '-projectPath', ctx.copy.windows]);
    assert.equal(job.status, 200); assert.ok(passed.argv.includes('-batchmode'));
    write(unityFile, JSON.stringify({ fail: true, processes: [] }));
    assert.equal((await win(e, 'lead-token', 'editor', ['--status'])).body.state, 'blocked');
    assert.equal((await win(e, 'lead-token', 'windows')).status, 200);
    assert.equal((await win(e, 'lead-token', 'stop')).status, 200);
  } finally { await e.close(); }
});

test('archive retirement keeps an open Unity checkout and archives files saved on exit', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'retirement-worker');
    git(dir, 'worktree', 'add', '-b', 'retirement-worker', checkout);
    const session = e.instance.sessions[worker.name];
    session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    const opened = await win(e, 'worker-token', 'editor');
    assert.equal(opened.body.state, 'starting', JSON.stringify(opened));
    const ctx = await e.instance.win.context(session);
    const app = e.instance.win.apps.apps.find(item => item.copyKey === ctx.key && item.kind === 'editor');
    const row = { pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' };
    write(unityFile, JSON.stringify({ processes: [row] }));
    const first = await e.instance.teardownWorktrees([session]);
    assert.equal(first.kept.length, 1); assert.match(first.kept[0].reason, /save prompt/);
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    const second = await e.instance.teardownWorktrees([session]);
    assert.equal(second.kept.length, 1);
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 1);
    write(path.join(ctx.copy.linux, 'saved-on-exit.txt'), 'saved\n');
    write(unityFile, JSON.stringify({ processes: [] }));
    const third = await e.instance.teardownWorktrees([session]);
    assert.equal(third.removed.length, 1, JSON.stringify(third));
    assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), false);
    assert.equal(git(dir, 'show', 'retirement-worker:saved-on-exit.txt'), 'saved');
  } finally { await e.close(); }
});

test('retirement refuses new launches while active and releases the refusal when kept', async () => {
  const f = await editorSetup(); const { e, worker } = f;
  try {
    await win(e, 'worker-token', 'sync');
    const session = e.instance.sessions[worker.name];
    let release, entered;
    const enteredGate = new Promise(resolve => { entered = resolve; });
    const hold = new Promise(resolve => { release = resolve; });
    const operation = e.instance.win.retire(session, { kind: 'other', destroy: async () => { entered(); await hold; return { gone: false, reason: 'test retention' }; } });
    await enteredGate;
    assert.equal((await win(e, 'worker-token', 'sync')).status, 409);
    let launched = false;
    const preparing = e.instance.win.beforeLaunch(session).then(() => { launched = true; });
    await Promise.resolve(); assert.equal(launched, false);
    let secondRan = false;
    const second = e.instance.win.retire(session, { kind: 'other', destroy: async () => { secondRan = true; return { gone: false, reason: 'second retention' }; } });
    assert.equal(secondRan, false);
    release(); assert.equal((await operation).kept, true);
    assert.equal((await second).kept, true); assert.equal(secondRan, true);
    await preparing; assert.equal(launched, true);
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
  } finally { await e.close(); }
});

test('stopped verifier retries a save prompt once and retires after Unity exits', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'retirement-verifier');
    git(dir, 'worktree', 'add', '-b', 'retirement-verifier', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    const app = e.instance.win.apps.apps.find(item => item.copyKey === ctx.key && item.kind === 'editor');
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    session.role = 'verifier'; session.status = 'stopped';
    assert.equal(await e.instance.removeVerifierCheckout(session), false);
    await e.instance.win.sweep(); await e.instance.win.sweep();
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 1);
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    write(unityFile, JSON.stringify({ processes: [] }));
    await e.instance.win.sweep();
    assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), false);
  } finally { await e.close(); }
});

test('an external Unity editor blocks verifier cleanup without a quit request', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'external-verifier');
    git(dir, 'worktree', 'add', '-b', 'external-verifier', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 901, parent: 1, created: '133000000000000002', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    session.role = 'verifier'; session.status = 'stopped';
    assert.equal(await e.instance.removeVerifierCheckout(session), false);
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    assert.equal(e.instance.win.apps.apps.filter(app => app.events?.some(event => event.type === 'quit-request')).length, 0);
    assert.match(require('../lib/win-sync').readState(e.state, ctx.key).retire.reason, /external/);
  } finally { await e.close(); }
});

test('non-Unity verifier removal does not scan for Unity', async () => {
  const e = await service(); try {
    const dir = repo(e.root), checkout = path.join(e.root, 'plain-verifier');
    git(dir, 'worktree', 'add', '-b', 'plain-verifier', checkout);
    const worker = await start(e, 'worker', checkout);
    const session = e.instance.sessions[worker.name]; session.created_worktree = true;
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    let scans = 0; const ps = e.instance.win.winEnv.ps.bind(e.instance.win.winEnv);
    e.instance.win.winEnv.ps = async (...args) => { if (args[0].startsWith('# wc:unityscan ')) scans++; return ps(...args); };
    session.role = 'verifier'; session.status = 'stopped';
    assert.equal(await e.instance.removeVerifierCheckout(session), true);
    assert.equal(scans, 0);
  } finally { await e.close(); }
});

test('planning cleanup retains its record until a stopped editor exits', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'planning-checkout');
    git(dir, 'worktree', 'add', '--detach', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    const planning = require('../lib/planning');
    await planning.writeRecord(e.state, { name: session.name, thread_id: session.thread_id, root: checkout, members: [{ repo: dir, worktree: checkout }] });
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    session.role = 'sub-lead'; session.purpose = 'planning'; session.status = 'stopped';
    assert.equal(await e.instance.removePlanningCheckout(session.name), false);
    assert.ok(await planning.readRecord(e.state, session.name)); assert.ok(fs.existsSync(ctx.copy.linux));
    await e.instance.win.sweep();
    assert.ok(fs.existsSync(checkout));
    write(unityFile, JSON.stringify({ processes: [] }));
    await e.instance.win.sweep();
    assert.equal(await planning.readRecord(e.state, session.name), null);
    assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), false);
  } finally { await e.close(); }
});

test('worker removal waits for the editor and retries after exit', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'merge-worker');
    git(dir, 'worktree', 'add', '-b', 'merge-worker', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    session.status = 'stopped';
    const caller = { role: 'sub-lead', thread_id: session.thread_id };
    await assert.rejects(e.instance.removeWorkerWorktree(caller, session.name, dir), /save prompt/);
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    write(unityFile, JSON.stringify({ processes: [] }));
    assert.equal((await e.instance.removeWorkerWorktree(caller, session.name, dir)).ok, true);
    assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), false);
  } finally { await e.close(); }
});

test('legacy archive reports a save prompt and archives the final Windows save on retry', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'legacy-archive-worker');
    git(dir, 'worktree', 'add', '-b', 'legacy-archive-worker', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    let first;
    for (let i = 0; i < 5; i++) {
      first = await e.instance.archive(session.thread_id);
      await Promise.all([...e.instance.win.stopTasks.values()].map(item => item.task));
      if (!first.pending) break;
    }
    assert.equal(first.pending, undefined, JSON.stringify(first));
    assert.match(first.kept.find(item => item.worktree === checkout)?.reason || '', /save prompt/);
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    write(path.join(ctx.copy.linux, 'legacy-saved.txt'), 'saved\n');
    write(unityFile, JSON.stringify({ processes: [] }));
    const next = await e.instance.archive(session.thread_id);
    assert.ok(next.removed.includes(checkout), JSON.stringify(next));
    assert.equal(fs.existsSync(ctx.copy.linux), false);
    assert.equal(git(dir, 'show', 'legacy-archive-worker:legacy-saved.txt'), 'saved');
  } finally { await e.close(); }
});

test('confirmed archive reports a Unity save prompt and includes the final save on retry', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'confirmed-archive-worker');
    git(dir, 'worktree', 'add', '-b', 'confirmed-archive-worker', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    const confirm = step => api(e, '/v1/archive-confirmed', { thread_id: session.thread_id, operation_id: 'op-1', incarnation: 'inc-1', step }, 'correct-secret', true);
    let stopped;
    for (let i = 0; i < 5; i++) {
      stopped = await confirm('stop');
      await Promise.all([...e.instance.win.stopTasks.values()].map(item => item.task));
      if (stopped.body.stopped) break;
    }
    assert.equal(stopped.body.stopped, true, JSON.stringify(stopped));
    const kept = await confirm('preserve');
    assert.ok(kept.body.attention.some(item => item.code === 'unity_open' && /save prompt/.test(item.message)), JSON.stringify(kept.body));
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    write(path.join(ctx.copy.linux, 'confirmed-saved.txt'), 'saved\n');
    write(unityFile, JSON.stringify({ processes: [] }));
    const done = await confirm('preserve');
    assert.equal(done.body.complete, true, JSON.stringify(done.body));
    assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), false);
    assert.equal(git(dir, 'show', 'confirmed-archive-worker:confirmed-saved.txt'), 'saved');
  } finally { await e.close(); }
});

test('confirmed archive keeps a hand-opened Godot copy and reports Godot attention', async () => {
  const f = await editorSetup(); const { e, dir, worker } = f;
  try {
    const checkout = path.join(e.root, 'confirmed-godot-worker');
    git(dir, 'worktree', 'add', '-b', 'confirmed-godot-worker', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    session.editor_tools = ['godot'];
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    const ctx = await e.instance.win.context(session);
    e.instance.win.register(ctx, session);
    const row = { name: 'Godot.exe', pid: 901, parent: 1, created: '133000000000000002', commandLine: `Godot.exe --editor --path "${ctx.copy.windows}"`, handle: '1', title: 'Game - Godot Engine' };
    write(path.join(e.root, 'apps/godot.json'), JSON.stringify({ processes: [row] }));
    const confirm = step => api(e, '/v1/archive-confirmed', { thread_id: session.thread_id, operation_id: 'op-1', incarnation: 'inc-1', step }, 'correct-secret', true);
    let stopped;
    for (let i = 0; i < 5; i++) {
      stopped = await confirm('stop');
      await Promise.all([...e.instance.win.stopTasks.values()].map(item => item.task));
      if (stopped.body.stopped) break;
    }
    assert.equal(stopped.body.stopped, true, JSON.stringify(stopped));
    const kept = await confirm('preserve');
    assert.ok(kept.body.attention.some(item => item.code === 'godot_open' && /external Godot/.test(item.message)), JSON.stringify(kept.body));
    assert.ok(fs.existsSync(checkout)); assert.ok(fs.existsSync(ctx.copy.linux));
    assert.equal(e.instance.win.apps.apps.filter(a => a.copyKey === ctx.key && a.kind === 'editor').length, 0);
  } finally { await e.close(); }
});

test('a persisted editor record without an engine is restored as Unity', async () => {
  const f = await editorSetup(); const { e, ctx } = f;
  try {
    assert.equal((await win(e, 'lead-token', 'editor')).body.state, 'starting');
    const app = e.instance.win.apps.apps.find(a => a.kind === 'editor' && a.copyKey === ctx.key);
    assert.equal(app.engine, undefined);
    e.instance.win.apps.save();
    await restartEditor(f);
    const status = await win(e, 'lead-token', 'editor', ['--status']);
    assert.equal(status.body.state, 'starting', JSON.stringify(status.body));
    assert.equal(status.body.pid, app.pid); assert.match(status.body.reason, /Unity/);
  } finally { await e.close(); }
});


test('comparison verifier retry retires only the copy while evidence is held', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const checkout = path.join(e.root, 'comparison-verifier');
    git(dir, 'worktree', 'add', '-b', 'comparison-verifier', checkout);
    const session = e.instance.sessions[worker.name]; session.worktree = checkout; session.created_worktree = true;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    session.role = 'verifier'; session.status = 'stopped'; session.comparison_build = { mode: 'comparison' };
    await e.instance.win.retire(session, { kind: 'verifier', destroy: async () => ({ gone: true }) });
    assert.ok(require('../lib/win-sync').readState(e.state, ctx.key).retire);
    write(unityFile, JSON.stringify({ processes: [] }));
    await e.instance.win.sweep();
    assert.ok(fs.existsSync(checkout)); assert.equal(fs.existsSync(ctx.copy.linux), false);
    assert.notEqual(session.worktree_removed, true);
  } finally { await e.close(); }
});

test('legacy archive reports a retained editor on a checkout it did not create', async () => {
  const f = await editorSetup(); const { e, dir, unityFile, worker } = f;
  try {
    const session = e.instance.sessions[worker.name]; session.created_worktree = false;
    e.instance.win.retireTimeoutMs = 5;
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    let result;
    for (let i = 0; i < 5; i++) {
      result = await e.instance.archive(session.thread_id);
      await Promise.all([...e.instance.win.stopTasks.values()].map(item => item.task));
      if (!result.pending) break;
    }
    assert.equal(result.pending, undefined, JSON.stringify(result));
    assert.match(result.kept.find(item => item.worktree === dir)?.reason || '', /save prompt/);
    assert.ok(fs.existsSync(dir)); assert.ok(fs.existsSync(ctx.copy.linux));
    assert.ok(e.instance.sessions[session.name]?.archived_pending);
  } finally { await e.close(); }
});

test('worker checkout removal records success when copy deletion is refused or throws', async () => {
  for (const throws of [false, true]) {
    const e = await service(); try {
      const dir = repo(e.root), checkout = path.join(e.root, 'remove-worker');
      git(dir, 'worktree', 'add', '-b', 'remove-worker', checkout);
      const worker = await start(e, 'worker', checkout);
      const session = e.instance.sessions[worker.name]; session.created_worktree = true;
      assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
      session.status = 'stopped';
      const ctx = await e.instance.win.context(session);
      e.instance.win.remove = async () => { if (throws) throw new Error('copy deletion failed'); return { reason: 'copy deletion refused' }; };
      const result = await e.instance.removeWorkerWorktree({ role: 'sub-lead', thread_id: session.thread_id }, session.name, dir);
      assert.equal(result.ok, true); assert.equal(session.worktree_removed, true);
      assert.equal(fs.existsSync(checkout), false); assert.equal(fs.existsSync(ctx.copy.linux), true);
    } finally { await e.close(); }
  }
});


async function mergeSetup() {
  const f = await editorSetup();
  const { e, dir, worker } = f;
  const checkout = path.join(e.root, 'prepare-worker');
  git(dir, 'worktree', 'add', '-b', 'prepare-worker', checkout);
  const session = e.instance.sessions[worker.name];
  session.worktree = checkout; session.created_worktree = true;
  const caller = { role: 'sub-lead', thread_id: session.thread_id, worktree: dir };
  write(path.join(checkout, 'worker-file'), 'first\n');
  git(checkout, 'add', '.'); git(checkout, 'commit', '-m', 'worker');
  return { ...f, checkout, session, caller, merge: args => e.instance.git(caller, { operation: 'merge', args }) };
}

test('sandboxed preparation requires owner close and reconciles saved edits', async () => {
  const f = await mergeSetup(); const { e, dir, unityFile, worker, checkout, session, merge } = f;
  try {
    git(dir, 'config', 'user.name', 'Test'); git(dir, 'config', 'user.email', 'test@example.com');
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    session.cli = 'codex'; session.codex_mode = 'sandboxed'; session.started_by = f.lead.name;
    const restricted = await win(e, 'worker-token', 'editor', ['--prepare-merge']);
    assert.equal(restricted.body.state, 'needs-owner-close', JSON.stringify(restricted.body));
    assert.equal(e.instance.win.apps.apps.find(app => app.copyKey === ctx.key && app.kind === 'editor').events.filter(event => event.type === 'quit-request').length, 0);
    const close = await win(e, 'lead-token', 'editor', ['--for-worker', worker.name, '--close']);
    assert.equal(close.status, 200);
    write(unityFile, JSON.stringify({ processes: [] }));
    await assert.rejects(merge(['prepare-worker']), /send this back/i);
    write(path.join(ctx.copy.linux, 'saved-file'), 'saved on Windows\n');
    let ready = (await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body;
    assert.equal(ready.state, 'dirty'); assert.ok(ready.paths.includes('saved-file'));
    git(checkout, 'add', '.'); git(checkout, 'commit', '-m', 'saved');
    ready = (await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body;
    assert.equal(ready.state, 'ready'); assert.equal(ready.head, git(checkout, 'rev-parse', 'HEAD'));
    assert.equal((await merge(['--no-edit', 'prepare-worker'])).ok, true);
    assert.equal(fs.readFileSync(path.join(dir, 'saved-file'), 'utf8'), 'saved on Windows\n');
  } finally { await e.close(); }
});

test('sync, relaunch and new commits invalidate merge readiness', async () => {
  const f = await mergeSetup(); const { e, dir, checkout, session, unityFile, merge } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    write(unityFile, JSON.stringify({ processes: [] }));
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    write(path.join(ctx.copy.linux, 'later-file'), 'later\n');
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    await assert.rejects(merge(['prepare-worker']), /send this back/i);
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'dirty');
    git(checkout, 'add', '.'); git(checkout, 'commit', '-m', 'later sync');
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    session.cli = 'claude';
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    await assert.rejects(merge(['prepare-worker']), /send this back/i);
    write(unityFile, JSON.stringify({ processes: [] }));
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    write(path.join(checkout, 'another'), 'new\n'); git(checkout, 'add', '.'); git(checkout, 'commit', '-m', 'new tip');
    await assert.rejects(merge([git(checkout, 'rev-parse', 'HEAD')]), /send this back/i);
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    assert.equal((await merge(['--no-edit', git(checkout, 'rev-parse', 'HEAD'), git(dir, 'branch', '--show-current')])).ok, true);
  } finally { await e.close(); }
});


test('replacement worker can prepare its inherited checkout, but a shared lead checkout cannot', async () => {
  const f = await mergeSetup(); const { e, dir, worker, session, checkout, merge, unityFile } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    write(unityFile, JSON.stringify({ processes: [] }));
    const replacement = { ...session, name: 'replacement', created_worktree: false };
    e.instance.sessions.replacement = replacement;
    const ctx = await e.instance.win.context(replacement);
    assert.equal((await e.instance.win.prepareMerge(replacement, ctx)).state, 'ready');
    const shared = { ...replacement, worktree: dir };
    await assert.rejects(e.instance.win.prepareMerge(shared, await e.instance.win.context(shared)), { status: 403 });
    assert.equal(session.created_worktree, true); assert.equal(replacement.created_worktree, false);
    assert.equal((await merge(['--no-edit', 'prepare-worker'])).ok, true);
  } finally { await e.close(); }
});

test('refusing an older worker commit preserves readiness for its tip', async () => {
  const f = await mergeSetup(); const { e, checkout, unityFile, merge } = f;
  try {
    const older = git(checkout, 'rev-parse', 'HEAD');
    write(path.join(checkout, 'second'), 'second'); git(checkout, 'add', '.'); git(checkout, 'commit', '-m', 'second');
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    write(unityFile, JSON.stringify({ processes: [] }));
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    await assert.rejects(merge([older]), /send this back/i);
    assert.equal((await merge(['--no-edit', 'prepare-worker'])).ok, true);
  } finally { await e.close(); }
});

test('preparation retries a cancelled save prompt and external editors are never asked to quit', async () => {
  const f = await mergeSetup(); const { e, session, unityFile } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(session);
    const app = e.instance.win.apps.apps.find(item => item.copyKey === ctx.key && item.kind === 'editor');
    write(unityFile, JSON.stringify({ processes: [{ pid: 900, parent: 1, created: '133000000000000001', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    e.instance.win.retireTimeoutMs = 10;
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'blocked');
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'blocked');
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 2);
    app.running = false;
    write(unityFile, JSON.stringify({ processes: [{ pid: 901, parent: 1, created: '133000000000000002', commandLine: `Unity.exe -projectPath "${ctx.copy.windows}"`, handle: '1', title: 'Unity' }] }));
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'blocked');
    assert.equal(e.instance.win.apps.apps.flatMap(item => item.events || []).filter(event => event.type === 'quit-request').length, 2);
  } finally { await e.close(); }
});

test('unrelated refs and foreign Unity workers do not gate merges or scan Unity', async () => {
  const f = await mergeSetup(); const { e, dir, session, unityFile, merge } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    write(unityFile, JSON.stringify({ processes: [] }));
    const unrelated = path.join(e.root, 'unrelated');
    git(dir, 'worktree', 'add', '-b', 'unrelated', unrelated);
    write(path.join(unrelated, 'unrelated-file'), 'other'); git(unrelated, 'add', '.'); git(unrelated, 'commit', '-m', 'unrelated');
    const original = e.instance.win.winEnv.ps;
    e.instance.win.winEnv.ps = async (...args) => { if (args[0].startsWith('# wc:unityscan ')) throw Error('unexpected Unity scan'); return original(...args); };
    assert.equal((await merge(['--no-edit', 'unrelated'])).ok, true);
    session.thread_id = 'other';
    assert.equal((await merge(['--no-edit', 'prepare-worker'])).ok, true);
    assert.equal((await merge(['--abort'])).ok, false);
  } finally { await e.close(); }
});

test('a non-Unity worker merge does not scan Unity', async () => {
  const f = await mergeSetup(); const { e, merge } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'sync')).status, 200);
    e.instance.win.winEnv.ps = async () => { throw Error('unexpected Unity scan'); };
    assert.equal((await merge(['--no-edit', 'prepare-worker'])).ok, true);
  } finally { await e.close(); }
});

test('native merge-worker requires Unity readiness and merges after preparation', async () => {
  const f = await mergeSetup(); const { e, dir, checkout, session, caller, unityFile } = f;
  try {
    const { integrate } = require('../lib/native/integration');
    const { binding } = require('../lib/native/build');
    const { promisify } = require('node:util');
    const execFile = promisify(require('node:child_process').execFile);
    const run = async (cmd, args, options) => execFile(cmd, args, options).then(r => ({ ok: true, ...r }), err => ({ ok: false, stdout: err.stdout || '', stderr: err.stderr || '' }));
    const build = { mode: 'comparison', run_id: 'build', approval_id: 'approved' };
    Object.assign(caller, { name: 'native-parent', session_instance: 'parent', comparison_instance: 'fixture', status: 'ready', comparison_launch: 'started', comparison_build: build, native_merge_branch: true, branch: git(dir, 'branch', '--show-current') });
    Object.assign(session, { session_instance: 'child', started_by: caller.name, started_by_instance: caller.session_instance, comparison_launch: 'started', comparison_build: build, comparison_report: { task: 'task', acceptance_id: 'accepted' }, attempt_id: 'attempt', native_merge_branch: true, branch: 'prepare-worker' });
    const sha = git(checkout, 'rev-parse', 'HEAD');
    const scope = { thread_id: session.thread_id, local_run_id: build.run_id, reporter: session.name, attempt: session.attempt_id, started_by: caller.name, reporter_instance: session.session_instance, started_by_instance: caller.session_instance, build, task: 'task', acceptance_id: 'accepted', revision: sha };
    const owner = { launch: caller.name, buildBinding: binding(caller) };
    const svc = { ...e.instance, win: e.instance.win, sessions: { [caller.name]: caller, [session.name]: session }, options: { nativePilotBuildMerges: true, nativePilotBuilds: true, nativePilotWorkerWrites: true }, archiveFenced: () => false,
      nativeOwners: { owners: new Map([[caller.name, owner], [session.name, { launch: session.name }]]), matches: (o, s) => o?.launch === s.name, inspect: async () => ({ process: 'running', buildBinding: owner.buildBinding }) },
      comparison: { journal: { status: async () => ({ reports: [{ kind: 'worker', scope, result_id: 'result', delivery_id: 'result' }] }) } } };
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    write(unityFile, JSON.stringify({ processes: [] }));
    const request = { operation: 'merge-worker', name: session.name, commit: sha };
    await assert.rejects(integrate(svc, caller, request, run, () => ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']), /send this back/i);
    assert.equal((await win(e, 'worker-token', 'editor', ['--prepare-merge'])).body.state, 'ready');
    assert.equal((await integrate(svc, caller, request, run, () => ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'])).ok, true);
  } finally { await e.close(); }
});

async function godotServiceSetup({ tool = 'mcp', nested = false } = {}) {
  const e = await service();
  try {
    const dir = repo(e.root);
    write(path.join(dir, nested ? 'game/project.godot' : 'project.godot'), 'config/features=PackedStringArray("4.8")\n');
    write(path.join(dir, '.gitignore'), '.godot/\n');
    if (tool === 'mcp') write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { godot: { command: e.exe, args: ['godot-ai', 'attach'] } } }));
    if (tool === 'folder') write(path.join(dir, '.wheelchair/tools/godot/tool.json'), JSON.stringify({ name: 'godot', description: 'Godot', kind: 'server', start: [e.exe, 'godot-ai', 'attach'] }));
    git(dir, 'add', '.'); git(dir, 'commit', '-m', 'Godot project');
    const godotFile = path.join(e.root, 'apps/godot.json');
    const candidate = (p, version = '4.8.stable.official') => ({ path: p, productName: 'Godot Engine', productVersion: version, fileVersion: version.slice(0, 3), build: 0 });
    const saved = 'C:\\saved\\Godot.exe', automatic = 'C:\\auto\\Godot.exe';
    let candidates = [candidate(automatic), candidate(saved)];
    // The fake answers identity and quit requests from unity.json, whichever engine asks.
    const update = processes => {
      write(godotFile, JSON.stringify({ processes, candidates }));
      write(path.join(e.root, 'apps/unity.json'), JSON.stringify({ processes }));
    };
    update([]);
    const original = e.instance.win.winEnv.ps.bind(e.instance.win.winEnv);
    let scans = [];
    e.instance.win.winEnv.ps = async (script, options) => {
      const op = script.match(/^# wc:(\w+)/)?.[1]; scans.push(op);
      const result = await original(script, options);
      if (op === 'unitylaunch') {
        const args = JSON.parse(Buffer.from(script.split(' ')[2].split('\n')[0], 'base64').toString());
        const project = args.argv[args.argv.indexOf('--path') + 1];
        update([{ name: 'Godot.exe', pid: 900, parent: 1, created: '133000000000000001', commandLine: `Godot.exe --editor --path "${project}"`, handle: '1', title: 'Game - Godot Engine' }]);
      }
      return result;
    };
    const session = await start(e, 'worker', dir);
    return { e, dir, session, godotFile, candidate, saved, automatic, update, scans, setCandidates(rows) { candidates = rows; update([]); } };
  } catch (err) { await e.close(); throw err; }
}

test('folder Godot tool selects the editor through the service', async () => {
  const f = await godotServiceSetup({ tool: 'folder' });
  try {
    assert.deepEqual(f.session.editor_tools, ['godot']);
    const opened = await win(f.e, 'worker-token', 'editor');
    assert.equal(opened.body.state, 'starting', JSON.stringify(opened.body));
    assert.equal(opened.body.program, f.automatic);
  } finally { await f.e.close(); }
});

test('Godot location route drives editor selection, clear and changed builds', async () => {
  const f = await godotServiceSetup(); const { e, dir, saved, automatic, candidate, update } = f;
  try {
    const location = (action, value) => api(e, '/v1/project-tools/godot-location', { path: dir, action, ...(value ? { location: value } : {}) }, 'correct-secret', true);
    assert.equal((await location('save', saved)).body.saved.path, saved);
    const open = async expected => {
      const result = await win(e, 'worker-token', 'editor');
      assert.equal(result.body.state, 'starting', JSON.stringify(result.body)); assert.equal(result.body.program, expected);
      update([]); await win(e, 'worker-token', 'editor', ['--status']);
    };
    await open(saved);
    assert.equal((await location('clear')).body.saved, null); await open(automatic);
    await location('save', saved);
    write(path.join(dir, 'project.godot'), 'config/features=PackedStringArray("4.8", "C#")\n');
    f.setCandidates([candidate(saved), candidate(automatic, '4.8.stable.mono.official')]); await open(automatic);
    write(path.join(dir, 'project.godot'), 'config/features=PackedStringArray("4.8")\n');
    f.setCandidates([candidate(saved, '4.9.stable.official'), candidate(automatic)]); await open(automatic);
  } finally { await e.close(); }
});

test('nested project start is managed and survives session stop', async () => {
  const f = await godotServiceSetup({ nested: true }); const { e, session } = f;
  try {
    const ctx = await e.instance.win.context(e.instance.sessions[session.name]);
    const result = await win(e, 'worker-token', 'start', ['--', 'Godot.exe', 'game\\project.godot']);
    assert.equal(result.body.state, 'starting', JSON.stringify(result.body));
    const app = e.instance.win.apps.apps.find(a => a.copyKey === ctx.key && a.kind === 'editor');
    assert.equal(app.engine, 'godot');
    await e.instance.stop(session.name); await e.instance.win.stopTasks.get(session.name)?.task;
    assert.equal(app.running, true);
  } finally { await e.close(); }
});

test('Godot without its tool stays ordinary through service lifecycle', async () => {
  const f = await godotServiceSetup({ tool: null }); const { e, session, scans } = f;
  try {
    const prompt = fs.readFileSync(path.join(e.state, 'prompts', `${session.name}.md`), 'utf8');
    assert.doesNotMatch(prompt, /Godot: |session_manage|editor --status/);
    await win(e, 'worker-token', 'editor', ['--status']);
    const started = await win(e, 'worker-token', 'start', ['--', 'Godot.exe', '{}']);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    e.instance.sessions[session.name].created_worktree = true;
    const prepared = await win(e, 'worker-token', 'editor', ['--prepare-merge']);
    assert.equal(prepared.body.state, 'ready', JSON.stringify(prepared.body));
    await e.instance.stop(session.name); await e.instance.win.stopTasks.get(session.name)?.task;
    const ctx = await e.instance.win.context(e.instance.sessions[session.name]);
    const retired = await e.instance.win.retire(e.instance.sessions[session.name], { kind: 'verifier', destroy: async () => ({ gone: true }) });
    assert.equal(retired.kept, false); assert.equal(fs.existsSync(ctx.copy.linux), false); assert.deepEqual(scans.filter(op => op === 'godotscan' || op === 'godotfind'), []);
  } finally { await e.close(); }
});

test('removing the tool and launching another session keeps Godot lifecycle ownership', async () => {
  const f = await godotServiceSetup(); const { e, dir, session } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    fs.unlinkSync(path.join(dir, '.mcp.json'));
    const next = await start(e, 'lead', dir);
    assert.deepEqual(next.editor_tools, []);
    const status = await win(e, 'lead-token', 'editor', ['--status']);
    assert.equal(status.body.pid, 900); assert.equal(status.body.owned, true);
    const close = await win(e, 'lead-token', 'editor', ['--close']);
    assert.match(close.body.reason, /Quit requested/);
    const kept = await e.instance.win.retire(e.instance.sessions[session.name], { kind: 'verifier', destroy: async () => ({ gone: true }) });
    assert.equal(kept.kept, true); assert.equal(kept.engine, 'godot');
    assert.match(kept.reason, /Godot is still open/);
  } finally { await e.close(); }
});

test('retirement waits for the Godot game before requesting editor close', async () => {
  const f = await godotServiceSetup(); const { e, session, update } = f;
  try {
    assert.equal((await win(e, 'worker-token', 'editor')).body.state, 'starting');
    const ctx = await e.instance.win.context(e.instance.sessions[session.name]);
    const editor = { name: 'Godot.exe', pid: 900, parent: 1, created: '133000000000000001', commandLine: `Godot.exe --editor --path "${ctx.copy.windows}"`, handle: '1', title: 'Game - Godot Engine' };
    const game = { name: 'Godot.exe', pid: 901, parent: 900, created: '133000000000000002', commandLine: `Godot.exe --path "${ctx.copy.windows}" --editor-pid 900`, handle: '0', title: '' };
    update([editor, game]);
    const app = e.instance.win.apps.apps.find(a => a.copyKey === ctx.key && a.kind === 'editor');
    const retire = () => e.instance.win.retire(e.instance.sessions[session.name], { kind: 'verifier', destroy: async () => ({ gone: true }) });
    const kept = await retire(); assert.equal(kept.kept, true); assert.match(kept.reason, /game is still running/);
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 0); assert.ok(fs.existsSync(ctx.copy.linux));
    update([editor]);
    const ps = e.instance.win.winEnv.ps;
    e.instance.win.winEnv.ps = async (...args) => { const result = await ps(...args); if (args[0].startsWith('# wc:unityquit ')) update([]); return result; };
    e.instance.win.retireTimeoutMs = 20;
    assert.equal((await retire()).kept, false);
    assert.equal(app.events.filter(event => event.type === 'quit-request').length, 1); assert.equal(fs.existsSync(ctx.copy.linux), false);
  } finally { await e.close(); }
});

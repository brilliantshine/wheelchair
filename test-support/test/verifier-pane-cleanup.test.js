'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { makeTemp, trackChild } = require('../run-dir');
const ownership = require('../process-ownership');
const { MachineService } = require('../../machine/service');

const repoRoot = path.resolve(__dirname, '../..');
const supervisedRunPath = path.join(repoRoot, 'test-support', 'supervised-run.js');
const hubHeader = { 'x-wheelchair-machine-secret': 'verifier-pane-secret' };
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', ...options });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

async function until(fn, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  assert.fail(message);
}

async function api(base, method, endpoint, body, headers = {}) {
  const response = await fetch(`${base}${endpoint}`, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('stopping a verifier pane via MachineService Stop cleans up TERM-resistant detached fixture after checkout removal', async t => {
  const whichTmux = spawnSync('which', ['tmux'], { encoding: 'utf8' });
  assert.equal(whichTmux.status, 0, 'tmux must be available for verifier-pane-cleanup test');
  const realTmux = whichTmux.stdout.trim();

  const root = await makeTemp('verifier-pane-cleanup-');
  const bin = path.join(root, 'bin');
  const stateDir = path.join(root, 'state');
  const secretFile = path.join(root, 'secret');
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const socketBase = `/tmp/wc-pane-test-${uid ?? 'u'}`;
  await fsp.mkdir(socketBase, { recursive: true, mode: 0o700 });
  const baseStat = await fsp.lstat(socketBase);
  assert.ok(baseStat.isDirectory() && !baseStat.isSymbolicLink(), `socket base ${socketBase} must be a real directory`);
  if (uid !== null) {
    assert.equal(baseStat.uid, uid, `socket base ${socketBase} must be owned by uid ${uid}`);
  }
  if ((baseStat.mode & 0o777) !== 0o700) {
    await fsp.chmod(socketBase, 0o700);
  }
  const socketDir = await makeTemp('vp-', socketBase);
  const tmuxSocket = path.join(socketDir, 'tmux.sock');
  const privateSessionBus = `unix:path=${path.join(socketDir, 'disabled-session-bus')}`;
  const privateSystemBus = `unix:path=${path.join(socketDir, 'disabled-system-bus')}`;
  const pidFile = path.join(root, 'detached.json');
  const readyFile = path.join(root, 'fixture.ready');
  const fixtureScript = path.join(root, 'fixture.js');

  await fsp.mkdir(bin, { recursive: true });
  await fsp.writeFile(secretFile, 'verifier-pane-secret\n', { mode: 0o600 });

  // Fixture script launched under supervised-run inside the verifier tmux pane.
  // It spawns a detached child that ignores SIGTERM so the watchdog stays in
  // its bounded shutdown grace while Stop removes the verifier worktree.
  await fsp.writeFile(fixtureScript, `'use strict';
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const ownership = require(${JSON.stringify(path.join(repoRoot, 'test-support', 'process-ownership.js'))});
const [pidFile, readyFile] = process.argv.slice(2);
const child = spawn(process.execPath, [
  '-e',
  'const fs = require("node:fs"); process.on("SIGTERM", () => {}); fs.writeFileSync(process.argv[1] + ".alive", String(process.pid)); setInterval(() => {}, 1000);',
  pidFile,
], { detached: true, stdio: 'ignore' });
child.unref();
const waitPid = setInterval(() => {
  if (fs.existsSync(pidFile + '.alive')) {
    clearInterval(waitPid);
    const identity = ownership.captureIdentity(child.pid, { group: true });
    fs.writeFileSync(pidFile, JSON.stringify(identity));
    fs.writeFileSync(readyFile, 'ready\\n');
  }
}, 20);
setInterval(() => {}, 1000);
`);

  const writeExe = async (name, content) => {
    const file = path.join(bin, name);
    await fsp.writeFile(file, content, { mode: 0o755 });
  };

  // Explicit tmux isolation shim using a dedicated test socket and unreachable private D-Bus
  // addresses so nothing touches the user's tmux server or host D-Bus.
  await writeExe('tmux', `#!/bin/sh\nexec env DBUS_SESSION_BUS_ADDRESS=${JSON.stringify(privateSessionBus)} DBUS_SYSTEM_BUS_ADDRESS=${JSON.stringify(privateSystemBus)} ${JSON.stringify(realTmux)} -S ${JSON.stringify(tmuxSocket)} "$@"\n`);
  // Fake systemd-run / systemctl so MachineService uses isolated tmux directly without touching systemd --user.
  await writeExe('systemd-run', '#!/bin/sh\nexit 1\n');
  await writeExe('systemctl', '#!/bin/sh\nexit 0\n');
  await writeExe('claude', '#!/bin/sh\nif [ "${1:-}" = "--version" ]; then echo claude-test; exit 0; fi\nexec sleep 60\n');
  await writeExe('codex', `#!/bin/sh
if [ "\${1:-}" = "--version" ]; then
  echo codex-test
  exit 0
fi
exec ${JSON.stringify(process.execPath)} ${JSON.stringify(supervisedRunPath)} --timeout-ms 120000 --label verifier-pane-fixture -- ${JSON.stringify(process.execPath)} ${JSON.stringify(fixtureScript)} ${JSON.stringify(pidFile)} ${JSON.stringify(readyFile)}
`);

  // Create bare origin + local project repo.
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'project');
  git(['init', '--bare', '--initial-branch=main', origin]);
  git(['clone', origin, repo]);
  git(['-C', repo, 'config', 'user.name', 'Verifier Pane Test']);
  git(['-C', repo, 'config', 'user.email', 'verifier-pane@example.test']);
  await fsp.writeFile(path.join(repo, 'README.md'), 'base\n');
  git(['-C', repo, 'add', 'README.md']);
  git(['-C', repo, 'commit', '-m', 'base']);
  git(['-C', repo, 'push', '-u', 'origin', 'main']);

  // Start an unrelated process outside the verifier pane to prove it survives Stop.
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  trackChild(unrelated, { group: true });
  const unrelatedIdentity = ownership.captureIdentity(unrelated.pid, { group: true });
  assert.ok(unrelatedIdentity, 'failed to capture unrelated fixture identity');

  const priorEnv = {
    PATH: process.env.PATH,
    TMUX: process.env.TMUX,
    TMUX_PANE: process.env.TMUX_PANE,
    TMUX_TMPDIR: process.env.TMUX_TMPDIR,
    DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
    DBUS_SYSTEM_BUS_ADDRESS: process.env.DBUS_SYSTEM_BUS_ADDRESS,
  };

  let instance = null;
  let detachedIdentity = null;

  // Register cleanup before starting the service or modifying PATH/TMUX.
  t.after(async () => {
    try {
      spawnSync(realTmux, ['-S', tmuxSocket, 'kill-server'], {
        encoding: 'utf8',
        timeout: 2000,
        env: {
          ...process.env,
          DBUS_SESSION_BUS_ADDRESS: privateSessionBus,
          DBUS_SYSTEM_BUS_ADDRESS: privateSystemBus,
        },
      });
    } catch {}
    try { await fsp.rm(socketDir, { recursive: true, force: true }); } catch {}
    if (detachedIdentity) { try { ownership.signalVerified(detachedIdentity, 'SIGKILL'); } catch {} }
    try { ownership.signalVerified(unrelatedIdentity, 'SIGKILL'); } catch {}
    if (instance) {
      while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
      instance.server.closeAllConnections?.();
      await new Promise(resolve => instance.server.close(resolve));
    }
    if (priorEnv.PATH === undefined) delete process.env.PATH; else process.env.PATH = priorEnv.PATH;
    if (priorEnv.TMUX === undefined) delete process.env.TMUX; else process.env.TMUX = priorEnv.TMUX;
    if (priorEnv.TMUX_PANE === undefined) delete process.env.TMUX_PANE; else process.env.TMUX_PANE = priorEnv.TMUX_PANE;
    if (priorEnv.TMUX_TMPDIR === undefined) delete process.env.TMUX_TMPDIR; else process.env.TMUX_TMPDIR = priorEnv.TMUX_TMPDIR;
    if (priorEnv.DBUS_SESSION_BUS_ADDRESS === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS; else process.env.DBUS_SESSION_BUS_ADDRESS = priorEnv.DBUS_SESSION_BUS_ADDRESS;
    if (priorEnv.DBUS_SYSTEM_BUS_ADDRESS === undefined) delete process.env.DBUS_SYSTEM_BUS_ADDRESS; else process.env.DBUS_SYSTEM_BUS_ADDRESS = priorEnv.DBUS_SYSTEM_BUS_ADDRESS;
  });

  process.env.PATH = `${bin}:${priorEnv.PATH}`;
  process.env.DBUS_SESSION_BUS_ADDRESS = privateSessionBus;
  process.env.DBUS_SYSTEM_BUS_ADDRESS = privateSystemBus;
  delete process.env.TMUX;
  delete process.env.TMUX_PANE;
  process.env.TMUX_TMPDIR = path.join(root, 'tmux-tmp');
  await fsp.mkdir(process.env.TMUX_TMPDIR);
  const empty = spawnSync(realTmux, ['-S', tmuxSocket, 'list-sessions'], { encoding: 'utf8' });
  assert.equal(empty.status, 1, 'private tmux server must start empty');
  assert.equal(empty.stdout, '');

  await fsp.mkdir(stateDir, { recursive: true });
  await fsp.writeFile(path.join(stateDir, 'machine.json'), JSON.stringify({
    secret_file: secretFile,
    agent_transport: 'terminal',
    host: '127.0.0.1',
    port: 0,
  }));

  instance = new MachineService({
    win: noWsl,
    stateDir,
    host: '127.0.0.1',
    port: 0,
  });
  await instance.listen();
  const base = `http://127.0.0.1:${instance.server.address().port}`;

  // Start lead so the thread branch exists, then start the verifier in its own disposable worktree.
  const lead = await api(base, 'POST', '/v1/sessions', {
    role: 'lead',
    cli: 'claude',
    thread_id: 'vp',
    token: 'lead-token',
    project_dir: repo,
    project: 'project',
    default_branch: 'main',
  }, hubHeader);
  assert.equal(lead.status, 201, JSON.stringify(lead.body));

  const verifier = await api(base, 'POST', '/v1/sessions', {
    role: 'verifier',
    cli: 'codex',
    name: 'wc-vp-verifier',
    thread_id: 'vp',
    token: 'verifier-token',
    project_dir: repo,
    project: 'project',
    default_branch: 'main',
    verify_ref: 'wc/vp',
  }, hubHeader);
  assert.equal(verifier.status, 201, JSON.stringify(verifier.body));
  assert.notEqual(verifier.body.worktree, lead.body.worktree);

  // Wait for the supervised fixture inside the verifier tmux pane to launch its TERM-resistant detached child.
  await until(() => fs.existsSync(readyFile), 10000, 'verifier pane fixture did not signal ready');
  detachedIdentity = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(ownership.verifyIdentity(detachedIdentity), 'detached child identity must be valid and live before Stop');

  // Stop the verifier through the existing MachineService DELETE API.
  const stopStartedAt = Date.now();
  const stopped = await api(base, 'DELETE', `/v1/sessions/${verifier.body.name}`, undefined, hubHeader);
  assert.equal(stopped.status, 200, JSON.stringify(stopped.body));

  // Prove checkout is already absent while the TERM-resistant detached child is still live in watchdog grace.
  await assert.rejects(fsp.access(verifier.body.worktree), { code: 'ENOENT' });
  assert.equal(ownership.isGroupStopped(detachedIdentity.pgid), false, 'TERM-resistant detached child should still be live during bounded shutdown grace');

  // Observe bounded cessation well before the 120s suite deadline.
  await until(
    () => ownership.isGroupStopped(detachedIdentity.pgid) && !ownership.verifyIdentity(detachedIdentity),
    15000,
    'detached child did not exit within bounded shutdown window'
  );
  assert.ok(Date.now() - stopStartedAt < 15000, 'shutdown took longer than bounded window');

  // Unrelated process outside the verifier pane must survive.
  assert.equal(ownership.verifyIdentity(unrelatedIdentity), true, 'unrelated fixture process must survive verifier Stop');
});

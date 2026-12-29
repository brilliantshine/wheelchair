#!/usr/bin/env node
'use strict';
// One-off C4: update a disposable clone and verify its running viewer.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../../..');
const { startMachine } = require(path.join(root, 'viewer/test/helpers/app-machine.js'));
const { freePort } = require(path.join(root, 'viewer/test/helpers/server.js'));
const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--from' || args[2] !== '--to') throw Error('usage: c4-update.js --from <commit> --to <commit>');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const from = git('-C', root, 'rev-parse', '--verify', `${args[1]}^{commit}`);
const to = git('-C', root, 'rev-parse', '--verify', `${args[3]}^{commit}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wheelchair-c4-'));
const home = path.join(tmp, 'home'), clone = path.join(tmp, 'clone'), cache = path.join(home, '.cache/agent-graphs'), state = path.join(home, '.local/state/wheelchair');
fs.mkdirSync(home, { recursive: true });
let viewer, machine, servicePid, runner;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  process.exitCode = signal === 'SIGINT' ? 130 : 143;
  for (const child of [runner, viewer]) if (child && child.exitCode === null) child.kill(signal);
  const file = path.join(tmp, 'viewer.pid');
  if (fs.existsSync(file)) { try { process.kill(Number(fs.readFileSync(file)), signal); } catch {} }
});
const bin = path.join(tmp, 'bin');
function executable(name, contents) { const file = path.join(bin, name); fs.writeFileSync(file, contents, { mode: 0o755 }); }
async function main() {
  git('clone', '--no-local', root, clone);
  git('-C', clone, 'checkout', '-B', 'main', from);
  fs.symlinkSync(fs.realpathSync(path.join(root, 'viewer/node_modules')), path.join(clone, 'viewer/node_modules'));
  fs.mkdirSync(cache, { recursive: true }); fs.mkdirSync(state, { recursive: true });
  machine = await startMachine();
  fs.writeFileSync(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const port = await freePort();
  fs.mkdirSync(path.join(tmp, 'runtime')); fs.mkdirSync(path.join(tmp, 'tmp'));
  const env = { ...process.env, HOME: home, TMPDIR: path.join(tmp, 'tmp'), XDG_RUNTIME_DIR: path.join(tmp, 'runtime'), CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_STATE_HOME: path.join(home, '.local/state'), WHEELCHAIR_AGY: '', WHEELCHAIR_NO_BROWSER: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('WHEELCHAIR_') || key === 'NODE_OPTIONS' || key.startsWith('GIT_')) delete env[key];
  Object.assign(env, { WHEELCHAIR_AGY: '', WHEELCHAIR_NO_BROWSER: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
  viewer = spawn(process.execPath, [path.join(clone, 'viewer/server.js'), '--port', String(port), '--cache-root', cache, '--state-dir', state], { cwd: clone, env, stdio: 'ignore' });
  const tokenFile = path.join(cache, '.token');
  for (let i = 0; i < 100 && !fs.existsSync(tokenFile); i++) await new Promise(resolve => setTimeout(resolve, 100));
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  const origin = `http://127.0.0.1:${port}`;
  async function api(route, body) {
    const response = await fetch(`${origin}/wheelchair/api${route}?token=${encodeURIComponent(token)}`, { method: body ? 'POST' : 'GET', headers: { 'x-graph-token': token, origin, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
    const value = await response.json(); if (!response.ok) throw Error(`${route}: ${response.status} ${JSON.stringify(value)}`); return value;
  }
  let made;
  for (let i = 0; i < 100; i++) { try { made = await api('/threads', { project: clone, stub: true, message: 'C4 saved thread' }); break; } catch (e) { if (i === 99) throw e; await new Promise(resolve => setTimeout(resolve, 100)); } }
  assert.ok(made.id); console.log(`old viewer ${viewer.pid} saved thread ${made.id}`);
  console.log(`from ${from} to ${to}`);
  fs.mkdirSync(bin); fs.mkdirSync(path.join(tmp, 'systemd'));
  fs.writeFileSync(path.join(tmp, 'loaded.js'), `const fs = require('node:fs'), crypto = require('node:crypto'), Module = require('node:module');
const original = Module._extensions['.js'];
Module._extensions['.js'] = function(mod, filename) { const data = fs.readFileSync(filename); original(mod, filename); if (filename.startsWith(process.env.C4_CLONE + '/viewer/app/sessions/')) fs.appendFileSync(process.env.C4_TMP + '/loaded.jsonl', JSON.stringify({file: filename, hash: crypto.createHash('sha256').update(data).digest('hex'), pid: process.pid}) + '\\n'); };
`);
  const wrapper = `#!/bin/bash
if [[ $1 == */viewer/server.js ]]; then
  if [[ " $* " == *" --service "* ]]; then exec "${process.execPath}" --require "$C4_TMP/loaded.js" "$@" --port "$C4_PORT" --cache-root "$C4_CACHE" --state-dir "$C4_STATE"; fi
  exec "${process.execPath}" "$@" --port "$C4_PORT" --cache-root "$C4_CACHE" --state-dir "$C4_STATE"
fi
exec "${process.execPath}" "$@"
`;
  executable('node', wrapper);
  executable('tmux', '#!/bin/sh\nexit 0\n'); executable('gh', '#!/bin/sh\nexit 0\n');
  executable('loginctl', '#!/bin/sh\necho yes\n');
  executable('tailscale', `#!/bin/sh\ncase "$1" in status) echo '{"Self":{"DNSName":"fixture.invalid."}}';; ip) echo 127.0.0.1;; *) echo '{"Web":{}}';; esac\n`);
  executable('systemctl', `#!/bin/bash
set -eu
if [[ "$*" == '--user restart wheelchair-viewer.service' ]]; then
  [[ \${C4_TEST_NO_RESTART:-0} != 1 ]] || exit 0
  kill "$(cat "$C4_PID")" 2>/dev/null || true
  for i in $(seq 1 100); do kill -0 "$(cat "$C4_PID")" 2>/dev/null || break; sleep .05; done
  command=$(sed -n 's/^ExecStart=//p' "$HOME/.config/systemd/user/wheelchair-viewer.service")
  [[ "$command" == "$C4_BIN/node $C4_CLONE/viewer/server.js --service" ]]
  $command > "$C4_TMP/service.log" 2>&1 &
  echo $! > "$C4_PID"
fi
`);
  fs.writeFileSync(path.join(tmp, 'viewer.pid'), String(viewer.pid));
  fs.writeFileSync(path.join(cache, '.serving'), JSON.stringify({ serve: true, origin: 'https://fixture.invalid' }));
  Object.assign(env, { PATH: `${bin}:${process.env.PATH}`, C4_PORT: String(port), C4_CACHE: cache, C4_STATE: state, C4_BIN: bin, C4_CLONE: clone, C4_TMP: tmp, C4_PID: path.join(tmp, 'viewer.pid'), WHEELCHAIR_SKIP_DEPS: '1', WHEELCHAIR_PRESENT: '', WHEELCHAIR_SYSTEMD_RUN_DIR: path.join(tmp, 'systemd'), WHEELCHAIR_TTY: '0', WHEELCHAIR_SUDO_TEST_ROOT: tmp });
  delete env.WHEELCHAIR_UPDATE_INSTALL_CMD;
  git('-C', clone, 'update-ref', 'refs/remotes/origin/main', to);
  runner = spawn(process.execPath, [path.join(clone, 'machine/update-runner.js'), '--root', clone, '--state-file', path.join(state, 'update-result.json'), '--log-file', path.join(tmp, 'update.log'), '--channel', 'main', '--target-sha', to, '--target-label', 'C4', '--from-sha', from], { cwd: clone, env, stdio: 'ignore' });
  const status = await new Promise(resolve => runner.once('exit', resolve));
  if (fs.existsSync(path.join(tmp, 'viewer.pid'))) servicePid = Number(fs.readFileSync(path.join(tmp, 'viewer.pid')));
  const result = JSON.parse(fs.readFileSync(path.join(state, 'update-result.json')));
  if (status !== 0) throw Error(`updater failed: ${JSON.stringify(result)}\n${fs.readFileSync(path.join(tmp, 'update.log'), 'utf8')}`);
  assert.equal(result.state, 'succeeded'); console.log('real updater and installer succeeded');
  assert.notEqual(servicePid, viewer.pid, 'viewer was not restarted');
  let version;
  for (let i = 0; i < 100; i++) { try { version = await api('/settings/updates'); if (version.current_sha === to) break; } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
  assert.equal(version?.current_sha, to, 'running viewer reports the target commit');
  const threads = await api('/threads');
  assert.ok(threads.threads.some(t => t.id === made.id && t.title === 'C4 saved thread'), 'new viewer serves old saved thread');
  const expected = git('-C', clone, 'ls-files', 'viewer/app/sessions/').split('\n').filter(f => f.endsWith('.js'));
  if (expected.length) {
    const crypto = require('node:crypto');
    const records = fs.readFileSync(path.join(tmp, 'loaded.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    for (const file of expected) {
      const full = path.join(clone, file), hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      assert.ok(records.some(r => r.file === full && r.hash === hash && r.pid === servicePid), `target module not loaded: ${file}`);
    }
    console.log(`loaded ${expected.length} target session modules in process ${servicePid}`);
  }
  console.log(`new viewer ${servicePid} reports ${version.current_sha} and serves saved thread ${made.id}`);
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; }).finally(async () => {
  if (viewer && viewer.exitCode === null) { viewer.kill('SIGTERM'); await new Promise(resolve => viewer.once('exit', resolve)); }
  const pidFile = path.join(tmp, 'viewer.pid');
  if (fs.existsSync(pidFile)) servicePid = Number(fs.readFileSync(pidFile));
  if (servicePid && servicePid !== viewer?.pid) {
    try { process.kill(servicePid, 'SIGTERM'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
    for (let i = 0; i < 100; i++) {
      let stat; try { stat = fs.readFileSync(`/proc/${servicePid}/stat`, 'utf8'); } catch { break; }
      if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) break;
      if (i === 99) { process.kill(servicePid, 'SIGKILL'); throw Error('service did not stop after SIGTERM'); }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (machine) await machine.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

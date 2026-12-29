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
let viewer, machine;
async function main() {
  git('clone', '--no-local', root, clone);
  git('-C', clone, 'checkout', '-B', 'main', from);
  fs.symlinkSync(fs.realpathSync(path.join(root, 'viewer/node_modules')), path.join(clone, 'viewer/node_modules'));
  fs.mkdirSync(cache, { recursive: true }); fs.mkdirSync(state, { recursive: true });
  machine = await startMachine();
  fs.writeFileSync(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const port = await freePort();
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_STATE_HOME: path.join(home, '.local/state'), WHEELCHAIR_AGY: '', WHEELCHAIR_NO_BROWSER: '1' };
  delete env.WHEELCHAIR_CODE_VERSION;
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
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; }).finally(async () => {
  if (viewer && viewer.exitCode === null) { viewer.kill('SIGTERM'); await new Promise(resolve => viewer.once('exit', resolve)); }
  if (machine) await machine.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

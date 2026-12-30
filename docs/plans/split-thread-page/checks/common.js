'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../../..');
const { startServer } = require(path.join(root, 'viewer/test/helpers/server'));
const { startMachine, REPO_HEAD } = require(path.join(root, 'viewer/test/helpers/app-machine'));
const { api, thread, card } = require(path.join(root, 'viewer/test/helpers/app'));
const playwright = require(path.join(root, 'viewer/node_modules/playwright'));
function options(allowed) {
  const out = {};
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i];
    if (!allowed.includes(key) || !process.argv[i + 1] || out[key]) throw Error(`invalid argument: ${key}`);
    out[key] = process.argv[i + 1];
  }
  return out;
}
function git(...args) { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
function workspace(repo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-check-'));
  const resources = [];
  let stopping = false;
  async function cleanup() {
    if (stopping) return;
    stopping = true;
    for (const resource of resources.reverse()) await resource().catch(e => console.error(e.stack));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { cleanup().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143)); });
  function clone(commit, name) {
    const sha = git('-C', repo, 'rev-parse', '--verify', `${commit}^{commit}`);
    const dir = path.join(tmp, name);
    git('clone', '--no-local', repo, dir);
    git('-C', dir, 'checkout', '--detach', sha);
    fs.symlinkSync(fs.realpathSync(path.join(root, 'viewer/node_modules')), path.join(dir, 'viewer/node_modules'));
    return dir;
  }
  async function world(dir, name) {
    const state = path.join(tmp, name, 'state'), cache = path.join(tmp, name, 'cache');
    fs.mkdirSync(state, { recursive: true });
    const machine = await startMachine(); resources.push(() => machine.stop());
    fs.writeFileSync(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
    const server = await startServer({ cwd: dir, stateDir: state, cacheRoot: cache, env: { WHEELCHAIR_CODE_VERSION: REPO_HEAD } });
    const ctx = { state, cache, machine, server, dir };
    resources.push(() => ctx.server?.stop());
    return ctx;
  }
  function browser(b) { resources.push(() => b.close()); return b; }
  return { tmp, clone, world, browser, cleanup };
}
async function seed(ctx, count = 1) {
  const made = await thread(ctx, { project: ctx.dir, cli: 'claude', message: 'A first chat message' });
  if (!made.id || !made.sessions?.[0]) throw Error(`thread creation failed: ${JSON.stringify(made)}`);
  for (let i = 0; i < count; i++) {
    const result = await card(ctx, made.id, made.sessions[0].name, { kind: 'artifact', plan: 'dark', artifact: `item${i}`, title: `Card ${i}` });
    if (result.status !== 202) throw Error(`card ${i} refused: ${JSON.stringify(result)}`);
  }
  return made;
}
async function signIn(context, ctx) { await context.request.get(`${ctx.server.url}/?token=${ctx.server.token}`, { maxRedirects: 0 }); }
module.exports = { root, options, git, workspace, seed, signIn, playwright, startServer, api, card };

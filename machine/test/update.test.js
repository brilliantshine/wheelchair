'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const delay = ms => new Promise(r => setTimeout(r, ms));
test('update routes, checks, guards, stale recovery and detached runner', async () => {
  const tmp = await makeTemp('update-'), origin = path.join(tmp, 'origin.git'), root = path.join(tmp, 'clone'), state = path.join(tmp, 'state'), bin = path.join(tmp, 'bin');
  fs.mkdirSync(state); fs.mkdirSync(bin); execFileSync('git', ['init', '--bare', '--initial-branch=main', origin], { stdio: 'ignore' });
  execFileSync('git', ['clone', origin, root], { stdio: 'ignore' });
  git(root, 'config', 'user.name', 'Test'); git(root, 'config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(root, 'tracked'), 'one'); git(root, 'add', '.'); git(root, 'commit', '-m', 'one'); git(root, 'push', '-u', 'origin', 'main');
  const first = git(root, 'rev-parse', 'HEAD'); fs.mkdirSync(path.join(root, 'machine')); fs.copyFileSync(path.join(__dirname, '../update-runner.js'), path.join(root, 'machine/update-runner.js'));
  const secret = path.join(tmp, 'secret'), serving = path.join(tmp, 'serving'); fs.writeFileSync(secret, 'secret'); fs.writeFileSync(serving, JSON.stringify({ serve: true, origin: 'http://localhost' }));
  const old = { ...process.env }; process.env.WHEELCHAIR_SERVING_FILE = serving; process.env.PATH = `${bin}:${old.PATH}`; process.env.WHEELCHAIR_UPDATE_INSTALL_CMD = "echo 'https://localhost/?token=secret'";
  const gh = (text, code = 0) => fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s\\n' '${text}' ${code ? '>&2' : ''}\nexit ${code}\n`, { mode: 0o755 });
  const svc = new MachineService({ root, stateDir: state }); svc.config.secret_file = secret;
  const server = http.createServer((req, res) => svc.handle(req, res)); await new Promise(r => server.listen(0, '127.0.0.1', r));
  async function api(route, body, auth = 'hub') { const res = await fetch(`http://127.0.0.1:${server.address().port}/v1/update/${route}`, { method: body ? 'POST' : 'GET', headers: { ...(auth === 'hub' ? { 'x-wheelchair-machine-secret': 'secret' } : auth === 'agent' ? { 'x-wheelchair-session-token': 'agent' } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return [res.status, await res.json()]; }
  const check = channel => api('check', { channel });
  const apply = target => api('apply', { channel: 'main', expected_target: target, target_label: 'test' });
  try {
    assert.equal((await api('status', null, 'none'))[0], 401); assert.equal((await api('status', null, 'agent'))[0], 401);
    assert.equal((await check('main'))[1].state, 'up_to_date');
    gh('release not found', 1); assert.equal((await check('release'))[1].note, 'No published releases found');
    gh('failure', 1); assert.match((await check('release'))[1].error, /failure/);
    gh('{"tagName":"v99","isDraft":false,"isPrerelease":false}'); assert.match((await check('release'))[1].error, /Could not fetch release tag/);
    git(root, 'tag', 'v1'); git(root, 'push', 'origin', 'v1'); gh('{"tagName":"v1","isDraft":false,"isPrerelease":false}'); assert.equal((await check('release'))[1].state, 'up_to_date');
    fs.writeFileSync(path.join(tmp, 'serving'), '{}'); assert.equal((await apply(first))[1].error, 'not_serving'); fs.writeFileSync(serving, '{"serve":true,"origin":"x"}');
    git(root, 'checkout', '-b', 'other'); assert.equal((await apply(first))[1].error, 'wrong_branch'); git(root, 'checkout', 'main');
    fs.writeFileSync(path.join(root, 'tracked'), 'dirty'); assert.equal((await apply(first))[1].error, 'dirty_tree'); git(root, 'checkout', '--', 'tracked');
    const plan = path.join(root, 'docs/plans/p/graphs/run.json'); fs.mkdirSync(path.dirname(plan), { recursive: true }); fs.writeFileSync(plan, '{"x":1}'); git(root, 'add', 'docs'); git(root, 'commit', '-m', 'plan'); git(root, 'push');
    const withPlan = git(root, 'rev-parse', 'HEAD'); fs.writeFileSync(plan, '{"x":2}');
    assert.equal(require('../update-runner').safety(root, 'main', withPlan), null);
    fs.writeFileSync(path.join(root, 'tracked'), 'dirty'); assert.equal(require('../update-runner').safety(root, 'main', withPlan)[0], 'dirty_tree'); git(root, 'checkout', '--', 'tracked');
    fs.writeFileSync(path.join(root, 'tracked'), 'staged'); git(root, 'add', 'tracked'); fs.writeFileSync(path.join(root, 'tracked'), 'one'); assert.equal(require('../update-runner').safety(root, 'main', withPlan)[0], 'dirty_tree'); git(root, 'reset', '-q', '--', 'tracked'); git(root, 'checkout', '--', 'tracked');
    fs.writeFileSync(plan, '{"x":3}'); git(root, 'commit', '-am', 'plan moved'); git(root, 'push'); const planMoved = git(root, 'rev-parse', 'HEAD'); git(root, 'checkout', '-q', withPlan); git(root, 'checkout', '-q', '-B', 'main', withPlan); fs.writeFileSync(plan, '{"x":2}');
    const clash = require('../update-runner').safety(root, 'main', planMoved); assert.equal(clash[0], 'dirty_tree'); assert.match(clash[1], /docs\/plans\/p\/graphs\/run\.json/);
    git(root, 'checkout', '--', plan); fs.writeFileSync(plan, '{"x":3}'); git(root, 'add', plan); fs.writeFileSync(plan, '{"x":1}'); assert.equal(require('../update-runner').safety(root, 'main', planMoved)[0], 'dirty_tree'); git(root, 'reset', '-q', '--', plan);
    git(root, 'checkout', '--', plan); git(root, 'checkout', '-q', '-B', 'main', planMoved);
    fs.writeFileSync(path.join(root, 'tracked'), 'two'); git(root, 'commit', '-am', 'two'); const second = git(root, 'rev-parse', 'HEAD'); assert.equal((await apply(first))[1].error, 'unpushed_commits'); git(root, 'push');
    assert.equal((await check('main'))[1].state, 'update_available');
    assert.equal((await apply(first))[1].error, 'ahead_of_target'); assert.equal((await check('release'))[1].state, 'ahead_of_release');
    git(root, 'checkout', '--detach', first); assert.equal((await apply(first))[1].error, 'ahead_of_target'); git(root, 'checkout', 'main');
    git(root, 'checkout', '--orphan', 'divergent'); git(root, 'rm', '-f', 'tracked'); fs.writeFileSync(path.join(root, 'other'), 'divergent'); git(root, 'add', 'other'); git(root, 'commit', '-m', 'divergent'); git(root, 'tag', 'v2'); git(root, 'push', 'origin', 'v2'); git(root, 'checkout', 'main');
    gh('{"tagName":"v2","isDraft":false,"isPrerelease":false}'); assert.match((await check('release'))[1].note, /not an ancestor/);
    git(root, 'branch', '-D', 'divergent');
    svc.updateOpInFlight = true; assert.equal((await check('main'))[1].error, 'update_in_progress'); svc.updateOpInFlight = false;
    fs.writeFileSync(path.join(state, 'auto-update-state.json'), JSON.stringify({ state: 'updating', pid: 2147483647, target_sha: second })); const stale = (await api('status'))[1]; assert.equal(stale.state, 'error'); assert.equal(stale.last_failed_sha, second);
    fs.writeFileSync(path.join(state, 'auto-update-state.json'), JSON.stringify({ state: 'error', last_failed_sha: second, last_failed_error: 'install failed', last_attempted_sha: second })); const retry = (await check('main'))[1]; assert.equal(retry.state, 'update_available'); assert.equal(retry.error, 'install failed');
    fs.writeFileSync(plan, '{"x":4}');
    assert.equal((await apply(second))[0], 202); let result; for (let i = 0; i < 200; i++) { await delay(50); result = JSON.parse(fs.readFileSync(path.join(state, 'auto-update-state.json'))); if (result.state !== 'updating') break; }
    assert.equal(result.state, 'succeeded'); assert.equal(result.last_failed_sha, null); assert.equal(fs.readFileSync(plan, 'utf8'), '{"x":4}'); assert.match(fs.readFileSync(path.join(state, 'auto-update.log'), 'utf8'), /token=\[redacted\]/);
    process.env.WHEELCHAIR_UPDATE_INSTALL_CMD = "echo 'bad?token=secret' >&2; exit 1"; assert.equal((await apply(second))[0], 202);
    for (let i = 0; i < 200; i++) { await delay(50); result = JSON.parse(fs.readFileSync(path.join(state, 'auto-update-state.json'))); if (result.state !== 'updating') break; }
    assert.equal(result.state, 'error'); assert.equal(result.last_failed_sha, second); assert.doesNotMatch(result.error, /secret/); assert.equal(git(root, 'rev-parse', 'HEAD'), second);
    const worktree = path.join(tmp, 'worktree'); git(root, 'worktree', 'add', '--detach', worktree); svc.root = worktree; assert.equal((await check('main'))[1].error, 'worktree_checkout');
  } finally { await new Promise(r => server.close(r)); process.env.PATH = old.PATH; for (const key of ['WHEELCHAIR_SERVING_FILE', 'WHEELCHAIR_UPDATE_INSTALL_CMD']) { if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key]; } }
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { chooseConcurrency } = require('../node-concurrency');
const { hasExplicitFiles, hasConcurrencyFlag, defaultTestFiles } = require('../viewer-node-run');
const pkg = require('../../viewer/package.json');

const repoRoot = path.resolve(__dirname, '../..');
const supervisedRunPath = path.join(repoRoot, 'test-support/supervised-run.js');
const runDirPath = path.join(repoRoot, 'test-support/run-dir.js');

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function waitFor(predicate, ms = 10000) {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  return predicate();
}

function makeViewerFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-npm-wrap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'viewer/test'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'viewer/node_modules/.bin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'test-support'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'viewer/package.json'), JSON.stringify({
    name: 'viewer-fixture',
    private: true,
    scripts: pkg.scripts,
  }, null, 2));
  for (const file of ['node-concurrency.js', 'viewer-node-run.js', 'viewer-browser-run.js']) {
    fs.copyFileSync(path.join(repoRoot, 'test-support', file), path.join(dir, 'test-support', file));
  }
  if (fs.existsSync(supervisedRunPath)) {
    fs.copyFileSync(supervisedRunPath, path.join(dir, 'test-support/supervised-run.js'));
  }
  if (fs.existsSync(runDirPath)) {
    fs.copyFileSync(runDirPath, path.join(dir, 'test-support/run-dir.js'));
  }
  return dir;
}

test('CPU counts and overrides', () => {
  for (const [cpus, expected] of [[1, 2], [2, 2], [4, 2], [8, 2], [12, 4], [16, 5], [24, 6], [32, 6]]) assert.equal(chooseConcurrency({ cpus }), expected);
  for (const override of ['1', '7', '123']) assert.equal(chooseConcurrency({ cpus: 16, override }), Number(override));
  for (const override of ['', '0', '-1', '01', '2.5', 'a', ' 3']) assert.equal(chooseConcurrency({ cpus: 16, override }), 5);
});

test('CLI reads environment override', () => {
  const result = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: { ...process.env, WHEELCHAIR_NODE_CONCURRENCY: '4' }, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '4\n');
});

test('viewer scripts exec supervised wrappers', () => {
  assert.equal(pkg.scripts.test, 'exec node ../test-support/viewer-node-run.js');
  assert.equal(pkg.scripts['test:browser'], 'exec node ../test-support/viewer-browser-run.js');
});

test('viewer-node-run detects explicit files and concurrency flags', () => {
  assert.equal(hasExplicitFiles([]), false);
  assert.equal(hasExplicitFiles(['--test-name-pattern', 'foo']), false);
  assert.equal(hasExplicitFiles(['--test-name-pattern=foo']), false);
  assert.equal(hasExplicitFiles(['test/app-new-stub.test.js']), true);
  assert.equal(hasExplicitFiles(['--test-name-pattern', 'foo', 'test/app-new-stub.test.js']), true);
  assert.equal(hasExplicitFiles(['--', 'test/app-new-stub.test.js']), true);
  assert.equal(hasConcurrencyFlag(['--test-concurrency=2']), true);
  assert.equal(hasConcurrencyFlag(['--test-concurrency', '2']), true);
  assert.equal(hasConcurrencyFlag(['test/a.test.js']), false);
  const files = defaultTestFiles(path.join(repoRoot, 'viewer'));
  assert.ok(files.includes('test/app-new-stub.test.js'));
  assert.ok(files.every(f => f.startsWith('test/') && f.endsWith('.test.js')));
});

test('viewer-node-run runs only explicit file when provided', t => {
  const dir = makeViewerFixture(t);
  fs.writeFileSync(path.join(dir, 'viewer/test/one.test.js'), "const { test } = require('node:test'); test('one', () => {});\n");
  fs.writeFileSync(path.join(dir, 'viewer/test/two.test.js'), "const fs = require('node:fs'); fs.writeFileSync('two-ran', '1');\n");
  const res = spawnSync(process.execPath, [path.join(dir, 'test-support/viewer-node-run.js'), 'test/one.test.js'], {
    cwd: path.join(dir, 'viewer'),
    env: { ...process.env, WHEELCHAIR_SUPERVISED_REGISTRY: dir, WHEELCHAIR_NODE_CONCURRENCY: '2' },
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr + res.stdout);
  assert.equal(fs.existsSync(path.join(dir, 'viewer/two-ran')), false);
});

test('killing only npm cleans up viewer Node test payload', async t => {
  if (!fs.existsSync(supervisedRunPath)) { t.skip('awaiting T1 supervised-run.js'); return; }
  const dir = makeViewerFixture(t);
  const pidFile = path.join(dir, 'payload.pid');
  fs.writeFileSync(path.join(dir, 'viewer/test/other.test.js'), `require('node:fs').writeFileSync(${JSON.stringify(path.join(dir, 'other-ran'))}, '1');\n`);
  fs.writeFileSync(path.join(dir, 'viewer/test/hang.test.js'), `
    const { test } = require('node:test');
    const { spawn } = require('node:child_process');
    const fs = require('node:fs');
    test('hang', async () => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
      await new Promise(() => {});
    });
  `);
  const env = { ...process.env };
  delete env.WHEELCHAIR_SUPERVISED_REGISTRY;
  delete env.WHEELCHAIR_FULL_RUN;
  const npmChild = spawn('npm', ['--prefix', path.join(dir, 'viewer'), 'test', '--', 'test/hang.test.js'], { env, stdio: 'pipe' });
  t.after(() => { try { process.kill(npmChild.pid, 'SIGKILL'); } catch {} });
  assert.ok(await waitFor(() => fs.existsSync(pidFile), 10000), 'payload.pid should be written');
  const payloadPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  assert.ok(payloadPid > 0 && alive(payloadPid), 'payload process should be alive');
  assert.equal(fs.existsSync(path.join(dir, 'other-ran')), false, 'other.test.js must not run');
  process.kill(npmChild.pid, 'SIGKILL');
  await new Promise(resolve => npmChild.on('close', resolve));
  assert.ok(await waitFor(() => !alive(payloadPid), 10000), 'payload process should be cleaned up after npm SIGKILL');
});

test('killing only npm cleans up viewer browser payload and preserves reporter and filters', async t => {
  if (!fs.existsSync(supervisedRunPath)) { t.skip('awaiting T1 supervised-run.js'); return; }
  const dir = makeViewerFixture(t);
  const pidFile = path.join(dir, 'browser-payload.pid');
  const argsFile = path.join(dir, 'browser-args.txt');
  const pwBin = path.join(dir, 'viewer/node_modules/.bin/playwright');
  fs.writeFileSync(pwBin, `#!/usr/bin/env node
const fs = require('node:fs');
const { spawn } = require('node:child_process');
fs.writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
setInterval(() => {}, 1000);
`, { mode: 0o755 });
  const env = { ...process.env };
  delete env.WHEELCHAIR_SUPERVISED_REGISTRY;
  delete env.WHEELCHAIR_FULL_RUN;
  const npmChild = spawn('npm', ['--prefix', path.join(dir, 'viewer'), 'run', 'test:browser', '--', '--grep=smoke'], { env, stdio: 'pipe' });
  t.after(() => { try { process.kill(npmChild.pid, 'SIGKILL'); } catch {} });
  assert.ok(await waitFor(() => fs.existsSync(pidFile), 10000), 'browser-payload.pid should be written');
  const payloadPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  assert.ok(payloadPid > 0 && alive(payloadPid), 'browser payload should be alive');
  assert.deepEqual(JSON.parse(fs.readFileSync(argsFile, 'utf8')), ['test', '--reporter=list', '--grep=smoke']);
  process.kill(npmChild.pid, 'SIGKILL');
  await new Promise(resolve => npmChild.on('close', resolve));
  assert.ok(await waitFor(() => !alive(payloadPid), 10000), 'browser payload should be cleaned up after npm SIGKILL');
});

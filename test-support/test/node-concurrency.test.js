'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { chooseConcurrency } = require('../node-concurrency');
const { hasExplicitFiles, hasConcurrencyFlag, defaultTestFiles } = require('../viewer-node-run');
const BrowserActiveReporter = require('../browser-active-reporter');
const { makeTempSync } = require('../run-dir');
const pkg = require('../../viewer/package.json');

const repoRoot = path.resolve(__dirname, '../..');
const coreFiles = [
  'node-concurrency.js',
  'viewer-node-run.js',
  'viewer-browser-run.js',
  'browser-active-reporter.js',
  'supervised-run.js',
  'supervised-registry.js',
  'supervised-watchdog.js',
  'process-ownership.js',
  'detached-preload.js',
  'run-dir.js',
];

function loadOwnership(dir) {
  const p = path.join(dir, 'test-support/process-ownership.js');
  return fs.existsSync(p) ? require(p) : null;
}

function loadRegistry(dir) {
  const p = path.join(dir, 'test-support/supervised-registry.js');
  return fs.existsSync(p) ? require(p) : null;
}

async function waitFor(predicate, ms = 10000) {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  return predicate();
}

function makeViewerFixture(t) {
  const dir = makeTempSync('viewer-npm-wrap-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'viewer/test'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'viewer/node_modules/.bin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'test-support'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'viewer/package.json'), JSON.stringify({
    name: 'viewer-fixture',
    private: true,
    scripts: pkg.scripts,
  }, null, 2));
  for (const file of coreFiles) {
    const src = path.join(repoRoot, 'test-support', file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, 'test-support', file));
  }
  return dir;
}

test('CPU counts and overrides', () => {
  for (const [cpus, expected] of [[1, 2], [2, 2], [4, 2], [8, 2], [12, 4], [16, 5], [24, 6], [32, 6]]) assert.equal(chooseConcurrency({ cpus }), expected);
  for (const [cpus, expected] of [[1, 2], [2, 2], [4, 2], [8, 2], [12, 4], [16, 5], [24, 6], [32, 6]]) assert.equal(chooseConcurrency({ cpus, full: false }), expected);
  for (const [cpus, expected] of [[1, 2], [2, 2], [4, 2], [6, 3], [8, 4], [10, 5], [12, 6], [16, 6], [24, 6], [32, 6]]) assert.equal(chooseConcurrency({ cpus, full: true }), expected);
  for (const override of ['1', '7', '123']) {
    assert.equal(chooseConcurrency({ cpus: 16, override }), Number(override));
    assert.equal(chooseConcurrency({ cpus: 16, override, full: true }), Number(override));
  }
  for (const override of ['', '0', '-1', '01', '2.5', 'a', ' 3']) {
    assert.equal(chooseConcurrency({ cpus: 16, override }), 5);
    assert.equal(chooseConcurrency({ cpus: 12, override, full: true }), 6);
  }
});

test('CLI reads environment override', () => {
  const result = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: { ...process.env, WHEELCHAIR_NODE_CONCURRENCY: '4' }, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '4\n');
  const fullOverride = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: { ...process.env, WHEELCHAIR_FULL_RUN: '1', WHEELCHAIR_NODE_CONCURRENCY: '4' }, encoding: 'utf8' });
  assert.equal(fullOverride.status, 0);
  assert.equal(fullOverride.stdout, '4\n');
  const baseEnv = { ...process.env };
  delete baseEnv.WHEELCHAIR_NODE_CONCURRENCY;
  delete baseEnv.WHEELCHAIR_FULL_RUN;
  const cpus = os.cpus().length;
  const normalRes = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: baseEnv, encoding: 'utf8' });
  assert.equal(normalRes.status, 0);
  assert.equal(normalRes.stdout, `${Math.min(6, Math.max(2, Math.floor(cpus / 3)))}\n`);
  const fullRes = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: { ...baseEnv, WHEELCHAIR_FULL_RUN: '1' }, encoding: 'utf8' });
  assert.equal(fullRes.status, 0);
  assert.equal(fullRes.stdout, `${Math.min(6, Math.max(2, Math.floor(cpus / 2)))}\n`);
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

test('npm viewer test runs default files, filter-only fallback, and explicit file isolation', t => {
  const dir = makeViewerFixture(t);
  const log = path.join(dir, 'ran.log');
  fs.writeFileSync(path.join(dir, 'viewer/test/one.test.js'), `
    const { test } = require('node:test');
    const fs = require('node:fs');
    test('target-one', () => { fs.appendFileSync(${JSON.stringify(log)}, 'one\\n'); });
  `);
  fs.writeFileSync(path.join(dir, 'viewer/test/two.test.js'), `
    const { test } = require('node:test');
    const fs = require('node:fs');
    test('other-two', () => { fs.appendFileSync(${JSON.stringify(log)}, 'two\\n'); });
  `);

  const env = { ...process.env, WHEELCHAIR_NODE_CONCURRENCY: '2' };
  delete env.WHEELCHAIR_FULL_RUN;
  delete env.NODE_TEST_CONTEXT;

  // 1. No args: default test/*.test.js runs both files via real npm.
  const all = spawnSync('npm', ['--prefix', path.join(dir, 'viewer'), 'test'], { env, encoding: 'utf8' });
  assert.equal(all.status, 0, all.stderr + all.stdout);
  const allLines = fs.readFileSync(log, 'utf8').trim().split('\n').sort();
  assert.deepEqual(allLines, ['one', 'two']);

  // 2. Filter-only fallback: default test/*.test.js runs, filtered to target-one.
  fs.unlinkSync(log);
  const filtered = spawnSync('npm', ['--prefix', path.join(dir, 'viewer'), 'test', '--', '--test-name-pattern=target-one'], { env, encoding: 'utf8' });
  assert.equal(filtered.status, 0, filtered.stderr + filtered.stdout);
  assert.equal(fs.readFileSync(log, 'utf8').trim(), 'one');

  // 3. Explicit file: runs only test/one.test.js and not test/two.test.js.
  fs.unlinkSync(log);
  const single = spawnSync('npm', ['--prefix', path.join(dir, 'viewer'), 'test', '--', 'test/one.test.js'], { env, encoding: 'utf8' });
  assert.equal(single.status, 0, single.stderr + single.stdout);
  assert.equal(fs.readFileSync(log, 'utf8').trim(), 'one');
});

test('killing only npm cleans up viewer Node test payload', async t => {
  const dir = makeViewerFixture(t);
  const ownership = loadOwnership(dir);
  const registry = loadRegistry(dir);
  assert.ok(ownership && registry, 'supervised-run core dependencies must be present');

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

  const outerRegistry = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
  const env = { ...process.env };
  delete env.WHEELCHAIR_FULL_RUN;
  delete env.NODE_TEST_CONTEXT;

  const npmChild = spawn('npm', ['--prefix', path.join(dir, 'viewer'), 'test', '--', 'test/hang.test.js'], {
    env,
    detached: true,
    stdio: 'pipe',
  });
  t.after(() => {
    try { process.kill(-npmChild.pid, 'SIGKILL'); } catch {}
  });

  assert.ok(await waitFor(() => fs.existsSync(pidFile), 10000), 'payload.pid should be written');
  if (outerRegistry) {
    assert.ok(registry.listNestedWatchdogs(outerRegistry).length >= 1, 'npm Node fixture watchdog should register under outer test-support registry');
  }
  const payloadPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  const payloadIdentity = ownership.captureIdentity(payloadPid, { group: false });
  assert.ok(payloadIdentity && ownership.verifyIdentity(payloadIdentity), 'payload process should be alive');
  assert.equal(fs.existsSync(path.join(dir, 'other-ran')), false, 'other.test.js must not run');

  process.kill(npmChild.pid, 'SIGKILL');
  await new Promise(resolve => npmChild.on('close', resolve));
  assert.ok(await waitFor(() => !ownership.verifyIdentity(payloadIdentity) && ownership.isStopped(payloadPid), 10000), 'payload process should be cleaned up after npm SIGKILL');
});

test('killing only npm cleans up viewer browser payload and preserves reporter and filters', async t => {
  const dir = makeViewerFixture(t);
  const ownership = loadOwnership(dir);
  const registry = loadRegistry(dir);
  assert.ok(ownership && registry, 'supervised-run core dependencies must be present');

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

  const outerRegistry = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
  const env = { ...process.env };
  delete env.WHEELCHAIR_FULL_RUN;
  delete env.NODE_TEST_CONTEXT;

  const npmChild = spawn('npm', ['--prefix', path.join(dir, 'viewer'), 'run', 'test:browser', '--', '--grep=smoke'], {
    env,
    detached: true,
    stdio: 'pipe',
  });
  t.after(() => {
    try { process.kill(-npmChild.pid, 'SIGKILL'); } catch {}
  });

  assert.ok(await waitFor(() => fs.existsSync(pidFile), 10000), 'browser-payload.pid should be written');
  if (outerRegistry) {
    assert.ok(registry.listNestedWatchdogs(outerRegistry).length >= 1, 'npm browser fixture watchdog should register under outer test-support registry');
  }
  const payloadPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  const payloadIdentity = ownership.captureIdentity(payloadPid, { group: false });
  assert.ok(payloadIdentity && ownership.verifyIdentity(payloadIdentity), 'browser payload should be alive');
  const expectedReporter = `--reporter=list,${path.join(dir, 'test-support/browser-active-reporter.js')}`;
  assert.deepEqual(JSON.parse(fs.readFileSync(argsFile, 'utf8')), ['test', expectedReporter, '--grep=smoke']);

  process.kill(npmChild.pid, 'SIGKILL');
  await new Promise(resolve => npmChild.on('close', resolve));
  assert.ok(await waitFor(() => !ownership.verifyIdentity(payloadIdentity) && ownership.isStopped(payloadPid), 10000), 'browser payload should be cleaned up after npm SIGKILL');
});

test('browser-active-reporter records and clears project and spec in registry', t => {
  const dir = makeViewerFixture(t);
  const registry = loadRegistry(dir);
  assert.ok(registry, 'supervised-registry must be present');
  const regDir = registry.createRegistry(dir);
  const prev = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
  process.env.WHEELCHAIR_SUPERVISED_REGISTRY = regDir;
  t.after(() => {
    if (prev === undefined) delete process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
    else process.env.WHEELCHAIR_SUPERVISED_REGISTRY = prev;
  });

  const reporter = new BrowserActiveReporter();
  reporter.registry = registry;
  const fakeTest = {
    title: 'renders graph',
    location: { file: path.join(repoRoot, 'viewer/test/browser.spec.js') },
    parent: { project: () => ({ name: 'chromium' }) },
  };
  const fakeResult = { workerIndex: 1 };
  reporter.onTestBegin(fakeTest, fakeResult);
  const active = registry.listActiveFiles(regDir);
  assert.equal(active.length, 1);
  assert.equal(active[0].file, '[chromium] viewer/test/browser.spec.js');
  reporter.onTestEnd(fakeTest, fakeResult);
  assert.equal(registry.listActiveFiles(regDir).length, 0);
});

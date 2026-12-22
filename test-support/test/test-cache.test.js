'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { makeTempSync } = require('../run-dir');
const {
  buildTreeSnapshot,
  runtimeFingerprint,
  computeDepsKey,
  computeSmallSuiteKey,
  parseTraceFile,
  TestCache,
} = require('../test-cache');
const { orderUnits, appendNodeRequire } = require('../cached-run');

function makeRepo() {
  const dir = makeTempSync('test-cache-repo-');
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('viewer/package-lock.json', '{"lockfileVersion":3}\n');
  write('viewer/playwright.config.js', 'module.exports = {};\n');
  write('viewer/test/firefox-specs.js', 'module.exports = [];\n');
  write('test-support/dep-tracer.js', fs.readFileSync(path.resolve(__dirname, '../dep-tracer.js'), 'utf8'));
  write('test-support/test-cache.js', fs.readFileSync(path.resolve(__dirname, '../test-cache.js'), 'utf8'));
  write('test-support/viewer-browser-run.js', '// run\n');
  write('viewer/app/math.js', 'exports.add = (a, b) => a + b;\n');
  write('viewer/app/other.js', 'exports.x = 1;\n');
  write('viewer/test/math.test.js', [
    "const test = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { add } = require('../app/math');",
    "test('adds and reads optional file', () => {",
    "  assert.equal(add(1, 2), 3);",
    "  fs.existsSync(path.join(__dirname, '../app/optional.json'));",
    "  fs.readdirSync(path.join(__dirname, '../app'));",
    '});',
  ].join('\n'));
  write('sensitivity/test/run.sh', '#!/bin/sh\nexit 0\n');
  write('protocol/sensitivity.md', 'rules\n');
  write('install/guard.sh', '#!/bin/sh\n');
  git('add', '.');
  git('commit', '-qm', 'init');
  return { dir, git, write };
}

test('dep-tracer captures transitive requires, optional absent files, and readdir listings', () => {
  const repo = makeRepo();
  const traceFile = path.join(makeTempSync('trace-out-'), 'math.trace');
  const tracer = path.resolve(__dirname, '../dep-tracer.js');
  const env = {
    ...process.env,
    NODE_OPTIONS: appendNodeRequire(process.env.NODE_OPTIONS, tracer),
    WHEELCHAIR_DEP_TRACE_FILE: traceFile,
    WHEELCHAIR_DEP_TRACE_ROOT: repo.dir,
  };
  delete env.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ['--test', 'viewer/test/math.test.js'], {
    cwd: repo.dir,
    env,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr + res.stdout);
  const parsed = parseTraceFile(traceFile, 'viewer/test/math.test.js');
  assert.equal(parsed.repoWide, false);
  assert.ok(parsed.deps.includes('file:viewer/test/math.test.js'), 'includes unit itself');
  assert.ok(parsed.deps.includes('file:viewer/app/math.js'), 'includes required source module');
  assert.ok(parsed.deps.includes('file:viewer/app/optional.json'), 'includes absent optional file');
  assert.ok(parsed.deps.includes('dir:viewer/app'), 'includes directory read via readdirSync');
  assert.ok(!parsed.deps.includes('file:viewer/app/other.js'), 'does not include unrelated unread file');
});

test('cache hits when unrelated files change and invalidates on dep edit, dir addition, or optional file creation', () => {
  const repo = makeRepo();
  const cacheDir = makeTempSync('cache-store-');
  const cache = new TestCache(repo.dir, cacheDir);
  const unit = 'viewer/test/math.test.js';
  const deps = ['file:viewer/test/math.test.js', 'file:viewer/app/math.js', 'file:viewer/app/optional.json', 'dir:viewer/app'];

  const snap1 = buildTreeSnapshot(repo.dir);
  const fp1 = runtimeFingerprint('viewer-node', snap1, repo.dir);
  assert.equal(cache.checkUnit('viewer-node', unit, snap1, fp1).hit, false);

  cache.recordUnitPass('viewer-node', unit, deps, false, 420, snap1, fp1, 'abc');
  assert.equal(cache.checkUnit('viewer-node', unit, snap1, fp1).hit, true);

  // Unrelated change outside observed deps -> still a cache hit!
  repo.write('protocol/sensitivity.md', 'updated prose\n');
  const snap2 = buildTreeSnapshot(repo.dir);
  const fp2 = runtimeFingerprint('viewer-node', snap2, repo.dir);
  assert.equal(cache.checkUnit('viewer-node', unit, snap2, fp2).hit, true);

  // Changing an observed dependency -> cache miss!
  repo.write('viewer/app/math.js', 'exports.add = (a, b) => a + b + 0;\n');
  const snap3 = buildTreeSnapshot(repo.dir);
  assert.equal(cache.checkUnit('viewer-node', unit, snap3, fp2).hit, false);

  // Restoring math.js -> cache hit again!
  repo.write('viewer/app/math.js', 'exports.add = (a, b) => a + b;\n');
  const snap4 = buildTreeSnapshot(repo.dir);
  assert.equal(cache.checkUnit('viewer-node', unit, snap4, fp2).hit, true);

  // Creating a previously-absent optional file -> cache miss!
  repo.write('viewer/app/optional.json', '{"enabled":true}\n');
  const snap5 = buildTreeSnapshot(repo.dir);
  assert.equal(cache.checkUnit('viewer-node', unit, snap5, fp2).hit, false);
});

test('repoWide traced units never hit cache', () => {
  const repo = makeRepo();
  const cacheDir = makeTempSync('cache-wide-');
  const cache = new TestCache(repo.dir, cacheDir);
  const snap = buildTreeSnapshot(repo.dir);
  const fp = runtimeFingerprint('viewer-node', snap, repo.dir);
  cache.recordUnitPass('viewer-node', 'viewer/test/math.test.js', ['file:viewer/test/math.test.js'], true, 100, snap, fp);
  assert.equal(cache.checkUnit('viewer-node', 'viewer/test/math.test.js', snap, fp).hit, false);
});

test('small suite cache key invalidates on its own files and ignores unrelated changes', () => {
  const repo = makeRepo();
  const k1 = computeSmallSuiteKey('sensitivity', buildTreeSnapshot(repo.dir), repo.dir);
  repo.write('viewer/app/other.js', 'exports.x = 2;\n');
  const k2 = computeSmallSuiteKey('sensitivity', buildTreeSnapshot(repo.dir), repo.dir);
  assert.equal(k1, k2);
  repo.write('protocol/sensitivity.md', 'changed\n');
  const k3 = computeSmallSuiteKey('sensitivity', buildTreeSnapshot(repo.dir), repo.dir);
  assert.notEqual(k1, k3);
});

test('orderUnits prioritizes recent failures, then changed units, then fastest/LPT', () => {
  const misses = [
    { unit: 'a.test.js', durationMs: 5000 },
    { unit: 'b.test.js', durationMs: 200 },
    { unit: 'c.test.js', durationMs: 1000 },
    { unit: 'd.test.js', durationMs: 3000 },
  ];
  const ordered = orderUnits(misses, { 'd.test.js': 2000 }, new Set(['a.test.js']));
  assert.deepEqual(ordered.map(x => x.unit), ['d.test.js', 'a.test.js', 'b.test.js', 'c.test.js']);
});

test('appendNodeRequire preserves existing NODE_OPTIONS without duplicating', () => {
  assert.equal(appendNodeRequire('', '/tmp/t.js'), '--require=/tmp/t.js');
  assert.equal(appendNodeRequire('--require=/tmp/other.js', '/tmp/t.js'), '--require=/tmp/other.js --require=/tmp/t.js');
  assert.equal(appendNodeRequire('--require=/tmp/t.js', '/tmp/t.js'), '--require=/tmp/t.js');
});

test('editing an unread sibling inside a listed directory does not invalidate dirStamp, while adding a file does', () => {
  const repo = makeRepo();
  const cacheDir = makeTempSync('cache-dir-');
  const cache = new TestCache(repo.dir, cacheDir);
  const unit = 'viewer/test/math.test.js';
  const deps = ['file:viewer/test/math.test.js', 'file:viewer/app/math.js', 'dir:viewer/app'];
  const snap1 = buildTreeSnapshot(repo.dir);
  const fp = runtimeFingerprint('viewer-node', snap1, repo.dir);
  cache.recordUnitPass('viewer-node', unit, deps, false, 100, snap1, fp);

  // Editing unread sibling viewer/app/other.js keeps dir:viewer/app membership identical -> HIT
  repo.write('viewer/app/other.js', 'exports.x = 999;\n');
  assert.equal(cache.checkUnit('viewer-node', unit, buildTreeSnapshot(repo.dir), fp).hit, true);

  // Adding a new file in viewer/app changes directory membership -> MISS
  repo.write('viewer/app/brand-new.js', 'exports.y = 1;\n');
  assert.equal(cache.checkUnit('viewer-node', unit, buildTreeSnapshot(repo.dir), fp).hit, false);
});

test('viewer-browser parseTraceFile ignores sibling spec stats from Playwright testDir discovery', () => {
  const trace = path.join(makeTempSync('pw-trace-'), 'spec.trace');
  fs.writeFileSync(trace, [
    'dir:viewer/test',
    'dir:viewer/test/helpers',
    'file:viewer/test/a.spec.js',
    'file:viewer/test/b.spec.js',
    'file:viewer/pages/thread.js',
  ].join('\n') + '\n');
  const parsed = parseTraceFile(trace, 'viewer/test/a.spec.js', 'viewer-browser');
  assert.equal(parsed.repoWide, false);
  assert.deepEqual(parsed.deps, ['file:viewer/pages/thread.js', 'file:viewer/test/a.spec.js']);
});

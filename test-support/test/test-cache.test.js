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
  write('test-support/v8-coverage.js', fs.readFileSync(path.resolve(__dirname, '../v8-coverage.js'), 'utf8'));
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
  write('machine/sensitivity/test/run.sh', '#!/bin/sh\nexit 0\n');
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

test('V8 executed-code cache hits on dead function/block edits and misses on executed, top-level, syntax, escape, hoisting, and fsread edits', () => {
  const { findMatchingBrace } = require('../v8-coverage');
  const repo = makeRepo();
  repo.write('viewer/app/feature.js', [
    "'use strict';",
    'const SHARED = 10;',
    'function used(x) {',
    '  if (x > 100) {',
    '    return x * 2;',
    '  }',
    '  return x + SHARED;',
    '}',
    'function unused(a = { k: 1 }) {',
    '  const re = /\\}/;',
    '  const tmpl = `a ${a.k} } b`;',
    '  return re.test(tmpl);',
    '}',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  repo.write('viewer/test/feature.test.js', [
    "const { test } = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const { used } = require('../app/feature');",
    "test('calls only used()', () => {",
    '  assert.equal(used(5), 15);',
    '});',
  ].join('\n') + '\n');
  repo.git('add', '.');
  repo.git('commit', '-qm', 'add feature');

  // Verify brace matcher with nested templates, regexes, strings, and comments.
  const sample = '{ const a = `x ${ { y: "}" } }`; const r = /}/; /* } */ // }\n }';
  assert.equal(findMatchingBrace(sample, 0), sample.length - 1);

  const traceFile = path.join(makeTempSync('v8-trace-'), 'feature.trace');
  const covDir = makeTempSync('v8-cov-');
  const cacheDir = makeTempSync('v8-cache-');
  const tracer = path.resolve(__dirname, '../dep-tracer.js');
  const env = {
    ...process.env,
    NODE_OPTIONS: appendNodeRequire(process.env.NODE_OPTIONS, tracer),
    WHEELCHAIR_DEP_TRACE_FILE: traceFile,
    WHEELCHAIR_DEP_TRACE_ROOT: repo.dir,
    NODE_V8_COVERAGE: covDir,
  };
  delete env.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ['--test', 'viewer/test/feature.test.js'], {
    cwd: repo.dir,
    env,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr + res.stdout);

  const snap0 = buildTreeSnapshot(repo.dir);
  const fp = runtimeFingerprint('viewer-node', snap0, repo.dir);
  const parsed = parseTraceFile(traceFile, 'viewer/test/feature.test.js', 'viewer-node', {
    covDir,
    repoRoot: repo.dir,
    snapshot: snap0,
  });
  assert.ok(parsed.covDeps['viewer/app/feature.js'], 'recorded dead ranges for feature.js');
  assert.ok(parsed.covDeps['viewer/app/feature.js'].dead.length >= 2, 'found both dead function and dead if-block');

  const cache = new TestCache(repo.dir, cacheDir);
  cache.recordUnitPass('viewer-node', 'viewer/test/feature.test.js', parsed.deps, parsed.repoWide, 120, snap0, fp, 'c0', parsed.covDeps);

  const check = () => cache.checkUnit('viewer-node', 'viewer/test/feature.test.js', buildTreeSnapshot(repo.dir), fp);

  // 1. Exact hit on unchanged tree
  const h0 = check();
  assert.equal(h0.hit, true);
  assert.equal(h0.exact, true);

  // 2. Edit strictly inside unused() body (with tricky strings/templates/regexes) -> HIT (executed-code match!)
  const orig = fs.readFileSync(path.join(repo.dir, 'viewer/app/feature.js'), 'utf8');
  repo.write('viewer/app/feature.js', orig.replace('return re.test(tmpl);', 'const z = `${ { nested: "}" } }`;\n  return z.length > 0 && re.test(tmpl);'));
  const h1 = check();
  assert.equal(h1.hit, true);
  assert.equal(h1.exact, false);

  // 3. Edit strictly inside dead if (x > 100) block -> HIT!
  repo.write('viewer/app/feature.js', orig.replace('return x * 2;', 'const doubled = x * 2;\n    return doubled + 1;'));
  const h2 = check();
  assert.equal(h2.hit, true);
  assert.equal(h2.exact, false);

  // 4. Adding `var` inside dead non-function if-block -> MISS (hoisting guard!)
  repo.write('viewer/app/feature.js', orig.replace('return x * 2;', 'var leaked = 1; return x * 2;'));
  assert.equal(check().hit, false);

  // 5. Editing executed function body -> MISS!
  repo.write('viewer/app/feature.js', orig.replace('return x + SHARED;', 'return x + SHARED + 1;'));
  assert.equal(check().hit, false);

  // 6. Editing top-level constant -> MISS!
  repo.write('viewer/app/feature.js', orig.replace('const SHARED = 10;', 'const SHARED = 20;'));
  assert.equal(check().hit, false);

  // 7. Renaming unused function header -> MISS!
  repo.write('viewer/app/feature.js', orig.replace('function unused(', 'function unusedRenamed('));
  assert.equal(check().hit, false);

  // 8. Brace-escape injection inside dead function -> MISS!
  repo.write('viewer/app/feature.js', orig.replace('return re.test(tmpl);', '}\nglobalThis.ESCAPED = 1;\nfunction fake() {\n  return false;'));
  assert.equal(check().hit, false);

  // 9. Syntax error inside dead function -> MISS!
  repo.write('viewer/app/feature.js', orig.replace('return re.test(tmpl);', 'return ((('));
  assert.equal(check().hit, false);

  // Restore original -> exact HIT again
  repo.write('viewer/app/feature.js', orig);
  assert.equal(check().hit, true);
});

test('fsread guard keeps source-reading tests whole-file hashed even when module is also required', () => {
  const repo = makeRepo();
  repo.write('viewer/app/guardtarget.js', [
    'function used() { return 1; }',
    'function unused() { return "clean"; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  repo.write('viewer/test/guard.test.js', [
    "const { test } = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { used } = require('../app/guardtarget');",
    "test('scans source text directly', () => {",
    '  assert.equal(used(), 1);',
    "  const src = fs.readFileSync(path.join(__dirname, '../app/guardtarget.js'), 'utf8');",
    "  assert.ok(!src.includes('FORBIDDEN'));",
    '});',
  ].join('\n') + '\n');
  repo.git('add', '.');
  repo.git('commit', '-qm', 'add guard test');

  const traceFile = path.join(makeTempSync('guard-trace-'), 'guard.trace');
  const covDir = makeTempSync('guard-cov-');
  const cacheDir = makeTempSync('guard-cache-');
  const tracer = path.resolve(__dirname, '../dep-tracer.js');
  const env = {
    ...process.env,
    NODE_OPTIONS: appendNodeRequire(process.env.NODE_OPTIONS, tracer),
    WHEELCHAIR_DEP_TRACE_FILE: traceFile,
    WHEELCHAIR_DEP_TRACE_ROOT: repo.dir,
    NODE_V8_COVERAGE: covDir,
  };
  delete env.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ['--test', 'viewer/test/guard.test.js'], {
    cwd: repo.dir,
    env,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr + res.stdout);

  const snap = buildTreeSnapshot(repo.dir);
  const fp = runtimeFingerprint('viewer-node', snap, repo.dir);
  const parsed = parseTraceFile(traceFile, 'viewer/test/guard.test.js', 'viewer-node', {
    covDir,
    repoRoot: repo.dir,
    snapshot: snap,
  });
  assert.equal(parsed.covDeps['viewer/app/guardtarget.js'], undefined, 'fsread disables dead-range masking');

  const cache = new TestCache(repo.dir, cacheDir);
  cache.recordUnitPass('viewer-node', 'viewer/test/guard.test.js', parsed.deps, parsed.repoWide, 50, snap, fp, 'c0', parsed.covDeps);

  // Editing unused() to include FORBIDDEN must MISS the cache!
  repo.write('viewer/app/guardtarget.js', [
    'function used() { return 1; }',
    'function unused() { return "FORBIDDEN"; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  assert.equal(cache.checkUnit('viewer-node', 'viewer/test/guard.test.js', buildTreeSnapshot(repo.dir), fp).hit, false);
});

test('git clone outside repo is not repoWide and scoped git ls-files uses tree: prefix', () => {
  const repo = makeRepo();
  repo.write('docs/plans/demo/graphs/a.json', '{"nodes":[]}\n');
  repo.write('viewer/test/git-ops.test.js', [
    "const { test } = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const path = require('node:path');",
    "const { execFileSync } = require('node:child_process');",
    "const { makeTempSync } = require(process.env.RUN_DIR_PATH);",
    "test('external clone and scoped ls-files', () => {",
    "  const tmp = makeTempSync('ext-git-');",
    "  const origin = path.join(tmp, 'origin.git');",
    "  const clone = path.join(tmp, 'clone');",
    "  execFileSync('git', ['init', '--bare', origin], { stdio: 'ignore' });",
    "  execFileSync('git', ['clone', '-q', origin, clone], { stdio: 'ignore' });",
    "  const out = execFileSync('git', ['ls-files', 'docs/plans/*/graphs/*.json'], { encoding: 'utf8' });",
    "  assert.match(out, /a\\.json/);",
    '});',
  ].join('\n') + '\n');
  repo.git('add', '.');
  repo.git('commit', '-qm', 'add git-ops');

  const traceFile = path.join(makeTempSync('git-trace-'), 'git.trace');
  const cacheDir = makeTempSync('git-cache-');
  const tracer = path.resolve(__dirname, '../dep-tracer.js');
  const env = {
    ...process.env,
    NODE_OPTIONS: appendNodeRequire(process.env.NODE_OPTIONS, tracer),
    WHEELCHAIR_DEP_TRACE_FILE: traceFile,
    WHEELCHAIR_DEP_TRACE_ROOT: repo.dir,
    RUN_DIR_PATH: path.resolve(__dirname, '../run-dir.js'),
  };
  delete env.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ['--test', 'viewer/test/git-ops.test.js'], { cwd: repo.dir, env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr + res.stdout);

  const parsed = parseTraceFile(traceFile, 'viewer/test/git-ops.test.js', 'viewer-node');
  assert.equal(parsed.repoWide, false, 'external clone + scoped ls-files should not mark repoWide');
  assert.ok(parsed.deps.includes('tree:docs/plans'), `expected tree:docs/plans in ${JSON.stringify(parsed.deps)}`);

  const snap1 = buildTreeSnapshot(repo.dir);
  const fp = runtimeFingerprint('viewer-node', snap1, repo.dir);
  const cache = new TestCache(repo.dir, cacheDir);
  cache.recordUnitPass('viewer-node', 'viewer/test/git-ops.test.js', parsed.deps, false, 80, snap1, fp);

  // Unrelated edit outside docs/plans -> HIT!
  repo.write('viewer/app/other.js', 'exports.x = 42;\n');
  assert.equal(cache.checkUnit('viewer-node', 'viewer/test/git-ops.test.js', buildTreeSnapshot(repo.dir), fp).hit, true);

  // New file under docs/plans -> MISS!
  repo.write('docs/plans/demo/graphs/b.json', '{"nodes":[1]}\n');
  assert.equal(cache.checkUnit('viewer-node', 'viewer/test/git-ops.test.js', buildTreeSnapshot(repo.dir), fp).hit, false);
});

test('cached-run supports external repos via --repo and wheelchair-tests.json across node-test, node-command, and command suites', () => {
  const dir = makeTempSync('ext-repo-');
  const cacheDir = makeTempSync('ext-cache-');
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('package-lock.json', '{"lockfileVersion":3}\n');
  write('src/calc.js', [
    "'use strict';",
    'function used(x) { return x + 1; }',
    'function unused(x) { return x * 10; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  write('test/calc.test.js', [
    "const { test } = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const { used } = require('../src/calc');",
    "test('used works', () => { assert.equal(used(2), 3); });",
  ].join('\n') + '\n');
  write('scripts/check.sh', '#!/bin/sh\nexit 0\n');
  write('wheelchair-tests.json', JSON.stringify({
    cacheNamespace: 'ext-demo',
    lockfiles: ['package-lock.json'],
    suites: {
      unit: { kind: 'node-test', glob: 'test/**/*.test.js' },
      custom: { kind: 'node-command', glob: 'test/**/*.test.js', command: ['node', ['--test', '{file}']] },
      shell: { kind: 'command', inputs: ['scripts/'], commands: [['bash', ['scripts/check.sh']]] },
    },
  }, null, 2));
  git('add', '.');
  git('commit', '-qm', 'init ext repo');

  const runner = path.resolve(__dirname, '../cached-run.js');
  const runRunner = (...args) => spawnSync(process.execPath, [runner, '--repo', dir, '--cache-dir', cacheDir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });

  // 1. --list-suites
  const listed = runRunner('--list-suites', '--json');
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout).map((s) => s.name), ['unit', 'custom', 'shell']);

  // 2. Cold run of node-test suite -> passes and populates cache
  const cold = runRunner('--suite', 'unit');
  assert.equal(cold.status, 0, cold.stderr + cold.stdout);

  // 3. Plan with zero edits -> exact cache hit
  const plan1 = JSON.parse(runRunner('--suite', 'unit', '--plan', '--json').stdout);
  assert.equal(plan1.cached, 1);
  assert.equal(plan1.skeletonHits, 0);

  // 4. Edit strictly inside unused() -> cache hit via V8 executed-code match!
  write('src/calc.js', [
    "'use strict';",
    'function used(x) { return x + 1; }',
    'function unused(x) { return x * 999; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  const plan2 = JSON.parse(runRunner('--suite', 'unit', '--plan', '--json').stdout);
  assert.equal(plan2.cached, 1);
  assert.equal(plan2.skeletonHits, 1);

  // 5. Edit inside used() -> cache miss!
  write('src/calc.js', [
    "'use strict';",
    'function used(x) { return x + 2; }',
    'function unused(x) { return x * 10; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  const plan3 = JSON.parse(runRunner('--suite', 'unit', '--plan', '--json').stdout);
  assert.equal(plan3.cached, 0);

  // Restore calc.js and verify node-command & command suites cache cleanly
  write('src/calc.js', [
    "'use strict';",
    'function used(x) { return x + 1; }',
    'function unused(x) { return x * 10; }',
    'module.exports = { used, unused };',
  ].join('\n') + '\n');
  assert.equal(runRunner('--suite', 'custom').status, 0);
  assert.equal(JSON.parse(runRunner('--suite', 'custom', '--plan', '--json').stdout).cached, 1);

  assert.equal(runRunner('--suite', 'shell').status, 0);
  assert.equal(JSON.parse(runRunner('--suite', 'shell', '--plan', '--json').stdout).cached, 1);
  write('scripts/check.sh', '#!/bin/sh\n# changed\nexit 0\n');
  assert.equal(JSON.parse(runRunner('--suite', 'shell', '--plan', '--json').stdout).cached, 0);
});

test('test-audit.js reports LOC ratio, readiness flags, and test anti-patterns across languages', () => {
  const { auditRepo, formatText } = require('../test-audit');
  const dir = makeTempSync('audit-repo-');
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('src/app.js', 'exports.ok = () => true;\n'.repeat(20));
  write('test/feature-r18.test.js', [
    "const { test } = require('node:test');",
    "test('one', async () => {",
    '  await setup(); await setup(); await setup(); await setup(); await setup();',
    '  await delay(2500);',
    '});',
  ].join('\n') + '\n');
  write('e2e/ui.spec.js', [
    "test.describe.configure({ mode: 'serial' });",
    "for (const [label, w] of [['phone', 390], ['desktop', 1280]]) {",
    "  test(label, async ({ page }) => {",
    '    await page.waitForTimeout(1500);',
    "    await page.screenshot({ path: '/tmp/debug.png' });",
    '  });',
    '}',
  ].join('\n') + '\n');
  write('py/test_srv.py', [
    'import time',
    'def test_server():',
    '    srv.serve_forever()',
    '    time.sleep(1.5)',
  ].join('\n') + '\n');
  git('add', '.');
  git('commit', '-qm', 'init audit fixture');

  const report = auditRepo(dir, 10);
  assert.equal(report.readiness.hasTestPickerSection, false);
  assert.equal(report.readiness.hasTestHygieneRules, false);
  assert.equal(report.readiness.hasCacheConfig, false);
  assert.equal(report.summary.prodFiles, 1);
  assert.equal(report.summary.testFiles, 3);
  assert.equal(report.summary.browserSpecFiles, 1);
  assert.equal(report.hotspots.perRoundFiles.length, 1);
  assert.equal(report.hotspots.viewportLoops.length, 1);
  assert.equal(report.hotspots.serialBlocks.length, 1);
  assert.equal(report.hotspots.tmpScreenshots.length, 1);
  assert.equal(report.hotspots.pythonSlowPoll.length, 1);
  assert.equal(report.hotspots.unreusedSetups.length, 1);
  assert.equal(report.hotspots.sleeps.length, 3);
  assert.match(formatText(report, 10), /Test Suite Audit Inventory/);

  const cli = spawnSync(process.execPath, [path.resolve(__dirname, '../test-audit.js'), '--repo', dir, '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).hotspots.sleeps.length, 3);
});

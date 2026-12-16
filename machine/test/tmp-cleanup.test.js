'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  makeTempSync,
  runDir,
  trackChild,
} = require('../../test-support/run-dir');
const { spawn } = require('node:child_process');
const { createTmpCleanup, parsePositiveMs } = require('../lib/tmp-cleanup');
const fixture = () => makeTempSync('tmp-cleanup-');
const mkdir = (p) => fs.mkdirSync(p, { recursive: true });
const write = (p, data = 'x') => {
  mkdir(path.dirname(p));
  fs.writeFileSync(p, data);
};
const exists = (p) => fs.existsSync(p);
const age = (p) => fs.utimesSync(p, new Date(1000), new Date(1000));
const clock = () => Date.now() + 1000000;
const cleaner = (root, extra = {}) =>
  createTmpCleanup({
    tmpRoot: root,
    now: clock,
    staleMs: 10000,
    managedGraceMs: 100,
    ...extra,
  });

test('1 parsePositiveMs rejects invalid values, floors and caps', () => {
  for (const v of [
    '',
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    0,
    -1,
    0.5,
    'no',
  ]) {
    assert.equal(parsePositiveMs(v, 77), 77);
  }
  assert.equal(parsePositiveMs('3.9', 77), 3);
  assert.equal(parsePositiveMs('9999999999999', 77, 2147483647), 2147483647);
});
test('2 session paths are hashed, private, safe and reset grace', () => {
  const root = fixture();
  const c = cleaner(root);
  const dir = c.ensureSessionDir('wc-agy/worker');
  assert.equal(
    path.basename(dir),
    crypto
      .createHash('sha256')
      .update('wc-agy/worker')
      .digest('hex')
      .slice(0, 12),
  );
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(c.managedRoot).mode & 0o777, 0o700);
  const productionDir = path.join('/tmp', 'wc-123456', path.basename(dir));
  for (const suffix of [
    'pane-target-',
    'pi-login-real-',
    'code-real-',
    'sudo-machine-',
  ]) {
    const socket = suffix === 'sudo-machine-' ? 'intake.sock' : 'tmux.sock';
    const testRun = `wheelchair-test-run-${process.pid}-ABC123`;
    assert.ok(
      Buffer.byteLength(
        path.join(productionDir, testRun, suffix + 'ABC123', socket),
      ) < 104,
      suffix,
    );
  }
  assert.equal(c.sessionDir('wc-a.b'), c.sessionDir('wc-a_b'));
  for (const n of ['', '../x', 'x y', 'x\\y', null]) {
    assert.equal(c.ensureSessionDir(n), null);
  }
  let time = clock();
  const d = cleaner(fixture(), { now: () => time });
  const session = d.ensureSessionDir('wc-x');
  d.sweep({ liveTmux: new Set() });
  time += 200;
  d.ensureSessionDir('wc-x');
  d.sweep({ liveTmux: new Set() });
  assert.ok(exists(session));
  time += 200;
  d.sweep({ liveTmux: new Set() });
  assert.ok(!exists(session));
  const bad = cleaner(fixture());
  mkdir(bad.managedRoot);
  fs.symlinkSync(root, bad.sessionDir('wc-link'));
  assert.equal(bad.ensureSessionDir('wc-link'), null);
  const wrong = cleaner(fixture(), { uid: (process.getuid?.() ?? 0) + 1 });
  assert.equal(wrong.ensureSessionDir('wc-x'), null);
  const linkRoot = cleaner(fixture());
  fs.symlinkSync(root, linkRoot.managedRoot);
  assert.equal(linkRoot.ensureSessionDir('wc-x'), null);
});
test('3 test-run liveness checks nested owners, children, groups and depth', () => {
  const root = fixture();
  const c = cleaner(root);
  const run = path.join(root, 'nested/custom/wheelchair-test-run-123-test');
  write(path.join(run, 'owner.json'), JSON.stringify({ pid: process.pid }));
  assert.equal(c.hasLiveTestRun(root), true);
  write(
    path.join(run, 'owner.json'),
    JSON.stringify({ pid: 99999999, children: [{ pid: process.pid }] }),
  );
  assert.equal(c.hasLiveTestRun(root), true);
  if (process.platform !== 'win32') {
    const pgid = Number(
      require('node:child_process')
        .execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)])
        .toString()
        .trim(),
    );
    write(
      path.join(run, 'owner.json'),
      JSON.stringify({ pid: 99999999, children: [{ pid: pgid, group: true }] }),
    );
    assert.equal(c.hasLiveTestRun(root), true);
  }
  write(path.join(run, 'owner.json'), JSON.stringify({ pid: 99999999 }));
  assert.equal(c.hasLiveTestRun(root), false);
  assert.equal(c.hasLiveTestRun(root, { maxDepth: 1 }), true);
  const top = path.join(root, `wheelchair-test-run-${process.pid}-fallback`);
  mkdir(top);
  assert.equal(c.hasLiveTestRun(top), true);
});
test('4 safe removal respects ownership, symlinks, locks and read-only directories', () => {
  const root = fixture();
  const c = cleaner(root);
  const tree = path.join(root, 'tree');
  const external = path.join(root, 'external');
  write(external);
  write(path.join(tree, 'readonly/file'));
  fs.chmodSync(path.join(tree, 'readonly/file'), 0o400);
  fs.chmodSync(path.join(tree, 'readonly'), 0o500);
  fs.symlinkSync(external, path.join(tree, 'link'));
  write(path.join(tree, 'nested/held.lock'));
  write(path.join(tree, 'top.lock'));
  assert.equal(
    c.safeRemoveTree(tree, { skipSymlinks: true, skipLocks: true }),
    false,
  );
  assert.ok(exists(external));
  assert.ok(exists(path.join(tree, 'nested/held.lock')));
  assert.ok(exists(path.join(tree, 'top.lock')));
  assert.ok(!exists(path.join(tree, 'readonly')));
  assert.equal(c.safeRemoveTree(tree, { skipSymlinks: false }), true);
  assert.ok(exists(external));
  const foreign = path.join(root, 'foreign');
  write(foreign);
  const other = cleaner(root, { uid: (process.getuid?.() ?? 0) + 1 });
  assert.equal(other.safeRemoveTree(foreign), false);
  assert.ok(exists(foreign));
});
test('5 managed grace, live sessions and Claude pruning', () => {
  const root = fixture();
  let time = clock();
  const c = cleaner(root, { now: () => time });
  const dead = c.ensureSessionDir('wc-dead');
  const live = c.ensureSessionDir('wc-live/name');
  const starting = c.ensureSessionDir('wc-start');
  write(path.join(dead, 'deep/a/b/c/d/e/f/g/file'));
  for (let i = 0; i < 2001; i++) {
    write(path.join(dead, `f${i}`));
  }
  write(path.join(live, 'scratch/old'));
  const stale = path.join(live, 'claude-tmp/a/b/c/d/e/old');
  write(stale);
  age(stale);
  const external = path.join(root, 'external');
  write(external);
  fs.symlinkSync(external, path.join(live, 'claude-tmp/link'));
  const liveTmux = new Set(['wc-live/name']);
  assert.deepEqual(c.sweep({ liveTmux: null }), { skipped: true, removed: [] });
  c.sweep({ liveTmux, startingNames: new Map([['wc-start', {}]]) });
  assert.ok(exists(dead));
  assert.ok(!exists(stale));
  assert.ok(exists(path.join(live, 'scratch/old')));
  assert.ok(exists(external));
  time += 200;
  c.sweep({ liveTmux, startingNames: new Map([['wc-start', {}]]) });
  assert.ok(!exists(dead));
  assert.ok(exists(live));
  assert.ok(exists(starting));
  const normalized = c.ensureSessionDir('wc-a.b');
  assert.equal(c.sessionDirKey('wc-a.b'), c.sessionDirKey('wc-a_b'));
  c.sweep({ liveTmux: new Set(['wc-a_b']) });
  time += 200;
  c.sweep({ liveTmux: new Set(['wc-a_b']) });
  assert.ok(exists(normalized));
  const fresh = c.ensureSessionDir('wc-fresh');
  time = Date.now();
  c.sweep({ liveTmux: new Set() });
  time += 101;
  c.sweep({ liveTmux: new Set() });
  assert.ok(!exists(fresh));
});
test('6 stray matching, protection, depth and extra roots', () => {
  const root = fixture();
  const extra = fixture();
  const outside = fixture();
  let time = clock();
  const alias = path.join(outside, 'alias');
  fs.symlinkSync(root, alias);
  write(path.join(root, 'wc-config/existing'));
  const c = cleaner(root, {
    now: () => time,
    extraStrayRoots: [extra],
    protectedPaths: [
      path.join(alias, 'wc-protected/missing/leaf'),
      path.join(alias, 'wc-config/existing'),
    ],
  });
  const names = ['wc-old', 'project-verifier.foo', 'playwright_cache'];
  for (const n of names) {
    write(path.join(root, n, 'a/b/old'));
  }
  for (let i = 0; i < 2001; i++) {
    write(path.join(root, 'project-verifier.foo', `file-${i}`));
  }
  write(path.join(root, 'project-verifier.foo/a/b/c/d/e/f/g/old'));
  write(path.join(root, 'wc-recent/a/b/c/d/e/f/g/recent'));
  for (let i = 0; i < 2001; i++) {
    write(path.join(root, 'wc-recent', `f-${i}`));
  }
  write(path.join(extra, 'wc-extra/file'));
  write(path.join(root, 'wc-protected/file'));
  write(path.join(root, 'wc-config/existing'));
  write(path.join(root, 'wc-top.lock'));
  write(path.join(root, 'wheelchair-full-run.lock'));
  write(
    path.join(
      root,
      `wheelchair-browser-tests-${process.getuid?.() ?? 0}/marker`,
    ),
  );
  write(path.join(root, 'wc-live-child/file'));
  write(path.join(root, 'wc-a1b2c3-verifier-4/file'));
  write(path.join(root, 'wc-locked/nested/a.lock'));
  write(path.join(root, 'wc-recent/deep/file'));
  write(path.join(root, 'wc-recent-directory/marker'));
  fs.utimesSync(
    path.join(root, 'wc-recent-directory'),
    new Date(time),
    new Date(time),
  );
  write(
    path.join(root, 'wc-test/wheelchair-test-run-1-x/owner.json'),
    JSON.stringify({ pid: process.pid }),
  );
  for (const n of [
    'unrelated',
    'playwrightish',
    'wheelchair-browser-tests',
    'wheelchair-test-run-4-x',
  ]) {
    write(path.join(root, n, 'file'));
  }
  const target = path.join(outside, 'target');
  write(target);
  fs.symlinkSync(target, path.join(root, 'wc-symlink'));
  write(path.join(root, 'wc-nested-link/file'));
  fs.symlinkSync(target, path.join(root, 'wc-nested-link/link'));
  time += 20000;
  fs.utimesSync(
    path.join(root, 'wc-recent/a/b/c/d/e/f/g/recent'),
    new Date(time),
    new Date(time),
  );
  fs.utimesSync(
    path.join(root, 'wc-recent-directory'),
    new Date(time),
    new Date(time),
  );
  c.sweep({ liveTmux: new Set(['wc-live', 'wc-a1b2c3-verifier-4']) });
  for (const n of names) {
    assert.ok(!exists(path.join(root, n)), n);
  }
  assert.ok(!exists(path.join(extra, 'wc-extra')));
  for (const n of [
    'wc-protected',
    'wc-config',
    'wc-top.lock',
    'wheelchair-full-run.lock',
    `wheelchair-browser-tests-${process.getuid?.() ?? 0}`,
    'wc-live-child',
    'wc-a1b2c3-verifier-4',
    'wc-locked',
    'wc-recent',
    'wc-recent-directory',
    'wc-test',
    'unrelated',
    'playwrightish',
    'wheelchair-browser-tests',
    'wheelchair-test-run-4-x',
    'wc-symlink',
    'wc-nested-link',
  ]) {
    assert.ok(exists(path.join(root, n)), n);
  }
  assert.ok(exists(target));
  assert.ok(
    fs.lstatSync(path.join(root, 'wc-nested-link/link')).isSymbolicLink(),
  );
  assert.ok(exists(path.join(root, 'wc-recent-directory/marker')));
  assert.ok(exists(path.join(root, 'wc-config/existing')));
  assert.ok(exists(path.join(root, 'wc-protected/file')));
  assert.ok(exists(path.join(root, 'wc-locked/nested/a.lock')));
  assert.ok(exists(path.join(root, 'wc-recent/a/b/c/d/e/f/g/recent')));
});
test('7 Claude pruning keeps root, recent files, symlinks and deep nonempty directories', () => {
  const root = fixture();
  const c = cleaner(root);
  const claude = c.claudeRoot;
  if (!claude) {
    return;
  }
  const old = path.join(claude, 'a/b/c/d/e/f/g/h/old');
  const recent = path.join(claude, 'recent');
  const empty = path.join(claude, 'empty');
  const outside = path.join(root, 'outside');
  write(old);
  age(old);
  write(recent);
  fs.utimesSync(recent, new Date(clock()), new Date(clock()));
  mkdir(empty);
  age(empty);
  write(outside);
  fs.symlinkSync(outside, path.join(claude, 'link'));
  const bounded = path.join(claude, 'bounded/child/file');
  write(bounded);
  age(bounded);
  age(path.dirname(bounded));
  c.pruneStaleFiles(claude, { maxDepth: 1 });
  assert.ok(exists(bounded));
  c.sweep({ liveTmux: new Set() });
  assert.ok(!exists(old));
  assert.ok(!exists(empty));
  assert.ok(exists(recent));
  assert.ok(exists(outside));
  assert.ok(fs.lstatSync(path.join(claude, 'link')).isSymbolicLink());
  assert.ok(exists(claude));
});

test('real runDir owners and tracked child and group probes protect test runs', async () => {
  const root = fixture();
  const top = runDir(root);
  const nestedBase = path.join(root, 'custom', 'base');
  const nested = runDir(nestedBase);
  const c = cleaner(root);
  for (const run of [top, nested]) {
    const owner = JSON.parse(
      fs.readFileSync(path.join(run, 'owner.json'), 'utf8'),
    );
    assert.equal(owner.pid, process.pid);
    assert.equal(c.hasLiveTestRun(run), true);
  }
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: true,
    stdio: 'ignore',
  });
  trackChild(child, { group: true });
  try {
    const ownerPath = path.join(nested, 'owner.json');
    const owner = JSON.parse(fs.readFileSync(ownerPath, 'utf8'));
    assert.ok(
      owner.children.some((entry) => entry.pid === child.pid && entry.group),
    );
    const originalKill = process.kill;
    try {
      process.kill = (pid, signal) => {
        if (signal === 0 && pid === process.pid) {
          throw Object.assign(new Error('dead owner'), { code: 'ESRCH' });
        }
        return originalKill(pid, signal);
      };
      assert.equal(c.hasLiveTestRun(nested), true);
      process.kill = (pid, signal) => {
        if (signal === 0 && pid === process.pid) {
          throw Object.assign(new Error('dead owner'), { code: 'ESRCH' });
        }
        if (signal === 0 && pid === child.pid) {
          throw Object.assign(new Error('dead leader'), { code: 'ESRCH' });
        }
        if (
          signal === 0 &&
          pid === -child.pid &&
          process.platform !== 'win32'
        ) {
          return true;
        }
        return originalKill(pid, signal);
      };
      if (process.platform !== 'win32') {
        assert.equal(c.hasLiveTestRun(nested), true);
      }
    } finally {
      process.kill = originalKill;
    }
  } finally {
    child.kill('SIGKILL');
    await new Promise((resolve) => child.once('exit', resolve));
  }
});

test('foreign child blocks its managed ancestors', () => {
  if (typeof process.getuid !== 'function') {
    return;
  }
  const root = fixture();
  const c = cleaner(root);
  const tree = path.join(root, 'tree');
  const foreign = path.join(tree, 'nested', 'foreign');
  write(foreign);
  const original = fs.lstatSync;
  try {
    fs.lstatSync = (p, ...args) => {
      const stat = original(p, ...args);
      if (p === foreign) {
        Object.defineProperty(stat, 'uid', { value: process.getuid() + 1 });
      }
      return stat;
    };
    assert.equal(c.safeRemoveTree(tree), false);
    assert.ok(exists(foreign));
    assert.ok(exists(path.dirname(foreign)));
    assert.ok(exists(tree));
  } finally {
    fs.lstatSync = original;
  }
});

test('managed grace observes fresh root and immediate child and live real test run', () => {
  const root = fixture();
  let time = Date.now();
  const c = cleaner(root, { now: () => time });
  const freshRoot = c.ensureSessionDir('wc-fresh-root');
  const freshChild = c.ensureSessionDir('wc-fresh-child');
  const protectedRun = c.ensureSessionDir('wc-run');
  const run = runDir(path.join(protectedRun, 'custom'));
  write(path.join(freshChild, 'child'));
  c.sweep({ liveTmux: new Set() });
  time += 101;
  fs.utimesSync(freshRoot, new Date(time), new Date(time));
  fs.utimesSync(path.join(freshChild, 'child'), new Date(time), new Date(time));
  c.sweep({ liveTmux: new Set() });
  assert.ok(exists(freshRoot));
  assert.ok(exists(freshChild));
  assert.ok(exists(run));
  time += 101;
  c.sweep({ liveTmux: new Set() });
  assert.ok(!exists(freshRoot));
  assert.ok(!exists(freshChild));
  assert.ok(exists(run));
  const firstObserved = c.ensureSessionDir('wc-first');
  c.sweep({ liveTmux: new Set() });
  assert.ok(exists(firstObserved));
  time += 50;
  c.sweep({ liveTmux: new Set() });
  assert.ok(exists(firstObserved));
});

test('null tmux query preserves eligible entries in every scope', () => {
  const root = fixture();
  let time = clock();
  const c = cleaner(root, { now: () => time });
  const managed = c.ensureSessionDir('wc-dead');
  const stray = path.join(root, 'wc-stray', 'old');
  const claude = path.join(c.claudeRoot, 'old');
  c.sweep({ liveTmux: new Set() });
  write(stray);
  write(claude);
  age(claude);
  time += 200;
  assert.deepEqual(c.sweep({ liveTmux: null }), { skipped: true, removed: [] });
  assert.ok(exists(managed));
  assert.ok(exists(stray));
  assert.ok(exists(claude));
});

test('live session symlink refuses outside Claude tree; managed symlink is unlinked', () => {
  const root = fixture();
  let time = clock();
  const c = cleaner(root, { now: () => time });
  const live = c.ensureSessionDir('wc-live');
  const outside = path.join(root, 'outside');
  const stale = path.join(outside, 'claude-tmp', 'stale');
  write(stale);
  age(stale);
  fs.rmSync(live, { recursive: true });
  fs.symlinkSync(outside, live);
  c.sweep({ liveTmux: new Set(['wc-live']) });
  assert.ok(fs.lstatSync(live).isSymbolicLink());
  assert.ok(exists(stale));
  c.sweep({ liveTmux: new Set() });
  time += 200;
  c.sweep({ liveTmux: new Set() });
  assert.ok(!exists(live));
  assert.ok(exists(stale));
});

test('pruning at depth bound removes empty directory and preserves nonempty directory', () => {
  const root = fixture();
  const c = cleaner(root);
  const empty = path.join(root, 'parent', 'empty');
  const nonempty = path.join(root, 'parent', 'nonempty');
  mkdir(empty);
  write(path.join(nonempty, 'old'));
  age(empty);
  age(nonempty);
  c.pruneStaleFiles(root, { maxDepth: 2 });
  assert.ok(!exists(empty));
  assert.ok(exists(path.join(nonempty, 'old')));
});

test('service temp root precedence and connector launch environment', () => {
  const { MachineService, DEFAULT_STATE } = require('../service');
  const connectors = require('../../connectors');
  const previous = process.env.WHEELCHAIR_TMP_ROOT;
  const ambient = fixture(), state = fixture(), explicit = fixture();
  process.env.WHEELCHAIR_TMP_ROOT = ambient;
  try {
    const service = new MachineService({ stateDir: state });
    assert.equal(path.dirname(service.tmpCleanup.managedRoot), path.join(state, 'tmp'));
    assert.equal(path.dirname(new MachineService({ stateDir: state, tmpRoot: explicit }).tmpCleanup.managedRoot), explicit);
    assert.equal(path.dirname(new MachineService({ stateDir: DEFAULT_STATE }).tmpCleanup.managedRoot), ambient);
    delete process.env.WHEELCHAIR_TMP_ROOT;
    const real = new MachineService({ stateDir: DEFAULT_STATE });
    if (process.platform !== 'win32') assert.equal(path.dirname(real.tmpCleanup.managedRoot), '/tmp');
    const dir = service.tmpCleanup.ensureSessionDir('wc-env-lead');
    for (const cli of ['claude', 'codex']) {
      const env = Object.fromEntries(service.launchEnv({ name: 'wc-env-lead' }, connectors.machine(cli), null, dir));
      assert.equal(env.TMPDIR, dir);
      if (cli === 'claude') assert.equal(env.CLAUDE_CODE_TMPDIR, path.join(dir, 'claude-tmp'));
      else assert.equal(env.CLAUDE_CODE_TMPDIR, undefined);
    }
    const argv = connectors.machine('codex').command({ role: 'worker' }, { name: 'wc-env-lead' }, state, {}).argv;
    assert.deepEqual(argv.slice(1, 3), ['-s', 'workspace-write']);
  } finally { if (previous === undefined) delete process.env.WHEELCHAIR_TMP_ROOT; else process.env.WHEELCHAIR_TMP_ROOT = previous; }
});

test('service protects starting sessions beyond grace', async () => {
  const { MachineService } = require('../service');
  const service = new MachineService({ stateDir: fixture(), tmpManagedGraceMs: 10 });
  service.liveTmux = () => new Set();
  const dir = service.tmpCleanup.ensureSessionDir('wc-slow-lead');
  service.startingNames.set('wc-slow-lead', Promise.resolve());
  service.sweepTmp();
  await new Promise(resolve => setTimeout(resolve, 40));
  service.sweepTmp();
  assert.ok(exists(dir));
  service.startingNames.delete('wc-slow-lead');
  service.sweepTmp();
  await new Promise(resolve => setTimeout(resolve, 40));
  service.sweepTmp();
  assert.equal(exists(dir), false);
});

test('startup sweep seeds grace and periodic timer removes dead directory and closes', async () => {
  const { MachineService } = require('../service');
  const service = new MachineService({ stateDir: fixture(), host: '127.0.0.1', port: 0, tmpManagedGraceMs: 120, tmpSweepMs: 25, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  service.liveTmux = () => new Set();
  const dir = service.tmpCleanup.ensureSessionDir('wc-dead-lead');
  const sweeps = [];
  const sweep = service.tmpCleanup.sweep.bind(service.tmpCleanup);
  service.tmpCleanup.sweep = args => {
    const observation = { timer: service.tmpCleanupTimer, before: exists(dir) };
    try { return sweep(args); }
    finally { observation.after = exists(dir); sweeps.push(observation); }
  };
  await service.listen();
  try {
    assert.ok(sweeps.length > 0, 'startup sweep ran');
    assert.equal(sweeps[0].timer, undefined, 'startup sweep ran before timer creation');
    assert.equal(sweeps[0].before, true, 'directory existed at startup sweep');
    assert.equal(sweeps[0].after, true, 'startup sweep retained directory');
    const deadline = Date.now() + 3000;
    while (exists(dir) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(exists(dir), false);
  } finally { await new Promise(resolve => service.server.close(resolve)); }
  assert.equal(service.tmpCleanupTimer._destroyed, true);
});

test('assigned Codex temp directory supports sandbox writes when usable', t => {
  const { spawnSync } = require('node:child_process');
  const { MachineService } = require('../service');
  const adapter = require('../../connectors').machine('codex');
  const root = makeTempSync('codex-sb-');
  const service = new MachineService({ stateDir: fixture(), tmpRoot: root });
  const dir = service.tmpCleanup.ensureSessionDir('wc-codex-worker');
  const assigned = Object.fromEntries(service.launchEnv({ name: 'wc-codex-worker' }, adapter, null, dir)).TMPDIR;
  assert.equal(assigned, dir);
  const tmp = fs.realpathSync('/tmp'), actual = fs.realpathSync(dir);
  if (!actual.startsWith(tmp + path.sep)) return t.skip('fixture outside /tmp');
  const auth = spawnSync('codex', ['login', 'status'], { encoding: 'utf8', timeout: 10000 });
  if (auth.error || auth.status !== 0) return t.skip('Codex unavailable or not signed in');
  const target = path.join(assigned, 'sandbox-check');
  const run = spawnSync('codex', ['sandbox', '-c', 'sandbox_mode="workspace-write"', '--', 'sh', '-c', 'printf ok > "$1"', 'sh', target], { encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.readFileSync(target, 'utf8'), 'ok');
});


test('managed custody fence is checked immediately before removal and fails closed', () => {
  let time = clock();
  const c = cleaner(fixture(), { now: () => time });
  const held = c.ensureSessionDir('wc-held');
  const other = c.ensureSessionDir('wc-other');
  c.sweep({ liveTmux: new Set() });
  time += 200;
  c.sweep({ liveTmux: new Set(), holdManaged: key => key === path.basename(held) });
  assert.ok(exists(held));
  assert.ok(!exists(other));
  c.sweep({ liveTmux: new Set(), holdManaged: () => { throw new Error('unavailable'); } });
  assert.ok(exists(held));
  c.sweep({ liveTmux: new Set(), holdManaged: () => false });
  assert.ok(!exists(held));
});

test('native scratch files survive unverified liveness until confirmed exit', async () => {
  const { MachineService } = require('../service');
  const service = new MachineService({ stateDir: fixture(), tmpManagedGraceMs: 10 });
  service.liveTmux = () => new Set();
  const name = 'wc-native-lead';
  const dir = service.tmpCleanup.ensureSessionDir(name);
  const sweepPastGrace = async () => {
    await service.sweepTmp();
    await new Promise(resolve => setTimeout(resolve, 40));
    await service.sweepTmp();
  };
  service.sessions[name] = { name, transport: 'native' };
  await sweepPastGrace();
  assert.ok(exists(dir));
  service.nativeOwners.owners.set(name, {});
  await sweepPastGrace();
  assert.ok(exists(dir));
  service.nativeOwners.owners.get(name).stopped = true;
  await sweepPastGrace();
  assert.equal(exists(dir), false);
});

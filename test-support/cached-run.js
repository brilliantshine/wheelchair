'use strict';

// Content-addressed, file-level + V8 executed-code cached test runner with fail-fast ordering.
// Works both for Wheelchair's built-in suites and for any external repo via `--repo <dir>`
// + `<repo>/wheelchair-tests.json` (or `--config <file>`).
//
// Usage:
//   node test-support/cached-run.js --suite <name> [--repo <dir>] [--config <file>] [--plan] [--no-cache] [--fail-fast] [--concurrency N] [-- <files...>]
//   node test-support/cached-run.js --list-suites [--repo <dir>] [--config <file>]
//
// Built-in Wheelchair suites:
//   viewer-node, machine, test-support   -> per-file Node execution with V8 executed-code tracing
//   viewer-browser                       -> per-spec Playwright execution with V8 executed-code tracing
//   sensitivity, codex, install,
//   sudo-helper, secret-helper           -> suite-level content-hash caching
//
// External repo config (`wheelchair-tests.json`) suite kinds:
//   node-test     -> per-file `node --test <file>` with dep-tracer + V8 executed-code cache
//   playwright    -> per-spec `playwright test --workers=1 <spec>` with dep-tracer + V8 cache
//   node-command  -> per-file custom Node command (replaces `{file}`) with dep-tracer + V8 cache
//   command       -> suite-level command(s) cached by `inputs` prefixes + `toolVersions`

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { makeTempSync } = require('./run-dir');
const { decide: decideNodeConcurrency } = require('./node-concurrency');
const { decide: decideBrowserWorkers } = require('./browser-workers');
const {
  SMALL_SUITE_INPUTS,
  defaultCacheDir,
  sha256,
  matchGlobs,
  buildTreeSnapshot,
  runtimeFingerprint,
  parseTraceFile,
  TestCache,
} = require('./test-cache');

const WHEELCHAIR_ROOT = path.resolve(__dirname, '..');
const TRACER_PATH = path.join(__dirname, 'dep-tracer.js');

// Files that explicitly test NODE_OPTIONS preload behavior run untraced (always fresh).
const UNTRACED_UNITS = new Set([
  'test-support/test/supervised-run.test.js',
]);

const SMALL_SUITE_COMMANDS = {
  sensitivity: [['bash', ['machine/sensitivity/test/run.sh']]],
  codex: [['bash', ['codex/test/run.sh']]],
  install: [['bash', ['install/test/run.sh']]],
  'sudo-helper': [
    ['python3', ['-m', 'unittest', 'discover', '-s', 'sudo-helper/test']],
    ['bash', ['sudo-helper/test/install-test.sh']],
  ],
  'secret-helper': [
    ['python3', ['-m', 'unittest', 'discover', '-s', 'secret-helper/test']],
    ['bash', ['secret-helper/test/install-test.sh']],
  ],
};

function parseArgs(argv) {
  const opts = {
    suite: null,
    repo: null,
    config: null,
    listSuites: false,
    plan: false,
    json: false,
    noCache: process.env.WHEELCHAIR_NO_CACHE === '1',
    failFast: process.env.WHEELCHAIR_FAIL_FAST === '1',
    concurrency: null,
    cacheDir: null,
    files: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { opts.files.push(...argv.slice(i + 1)); break; }
    else if (a === '--suite' && argv[i + 1]) opts.suite = argv[++i];
    else if (a === '--repo' && argv[i + 1]) opts.repo = path.resolve(argv[++i]);
    else if (a === '--config' && argv[i + 1]) opts.config = path.resolve(argv[++i]);
    else if (a === '--list-suites') opts.listSuites = true;
    else if (a === '--plan') opts.plan = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--no-cache') opts.noCache = true;
    else if (a === '--fail-fast') opts.failFast = true;
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Number(argv[++i]);
    else if (a === '--cache-dir' && argv[i + 1]) opts.cacheDir = path.resolve(argv[++i]);
    else if (!a.startsWith('-')) opts.files.push(a);
    else throw new Error(`unknown flag: ${a}`);
  }
  if (!opts.suite && !opts.listSuites) throw new Error('missing --suite <name>');
  return opts;
}

function loadExternalConfig(repoRoot, explicitConfig) {
  const cfgPath = explicitConfig || path.join(repoRoot, 'wheelchair-tests.json');
  if (!fs.existsSync(cfgPath)) {
    if (explicitConfig) throw new Error(`config file not found: ${explicitConfig}`);
    return null;
  }
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || !parsed.suites || typeof parsed.suites !== 'object') {
    throw new Error(`invalid wheelchair-tests.json (missing "suites" object): ${cfgPath}`);
  }
  return parsed;
}

function repoNamespace(repoRoot, repoCfg) {
  if (repoCfg && typeof repoCfg.cacheNamespace === 'string' && repoCfg.cacheNamespace.trim()) {
    return repoCfg.cacheNamespace.trim();
  }
  // Stable across worktrees of the same repo when origin URL or common git dir matches.
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const resolved = path.resolve(repoRoot, common);
    const base = path.basename(path.dirname(resolved)) || 'repo';
    return `${base}-${sha256(resolved).slice(0, 10)}`;
  } catch {
    return `${path.basename(repoRoot) || 'repo'}-${sha256(repoRoot).slice(0, 10)}`;
  }
}

function listSuiteUnits(suite, repoRoot, snapshot = null, suiteCfg = null) {
  if (suiteCfg) {
    if (suiteCfg.kind === 'command') return [suite];
    const patterns = suiteCfg.globs || suiteCfg.glob;
    if (!patterns) throw new Error(`suite "${suite}" requires "glob" or "globs"`);
    return matchGlobs(snapshot.files.keys(), patterns);
  }
  if (suite === 'viewer-node') {
    const dir = path.join(repoRoot, 'viewer/test');
    return fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort().map(f => `viewer/test/${f}`);
  }
  if (suite === 'machine') {
    const dir = path.join(repoRoot, 'machine/test');
    return fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort().map(f => `machine/test/${f}`);
  }
  if (suite === 'test-support') {
    const dir = path.join(repoRoot, 'test-support/test');
    return fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort().map(f => `test-support/test/${f}`);
  }
  if (suite === 'viewer-browser') {
    const dir = path.join(repoRoot, 'viewer/test');
    return fs.readdirSync(dir).filter(f => f.endsWith('.spec.js')).sort().map(f => `viewer/test/${f}`);
  }
  if (SMALL_SUITE_INPUTS[suite]) return [suite];
  throw new Error(`unknown suite: ${suite}`);
}

function recentlyChangedFiles(repoRoot) {
  const changed = new Set();
  try {
    const wt = execFileSync('git', ['status', '--porcelain', '-z'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const entry of wt.split('\0')) {
      if (entry.length > 3) changed.add(entry.slice(3));
    }
    if (!changed.size) {
      const diff = execFileSync('git', ['diff', '--name-only', '-z', 'HEAD~1', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      for (const entry of diff.split('\0')) {
        if (entry) changed.add(entry);
      }
    }
  } catch {}
  return changed;
}

function headCommit(repoRoot) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function orderUnits(misses, recentFailures, changedSet) {
  // Tier 1: recently failed units (most recent failure first).
  // Tier 2: directly changed test units.
  // Tier 3: remaining units — fastest-first for small runs (<=25), or 5 quick probes then LPT for big runs.
  const tier1 = [];
  const tier2 = [];
  const tier3 = [];
  for (const item of misses) {
    if (recentFailures[item.unit]) tier1.push(item);
    else if (changedSet.has(item.unit)) tier2.push(item);
    else tier3.push(item);
  }
  tier1.sort((a, b) => (recentFailures[b.unit] || 0) - (recentFailures[a.unit] || 0));
  tier2.sort((a, b) => (a.durationMs ?? 1e9) - (b.durationMs ?? 1e9));
  if (tier3.length <= 25) {
    tier3.sort((a, b) => (a.durationMs ?? 1e9) - (b.durationMs ?? 1e9));
    return [...tier1, ...tier2, ...tier3];
  }
  const known = tier3.filter(x => x.durationMs !== null);
  const unknown = tier3.filter(x => x.durationMs === null);
  known.sort((a, b) => a.durationMs - b.durationMs);
  const quickProbes = known.slice(0, 5);
  const restLpt = known.slice(5).reverse(); // longest-first for worker balance
  return [...tier1, ...tier2, ...quickProbes, ...restLpt, ...unknown];
}

function appendNodeRequire(existingNodeOptions, requirePath) {
  const flag = `--require=${requirePath}`;
  if (!existingNodeOptions) return flag;
  if (existingNodeOptions.includes(requirePath)) return existingNodeOptions;
  return `${existingNodeOptions} ${flag}`;
}

function spawnUnit(suite, unit, repoRoot, traceFile, covDir, activeChildren, suiteCfg = null) {
  const start = Date.now();
  const untracedList = suiteCfg && Array.isArray(suiteCfg.untraced) ? new Set(suiteCfg.untraced) : UNTRACED_UNITS;
  const untraced = untracedList.has(unit);
  const env = { ...process.env, ...(suiteCfg && suiteCfg.env ? suiteCfg.env : {}) };
  delete env.NODE_TEST_CONTEXT;
  if (!untraced) {
    env.WHEELCHAIR_DEP_TRACE_FILE = traceFile;
    env.WHEELCHAIR_DEP_TRACE_ROOT = repoRoot;
    env.NODE_V8_COVERAGE = covDir;
    env.NODE_OPTIONS = appendNodeRequire(env.NODE_OPTIONS, TRACER_PATH);
  } else {
    delete env.WHEELCHAIR_DEP_TRACE_FILE;
    delete env.WHEELCHAIR_DEP_TRACE_ROOT;
    delete env.NODE_V8_COVERAGE;
  }

  let cmd, args, cwd;
  if (suiteCfg) {
    cwd = suiteCfg.cwd ? path.resolve(repoRoot, suiteCfg.cwd) : repoRoot;
    if (suiteCfg.kind === 'playwright') {
      const localBin = path.join(cwd, 'node_modules', '.bin', 'playwright');
      cmd = fs.existsSync(localBin) ? localBin : 'playwright';
      const relSpec = path.relative(cwd, path.join(repoRoot, unit)).split(path.sep).join('/');
      args = ['test', '--workers=1', ...(suiteCfg.args || []), relSpec];
    } else if (suiteCfg.kind === 'node-command') {
      if (!Array.isArray(suiteCfg.command) || !suiteCfg.command[0]) {
        throw new Error(`suite "${suite}" kind "node-command" requires "command": [bin, [args...]]`);
      }
      cmd = suiteCfg.command[0] === 'node' ? process.execPath : suiteCfg.command[0];
      const rawArgs = Array.isArray(suiteCfg.command[1]) ? suiteCfg.command[1] : [];
      const relFromCwd = path.relative(cwd, path.join(repoRoot, unit)).split(path.sep).join('/');
      args = rawArgs.map((a) => String(a).replace(/\{file\}/g, relFromCwd));
    } else {
      // kind === 'node-test'
      cmd = process.execPath;
      const relFromCwd = path.relative(cwd, path.join(repoRoot, unit)).split(path.sep).join('/');
      args = ['--test', ...(suiteCfg.args || []), relFromCwd];
    }
  } else if (suite === 'viewer-browser') {
    cwd = path.join(repoRoot, 'viewer');
    const localBin = path.join(cwd, 'node_modules', '.bin', 'playwright');
    cmd = fs.existsSync(localBin) ? localBin : 'playwright';
    const reporterPath = path.join(__dirname, 'browser-active-reporter.js');
    const specArg = path.basename(unit);
    args = ['test', '--workers=1', `--reporter=list,${reporterPath}`, specArg];
  } else {
    cwd = repoRoot;
    cmd = process.execPath;
    args = ['--test', unit];
  }

  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    activeChildren.add(child);
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('error', err => {
      activeChildren.delete(child);
      resolve({ unit, code: 1, durationMs: Date.now() - start, output: `${out}\n${err.message}`, untraced });
    });
    child.on('close', (code, signal) => {
      activeChildren.delete(child);
      resolve({ unit, code: signal ? 1 : (code ?? 1), durationMs: Date.now() - start, output: out, untraced });
    });
  });
}

async function runSmallSuite(suite, repoRoot, cache, snapshot, opts, activeChildren, extOpts = null) {
  const check = opts.noCache
    ? { hit: false, key: cache.checkSmallSuite(suite, snapshot, extOpts).key }
    : cache.checkSmallSuite(suite, snapshot, extOpts);
  if (opts.plan) {
    const summary = { suite, total: 1, cached: check.hit ? 1 : 0, toRun: check.hit ? [] : [suite] };
    if (opts.json) console.log(JSON.stringify(summary, null, 2));
    else console.log(`${suite}: ${check.hit ? 'CACHE HIT' : 'RUN'}`);
    return 0;
  }
  if (check.hit) {
    console.log(`[cache] ${suite}: cached pass (${(check.durationMs / 1000).toFixed(1)}s saved)`);
    return 0;
  }
  const suiteCfg = extOpts && extOpts.suiteCfg;
  const commands = (suiteCfg && Array.isArray(suiteCfg.commands)) ? suiteCfg.commands : SMALL_SUITE_COMMANDS[suite];
  const cwd = (suiteCfg && suiteCfg.cwd) ? path.resolve(repoRoot, suiteCfg.cwd) : repoRoot;
  const env = { ...process.env, ...(suiteCfg && suiteCfg.env ? suiteCfg.env : {}) };
  const start = Date.now();
  let exitCode = 0;
  for (const [cmd, args] of commands) {
    const code = await new Promise((resolve) => {
      const child = spawn(cmd, args || [], { cwd, env, stdio: 'inherit' });
      activeChildren.add(child);
      child.on('error', () => { activeChildren.delete(child); resolve(1); });
      child.on('close', (c, sig) => { activeChildren.delete(child); resolve(sig ? 1 : (c ?? 1)); });
    });
    if (code !== 0 && exitCode === 0) exitCode = code;
  }
  const elapsed = Date.now() - start;
  if (exitCode === 0) {
    cache.recordSmallSuitePass(suite, check.key, elapsed, headCommit(repoRoot));
  }
  return exitCode;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = opts.repo || WHEELCHAIR_ROOT;
  const isExternal = Boolean(opts.config || path.resolve(repoRoot) !== WHEELCHAIR_ROOT);
  const repoCfg = isExternal ? loadExternalConfig(repoRoot, opts.config) : null;

  if (opts.listSuites) {
    const suites = repoCfg
      ? Object.entries(repoCfg.suites).map(([name, cfg]) => ({ name, kind: cfg.kind || 'node-test' }))
      : [
          { name: 'viewer-node', kind: 'node-test' },
          { name: 'machine', kind: 'node-test' },
          { name: 'test-support', kind: 'node-test' },
          { name: 'viewer-browser', kind: 'playwright' },
          ...Object.keys(SMALL_SUITE_INPUTS).map((name) => ({ name, kind: 'command' })),
        ];
    if (opts.json) console.log(JSON.stringify(suites, null, 2));
    else for (const s of suites) console.log(`${s.name}\t${s.kind}`);
    process.exit(0);
  }

  let suiteCfg = null;
  if (isExternal) {
    if (!repoCfg) throw new Error(`no wheelchair-tests.json found in ${repoRoot} (pass --config <file> or create wheelchair-tests.json)`);
    suiteCfg = repoCfg.suites[opts.suite];
    if (!suiteCfg) throw new Error(`suite "${opts.suite}" not defined in wheelchair-tests.json (available: ${Object.keys(repoCfg.suites).join(', ')})`);
  }

  const extOpts = suiteCfg ? { suiteCfg, repoCfg } : null;
  const cacheDir = opts.cacheDir || (isExternal ? defaultCacheDir(repoNamespace(repoRoot, repoCfg)) : defaultCacheDir());
  const cache = new TestCache(repoRoot, cacheDir);
  const snapshot = buildTreeSnapshot(repoRoot);
  const activeChildren = new Set();

  let stopping = false;
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      stopping = true;
      for (const child of activeChildren) {
        try { child.kill(sig); } catch {}
      }
    });
  }

  if ((suiteCfg && suiteCfg.kind === 'command') || (!suiteCfg && SMALL_SUITE_INPUTS[opts.suite])) {
    const code = await runSmallSuite(opts.suite, repoRoot, cache, snapshot, opts, activeChildren, extOpts);
    process.exit(code);
  }

  const allUnits = opts.files.length
    ? opts.files.map(f => path.relative(repoRoot, path.resolve(repoRoot, f)).split(path.sep).join('/'))
    : listSuiteUnits(opts.suite, repoRoot, snapshot, suiteCfg);

  const untracedSet = suiteCfg && Array.isArray(suiteCfg.untraced) ? new Set(suiteCfg.untraced) : UNTRACED_UNITS;
  const runtimeFp = runtimeFingerprint(opts.suite, snapshot, repoRoot, extOpts);
  const checkCtx = cache.createCheckContext();
  const hits = [];
  let skeletonHits = 0;
  const misses = [];

  for (const unit of allUnits) {
    if (opts.noCache || untracedSet.has(unit)) {
      const trace = cache.getTrace(opts.suite, unit);
      misses.push({ unit, durationMs: trace?.durationMs ?? null });
      continue;
    }
    const res = cache.checkUnit(opts.suite, unit, snapshot, runtimeFp, checkCtx);
    if (res.hit) {
      hits.push({ unit, durationMs: res.durationMs });
      if (res.exact === false) skeletonHits++;
    } else {
      misses.push({ unit, durationMs: res.durationMs });
    }
  }

  const recentFailures = cache.getRecentFailures();
  const changedSet = recentlyChangedFiles(repoRoot);
  const ordered = orderUnits(misses, recentFailures, changedSet);

  const skelNote = skeletonHits ? ` (${skeletonHits} via executed-code match)` : '';
  if (opts.plan) {
    const out = {
      suite: opts.suite,
      total: allUnits.length,
      cached: hits.length,
      skeletonHits,
      toRun: ordered.map(x => x.unit),
      estimatedSavedMs: hits.reduce((s, x) => s + (x.durationMs || 0), 0),
    };
    if (opts.json) console.log(JSON.stringify(out, null, 2));
    else console.log(`${opts.suite}: ${hits.length}/${allUnits.length} cached${skelNote}, ${ordered.length} to run`);
    process.exit(0);
  }

  const savedSec = (hits.reduce((s, x) => s + (x.durationMs || 0), 0) / 1000).toFixed(1);
  console.log(`[cache] ${opts.suite}: ${hits.length}/${allUnits.length} cached${skelNote} (~${savedSec}s CPU saved), ${ordered.length} to run`);
  if (!ordered.length) process.exit(0);

  const isPlaywright = suiteCfg ? suiteCfg.kind === 'playwright' : opts.suite === 'viewer-browser';
  const defaultConc = isPlaywright ? decideBrowserWorkers() : decideNodeConcurrency();
  const concurrency = Math.max(1, Math.min(ordered.length, opts.concurrency || (suiteCfg && suiteCfg.concurrency) || defaultConc));
  const traceDir = makeTempSync(`dep-trace-${opts.suite}-`);
  const commit = headCommit(repoRoot);

  // For external Playwright suites, filter sibling spec stats in the suite's test directory.
  let siblingFilter = null;
  if (suiteCfg && suiteCfg.kind === 'playwright' && allUnits.length) {
    const dirs = allUnits.map((u) => path.dirname(u));
    let common = dirs[0].split('/');
    for (const d of dirs.slice(1)) {
      const parts = d.split('/');
      let k = 0;
      while (k < common.length && k < parts.length && common[k] === parts[k]) k++;
      common = common.slice(0, k);
    }
    const commonDir = common.join('/');
    if (commonDir && commonDir !== '.') siblingFilter = { dir: commonDir };
    if (suiteCfg.testDir) siblingFilter = { dir: suiteCfg.testDir };
  }

  let nextIdx = 0;
  let failed = 0;
  let passed = 0;
  const failures = [];

  async function worker() {
    while (!stopping) {
      if (opts.failFast && failed > 0) return;
      const idx = nextIdx++;
      if (idx >= ordered.length) return;
      const { unit } = ordered[idx];
      const traceFile = path.join(traceDir, `${idx}.trace`);
      const covDir = path.join(traceDir, `cov-${idx}`);
      fs.mkdirSync(covDir, { recursive: true });
      const res = await spawnUnit(opts.suite, unit, repoRoot, traceFile, covDir, activeChildren, suiteCfg);
      const sec = (res.durationMs / 1000).toFixed(1);
      if (res.code === 0) {
        passed++;
        if (!res.untraced) {
          const parsed = parseTraceFile(traceFile, unit, opts.suite, { covDir, repoRoot, snapshot, siblingFilter });
          cache.recordUnitPass(opts.suite, unit, parsed.deps, parsed.repoWide, res.durationMs, snapshot, runtimeFp, commit, parsed.covDeps);
        }
        console.log(`  PASS ${unit} (${sec}s) [${passed + failed}/${ordered.length}]`);
      } else {
        failed++;
        cache.recordFailure(unit);
        failures.push(res);
        console.error(`  FAIL ${unit} (exit ${res.code}, ${sec}s) [${passed + failed}/${ordered.length}]`);
        if (res.output) {
          const lines = res.output.trim().split('\n');
          const tail = lines.slice(-40).join('\n');
          console.error(tail);
        }
        if (opts.failFast) {
          stopping = true;
          for (const child of activeChildren) {
            try { child.kill('SIGTERM'); } catch {}
          }
          return;
        }
      }
      try { fs.unlinkSync(traceFile); } catch {}
      try { fs.rmSync(covDir, { recursive: true, force: true }); } catch {}
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(`[cache] ${opts.suite}: ${passed} passed, ${failed} failed, ${hits.length} cached`);
  process.exit(failed > 0 || stopping ? 1 : 0);
}

if (require.main === module) {
  main().catch(err => {
    console.error(`cached-run: ${err.message}`);
    process.exit(2);
  });
}

module.exports = { parseArgs, listSuiteUnits, orderUnits, appendNodeRequire };

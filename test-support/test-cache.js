'use strict';

// File-level content-addressed test cache shared across worktrees and threads.
//
// Cache layout under cacheDir (default ~/.cache/wheelchair/test-cache/v1):
//   traces/<suite>/<encoded-unit>.json   Last passing observed dependency list + duration
//   results/<cacheKey>.json              Verified passing receipt for an exact content key
//   recent-failures.json                 Map of unit -> timestamp for fail-fast priority ordering
//
// Soundness rule: a unit is a cache hit ONLY if we have a prior passing trace for it,
// it is not marked repoWide, and EVERY observed file/dir + global runtime fingerprint
// matches byte-for-byte in the current tree snapshot. Otherwise it runs fresh.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCHEMA_VERSION = 'v1';

// Suite-level input boundaries for the 5 small non-Node/non-Playwright suites.
const SMALL_SUITE_INPUTS = {
  sensitivity: ['sensitivity/', 'protocol/sensitivity.md', 'install/guard.sh'],
  codex: ['codex/', 'connectors/'],
  'sudo-helper': ['sudo-helper/', 'install/guard.sh'],
  'secret-helper': ['secret-helper/', 'install/guard.sh'],
  install: [
    'install/', 'install.sh', 'connectors/', 'codex/', 'sensitivity/',
    'protocol/sensitivity.md', 'viewer/package.json', 'viewer/package-lock.json',
  ],
};

function defaultCacheDir() {
  const base = process.env.WHEELCHAIR_TEST_CACHE_DIR || path.join(os.homedir(), '.cache', 'wheelchair', 'test-cache');
  return path.join(base, SCHEMA_VERSION);
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function atomicWriteJson(filePath, obj) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, filePath);
  } catch {
    // Cache writes are best-effort and must never fail a passing test run.
  }
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function encodeUnit(unit) {
  return unit.replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Build a complete content snapshot of the repository in ~15ms using git ls-tree + git status.
// Handles both clean committed trees and dirty/untracked working-tree edits accurately.
function buildTreeSnapshot(repoRoot) {
  const files = new Map(); // relPath -> "mode:hash"
  const lsOut = execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  for (const entry of lsOut.split('\0')) {
    if (!entry) continue;
    const tab = entry.indexOf('\t');
    if (tab === -1) continue;
    const meta = entry.slice(0, tab).split(' ');
    const rel = entry.slice(tab + 1);
    files.set(rel, `${meta[0]}:${meta[2]}`);
  }

  // Overlay any working-tree modifications, deletions, or untracked files.
  const statusOut = execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const tokens = statusOut.split('\0');
  for (let i = 0; i < tokens.length && tokens[i]; i++) {
    const line = tokens[i];
    const code = line.slice(0, 2);
    const rel = line.slice(3);
    if (code[0] === 'R' || code[0] === 'C') i++; // skip original path in -z output
    const full = path.join(repoRoot, rel);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) {
        files.set(rel, `120000:${sha256(fs.readlinkSync(full))}`);
      } else if (st.isFile()) {
        const mode = (st.mode & 0o111) ? '100755' : '100644';
        files.set(rel, `${mode}:wt:${sha256(fs.readFileSync(full))}`);
      } else {
        files.delete(rel);
      }
    } catch {
      files.delete(rel);
    }
  }

  // Pre-index direct children per directory for O(1) dir:<rel> hashing.
  const dirs = new Map(); // relDir ("" for root) -> sorted array of child relPaths
  for (const rel of files.keys()) {
    const slash = rel.lastIndexOf('/');
    const dir = slash === -1 ? '' : rel.slice(0, slash);
    let list = dirs.get(dir);
    if (!list) { list = []; dirs.set(dir, list); }
    list.push(rel);
    // Also register parent directories so empty/nested dir listings stay consistent.
    let cur = dir;
    while (cur) {
      const idx = cur.lastIndexOf('/');
      const parent = idx === -1 ? '' : cur.slice(0, idx);
      const marker = cur + '/';
      let plist = dirs.get(parent);
      if (!plist) { plist = []; dirs.set(parent, plist); }
      if (!plist.includes(marker)) plist.push(marker);
      cur = parent;
    }
  }
  const dirHashCache = new Map();

  function fileStamp(rel) {
    return files.get(rel) || 'ABSENT';
  }

  function dirStamp(rel) {
    const norm = rel.replace(/^\/+|\/+$/g, '');
    if (dirHashCache.has(norm)) return dirHashCache.get(norm);
    const list = dirs.get(norm);
    if (!list) {
      dirHashCache.set(norm, 'ABSENT');
      return 'ABSENT';
    }
    const sorted = [...list].sort();
    const h = crypto.createHash('sha256');
    for (const item of sorted) {
      h.update(item);
      h.update('\0');
      h.update(item.endsWith('/') ? 'DIR' : 'FILE');
      h.update('\n');
    }
    const digest = h.digest('hex');
    dirHashCache.set(norm, digest);
    return digest;
  }

  return { files, fileStamp, dirStamp };
}

function toolVersion(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0];
  } catch {
    return 'unknown';
  }
}

function runtimeFingerprint(suite, snapshot, repoRoot) {
  const parts = [
    `schema:${SCHEMA_VERSION}`,
    `suite:${suite}`,
    `node:${process.version}`,
    `platform:${process.platform}:${process.arch}`,
    `perf:${process.env.WHEELCHAIR_PERF_TESTS === '1' ? '1' : '0'}`,
    `lock:${snapshot.fileStamp('viewer/package-lock.json')}`,
    `tracer:${snapshot.fileStamp('test-support/dep-tracer.js')}`,
    `cache:${snapshot.fileStamp('test-support/test-cache.js')}`,
  ];
  if (suite === 'viewer-browser') {
    parts.push(`pw-cfg:${snapshot.fileStamp('viewer/playwright.config.js')}`);
    parts.push(`ff-specs:${snapshot.fileStamp('viewer/test/firefox-specs.js')}`);
    parts.push(`browser-run:${snapshot.fileStamp('test-support/viewer-browser-run.js')}`);
    try {
      const pwPkg = require(path.join(repoRoot, 'viewer/node_modules/@playwright/test/package.json'));
      parts.push(`pw-ver:${pwPkg.version}`);
    } catch {
      parts.push('pw-ver:unknown');
    }
  } else if (suite === 'machine') {
    parts.push(`machine-run:${snapshot.fileStamp('machine/test/run.sh')}`);
    parts.push(`hooks-setup:${snapshot.fileStamp('test-support/machine-hooks-setup.sh')}`);
    parts.push(`hooks-fin:${snapshot.fileStamp('test-support/machine-hooks-finalize.sh')}`);
  } else if (suite === 'sudo-helper' || suite === 'secret-helper' || suite === 'codex' || suite === 'install') {
    parts.push(`python:${toolVersion('python3', ['--version'])}`);
    parts.push(`bash:${toolVersion('bash', ['--version'])}`);
  } else if (suite === 'sensitivity') {
    parts.push(`bash:${toolVersion('bash', ['--version'])}`);
  }
  return sha256(parts.join('\n'));
}

function computeDepsKey(suite, unit, deps, snapshot, runtimeFp) {
  const h = crypto.createHash('sha256');
  h.update(runtimeFp);
  h.update('\nunit:');
  h.update(unit);
  h.update('\n');
  const sorted = [...new Set(deps)].sort();
  for (const dep of sorted) {
    if (dep.startsWith('file:')) {
      const rel = dep.slice(5);
      h.update(dep);
      h.update('=');
      h.update(snapshot.fileStamp(rel));
      h.update('\n');
    } else if (dep.startsWith('dir:')) {
      const rel = dep.slice(4);
      h.update(dep);
      h.update('=');
      h.update(snapshot.dirStamp(rel));
      h.update('\n');
    }
  }
  return h.digest('hex');
}

function computeSmallSuiteKey(suite, snapshot, repoRoot) {
  const prefixes = SMALL_SUITE_INPUTS[suite];
  if (!prefixes) return null;
  const runtimeFp = runtimeFingerprint(suite, snapshot, repoRoot);
  const matched = [];
  for (const rel of snapshot.files.keys()) {
    for (const p of prefixes) {
      if (p.endsWith('/') ? rel.startsWith(p) : rel === p) {
        matched.push(`file:${rel}`);
        break;
      }
    }
  }
  return computeDepsKey(suite, suite, matched, snapshot, runtimeFp);
}

function parseTraceFile(tracePath, unit, suite = '') {
  let raw = '';
  try { raw = fs.readFileSync(tracePath, 'utf8'); } catch { return { deps: [], repoWide: true }; }
  const deps = new Set([`file:${unit}`]);
  let repoWide = false;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === 'repo:wide') { repoWide = true; continue; }
    if (trimmed.startsWith('file:') || trimmed.startsWith('dir:')) {
      // Playwright's testDir walker stats every sibling *.spec.js and scans viewer/test/ subdirs
      // before filtering down to the single spec file being run; exclude sibling spec entries so
      // editing one spec never invalidates unrelated specs.
      if (suite === 'viewer-browser') {
        if (trimmed.startsWith('file:viewer/test/') && trimmed.endsWith('.spec.js') && trimmed !== `file:${unit}`) continue;
        if (trimmed === 'dir:viewer/test' || trimmed.startsWith('dir:viewer/test/')) continue;
      }
      deps.add(trimmed);
    }
  }
  return { deps: [...deps].sort(), repoWide };
}

class TestCache {
  constructor(repoRoot, cacheDir = defaultCacheDir()) {
    this.repoRoot = repoRoot;
    this.cacheDir = cacheDir;
    this.tracesDir = path.join(cacheDir, 'traces');
    this.resultsDir = path.join(cacheDir, 'results');
    this.failuresPath = path.join(cacheDir, 'recent-failures.json');
  }

  tracePath(suite, unit) {
    return path.join(this.tracesDir, suite, `${encodeUnit(unit)}.json`);
  }

  resultPath(key) {
    return path.join(this.resultsDir, `${key}.json`);
  }

  getTrace(suite, unit) {
    return readJsonSafe(this.tracePath(suite, unit));
  }

  checkUnit(suite, unit, snapshot, runtimeFp) {
    const trace = this.getTrace(suite, unit);
    if (!trace || trace.repoWide || !Array.isArray(trace.deps) || !trace.deps.length) {
      return { hit: false, durationMs: trace?.durationMs ?? null };
    }
    const key = computeDepsKey(suite, unit, trace.deps, snapshot, runtimeFp);
    const receipt = readJsonSafe(this.resultPath(key));
    if (receipt && receipt.pass === true && receipt.suite === suite && receipt.unit === unit) {
      return { hit: true, key, durationMs: receipt.durationMs ?? trace.durationMs ?? 0 };
    }
    return { hit: false, key, durationMs: trace.durationMs ?? null };
  }

  recordUnitPass(suite, unit, deps, repoWide, durationMs, snapshot, runtimeFp, commit = '') {
    atomicWriteJson(this.tracePath(suite, unit), {
      suite,
      unit,
      deps,
      repoWide: Boolean(repoWide),
      durationMs: Math.round(durationMs),
      updatedAt: new Date().toISOString(),
    });
    if (!repoWide && deps.length) {
      const key = computeDepsKey(suite, unit, deps, snapshot, runtimeFp);
      atomicWriteJson(this.resultPath(key), {
        pass: true,
        suite,
        unit,
        durationMs: Math.round(durationMs),
        commit,
        recordedAt: new Date().toISOString(),
      });
    }
    this.clearFailure(unit);
  }

  checkSmallSuite(suite, snapshot) {
    const key = computeSmallSuiteKey(suite, snapshot, this.repoRoot);
    if (!key) return { hit: false, key: null };
    const receipt = readJsonSafe(this.resultPath(key));
    if (receipt && receipt.pass === true && receipt.suite === suite) {
      return { hit: true, key, durationMs: receipt.durationMs ?? 0 };
    }
    return { hit: false, key };
  }

  recordSmallSuitePass(suite, key, durationMs, commit = '') {
    if (!key) return;
    atomicWriteJson(this.resultPath(key), {
      pass: true,
      suite,
      unit: suite,
      durationMs: Math.round(durationMs),
      commit,
      recordedAt: new Date().toISOString(),
    });
  }

  getRecentFailures() {
    return readJsonSafe(this.failuresPath) || {};
  }

  recordFailure(unit) {
    const map = this.getRecentFailures();
    map[unit] = Date.now();
    atomicWriteJson(this.failuresPath, map);
  }

  clearFailure(unit) {
    const map = this.getRecentFailures();
    if (Object.prototype.hasOwnProperty.call(map, unit)) {
      delete map[unit];
      atomicWriteJson(this.failuresPath, map);
    }
  }
}

module.exports = {
  SCHEMA_VERSION,
  SMALL_SUITE_INPUTS,
  defaultCacheDir,
  buildTreeSnapshot,
  runtimeFingerprint,
  computeDepsKey,
  computeSmallSuiteKey,
  parseTraceFile,
  TestCache,
};

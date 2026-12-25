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
const { extractDeadRanges, readCoverageDir, matchesExecutedSkeleton } = require('./v8-coverage');

const SCHEMA_VERSION = 'v2';

// Suite-level input boundaries for the 5 small non-Node/non-Playwright suites.
const SMALL_SUITE_INPUTS = {
  sensitivity: ['machine/sensitivity/', 'protocol/sensitivity.md', 'install/guard.sh'],
  codex: ['codex/', 'connectors/'],
  'sudo-helper': ['sudo-helper/', 'install/guard.sh'],
  'secret-helper': ['secret-helper/', 'install/guard.sh'],
  install: [
    'install/', 'install.sh', 'connectors/', 'codex/', 'machine/sensitivity/',
    'protocol/sensitivity.md', 'viewer/package.json', 'viewer/package-lock.json',
  ],
};

function defaultCacheDir(namespace = '') {
  const base = process.env.WHEELCHAIR_TEST_CACHE_DIR || path.join(os.homedir(), '.cache', 'wheelchair', 'test-cache');
  const root = path.join(base, SCHEMA_VERSION);
  if (!namespace) return root;
  const safe = String(namespace).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'ext';
  return path.join(root, 'ext', safe);
}

const DEFAULT_LOCKFILES = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock',
  'uv.lock', 'poetry.lock', 'requirements.txt', 'Cargo.lock', 'go.sum',
];

function selfFileHash(relFromSupport) {
  try {
    return sha256(fs.readFileSync(path.join(__dirname, relFromSupport)));
  } catch {
    return 'ABSENT';
  }
}

// Convert a simple repo-relative glob (`*`, `**`, `?`) into a RegExp.
function globToRegExp(pattern) {
  const norm = String(pattern).replace(/\\/g, '/').replace(/^\.\//, '');
  let re = '^';
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }
        else { re += '.*'; i += 1; }
      } else {
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      re += '\\' + ch;
    } else {
      re += ch;
    }
  }
  re += '$';
  return new RegExp(re);
}

function matchGlobs(filesIterable, patterns) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  const regexes = list.filter(Boolean).map(globToRegExp);
  const out = [];
  for (const rel of filesIterable) {
    if (regexes.some((rx) => rx.test(rel))) out.push(rel);
  }
  return out.sort();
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
  const treeHashCache = new Map();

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

  // Recursive content+membership hash of all files under `rel` (for scoped `git ls-files` pathspecs).
  function treeStamp(rel) {
    const norm = rel.replace(/^\/+|\/+$/g, '');
    if (treeHashCache.has(norm)) return treeHashCache.get(norm);
    const prefix = norm ? `${norm}/` : '';
    const matched = [];
    for (const f of files.keys()) {
      if (!prefix || f === norm || f.startsWith(prefix)) matched.push(f);
    }
    if (!matched.length) {
      treeHashCache.set(norm, 'ABSENT');
      return 'ABSENT';
    }
    matched.sort();
    const h = crypto.createHash('sha256');
    for (const f of matched) {
      h.update(f);
      h.update('=');
      h.update(files.get(f));
      h.update('\n');
    }
    const digest = h.digest('hex');
    treeHashCache.set(norm, digest);
    return digest;
  }

  return { files, fileStamp, dirStamp, treeStamp };
}

function toolVersion(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0];
  } catch {
    return 'unknown';
  }
}

function runtimeFingerprint(suite, snapshot, repoRoot, extOpts = null) {
  const parts = [
    `schema:${SCHEMA_VERSION}`,
    `suite:${suite}`,
    `node:${process.version}`,
    `platform:${process.platform}:${process.arch}`,
    `perf:${process.env.WHEELCHAIR_PERF_TESTS === '1' ? '1' : '0'}`,
  ];
  if (extOpts && extOpts.suiteCfg) {
    const { suiteCfg, repoCfg = {} } = extOpts;
    parts.push(`tracer:${selfFileHash('dep-tracer.js')}`);
    parts.push(`cache:${selfFileHash('test-cache.js')}`);
    parts.push(`v8cov:${selfFileHash('v8-coverage.js')}`);
    parts.push(`suite-cfg:${sha256(JSON.stringify(suiteCfg))}`);
    const lockfiles = Array.isArray(repoCfg.lockfiles) ? repoCfg.lockfiles : DEFAULT_LOCKFILES;
    for (const lf of lockfiles) {
      const st = snapshot.fileStamp(lf);
      if (st !== 'ABSENT') parts.push(`lock:${lf}:${st}`);
    }
    for (const cf of suiteCfg.configFiles || []) {
      parts.push(`cfg:${cf}:${snapshot.fileStamp(cf)}`);
    }
    for (const tv of suiteCfg.toolVersions || []) {
      if (Array.isArray(tv) && tv[0]) {
        parts.push(`tool:${tv[0]}:${toolVersion(tv[0], tv[1] || ['--version'])}`);
      }
    }
    if (suiteCfg.kind === 'playwright') {
      const pwBase = suiteCfg.cwd ? path.join(repoRoot, suiteCfg.cwd) : repoRoot;
      try {
        const pwPkg = require(path.join(pwBase, 'node_modules/@playwright/test/package.json'));
        parts.push(`pw-ver:${pwPkg.version}`);
      } catch {
        parts.push('pw-ver:unknown');
      }
    }
    return sha256(parts.join('\n'));
  }

  parts.push(
    `lock:${snapshot.fileStamp('viewer/package-lock.json')}`,
    `tracer:${snapshot.fileStamp('test-support/dep-tracer.js')}`,
    `cache:${snapshot.fileStamp('test-support/test-cache.js')}`,
    `v8cov:${snapshot.fileStamp('test-support/v8-coverage.js')}`,
  );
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

function computeDepsKey(suite, unit, deps, snapshot, runtimeFp, fileOverrides = null) {
  const h = crypto.createHash('sha256');
  h.update(runtimeFp);
  h.update('\nunit:');
  h.update(unit);
  h.update('\n');
  const sorted = [...new Set(deps)].sort();
  for (const dep of sorted) {
    if (dep.startsWith('file:')) {
      const rel = dep.slice(5);
      const stamp = (fileOverrides && fileOverrides.has(rel))
        ? fileOverrides.get(rel)
        : snapshot.fileStamp(rel);
      h.update(dep);
      h.update('=');
      h.update(stamp);
      h.update('\n');
    } else if (dep.startsWith('dir:')) {
      const rel = dep.slice(4);
      h.update(dep);
      h.update('=');
      h.update(snapshot.dirStamp(rel));
      h.update('\n');
    } else if (dep.startsWith('tree:')) {
      const rel = dep.slice(5);
      h.update(dep);
      h.update('=');
      h.update(snapshot.treeStamp(rel));
      h.update('\n');
    }
  }
  return h.digest('hex');
}

function computeSmallSuiteKey(suite, snapshot, repoRoot, extOpts = null) {
  const prefixes = (extOpts && extOpts.suiteCfg && Array.isArray(extOpts.suiteCfg.inputs))
    ? extOpts.suiteCfg.inputs
    : SMALL_SUITE_INPUTS[suite];
  if (!prefixes) return null;
  const runtimeFp = runtimeFingerprint(suite, snapshot, repoRoot, extOpts);
  const matched = [];
  for (const rel of snapshot.files.keys()) {
    for (const p of prefixes) {
      if (p === '*' || p === '.' || p === './' || (p.endsWith('/') ? rel.startsWith(p) : rel === p)) {
        matched.push(`file:${rel}`);
        break;
      }
    }
  }
  return computeDepsKey(suite, suite, matched, snapshot, runtimeFp);
}

function parseTraceFile(tracePath, unit, suite = '', covOpts = null) {
  let raw = '';
  try { raw = fs.readFileSync(tracePath, 'utf8'); } catch { return { deps: [], repoWide: true, covDeps: {} }; }
  const deps = new Set([`file:${unit}`]);
  const reqPids = new Map(); // rel -> Set<number>
  const fsReadFiles = new Set();
  let repoWide = false;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === 'repo:wide') { repoWide = true; continue; }
    if (trimmed.startsWith('req:')) {
      const rest = trimmed.slice(4);
      const colon = rest.indexOf(':');
      if (colon > 0) {
        const pid = Number(rest.slice(0, colon));
        const rel = rest.slice(colon + 1);
        if (Number.isFinite(pid) && rel) {
          let set = reqPids.get(rel);
          if (!set) { set = new Set(); reqPids.set(rel, set); }
          set.add(pid);
        }
      }
      continue;
    }
    if (trimmed.startsWith('fsread:')) {
      fsReadFiles.add(trimmed.slice(7));
      continue;
    }
    if (trimmed.startsWith('file:') || trimmed.startsWith('dir:') || trimmed.startsWith('tree:')) {
      // Playwright's testDir walker stats every sibling *.spec.js and scans its test dir
      // before filtering down to the single spec file being run; exclude sibling spec entries so
      // editing one spec never invalidates unrelated specs.
      const sib = covOpts && covOpts.siblingFilter;
      if (suite === 'viewer-browser') {
        if (trimmed.startsWith('file:viewer/test/') && trimmed.endsWith('.spec.js') && trimmed !== `file:${unit}`) continue;
        if (trimmed === 'dir:viewer/test' || trimmed.startsWith('dir:viewer/test/')) continue;
      } else if (sib && sib.dir) {
        const dirNorm = sib.dir.replace(/^\/+|\/+$/g, '');
        const isSibSpec = sib.ext ? trimmed.endsWith(sib.ext) : /\.(?:spec|e2e)\.[^/]+$/.test(trimmed);
        if (trimmed.startsWith(`file:${dirNorm}/`) && isSibSpec && trimmed !== `file:${unit}`) continue;
        if (trimmed === `dir:${dirNorm}` || trimmed.startsWith(`dir:${dirNorm}/`)) continue;
      }
      deps.add(trimmed);
    }
  }

  const covDeps = {};
  if (!repoWide && covOpts && covOpts.covDir && covOpts.repoRoot && covOpts.snapshot) {
    const { coveredPids, byFile } = readCoverageDir(covOpts.covDir, covOpts.repoRoot);
    for (const [rel, fnLists] of byFile) {
      if (rel === unit) continue;
      if (rel.endsWith('.test.js') || rel.endsWith('.spec.js')) continue;
      if (fsReadFiles.has(rel)) continue;
      if (!deps.has(`file:${rel}`)) continue;
      const pids = reqPids.get(rel);
      if (!pids || !pids.size) continue;
      let allCovered = true;
      for (const pid of pids) {
        if (!coveredPids.has(pid)) { allCovered = false; break; }
      }
      if (!allCovered) continue;
      const stamp = covOpts.snapshot.fileStamp(rel);
      if (!stamp || stamp === 'ABSENT') continue;
      let src;
      try { src = fs.readFileSync(path.join(covOpts.repoRoot, rel), 'utf8'); } catch { continue; }
      const dead = extractDeadRanges(src, fnLists);
      if (dead.length) covDeps[rel] = { stamp, dead };
    }
  }

  return { deps: [...deps].sort(), repoWide, covDeps };
}

class TestCache {
  constructor(repoRoot, cacheDir = defaultCacheDir()) {
    this.repoRoot = repoRoot;
    this.cacheDir = cacheDir;
    this.tracesDir = path.join(cacheDir, 'traces');
    this.resultsDir = path.join(cacheDir, 'results');
    this.blobsDir = path.join(cacheDir, 'blobs');
    this.failuresPath = path.join(cacheDir, 'recent-failures.json');
  }

  tracePath(suite, unit) {
    return path.join(this.tracesDir, suite, `${encodeUnit(unit)}.json`);
  }

  resultPath(key) {
    return path.join(this.resultsDir, `${key}.json`);
  }

  blobPath(stamp) {
    return path.join(this.blobsDir, `${sha256(stamp)}.js`);
  }

  writeBlobIfMissing(stamp, rel) {
    const bp = this.blobPath(stamp);
    if (fs.existsSync(bp)) return;
    try {
      const src = fs.readFileSync(path.join(this.repoRoot, rel));
      fs.mkdirSync(this.blobsDir, { recursive: true });
      const tmp = `${bp}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      fs.writeFileSync(tmp, src);
      fs.renameSync(tmp, bp);
    } catch {
      // Best-effort blob write; missing blob simply falls back to whole-file cache miss.
    }
  }

  readBlob(stamp) {
    try {
      return fs.readFileSync(this.blobPath(stamp), 'utf8');
    } catch {
      return null;
    }
  }

  createCheckContext() {
    const blobCache = new Map();
    const fileCache = new Map();
    const syntaxCache = new Map();
    return {
      getBlob: (stamp) => {
        if (blobCache.has(stamp)) return blobCache.get(stamp);
        const val = this.readBlob(stamp);
        blobCache.set(stamp, val);
        return val;
      },
      getCurrentFile: (rel) => {
        if (fileCache.has(rel)) return fileCache.get(rel);
        let val = null;
        try { val = fs.readFileSync(path.join(this.repoRoot, rel), 'utf8'); } catch {}
        fileCache.set(rel, val);
        return val;
      },
      syntaxCache,
    };
  }

  getTrace(suite, unit) {
    return readJsonSafe(this.tracePath(suite, unit));
  }

  checkUnit(suite, unit, snapshot, runtimeFp, checkCtx = null) {
    const trace = this.getTrace(suite, unit);
    if (!trace || trace.repoWide || !Array.isArray(trace.deps) || !trace.deps.length) {
      return { hit: false, durationMs: trace?.durationMs ?? null };
    }
    const key = computeDepsKey(suite, unit, trace.deps, snapshot, runtimeFp);
    const receipt = readJsonSafe(this.resultPath(key));
    if (receipt && receipt.pass === true && receipt.suite === suite && receipt.unit === unit) {
      return { hit: true, exact: true, key, durationMs: receipt.durationMs ?? trace.durationMs ?? 0 };
    }

    // Slow path: if any changed JS dependency has recorded dead ranges, check whether all
    // edits stay strictly inside balanced unexecuted `{ ... }` bodies.
    const covDeps = trace.covDeps;
    if (covDeps && typeof covDeps === 'object' && Object.keys(covDeps).length) {
      const ctx = checkCtx || this.createCheckContext();
      const overrides = new Map();
      for (const dep of trace.deps) {
        if (!dep.startsWith('file:')) continue;
        const rel = dep.slice(5);
        const cov = covDeps[rel];
        if (!cov || !cov.stamp || !Array.isArray(cov.dead) || !cov.dead.length) continue;
        const curStamp = snapshot.fileStamp(rel);
        if (curStamp === cov.stamp || curStamp === 'ABSENT') continue;
        const oldSrc = ctx.getBlob(cov.stamp);
        const newSrc = ctx.getCurrentFile(rel);
        if (oldSrc === null || newSrc === null) continue;
        if (matchesExecutedSkeleton(oldSrc, newSrc, cov.dead, rel, ctx.syntaxCache)) {
          overrides.set(rel, cov.stamp);
        }
      }
      if (overrides.size) {
        const covKey = computeDepsKey(suite, unit, trace.deps, snapshot, runtimeFp, overrides);
        const covReceipt = readJsonSafe(this.resultPath(covKey));
        if (covReceipt && covReceipt.pass === true && covReceipt.suite === suite && covReceipt.unit === unit) {
          return { hit: true, exact: false, key: covKey, durationMs: covReceipt.durationMs ?? trace.durationMs ?? 0 };
        }
      }
    }

    return { hit: false, key, durationMs: trace.durationMs ?? null };
  }

  recordUnitPass(suite, unit, deps, repoWide, durationMs, snapshot, runtimeFp, commit = '', covDeps = null) {
    const cleanCov = (!repoWide && covDeps && Object.keys(covDeps).length) ? covDeps : undefined;
    if (cleanCov) {
      for (const [rel, info] of Object.entries(cleanCov)) {
        if (info && info.stamp) this.writeBlobIfMissing(info.stamp, rel);
      }
    }
    atomicWriteJson(this.tracePath(suite, unit), {
      suite,
      unit,
      deps,
      ...(cleanCov ? { covDeps: cleanCov } : {}),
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

  checkSmallSuite(suite, snapshot, extOpts = null) {
    const key = computeSmallSuiteKey(suite, snapshot, this.repoRoot, extOpts);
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
  sha256,
  globToRegExp,
  matchGlobs,
  buildTreeSnapshot,
  runtimeFingerprint,
  computeDepsKey,
  computeSmallSuiteKey,
  parseTraceFile,
  TestCache,
};

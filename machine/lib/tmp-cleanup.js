'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

function parsePositiveMs(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const n = Math.floor(Number(value));
  return value !== '' && value != null && Number.isFinite(n) && n >= 1
    ? Math.min(n, max)
    : fallback;
}

function createTmpCleanup(options = {}) {
  const tmpRoot = path.resolve(
    options.tmpRoot ||
      process.env.WHEELCHAIR_TMP_ROOT ||
      (process.platform === 'win32' ? os.tmpdir() : '/tmp'),
  );
  const uid =
    options.uid ??
    (typeof process.getuid === 'function' ? process.getuid() : null);
  const managedRoot = path.join(tmpRoot, uid !== null ? `wc-${uid}` : 'wc-tmp');
  const claudeRoot = uid !== null ? path.join(tmpRoot, `claude-${uid}`) : null;
  const managedGraceMs = parsePositiveMs(
    options.managedGraceMs,
    60000,
    2147483647,
  );
  const staleMs = parsePositiveMs(
    options.staleMs ?? process.env.WHEELCHAIR_TMP_STALE_MS,
    86400000,
  );
  const now = options.now || (() => Date.now());
  const log = options.log || (() => {});
  const firstSeenDead = new Map();
  const canonicalPath = (p) => {
    let current = path.resolve(p);
    let parts = [];
    while (true) {
      try {
        return path.join(fs.realpathSync(current), ...parts);
      } catch {
        const parent = path.dirname(current);
        if (parent === current) {
          return path.resolve(p);
        }
        parts.unshift(path.basename(current));
        current = parent;
      }
    }
  };
  const protectedPaths = Array.from(
    options.protectedPaths || [],
    canonicalPath,
  );
  const safeChild = (parent, name) =>
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    path.dirname(path.join(parent, name)) === parent;
  const owned = (stat) => uid === null || stat.uid === uid;
  const isSafeOwnedDir = (p) => {
    try {
      const s = fs.lstatSync(p);
      return s.isDirectory() && owned(s);
    } catch {
      return false;
    }
  };
  const sessionDirKey = (name) =>
    typeof name === 'string' &&
    /^[A-Za-z0-9._/-]+$/.test(name) &&
    !name.includes('..')
      ? crypto
          .createHash('sha256')
          .update(name.replace(/[.:]/g, '_'))
          .digest('hex')
          .slice(0, 12)
      : null;
  const sessionDir = (name) => {
    const key = sessionDirKey(name);
    return key ? path.join(managedRoot, key) : null;
  };
  function ensureSessionDir(name) {
    const dir = sessionDir(name);
    if (!dir) {
      return null;
    }
    try {
      fs.mkdirSync(managedRoot, { recursive: true, mode: 0o700 });
      if (!isSafeOwnedDir(managedRoot)) {
        throw new Error('unsafe managed root');
      }
      fs.mkdirSync(dir, { mode: 0o700, recursive: true });
      if (!isSafeOwnedDir(dir)) {
        throw new Error('unsafe session directory');
      }
      firstSeenDead.delete(sessionDirKey(name));
      return dir;
    } catch (error) {
      log(`temporary directory: ${error.message}`);
      return null;
    }
  }
  function safeRemoveTree(p, { skipSymlinks = false, skipLocks = false } = {}) {
    try {
      const s = fs.lstatSync(p);
      if (!owned(s)) {
        return false;
      }
      if (s.isSymbolicLink()) {
        if (skipSymlinks) {
          return false;
        }
        fs.unlinkSync(p);
        return true;
      }
      if (skipLocks && s.isFile() && p.endsWith('.lock')) {
        return false;
      }
      if (s.isDirectory()) {
        if ((s.mode & 0o700) !== 0o700) {
          fs.chmodSync(p, (s.mode & 0o777) | 0o700);
        }
        let complete = true;
        for (const name of fs.readdirSync(p)) {
          if (
            !safeChild(p, name) ||
            !safeRemoveTree(path.join(p, name), { skipSymlinks, skipLocks })
          ) {
            complete = false;
          }
        }
        if (!complete) {
          return false;
        }
        fs.rmdirSync(p);
      } else {
        fs.unlinkSync(p);
      }
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') {
        return true;
      }
      log(`temporary removal: ${error.message}`);
      return false;
    }
  }
  const alive = (pid, group = false) => {
    if (
      !Number.isInteger(pid) ||
      pid <= 0 ||
      (group && process.platform === 'win32')
    ) {
      return false;
    }
    try {
      process.kill(group ? -pid : pid, 0);
      return true;
    } catch (e) {
      return e.code === 'EPERM';
    }
  };
  function hasLiveTestRun(dir, { maxDepth = 32 } = {}) {
    const stack = [[dir, 0]];
    while (stack.length) {
      const [p, depth] = stack.pop();
      let s;
      try {
        s = fs.lstatSync(p);
      } catch {
        return true;
      }
      if (!s.isDirectory()) {
        continue;
      }
      if (/^wheelchair-test-run-/.test(path.basename(p))) {
        try {
          const owner = JSON.parse(
            fs.readFileSync(path.join(p, 'owner.json'), 'utf8'),
          );
          if (
            alive(owner.pid) ||
            (Array.isArray(owner.children) &&
              owner.children.some(
                (c) =>
                  c &&
                  (alive(c.pid) || (c.group === true && alive(c.pid, true))),
              ))
          ) {
            return true;
          }
        } catch {
          const m = path.basename(p).match(/^wheelchair-test-run-(\d+)-/);
          if (m && alive(Number(m[1]))) {
            return true;
          }
        }
      }
      try {
        for (const name of fs.readdirSync(p)) {
          if (!safeChild(p, name)) {
            return true;
          }
          const child = path.join(p, name);
          const childStat = fs.lstatSync(child);
          if (childStat.isDirectory()) {
            if (depth >= maxDepth) {
              return true;
            }
            stack.push([child, depth + 1]);
          }
        }
      } catch {
        return true;
      }
    }
    return false;
  }
  function newestMtimeMs(p, rootStat, { maxDepth = 32 } = {}) {
    if (!rootStat.isDirectory()) {
      return rootStat.mtimeMs;
    }
    let newest = Math.max(rootStat.mtimeMs, rootStat.ctimeMs);
    const stack = [[p, 0]];
    while (stack.length) {
      const [dir, depth] = stack.pop();
      try {
        for (const name of fs.readdirSync(dir)) {
          if (!safeChild(dir, name)) {
            return now();
          }
          const child = path.join(dir, name);
          const s = fs.lstatSync(child);
          newest = Math.max(newest, s.mtimeMs);
          if (now() - s.mtimeMs < staleMs) {
            return s.mtimeMs;
          }
          if (s.isDirectory()) {
            if (depth >= maxDepth) {
              return now();
            }
            stack.push([child, depth + 1]);
          }
        }
      } catch {
        return now();
      }
    }
    return newest;
  }
  function deadManagedMtimeMs(p, stat) {
    let newest = Math.max(stat.mtimeMs, stat.ctimeMs);
    if (stat.isDirectory()) {
      try {
        for (const name of fs.readdirSync(p).slice(0, 200)) {
          if (safeChild(p, name)) {
            newest = Math.max(newest, fs.lstatSync(path.join(p, name)).mtimeMs);
          }
        }
      } catch {
        return now();
      }
    }
    return newest;
  }
  function pruneStaleFiles(dir, { maxDepth = 32 } = {}) {
    const removed = [];
    function visit(parent, depth) {
      let names;
      try {
        names = fs.readdirSync(parent);
      } catch (e) {
        log(`temporary pruning: ${e.message}`);
        return;
      }
      for (const name of names) {
        if (!safeChild(parent, name)) {
          continue;
        }
        const p = path.join(parent, name);
        try {
          const s = fs.lstatSync(p);
          if (!owned(s) || s.isSymbolicLink()) {
            continue;
          }
          if (s.isFile() && now() - s.mtimeMs >= staleMs) {
            fs.unlinkSync(p);
            removed.push(p);
          } else if (s.isDirectory()) {
            if (depth < maxDepth) {
              visit(p, depth + 1);
            }
            if (
              now() - s.mtimeMs >= staleMs &&
              fs.readdirSync(p).length === 0
            ) {
              fs.rmdirSync(p);
              removed.push(p);
            }
          }
        } catch (e) {
          if (e.code !== 'ENOENT') {
            log(`temporary pruning: ${e.message}`);
          }
        }
      }
    }
    visit(dir, 1);
    return removed;
  }
  function sweep({ liveTmux, startingNames, holdManaged } = {}) {
    if (liveTmux === null) {
      return { skipped: true, removed: [] };
    }
    const names = [
      ...(liveTmux || []),
      ...(startingNames instanceof Map
        ? startingNames.keys()
        : startingNames || []),
    ];
    const liveKeys = new Set(names.map(sessionDirKey).filter(Boolean));
    const matchesLivePrefix = (entry) =>
      names.some((name) =>
        [name, name.replace(/[.:]/g, '_')].some(
          (n) =>
            entry === n || ['-', '.', '_'].some((c) => entry.startsWith(n + c)),
        ),
      );
    const removed = [];
    const each = (root, fn) => {
      let names;
      try {
        names = fs.readdirSync(root);
      } catch (e) {
        if (e.code !== 'ENOENT') {
          log(`temporary scan: ${e.message}`);
        }
        return;
      }
      for (const name of names) {
        try {
          if (safeChild(root, name)) {
            fn(name, path.join(root, name));
          }
        } catch (e) {
          log(`temporary scan: ${e.message}`);
        }
      }
    };
    // Scope A: managed session directories.
    if (isSafeOwnedDir(managedRoot)) {
      each(managedRoot, (name, p) => {
        const s = fs.lstatSync(p);
        if (!owned(s)) {
          return;
        }
        if (liveKeys.has(name)) {
          firstSeenDead.delete(name);
          const claude = path.join(p, 'claude-tmp');
          if (s.isDirectory() && isSafeOwnedDir(claude)) {
            for (const entry of pruneStaleFiles(claude)) {
              removed.push(entry);
            }
          }
          return;
        }
        if (!firstSeenDead.has(name)) {
          firstSeenDead.set(name, now());
          return;
        }
        if (
          now() - firstSeenDead.get(name) < managedGraceMs ||
          now() - deadManagedMtimeMs(p, s) < managedGraceMs ||
          (s.isDirectory() && hasLiveTestRun(p))
        ) {
          return;
        }
        // Consult custody immediately before removing this exact managed directory.
        // An unavailable custody check fails closed; the next sweep can retry.
        try { if (holdManaged && holdManaged(name, p) !== false) return; }
        catch (error) { log(`temporary custody check: ${error.message}`); return; }
        if (safeRemoveTree(p, { skipSymlinks: false })) {
          firstSeenDead.delete(name);
          removed.push(p);
        }
      });
    } else if (fs.existsSync(managedRoot)) {
      log('unsafe managed root');
    }
    // Scope B: recognized stray entries in the configured roots.
    for (const root of [
      tmpRoot,
      ...(options.extraStrayRoots || []).map((p) => path.resolve(p)),
    ]) {
      each(root, (name, p) => {
        if (
          name === path.basename(managedRoot) ||
          (claudeRoot && name === path.basename(claudeRoot)) ||
          name === 'wheelchair-full-run.lock' ||
          name === 'wheelchair-browser-tests' ||
          name === `wheelchair-browser-tests-${uid}` ||
          name.startsWith('wheelchair-test-run-')
        ) {
          return;
        }
        const s = fs.lstatSync(p);
        if (
          !owned(s) ||
          s.isSymbolicLink() ||
          (s.isFile() && name.endsWith('.lock'))
        ) {
          return;
        }
        const canonical = canonicalPath(p);
        if (
          protectedPaths.some(
            (protectedPath) =>
              protectedPath === canonical ||
              protectedPath.startsWith(canonical + path.sep),
          )
        ) {
          return;
        }
        if (
          matchesLivePrefix(name) ||
          !(
            /^wc-/.test(name) ||
            /^[A-Za-z0-9._-]+-verifier([._-].*)?$/.test(name) ||
            /^playwright([-_.]|$)/.test(name)
          )
        ) {
          return;
        }
        if (
          now() - newestMtimeMs(p, s) < staleMs ||
          (s.isDirectory() && hasLiveTestRun(p))
        ) {
          return;
        }
        if (safeRemoveTree(p, { skipSymlinks: true, skipLocks: true })) {
          removed.push(p);
        }
      });
    }
    // Scope C: stale files in the shared Claude directory.
    if (claudeRoot && isSafeOwnedDir(claudeRoot)) {
      for (const entry of pruneStaleFiles(claudeRoot)) {
        removed.push(entry);
      }
    } else if (claudeRoot && fs.existsSync(claudeRoot)) {
      log('unsafe Claude root');
    }
    return { skipped: false, removed };
  }
  return {
    managedRoot,
    claudeRoot,
    sessionDirKey,
    sessionDir,
    ensureSessionDir,
    safeRemoveTree,
    hasLiveTestRun,
    pruneStaleFiles,
    sweep,
  };
}
module.exports = { createTmpCleanup, parsePositiveMs };

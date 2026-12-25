'use strict';

// Lightweight Node preload hook (--require test-support/dep-tracer.js) that records every
// repository-internal file and directory read/imported/spawned by a test process (and its
// child Node processes via inherited NODE_OPTIONS + WHEELCHAIR_DEP_TRACE_FILE).
//
// Activated only when both WHEELCHAIR_DEP_TRACE_FILE and WHEELCHAIR_DEP_TRACE_ROOT are set.
// Completely silent and non-throwing so it never interferes with test output or exit codes.

const traceFile = process.env.WHEELCHAIR_DEP_TRACE_FILE;
const traceRootRaw = process.env.WHEELCHAIR_DEP_TRACE_ROOT;

if (traceFile && traceRootRaw) {
  try {
    const fs = require('node:fs');
    const path = require('node:path');
    const Module = require('node:module');
    const childProcess = require('node:child_process');

    const root = fs.realpathSync(traceRootRaw).replace(/\/+$/, '');
    const rootPrefix = root + path.sep;
    const origAppendFileSync = fs.appendFileSync.bind(fs);
    const seen = new Set();
    let repoWide = false;
    let pending = [];
    let inResolveDepth = 0;
    const loadingModuleFiles = new Map(); // rel -> active load depth
    const pid = process.pid;

    const IGNORED_PREFIXES = [
      'node_modules/',
      '.git/',
      'viewer/node_modules/',
      'viewer/test-results/',
      'viewer/test/.tmp/',
      'graphify-out/',
    ];

    function toRel(input) {
      if (!input) return null;
      let str;
      if (typeof input === 'string') str = input;
      else if (Buffer.isBuffer(input)) str = input.toString('utf8');
      else if (input instanceof URL && input.protocol === 'file:') {
        try { str = require('node:url').fileURLToPath(input); } catch { return null; }
      } else return null;
      if (!str || str.includes('\0')) return null;
      const abs = path.isAbsolute(str) ? path.normalize(str) : path.resolve(str);
      if (abs !== root && !abs.startsWith(rootPrefix)) return null;
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (!rel || rel === '.') return '';
      for (const prefix of IGNORED_PREFIXES) {
        if (rel === prefix.slice(0, -1) || rel.startsWith(prefix)) return null;
      }
      return rel;
    }

    function recordRaw(entry) {
      if (seen.has(entry)) return;
      seen.add(entry);
      pending.push(entry);
    }

    function record(kind, input) {
      const rel = toRel(input);
      if (rel === null) return;
      if (rel === '' && kind !== 'dir') return;
      recordRaw(`${kind}:${rel}`);
    }

    function recordFsAccess(kind, input) {
      const rel = toRel(input);
      if (rel === null) return;
      if (rel === '' && kind !== 'dir') return;
      recordRaw(`${kind}:${rel}`);
      if (kind === 'file' && inResolveDepth === 0 && !loadingModuleFiles.has(rel)) {
        recordRaw(`fsread:${rel}`);
      }
    }

    recordRaw(`pid:${pid}`);

    function markRepoWide() {
      if (repoWide) return;
      repoWide = true;
      const entry = 'repo:wide';
      if (!seen.has(entry)) {
        seen.add(entry);
        pending.push(entry);
      }
    }

    function flush() {
      if (!pending.length) return;
      const payload = pending.join('\n') + '\n';
      pending = [];
      try { origAppendFileSync(traceFile, payload); } catch {}
    }

    // 1. Module resolution (all require() calls, including transitive dependencies).
    const origResolve = Module._resolveFilename;
    Module._resolveFilename = function wrappedResolve(request, parent, isMain, options) {
      inResolveDepth++;
      let resolved;
      try {
        resolved = origResolve.call(this, request, parent, isMain, options);
      } finally {
        inResolveDepth--;
      }
      if (typeof resolved === 'string' && path.isAbsolute(resolved)) {
        const rel = toRel(resolved);
        if (rel) {
          recordRaw(`file:${rel}`);
          recordRaw(`req:${pid}:${rel}`);
        }
      }
      return resolved;
    };

    // Track internal fs.readFileSync inside Module._extensions so require() loads are
    // distinguished from explicit fs.readFile* source-text reads (e.g. lint/guard tests).
    for (const ext of ['.js', '.cjs']) {
      const origExt = Module._extensions[ext];
      if (typeof origExt !== 'function') continue;
      Module._extensions[ext] = function wrappedExt(mod, filename) {
        const rel = toRel(filename);
        if (rel) loadingModuleFiles.set(rel, (loadingModuleFiles.get(rel) || 0) + 1);
        try {
          return origExt.call(this, mod, filename);
        } finally {
          if (rel) {
            const next = (loadingModuleFiles.get(rel) || 1) - 1;
            if (next <= 0) loadingModuleFiles.delete(rel);
            else loadingModuleFiles.set(rel, next);
          }
        }
      };
    }

    const util = require('node:util');

    function copyCustomPromisify(orig, wrapped, beforeCall) {
      const sym = util.promisify && util.promisify.custom;
      if (sym && typeof orig[sym] === 'function') {
        const origCustom = orig[sym];
        wrapped[sym] = function wrappedCustom(...callArgs) {
          beforeCall(callArgs);
          return origCustom.apply(this, callArgs);
        };
      }
    }

    // 2. Filesystem reads, stats, opens, copies, and directory listings.
    const wrapSyncFirst = (obj, name, kind) => {
      const orig = obj[name];
      if (typeof orig !== 'function') return;
      const wrapped = function wrappedFs(...callArgs) {
        recordFsAccess(kind, callArgs[0]);
        return orig.apply(this, callArgs);
      };
      copyCustomPromisify(orig, wrapped, (callArgs) => recordFsAccess(kind, callArgs[0]));
      obj[name] = wrapped;
    };

    for (const fn of [
      'readFileSync', 'readFile', 'createReadStream', 'openSync', 'open',
      'statSync', 'stat', 'lstatSync', 'lstat', 'existsSync', 'accessSync', 'access',
      'realpathSync', 'realpath', 'readlinkSync', 'readlink', 'copyFileSync', 'copyFile',
    ]) {
      wrapSyncFirst(fs, fn, 'file');
    }
    for (const fn of ['readdirSync', 'readdir', 'opendirSync', 'opendir']) {
      wrapSyncFirst(fs, fn, 'dir');
    }
    if (fs.promises) {
      for (const fn of ['readFile', 'open', 'stat', 'lstat', 'access', 'realpath', 'readlink', 'copyFile']) {
        wrapSyncFirst(fs.promises, fn, 'file');
      }
      for (const fn of ['readdir', 'opendir']) {
        wrapSyncFirst(fs.promises, fn, 'dir');
      }
    }

    // 3. Subprocess tracking: record repo-internal scripts/args and flag repo-wide git scans.
    const GIT_WIDE_SUBCOMMANDS = new Set(['ls-files', 'ls-tree', 'diff', 'diff-tree', 'status', 'show', 'log']);
    const GIT_FLAGS_WITH_VAL = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']);
    const origExistsSync = fs.existsSync.bind(fs);
    function maybeRecordArg(str) {
      if (typeof str !== 'string' || !str || str.startsWith('-') || /[\s\r\n]/.test(str)) return;
      if (!path.isAbsolute(str) && !str.includes('/')) return;
      const abs = path.isAbsolute(str) ? path.normalize(str) : path.resolve(str);
      if (abs.startsWith(rootPrefix) && origExistsSync(abs)) record('file', abs);
    }
    function staticPathPrefix(pattern, baseDir) {
      if (!pattern || pattern.startsWith(':')) return null;
      const magicIdx = pattern.search(/[*?[\]]/);
      const head = magicIdx === -1 ? pattern : pattern.slice(0, magicIdx);
      const trimmed = head.replace(/\/+$/, '');
      if (!trimmed) return null;
      const abs = path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.resolve(baseDir, trimmed);
      const rel = toRel(abs);
      return rel && rel.length ? rel : null;
    }
    function inspectGitSpawn(list, opts) {
      let cwd = opts && opts.cwd ? String(opts.cwd) : process.cwd();
      let explicitGitDir = null;
      let i = 0;
      while (i < list.length) {
        const a = list[i];
        if (!a || !a.startsWith('-')) break;
        if (a === '-C' && list[i + 1]) { cwd = path.resolve(cwd, list[i + 1]); i += 2; continue; }
        if (a === '--git-dir' && list[i + 1]) { explicitGitDir = path.resolve(cwd, list[i + 1]); i += 2; continue; }
        if (a.startsWith('--git-dir=')) { explicitGitDir = path.resolve(cwd, a.slice('--git-dir='.length)); i++; continue; }
        if (GIT_FLAGS_WITH_VAL.has(a) && list[i + 1]) { i += 2; continue; }
        i++;
      }
      const subcmd = list[i];
      if (!subcmd) return;
      const rest = list.slice(i + 1);
      if (subcmd === 'clone') {
        // `git clone` reads its source argument, not cwd; only mark repoWide if cloning from inside repoRoot.
        const CLONE_VAL_FLAGS = new Set(['-o', '--origin', '-b', '--branch', '-u', '--upload-pack', '--reference', '--reference-if-able', '--depth', '--shallow-since', '--shallow-exclude', '--filter', '--separate-git-dir', '-j', '--jobs', '-c', '--config', '--template']);
        let src = null;
        for (let j = 0; j < rest.length; j++) {
          const tok = rest[j];
          if (tok === '--') { src = rest[j + 1] || null; break; }
          if (tok.startsWith('-')) { if (CLONE_VAL_FLAGS.has(tok)) j++; continue; }
          src = tok;
          break;
        }
        if (src && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(src) && toRel(path.resolve(cwd, src)) !== null) {
          markRepoWide();
        }
        return;
      }
      if (explicitGitDir && toRel(explicitGitDir) === null) return;
      const cwdRel = toRel(cwd);
      if (cwdRel === null) return;
      if (subcmd === 'ls-files') {
        const LS_VAL_FLAGS = new Set(['-x', '--exclude', '-X', '--exclude-from', '--exclude-per-directory', '--format', '--abbrev', '--with-tree']);
        const specs = [];
        let afterDash = false;
        for (let j = 0; j < rest.length; j++) {
          const tok = rest[j];
          if (!afterDash && tok === '--') { afterDash = true; continue; }
          if (!afterDash && tok.startsWith('-')) { if (LS_VAL_FLAGS.has(tok)) j++; continue; }
          specs.push(tok);
        }
        if (specs.length) {
          const prefixes = specs.map((s) => staticPathPrefix(s, cwd));
          if (prefixes.every(Boolean)) {
            for (const p of prefixes) recordRaw(`tree:${p}`);
            return;
          }
        }
        markRepoWide();
        return;
      }
      if (GIT_WIDE_SUBCOMMANDS.has(subcmd)) markRepoWide();
    }
    function inspectSpawnArgs(callArgs) {
      const cmd = callArgs[0];
      const list = Array.isArray(callArgs[1]) ? callArgs[1] : [];
      const opts = Array.isArray(callArgs[1]) ? callArgs[2] : callArgs[1];
      maybeRecordArg(cmd);
      for (const a of list) maybeRecordArg(a);
      if (typeof cmd === 'string' && (cmd === 'git' || cmd.endsWith('/git'))) {
        inspectGitSpawn(list, opts);
      }
      flush();
    }

    for (const fn of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
      const orig = childProcess[fn];
      if (typeof orig !== 'function') continue;
      const wrapped = function wrappedSpawn(...callArgs) {
        inspectSpawnArgs(callArgs);
        return orig.apply(this, callArgs);
      };
      copyCustomPromisify(orig, wrapped, inspectSpawnArgs);
      childProcess[fn] = wrapped;
    }

    const origFork = childProcess.fork;
    if (typeof origFork === 'function') {
      childProcess.fork = function wrappedFork(...callArgs) {
        record('file', callArgs[0]);
        flush();
        return origFork.apply(this, callArgs);
      };
    }

    // Flush on exit (and periodically if long-running so killed children don't lose traces).
    // When NODE_V8_COVERAGE is active and a process handles SIGTERM/SIGINT itself (such as
    // viewer/server.js or machine/service.js), intercept process.emit without wrapping or
    // altering listener identities so coverage is flushed synchronously even if the test
    // harness later escalates to SIGKILL.
    if (process.env.NODE_V8_COVERAGE) {
      const v8 = require('node:v8');
      const flushAll = () => {
        flush();
        try { v8.takeCoverage(); } catch {}
      };
      const origEmit = process.emit;
      process.emit = function wrappedEmit(event, ...args) {
        if ((event === 'SIGTERM' || event === 'SIGINT') && process.listenerCount(event) > 0) {
          flushAll();
        }
        return origEmit.call(this, event, ...args);
      };
    }
    process.on('exit', flush);
    const interval = setInterval(flush, 500);
    if (typeof interval.unref === 'function') interval.unref();
  } catch {
    // Never break the host process if tracing fails to initialize.
  }
}

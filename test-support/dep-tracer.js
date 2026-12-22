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

    function record(kind, input) {
      const rel = toRel(input);
      if (rel === null) return;
      if (rel === '' && kind !== 'dir') return;
      const entry = `${kind}:${rel}`;
      if (seen.has(entry)) return;
      seen.add(entry);
      pending.push(entry);
    }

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
      const resolved = origResolve.call(this, request, parent, isMain, options);
      if (typeof resolved === 'string' && path.isAbsolute(resolved)) record('file', resolved);
      return resolved;
    };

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
        record(kind, callArgs[0]);
        return orig.apply(this, callArgs);
      };
      copyCustomPromisify(orig, wrapped, (callArgs) => record(kind, callArgs[0]));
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
    const GIT_WIDE_SUBCOMMANDS = new Set(['ls-files', 'ls-tree', 'diff', 'diff-tree', 'status', 'clone', 'show', 'log']);
    const origExistsSync = fs.existsSync.bind(fs);
    function maybeRecordArg(str) {
      if (typeof str !== 'string' || !str || str.startsWith('-') || /[\s\r\n]/.test(str)) return;
      if (!path.isAbsolute(str) && !str.includes('/')) return;
      const abs = path.isAbsolute(str) ? path.normalize(str) : path.resolve(str);
      if (abs.startsWith(rootPrefix) && origExistsSync(abs)) record('file', abs);
    }
    function inspectSpawnArgs(callArgs) {
      const cmd = callArgs[0];
      const list = Array.isArray(callArgs[1]) ? callArgs[1] : [];
      const opts = Array.isArray(callArgs[1]) ? callArgs[2] : callArgs[1];
      maybeRecordArg(cmd);
      for (const a of list) maybeRecordArg(a);
      if (typeof cmd === 'string' && (cmd === 'git' || cmd.endsWith('/git'))) {
        let cwd = opts && opts.cwd ? String(opts.cwd) : process.cwd();
        for (let i = 0; i < list.length; i++) {
          if (list[i] === '-C' && list[i + 1]) { cwd = path.resolve(cwd, list[i + 1]); i++; }
        }
        const cwdRel = toRel(cwd);
        if (cwdRel !== null) {
          for (const a of list) {
            if (GIT_WIDE_SUBCOMMANDS.has(a)) { markRepoWide(); break; }
          }
        }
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
    process.on('exit', flush);
    const interval = setInterval(flush, 500);
    if (typeof interval.unref === 'function') interval.unref();
  } catch {
    // Never break the host process if tracing fails to initialize.
  }
}

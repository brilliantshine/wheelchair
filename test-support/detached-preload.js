'use strict';

const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const GATE_MAX_WAIT_MS = 2000;
const GATE_POLL_MS = 20;
const GATE_SCRIPT = 'i=0; while [ ! -f "$1" ]; do i=$((i+1)); if [ "$i" -ge 100 ]; then exit 1; fi; /bin/sleep 0.02; done; /bin/rm -f "$1" 2>/dev/null || true; shift; exec "$@"';
const GATE_SHELL_SCRIPT = 'i=0; while [ ! -f "$1" ]; do i=$((i+1)); if [ "$i" -ge 100 ]; then exit 1; fi; /bin/sleep 0.02; done; /bin/rm -f "$1" 2>/dev/null || true; shift; exec "$1" -c "$2"';

const forkGateFile = process.env.WHEELCHAIR_DETACHED_GATE_FILE;
const forkAnchorFile = process.env.WHEELCHAIR_DETACHED_ANCHOR_FILE;
if (forkGateFile) {
  delete process.env.WHEELCHAIR_DETACHED_GATE_FILE;
  delete process.env.WHEELCHAIR_DETACHED_ANCHOR_FILE;
  let anchorChild = null;
  if (forkAnchorFile) {
    const rawSecs = Number(process.env.WHEELCHAIR_SUPERVISED_ANCHOR_SECS);
    const anchorSecs = Number.isInteger(rawSecs) && rawSecs >= 30 ? rawSecs : 300;
    try {
      anchorChild = cp.spawn('/bin/sh', ['-p', '-c', ownership.ANCHOR_PROC_SCRIPT, '_', forkAnchorFile, String(anchorSecs)], {
        detached: false,
        stdio: 'ignore',
      });
      if (anchorChild && Number.isInteger(anchorChild.pid) && anchorChild.pid > 0) {
        anchorChild.unref();
      }
    } catch {}
  }
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + GATE_MAX_WAIT_MS;
  while (!fs.existsSync(forkGateFile)) {
    if (Date.now() >= deadline) {
      if (anchorChild && anchorChild.pid) {
        try { process.kill(anchorChild.pid, 'SIGKILL'); } catch {}
      }
      process.exit(1);
    }
    Atomics.wait(sleeper, 0, 0, GATE_POLL_MS);
  }
  try { fs.unlinkSync(forkGateFile); } catch {}
}

const registryDir = process.env[registry.REGISTRY_ENV];
const isWatchdog = process.env[registry.WATCHDOG_ROLE_ENV] === '1';

if (registryDir && !isWatchdog && !globalThis.__wheelchairDetachedPreloadInstalled) {
  globalThis.__wheelchairDetachedPreloadInstalled = true;
  let gateSeq = 0;

  const isCoordinator = process.execArgv.includes('--test') || process.argv.includes('--test');
  const scriptPath = process.argv[1];
  if (!isCoordinator && scriptPath && /\.(test|spec)\.[cm]?js$/i.test(scriptPath)) {
    const absFile = path.resolve(scriptPath);
    registry.registerActiveFile(registryDir, absFile, process.pid);
    process.once('exit', () => {
      registry.unregisterActiveFile(registryDir, process.pid);
    });
  }

  function nextGateFile() {
    const gatesDir = path.join(registryDir, 'gates');
    fs.mkdirSync(gatesDir, { recursive: true });
    return path.join(gatesDir, `gate-${process.pid}-${++gateSeq}`);
  }

  function getAnchorSecs() {
    const raw = Number(process.env.WHEELCHAIR_SUPERVISED_ANCHOR_SECS);
    return Number.isInteger(raw) && raw >= 30 ? raw : 300;
  }

  function registerAndRelease(child, command, kind, gateFile, anchorFile = null) {
    if (!child || !Number.isInteger(child.pid) || child.pid <= 0) return child;
    const launchId = process.env.WHEELCHAIR_SUPERVISED_LAUNCH_ID || null;
    let record;
    if (anchorFile) {
      const identity = ownership.acquireAnchoredGroupSync(child.pid, anchorFile, { launchId });
      if (identity) {
        record = registry.registerGroup(registryDir, child.pid, { command, kind, launchId, identity });
        if (record && gateFile) ownership.releaseGate(gateFile);
      }
    } else {
      record = registry.registerGroup(registryDir, child.pid, { command, kind, launchId });
      if (record && gateFile) ownership.releaseGate(gateFile);
    }
    if (record) {
      child.once('exit', () => {
        if (ownership.isOnlyAnchorAlive(record)) {
          ownership.stopAnchor(record);
        }
        if (ownership.isGroupStopped(record.pgid)) {
          registry.unregisterGroup(registryDir, record.pgid);
        } else {
          registry.refreshGroupMembers(registryDir, record.pgid);
        }
      });
    }
    return child;
  }

  function resolveDetachedCall(args, options) {
    let opts;
    let hasArgsSlot = false;
    if (args == null || Array.isArray(args)) {
      hasArgsSlot = true;
      opts = options && typeof options === 'object' && !Array.isArray(options) ? options : undefined;
    } else if (typeof args === 'object') {
      opts = args;
    }
    if (!opts || opts.detached !== true) return null;
    return { opts, argList: Array.isArray(args) ? args : [], hasArgsSlot };
  }

  const SHEBANG_READ_BYTES = 256;

  function probeShebangInterpreter(filePath, cwd, depth) {
    if (depth > 3) return 'inconclusive';
    let fd = -1;
    try {
      fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return 'inconclusive';
      const buf = Buffer.allocUnsafe(SHEBANG_READ_BYTES);
      const bytesRead = fs.readSync(fd, buf, 0, SHEBANG_READ_BYTES, 0);
      if (bytesRead < 2 || buf[0] !== 0x23 || buf[1] !== 0x21) {
        return 'executable';
      }
      const nl = buf.subarray(0, bytesRead).indexOf(0x0a, 2);
      if (nl === -1) {
        return 'inconclusive';
      }
      const lineBuf = buf.subarray(2, nl);
      const line = lineBuf.toString('utf8');
      if (!Buffer.from(line, 'utf8').equals(lineBuf)) {
        return 'inconclusive';
      }
      const trimmed = line.replace(/^[ \t]+/, '');
      if (!trimmed) return 'inconclusive';
      const match = trimmed.match(/^([^ \t]+)/);
      if (!match || !match[1]) return 'inconclusive';
      const interp = match[1];
      const interpPath = interp.startsWith('/') ? interp : composePath(cwd, interp);
      return probeExecutable(interpPath, cwd, depth + 1);
    } catch {
      return 'inconclusive';
    } finally {
      if (fd !== -1) {
        try { fs.closeSync(fd); } catch {}
      }
    }
  }

  function probeExecutable(filePath, cwd, depth = 0) {
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (err) {
      const code = err && err.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing';
      return 'inconclusive';
    }
    if (!stat.isFile()) return 'non-executable';
    try {
      fs.accessSync(filePath, fs.constants.X_OK);
    } catch (err) {
      const code = err && err.code;
      if (code === 'EACCES' || code === 'ENOENT' || code === 'ENOTDIR') return 'non-executable';
      return 'inconclusive';
    }
    return probeShebangInterpreter(filePath, cwd, depth);
  }

  function composePath(base, rel) {
    if (!rel) return base;
    if (rel.startsWith('/')) return rel;
    return base.endsWith('/') ? `${base}${rel}` : `${base}/${rel}`;
  }

  function resolveCwd(opts) {
    if (opts.cwd === undefined || opts.cwd === null) return { ok: true, cwd: process.cwd() };
    let rawCwd;
    if (typeof opts.cwd === 'string') {
      rawCwd = opts.cwd;
    } else if (Buffer.isBuffer(opts.cwd)) {
      rawCwd = opts.cwd.toString('utf8');
      if (!Buffer.from(rawCwd, 'utf8').equals(opts.cwd)) {
        return { ok: false, invalid: false };
      }
    } else if (opts.cwd instanceof URL) {
      try {
        rawCwd = require('node:url').fileURLToPath(opts.cwd);
      } catch {
        return { ok: false, invalid: true };
      }
    } else {
      return { ok: false, invalid: true };
    }
    if (!rawCwd) return { ok: true, cwd: process.cwd() };
    const cwd = rawCwd.startsWith('/') ? rawCwd : composePath(process.cwd(), rawCwd);
    let stat;
    try {
      stat = fs.statSync(cwd);
    } catch (err) {
      const code = err && err.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, invalid: true };
      return { ok: false, invalid: false };
    }
    if (!stat.isDirectory()) return { ok: false, invalid: true };
    return { ok: true, cwd };
  }

  function resolveRawSearchPath(opts) {
    try {
      if (opts.env === undefined || opts.env === null) {
        return { ok: true, searchPath: process.env.PATH === undefined ? '/bin:/usr/bin' : String(process.env.PATH) };
      }
      if (typeof opts.env !== 'object' || Array.isArray(opts.env)) {
        return { ok: false };
      }
      if (!('PATH' in opts.env)) {
        return { ok: true, searchPath: '/bin:/usr/bin' };
      }
      const desc = Object.getOwnPropertyDescriptor(opts.env, 'PATH');
      if (!desc || !desc.enumerable || 'get' in desc || 'set' in desc) {
        return { ok: false };
      }
      if (desc.value === undefined) {
        return { ok: true, searchPath: '/bin:/usr/bin' };
      }
      if (typeof desc.value !== 'string') {
        return { ok: false };
      }
      return { ok: true, searchPath: desc.value };
    } catch {
      return { ok: false };
    }
  }

  function classifySpawnTarget(command, opts) {
    if (typeof command !== 'string' || command.length === 0) return 'native';
    if (opts.shell !== undefined && opts.shell !== null && typeof opts.shell !== 'boolean' && typeof opts.shell !== 'string') {
      return 'native';
    }
    if (opts.argv0 !== undefined && opts.argv0 !== null) {
      if (typeof opts.argv0 !== 'string' || opts.argv0.includes('\0')) {
        return 'native';
      }
    }
    const cwdInfo = resolveCwd(opts);
    if (!cwdInfo.ok) {
      return cwdInfo.invalid ? 'native' : 'gate';
    }
    const cwd = cwdInfo.cwd;

    if (opts.uid !== undefined && opts.uid !== null) return 'gate';
    if (opts.gid !== undefined && opts.gid !== null) return 'gate';

    const pathInfo = resolveRawSearchPath(opts);
    if (!pathInfo.ok) return 'gate';

    const defaultShell = process.platform === 'android' ? '/system/bin/sh' : '/bin/sh';
    const target = typeof opts.shell === 'string' && opts.shell.length > 0
      ? opts.shell
      : (opts.shell === true ? defaultShell : command);

    if (target.includes('/') || (path.sep !== '/' && target.includes(path.sep))) {
      const candidate = target.startsWith('/') ? target : composePath(cwd, target);
      const probe = probeExecutable(candidate, cwd);
      return (probe === 'missing' || probe === 'non-executable') ? 'native' : 'gate';
    }

    for (const entry of pathInfo.searchPath.split(path.delimiter)) {
      const dir = entry === '' ? cwd : (entry.startsWith('/') ? entry : composePath(cwd, entry));
      const probe = probeExecutable(composePath(dir, target), cwd);
      if (probe === 'executable' || probe === 'inconclusive') {
        return 'gate';
      }
    }
    return 'native';
  }

  const origSpawn = cp.spawn;
  cp.spawn = function wrappedSpawn(command, args, options) {
    const resolved = resolveDetachedCall(args, options);
    if (!resolved) {
      return origSpawn.apply(this, arguments);
    }
    if (classifySpawnTarget(command, resolved.opts) === 'native') {
      const child = origSpawn.apply(this, arguments);
      if (child && Number.isInteger(child.pid) && child.pid > 0) {
        return registerAndRelease(child, command, 'detached-spawn', null, null);
      }
      return child;
    }
    const { opts, argList } = resolved;
    const gateFile = nextGateFile();
    const isChildWatchdog = Boolean(opts.env && opts.env[registry.WATCHDOG_ROLE_ENV] === '1');
    if (isChildWatchdog) {
      const gatedArgs = ['-p', '-c', GATE_SCRIPT, '_', gateFile, command, ...argList];
      const child = origSpawn.call(this, '/bin/sh', gatedArgs, opts);
      return registerAndRelease(child, command, 'detached-spawn', gateFile, null);
    }
    const anchorFile = `${gateFile}.anchor`;
    const argv0 = typeof opts.argv0 === 'string' ? opts.argv0 : undefined;
    const wrapped = ownership.buildAnchoredSpawn(command, argList, {
      gateFile,
      anchorFile,
      anchorSecs: getAnchorSecs(),
      shell: opts.shell,
      argv0,
    });
    const spawnOpts = (opts.shell || argv0 !== undefined)
      ? { ...opts, shell: false, argv0: undefined }
      : opts;
    const child = origSpawn.call(this, wrapped.command, wrapped.args, spawnOpts);
    return registerAndRelease(child, command, 'detached-spawn', gateFile, anchorFile);
  };

  const origFork = cp.fork;
  cp.fork = function wrappedFork(modulePath, args, options) {
    const resolved = resolveDetachedCall(args, options);
    if (!resolved) {
      return origFork.apply(this, arguments);
    }
    const { opts, hasArgsSlot } = resolved;
    const gateFile = nextGateFile();
    const anchorFile = `${gateFile}.anchor`;
    const forkEnv = {
      ...(opts.env || process.env),
      [registry.REGISTRY_ENV]: registryDir,
      WHEELCHAIR_DETACHED_GATE_FILE: gateFile,
      WHEELCHAIR_DETACHED_ANCHOR_FILE: anchorFile,
      WHEELCHAIR_SUPERVISED_ANCHOR_SECS: String(getAnchorSecs()),
    };
    if (process.env.WHEELCHAIR_SUPERVISED_LAUNCH_ID && forkEnv.WHEELCHAIR_SUPERVISED_LAUNCH_ID === undefined) {
      forkEnv.WHEELCHAIR_SUPERVISED_LAUNCH_ID = process.env.WHEELCHAIR_SUPERVISED_LAUNCH_ID;
    }
    if (process.env[registry.TEST_RUN_DIR_ENV] && forkEnv[registry.TEST_RUN_DIR_ENV] === undefined) {
      forkEnv[registry.TEST_RUN_DIR_ENV] = process.env[registry.TEST_RUN_DIR_ENV];
    }
    if (process.env.WHEELCHAIR_SUPERVISED_LABEL && forkEnv.WHEELCHAIR_SUPERVISED_LABEL === undefined) {
      forkEnv.WHEELCHAIR_SUPERVISED_LABEL = process.env.WHEELCHAIR_SUPERVISED_LABEL;
    }
    forkEnv.NODE_OPTIONS = registry.buildNodeOptions(forkEnv.NODE_OPTIONS, __filename, { prepend: true });
    const forkOpts = { ...opts, env: forkEnv };
    const child = hasArgsSlot
      ? origFork.call(this, modulePath, args, forkOpts)
      : origFork.call(this, modulePath, forkOpts);
    return registerAndRelease(child, modulePath, 'detached-fork', gateFile, anchorFile);
  };

  syncBuiltinESMExports();
}

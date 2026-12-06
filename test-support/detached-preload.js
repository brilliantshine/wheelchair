'use strict';

const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const GATE_MAX_WAIT_MS = 2000;
const GATE_POLL_MS = 20;
const GATE_SCRIPT = 'i=0; while [ ! -f "$1" ]; do i=$((i+1)); if [ "$i" -ge 100 ]; then exit 1; fi; sleep 0.02; done; rm -f "$1"; shift; exec "$@"';
const GATE_SHELL_SCRIPT = 'i=0; while [ ! -f "$1" ]; do i=$((i+1)); if [ "$i" -ge 100 ]; then exit 1; fi; sleep 0.02; done; rm -f "$1"; shift; exec "$1" -c "$2"';

const forkGateFile = process.env.WHEELCHAIR_DETACHED_GATE_FILE;
if (forkGateFile) {
  delete process.env.WHEELCHAIR_DETACHED_GATE_FILE;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + GATE_MAX_WAIT_MS;
  while (!fs.existsSync(forkGateFile)) {
    if (Date.now() >= deadline) process.exit(1);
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

  function registerAndRelease(child, command, kind, gateFile) {
    if (!child || !Number.isInteger(child.pid) || child.pid <= 0) return child;
    const record = registry.registerGroup(registryDir, child.pid, { command, kind });
    if (record && gateFile) {
      try { fs.writeFileSync(gateFile, '1'); } catch {}
    }
    if (record) {
      child.once('exit', () => {
        if (ownership.isGroupStopped(record.pgid)) {
          registry.unregisterGroup(registryDir, record.pgid);
        } else {
          registry.refreshGroupMembers(registryDir, record.pgid);
        }
      });
    }
    return child;
  }

  const origSpawn = cp.spawn;
  cp.spawn = function wrappedSpawn(command, args, options) {
    const hasArgs = Array.isArray(args);
    const opts = hasArgs ? options : (args && typeof args === 'object' ? args : undefined);
    if (!opts || opts.detached !== true) {
      return origSpawn.apply(this, arguments);
    }
    const gateFile = nextGateFile();
    const argList = hasArgs ? args : [];
    let child;
    if (opts.shell) {
      const shellBin = typeof opts.shell === 'string' ? opts.shell : '/bin/sh';
      const shellCmd = argList.length ? `${command} ${argList.join(' ')}` : String(command);
      const gatedArgs = ['-c', GATE_SHELL_SCRIPT, '_', gateFile, shellBin, shellCmd];
      child = origSpawn.call(this, '/bin/sh', gatedArgs, { ...opts, shell: false });
    } else {
      const gatedArgs = ['-c', GATE_SCRIPT, '_', gateFile, command, ...argList];
      child = origSpawn.call(this, '/bin/sh', gatedArgs, opts);
    }
    return registerAndRelease(child, command, 'detached-spawn', gateFile);
  };

  const origFork = cp.fork;
  cp.fork = function wrappedFork(modulePath, args, options) {
    const hasArgs = Array.isArray(args);
    const opts = hasArgs ? options : (args && typeof args === 'object' ? args : undefined);
    if (!opts || opts.detached !== true) {
      return origFork.apply(this, arguments);
    }
    const gateFile = nextGateFile();
    const forkOpts = {
      ...opts,
      env: { ...(opts.env || process.env), WHEELCHAIR_DETACHED_GATE_FILE: gateFile },
    };
    const child = hasArgs
      ? origFork.call(this, modulePath, args, forkOpts)
      : origFork.call(this, modulePath, forkOpts);
    return registerAndRelease(child, modulePath, 'detached-fork', gateFile);
  };

  const origExecFile = cp.execFile;
  cp.execFile = function wrappedExecFile(file, args, options, callback) {
    let argList = [];
    let opts;
    let cb;
    if (Array.isArray(args)) {
      argList = args;
      if (typeof options === 'function') cb = options;
      else {
        opts = options && typeof options === 'object' ? options : undefined;
        if (typeof callback === 'function') cb = callback;
      }
    } else if (typeof args === 'function') {
      cb = args;
    } else if (args && typeof args === 'object') {
      opts = args;
      if (typeof options === 'function') cb = options;
    }
    if (!opts || opts.detached !== true) {
      return origExecFile.apply(this, arguments);
    }
    const gateFile = nextGateFile();
    const gatedArgs = ['-c', GATE_SCRIPT, '_', gateFile, file, ...argList];
    const callArgs = ['/bin/sh', gatedArgs, opts];
    if (cb) callArgs.push(cb);
    const child = origExecFile.apply(this, callArgs);
    return registerAndRelease(child, file, 'detached-execFile', gateFile);
  };

  const origExec = cp.exec;
  cp.exec = function wrappedExec(command, options, callback) {
    const opts = options && typeof options === 'object' ? options : undefined;
    const cb = typeof options === 'function' ? options : callback;
    if (!opts || opts.detached !== true) {
      return origExec.apply(this, arguments);
    }
    const gateFile = nextGateFile();
    const shellBin = typeof opts.shell === 'string' ? opts.shell : '/bin/sh';
    const gatedArgs = ['-c', GATE_SHELL_SCRIPT, '_', gateFile, shellBin, String(command)];
    const callArgs = ['/bin/sh', gatedArgs, { ...opts, shell: false }];
    if (cb) callArgs.push(cb);
    const child = origExecFile.apply(this, callArgs);
    return registerAndRelease(child, command, 'detached-exec', gateFile);
  };

  syncBuiltinESMExports();
}

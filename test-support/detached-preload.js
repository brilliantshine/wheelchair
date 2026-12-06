'use strict';

const cp = require('node:child_process');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const registryDir = process.env[registry.REGISTRY_ENV];
const isWatchdog = process.env[registry.WATCHDOG_ROLE_ENV] === '1';

if (registryDir && !isWatchdog && !globalThis.__wheelchairDetachedPreloadInstalled) {
  globalThis.__wheelchairDetachedPreloadInstalled = true;

  const isCoordinator = process.execArgv.includes('--test') || process.argv.includes('--test');
  const scriptPath = process.argv[1];
  if (!isCoordinator && scriptPath && /\.(test|spec)\.[cm]?js$/i.test(scriptPath)) {
    const absFile = path.resolve(scriptPath);
    registry.registerActiveFile(registryDir, absFile, process.pid);
    process.once('exit', () => {
      registry.unregisterActiveFile(registryDir, process.pid);
    });
  }

  function trackDetachedChild(child, command, kind) {
    if (!child || !Number.isInteger(child.pid) || child.pid <= 0) return child;
    const record = registry.registerGroup(registryDir, child.pid, { command, kind });
    if (record) {
      child.once('exit', () => {
        if (ownership.isGroupStopped(record.pgid)) {
          registry.unregisterGroup(registryDir, record.pgid);
        }
      });
    }
    return child;
  }

  const origSpawn = cp.spawn;
  cp.spawn = function wrappedSpawn(command, args, options) {
    const opts = Array.isArray(args) ? options : (args && typeof args === 'object' ? args : undefined);
    const child = origSpawn.apply(this, arguments);
    if (opts && opts.detached === true) {
      trackDetachedChild(child, command, 'detached-spawn');
    }
    return child;
  };

  const origFork = cp.fork;
  cp.fork = function wrappedFork(modulePath, args, options) {
    const opts = Array.isArray(args) ? options : (args && typeof args === 'object' ? args : undefined);
    const child = origFork.apply(this, arguments);
    if (opts && opts.detached === true) {
      trackDetachedChild(child, modulePath, 'detached-fork');
    }
    return child;
  };

  const origExecFile = cp.execFile;
  cp.execFile = function wrappedExecFile(file, args, options, callback) {
    let opts;
    if (Array.isArray(args)) {
      opts = typeof options === 'object' ? options : undefined;
    } else if (args && typeof args === 'object') {
      opts = args;
    }
    const child = origExecFile.apply(this, arguments);
    if (opts && opts.detached === true) {
      trackDetachedChild(child, file, 'detached-execFile');
    }
    return child;
  };

  const origExec = cp.exec;
  cp.exec = function wrappedExec(command, options, callback) {
    const opts = options && typeof options === 'object' ? options : undefined;
    const child = origExec.apply(this, arguments);
    if (opts && opts.detached === true) {
      trackDetachedChild(child, command, 'detached-exec');
    }
    return child;
  };

  syncBuiltinESMExports();
}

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
      anchorChild = cp.spawn('/bin/sh', ['-c', ownership.ANCHOR_PROC_SCRIPT, '_', forkAnchorFile, String(anchorSecs)], {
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

  const origSpawn = cp.spawn;
  cp.spawn = function wrappedSpawn(command, args, options) {
    const hasArgs = Array.isArray(args);
    const opts = hasArgs ? options : (args && typeof args === 'object' ? args : undefined);
    if (!opts || opts.detached !== true) {
      return origSpawn.apply(this, arguments);
    }
    const gateFile = nextGateFile();
    const argList = hasArgs ? args : [];
    const isChildWatchdog = Boolean(opts.env && opts.env[registry.WATCHDOG_ROLE_ENV] === '1');
    if (isChildWatchdog) {
      const gatedArgs = ['-c', GATE_SCRIPT, '_', gateFile, command, ...argList];
      const child = origSpawn.call(this, '/bin/sh', gatedArgs, opts);
      return registerAndRelease(child, command, 'detached-spawn', gateFile, null);
    }
    const anchorFile = `${gateFile}.anchor`;
    const wrapped = ownership.buildAnchoredSpawn(command, argList, {
      gateFile,
      anchorFile,
      anchorSecs: getAnchorSecs(),
      shell: opts.shell,
    });
    const child = origSpawn.call(this, wrapped.command, wrapped.args, opts.shell ? { ...opts, shell: false } : opts);
    return registerAndRelease(child, command, 'detached-spawn', gateFile, anchorFile);
  };

  function hasPreloadArg(execArgv, preloadPath) {
    for (let i = 0; i < execArgv.length; i++) {
      const arg = execArgv[i];
      if ((arg === '--require' || arg === '-r') && execArgv[i + 1] === preloadPath) return true;
      if (arg === `--require=${preloadPath}` || arg === `-r=${preloadPath}`) return true;
    }
    return false;
  }

  const origFork = cp.fork;
  cp.fork = function wrappedFork(modulePath, args, options) {
    const hasArgs = Array.isArray(args);
    const opts = hasArgs ? options : (args && typeof args === 'object' ? args : undefined);
    if (!opts || opts.detached !== true) {
      return origFork.apply(this, arguments);
    }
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
    forkEnv.NODE_OPTIONS = registry.buildNodeOptions(forkEnv.NODE_OPTIONS, __filename);
    const baseExecArgv = Array.isArray(opts.execArgv) ? opts.execArgv : process.execArgv;
    const forkExecArgv = hasPreloadArg(baseExecArgv, __filename)
      ? baseExecArgv
      : ['--require', __filename, ...baseExecArgv];
    const forkOpts = { ...opts, env: forkEnv, execArgv: forkExecArgv };
    const child = hasArgs
      ? origFork.call(this, modulePath, args, forkOpts)
      : origFork.call(this, modulePath, forkOpts);
    return registerAndRelease(child, modulePath, 'detached-fork', gateFile, anchorFile);
  };

  syncBuiltinESMExports();
}

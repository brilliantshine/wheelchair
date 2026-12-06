#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

function parsePositiveInt(value, flag) {
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(String(value || '')) || number > 2_147_483_647) {
    throw new Error(`${flag} must be an integer from 1 through 2147483647`);
  }
  return number;
}

function parseNonNegativeInt(value, flag) {
  if (!/^\d+$/.test(String(value || ''))) {
    throw new Error(`${flag} must be a non-negative integer`);
  }
  return Number(value);
}

function parseArgs(argv) {
  let timeoutMs = null;
  let label = null;
  let ownerPid = process.ppid;
  let lockFd = null;
  let setupPath = null;
  let finalizePath = null;
  let graceMs = process.env.WHEELCHAIR_SUPERVISED_GRACE_MS
    ? parsePositiveInt(process.env.WHEELCHAIR_SUPERVISED_GRACE_MS, 'WHEELCHAIR_SUPERVISED_GRACE_MS')
    : 2000;

  let i = 0;
  for (; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      i++;
      break;
    }
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--timeout-ms') {
      timeoutMs = parsePositiveInt(next(), '--timeout-ms');
    } else if (arg === '--label') {
      label = next();
      if (!label) throw new Error('--label must be non-empty');
    } else if (arg === '--owner-pid') {
      ownerPid = parsePositiveInt(next(), '--owner-pid');
    } else if (arg === '--lock-fd') {
      lockFd = parseNonNegativeInt(next(), '--lock-fd');
    } else if (arg === '--setup') {
      setupPath = path.resolve(next());
    } else if (arg === '--finalize') {
      finalizePath = path.resolve(next());
    } else if (arg === '--grace-ms') {
      graceMs = parsePositiveInt(next(), '--grace-ms');
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }

  if (timeoutMs === null) throw new Error('--timeout-ms is required');
  if (!label) throw new Error('--label is required');
  const cmd = argv.slice(i);
  if (cmd.length === 0) throw new Error('missing command after --');

  return {
    timeoutMs,
    label,
    ownerPid,
    lockFd,
    setupPath,
    finalizePath,
    graceMs,
    command: cmd[0],
    args: cmd.slice(1),
  };
}

function signalExitCode(signal) {
  const map = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
  return map[signal] || 1;
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`supervised-run: ${error.message}\n`);
    process.stderr.write('usage: node test-support/supervised-run.js --timeout-ms <ms> --label <label> [--owner-pid <pid>] [--lock-fd <fd>] [--setup <path>] [--finalize <path>] -- <command> [args...]\n');
    process.exit(2);
  }

  const ownerIdentity = ownership.captureIdentity(parsed.ownerPid, { group: false });
  if (!ownerIdentity) {
    process.stderr.write(`supervised-run: owner pid ${parsed.ownerPid} is not alive\n`);
    process.exit(1);
  }

  const outerRegistryDir = process.env[registry.REGISTRY_ENV] || null;
  const registryDir = registry.createRegistry();
  const watchdogPath = path.resolve(__dirname, 'supervised-watchdog.js');
  const preloadPath = path.resolve(__dirname, 'detached-preload.js');

  const config = {
    registryDir,
    outerRegistryDir,
    ownerIdentity,
    label: parsed.label,
    timeoutMs: parsed.timeoutMs,
    graceMs: parsed.graceMs,
    lockFd: parsed.lockFd,
    setupPath: parsed.setupPath,
    finalizePath: parsed.finalizePath,
    command: parsed.command,
    args: parsed.args,
    commandCwd: process.cwd(),
    preloadPath,
  };

  const watchdogEnv = { ...process.env };
  watchdogEnv[registry.WATCHDOG_ROLE_ENV] = '1';

  const stdio = [
    'ignore',
    'pipe',
    'pipe',
    'ipc',
    parsed.lockFd !== null ? parsed.lockFd : 'ignore',
  ];

  const watchdog = spawn(process.execPath, [watchdogPath, JSON.stringify(config)], {
    cwd: os.tmpdir(),
    env: watchdogEnv,
    detached: true,
    stdio,
  });

  if (parsed.lockFd !== null) {
    try { fs.closeSync(parsed.lockFd); } catch {}
  }

  watchdog.stdout.pipe(process.stdout);
  watchdog.stderr.pipe(process.stderr);

  let doneExitCode = null;
  let cancelling = false;

  watchdog.on('message', msg => {
    if (msg && msg.type === 'done' && typeof msg.exitCode === 'number') {
      doneExitCode = msg.exitCode;
    }
  });

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      if (cancelling) return;
      cancelling = true;
      const code = signalExitCode(sig);
      try {
        if (watchdog.connected) {
          watchdog.send({ type: 'cancel', reason: sig, exitCode: code });
          return;
        }
      } catch {}
      if (watchdog.pid) {
        try { process.kill(watchdog.pid, sig); } catch {}
      }
    });
  }

  watchdog.once('error', error => {
    process.stderr.write(`supervised-run: failed to start watchdog: ${error.message}\n`);
    registry.removeRegistry(registryDir);
    process.exit(1);
  });

  watchdog.once('close', (code, signal) => {
    const exitCode = doneExitCode !== null
      ? doneExitCode
      : (code !== null ? code : signalExitCode(signal));
    let pending = 2;
    const done = () => {
      if (--pending === 0) process.exit(exitCode);
    };
    const flush = stream => {
      try {
        if (!stream.destroyed && stream.writable) return stream.write('', done);
      } catch {}
      done();
    };
    flush(process.stdout);
    flush(process.stderr);
  });
}

main();

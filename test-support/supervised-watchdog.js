'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const DEFAULT_GRACE_MS = 2000;
const DEFAULT_KILL_WAIT_MS = 2000;
const DEFAULT_SCRIPT_TIMEOUT_MS = 30000;
const OWNER_POLL_MS = 200;

function safeWrite(stream, chunk) {
  try {
    if (!stream.destroyed && stream.writable) stream.write(chunk);
  } catch {}
}

process.stdout.on('error', () => {});
process.stderr.on('error', () => {});

function signalExitCode(signal) {
  const map = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
  return map[signal] || 1;
}

function isNodeTestCommand(command, args) {
  const base = path.basename(String(command || ''));
  if (base === 'node' || base === 'node.exe') {
    if (args.some(a => a === '--test' || a.startsWith('--test='))) return true;
    if (args.some(a => /\.(test|spec)\.[cm]?js$/i.test(a))) return true;
  }
  if (base === 'npm' || base === 'npm.cmd') {
    if (args.some(a => a === 'test' || a === 't')) return true;
  }
  if (base === 'bash' || base === 'sh') {
    if (args.some(a => /(?:^|\/)run\.sh$|--test|\.(test|spec)\.[cm]?js/i.test(String(a)))) return true;
  }
  return false;
}

function buildChildStdio(lockFd) {
  const maxFd = lockFd !== null ? Math.max(4, lockFd) : 3;
  const stdio = ['ignore', 'pipe', 'pipe'];
  for (let i = 3; i <= maxFd; i++) stdio.push('ignore');
  return stdio;
}

function buildNodeOptions(existing, preloadPath) {
  const escaped = String(preloadPath).replace(/(["\\])/g, '\\$1');
  const flag = `--require "${escaped}"`;
  if (!existing || !String(existing).trim()) return flag;
  if (String(existing).includes(preloadPath)) return String(existing);
  return `${String(existing).trim()} ${flag}`;
}

async function runBoundedScript(scriptPath, env, cwd, childStdio, timeoutMs, launchId, registryDir, onRecord) {
  let gateSeq = 0;
  const anchorSecs = Math.max(30, Math.ceil(timeoutMs / 1000) + 30);
  const useAnchor = Boolean(registryDir);
  const gatesDir = useAnchor ? path.join(registryDir, 'gates') : null;
  const gateFile = useAnchor ? path.join(gatesDir, `script-gate-${process.pid}-${++gateSeq}-${Date.now()}`) : null;
  const anchorFile = useAnchor ? `${gateFile}.anchor` : null;
  if (gatesDir) fs.mkdirSync(gatesDir, { recursive: true });
  const spawnSpec = useAnchor
    ? ownership.buildAnchoredSpawn('bash', [scriptPath], { gateFile, anchorFile, anchorSecs })
    : { command: 'bash', args: [scriptPath] };

  return new Promise(resolve => {
    let settled = false;
    let timedOut = false;
    let killTimer = null;
    const child = spawn(spawnSpec.command, spawnSpec.args, {
      cwd,
      env,
      detached: true,
      stdio: childStdio,
    });
    let record = child.pid ? ownership.captureIdentity(child.pid, { group: true, launchId }) : null;
    if (onRecord) onRecord(record);
    child.stdout.on('data', chunk => safeWrite(process.stdout, chunk));
    child.stderr.on('data', chunk => safeWrite(process.stderr, chunk));

    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      clearTimeout(killTimer);
      if (onRecord) onRecord(null);
      resolve(result);
    };

    const deadlineTimer = setTimeout(() => {
      timedOut = true;
      safeWrite(process.stderr, `supervised-run: script ${scriptPath} timed out after ${timeoutMs}ms\n`);
      if (record) {
        ownership.snapshotGroupMembers(record);
        ownership.signalVerified(record, 'SIGTERM');
      }
      killTimer = setTimeout(() => {
        if (record) ownership.signalVerified(record, 'SIGKILL');
      }, 1000);
    }, timeoutMs);

    child.once('error', error => {
      finish({ code: 1, signal: null, timedOut, error });
    });
    child.once('exit', (code, signal) => {
      if (record && !ownership.isGroupStopped(record.pgid)) {
        ownership.signalVerified(record, 'SIGKILL');
        ownership.waitStoppedSync([record], 1000);
      }
      finish({ code: code ?? (signal ? signalExitCode(signal) : 1), signal, timedOut, error: null });
    });

    if (useAnchor && child.pid) {
      ownership.acquireAnchoredGroupAsync(child.pid, anchorFile, { launchId, isCancelled: () => settled })
        .then(anchored => {
          if (!settled && anchored) {
            record = anchored;
            if (onRecord) onRecord(record);
            ownership.releaseGate(gateFile);
          }
        })
        .catch(() => {});
    }
  });
}

async function main() {
  const config = JSON.parse(process.argv[2]);
  const {
    registryDir,
    outerRegistryDir,
    ownerIdentity,
    label,
    timeoutMs,
    graceMs = DEFAULT_GRACE_MS,
    killWaitMs = DEFAULT_KILL_WAIT_MS,
    lockFd,
    setupPath,
    finalizePath,
    command,
    args,
    commandCwd,
    preloadPath,
  } = config;

  if (lockFd !== null && lockFd !== 4) {
    try { fs.closeSync(lockFd); } catch {}
  }

  const stateDir = path.join(registryDir, 'state');
  const childStdio = buildChildStdio(lockFd);
  const selfIdentity = ownership.captureIdentity(process.pid, { group: true });

  if (outerRegistryDir && outerRegistryDir !== registryDir && selfIdentity) {
    registry.registerNestedWatchdog(outerRegistryDir, {
      watchdogPid: process.pid,
      watchdogStart: selfIdentity.start,
      pgid: process.pid,
      registryDir,
      label,
      registeredAt: Date.now(),
    });
  }

  const meta = {
    watchdogPid: process.pid,
    watchdogStart: selfIdentity ? selfIdentity.start : null,
    ownerPid: ownerIdentity ? ownerIdentity.pid : null,
    ownerStart: ownerIdentity ? ownerIdentity.start : null,
    label,
    timeoutMs,
    commandPid: null,
    commandStart: null,
    commandIdentity: null,
    startedAt: Date.now(),
    state: 'starting',
  };
  registry.writeMeta(registryDir, meta);

  const sendIpc = msg => {
    try {
      if (process.connected) process.send(msg);
    } catch {}
  };

  sendIpc({ type: 'ready', watchdogPid: process.pid, registryDir });

  let shuttingDown = false;
  let commandFinished = false;
  let commandChild = null;
  let commandRecord = null;
  let activeScriptRecord = null;
  let lastBrowserActivity = null;
  let stdoutLineBuf = '';
  let finalExitCode = null;
  let deadlineTimer = null;
  let ownerPollTimer = null;
  let shutdownPromise = null;

  const launchId = crypto.randomUUID();
  const anchorSecs = Math.max(30, Math.ceil((timeoutMs + graceMs + killWaitMs) / 1000) + 30);
  const childEnv = { ...process.env };
  delete childEnv[registry.WATCHDOG_ROLE_ENV];
  childEnv[registry.REGISTRY_ENV] = registryDir;
  childEnv[registry.TEST_RUN_DIR_ENV] = stateDir;
  childEnv.WHEELCHAIR_SUPERVISED_LABEL = label;
  childEnv.WHEELCHAIR_SUPERVISED_LAUNCH_ID = launchId;
  childEnv.WHEELCHAIR_SUPERVISED_ANCHOR_SECS = String(anchorSecs);
  childEnv.NODE_OPTIONS = buildNodeOptions(childEnv.NODE_OPTIONS, preloadPath);

  function isTargetStopped(t) {
    if (!t || !Number.isInteger(t.pid)) return true;
    return t.group ? ownership.isGroupStopped(t.pgid || t.pid) : ownership.isStopped(t.pid);
  }

  function isTargetGracefullyStopped(t) {
    if (isTargetStopped(t)) return true;
    return Boolean(t && t.group && ownership.isOnlyAnchorAlive(t));
  }

  function collectOwnershipTree(rootRegDir, visited = new Set(), out = new Map()) {
    if (!rootRegDir) return out;
    const resolved = path.resolve(rootRegDir);
    if (visited.has(resolved)) return out;
    visited.add(resolved);

    const addTarget = t => {
      if (!t || !Number.isInteger(t.pid) || t.pid <= 0) return;
      const key = `${t.group ? 'g' : 'p'}:${t.pgid || t.pid}:${t.start || ''}`;
      if (!out.has(key)) out.set(key, t);
    };

    const dirMeta = registry.readMeta(resolved);
    if (dirMeta) {
      if (dirMeta.activeScriptIdentity) addTarget(dirMeta.activeScriptIdentity);
      if (dirMeta.commandIdentity) addTarget(dirMeta.commandIdentity);
    }
    for (const g of registry.listRegisteredGroups(resolved)) {
      addTarget(g);
    }
    for (const w of registry.listNestedWatchdogs(resolved)) {
      addTarget({
        pid: w.watchdogPid,
        pgid: w.pgid || w.watchdogPid,
        start: w.watchdogStart,
        group: true,
        registryDir: w.registryDir,
      });
      if (w.registryDir) {
        collectOwnershipTree(w.registryDir, visited, out);
      }
    }
    return out;
  }

  async function cleanupOwnedWork(sendTermFirst = true) {
    const preTermMap = new Map();
    const addLocal = t => {
      if (!t || !Number.isInteger(t.pid) || t.pid <= 0) return;
      const key = `${t.group ? 'g' : 'p'}:${t.pgid || t.pid}:${t.start || ''}`;
      if (!preTermMap.has(key)) preTermMap.set(key, t);
    };
    if (activeScriptRecord) addLocal(activeScriptRecord);
    if (commandRecord) addLocal(commandRecord);
    collectOwnershipTree(registryDir, new Set(), preTermMap);

    const preTermTargets = [...preTermMap.values()];
    const anyGracefullyLive = preTermTargets.some(t => !isTargetGracefullyStopped(t));

    if (anyGracefullyLive && sendTermFirst) {
      for (const t of preTermTargets) {
        if (t.group) ownership.snapshotGroupMembers(t);
        if (!isTargetGracefullyStopped(t)) {
          ownership.signalVerified(t, 'SIGTERM');
        }
      }
      await ownership.waitStoppedAsync(preTermTargets, graceMs, { allowAnchorOnly: true });
    }

    // Reconcile after grace with pre-TERM snapshot so records are not lost if an inner watchdog died
    const mergedMap = new Map(preTermMap);
    collectOwnershipTree(registryDir, new Set(), mergedMap);
    const mergedTargets = [...mergedMap.values()];

    let killedAny = false;
    for (const t of mergedTargets) {
      if (!isTargetStopped(t)) {
        if (ownership.signalVerified(t, 'SIGKILL')) {
          killedAny = true;
        }
      }
    }

    if (killedAny || mergedTargets.some(t => !isTargetStopped(t))) {
      await ownership.waitStoppedAsync(mergedTargets, killWaitMs);
    }
    return mergedTargets.every(t => isTargetStopped(t));
  }

  function formatBrowserEntry(entry) {
    if (entry.project && entry.spec) return `[${entry.project}] ${entry.spec}`;
    return entry.project || entry.spec || 'unknown';
  }

  function formatTimeoutDiagnostic() {
    const activeFiles = registry.listActiveFiles(registryDir);
    const activeBrowsers = registry.listActiveBrowsers(registryDir);
    const hadActive = registry.hadAnyActiveFile(registryDir);
    const base = `supervised-run: ${label} timed out after ${timeoutMs}ms (status 124)`;
    if (activeFiles.length === 1) {
      return `${base}; active test file: ${activeFiles[0].file}\n`;
    }
    if (activeFiles.length > 1) {
      return `${base}; active test file candidates: ${activeFiles.map(f => f.file).join(', ')}\n`;
    }
    if (activeBrowsers.length === 1) {
      return `${base}; active browser project/spec: ${formatBrowserEntry(activeBrowsers[0])}\n`;
    }
    if (activeBrowsers.length > 1) {
      return `${base}; active browser project/spec candidates: ${activeBrowsers.map(formatBrowserEntry).join(', ')}\n`;
    }
    if (lastBrowserActivity) {
      return `${base}; active browser project/spec: ${formatBrowserEntry(lastBrowserActivity)}\n`;
    }
    if (hadActive) {
      return `${base}; no previously started test file was still active\n`;
    }
    if (isNodeTestCommand(command, args)) {
      return `${base}; startup stalled before any test file became active\n`;
    }
    return `${base}\n`;
  }

  function drainStream(stream, timeoutMs = 500) {
    if (!stream || stream.destroyed || stream.readableEnded) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(resolve, timeoutMs);
      const done = () => { clearTimeout(timer); resolve(); };
      stream.once('end', done);
      stream.once('close', done);
    });
  }

  function flushOut(stream, timeoutMs = 500) {
    if (!stream || stream.destroyed || !stream.writable) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(resolve, timeoutMs);
      try {
        stream.write('', () => { clearTimeout(timer); resolve(); });
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  const INTERRUPT_REASONS = new Set(['SIGTERM', 'SIGINT', 'SIGHUP', 'cancelled', 'owner-lost', 'caller-disconnected']);

  async function finalizeAndExit(reason, exitCode) {
    if (shutdownPromise) {
      if (INTERRUPT_REASONS.has(reason) && finalExitCode === 0 && typeof exitCode === 'number' && exitCode !== 0) {
        finalExitCode = exitCode;
      }
      return shutdownPromise;
    }
    shutdownPromise = (async () => {
      shuttingDown = true;
      clearTimeout(deadlineTimer);
      clearInterval(ownerPollTimer);

      if (finalExitCode === null) finalExitCode = exitCode;

      if (reason === 'timeout') {
        safeWrite(process.stderr, formatTimeoutDiagnostic());
      } else if (reason === 'owner-lost' || reason === 'caller-disconnected') {
        safeWrite(process.stderr, `supervised-run: ${label} cancelled (${reason})\n`);
      }

      const cleanupOk = await cleanupOwnedWork(true);
      if (!cleanupOk) {
        safeWrite(process.stderr, `supervised-run: ${label} cleanup failed to stop all owned processes\n`);
        if (finalExitCode === 0) finalExitCode = 1;
      }

      if (commandChild) {
        await Promise.all([drainStream(commandChild.stdout), drainStream(commandChild.stderr)]);
      }

      if (finalizePath) {
        const fin = await runBoundedScript(finalizePath, childEnv, commandCwd, childStdio, DEFAULT_SCRIPT_TIMEOUT_MS, launchId, registryDir);
        if (fin.error) {
          safeWrite(process.stderr, `supervised-run: finalize script error: ${fin.error.message}\n`);
          if (finalExitCode === 0) finalExitCode = 1;
        } else if (fin.timedOut || fin.code !== 0) {
          if (finalExitCode === 0) finalExitCode = fin.code || 1;
        }
      }

      if (outerRegistryDir && outerRegistryDir !== registryDir) {
        registry.unregisterNestedWatchdog(outerRegistryDir, process.pid);
      }
      registry.removeRegistry(registryDir);

      await Promise.all([flushOut(process.stdout), flushOut(process.stderr)]);
      sendIpc({ type: 'done', exitCode: finalExitCode });
      if (lockFd !== null) {
        try { fs.closeSync(4); } catch {}
      }
      process.exit(finalExitCode);
    })();
    return shutdownPromise;
  }

  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(sig, () => {
      finalizeAndExit(sig, signalExitCode(sig));
    });
  }

  process.on('message', msg => {
    if (msg && msg.type === 'cancel') {
      finalizeAndExit(msg.reason || 'cancelled', msg.exitCode || 1);
    }
  });

  process.on('disconnect', () => {
    if (!shuttingDown && !commandFinished) {
      finalizeAndExit('caller-disconnected', 1);
    }
  });

  if (!ownerIdentity || !ownership.verifyIdentity(ownerIdentity)) {
    await finalizeAndExit('owner-lost', 1);
    return;
  }

  let pollCount = 0;
  ownerPollTimer = setInterval(() => {
    if (shuttingDown) return;
    pollCount++;
    if (!ownership.procAvailable && pollCount % 5 !== 0) {
      if (!ownership.isAlive(ownerIdentity.pid)) {
        finalizeAndExit('owner-lost', 1);
      }
      return;
    }
    if (!ownership.verifyIdentity(ownerIdentity)) {
      finalizeAndExit('owner-lost', 1);
    }
  }, OWNER_POLL_MS);

  if (setupPath) {
    const setupRes = await runBoundedScript(setupPath, childEnv, commandCwd, childStdio, DEFAULT_SCRIPT_TIMEOUT_MS, launchId, registryDir, rec => {
      activeScriptRecord = rec;
      meta.activeScriptIdentity = rec || null;
      registry.writeMeta(registryDir, meta);
    });
    activeScriptRecord = null;
    meta.activeScriptIdentity = null;
    registry.writeMeta(registryDir, meta);
    if (setupRes.error || setupRes.timedOut || setupRes.code !== 0) {
      if (setupRes.error) {
        safeWrite(process.stderr, `supervised-run: setup script error: ${setupRes.error.message}\n`);
      }
      await finalizeAndExit('setup-failed', setupRes.code || 1);
      return;
    }
  }

  if (shuttingDown) return;

  deadlineTimer = setTimeout(() => {
    finalizeAndExit('timeout', 124);
  }, timeoutMs);

  const cmdGateFile = path.join(registryDir, 'gates', `cmd-gate-${process.pid}-${Date.now()}`);
  const cmdAnchorFile = `${cmdGateFile}.anchor`;
  const cmdSpawnSpec = ownership.buildAnchoredSpawn(command, args, { gateFile: cmdGateFile, anchorFile: cmdAnchorFile, anchorSecs });

  commandChild = spawn(cmdSpawnSpec.command, cmdSpawnSpec.args, {
    cwd: commandCwd,
    env: childEnv,
    detached: true,
    stdio: childStdio,
  });

  if (commandChild.pid) {
    commandRecord = ownership.captureIdentity(commandChild.pid, { group: true, launchId });
    meta.commandPid = commandChild.pid;
    meta.commandStart = commandRecord ? commandRecord.start : null;
    meta.commandIdentity = commandRecord;
    meta.state = 'running';
    registry.writeMeta(registryDir, meta);
  }

  commandChild.stdout.on('data', chunk => {
    safeWrite(process.stdout, chunk);
    stdoutLineBuf += chunk.toString('utf8');
    const lines = stdoutLineBuf.split(/\r?\n/);
    stdoutLineBuf = lines.pop() || '';
    for (const line of lines) {
      const m = line.match(/\[([^\]]+)\]\s+›\s+([^\s:]+(?::\d+:\d+)?)/);
      if (m) lastBrowserActivity = { project: m[1], spec: m[2] };
    }
  });
  commandChild.stderr.on('data', chunk => safeWrite(process.stderr, chunk));

  commandChild.once('error', error => {
    commandFinished = true;
    safeWrite(process.stderr, `supervised-run: failed to start ${command}: ${error.message}\n`);
    finalizeAndExit('spawn-error', 1);
  });

  commandChild.once('exit', (code, signal) => {
    commandFinished = true;
    if (shuttingDown) return;
    const status = code !== null ? code : signalExitCode(signal);
    finalizeAndExit('command-exit', status);
  });

  if (commandChild.pid) {
    const anchored = await ownership.acquireAnchoredGroupAsync(commandChild.pid, cmdAnchorFile, {
      launchId,
      isCancelled: () => shuttingDown || commandFinished,
    });
    if (anchored && !shuttingDown) {
      commandRecord = anchored;
      meta.commandIdentity = commandRecord;
      registry.writeMeta(registryDir, meta);
      ownership.releaseGate(cmdGateFile);
    }
  }
}

main().catch(error => {
  safeWrite(process.stderr, `supervised-run: watchdog error: ${error && error.stack ? error.stack : error}\n`);
  process.exit(1);
});

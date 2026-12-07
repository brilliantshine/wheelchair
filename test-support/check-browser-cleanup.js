'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { makeTempSync } = require('./run-dir');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const repoRoot = path.resolve(__dirname, '..');
const viewerDir = path.join(repoRoot, 'viewer');

function ppidOf(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (fs.existsSync('/proc/self/stat')) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/);
      const ppid = Number(fields[1]);
      return Number.isInteger(ppid) && ppid > 0 ? ppid : null;
    } catch { return null; }
  }
  return null;
}

function commandKind(record) {
  const base = path.basename(String(record?.command || '')).toLowerCase();
  if (/firefox/.test(base)) return 'firefox';
  if (/chrom(e|ium)/.test(base)) return 'chromium';
  return null;
}

function captureLauncherIdentity(record) {
  const pid = Number.isInteger(record?.registeredBy) && record.registeredBy > 0
    ? record.registeredBy
    : ppidOf(record?.pid);
  if (!pid) return null;
  const identity = ownership.captureIdentity(pid, { group: false });
  if (!identity) return null;
  if (Number.isInteger(record?.registeredBy) && record.registeredBy > 0 && identity.pid !== record.registeredBy) {
    return null;
  }
  if (Number.isFinite(record?.registeredAt) && Number.isFinite(identity.startMs) && identity.startMs > record.registeredAt + 1000) {
    return null;
  }
  return identity;
}

async function until(fn, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

function waitExit(child, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => {
      reject(new Error(`${label}: runner did not exit within ${timeoutMs}ms`));
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

function findLiveBrowsers(outerRegistryDir) {
  const watchdogs = registry.listNestedWatchdogs(outerRegistryDir);
  for (const wd of watchdogs) {
    if (!wd.registryDir) continue;
    const records = registry.listRegisteredGroups(wd.registryDir);
    let chromium = null;
    let firefox = null;
    for (const record of records) {
      if (ownership.isGroupStopped(record.pgid)) continue;
      if (!ownership.verifyIdentity(record)) continue;
      const kind = commandKind(record);
      if (kind === 'chromium' && !chromium) chromium = record;
      if (kind === 'firefox' && !firefox) firefox = record;
    }
    if (chromium && firefox) {
      return { watchdog: wd, innerRegistryDir: wd.registryDir, chromium, firefox };
    }
  }
  return null;
}

async function waitWatchdogDone(watchdog, timeoutMs, label) {
  if (!watchdog || !Number.isInteger(watchdog.watchdogPid)) return;
  const wdIdentity = {
    pid: watchdog.watchdogPid,
    pgid: watchdog.pgid || watchdog.watchdogPid,
    start: watchdog.watchdogStart,
    group: true,
  };
  await until(
    () => !ownership.verifyIdentity(wdIdentity) && ownership.isGroupStopped(wdIdentity.pgid),
    timeoutMs,
    `${label}: nested watchdog ${watchdog.watchdogPid} did not finish within ${timeoutMs}ms`
  );
}

async function cleanupVariant({ npmChild, npmIdentity, outerRegistryDir, innerRegistryDir, paused, launcherIdentities, watchdog }) {
  for (const record of paused) {
    try { registry.resumeRegisteredGroup(record); } catch {}
  }
  for (const dir of [innerRegistryDir, outerRegistryDir]) {
    if (!dir) continue;
    try {
      for (const record of registry.listRegisteredGroups(dir)) {
        try { registry.resumeRegisteredGroup(record); } catch {}
        try { ownership.signalVerified(record, 'SIGKILL'); } catch {}
      }
    } catch {}
  }
  for (const identity of launcherIdentities) {
    try { ownership.signalVerified(identity, 'SIGKILL'); } catch {}
  }
  if (watchdog && Number.isInteger(watchdog.watchdogPid)) {
    const wdIdentity = {
      pid: watchdog.watchdogPid,
      pgid: watchdog.pgid || watchdog.watchdogPid,
      start: watchdog.watchdogStart,
      group: true,
    };
    try { ownership.signalVerified(wdIdentity, 'SIGKILL'); } catch {}
  }
  if (npmChild && npmChild.exitCode === null && npmChild.signalCode === null) {
    if (npmIdentity) {
      try { ownership.signalVerified(npmIdentity, 'SIGKILL'); } catch {}
    }
    await Promise.race([
      new Promise(resolve => npmChild.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 3000)),
    ]);
  }
}

async function runVariant(variant) {
  const root = makeTempSync(`browser-cleanup-${variant}-`);
  const outerRegistryDir = path.join(root, 'registry');
  for (const sub of ['state', 'groups', 'watchdogs', 'active-files', 'markers']) {
    fs.mkdirSync(path.join(outerRegistryDir, sub), { recursive: true });
  }

  const env = {
    ...process.env,
    WHEELCHAIR_SUPERVISED_REGISTRY: outerRegistryDir,
  };
  delete env.WHEELCHAIR_FULL_RUN;
  delete env.WHEELCHAIR_SUPERVISED_LABEL;

  const npmChild = spawn('npm', ['--prefix', viewerDir, 'run', 'test:browser', '--', 'browser.spec.js'], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const npmIdentity = npmChild.pid ? ownership.captureIdentity(npmChild.pid, { group: false }) : null;

  let output = '';
  npmChild.stdout.on('data', chunk => { output += chunk.toString(); if (output.length > 32768) output = output.slice(-32768); });
  npmChild.stderr.on('data', chunk => { output += chunk.toString(); if (output.length > 32768) output = output.slice(-32768); });

  const paused = [];
  const launcherIdentities = [];
  let innerRegistryDir = null;
  let watchdog = null;

  try {
    const found = await until(
      () => findLiveBrowsers(outerRegistryDir),
      60000,
      `${variant}: timed out waiting for live Chromium and Firefox registered groups\n${output}`
    );
    innerRegistryDir = found.innerRegistryDir;
    watchdog = found.watchdog;
    const { chromium, firefox } = found;

    if (variant === 'normal') {
      const shutdownStartState = registry.inspectRegistry(innerRegistryDir);
      assert.ok(shutdownStartState.groups.length >= 2, `${variant}: expected registered groups at shutdown start`);
      assert.equal(ownership.signalVerified(npmIdentity, 'SIGTERM'), true, `${variant}: failed to signal npm process`);
      const exited = await waitExit(npmChild, 25000, variant);
      await waitWatchdogDone(watchdog, 15000, variant);
      assert.ok(exited.code !== 0 || exited.signal, `${variant}: expected non-zero or signaled exit, got ${JSON.stringify(exited)}`);
      assert.equal(ownership.isGroupStopped(chromium.pgid), true, `${variant}: Chromium group ${chromium.pgid} survived normal shutdown`);
      assert.equal(ownership.isGroupStopped(firefox.pgid), true, `${variant}: Firefox group ${firefox.pgid} survived normal shutdown`);
      return { variant, chromiumPgid: chromium.pgid, firefoxPgid: firefox.pgid, exited, shutdownGroups: shutdownStartState.groups.length };
    }

    // Forced launcher-SIGKILL variant:
    // 1. Capture and validate launcher identities against the registry registration.
    const chromiumLauncher = captureLauncherIdentity(chromium);
    const firefoxLauncher = captureLauncherIdentity(firefox);
    assert.ok(chromiumLauncher && firefoxLauncher, `${variant}: failed to capture validated launcher identities`);
    launcherIdentities.push(chromiumLauncher, firefoxLauncher);

    // 2. Pause only the two registered browser groups before killing their launchers
    //    so closed stdio pipes cannot make the browsers exit first.
    assert.equal(registry.pauseRegisteredGroup(chromium), true, `${variant}: failed to pause Chromium group`);
    paused.push(chromium);
    assert.equal(registry.pauseRegisteredGroup(firefox), true, `${variant}: failed to pause Firefox group`);
    paused.push(firefox);

    // 3. Kill both browser launchers with SIGKILL using verified identities so Playwright's cleanup cannot run.
    for (const identity of launcherIdentities) {
      assert.equal(ownership.signalVerified(identity, 'SIGKILL'), true, `${variant}: failed to SIGKILL launcher ${identity.pid}`);
    }
    await until(
      () => launcherIdentities.every(identity => !ownership.verifyIdentity(identity) && ownership.isStopped(identity.pid)),
      5000,
      `${variant}: browser launchers did not die after SIGKILL`
    );

    // 4. Confirm launchers are gone and both paused groups remain alive.
    assert.equal(ownership.isGroupStopped(chromium.pgid), false, `${variant}: Chromium group died with launcher before watchdog cleanup`);
    assert.equal(ownership.isGroupStopped(firefox.pgid), false, `${variant}: Firefox group died with launcher before watchdog cleanup`);

    // 5. Signal npm to begin watchdog cleanup, record registry state at shutdown start,
    //    and confirm both groups are still alive when cleanup starts.
    const shutdownStartState = registry.inspectRegistry(innerRegistryDir);
    assert.ok(shutdownStartState && shutdownStartState.groups.length >= 2, `${variant}: invalid registry state at shutdown start`);
    assert.equal(ownership.signalVerified(npmIdentity, 'SIGTERM'), true, `${variant}: failed to signal npm process`);
    assert.equal(ownership.isGroupStopped(chromium.pgid), false, `${variant}: Chromium group exited before watchdog cleanup completed`);
    assert.equal(ownership.isGroupStopped(firefox.pgid), false, `${variant}: Firefox group exited before watchdog cleanup completed`);

    // 6. Wait for both npm and the nested watchdog to finish, then confirm both groups are gone.
    const exited = await waitExit(npmChild, 25000, variant);
    await waitWatchdogDone(watchdog, 15000, variant);
    assert.equal(ownership.isGroupStopped(chromium.pgid), true, `${variant}: Chromium group ${chromium.pgid} survived watchdog cleanup`);
    assert.equal(ownership.isGroupStopped(firefox.pgid), true, `${variant}: Firefox group ${firefox.pgid} survived watchdog cleanup`);
    return {
      variant,
      chromiumPgid: chromium.pgid,
      firefoxPgid: firefox.pgid,
      launchers: launcherIdentities.map(i => i.pid),
      shutdownGroups: shutdownStartState.groups.length,
      exited,
    };
  } finally {
    await cleanupVariant({ npmChild, npmIdentity, outerRegistryDir, innerRegistryDir, paused, launcherIdentities, watchdog });
  }
}

async function main() {
  const normal = await runVariant('normal');
  console.log(`check-browser-cleanup: normal ok (chromium pgid=${normal.chromiumPgid}, firefox pgid=${normal.firefoxPgid}, groups=${normal.shutdownGroups}, exit=${normal.exited.code ?? normal.exited.signal})`);
  const forced = await runVariant('launcher-sigkill');
  console.log(`check-browser-cleanup: launcher-sigkill ok (chromium pgid=${forced.chromiumPgid}, firefox pgid=${forced.firefoxPgid}, launchers=${forced.launchers.join(',')}, groups=${forced.shutdownGroups}, exit=${forced.exited.code ?? forced.exited.signal})`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error?.stack || String(error));
    process.exit(1);
  });
}

module.exports = { runVariant };

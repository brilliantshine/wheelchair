'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ownership = require('./process-ownership');

const REGISTRY_ENV = 'WHEELCHAIR_SUPERVISED_REGISTRY';
const WATCHDOG_ROLE_ENV = 'WHEELCHAIR_SUPERVISED_WATCHDOG';
const TEST_RUN_DIR_ENV = 'WHEELCHAIR_TEST_RUN_DIR';

function buildNodeOptions(existing, preloadPath, { prepend = false } = {}) {
  const escaped = String(preloadPath).replace(/(["\\])/g, '\\$1');
  const flag = `--require "${escaped}"`;
  const raw = existing ? String(existing).trim() : '';
  if (!raw) return flag;
  if (prepend) {
    if (raw === flag || raw.startsWith(`${flag} `) || raw.startsWith(`${flag}\t`)) return raw;
    return `${flag} ${raw}`;
  }
  if (raw.includes(preloadPath) || raw.includes(escaped)) return String(existing);
  return `${raw} ${flag}`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJsonAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function listJsonDir(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const items = [];
  for (const name of entries) {
    if (!name.endsWith('.json') || name.includes('.tmp.')) continue;
    const parsed = readJsonSafe(path.join(dir, name));
    if (parsed) items.push(parsed);
  }
  return items;
}

function createRegistry(baseDir = process.env.TMPDIR || os.tmpdir()) {
  const root = path.resolve(baseDir);
  ensureDir(root);
  const registryDir = fs.mkdtempSync(path.join(root, `wheelchair-supervised-${process.pid}-`));
  for (const sub of ['state', 'groups', 'watchdogs', 'active-files', 'active-browsers', 'markers', 'gates']) {
    ensureDir(path.join(registryDir, sub));
  }
  return registryDir;
}

function writeMeta(registryDir, meta) {
  writeJsonAtomic(path.join(registryDir, 'meta.json'), meta);
}

function readMeta(registryDir) {
  return readJsonSafe(path.join(registryDir, 'meta.json'));
}

function registerGroup(registryDir, pid, metadata = {}) {
  if (!registryDir || !Number.isInteger(pid) || pid <= 0) return null;
  const identity = metadata.identity || ownership.captureIdentity(pid, {
    group: true,
    launchId: metadata.launchId || null,
    anchor: metadata.anchor || null,
  });
  if (!identity) return null;
  const filePath = path.join(registryDir, 'groups', `group-${identity.pgid}.json`);
  const registered = readJsonSafe(filePath);
  // Explicit fixture tracking can follow preload registration of the same child.
  if (registered?.pid === identity.pid && registered.start === identity.start) return registered;
  const record = {
    ...identity,
    label: metadata.label || null,
    command: metadata.command ? path.basename(String(metadata.command)) : null,
    kind: metadata.kind || 'detached',
    registeredAt: Date.now(),
    registeredBy: process.pid,
  };
  writeJsonAtomic(filePath, record);
  return record;
}

function unregisterGroup(registryDir, pgid) {
  if (!registryDir || !Number.isInteger(pgid) || pgid <= 0) return;
  try {
    fs.unlinkSync(path.join(registryDir, 'groups', `group-${pgid}.json`));
  } catch {}
}

function refreshGroupMembers(registryDir, pgid) {
  if (!registryDir || !Number.isInteger(pgid) || pgid <= 0) return;
  const filePath = path.join(registryDir, 'groups', `group-${pgid}.json`);
  const existing = readJsonSafe(filePath);
  if (!existing) return;
  const members = ownership.listProcessGroup(pgid)
    .map(m => ({ pid: m.pid, start: m.start, startMs: m.startMs, sid: m.sid }));
  if (members.length === 0) return;
  existing.members = members;
  writeJsonAtomic(filePath, existing);
}

function listRegisteredGroups(registryDir) {
  if (!registryDir) return [];
  return listJsonDir(path.join(registryDir, 'groups'));
}

function registerNestedWatchdog(outerRegistryDir, record) {
  if (!outerRegistryDir || !record || !Number.isInteger(record.watchdogPid)) return;
  writeJsonAtomic(path.join(outerRegistryDir, 'watchdogs', `watchdog-${record.watchdogPid}.json`), record);
}

function unregisterNestedWatchdog(outerRegistryDir, watchdogPid) {
  if (!outerRegistryDir || !Number.isInteger(watchdogPid)) return;
  try {
    fs.unlinkSync(path.join(outerRegistryDir, 'watchdogs', `watchdog-${watchdogPid}.json`));
  } catch {}
}

function listNestedWatchdogs(outerRegistryDir) {
  if (!outerRegistryDir) return [];
  return listJsonDir(path.join(outerRegistryDir, 'watchdogs'));
}

function registerActiveFile(registryDir, filePath, pid = process.pid, key = `file-${pid}`) {
  if (!registryDir || !filePath) return null;
  const identity = ownership.captureIdentity(pid, { group: false });
  if (!identity) return null;
  const safeKey = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
  const record = {
    ...identity,
    file: String(filePath),
    key: safeKey,
    startedAt: Date.now(),
  };
  writeJsonAtomic(path.join(registryDir, 'active-files', `${safeKey}.json`), record);
  try {
    fs.writeFileSync(path.join(registryDir, 'markers', 'had-active-file'), '1');
  } catch {}
  return record;
}

function unregisterActiveFile(registryDir, keyOrPid = process.pid) {
  if (!registryDir) return;
  const safeKey = typeof keyOrPid === 'number'
    ? `file-${keyOrPid}`
    : String(keyOrPid).replace(/[^a-zA-Z0-9._-]/g, '_');
  try {
    fs.unlinkSync(path.join(registryDir, 'active-files', `${safeKey}.json`));
  } catch {}
}

function listActiveFiles(registryDir) {
  if (!registryDir) return [];
  return listJsonDir(path.join(registryDir, 'active-files')).filter(record => ownership.verifyIdentity(record));
}

function registerActiveBrowser(registryDir, { project = null, spec = null, pid = process.pid, key = null } = {}) {
  if (!registryDir || (!project && !spec)) return null;
  const identity = ownership.captureIdentity(pid, { group: false });
  if (!identity) return null;
  const entryKey = String(key || `${pid}-${project || 'browser'}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const record = {
    ...identity,
    project: project ? String(project) : null,
    spec: spec ? String(spec) : null,
    key: entryKey,
    startedAt: Date.now(),
  };
  writeJsonAtomic(path.join(registryDir, 'active-browsers', `${entryKey}.json`), record);
  return record;
}

function unregisterActiveBrowser(registryDir, key) {
  if (!registryDir || !key) return;
  const entryKey = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
  try {
    fs.unlinkSync(path.join(registryDir, 'active-browsers', `${entryKey}.json`));
  } catch {}
}

function listActiveBrowsers(registryDir) {
  if (!registryDir) return [];
  return listJsonDir(path.join(registryDir, 'active-browsers')).filter(record => ownership.verifyIdentity(record));
}

function hadAnyActiveFile(registryDir) {
  if (!registryDir) return false;
  return fs.existsSync(path.join(registryDir, 'markers', 'had-active-file'));
}

function inspectRegistry(registryDir) {
  return {
    meta: readMeta(registryDir),
    groups: listRegisteredGroups(registryDir),
    watchdogs: listNestedWatchdogs(registryDir),
    activeFiles: listActiveFiles(registryDir),
  };
}

function pauseRegisteredGroup(record) {
  return ownership.signalVerified(record, 'SIGSTOP');
}

function resumeRegisteredGroup(record) {
  return ownership.signalVerified(record, 'SIGCONT');
}

function removeRegistry(registryDir) {
  if (!registryDir) return;
  try {
    fs.rmSync(registryDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {}
}

module.exports = {
  REGISTRY_ENV,
  WATCHDOG_ROLE_ENV,
  TEST_RUN_DIR_ENV,
  createRegistry,
  writeMeta,
  readMeta,
  registerGroup,
  unregisterGroup,
  refreshGroupMembers,
  listRegisteredGroups,
  registerNestedWatchdog,
  unregisterNestedWatchdog,
  listNestedWatchdogs,
  registerActiveFile,
  unregisterActiveFile,
  listActiveFiles,
  registerActiveBrowser,
  unregisterActiveBrowser,
  listActiveBrowsers,
  hadAnyActiveFile,
  inspectRegistry,
  pauseRegisteredGroup,
  resumeRegisteredGroup,
  removeRegistry,
  buildNodeOptions,
};

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ownership = require('./process-ownership');
const registry = require('./supervised-registry');

const legacy = ['wheelchair-machine-test-', 'wc-accounts-', 'wc-statusline-', 'wc-seed-', 'aside-test-', 'aside-recover-', 'aside-groups-', 'aside-http-', 'aside-tombstone-', 'wc-doc-', 'wc-archived-', 'wc-gh-', 'wc-git-', 'wheelchair-viewer-version-', 'wheelchair-viewer-state-', 'wc-graph-', 'usage-test-', 'hub-version-', 'wc-asides-', 'app-slug-'];
const dirs = new Map();
let installed = false;
let cleaned = false;
const children = new Map();
const callbacks = [];

function isRecordStopped(child) {
  if (!child || !Number.isInteger(child.pid)) return true;
  return child.group ? ownership.isGroupStopped(child.pgid || child.pid) : ownership.isStopped(child.pid);
}

function isRecordGracefullyStopped(child) {
  if (isRecordStopped(child)) return true;
  return Boolean(child && child.group && ownership.isOnlyAnchorAlive(child));
}

function makeWritable(root) {
  const stack = [root];
  while (stack.length) {
    const entry = stack.pop();
    let info;
    try { info = fs.lstatSync(entry); } catch { continue; }
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      if ((info.mode & 0o700) !== 0o700) {
        try { fs.chmodSync(entry, (info.mode & 0o777) | 0o700); } catch {}
      }
      let names;
      try { names = fs.readdirSync(entry); } catch { continue; }
      for (const name of names) stack.push(path.join(entry, name));
    } else if ((info.mode & 0o200) === 0) {
      try { fs.chmodSync(entry, (info.mode & 0o777) | 0o600); } catch {}
    }
  }
}

function remove(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    makeWritable(target);
    try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
  }
}

function sweepRun(target) {
  let owner;
  try {
    owner = JSON.parse(fs.readFileSync(path.join(target, 'owner.json'), 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      const match = path.basename(target).match(/^wheelchair-test-run-(\d+)-/);
      if (match && ownership.isStopped(Number(match[1]))) remove(target);
      else if (fs.statSync(target).mtimeMs < Date.now() - 3600000) remove(target);
    }
    return;
  }
  if (!owner || !Number.isInteger(owner.pid) || owner.pid <= 0) return;
  if (!ownership.isStopped(owner.pid)) {
    const current = ownership.getProcessInfo(owner.pid)?.start ?? null;
    if (owner.start == null || current == null || String(owner.start) === current) return;
  }
  if (owner.children !== undefined && !Array.isArray(owner.children)) return;
  const waiting = [];
  for (const child of owner.children || []) {
    if (!child || !Number.isInteger(child.pid) || child.pid <= 0) return;
    if (isRecordStopped(child)) continue;
    if (!ownership.verifyIdentity(child)) continue;
    if (ownership.signalVerified(child, 'SIGKILL')) {
      waiting.push(child);
    }
  }
  if (ownership.waitStoppedSync(waiting, 2000)) remove(target);
}

function sweep(root) {
  try {
    for (const name of fs.readdirSync(root)) {
      try {
        const target = path.join(root, name);
        if (name.startsWith('wheelchair-test-run-')) sweepRun(target);
        else if (root === os.tmpdir() && legacy.some(prefix => name.startsWith(prefix)) && fs.statSync(target).mtimeMs < Date.now() - 3600000) remove(target);
      } catch {}
    }
  } catch {}
  const scratch = path.join(__dirname, '..', 'viewer', 'test', '.tmp');
  try {
    for (const name of fs.readdirSync(scratch)) {
      try {
        const target = path.join(scratch, name);
        if (fs.statSync(target).mtimeMs < Date.now() - 3600000) remove(target);
      } catch {}
    }
  } catch {}
}

function writeOwner(dir) {
  const tmp = path.join(dir, 'owner.json.tmp');
  const selfInfo = ownership.getProcessInfo(process.pid);
  fs.writeFileSync(tmp, JSON.stringify({
    pid: process.pid,
    start: selfInfo ? selfInfo.start : null,
    children: [...children.values()],
  }));
  fs.renameSync(tmp, path.join(dir, 'owner.json'));
}

function cleanupNow() {
  if (!dirs.size || cleaned) return;
  cleaned = true;
  for (const fn of callbacks) { try { fn(); } catch {} }
  const tracked = [...children.values()].filter(child => !isRecordStopped(child));
  if (tracked.length > 0) {
    if (tracked.some(child => !isRecordGracefullyStopped(child))) {
      for (const child of tracked) ownership.signalVerified(child, 'SIGTERM');
      ownership.waitStoppedSync(tracked, 300, { allowAnchorOnly: true });
    }
    let killed = false;
    for (const child of tracked) {
      if (!isRecordStopped(child) && ownership.signalVerified(child, 'SIGKILL')) {
        killed = true;
      }
    }
    if (killed || tracked.some(child => !isRecordStopped(child))) {
      ownership.waitStoppedSync(tracked, 2000);
    }
  }
  if (tracked.every(child => isRecordStopped(child))) {
    for (const dir of dirs.values()) remove(dir);
  }
}

function runDir(base = os.tmpdir()) {
  base = path.resolve(base);
  if (dirs.has(base)) return dirs.get(base);
  fs.mkdirSync(base, { recursive: true });
  sweep(base);
  const dir = fs.mkdtempSync(path.join(base, `wheelchair-test-run-${process.pid}-`));
  dirs.set(base, dir);
  writeOwner(dir);
  if (installed) return dir;
  installed = true;
  process.on('exit', cleanupNow);
  const handlers = new Map();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const handler = () => {
      cleanupNow();
      for (const [name, listener] of handlers) process.removeListener(name, listener);
      process.kill(process.pid, signal);
    };
    handlers.set(signal, handler);
    process.on(signal, handler);
  }
  return dir;
}

function makeTemp(prefix = 'tmp-', base) { return fs.promises.mkdtemp(path.join(runDir(base), prefix)); }
function makeTempSync(prefix = 'tmp-', base) { return fs.mkdtempSync(path.join(runDir(base), prefix)); }

function trackChild(child, { group = false } = {}) {
  runDir();
  if (!child.pid) return;
  const regDir = process.env[registry.REGISTRY_ENV];
  const registered = group && regDir ? registry.registerGroup(regDir, child.pid, { kind: 'run-dir-group' }) : null;
  const captured = registered || ownership.captureIdentity(child.pid, { group });
  const record = captured || {
    pid: child.pid,
    pgid: child.pid,
    start: null,
    startMs: null,
    group: Boolean(group),
    capturedAt: Date.now(),
  };
  children.set(child, record);
  for (const dir of dirs.values()) writeOwner(dir);
  child.once('exit', () => {
    if (!group || ownership.isGroupStopped(record.pgid)) {
      children.delete(child);
      for (const dir of dirs.values()) try { writeOwner(dir); } catch {}
    } else {
      const members = ownership.listProcessGroup(record.pgid)
        .map(m => ({ pid: m.pid, start: m.start, startMs: m.startMs, sid: m.sid }));
      if (members.length > 0) record.members = members;
      for (const dir of dirs.values()) try { writeOwner(dir); } catch {}
      if (regDir) registry.refreshGroupMembers(regDir, record.pgid);
    }
  });
}

function onCleanup(fn) { callbacks.push(fn); }
module.exports = { runDir, makeTemp, makeTempSync, trackChild, onCleanup, cleanupNow };

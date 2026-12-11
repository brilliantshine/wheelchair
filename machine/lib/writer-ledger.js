'use strict';
// Durable ownership of work that can write to a thread's checkouts after its caller is gone:
// legacy `POST /v1/archive` handlers and handoff `git push` children. An entry is written
// before the first mutation and removed when the work finishes, so any entry found at start
// belongs to a process that died with its parent (an "orphan") and may have left a child
// behind. Whether such a child still writes is decided by looking at the process table, never
// by time, and an unreadable table is "unknown", never "drained".
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const gitLike = name => typeof name === 'string' && (name === 'git' || name.startsWith('git-'));
const within = (candidate, roots) => roots.some(root => candidate === root || candidate.startsWith(root + path.sep));
// An argument can name a path directly or through an option such as `--work-tree=<path>`.
const argumentTouches = (arg, roots) => within(arg.replace(/^--?[A-Za-z][A-Za-z-]*=/, ''), roots);

// Process table readers return `{ ok, writers: [{ pid, comm }] }`. A writer is a process that
// still carries a recorded identity (pid and start time), or a Git program whose working
// directory or arguments lie inside the scope. The caller's own children are excluded: they
// belong to handlers of the current run.
function createScanner({ procRoot = '/proc', exec = execFileSync, selfPid = process.pid, proc } = {}) {
  const hasProc = fs.existsSync(procRoot);
  const startOf = pid => (proc || require('./aside-turns').proc).start(pid);
  const match = (roots, recorded, entry) => {
    const known = recorded.some(item => item.pid === entry.pid && item.start && item.start === entry.start);
    if (known) return true;
    if (!(gitLike(path.basename(entry.argv[0] || '')) || gitLike(entry.comm))) return false;
    return (entry.cwd && within(entry.cwd, roots)) || entry.argv.some(arg => argumentTouches(arg, roots));
  };
  async function viaProc(roots, recorded) {
    let names;
    try { names = await fsp.readdir(procRoot); } catch { return { ok: false, writers: [] }; }
    const writers = [];
    for (const name of names) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      if (pid === selfPid) continue;
      const dir = path.join(procRoot, name);
      let stat;
      let argv;
      let comm;
      try {
        stat = await fsp.readFile(path.join(dir, 'stat'), 'utf8');
        argv = (await fsp.readFile(path.join(dir, 'cmdline'), 'utf8')).split('\0').filter(Boolean);
        comm = (await fsp.readFile(path.join(dir, 'comm'), 'utf8')).trim();
      } catch { continue; } // the process ended while we looked
      const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(' ');
      if (fields[0] === 'Z' || Number(fields[1]) === selfPid) continue;
      let cwd = null;
      try { cwd = await fsp.readlink(path.join(dir, 'cwd')); } catch { /* another user's process */ }
      if (match(roots, recorded, { pid, start: fields[19], argv, comm, cwd })) writers.push({ pid, comm });
    }
    return { ok: true, writers };
  }
  // No /proc (macOS): program arguments from `ps`, working directories from `lsof`. Without
  // both there is no evidence, so the answer is "unknown".
  async function viaPs(roots, recorded) {
    try {
      const table = exec('ps', ['-ww', '-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', timeout: 5000 });
      const cwds = new Map();
      let current = null;
      for (const line of exec('lsof', ['-a', '-d', 'cwd', '-Fpn'], { encoding: 'utf8', timeout: 5000 }).split('\n')) {
        if (line.startsWith('p')) current = Number(line.slice(1)); else if (line.startsWith('n') && current) cwds.set(current, line.slice(1));
      }
      const writers = [];
      for (const line of table.split('\n')) {
        const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
        if (!found) continue;
        const pid = Number(found[1]);
        const argv = found[3].split(/\s+/).filter(Boolean);
        if (pid === selfPid || Number(found[2]) === selfPid) continue;
        if (match(roots, recorded, { pid, start: recorded.some(item => item.pid === pid) ? startOf(pid) : null, argv, comm: path.basename(argv[0] || ''), cwd: cwds.get(pid) || null })) writers.push({ pid, comm: path.basename(argv[0] || '') });
      }
      return { ok: true, writers };
    } catch { return { ok: false, writers: [] }; }
  }
  return {
    async scan({ paths = [], pids = [] } = {}) {
      const roots = paths.filter(value => typeof value === 'string' && path.isAbsolute(value)).map(value => path.resolve(value));
      return hasProc ? viaProc(roots, pids) : viaPs(roots, pids);
    },
  };
}

class WriterLedger {
  constructor({ file, atomicWrite, readJson, scan, log = () => {} }) {
    this.file = file;
    this.atomicWrite = atomicWrite;
    this.readJson = readJson;
    this.scan = scan || createScanner().scan;
    this.log = log;
    this.active = new Map();
    this.orphans = new Map();
    this.writes = Promise.resolve();
  }
  async load() {
    const data = await this.readJson(this.file, { entries: {} });
    // Whatever is on disk at start was admitted by a run that no longer exists.
    this.orphans = new Map(Object.entries(data.entries || {}).filter(([, entry]) => entry && typeof entry.thread_id === 'string' && typeof entry.kind === 'string'));
    this.active = new Map();
  }
  // The snapshot is taken now, so a later change can never be written under an earlier call's promise.
  persist() {
    const data = `${JSON.stringify({ entries: Object.fromEntries([...this.orphans, ...this.active]) })}\n`;
    const write = () => this.atomicWrite(this.file, data, 0o600);
    const pending = this.writes.then(write, write);
    this.writes = pending.catch(() => {});
    return pending;
  }
  // Registers synchronously (so a drain started next sees it) and persists in the background:
  // the caller awaits `ready` before its first mutation and `leave` when it is finished.
  admit(kind, threadId, { paths = [], heads = {} } = {}) {
    const entry = { id: crypto.randomUUID(), kind, thread_id: threadId, admitted_at: new Date().toISOString(), paths: [...new Set(paths.filter(Boolean).map(value => path.resolve(value)))], heads, pids: [] };
    this.active.set(entry.id, entry);
    const ready = this.persist();
    ready.catch(() => {});
    let left = null;
    const leave = () => left ||= (async () => {
      this.active.delete(entry.id);
      try { await this.persist(); } catch (error) { this.log(error); } // an entry that stays is treated as an orphan: conservative
    })();
    return { entry, ready, leave };
  }
  // Remember the exact child so a later look can name it rather than infer it from paths.
  track(handle, child) {
    if (!child?.pid) return;
    handle.entry.pids.push({ pid: child.pid, start: (require('./aside-turns').proc).start(child.pid) });
    this.persist().catch(() => {});
  }
  activeCount(threadId, kind) { return [...this.active.values()].filter(entry => entry.thread_id === threadId && entry.kind === kind).length; }
  orphansOf(threadId, kind) { return [...this.orphans.values()].filter(entry => entry.thread_id === threadId && (!kind || entry.kind === kind)); }
  // Decide whether each orphan's writers are gone. An orphan is cleared only on positive
  // evidence; survivors keep it, and an unreadable process table leaves it as "unknown".
  async settle(threadId, kind, extraPaths = []) {
    const orphans = this.orphansOf(threadId, kind);
    const outcome = { clear: true, survivors: [], unknown: false, cleared: [] };
    for (const entry of orphans) {
      const result = await this.scan({ paths: [...(entry.paths || []), ...extraPaths], pids: entry.pids || [] });
      if (!result.ok) { outcome.unknown = true; outcome.clear = false; continue; }
      if (result.writers.length) { outcome.survivors.push(...result.writers.map(writer => ({ ...writer, entry: entry.id }))); outcome.clear = false; continue; }
      this.orphans.delete(entry.id);
      outcome.cleared.push(entry);
    }
    if (outcome.cleared.length) await this.persist();
    return outcome;
  }
}

module.exports = { WriterLedger, createScanner };

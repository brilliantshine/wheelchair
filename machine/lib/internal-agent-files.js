'use strict';

const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

const CHUNK = 256 * 1024;
const DISCOVERY_ENTRIES = 192;
const DISCOVERY_FILES = 12;
const WATCHED_PER_POLL = 16;
const WATCHED_LIMIT = 160;
const REJECTED_LIMIT = 1024;

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function missing(error) {
  return ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error?.code);
}

function parse(line) {
  try { return JSON.parse(line); } catch { return null; }
}

// Yield once per entry, including irrelevant entries, so even large trees take
// a bounded amount of work per tick. Directory symlinks are never traversed.
async function* discover(root, source, parent = []) {
  let directory;
  try { directory = await fs.opendir(path.join(root, ...parent)); }
  catch { return; }
  try {
    let entry;
    while ((entry = await directory.read().catch(() => null)) !== null) {
      const parts = [...parent, entry.name];
      yield entry.isFile() && source.candidate(parts) ? parts : null;
      if (entry.isDirectory() && parts.length < source.depth && (!source.descend || source.descend(parts))) {
        yield* discover(root, source, parts);
      }
    }
  } finally { await directory.close(); }
}

async function resolvedFile(root, file) {
  const resolved = await fs.realpath(file);
  if (!inside(root, resolved)) return null;
  const stat = await fs.lstat(file);
  return stat.isFile() ? { resolved, stat } : null;
}

async function resolveRoot(source) {
  if (!(await fs.lstat(source.root)).isDirectory()) return null;
  const root = await fs.realpath(source.root);
  if (source.scope && !inside(await fs.realpath(source.scope), root)) return null;
  if (!source.anchor) return root;
  const anchor = await resolvedFile(root, source.anchor.file);
  if (!anchor || (source.anchor.dev !== undefined && source.anchor.dev !== anchor.stat.dev) ||
      (source.anchor.ino !== undefined && source.anchor.ino !== anchor.stat.ino)) return null;
  return root;
}

function sameFile(entry, stat) {
  return entry.dev === stat.dev && entry.ino === stat.ino;
}

function signature(stat) {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}`;
}

function markRejected(watcher, key, stamp) {
  watcher.rejected.delete(key);
  watcher.rejected.set(key, stamp);
  if (watcher.rejected.size > REJECTED_LIMIT) watcher.rejected.delete(watcher.rejected.keys().next().value);
}

async function emitLoss(emit, entry) {
  await emit({ state: 'untracked', at: new Date().toISOString(), ...(entry ? { child_id: entry.child.child_id } : {}) });
}

async function readCandidate(source, root, parts, saved, watcher, emit) {
  const key = parts.join(path.sep);
  let file;
  try { file = await resolvedFile(root, path.join(root, key)); }
  catch (error) { if (!missing(error)) return saved; }
  if (!file) {
    if (saved && !saved.lost) { await emitLoss(emit, saved); return { ...saved, lost: true }; }
    return saved;
  }
  const stat = file.stat;
  let entry = saved;
  if (entry && (!sameFile(entry, stat) || entry.offset > stat.size)) {
    if (!entry.lost) await emitLoss(emit, entry);
    // Keep the old entry until a complete, recognized header authenticates the replacement.
    saved = entry.lost ? entry : { ...entry, lost: true };
    entry = null;
  }
  const offset = entry?.offset || 0;
  if (offset >= stat.size || (!entry && watcher.rejected.get(key) === signature(stat))) return saved;
  let handle, bytes;
  try {
    handle = await fs.open(file.resolved, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!sameFile(stat, await handle.stat())) return saved;
    const buffer = Buffer.alloc(Math.min(CHUNK, stat.size - offset));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    bytes = buffer.subarray(0, bytesRead);
  } catch {
    // A temporary read failure is not lifecycle or loss evidence.
    return saved;
  } finally {
    if (handle) await handle.close();
  }

  let start = 0;
  if (!entry) {
    const end = bytes.indexOf(10);
    if (end < 0) {
      if (bytes.length === CHUNK) markRejected(watcher, key, signature(stat));
      return saved;
    }
    const first = parse(bytes.toString('utf8', 0, end));
    const child = first && source.identify(first, parts);
    if (!child) { markRejected(watcher, key, signature(stat)); return saved; }
    if (child.at) await emit({ state: 'unknown', ...child });
    entry = { parts, dev: stat.dev, ino: stat.ino, offset: 0, child, seen: child.at || '', state: 'unknown' };
    start = end + 1;
  }

  let discard = entry.discard === true;
  for (;;) {
    const end = bytes.indexOf(10, start);
    if (end < 0) {
      // Consume large rows without ever parsing a suffix as a new row.
      if (start === 0 && bytes.length === CHUNK) { start = bytes.length; discard = true; }
      break;
    }
    if (!discard) {
      const row = parse(bytes.toString('utf8', start, end));
      const lifecycle = row && source.evidence(row, entry.child);
      if (lifecycle) {
        const { child_id, label } = entry.child;
        await emit({ child_id, ...(label ? { label } : {}), ...lifecycle });
        if (lifecycle.state !== 'unknown' || entry.state === 'unknown') {
          entry = { ...entry, lost: false, seen: lifecycle.at, state: lifecycle.state };
        }
      }
    }
    discard = false;
    start = end + 1;
  }
  return start ? { ...entry, offset: offset + start, discard, stamp: signature(stat) } : entry;
}

const trackedWorking = entry => entry.state === 'working' && !entry.lost;

function store(files, key, entry, watcher) {
  if (!entry || entry === files.get(key)) return false;
  files.set(key, entry);
  if (files.size > WATCHED_LIMIT) {
    const oldest = [...files.entries()].sort(([, a], [, b]) =>
      Number(trackedWorking(a)) - Number(trackedWorking(b)) || a.seen.localeCompare(b.seen))[0];
    files.delete(oldest[0]);
    if (oldest[1].stamp) markRejected(watcher, oldest[0], oldest[1].stamp);
  }
  return true;
}

async function pollSource(source, snapshot, watcher, emit) {
  let root;
  try { root = source && await resolveRoot(source); }
  catch (error) { if (!missing(error)) return snapshot; }
  if (!root) {
    await closeDiscovery(watcher);
    if (!snapshot || snapshot.untracked) return snapshot;
    await emitLoss(emit);
    return { ...snapshot, untracked: true };
  }

  const binding = `${root}\u0000${source.key || ''}`;
  if (watcher.binding !== binding) {
    await closeDiscovery(watcher);
    Object.assign(watcher, { binding, rejected: new Map(), next: 0 });
  }
  if (snapshot && snapshot.binding !== binding) {
    if (!snapshot.untracked) await emitLoss(emit);
    snapshot = null;
  }

  const files = new Map((snapshot?.files || []).map(entry => [entry.parts.join(path.sep), entry]));
  const watched = [...files.entries()];
  let changed = !snapshot || snapshot.untracked;
  const touched = new Set();
  for (let i = 0; i < Math.min(watched.length, WATCHED_PER_POLL); i++) {
    const [key, entry] = watched[watcher.next++ % watched.length];
    touched.add(key);
    const read = await readCandidate(source, root, entry.parts, entry, watcher, emit);
    changed = store(files, key, read, watcher) || changed;
  }

  watcher.discovery ||= discover(root, source);
  let candidates = 0;
  try {
    for (let i = 0; i < DISCOVERY_ENTRIES && candidates < DISCOVERY_FILES; i++) {
      const next = await watcher.discovery.next();
      if (next.done) { watcher.discovery = null; break; }
      if (!next.value) continue;
      const key = next.value.join(path.sep);
      if (files.has(key) || touched.has(key)) continue;
      candidates++;
      const read = await readCandidate(source, root, next.value, null, watcher, emit);
      changed = store(files, key, read, watcher) || changed;
    }
  } catch (error) {
    watcher.discovery = null;
    throw error;
  }
  return changed ? { binding, files: [...files.values()] } : snapshot;
}

async function closeDiscovery(watcher) {
  const { discovery } = watcher;
  watcher.discovery = null;
  await discovery?.return();
}

module.exports = { pollSource, closeDiscovery };

'use strict';

// Spec "State": hub files, safe thread identifiers, and atomic persistence.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { markRecovered } = require('./internal-agents.js');
const sessionBriefs = require('./session-briefs.js');

const DEFAULT_STATE = path.join(os.homedir(), '.local', 'state', 'wheelchair');
// Filesystem timestamp ticks can be coarse (up to 1 s) and clocks can skew.
const SETTLE_MS = 2000;

function appError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function refusal(status, message, code) {
  const error = appError(status, message);
  error.agent_reason = true;
  if (code !== undefined) error.code = code;
  return error;
}

function isAgentRefusal(error) {
  return error?.agent_reason === true && error.status >= 400 && error.status < 500;
}

function json(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

// Thread files are written compact (Spec S4 rule 4); other files keep `json`.
function threadJson(value) {
  return `${JSON.stringify(value)}\n`;
}

async function atomicWriteFile(file, value, mode = 0o600, shouldPublish, { captureStat = false } = {}) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${crypto.randomUUID()}.tmp`,
  );
  let handle = null;
  try {
    await fs.writeFile(temporary, value, { mode });
    await fs.chmod(temporary, mode);
    let preStat = null;
    if (captureStat) {
      try {
        handle = await fs.open(temporary, 'r');
        preStat = await handle.stat({ bigint: true });
      } catch {
        if (handle) { await handle.close().catch(() => {}); handle = null; }
        preStat = await fs.stat(temporary, { bigint: true }).catch(() => null);
      }
    }
    if (shouldPublish && !shouldPublish()) {
      if (handle) { await handle.close().catch(() => {}); handle = null; }
      await fs.unlink(temporary).catch(() => {});
      return { published: false, identity: null };
    }
    await fs.rename(temporary, file);
    if (!captureStat) return { published: true, identity: null };
    let verified = null;
    try {
      const hasHandle = Boolean(handle);
      const ownStat = handle ? await handle.stat({ bigint: true }) : preStat;
      const pathStat = await fs.stat(file, { bigint: true });
      const expectedBytes = Buffer.isBuffer(value) ? value.byteLength : Buffer.byteLength(String(value));
      if (sameRenamedInode(preStat, ownStat, pathStat, expectedBytes, { hasHandle })) {
        verified = statIdentity(pathStat);
      }
    } catch {
      verified = null;
    } finally {
      if (handle) { await handle.close().catch(() => {}); handle = null; }
    }
    return { published: true, identity: verified };
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(temporary).catch(() => {});
    throw error;
  }
}

async function atomicWrite(file, value, mode = 0o600, shouldPublish) {
  const result = await atomicWriteFile(file, value, mode, shouldPublish, { captureStat: false });
  return result.published ? undefined : false;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function normalizeProjectPath(project) {
  if (typeof project !== 'string' || !project || project.startsWith('multi:')) return project;
  return project.length > 1 ? project.replace(/\/+$/, '') || '/' : project;
}

function retainEndedChildren(thread) {
  if (!Array.isArray(thread.sessions)) return;
  for (const session of thread.sessions) {
    if (session?.live === false && session.internal_agents?.length) markRecovered(session, session.ended_at);
  }
}

function normalizeThread(record) {
  if (!record || typeof record !== 'object') return record;
  if (typeof record.project === 'string' && record.project) record.project = normalizeProjectPath(record.project);
  if (Array.isArray(record.project_lead_handoffs)) {
    record._project_lead_file_handoffs ??= record.project_lead_handoffs;
    delete record.project_lead_handoffs;
  }
  if (Object.hasOwn(record, 'collin_at')) {
    if (!Object.hasOwn(record, 'user_at') || record.user_at < record.collin_at) record.user_at = record.collin_at;
    delete record.collin_at;
  }
  const convert = (items, key) => {
    if (Array.isArray(items)) for (const item of items) {
      if (item && typeof item === 'object' && item[key] === 'collin') item[key] = 'user';
    }
  };
  if (record.queues && typeof record.queues === 'object') for (const queue of Object.values(record.queues)) convert(queue, 'source');
  if (Array.isArray(record.sessions)) for (const session of record.sessions) if (session && typeof session === 'object') convert(session.queue, 'source');
  convert(record.sent, 'source');
  convert(record.cards, 'resolved_by');
  if (record.pinned && typeof record.pinned === 'object') convert(Object.values(record.pinned), 'resolved_by');
  convert(record.imported?.history, 'who');
  convert(record.handoff_op?.carried?.history, 'who');
  retainEndedChildren(record);
  return record;
}

function freezeSnapshot(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value)) freezeSnapshot(value[key]);
    Object.freeze(value);
  }
  return value;
}

function statIdentity(stat) {
  const dev = typeof stat.dev === 'bigint' ? stat.dev : BigInt(stat.dev ?? 0);
  const ino = typeof stat.ino === 'bigint' ? stat.ino : BigInt(stat.ino ?? 0);
  const size = typeof stat.size === 'bigint' ? stat.size : BigInt(stat.size ?? 0);
  const mtimeNs = stat.mtimeNs ?? BigInt(Math.trunc((stat.mtimeMs || 0) * 1e6));
  const ctimeNs = stat.ctimeNs ?? BigInt(Math.trunc((stat.ctimeMs || 0) * 1e6));
  return {
    dev,
    ino,
    size,
    mtimeNs,
    ctimeNs,
    mtimeMs: Number(stat.mtimeMs),
    ctimeMs: Number(stat.ctimeMs),
  };
}

function sameRenamedInode(preStat, ownStat, pathStat, expectedBytes, { hasHandle } = {}) {
  if (!preStat || !ownStat || !pathStat) return false;
  const pre = statIdentity(preStat);
  const own = statIdentity(ownStat);
  const pathId = statIdentity(pathStat);
  if (own.dev !== pre.dev || own.ino !== pre.ino) return false;
  if (own.size !== pre.size || own.size !== BigInt(expectedBytes)) return false;
  if (own.mtimeNs !== pre.mtimeNs) return false;
  if (pathId.dev !== own.dev || pathId.ino !== own.ino) return false;
  if (pathId.size !== own.size || pathId.mtimeNs !== own.mtimeNs) return false;
  if (hasHandle && pathId.ctimeNs !== own.ctimeNs) return false;
  return true;
}

function sameStatIdentity(cached, stat) {
  const next = statIdentity(stat);
  return cached.dev === next.dev
    && cached.ino === next.ino
    && cached.size === next.size
    && cached.mtimeNs === next.mtimeNs
    && cached.ctimeNs === next.ctimeNs;
}

class State {
  constructor(stateDir = DEFAULT_STATE, now = Date.now, { maxCacheEntries = 64, maxCacheBytes = 32 * 1024 * 1024, projectThread = null } = {}) {
    this.now = now;
    this.dir = path.resolve(stateDir);
    this.threadsDir = path.join(this.dir, 'threads');
    this.machinesPath = path.join(this.dir, 'machines.json');
    this.projectsPath = path.join(this.dir, 'projects.json');
    this.settingsPath = path.join(this.dir, 'settings.json');
    this.writes = new Map();
    this.threadCache = new Map();
    this.activeReads = new Map();
    this.activeScans = new Set();
    this.maxCacheEntries = Math.max(1, maxCacheEntries);
    this.maxCacheBytes = Math.max(1024, maxCacheBytes);
    this.cacheBytes = 0;
    this.pollingIndex = new Map();
    this.knownFiles = new Set();
    this.fileListVersions = new Map();
    this.recordListVersions = new WeakMap();
    this.projectThread = projectThread;
    this.readGate = { active: 0, waiters: [] };
    this.updateGate = { active: 0, waiters: [] };
    this.flights = { full: null, polling: null };
  }

  async _withGate(gate, limit, operation) {
    if (gate.active >= limit) await new Promise((resolve) => gate.waiters.push(resolve));
    else gate.active += 1;
    try { return await operation(); } finally {
      const next = gate.waiters.shift();
      if (next) next();
      else gate.active -= 1;
    }
  }

  _readThreadBody(file) { return this._withGate(this.readGate, 8, () => fs.readFile(file, 'utf8')); }
  async _readThreadJson(file) {
    try { return JSON.parse(await this._readThreadBody(file)); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  withListUpdate(operation) { return this._withGate(this.updateGate, 4, operation); }

  // Captured lists can spot later hub commits without reopening unchanged files.
  _rememberListVersion(file, record) {
    let version = this.fileListVersions.get(file);
    if (!version) this.fileListVersions.set(file, version = { stale: false });
    this.recordListVersions.set(record, version);
  }

  _invalidateListVersion(file) {
    const version = this.fileListVersions.get(file);
    if (version) version.stale = true;
    this.fileListVersions.delete(file);
  }

  listRecordChanged(record) { return this.recordListVersions.get(record)?.stale === true; }

  _project(record) {
    const projection = this.projectThread
      ? structuredClone(this.projectThread(record))
      : require('./polling.js').projectThread(record);
    return freezeSnapshot(projection);
  }

  _publishPolling(file, record, identity, checkedAt, hubWritten) {
    if (!identity) { this.pollingIndex.delete(file); return; }
    try {
      const projection = this._project(record);
      this._rememberListVersion(file, projection);
      this.pollingIndex.set(file, { ...identity, checkedAt, hubWritten, record: projection });
    } catch {
      // A durable write and its observers must not fail because projection failed.
      // The next polling read retries the projection from the committed file.
      this.pollingIndex.delete(file);
    }
  }

  _batch(kind, operation) {
    const flight = this.flights[kind];
    if (!flight) return this._startBatch(kind, operation);
    if (!flight.closed) return flight.promise;
    if (!flight.pending) {
      let resolve, reject;
      const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      flight.pending = { operation, promise, resolve, reject };
    }
    return flight.pending.promise;
  }

  _startBatch(kind, operation, deferred = null) {
    const flight = { closed: false, pending: null, promise: deferred?.promise };
    if (!deferred) {
      flight.promise = new Promise((resolve, reject) => { deferred = { resolve, reject }; });
    }
    this.flights[kind] = flight;
    Promise.resolve().then(() => {
      flight.closed = true;
      return operation();
    }).then(value => finish(null, value), error => finish(error));
    const finish = (error, value) => {
      const pending = flight.pending;
      if (pending) this._startBatch(kind, pending.operation, pending);
      else if (this.flights[kind] === flight) this.flights[kind] = null;
      if (error) deferred.reject(error); else deferred.resolve(value);
    };
    return flight.promise;
  }

  _absentFile(file) {
    const listed = this.knownFiles.delete(file);
    const known = listed || this.threadCache.has(file) || this.pollingIndex.has(file);
    this._invalidateFile(file);
    this.fileListVersions.delete(file);
    this._deleteCacheEntry(file);
    this.pollingIndex.delete(file);
    if (known) {
      const id = path.basename(file, '.json');
      if (/^[a-z0-9][a-z0-9-]*$/.test(id)) this.afterThreadDelete?.(id);
    }
  }

  async _enumeratedFiles(names, scanToken) {
    const files = names.filter(name => name.endsWith('.json')).map(name => path.join(this.threadsDir, name));
    const present = new Set(files);
    const wasTouched = file => scanToken.touchedFiles.has(file) || this.writes.has(file);
    const missing = [...new Set([...this.knownFiles, ...this.threadCache.keys(), ...this.pollingIndex.keys()])]
      .filter(file => !present.has(file) && !wasTouched(file));
    // A different read may have indexed a file after this pass enumerated.
    await this._mapFiles(missing, async (file) => {
      const absent = await fs.stat(file, { bigint: true }).then(() => false, error => error.code === 'ENOENT');
      if (absent && !wasTouched(file)) this._absentFile(file);
    });
    for (const file of files) if (!scanToken.touchedFiles.has(file)) this.knownFiles.add(file);
    return files;
  }

  async _mapFiles(files, operation) {
    const results = new Array(files.length);
    let cursor = 0;
    let failure;
    await Promise.all(Array.from({ length: Math.min(8, files.length) }, async () => {
      while (!failure && cursor < files.length) {
        const index = cursor++;
        try { results[index] = await operation(files[index]); }
        catch (error) { failure ||= error; }
      }
    }));
    if (failure) throw failure;
    return results;
  }

  _invalidateFile(file) {
    const readers = this.activeReads.get(file);
    if (readers) {
      for (const reader of readers) reader.stale = true;
    }
    for (const scan of this.activeScans) {
      scan.touchedFiles.add(file);
    }
  }

  _deleteCacheEntry(file) {
    const existing = this.threadCache.get(file);
    if (!existing) return;
    this.cacheBytes = Math.max(0, this.cacheBytes - (existing.byteSize || 0));
    this.threadCache.delete(file);
  }

  _pickEvictionVictim({ hotAllowed, preferArchived }) {
    let coldArchived = null;
    let coldAny = null;
    let hotArchived = null;
    let hotAny = null;
    for (const [key, entry] of this.threadCache) {
      if (!entry.hot) {
        if (!coldAny) coldAny = key;
        if (entry.archived && !coldArchived) coldArchived = key;
      } else if (hotAllowed) {
        if (!hotAny) hotAny = key;
        if (entry.archived && !hotArchived) hotArchived = key;
      }
    }
    if (preferArchived) return coldArchived || coldAny || (hotAllowed ? (hotArchived || hotAny) : null);
    return coldAny || (hotAllowed ? hotAny : null);
  }

  _demoteOverflowHot() {
    const maxHot = Math.max(1, Math.floor(this.maxCacheEntries * 0.75));
    let hotCount = 0;
    for (const entry of this.threadCache.values()) {
      if (entry.hot) hotCount += 1;
    }
    if (hotCount <= maxHot) return;
    for (const entry of this.threadCache.values()) {
      if (!entry.hot) continue;
      entry.hot = false;
      hotCount -= 1;
      if (hotCount <= maxHot) break;
    }
  }

  _touchCacheEntry(file, entry, { promote = false } = {}) {
    if (promote && !entry.hot) entry.hot = true;
    this.threadCache.delete(file);
    this.threadCache.set(file, entry);
    if (promote) this._demoteOverflowHot();
  }

  _admitCacheEntry(file, entry) {
    this._deleteCacheEntry(file);
    if (entry.byteSize > this.maxCacheBytes) return;
    while (this.threadCache.size >= this.maxCacheEntries || this.cacheBytes + entry.byteSize > this.maxCacheBytes) {
      const victim = this._pickEvictionVictim({ hotAllowed: entry.hot, preferArchived: true });
      if (!victim) return;
      this._deleteCacheEntry(victim);
    }
    this.threadCache.set(file, entry);
    this.cacheBytes += entry.byteSize;
    if (entry.hot) this._demoteOverflowHot();
  }

  _publishCommittedSnapshot(file, snapshot, byteSize, identity) {
    this._invalidateFile(file);
    this._invalidateListVersion(file);
    this._rememberListVersion(file, snapshot);
    this.knownFiles.add(file);
    this._publishPolling(file, snapshot, identity, Date.now(), true);
    if (!identity) {
      this._deleteCacheEntry(file);
      return;
    }
    this._admitCacheEntry(file, {
      ...identity,
      byteSize,
      checkedAt: Date.now(),
      hubWritten: true,
      hot: true,
      archived: Boolean(snapshot.archived),
      record: snapshot,
    });
  }

  // Atomic replacement protects a single write; this queue protects the read-modify-write
  // transaction that precedes it.  Keep the queue keyed by path so unrelated threads do not
  // block each other.
  queued(file, operation) {
    const previous = this.writes.get(file) || Promise.resolve();
    const next = previous.catch(() => {}).then(operation);
    // The chain swallows a failed operation's error (the caller still gets it from `next`);
    // left uncaught, one refused card would end the whole viewer process.
    const retained = next.catch(() => {}).finally(() => {
      if (this.writes.get(file) === retained) this.writes.delete(file);
    });
    this.writes.set(file, retained);
    return next;
  }

  async init() {
    await fs.mkdir(this.threadsDir, { recursive: true, mode: 0o700 });
    await fs.chmod(this.threadsDir, 0o700);
    if (!(await readJson(this.machinesPath, null))) {
      const service = await readJson(path.join(this.dir, 'machine.json'), {});
      const hub = {
        name: 'hub',
        address: service.host || '127.0.0.1',
        port: service.port || 7374,
        secret_file: service.secret_file || '',
      };
      await atomicWrite(this.machinesPath, json({ hub }));
    }
    if (!(await readJson(this.projectsPath, null))) {
      await atomicWrite(this.projectsPath, json([]));
    }
  }

  threadPath(id) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw appError(400, 'invalid thread id');
    }
    return path.join(this.threadsDir, `${id}.json`);
  }

  sentPath(id) {
    this.threadPath(id);
    return path.join(this.threadsDir, `${id}.sent.jsonl`);
  }

  // Sent history rolls out of the thread's bounded JSON record into an append-only sibling.
  // The thread lock owns this append, so records stay in their submit order.
  async appendSent(id, entries) {
    if (!entries.length) return;
    await fs.appendFile(
      this.sentPath(id),
      `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
      { mode: 0o600 },
    );
  }

  async readSent(id) {
    try {
      const file = this.sentPath(id);
      if ((await fs.stat(file)).size === 0) return [];
      const raw = await fs.readFile(file, 'utf8');
      const entries = [];
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          entries.push(JSON.parse(line));
        } catch {
          // Ignore an incomplete trailing line if a crash occurred mid-append.
        }
      }
      return entries;
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async thread(id) {
    const thread = await this._readThreadJson(this.threadPath(id));
    if (!thread) throw appError(404, 'thread not found');
    return normalizeThread(thread);
  }

  async save(thread, { shouldCommit, shouldPublish, beforeCommit, afterDurable } = {}) {
    const file = this.threadPath(thread.id);
    return this.queued(file, async () => {
      const previous = await this._readThreadJson(file);
      if (previous) normalizeThread(previous);
      const committed = await this.withSettingsLock(async () => {
        const settings = await this.settings(null);
        if (shouldCommit && !(await shouldCommit(settings, previous))) return false;
        // A write that carries a launch callback never lands on a thread a confirmed Archive closed.
        if (afterDurable && require('./archive-confirmed.js').closed(previous)) return false;
        if (beforeCommit && (await beforeCommit(thread, previous, settings)) === false) return false;
        // A caller can save a thread it read before reconciliation updated its private record.
        if (previous?._package_reconcile) thread._package_reconcile = previous._package_reconcile;
        // Restore exact typing custody before Archive moves any stale queued input to history.
        require('./typing-transfers.js').protect(previous, thread);
        require('./archive-confirmed.js').protectArchive(previous, thread);
        require('./packages.js').prepareThreadWrite(previous, thread);
        retainEndedChildren(thread);
        require('./signin-requests.js').cleanupTerminal(thread);
        require('./assistant-notices.js').derive(previous, thread, settings?.assistant === 'on', this.now());
        require('./project-follow.js').deriveSourceFacts(previous, thread, this.now());
        await sessionBriefs.compactThreadSessions(this.dir, thread);
        await sessionBriefs.compactRecord(this.dir, thread, { now: this.now() });
        thread.updated_at = new Date().toISOString();
        const payload = threadJson(thread);
        const writeResult = await atomicWriteFile(file, payload, 0o600, shouldPublish, { captureStat: true });
        if (!writeResult.published) return false;
        const snapshot = freezeSnapshot(normalizeThread(JSON.parse(payload)));
        this._publishCommittedSnapshot(file, snapshot, Buffer.byteLength(payload), writeResult.identity);
        this.afterThreadWrite?.(snapshot, { previous, settings });
        if (afterDurable) afterDurable(snapshot, settings);
        return true;
      });
      if (!committed) return null;
      return thread;
    });
  }

  async updateThread(id, operation, { beforeCommit, shouldPublish, afterDurable } = {}) {
    const file = this.threadPath(id);
    return this.queued(file, async () => {
      const thread = await this._readThreadJson(file);
      if (!thread) throw appError(404, 'thread not found');
      normalizeThread(thread);
      const previous = structuredClone(thread);
      const result = await operation(thread);
      await this.withSettingsLock(async () => {
        if (beforeCommit && (await beforeCommit(thread, previous)) === false) return;
        const settings = await this.settings(null);
        require('./typing-transfers.js').protect(previous, thread);
        require('./archive-confirmed.js').protectArchive(previous, thread);
        require('./packages.js').prepareThreadWrite(previous, thread);
        retainEndedChildren(thread);
        require('./signin-requests.js').cleanupTerminal(thread);
        require('./assistant-notices.js').derive(previous, thread, settings?.assistant === 'on', this.now());
        require('./project-follow.js').deriveSourceFacts(previous, thread, this.now());
        await sessionBriefs.compactThreadSessions(this.dir, thread);
        await sessionBriefs.compactRecord(this.dir, thread, { now: this.now() });
        thread.updated_at = new Date().toISOString();
        const payload = threadJson(thread);
        const writeResult = await atomicWriteFile(file, payload, 0o600, shouldPublish, { captureStat: true });
        if (!writeResult.published) return;
        const snapshot = freezeSnapshot(normalizeThread(JSON.parse(payload)));
        this._publishCommittedSnapshot(file, snapshot, Buffer.byteLength(payload), writeResult.identity);
        this.afterThreadWrite?.(snapshot, { previous, settings });
        if (afterDurable) afterDurable(snapshot, settings);
      });
      return result;
    });
  }

  async readSessionBrief(threadId, ref) {
    return sessionBriefs.readBrief(this.dir, threadId, ref);
  }

  // The full text of a `sent` entry whose hidden body moved to the brief store.
  async readSentBody(id, entry) {
    if (!entry?.text_ref) return entry?.text;
    return (await sessionBriefs.readBrief(this.dir, id, entry.text_ref)) ?? entry.text;
  }

  sessionsPath(id) {
    this.threadPath(id);
    return sessionBriefs.sessionsHistoryPath(this.dir, id);
  }

  // Ended sessions' full step and turn arrays; the last line per session name wins.
  async readSessionHistory(id) {
    this.threadPath(id);
    return sessionBriefs.readSessionHistory(this.dir, id);
  }

  async deleteThread(id) {
    const file = this.threadPath(id);
    return this.queued(file, async () => {
      this._invalidateFile(file);
      this._deleteCacheEntry(file);
      this.pollingIndex.delete(file);
      this.knownFiles.delete(file);
      await fs.unlink(file).catch((error) => { if (error.code !== 'ENOENT') throw error; });
      this._invalidateListVersion(file);
      try {
        await fs.unlink(this.sentPath(id)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
        await fs.unlink(this.sessionsPath(id)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
        await sessionBriefs.removeThread(this.dir, id);
      } finally {
        this._invalidateFile(file);
        this._deleteCacheEntry(file);
        this.pollingIndex.delete(file);
        this.afterThreadDelete?.(id);
      }
    });
  }

  async listThreadIds() {
    const names = await fs.readdir(this.threadsDir).catch(() => []);
    return names
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -5))
      .filter((id) => /^[a-z0-9][a-z0-9-]*$/.test(id))
      .sort();
  }

  async compactThread(id) {
    const file = this.threadPath(id);
    return this.queued(file, async () => {
      const checkedAt = Date.now();
      const before = await fs.stat(file, { bigint: true }).catch(() => null);
      let body = null;
      try { body = await this._readThreadBody(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const record = body === null ? null : JSON.parse(body);
      const after = await fs.stat(file, { bigint: true }).catch(() => null);
      if (!record) return { compacted: false, failed: false, thread: null };
      const lastCommitted = normalizeThread(structuredClone(record));
      const identity = before && after && sameStatIdentity(statIdentity(before), after) ? statIdentity(after) : null;
      const seed = (thread, id, hubWritten = false) => {
        if (id) { this.knownFiles.add(file); this._publishPolling(file, thread, id, checkedAt, hubWritten); }
      };
      let changed = false;
      let failed = false;
      if (Array.isArray(record.sessions) && record.sessions.some((s) => sessionBriefs.needsCompaction(s, record))) {
        ({ changed, failed } = await sessionBriefs.compactThreadSessions(this.dir, record));
      }
      const compacted = await sessionBriefs.compactRecord(this.dir, record, { now: this.now() });
      if (compacted.changed) changed = true;
      if (compacted.failed) failed = true;
      // A legacy pretty-printed file is rewritten compact once; a second sweep writes nothing.
      // A compact body without its final newline is already compact.
      if (!changed && body.replace(/\n$/, '') !== JSON.stringify(record)) changed = true;
      if (!changed) { seed(lastCommitted, identity); return { compacted: false, failed, thread: lastCommitted }; }
      let result;
      try {
        result = await atomicWriteFile(file, threadJson(record), 0o600, undefined, { captureStat: true });
      } catch {
        seed(lastCommitted, identity);
        return { compacted: false, failed: true, thread: lastCommitted };
      }
      this._invalidateFile(file);
      this._deleteCacheEntry(file);
      const committed = normalizeThread(record);
      this._invalidateListVersion(file);
      this._publishPolling(file, committed, result.identity, checkedAt, true);
      this.knownFiles.add(file);
      return { compacted: true, failed, thread: committed };
    });
  }

  async sweepSessionBriefs({ onThread, shouldStop } = {}) {
    const ids = await this.listThreadIds();
    const summary = { scanned: 0, compacted: 0, failed: 0 };
    for (const id of ids) {
      if (shouldStop?.()) break;
      summary.scanned += 1;
      try {
        const result = await this.compactThread(id);
        if (result.compacted) summary.compacted += 1;
        if (result.failed) summary.failed += 1;
        if (onThread && result.thread) await onThread(result.thread);
      } catch {
        summary.failed += 1;
      }
    }
    return summary;
  }

  async cachedThread(file, { scan = false, admit = true } = {}) {
    const maxAttempts = 4;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const token = { stale: false };
      let readers = this.activeReads.get(file);
      if (!readers) {
        readers = new Set();
        this.activeReads.set(file, readers);
      }
      readers.add(token);
      try {
        const checkedAt = Date.now();
        const stat = await fs.stat(file, { bigint: true });
        if (token.stale) {
          const newer = this.threadCache.get(file);
          if (newer && newer.hubWritten) {
            this._touchCacheEntry(file, newer, { promote: !scan });
            return newer.record;
          }
          if (attempt + 1 < maxAttempts) continue;
        }
        const cached = this.threadCache.get(file);
        if (cached && sameStatIdentity(cached, stat)) {
          const fresh = cached.hubWritten
            || Math.max(cached.mtimeMs, cached.ctimeMs) < cached.checkedAt - SETTLE_MS;
          if (fresh) {
            this._touchCacheEntry(file, cached, { promote: !scan });
            return cached.record;
          }
        }
        if (cached && !token.stale) this._deleteCacheEntry(file);
        const raw = await this._readThreadBody(file);
        const after = await fs.stat(file, { bigint: true });
        if (!sameStatIdentity(statIdentity(stat), after)) { if (attempt + 1 < maxAttempts) continue; throw new Error('thread changed while reading'); }
        const parsed = normalizeThread(JSON.parse(raw));
        if (!parsed || typeof parsed !== 'object') {
          if (token.stale && attempt + 1 < maxAttempts) continue;
          return null;
        }
        const record = freezeSnapshot(parsed);
        if (token.stale) {
          const newer = this.threadCache.get(file);
          if (newer) return newer.record;
          if (attempt + 1 < maxAttempts) continue;
          return record;
        }
        this._rememberListVersion(file, record);
        if (admit && (!scan || (this.threadCache.size < this.maxCacheEntries && this.cacheBytes + Buffer.byteLength(raw) <= this.maxCacheBytes))) this._admitCacheEntry(file, {
          ...statIdentity(stat),
          byteSize: Buffer.byteLength(raw),
          checkedAt,
          hubWritten: false,
          hot: !scan,
          archived: Boolean(record.archived),
          record,
        });
        return record;
      } catch (error) {
        if (token.stale) {
          if (attempt + 1 < maxAttempts) continue;
          const newer = this.threadCache.get(file);
          if (newer) return newer.record;
          if (error.code === 'ENOENT') return null;
          throw error;
        }
        if (error.code === 'ENOENT' && this.writes.has(file)) {
          await this.writes.get(file);
          continue;
        }
        if (error.code === 'ENOENT') {
          this._absentFile(file);
          return null;
        }
        this._deleteCacheEntry(file);
        throw error;
      } finally {
        readers.delete(token);
        if (readers.size === 0) this.activeReads.delete(file);
      }
    }
    return null;
  }

  async threadSnapshot(id) {
    const thread = await this.cachedThread(this.threadPath(id), { scan: false });
    if (!thread) throw appError(404, 'thread not found');
    return thread;
  }

  allThreads() { return this._batch('full', () => this._allThreads()); }

  async _allThreads() {
    const scanToken = { touchedFiles: new Set() };
    this.activeScans.add(scanToken);
    try {
      const names = await fs.readdir(this.threadsDir).catch(() => null);
      if (!names) return [];
      const files = await this._enumeratedFiles(names, scanToken);
      const threads = await this._mapFiles(files, (file) => this.cachedThread(file, { scan: true }));
      return threads.filter(Boolean).sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)));
    } finally {
      this.activeScans.delete(scanToken);
    }
  }

  pollingThreads() { return this._batch('polling', () => this._pollingThreads()); }

  async pollingThread(id) {
    const projection = await this._pollingFile(this.threadPath(id));
    if (!projection) throw appError(404, 'thread not found');
    return projection;
  }

  async _pollingFile(file) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const token = { stale: false };
      let readers = this.activeReads.get(file);
      if (!readers) this.activeReads.set(file, readers = new Set());
      readers.add(token);
      try {
        const checkedAt = Date.now();
        const stat = await fs.stat(file, { bigint: true });
        const entry = this.pollingIndex.get(file);
        if (!token.stale && entry && sameStatIdentity(entry, stat) &&
            (entry.hubWritten || Math.max(entry.mtimeMs, entry.ctimeMs) < entry.checkedAt - SETTLE_MS)) return entry.record;
        const record = await this.cachedThread(file, { scan: true, admit: false });
        if (token.stale) continue;
        const after = await fs.stat(file, { bigint: true });
        if (!sameStatIdentity(statIdentity(stat), after)) continue;
        if (!record) { this.pollingIndex.delete(file); return null; }
        const projection = this._project(record);
        if (token.stale) continue;
        this._rememberListVersion(file, projection);
        this.pollingIndex.set(file, { ...statIdentity(after), checkedAt, hubWritten: false, record: projection });
        return projection;
      } catch (error) {
        if (token.stale) continue;
        if (error.code === 'ENOENT' && this.writes.has(file)) { await this.writes.get(file); continue; }
        if (error.code === 'ENOENT') { this._absentFile(file); return null; }
        this.pollingIndex.delete(file);
        throw error;
      } finally {
        readers.delete(token);
        if (!readers.size) this.activeReads.delete(file);
      }
    }
    throw new Error('thread changed while reading');
  }

  async _pollingThreads() {
    const scanToken = { touchedFiles: new Set() };
    this.activeScans.add(scanToken);
    try {
      const names = await fs.readdir(this.threadsDir).catch(() => null);
      if (!names) return [];
      const files = await this._enumeratedFiles(names, scanToken);
      const records = await this._mapFiles(files, (file) => this._pollingFile(file));
      return Object.freeze(records.filter(Boolean).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))));
    } finally { this.activeScans.delete(scanToken); }
  }

  async machines() {
    const machines = await readJson(this.machinesPath, {});
    if (!Array.isArray(machines)) return machines;
    return Object.fromEntries(machines.map((machine) => [machine.name, machine]));
  }

  // Threads name the hub's own machine "hub" (the default in threads.js and the new-thread
  // form), but the installer registers it under the machine's hostname so worker machines can
  // join beside it. "hub" therefore also means the entry for this host's own service.
  async resolveMachine(machines, name) {
    if (machines[name]) return machines[name];
    if (name !== 'hub') return null;
    const service = await readJson(path.join(this.dir, 'machine.json'), {});
    const local = Object.values(machines).filter((machine) => (
      (machine.address || machine.host) === service.host && (machine.port || 7374) === (service.port || 7374)
    ));
    return local.length === 1 ? local[0] : null;
  }

  async machine(name) {
    const machine = await this.resolveMachine(await this.machines(), name);
    if (!machine) throw appError(404, `unknown machine: ${name}`);
    return machine;
  }

  async projects() {
    const list = await readJson(this.projectsPath, []);
    return Array.isArray(list) ? [...new Set(list.map(normalizeProjectPath))] : [];
  }

  async settings(fallback) {
    return readJson(this.settingsPath, fallback);
  }

  withSettingsLock(operation) { return this.queued(this.settingsPath, operation); }

  saveSettings(value) {
    return this.queued(this.settingsPath, async () => { await atomicWrite(this.settingsPath, json(value)); this.afterSettingsWrite?.(value); });
  }

  // Settings saves are edited independently by the page.  Keep reading, changing, and
  // replacing the file in one queue entry so a simultaneous save cannot restore an older
  // snapshot over a newer field.
  updateSettings(change) {
    return this.queued(this.settingsPath, async () => {
      const current = await readJson(this.settingsPath, null);
      const updated = await change(current);
      await atomicWrite(this.settingsPath, json(updated));
      this.afterSettingsWrite?.(updated);
      return updated;
    });
  }

  // Spec "State": projects.json is the repos the app lists. Serialized so two threads created
  // together can't lose each other's entry.
  addProject(project) {
    const normalized = normalizeProjectPath(project);
    return this.queued(this.projectsPath, async () => {
      const list = await this.projects();
      if (list.includes(normalized)) return;
      await atomicWrite(this.projectsPath, json([...list, normalized]));
    });
  }

  async markMachineSeen(name, lastSeen) {
    return this.queued(this.machinesPath, async () => {
      const machines = await this.machines();
      const machine = await this.resolveMachine(machines, name);
      if (!machine) throw appError(404, `unknown machine: ${name}`);
      machine.last_seen = lastSeen;
      await atomicWrite(this.machinesPath, json(machines));
      return machine;
    });
  }
}

module.exports = { DEFAULT_STATE, SETTLE_MS, State, appError, refusal, isAgentRefusal, atomicWrite, readJson, normalizeThread, normalizeProjectPath };

'use strict';
const fs = require('node:fs/promises');
const { atomicWrite, readJson } = require('../state');
const settings = require('../settings');
const { LinearError } = require('./client');
const { CHECK_INTERVAL_MS, OVERLAP_MS, nextRetryDelay } = require('./changes');

const string = value => typeof value === 'string' && value.length > 0;
const time = value => string(value) && Number.isFinite(Date.parse(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const seenKey = row => JSON.stringify([row.id, Date.parse(row.updated_at)]);
const validSeenEntry = entry => object(entry) && string(entry.id) && time(entry.updated_at);
const empty = () => ({ version: 1, person_id: null, activation_at: null, position: null, cycle: 0, initialized: false, seen: [] });

function validState(data) {
  if (!object(data) || data.version !== 1) return false;
  if (!(data.person_id === null || string(data.person_id))) return false;
  if (!(data.activation_at === null || time(data.activation_at))) return false;
  if (!(data.position === null || time(data.position))) return false;
  if (!Number.isSafeInteger(data.cycle) || data.cycle < 0) return false;
  if (typeof data.initialized !== 'boolean') return false;
  if (!Array.isArray(data.seen) || !data.seen.every(validSeenEntry)) return false;
  if (data.initialized && (!string(data.person_id) || !time(data.activation_at))) return false;
  return true;
}

function normalizeMention(row, personId) {
  if (!object(row)) return null;
  if (row.type !== 'issueCommentMention' || row.category !== 'mentions') return null;
  if (!string(personId) || row.person_id !== personId) return null;
  if (!string(row.id) || !string(row.comment_id) || !string(row.issue_id)) return null;
  if (!time(row.created_at) || !time(row.updated_at)) return null;
  return {
    id: row.id,
    comment_id: row.comment_id,
    issue_id: row.issue_id,
    person_id: row.person_id,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function compareItems(a, b) {
  const ta = Date.parse(a.updated_at), tb = Date.parse(b.updated_at);
  if (ta !== tb) return ta - tb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

class Notifications {
  constructor(hub, { file, workspaceId, projects, getHandler, closing, checkGapMs = CHECK_INTERVAL_MS }) {
    Object.assign(this, { hub, file, workspaceId, projects, getHandler, closing });
    this.checkGapMs = Number.isFinite(checkGapMs) && checkGapMs > 0 ? checkGapMs : CHECK_INTERVAL_MS;
    this.data = empty();
    this.queue = Promise.resolve();
    this.generation = 0;
    this.closed = false;
    this.lastCheck = undefined;
    this.retryDelay = 0;
    this.retryAt = null;
    this.cycle = 0;
    this.ready = false;
    this.activePersonId = null;
    this.wasWorking = false;
    this.settingsRevision = 0;
    this.settingsValue = undefined;
    this.hasSettings = false;
    this.active = null;
    this.connectionEpoch = 0;
    this.inFlight = null;
    this.ticking = null;
  }
  attach(signin, reads) { this.signin = signin; this.reads = reads; }
  async init() {
    try {
      const data = await readJson(this.file, null);
      this.data = data !== null && validState(data) ? data : empty();
    } catch {
      this.data = empty();
    }
    this.activePersonId = this.data.person_id;
    this.cycle = this.data.cycle;
    this.ready = false;
    this.wasWorking = false;
    this.lastCheck = undefined;
  }
  exclusive(work) {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }
  currentPersonId() {
    if (!this.signin?.working() || this.signin.signingOut) return null;
    if (this.signin.record?.workspace?.id !== this.workspaceId) return null;
    const id = this.signin.record?.person?.id;
    return string(id) ? id : null;
  }
  selectedProjects() {
    if (!this.projects?.readable()) return [];
    return Object.entries(this.projects.entries)
      .filter(([, item]) => item.workspace_id === this.workspaceId)
      .map(([key]) => this.projects.parts(key))
      .filter(Boolean);
  }
  activeSettings() {
    return this.hasSettings ? this.settingsValue : undefined;
  }
  hasActiveProject(value) {
    const selected = this.selectedProjects();
    if (!selected.length) return false;
    if (value === undefined) return true;
    return selected.some(parts => !settings.isDisconnected(value, parts.machine, parts.project));
  }
  applySettings(value) {
    const nextActive = this.hasActiveProject(value);
    this.settingsValue = value;
    this.hasSettings = true;
    if (!nextActive && this.active !== false) {
      this.connectionEpoch++;
      this.ready = false;
      this.lastCheck = undefined;
    }
    this.active = nextActive;
    return nextActive;
  }
  onSettings(value) {
    this.settingsRevision++;
    if (this.closed || this.closing()) return;
    this.applySettings(value);
  }
  async loadSettings() {
    const rev = this.settingsRevision;
    const value = await settings.load(this.hub);
    if (rev === this.settingsRevision) this.applySettings(value);
    return this.settingsValue;
  }
  syncAccount(personId) {
    if (!personId) {
      if (this.ready || this.lastCheck !== undefined || this.wasWorking) {
        this.generation++;
        this.wasWorking = false;
        this.ready = false;
        this.lastCheck = undefined;
        this.retryDelay = 0;
        this.retryAt = null;
      }
      return;
    }
    const persistedSame = this.data.person_id === personId;
    if (this.activePersonId !== personId) {
      this.generation++;
      this.activePersonId = personId;
      this.cycle = persistedSame ? this.data.cycle : 0;
      this.ready = false;
      this.lastCheck = undefined;
      this.retryDelay = 0;
      this.retryAt = null;
    } else if (!this.wasWorking && persistedSame) {
      this.cycle = this.data.cycle;
      this.ready = false;
    }
    this.wasWorking = true;
  }
  isDue() {
    if (this.closed || this.closing() || !this.getHandler() || !this.hasActiveProject(this.activeSettings())) return false;
    const personId = this.currentPersonId();
    if (!personId) return false;
    if (this.activePersonId !== personId) return true;
    if (!this.data.initialized || this.data.person_id !== personId || !time(this.data.activation_at)) return true;
    const now = this.hub.now();
    if (this.retryAt !== null) return now >= this.retryAt;
    if (this.lastCheck === undefined) return true;
    return now - this.lastCheck >= this.checkGapMs;
  }
  status() {
    const personId = this.currentPersonId();
    if (this.closed || this.closing() || !personId) {
      return { cycle: 0, ready: false, due: false };
    }
    if (this.activePersonId !== personId || this.data.person_id !== personId) {
      return { cycle: 0, ready: false, due: this.isDue() };
    }
    if (!this.getHandler() || !this.hasActiveProject(this.activeSettings())) {
      return { cycle: this.cycle, ready: false, due: false };
    }
    return { cycle: this.cycle, ready: this.ready && !this.inFlight, due: this.isDue() };
  }
  makeCurrent(generation, personId, handler, connectionEpoch) {
    let live = true;
    return () => {
      live = Boolean(
        live &&
        this.getHandler() === handler &&
        this.alive(generation, personId, connectionEpoch)
      );
      return live;
    };
  }
  alive(generation, personId, connectionEpoch = this.connectionEpoch) {
    return (
      !this.closed &&
      !this.closing() &&
      generation === this.generation &&
      connectionEpoch === this.connectionEpoch &&
      this.currentPersonId() === personId &&
      this.hasActiveProject(this.activeSettings())
    );
  }
  async save(data, generation, personId, connectionEpoch = this.connectionEpoch) {
    if (!this.alive(generation, personId, connectionEpoch)) return false;
    const saved = await this.hub.state.queued(this.file, async () => {
      if (!this.alive(generation, personId, connectionEpoch)) return false;
      await atomicWrite(this.file, `${JSON.stringify(data, null, 2)}\n`);
      return true;
    });
    if (!saved) return false;
    this.data = data;
    return true;
  }
  async clear() {
    this.generation++;
    this.cycle = 0;
    this.ready = false;
    this.wasWorking = false;
    this.lastCheck = undefined;
    this.retryDelay = 0;
    this.retryAt = null;
    this.activePersonId = null;
    return this.exclusive(async () => {
      if (this.closed || this.closing()) return;
      await this.hub.state.queued(this.file, () => {
        if (this.closed || this.closing()) return;
        return fs.unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; });
      });
      this.data = empty();
    });
  }
  async fetchAll(options, generation, personId, connectionEpoch = this.connectionEpoch) {
    const items = [];
    const seenCursors = new Set();
    let after = null;
    do {
      const page = await this.reads.mentionNotifications({ ...options, after });
      if (!this.alive(generation, personId, connectionEpoch)) return null;
      items.push(...page.items);
      const nextCursor = page.next;
      if (nextCursor !== null) {
        if (!string(nextCursor) || !nextCursor.trim() || seenCursors.has(nextCursor)) {
          throw new LinearError('linear-error', { sent: true });
        }
        seenCursors.add(nextCursor);
      }
      after = nextCursor;
    } while (after !== null);
    return items;
  }
  noteFailure(generation, personId, error, connectionEpoch = this.connectionEpoch) {
    if (!this.alive(generation, personId, connectionEpoch)) return;
    this.ready = false;
    const delay = nextRetryDelay(this.retryDelay ? { delay: this.retryDelay } : null);
    this.retryDelay = delay;
    this.retryAt = Math.max(this.hub.now() + delay, error?.retry_at || 0);
  }
  noteSuccess(generation, personId, cycle, connectionEpoch = this.connectionEpoch) {
    if (!this.alive(generation, personId, connectionEpoch)) return;
    this.lastCheck = this.hub.now();
    this.retryDelay = 0;
    this.retryAt = null;
    this.ready = true;
    this.cycle = cycle;
  }
  async ensureActivation(generation, personId, connectionEpoch = this.connectionEpoch) {
    if (this.data.person_id === personId && time(this.data.activation_at)) return true;
    const activationAt = new Date(this.hub.now()).toISOString();
    const seedData = {
      version: 1,
      person_id: personId,
      activation_at: activationAt,
      position: activationAt,
      cycle: 0,
      initialized: false,
      seen: []
    };
    return this.exclusive(() => this.save(seedData, generation, personId, connectionEpoch));
  }
  async runCollect(generation, personId, handler, connectionEpoch = this.connectionEpoch) {
    if (!await this.ensureActivation(generation, personId, connectionEpoch)) return null;
    if (!this.alive(generation, personId, connectionEpoch)) return null;
    const activationAt = this.data.activation_at;
    const activationMs = Date.parse(activationAt);
    const previous = this.data.position && Date.parse(this.data.position) >= activationMs ? this.data.position : activationAt;
    const since = new Date(Date.parse(previous) - OVERLAP_MS).toISOString();
    const rows = await this.fetchAll({ since }, generation, personId, connectionEpoch);
    if (rows === null) return null;
    const beforeCallback = await this.loadSettings();
    if (!this.hasActiveProject(beforeCallback) || !this.alive(generation, personId, connectionEpoch)) return null;
    let latest = previous;
    for (const row of rows) {
      if (time(row.updated_at) && Date.parse(row.updated_at) > Date.parse(latest)) {
        latest = row.updated_at;
      }
    }
    const cutoff = Date.parse(latest) - OVERLAP_MS;
    const existingKeys = new Set(this.data.seen.map(seenKey));
    const nextSeen = new Map();
    for (const entry of this.data.seen) {
      if (Date.parse(entry.updated_at) >= cutoff) nextSeen.set(seenKey(entry), entry);
    }
    const freshByKey = new Map();
    for (const row of rows) {
      if (!string(row.id) || !time(row.updated_at)) continue;
      const key = seenKey(row);
      if (Date.parse(row.updated_at) >= cutoff && !nextSeen.has(key)) {
        nextSeen.set(key, { id: row.id, updated_at: row.updated_at });
      }
      if (existingKeys.has(key)) continue;
      const item = normalizeMention(row, personId);
      if (item && Date.parse(item.created_at) >= activationMs) {
        freshByKey.set(key, item);
      }
    }
    const items = [...freshByKey.values()].sort(compareItems);
    const current = this.makeCurrent(generation, personId, handler, connectionEpoch);
    if (items.length > 0) {
      if (!current()) return null;
      await Promise.resolve(handler({
        workspace_id: this.workspaceId,
        person_id: personId,
        items: structuredClone(items),
        current
      }));
      if (!current()) return null;
      const beforeSave = await this.loadSettings();
      if (!this.hasActiveProject(beforeSave) || !current()) return null;
    }
    const nextCycle = (this.data.person_id === personId ? this.data.cycle : 0) + 1;
    const nextData = {
      version: 1,
      person_id: personId,
      activation_at: activationAt,
      position: latest,
      cycle: nextCycle,
      initialized: true,
      seen: [...nextSeen.values()]
    };
    const saved = await this.exclusive(() => this.save(nextData, generation, personId, connectionEpoch));
    return saved ? nextCycle : null;
  }
  async runCycle(generation, personId, connectionEpoch) {
    if (this.closed || this.closing() || !this.hasActiveProject(this.activeSettings())) return;
    const handler = this.getHandler();
    if (!handler) return;
    try {
      const nextCycle = await this.runCollect(generation, personId, handler, connectionEpoch);
      if (nextCycle !== null) this.noteSuccess(generation, personId, nextCycle, connectionEpoch);
    } catch (error) {
      this.noteFailure(generation, personId, error, connectionEpoch);
    }
  }
  async runCheck() {
    const personId = this.currentPersonId();
    if (!personId) {
      this.syncAccount(null);
      return;
    }
    this.syncAccount(personId);
    const generation = this.generation;
    let value;
    try { value = await this.loadSettings(); } catch (error) {
      this.noteFailure(generation, personId, error);
      return;
    }
    if (!this.hasActiveProject(value)) return;
    await this.runCycle(generation, personId, this.connectionEpoch);
  }
  async check() {
    if (this.closed || this.closing()) return this.status();
    const personId = this.currentPersonId();
    if (!personId) {
      this.syncAccount(null);
      return this.status();
    }
    this.syncAccount(personId);
    if (this.inFlight) {
      await this.inFlight;
      return this.status();
    }
    if (!this.isDue()) return this.status();
    const work = this.runCheck().finally(() => {
      if (this.inFlight === work) this.inFlight = null;
    });
    this.inFlight = work;
    await work;
    return this.status();
  }
  tick() {
    if (this.closed || this.closing() || this.ticking || this.inFlight || !this.isDue()) return;
    const work = this.check().catch(() => {}).finally(() => {
      if (this.ticking === work) this.ticking = null;
    });
    this.ticking = work;
  }
  async close() {
    this.closed = true;
    this.generation++;
    if (this.inFlight) await this.inFlight;
    if (this.ticking) await this.ticking;
    await this.queue;
  }
}

module.exports = { Notifications, normalizeMention };

'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { atomicWrite, readJson } = require('../state');
const settings = require('../settings');

const CHECK_INTERVAL_MS = 60000;
const OVERLAP_MS = 120000;
const INITIAL_RETRY_MS = 10000;
const MAX_RETRY_MS = 300000;
const nextRetryDelay = previous => Math.min(previous ? previous.delay * 2 : INITIAL_RETRY_MS, MAX_RETRY_MS);
const empty = () => ({ version: 1, positions: null, seen: { issue: [], comment: [] }, watchers: [], changes: {} });
const string = value => typeof value === 'string' && value.length > 0;
const time = value => string(value) && Number.isFinite(Date.parse(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const changeKey = (kind, record) => `${kind}:${record.id}:${record.updated_at}`;
function validRecord(record) { return object(record) && string(record.id) && time(record.updated_at); }
function validSeen(kind, key) {
  if (!string(key) || !key.startsWith(`${kind}:`)) return false;
  const separator = key.indexOf(':', kind.length + 1);
  return separator > kind.length + 1 && time(key.slice(separator + 1));
}
function valid(data, projects) {
  if (!object(data) || data.version !== 1 || !(data.positions === null || object(data.positions) && ['issue', 'comment'].every(k => data.positions[k] === null || time(data.positions[k]))) || !object(data.seen) || !['issue', 'comment'].every(k => Array.isArray(data.seen[k]) && data.seen[k].every(key => validSeen(k, key))) || !Array.isArray(data.watchers) || !object(data.changes)) return false;
  if (!Object.entries(data.changes).every(([key, c]) => object(c) && ['issue', 'comment'].includes(c.kind) && validRecord(c.record) && key === changeKey(c.kind, c.record))) return false;
  const ids = new Set(), names = new Set();
  return data.watchers.every(w => {
    if (!object(w) || !string(w.id) || !string(w.project) || !projects.parts(w.project) || !string(w.name) || typeof w.reset !== 'boolean' || !Array.isArray(w.waiting) || !w.waiting.every(k => string(k) && Object.hasOwn(data.changes, k)) || new Set(w.waiting).size !== w.waiting.length || ids.has(w.id) || names.has(JSON.stringify([w.project, w.name]))) return false;
    if (w.comments_since !== undefined && !time(w.comments_since)) return false;
    if (w.comments_caught_up !== undefined && (w.comments_caught_up !== true || !w.comments_since)) return false;
    ids.add(w.id); names.add(JSON.stringify([w.project, w.name])); return true;
  });
}
function isAfterCommentBaseline(watcher, change) {
  return !watcher.comments_since || change.kind !== 'comment' ||
    Date.parse(change.record.updated_at) >= Date.parse(watcher.comments_since);
}

class Changes {
  constructor(hub, { file, workspaceId, projects, registrations, closing, checkGapMs = CHECK_INTERVAL_MS }) {
    Object.assign(this, { hub, file, workspaceId, projects, registrations, closing });
    this.checkGapMs = Number.isFinite(checkGapMs) && checkGapMs > 0 ? checkGapMs : CHECK_INTERVAL_MS;
    this.data = empty(); this.queue = Promise.resolve(); this.generation = 0; this.left = new Set(); this.closed = false; this.handled = new Map(); this.running = new Map(); this.retries = new Map(); this.cursors = new Map(); this.flushQueued = false;
  }
  attach(signin, reads) { this.signin = signin; this.reads = reads; }
  async init() { try { const data = await readJson(this.file, null); this.data = data !== null && valid(data, this.projects) ? data : empty(); } catch { this.data = empty(); } }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  async save(data) {
    if (this.closed || this.closing()) return;
    const handled = new Map([...this.handled].map(([id, keys]) => [id, new Set(keys)]));
    const watchers = data.watchers.map(w => {
      const keys = handled.get(w.id);
      return keys ? { ...w, reset: w.reset && !keys.has(`reset:${w.id}`), waiting: w.waiting.filter(key => !keys.has(key)) } : w;
    });
    const used = new Set(watchers.flatMap(w => w.waiting));
    data = { ...data, watchers, changes: Object.fromEntries(Object.entries(data.changes).filter(([key]) => used.has(key))) };
    const saved = await this.hub.state.queued(this.file, async () => {
      if (this.closed || this.closing()) return false;
      await atomicWrite(this.file, `${JSON.stringify(data, null, 2)}\n`); return true;
    });
    if (!saved) return;
    this.data = data; this.cursors.clear();
    const retryKeys = new Set(watchers.flatMap(w => [ ...(w.reset ? [`${w.id}:reset:${w.id}`] : []), ...w.waiting.map(key => `${w.id}:${key}`) ]));
    for (const key of this.retries.keys()) if (!retryKeys.has(key)) this.retries.delete(key);
    for (const [id, keys] of handled) {
      const current = this.handled.get(id); if (!current) continue;
      for (const key of keys) current.delete(key);
      if (!current.size) this.handled.delete(id);
    }
  }
  flush() {
    if (this.flushQueued || this.closed || this.closing()) return;
    this.flushQueued = true;
    this.exclusive(async () => { this.flushQueued = false; if (this.handled.size) await this.save(this.data); }).catch(() => {});
  }
  async clear() {
    this.generation++; this.lastCheck = undefined;
    return this.exclusive(async () => {
      if (this.closed || this.closing()) throw new Error('changes closed');
      await this.hub.state.queued(this.file, () => { if (this.closed || this.closing()) throw new Error('changes closed'); return fs.unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; }); });
      this.data = empty(); this.left.clear(); this.handled.clear(); this.retries.clear();
    });
  }
  async remove(match) {
    const removed = this.data.watchers.filter(w => this.left.has(w.id) || match(w));
    if (!removed.length) return;
    for (const watcher of removed) this.left.add(watcher.id);
    const watchers = this.data.watchers.filter(w => !this.left.has(w.id));
    if (!watchers.length) { this.generation++; this.lastCheck = undefined; }
    const used = new Set(watchers.flatMap(w => w.waiting));
    const data = watchers.length ? { ...this.data, watchers, changes: Object.fromEntries(Object.entries(this.data.changes).filter(([key]) => used.has(key))) } : empty();
    await this.save(data);
    for (const watcher of removed) this.left.delete(watcher.id);
  }
  drop(project) { for (const w of this.data.watchers) if (w.project === project) this.left.add(w.id); return this.exclusive(() => this.remove(w => w.project === project)); }
  unwatch(project, name) { for (const w of this.data.watchers) if (w.project === project && w.name === name) this.left.add(w.id); return this.exclusive(() => this.remove(w => w.project === project && w.name === name)); }
  here(watcher, value) {
    const parts = this.projects.parts(watcher.project);
    return parts && this.projects.uses(watcher.project, this.workspaceId) && (!this.signin?.working() || !settings.isDisconnected(value, parts.machine, parts.project));
  }
  async dropLeft(value) {
    if (!this.projects.readable()) return;
    if (value === undefined) { try { value = await settings.load(this.hub); } catch { return; } }
    for (const w of this.data.watchers) if (!this.here(w, value)) this.left.add(w.id);
    return this.exclusive(() => this.remove(w => !this.here(w, value)));
  }
  async join(value) {
    return this.exclusive(async () => {
      const watchers = this.data.watchers.slice();
      let changed = false;
      for (const registration of this.registrations.values()) {
        if (registration.forgotten || !this.here(registration, value)) continue;
        const index = watchers.findIndex(w => w.project === registration.project && w.name === registration.name);
        const existing = watchers[index];
        if (existing && (!registration.baselineComments || existing.comments_since)) continue;
        const watcher = existing
          ? { ...existing }
          : { id: crypto.randomUUID(), project: registration.project, name: registration.name, reset: true, waiting: [] };
        if (registration.baselineComments) {
          // The shared cursor intentionally overlaps its initial position. Bound this watcher's
          // comment delivery to its own activation, even when another watcher already has a cursor.
          watcher.comments_since = new Date(this.hub.now()).toISOString();
          watcher.waiting = watcher.waiting.filter(key => isAfterCommentBaseline(watcher, this.data.changes[key]));
        }
        if (existing) watchers[index] = watcher;
        else watchers.push(watcher);
        changed = true;
      }
      if (changed) await this.save({ ...this.data, watchers });
    });
  }
  registration(w) { return this.registrations.get(JSON.stringify([w.project, w.name])); }
  current(w, registration, generation) {
    let live = true;
    return () => {
      live = Boolean(live && !this.closed && !this.closing() && generation === this.generation && !this.left.has(w.id) && this.data.watchers.some(item => item.id === w.id) && this.registration(w) === registration && !registration.forgotten && this.projects.uses(w.project, this.workspaceId) && this.signin.record && !this.signin.signingOut && !this.signin.record.signing_out);
      return live;
    };
  }
  handledKey(id, key) {
    if (!this.handled.has(id)) this.handled.set(id, new Set());
    this.handled.get(id).add(key); this.retries.delete(`${id}:${key}`); this.flush();
  }
  deliver(value) {
    if (this.closed || this.closing() || !this.signin.working() || this.data.positions === null) return;
    for (const w of this.data.watchers) {
      if (this.running.has(w.id) || this.left.has(w.id) || !this.here(w, value)) continue;
      const registration = this.registration(w); if (!registration || registration.forgotten) continue;
      const handled = this.handled.get(w.id) || new Set(), now = this.hub.now();
      const resetKey = `reset:${w.id}`;
      let key = w.reset && !handled.has(resetKey) ? resetKey : null;
      if (key && (this.retries.get(`${w.id}:${key}`)?.at || 0) > now) continue;
      if (!key) {
        let index = this.cursors.get(w.id) || 0;
        while (index < w.waiting.length) {
          const candidate = w.waiting[index++];
          if (!handled.has(candidate) && (this.retries.get(`${w.id}:${candidate}`)?.at || 0) <= now) { key = candidate; break; }
        }
        this.cursors.set(w.id, index);
      }
      if (!key) continue;
      const change = this.data.changes[key], parts = this.projects.parts(w.project);
      if (key !== resetKey && !change) continue;
      const current = this.current(w, registration, this.generation);
      const event = { type: key === resetKey ? 'reset' : 'change', key, workspace_id: this.workspaceId, ...parts, name: w.name, current, ...(change ? { kind: change.kind, record: structuredClone(change.record) } : {}) };
      const call = Promise.resolve().then(() => { if (!current() || !this.signin.working() || !this.here(w, value)) return false; return Promise.resolve(registration.handler(event)).then(() => true); });
      this.running.set(w.id, { key, call });
      call.then(ok => { if (ok && current()) this.handledKey(w.id, key); }, () => {
        if (!current()) return;
        const newer = change && this.data.watchers.find(item => item.id === w.id)?.waiting.some(k => k !== key && this.data.changes[k]?.kind === change.kind && this.data.changes[k]?.record.id === change.record.id && Date.parse(this.data.changes[k].record.updated_at) > Date.parse(change.record.updated_at));
        if (newer) this.handledKey(w.id, key);
        else { const retryKey = `${w.id}:${key}`, delay = nextRetryDelay(this.retries.get(retryKey)); this.retries.set(retryKey, { delay, at: this.hub.now() + delay }); }
      }).finally(() => { if (this.running.get(w.id)?.call === call) this.running.delete(w.id); this.deliver(value); });
    }
  }
  alive(generation) { return !this.closed && !this.closing() && generation === this.generation && this.data.watchers.length > 0; }
  async page(kind, options, generation, firstOnly = false) {
    const items = [], read = kind === 'issue' ? this.reads.changedIssues.bind(this.reads) : this.reads.changedComments.bind(this.reads);
    let after = null;
    do {
      const page = await read({ ...options, after, ...(firstOnly ? { first: 1 } : {}) });
      if (!this.alive(generation)) return null;
      items.push(...page.items); after = firstOnly ? null : page.next;
    } while (after);
    return items;
  }
  async position(generation) {
    const issue = await this.page('issue', {}, generation, true);
    if (!issue) return;
    const comment = await this.page('comment', {}, generation, true);
    if (!comment) return;
    await this.exclusive(async () => {
      if (!this.alive(generation) || this.data.positions !== null) return;
      await this.save({ ...this.data, positions: { issue: issue[0]?.updated_at || null, comment: comment[0]?.updated_at || null } });
    });
  }
  async collect(kind, generation) {
    const position = this.data.positions[kind];
    const since = position === null ? null : new Date(Date.parse(position) - OVERLAP_MS).toISOString();
    let readSince = since;
    const catchingUp = new Set();
    if (kind === 'comment') {
      for (const watcher of this.data.watchers) {
        if (!watcher.comments_since || watcher.comments_caught_up || this.left.has(watcher.id)) continue;
        catchingUp.add(watcher.id);
        if (readSince && Date.parse(watcher.comments_since) < Date.parse(readSince)) readSince = watcher.comments_since;
      }
    }
    let items;
    try {
      items = await this.page(kind, { since: readSince }, generation);
    } catch (error) {
      if (readSince === since) throw error;
      // The ordinary feed can still advance if only the wider startup read failed.
      catchingUp.clear();
      items = await this.page(kind, { since }, generation);
    }
    if (!items) return;
    const newest = new Map();
    for (const record of items) {
      const old = newest.get(record.id);
      if (!old || Date.parse(record.updated_at) > Date.parse(old.updated_at)) newest.set(record.id, record);
    }
    await this.exclusive(async () => {
      if (!this.alive(generation) || this.data.positions === null) return;
      const previous = this.data.positions[kind], seen = new Set(this.data.seen[kind]);
      let latest = previous;
      for (const record of items) if (!latest || Date.parse(record.updated_at) > Date.parse(latest)) latest = record.updated_at;
      const cutoff = latest ? Date.parse(latest) - OVERLAP_MS : -Infinity;
      const seenTime = key => Date.parse(key.slice(key.indexOf(':', key.indexOf(':') + 1) + 1));
      const nextSeen = new Set([...seen].filter(key => seenTime(key) >= cutoff));
      const changes = { ...this.data.changes }, additions = [];
      for (const record of newest.values()) {
        const key = changeKey(kind, record);
        if (Date.parse(record.updated_at) >= cutoff) nextSeen.add(key);
        if ((seen.has(key) && !catchingUp.size) || (kind === 'comment' && !record.issue_id)) continue;
        changes[key] = { kind, record }; additions.push(key);
      }
      additions.sort((a, b) => Date.parse(changes[a].record.updated_at) - Date.parse(changes[b].record.updated_at));
      const additionsByItem = new Map(additions.map(key => [`${changes[key].kind}:${changes[key].record.id}`, key]));
      const watchers = this.data.watchers.map(w => {
        const running = this.running.get(w.id)?.key;
        const waiting = w.waiting.filter(key => {
          const old = changes[key], replacement = additionsByItem.get(`${old.kind}:${old.record.id}`);
          return !replacement || key === running || Date.parse(old.record.updated_at) >= Date.parse(changes[replacement].record.updated_at);
        });
        const caughtUp = catchingUp.has(w.id);
        const stillCatchingUp = kind === 'comment' && w.comments_since && !w.comments_caught_up && !caughtUp;
        const queued = new Set(waiting);
        const eligible = stillCatchingUp ? [] : additions.filter(key => {
          const change = changes[key];
          if (queued.has(key) || !isAfterCommentBaseline(w, change)) return false;
          // A normal poll during a catch-up failure may already have seen these rows.
          return caughtUp || (!seen.has(key) && (!since || Date.parse(change.record.updated_at) >= Date.parse(since)));
        });
        const merged = [...waiting, ...eligible];
        merged.sort((a, b) => Date.parse(changes[a].record.updated_at) - Date.parse(changes[b].record.updated_at));
        // A failed page or save leaves the first collection pending across restart. Only the
        // watchers included in this read consume the wider window.
        return { ...w, ...(caughtUp ? { comments_caught_up: true } : {}), waiting: merged };
      });
      await this.save({ ...this.data, positions: { ...this.data.positions, [kind]: latest }, seen: { ...this.data.seen, [kind]: [...nextSeen] }, watchers, changes });
    });
  }
  async check() {
    const generation = this.generation;
    if (this.data.positions === null) return this.position(generation);
    for (const kind of ['issue', 'comment']) {
      try { await this.collect(kind, generation); } catch { /* Retry this kind on a later check. */ }
      if (!this.alive(generation)) return;
    }
  }
  async tick() {
    if (this.closed || this.closing() || this.ticking || !this.projects.readable() || (!this.data.watchers.length && !this.registrations.size)) return;
    const work = (async () => {
      let value;
      try { value = await settings.load(this.hub); } catch { return; }
      await this.dropLeft(value); await this.join(value);
      this.cursors.clear();
      if (this.handled.size) this.flush();
      this.deliver(value);
      if (!this.signin.working() || !this.data.watchers.length) return;
      const now = this.hub.now();
      if (this.lastCheck === undefined || now - this.lastCheck >= this.checkGapMs) { this.lastCheck = now; await this.check(); }
      this.deliver(value);
    })().catch(() => {}).finally(() => { if (this.ticking === work) this.ticking = null; });
    this.ticking = work;
  }
  async close() { this.closed = true; if (this.ticking) await this.ticking; await this.queue; }
}
module.exports = { Changes, CHECK_INTERVAL_MS, OVERLAP_MS, INITIAL_RETRY_MS, MAX_RETRY_MS, nextRetryDelay };

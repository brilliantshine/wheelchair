'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { atomicWrite, readJson } = require('../state');
const settings = require('../settings');

const empty = () => ({ version: 1, positions: null, seen: { issue: [], comment: [] }, watchers: [], changes: {} });
const string = value => typeof value === 'string' && value.length > 0;
const time = value => string(value) && Number.isFinite(Date.parse(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const changeKey = (kind, record) => `${kind}:${record.id}:${record.updated_at}`;
function valid(data, projects) {
  if (!object(data) || data.version !== 1 || !(data.positions === null || object(data.positions) && ['issue', 'comment'].every(k => data.positions[k] === null || time(data.positions[k]))) || !object(data.seen) || !['issue', 'comment'].every(k => Array.isArray(data.seen[k]) && data.seen[k].every(string)) || !Array.isArray(data.watchers) || !object(data.changes)) return false;
  if (!Object.entries(data.changes).every(([key, c]) => object(c) && ['issue', 'comment'].includes(c.kind) && object(c.record) && string(c.record.id) && time(c.record.updated_at) && key === changeKey(c.kind, c.record))) return false;
  const ids = new Set(), names = new Set();
  return data.watchers.every(w => {
    if (!object(w) || !string(w.id) || !string(w.project) || !projects.parts(w.project) || !string(w.name) || typeof w.reset !== 'boolean' || !Array.isArray(w.waiting) || !w.waiting.every(k => string(k) && Object.hasOwn(data.changes, k)) || new Set(w.waiting).size !== w.waiting.length || ids.has(w.id) || names.has(JSON.stringify([w.project, w.name]))) return false;
    ids.add(w.id); names.add(JSON.stringify([w.project, w.name])); return true;
  });
}
class Changes {
  constructor(hub, { file, workspaceId, projects, registrations, closing }) {
    Object.assign(this, { hub, file, workspaceId, projects, registrations, closing });
    this.data = empty(); this.queue = Promise.resolve(); this.generation = 0; this.left = new Set(); this.closed = false;
  }
  async init() { try { const data = await readJson(this.file, null); this.data = data !== null && valid(data, this.projects) ? data : empty(); } catch { this.data = empty(); } }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  async save(data) {
    if (this.closed || this.closing()) return;
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify(data, null, 2)}\n`));
    this.data = data;
  }
  async clear() {
    this.generation++;
    return this.exclusive(async () => {
      if (this.closed || this.closing()) return;
      await this.hub.state.queued(this.file, () => fs.unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; }));
      this.data = empty(); this.left.clear();
    });
  }
  async remove(match) {
    const removed = this.data.watchers.filter(w => this.left.has(w.id) || match(w));
    if (!removed.length) return;
    for (const watcher of removed) this.left.add(watcher.id);
    const watchers = this.data.watchers.filter(w => !this.left.has(w.id));
    if (!watchers.length) this.generation++;
    const used = new Set(watchers.flatMap(w => w.waiting));
    const data = watchers.length ? { ...this.data, watchers, changes: Object.fromEntries(Object.entries(this.data.changes).filter(([key]) => used.has(key))) } : empty();
    await this.save(data);
    for (const watcher of removed) this.left.delete(watcher.id);
  }
  drop(project) { for (const w of this.data.watchers) if (w.project === project) this.left.add(w.id); return this.exclusive(() => this.remove(w => w.project === project)); }
  unwatch(project, name) { for (const w of this.data.watchers) if (w.project === project && w.name === name) this.left.add(w.id); return this.exclusive(() => this.remove(w => w.project === project && w.name === name)); }
  here(watcher, value) {
    const parts = this.projects.parts(watcher.project);
    return parts && this.projects.uses(watcher.project, this.workspaceId) && !settings.isDisconnected(value, parts.machine, parts.project);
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
      for (const registration of this.registrations.values()) {
        if (!registration.forgotten && this.here(registration, value) && !watchers.some(w => w.project === registration.project && w.name === registration.name)) watchers.push({ id: crypto.randomUUID(), project: registration.project, name: registration.name, reset: true, waiting: [] });
      }
      if (watchers.length !== this.data.watchers.length) await this.save({ ...this.data, watchers });
    });
  }
  async tick() {
    if (this.closed || this.closing() || this.ticking || !this.projects.readable() || (!this.data.watchers.length && !this.registrations.size)) return;
    const work = (async () => {
      let value;
      try { value = await settings.load(this.hub); } catch { return; }
      await this.dropLeft(value); await this.join(value);
    })().catch(() => {}).finally(() => { if (this.ticking === work) this.ticking = null; });
    this.ticking = work;
  }
  async close() { this.closed = true; await this.queue; }
}
module.exports = { Changes };

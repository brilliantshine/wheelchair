'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicWrite, readJson } = require('../state');
const { LinearError } = require('./client');
const AGENT_LINE = 'Written by an agent in Wheelchair.';
function isAgentWritten(text) { return typeof text === 'string' && (text.trimEnd() === AGENT_LINE || text.trimEnd().endsWith(`\n\n${AGENT_LINE}`)); }
function withAgentLine(text) { return isAgentWritten(text) ? text : `${text || ''}${text ? '\n\n' : ''}${AGENT_LINE}`; }
const sameOwner = (a, b) => Boolean(a && b && a.person_id === b.person_id && a.workspace_id === b.workspace_id);
const DAY = 86400000, KEEP = 30 * DAY;
const fields = {
  createIssue: ['team_id', 'title', 'description', 'project_id', 'assignee_id', 'state_id', 'label_ids', 'priority'],
  updateIssue: ['title', 'description', 'project_id', 'assignee_id', 'state_id', 'label_ids', 'add_label_ids', 'remove_label_ids', 'priority'],
  createComment: ['body', 'parent_id'], updateComment: ['comment_id', 'body']
};
function validate(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new LinearError('invalid');
  const { key, op, issueId, input } = request;
  if (typeof key !== 'string' || !key.trim() || !Object.hasOwn(fields, op) || !input || typeof input !== 'object' || Array.isArray(input)) throw new LinearError('invalid');
  if (op !== 'createIssue' && (typeof issueId !== 'string' || !issueId)) throw new LinearError('invalid');
  if (op === 'createIssue' && issueId != null) throw new LinearError('invalid');
  if (Object.keys(input).some(k => !fields[op].includes(k))) throw new LinearError('invalid');
  const required = op === 'createIssue' ? ['team_id', 'title'] : op === 'createComment' ? ['body'] : op === 'updateComment' ? ['comment_id', 'body'] : [];
  if (required.some(k => typeof input[k] !== 'string' || !input[k])) throw new LinearError('invalid');
  for (const [k, v] of Object.entries(input)) {
    if (k.endsWith('_ids')) { if (!Array.isArray(v) || v.some(id => typeof id !== 'string' || !id)) throw new LinearError('invalid'); }
    else if (k === 'priority') { if (!Number.isInteger(v) || v < 0 || v > 4) throw new LinearError('invalid'); }
    else if (k === 'description') { if (v !== null && typeof v !== 'string') throw new LinearError('invalid'); }
    else if (['project_id', 'assignee_id', 'state_id', 'parent_id'].includes(k)) { if (v !== null && (typeof v !== 'string' || !v)) throw new LinearError('invalid'); }
    else if (typeof v !== 'string' || !v) throw new LinearError('invalid');
  }
  if (op === 'updateIssue' && !Object.keys(input).length) throw new LinearError('invalid');
}
function matches(entry, record) {
  return Object.entries(entry.input).every(([key, value]) => {
    if (key === 'comment_id') return true;
    if (key === 'add_label_ids') return value.every(id => record.label_ids.includes(id));
    if (key === 'remove_label_ids') return value.every(id => !record.label_ids.includes(id));
    if (key === 'label_ids') return value.length === record.label_ids.length && value.every(id => record.label_ids.includes(id));
    return record[key] === value;
  });
}
class Writes {
  constructor(hub) { this.hub = hub; this.file = path.join(hub.stateDir, 'linear', 'writes.json'); this.entries = []; this.unreadable = false; this.queue = Promise.resolve(); this.sending = null; this.kickRequested = false; this.closed = false; this.handlers = new Map(); this.delivering = new Set(); this.holdUntil = 0; this.holdBackoff = 5000; this.successCount = 0; }
  attach(signin, reads, changed) { this.signin = signin; this.reads = reads; this.changed = changed; }
  async init() {
    try {
      const data = await readJson(this.file, null);
      if (data !== null && (!data || data.version !== 1 || !Array.isArray(data.entries) || data.entries.some(e => !e || typeof e.key !== 'string' || typeof e.id !== 'string' || typeof e.op !== 'string' || !e.owner || typeof e.owner.workspace_id !== 'string' || typeof e.owner.person_id !== 'string' || !['waiting', 'sending', 'uncertain', 'settled'].includes(e.status)))) throw new Error();
      this.entries = data?.entries || []; this.holdUntil = data?.holdUntil || 0; this.holdBackoff = data?.holdBackoff || 5000; this.successCount = data?.successCount || 0;
      for (const entry of this.entries) if (entry.status === 'sending') entry.status = 'uncertain';
    } catch { this.unreadable = true; }
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  waiting(owner) { return this.entries.filter(e => e.status !== 'settled' && (!owner || sameOwner(e.owner, owner))).length; }
  belongsTo(owner) { return this.entries.every(e => e.status === 'settled' || sameOwner(e.owner, owner)); }
  async idle(ms) { if (this.sending) await Promise.race([this.sending.catch(() => {}), new Promise(resolve => { const timer = setTimeout(resolve, ms); timer.unref?.(); })]); }
  async save(entries = this.entries, holdUntil = this.holdUntil, holdBackoff = this.holdBackoff) {
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify({ version: 1, entries, holdUntil, holdBackoff, successCount: this.successCount }, null, 2)}\n`));
    this.entries = entries; this.holdUntil = holdUntil; this.holdBackoff = holdBackoff;
  }
  async clearWaiting() {
    if (this.unreadable) { await this.hub.state.queued(this.file, () => require('node:fs/promises').unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; })); this.unreadable = false; return; }
    const entries = this.entries.filter(e => e.status === 'settled');
    if (entries.length !== this.entries.length) await this.save(entries);
  }
  async add(request) {
    validate(request);
    return this.exclusive(async () => {
      if (this.closed || this.signin.record?.signing_out) throw new LinearError('signed-out');
      if (this.signin.storageUnreadable()) throw new LinearError('ended');
      const owner = this.signin.owner(); if (!owner) throw new LinearError('signed-out');
      const now = this.hub.now();
      const entries = this.entries.filter(e => e.status !== 'settled' || now - e.settledAt < KEEP);
      const existing = entries.find(e => e.key === request.key && sameOwner(e.owner, owner));
      if (existing) return { key: existing.key, id: existing.id };
      const create = request.op.startsWith('create');
      const id = create ? crypto.randomUUID() : request.op === 'updateIssue' ? request.issueId : request.input.comment_id;
      const input = structuredClone(request.input);
      if (typeof input.description === 'string' && input.description) input.description = withAgentLine(input.description);
      if (typeof input.body === 'string' && input.body) input.body = withAgentLine(input.body);
      const entry = { key: request.key, id, op: request.op, issueId: create && request.op === 'createIssue' ? id : request.issueId, input, owner, status: 'waiting', retryAt: 0, backoff: 5000 };
      await this.save([...entries, entry]); await this.changed(); this.kick();
      return { key: entry.key, id };
    });
  }
  get(key) {
    const owner = this.signin.owner();
    if (!owner || this.signin.storageUnreadable() || this.signin.record?.signing_out) return null;
    const e = this.entries.find(item => item.key === key && sameOwner(item.owner, owner) && (item.status !== 'settled' || this.hub.now() - item.settledAt < KEEP));
    if (!e) return null;
    return structuredClone(e.status === 'settled' ? { key: e.key, id: e.id, status: e.status, ok: e.ok, ...(e.ok ? { record: e.record } : { kind: e.kind }) } : { key: e.key, id: e.id, status: e.status, ok: null });
  }
  onSettled(prefix, handler) {
    if (typeof prefix !== 'string' || typeof handler !== 'function') throw new LinearError('invalid');
    const token = {}; this.handlers.set(token, { prefix, handler }); this.deliver();
    return () => this.handlers.delete(token);
  }
  deliver() {
    if (this.closed || this.signin.storageUnreadable() || this.signin.record?.signing_out) return;
    const owner = this.signin.owner(), now = this.hub.now();
    for (const e of this.entries) {
      if (e.status !== 'settled' || e.delivered || !sameOwner(e.owner, owner) || now - e.settledAt >= KEEP || this.delivering.has(e)) continue;
      const registration = [...this.handlers.values()].find(h => e.key.startsWith(h.prefix)); if (!registration) continue;
      this.delivering.add(e);
      const result = { key: e.key, id: e.id, ok: e.ok, ...(e.ok ? { record: e.record } : { kind: e.kind }) };
      Promise.resolve().then(() => {
        if (this.closed || this.signin.storageUnreadable() || this.signin.record?.signing_out || !sameOwner(e.owner, this.signin.owner())) throw new LinearError('signed-out');
        return registration.handler(structuredClone(result));
      }).then(() => this.exclusive(async () => {
        if (this.closed || this.signin.storageUnreadable() || this.signin.record?.signing_out || !this.entries.includes(e) || !sameOwner(e.owner, this.signin.owner())) return;
        await this.save(this.entries.map(item => item === e ? { ...item, delivered: true } : item));
      })).catch(() => {}).finally(() => this.delivering.delete(e));
    }
  }
  kick() {
    if (this.closed || !this.signin.working() || this.hub.now() < this.holdUntil) return;
    if (this.sending) { this.kickRequested = true; return; }
    const work = this.run().catch(() => {}).finally(() => {
      if (this.sending === work) this.sending = null;
      if (this.kickRequested) { this.kickRequested = false; this.kick(); }
    });
    this.sending = work;
  }
  async noteSuccess() {
    this.successCount++;
    if (!this.entries.some(e => e.status !== 'settled' && e.serverSince != null)) return;
    await this.exclusive(async () => {
      if (!this.closed && !this.signin.storageUnreadable() && !this.signin.record?.signing_out) await this.save();
    });
  }
  async tick() {
    if (this.closed || this.signin.storageUnreadable()) return;
    await this.exclusive(async () => {
      const entries = this.entries.filter(e => e.status !== 'settled' || this.hub.now() - e.settledAt < KEEP);
      if (entries.length !== this.entries.length) await this.save(entries);
    });
    this.deliver(); this.kick();
  }
  async close() { this.closed = true; if (this.sending) await this.sending; await this.queue; }
  async run() {
    for (;;) {
      const entry = await this.exclusive(() => this.next());
      if (!entry || this.closed) return;
      await this.process(entry);
      if (this.closed) return;
    }
  }
  async next() {
    if (!this.signin.working() || this.closed || this.hub.now() < this.holdUntil) return null;
    const owner = this.signin.owner(), blocked = new Set();
    for (const e of this.entries) {
      if (e.status === 'settled' || !sameOwner(e.owner, owner)) continue;
      if (blocked.has(e.issueId)) continue;
      blocked.add(e.issueId);
      const parents = this.entries.filter(p => sameOwner(p.owner, owner) && p.op.startsWith('create') && p !== e && (p.id === e.issueId || p.id === e.input?.parent_id));
      if (parents.some(p => p.status === 'settled' && !p.ok)) { await this.settle(e, false, 'parent-failed'); continue; }
      if (parents.some(p => p.status !== 'settled') || (e.retryAt || 0) > this.hub.now()) continue;
      return e;
    }
    return null;
  }
  async replace(e, patch) {
    if (this.closed || this.signin.storageUnreadable() || !this.entries.includes(e)) return null;
    const next = { ...e, ...patch }; await this.save(this.entries.map(item => item === e ? next : item)); return next;
  }
  async settle(e, ok, value) {
    const entry = await this.replace(e, { status: 'settled', settledAt: this.hub.now(), ok, ...(ok ? { record: value } : { kind: value }) });
    if (entry) { if (ok) this.holdBackoff = 5000; await this.changed(); this.deliver(); }
  }
  async update(e, patch) { return this.exclusive(() => this.replace(e, patch)); }
  async finish(e, ok, value) { return this.exclusive(() => this.settle(e, ok, value)); }
  async lookup(e) { return e.op.endsWith('Issue') ? this.reads.issue(e.id) : this.reads.comment(e.id); }
  async process(e) {
    try {
      if (e.status === 'uncertain' || e.status === 'sending') return await this.reconcile(e);
      if (e.op.startsWith('update') && !e.updatedAt) {
        const record = await this.lookup(e);
        e = await this.update(e, { updatedAt: record.updated_at }); if (!e) return;
      }
      e = await this.exclusive(async () => {
        if (this.closed || !this.signin.working() || !sameOwner(e.owner, this.signin.owner())) return null;
        return this.replace(e, { status: 'sending' });
      });
      if (!e) return;
      const input = { ...e.input }; delete input.comment_id;
      if (e.op === 'createIssue') input.id = e.id;
      if (e.op === 'createComment') { input.id = e.id; input.issue_id = e.issueId; }
      const record = e.op.startsWith('create') ? await this.reads[e.op](input) : await this.reads[e.op](e.id, input);
      await this.finish(e, true, record);
    } catch (error) { if (e) await this.failed(e, error); }
  }
  async reconcile(e) {
    let record;
    try { record = await this.lookup(e); }
    catch (error) {
      if (error.kind !== 'not-found') throw error;
      if (!e.op.startsWith('create')) return this.finish(e, false, 'not-found');
      if (e.refusal) return this.finish(e, false, e.refusal);
      return this.update(e, { status: 'waiting', resent: true, retryAt: 0 });
    }
    if (e.op.startsWith('create') || matches(e, record)) return this.finish(e, true, record);
    if (record.updated_at !== e.updatedAt) return this.finish(e, false, 'conflict');
    if (e.refusal) return this.finish(e, false, e.refusal);
    return this.update(e, { status: 'waiting', resent: true, retryAt: 0 });
  }
  async failed(e, error) {
    if (this.closed) return;
    const kind = error?.kind || 'linear-error', now = this.hub.now();
    const temporary = kind === 'busy' || kind === 'offline' || kind === 'ended' || kind === 'signed-out' || error?.server;
    if (!temporary && ['invalid', 'not-allowed', 'not-found'].includes(kind)) {
      if (e.resent && e.op.startsWith('create')) return this.update(e, { status: 'uncertain', refusal: kind, retryAt: 0 });
      return this.finish(e, false, kind);
    }
    if (error?.server && e.serverSince != null && now - e.serverSince >= DAY && this.successCount > e.serverSuccess) return this.finish(e, false, 'linear-error');
    const uncertain = e.status === 'uncertain' || e.status === 'sending' && error?.sent !== false && kind !== 'busy' && kind !== 'ended' && kind !== 'signed-out';
    const patch = { status: uncertain ? 'uncertain' : 'waiting' };
    if (kind === 'linear-error' && e.resent && e.status === 'sending') patch.refusal = kind;
    if (kind === 'ended' || kind === 'signed-out') return this.update(e, patch);
    const delay = kind === 'busy' ? Math.max(0, (error.retry_at || now + 60000) - now) : e.backoff || 5000;
    patch.retryAt = now + delay; patch.backoff = Math.min((e.backoff || 5000) * 2, 300000);
    if (error?.server) { patch.serverSince = e.serverSince ?? now; patch.serverSuccess = e.serverSuccess ?? this.successCount; }
    await this.exclusive(async () => {
      if (!this.entries.includes(e) || this.closed || this.signin.storageUnreadable()) return;
      const global = kind === 'busy' || kind === 'offline' && !error?.server;
      const holdUntil = global ? Math.max(this.holdUntil, now + (kind === 'busy' ? delay : this.holdBackoff)) : this.holdUntil;
      const backoff = global ? Math.min(this.holdBackoff * 2, 300000) : this.holdBackoff;
      const next = { ...e, ...patch }; await this.save(this.entries.map(item => item === e ? next : item), holdUntil, backoff);
    });
  }
}
module.exports = { Writes, AGENT_LINE, withAgentLine, isAgentWritten };

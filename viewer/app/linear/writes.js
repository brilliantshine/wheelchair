'use strict';
const crypto = require('node:crypto');
const { atomicWrite, readJson } = require('../state');
const { LinearError } = require('./client');
const { isRefusal } = require('./refusals');
const attachments = require('./attachments');
const { byOperation, validateResource } = require('./resources');
const AGENT_LINE = 'Written by an agent in Wheelchair.';
function isAgentWritten(text) { return typeof text === 'string' && (text.trimEnd() === AGENT_LINE || text.trimEnd().endsWith(`\n\n${AGENT_LINE}`)); }
function withAgentLine(text) { return isAgentWritten(text) ? text : `${text || ''}${text ? '\n\n' : ''}${AGENT_LINE}`; }
const sameOwner = (a, b) => Boolean(a && b && a.person_id === b.person_id && a.workspace_id === b.workspace_id);
const sameGuard = (a, b) => Boolean(a && b && a.claim_id === b.claim_id && a.source_id === b.source_id && a.revision === b.revision);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validGuard(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  return keys.length === 3 && keys[0] === 'claim_id' && keys[1] === 'revision' && keys[2] === 'source_id' &&
    typeof value.claim_id === 'string' && value.claim_id.length > 0 &&
    typeof value.source_id === 'string' && value.source_id.length > 0 &&
    typeof value.revision === 'string' && value.revision.length > 0;
}
function commentPayloadHash(issueId, input) {
  const body = withAgentLine(input.body);
  const parent_id = input.parent_id ?? null;
  return crypto.createHash('sha256').update(JSON.stringify({ issueId, body, parent_id })).digest('hex');
}
const DAY = 86400000, KEEP = 30 * DAY;
const FIRST_RETRY = 5000, MAX_RETRY = 300000;
const fields = {
  createIssue: ['team_id', 'title', 'description', 'project_id', 'assignee_id', 'state_id', 'label_ids', 'priority', 'parent_id'],
  updateIssue: ['title', 'description', 'project_id', 'assignee_id', 'state_id', 'label_ids', 'add_label_ids', 'remove_label_ids', 'priority'],
  createComment: ['body', 'parent_id'], updateComment: ['comment_id', 'body']
};
function validate(request, { guardedComment = false } = {}) {
  const { op, issueId, input, expect, owner, by_user, guard: commentGuard } = request;
  if (guardedComment && (op !== 'createComment' || typeof request.id !== 'string' || !UUID_RE.test(request.id) || !validGuard(commentGuard))) throw new LinearError('invalid');
  if (commentGuard !== undefined && (!guardedComment || op !== 'createComment' || !validGuard(commentGuard))) throw new LinearError('invalid');
  const idAllowed = op === 'createIssue' || byOperation(op) || (guardedComment && op === 'createComment');
  if (request.id !== undefined && (!idAllowed || typeof request.id !== 'string' || !UUID_RE.test(request.id))) throw new LinearError('invalid');
  const id = value => typeof value === 'string' && value.length > 0;
  const ids = value => Array.isArray(value) && value.every(id);
  if (owner !== undefined && (!owner || typeof owner !== 'object' || Array.isArray(owner) || Object.keys(owner).sort().join() !== 'person_id,workspace_id' || !id(owner.person_id) || !id(owner.workspace_id))) throw new LinearError('invalid');
  if (attachments.isAttachment(op)) return attachments.validateAttachment(request);
  if (by_user !== undefined && (op !== 'createIssue' || by_user !== true)) throw new LinearError('invalid');
  if (expect !== undefined) {
    if (op !== 'updateIssue' || !expect || typeof expect !== 'object' || Array.isArray(expect) || !Object.keys(expect).length || Object.keys(expect).some(key => !['assignee_id', 'state_id', 'labels', 'title', 'description'].includes(key))) throw new LinearError('invalid');
    for (const key of ['assignee_id', 'state_id']) if (Object.hasOwn(expect, key) && expect[key] !== null && !id(expect[key])) throw new LinearError('invalid');
    for (const key of ['title', 'description']) if (Object.hasOwn(expect, key) && expect[key] !== null && typeof expect[key] !== 'string') throw new LinearError('invalid');
    if (Object.hasOwn(expect, 'labels')) {
      const labels = expect.labels;
      if (!labels || typeof labels !== 'object' || Array.isArray(labels) || Object.keys(labels).sort().join() !== 'among,present' || !ids(labels.among) || !ids(labels.present) || labels.present.some(value => !labels.among.includes(value))) throw new LinearError('invalid');
    }
  }
  if (byOperation(op)) {
    if (issueId != null || expect !== undefined || by_user !== undefined) throw new LinearError('invalid');
    validateResource(byOperation(op).resource, input);
    return;
  }
  if (typeof op !== 'string' || !Object.hasOwn(fields, op) || !input || typeof input !== 'object' || Array.isArray(input)) throw new LinearError('invalid');
  if (op !== 'createIssue' && (typeof issueId !== 'string' || !issueId)) throw new LinearError('invalid');
  if (op === 'createIssue' && issueId != null) throw new LinearError('invalid');
  if (Object.keys(input).some(k => !fields[op].includes(k))) throw new LinearError('invalid');
  const required = op === 'createIssue' ? ['team_id', 'title'] : op === 'createComment' ? ['body'] : op === 'updateComment' ? ['comment_id', 'body'] : [];
  if (required.some(k => typeof input[k] !== 'string' || !input[k])) throw new LinearError('invalid');
  if (op.endsWith('Comment') && !input.body.trim()) throw new LinearError('invalid');
  for (const [k, v] of Object.entries(input)) {
    if (k.endsWith('_ids')) { if (!Array.isArray(v) || v.some(id => typeof id !== 'string' || !id)) throw new LinearError('invalid'); }
    else if (k === 'priority') { if (!Number.isInteger(v) || v < 0 || v > 4) throw new LinearError('invalid'); }
    else if (k === 'description') { if (v !== null && typeof v !== 'string') throw new LinearError('invalid'); }
    else if (['project_id', 'assignee_id', 'state_id', 'parent_id'].includes(k)) { if (v !== null && (typeof v !== 'string' || !v)) throw new LinearError('invalid'); }
    else if (typeof v !== 'string' || !v) throw new LinearError('invalid');
  }
  if (expect?.labels && ['add_label_ids', 'remove_label_ids'].some(key => (input[key] || []).some(value => !expect.labels.among.includes(value)))) throw new LinearError('invalid');
  if (op === 'updateIssue' && !Object.keys(input).length) throw new LinearError('invalid');
}
function matches(entry, record) {
  return Object.entries(entry.input).every(([key, value]) => {
    if (key === 'comment_id') return true;
    if (key === 'add_label_ids') return value.every(id => record.label_ids.includes(id));
    if (key === 'remove_label_ids') return value.every(id => !record.label_ids.includes(id));
    if (key === 'label_ids') {
      const labels = new Set(value);
      return labels.size === new Set(record.label_ids).size && record.label_ids.every(id => labels.has(id));
    }
    return record[key] === value;
  });
}
function equalSet(a, b) { return new Set(a).size === new Set(b).size && a.every(value => b.includes(value)); }
function intendedLabels(input, labels) {
  const base = input.label_ids || labels.present;
  const removed = input.remove_label_ids || [];
  const added = input.add_label_ids || [];
  return [...new Set([...base.filter(id => !removed.includes(id)), ...added])].filter(id => labels.among.includes(id));
}
function guard(entry, record) {
  const expect = entry.expect;
  const labels = expect.labels;
  const current = labels && record.label_ids.filter(id => labels.among.includes(id));
  const labelInput = Object.fromEntries(Object.entries(entry.input).filter(([key]) => ['add_label_ids', 'remove_label_ids', 'label_ids'].includes(key)));
  const values = Object.entries(entry.input).filter(([key]) => !Object.hasOwn(labelInput, key));
  const labelsChanged = Object.keys(labelInput).length > 0;
  const labelsMatch = !labelsChanged || (labels ? equalSet(current, intendedLabels(entry.input, labels)) : matches({ input: labelInput }, record));
  if (values.every(([key, value]) => record[key] === value) && labelsMatch) return 'success';
  if (Object.entries(expect).some(([key, value]) => key === 'labels' ? !equalSet(current, value.present) : record[key] !== value)) return 'conflict';
  return 'send';
}
function attachmentIntent({ op, issueId, input }) {
  const json = JSON.stringify({ op, issueId, input }, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  return crypto.createHash('sha256').update(json).digest('hex');
}
function settledEntry(entry, ok, value, settledAt) {
  const { key, id, op, owner, project, may_exist, guard: commentGuard, issueId, payload_hash, intent } = entry;
  const guardMeta = commentGuard ? { guard: commentGuard, ...(issueId ? { issueId } : {}), ...(payload_hash ? { payload_hash } : {}) } : {};
  return { key, id: intent && ok ? value.id ?? id : id, op, owner, project, ...guardMeta, ...(intent ? { intent } : {}), ...(may_exist ? { may_exist: true } : {}), status: 'settled', settledAt, ok, ...(ok ? { record: value } : typeof value === 'object' ? value : { kind: value }) };
}
function deliveredEntry(entry) {
  if (entry.intent) return { ...entry, delivered: true };
  const receipt = settledEntry(entry, entry.ok, entry.kind, entry.settledAt);
  delete receipt.record;
  return { ...receipt, delivered: true };
}
// Whether Linear gave any answer to the call that failed.
function wasAnswered(error) {
  return Boolean(error?.server || error?.answered || (error?.sent === true && !['offline', 'busy'].includes(error?.kind)));
}
class Writes {
  // An entry's own lookup does not prove that another operation is working.
  lookupSuccesses = new WeakMap();
  needsCompaction = false;
  constructor(hub, { file, workspaceId, projects, handlers }) { this.hub = hub; this.file = file; this.workspaceId = workspaceId; this.projects = projects; this.handlers = handlers; this.entries = []; this.outgoingComments = new Set(); this.commentGuard = null; this.unreadable = false; this.queue = Promise.resolve(); this.sending = null; this.kickRequested = false; this.closed = false; this.delivering = new Set(); this.holdUntil = 0; this.holdBackoff = FIRST_RETRY; this.limitedUntil = 0; }
  attach(signin, reads, client, changed) { this.signin = signin; this.reads = reads; this.client = client; this.changed = changed; }
  setCommentGuard(handler) {
    if (handler !== null && typeof handler !== 'function') throw new LinearError('invalid');
    this.commentGuard = handler;
    if (handler && !this.closed) this.kick();
  }
  hasOutgoingComment(id) { return typeof id === 'string' && id.length > 0 && this.outgoingComments.has(id); }
  async init() {
    try {
      const data = await readJson(this.file, null);
      const validEntry = e => e && typeof e.key === 'string' && typeof e.id === 'string' && typeof e.op === 'string' && typeof e.project === 'string' && e.project && e.owner && typeof e.owner.workspace_id === 'string' && typeof e.owner.person_id === 'string' && ['waiting', 'sending', 'uncertain', 'settled'].includes(e.status) && (e.guard === undefined || (e.op === 'createComment' && validGuard(e.guard)));
      if (data !== null && (!data || data.version !== 1 || !Array.isArray(data.entries) || data.entries.some(e => !validEntry(e)) || (data.outgoingComments !== undefined && (!Array.isArray(data.outgoingComments) || data.outgoingComments.some(id => typeof id !== 'string' || !id))))) throw new Error();
      this.entries = data?.entries || [];
      this.outgoingComments = new Set(data?.outgoingComments || []);
      let seededOutgoing = false;
      for (const entry of this.entries) {
        if (entry.op === 'createComment' && !this.outgoingComments.has(entry.id)) {
          this.outgoingComments.add(entry.id);
          seededOutgoing = true;
        }
      }
      this.holdUntil = data?.holdUntil || 0;
      this.holdBackoff = data?.holdBackoff || FIRST_RETRY;
      this.limitedUntil = data?.limitedUntil || 0;
      this.client.restorePause(this.limitedUntil);
      for (const entry of this.entries) if (entry.status === 'sending') entry.status = 'uncertain';
      this.needsCompaction = seededOutgoing || this.entries.some(e => e.status === 'settled' && (Object.hasOwn(e, 'input') || e.delivered && !e.intent && Object.hasOwn(e, 'record')));
      if (this.needsCompaction) {
        this.entries = this.entries.map(e => {
          if (e.status !== 'settled') return e;
          if (e.delivered) return deliveredEntry(e);
          return settledEntry(e, e.ok, e.ok ? e.record : { kind: e.kind, ...(e.record ? { record: e.record } : {}) }, e.settledAt);
        });
      }
    } catch { this.unreadable = true; }
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  waiting(project) { return this.entries.filter(e => e.status !== 'settled' && (!project || e.project === project)).length; }
  belongsTo(owner) { return this.entries.every(e => e.status === 'settled' || sameOwner(e.owner, owner)); }
  async idle(ms) { if (this.sending) await Promise.race([this.sending.catch(() => {}), new Promise(resolve => { const timer = setTimeout(resolve, ms); timer.unref?.(); })]); }
  async save(entries = this.entries, holdUntil = this.holdUntil, holdBackoff = this.holdBackoff, limitedUntil = this.limitedUntil, outgoingComments = this.outgoingComments) {
    const savedOutgoing = [...outgoingComments].sort();
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify({ version: 1, entries, holdUntil, holdBackoff, limitedUntil, outgoingComments: savedOutgoing }, null, 2)}\n`));
    this.entries = entries; this.holdUntil = holdUntil; this.holdBackoff = holdBackoff; this.limitedUntil = limitedUntil;
    this.outgoingComments = outgoingComments instanceof Set ? outgoingComments : new Set(outgoingComments);
    this.needsCompaction = false;
  }
  async clearWaiting() {
    if (this.unreadable) { await this.hub.state.queued(this.file, () => require('node:fs/promises').unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; })); this.outgoingComments = new Set(); this.unreadable = false; return; }
    await this.drop(() => true);
  }
  async drop(match) {
    const now = this.hub.now();
    const entries = this.entries.map(e => e.status !== 'settled' && match(e) ? settledEntry({ ...e, may_exist: e.status === 'sending' || e.status === 'uncertain' }, false, 'workspace-changed', now) : e);
    if (entries.every((e, i) => e === this.entries[i])) return;
    await this.save(entries); await this.changed(); this.deliver();
  }
  async dropLeft() {
    return this.exclusive(() => this.projects.readable() ? this.drop(e => !this.projects.uses(e.project, this.workspaceId)) : undefined);
  }
  async add(project, request) {
    try {
      if (!request || typeof request !== 'object' || Array.isArray(request) || typeof request.key !== 'string' || !request.key.trim()) throw new LinearError('invalid');
      return await this.exclusive(() => this.admit(project, request));
    } catch (error) {
      if (error instanceof LinearError) throw error;
      throw new LinearError('linear-error', { sent: false });
    }
  }
  async addGuardedComment(project, request) {
    try {
      if (!request || typeof request !== 'object' || Array.isArray(request) || typeof request.key !== 'string' || !request.key.trim()) throw new LinearError('invalid');
      return await this.exclusive(() => this.admit(project, request, { guardedComment: true }));
    } catch (error) {
      if (error instanceof LinearError) throw error;
      throw new LinearError('linear-error', { sent: false });
    }
  }
  async admit(project, request, { guardedComment = false } = {}) {
    if (!this.projects.uses(project, this.workspaceId)) throw new LinearError('workspace-changed');
    if (this.closed || this.signin.record?.signing_out) throw new LinearError('signed-out');
    if (this.signin.storageUnreadable()) throw new LinearError('ended');
    const owner = this.signin.owner(); if (!owner) throw new LinearError('signed-out');
    const isAttachment = attachments.isAttachment(request.op);
    if (isAttachment || guardedComment || ['expect', 'owner', 'by_user', 'id', 'guard'].some(key => Object.hasOwn(request, key))) validate(request, { guardedComment });
    if (request.owner && !sameOwner(request.owner, owner)) throw new LinearError('workspace-changed');
    const now = this.hub.now();
    const entries = this.entries.filter(e => e.status !== 'settled' || now - e.settledAt < KEEP);
    const existing = entries.find(e => e.key === request.key && e.project === project && sameOwner(e.owner, owner));
    const intent = isAttachment ? attachmentIntent(request) : undefined;
    if (existing) {
      if ((isAttachment && intent !== existing.intent) || (existing.intent && !isAttachment)) throw new LinearError('conflict', { sent: false });
      if (guardedComment || existing.guard) {
        if (!guardedComment || !existing.guard || existing.op !== 'createComment') throw new LinearError('invalid');
        const existingHash = existing.payload_hash || (existing.input ? commentPayloadHash(existing.issueId, existing.input) : null);
        if (existing.id !== request.id || existing.issueId !== request.issueId || !sameGuard(existing.guard, request.guard) || !existingHash || existingHash !== commentPayloadHash(request.issueId, request.input)) {
          throw new LinearError('invalid');
        }
      }
      return { key: existing.key, id: existing.id };
    }
    validate(request, { guardedComment });
    if (guardedComment) {
      const conflict = entries.find(e => e.key !== request.key && e.project === project && sameOwner(e.owner, owner) && (e.id === request.id || (e.guard && e.guard.claim_id === request.guard.claim_id)));
      if (conflict) throw new LinearError('invalid');
    }
    const create = request.op.startsWith('create');
    const id = isAttachment ? request.input.attachment_id || crypto.randomUUID() : create ? request.id || crypto.randomUUID() : request.op === 'updateIssue' ? request.issueId : request.input.comment_id;
    const resource = byOperation(request.op);
    const input = resource ? validateResource(resource.resource, request.input) : structuredClone(request.input);
    if (!request.by_user && input.description?.trim()) input.description = withAgentLine(input.description);
    if (input.body) input.body = withAgentLine(input.body);
    const entry = { key: request.key, id, op: request.op, issueId: request.op === 'createIssue' ? id : request.issueId, input, owner, project, ...(intent ? { intent } : {}), ...(request.expect === undefined ? {} : { expect: structuredClone(request.expect) }), ...(guardedComment ? { guard: structuredClone(request.guard), payload_hash: commentPayloadHash(request.issueId, input) } : {}), status: 'waiting', retryAt: 0, backoff: FIRST_RETRY };
    const nextOutgoing = request.op === 'createComment' && !this.outgoingComments.has(id) ? new Set([...this.outgoingComments, id]) : this.outgoingComments;
    try { await this.save([...entries, entry], this.holdUntil, this.holdBackoff, this.limitedUntil, nextOutgoing); }
    catch { throw new LinearError('linear-error', { sent: false }); }
    await this.changed(); this.kick();
    return { key: entry.key, id };
  }
  get(project, key) {
    const owner = this.signin.owner();
    if (!owner || this.signin.storageUnreadable() || this.signin.record?.signing_out) return null;
    const e = this.entries.find(item => item.key === key && item.project === project && sameOwner(item.owner, owner) && (item.status !== 'settled' || this.hub.now() - item.settledAt < KEEP));
    if (!e) return null;
    return structuredClone(e.status === 'settled' ? { key: e.key, id: e.id, status: e.status, ok: e.ok, ...(e.may_exist ? { may_exist: true } : {}), ...(e.ok ? { record: e.record ?? null } : { kind: e.kind, ...(e.record ? { record: e.record } : {}) }) } : { key: e.key, id: e.id, status: e.status, ok: null });
  }
  deliver() {
    if (this.closed || this.unreadable) return;
    const now = this.hub.now();
    for (const e of this.entries) {
      if (e.status !== 'settled' || e.delivered || now - e.settledAt >= KEEP || this.delivering.has(e)) continue;
      const registration = [...this.handlers.values()].find(h => e.key.startsWith(h.prefix)); if (!registration) continue;
      this.delivering.add(e);
      const { machine, project } = this.projects.parts(e.project);
      const result = { key: e.key, id: e.id, workspace_id: e.owner.workspace_id, machine, project, ok: e.ok, ...(e.may_exist ? { may_exist: true } : {}), ...(e.ok ? { record: e.record } : { kind: e.kind, ...(e.record ? { record: e.record } : {}) }) };
      Promise.resolve().then(() => { if (!this.closed) return registration.handler(structuredClone(result)); throw new LinearError('signed-out'); }).then(() => this.exclusive(async () => {
        if (!this.closed && this.entries.includes(e)) await this.save(this.entries.map(item => item === e ? deliveredEntry(item) : item));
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
  resetOfflineBackoff() {
    if (this.closed || (this.holdBackoff === FIRST_RETRY && !this.sending)) return;
    this.exclusive(async () => {
      if (!this.closed && !this.signin.storageUnreadable() && !this.signin.record?.signing_out && this.holdBackoff !== FIRST_RETRY) {
        await this.save(this.entries, this.holdUntil, FIRST_RETRY);
      }
    }).catch(() => {});
  }
  async tick() {
    if (this.closed || this.unreadable) return;
    await this.dropLeft();
    await this.exclusive(async () => {
      if (this.closed || this.unreadable) return;
      const entries = this.entries.filter(e => e.status !== 'settled' || this.hub.now() - e.settledAt < KEEP);
      if (this.needsCompaction || entries.length !== this.entries.length) await this.save(entries);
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
    if (this.signin.signingOut || !this.signin.working() || this.closed || !this.projects.readable() || this.hub.now() < this.holdUntil) return null;
    const owner = this.signin.owner(), blocked = new Set();
    const creates = new Map(this.entries.filter(e => sameOwner(e.owner, owner) && e.op.startsWith('create') && !byOperation(e.op)).map(e => [e.id, e]));
    let ready = null;
    for (const e of this.entries) {
      if (e.status === 'settled' || !sameOwner(e.owner, owner) || !this.projects.uses(e.project, this.workspaceId)) continue;
      const parents = [e.issueId, e.input?.parent_id, e.input?.comment_id].map(id => creates.get(id)).filter(p => p && p !== e);
      if (parents.some(p => p.status === 'settled' && !p.ok && !p.may_exist)) {
        const failed = await this.settle(e, false, 'parent-failed');
        if (failed && creates.get(e.id) === e) creates.set(e.id, failed);
        continue;
      }
      const orderId = byOperation(e.op) ? e.id : e.issueId;
      if (blocked.has(orderId)) continue;
      blocked.add(orderId);
      if (e.guard && typeof this.commentGuard !== 'function') continue;
      if (!ready && !parents.some(p => p.status !== 'settled') && (e.retryAt || 0) <= this.hub.now()) ready = e;
    }
    return ready;
  }
  async replace(e, next) {
    if (this.closed || this.signin.storageUnreadable() || !this.entries.includes(e)) return null;
    await this.save(this.entries.map(item => item === e ? next : item));
    if (next.status !== 'settled' && this.lookupSuccesses.has(e)) this.lookupSuccesses.set(next, this.lookupSuccesses.get(e));
    return next;
  }
  async settle(e, ok, value) {
    const entry = await this.replace(e, settledEntry(e, ok, value, this.hub.now()));
    if (entry) { await this.changed(); this.deliver(); }
    return entry;
  }
  async update(e, patch) { return this.exclusive(() => this.replace(e, { ...e, ...patch })); }
  async finish(e, ok, value) { return this.exclusive(() => this.settle(e, ok, value)); }
  async lookup(e) { return byOperation(e.op) ? this.reads.resource(e.op, e.id) : e.op.endsWith('Issue') ? this.reads.issue(e.id) : this.reads.comment(e.id); }
  otherSuccessAt(e) {
    const latest = this.client.lastSuccessAt, lookup = this.lookupSuccesses.get(e);
    return lookup && latest === lookup.ownAt ? lookup.otherAt : latest;
  }
  async afterLookup(e, patch, otherAt) {
    const ownAt = this.client.lastSuccessAt;
    const next = await this.update(e, patch);
    if (next) this.lookupSuccesses.set(next, { ownAt, otherAt });
    return next;
  }
  async process(e) {
    if (attachments.isAttachment(e.op)) return this.processAttachment(e);
    if (e.expect) {
      e = await this.reconcile(e);
      if (!e || e.status === 'settled') return;
    } else if (e.status === 'uncertain' || e.status === 'sending') return this.reconcile(e);
    if (!e.expect && e.op.startsWith('update') && !e.updatedAt) {
      const otherAt = this.otherSuccessAt(e);
      let record;
      try { record = await this.lookup(e); }
      catch (error) {
        if (error.kind === 'not-found') return this.finish(e, false, 'not-found');
        return this.retry(e, error, 'waiting');
      }
      e = await this.afterLookup(e, { updatedAt: record.updated_at }, otherAt);
      if (!e) return;
    }
    let fence = null;
    if (e.guard) {
      if (typeof this.commentGuard !== 'function') return;
      try { fence = await this.commentGuard(structuredClone(e)); }
      catch (error) { return this.failedGuard(e, error); }
      if (typeof fence !== 'function') return this.failedGuard(e, new LinearError('linear-error', { sent: false }));
    }
    const fenceOk = () => {
      if (!fence) return true;
      try { return fence() === true; } catch { return false; }
    };
    e = await this.exclusive(async () => {
      if (this.closed || !this.signin.working() || !sameOwner(e.owner, this.signin.owner()) || !this.entries.includes(e)) return null;
      if (e.guard && !fenceOk()) return this.replace(e, { ...e, status: 'waiting', retryAt: this.hub.now() + (e.backoff || FIRST_RETRY), backoff: Math.min((e.backoff || FIRST_RETRY) * 2, MAX_RETRY) });
      return this.replace(e, { ...e, status: 'sending' });
    });
    if (!e || e.status !== 'sending' || this.closed || !this.signin.working() || !sameOwner(e.owner, this.signin.owner())) return;

    const input = { ...e.input };
    delete input.comment_id;
    if (e.op === 'createIssue' || byOperation(e.op)) input.id = e.id;
    if (e.op === 'createComment') { input.id = e.id; input.issue_id = e.issueId; }
    let record;
    const check = () => this.entries.includes(e) && e.status === 'sending' && this.projects.readable() && this.projects.uses(e.project, this.workspaceId) && (!e.guard || (this.signin.working() && sameOwner(e.owner, this.signin.owner()) && fenceOk()));
    const options = { check, ...(e.expect || e.guard ? { noResendAfterRenewal: true, alreadyRenewed: Boolean(e.renewed) } : {}) };
    try { record = e.op.startsWith('create') ? await (byOperation(e.op) ? this.reads.write(e.op, null, input, options) : this.reads[e.op](input, options)) : await this.reads[e.op](e.id, input, options); }
    catch (error) { return this.failedSend(e, error); }
    return this.finish(e, true, record);
  }
  async failedGuard(e, error) {
    if (error instanceof LinearError) {
      const kind = error.kind || 'linear-error';
      if (isRefusal(kind)) return this.finish(e, false, kind);
      if (kind === 'workspace-changed') return error.sent === false ? this.update(e, { status: 'waiting', retryAt: 0 }) : this.finish(e, false, 'workspace-changed');
      if (['ended', 'signed-out'].includes(kind)) return;
      return this.retry(e, error, 'waiting');
    }
    return this.retry(e, new LinearError('linear-error', { sent: false }), 'waiting');
  }
  attachmentFence(e) {
    return !this.closed && this.entries.includes(e) && this.projects.uses(e.project, this.workspaceId)
      && e.owner.workspace_id === this.workspaceId && !this.signin.signingOut && this.signin.working() && sameOwner(e.owner, this.signin.owner());
  }
  async processAttachment(e) {
    if (!this.attachmentFence(e)) return;
    const check = () => this.attachmentFence(e);
    const query = (name, document, variables) => this.client.query(name, document, variables, { check });
    const otherAt = this.otherSuccessAt(e);
    let decision;
    try { decision = await attachments.inspect(query, e); }
    catch (error) {
      if (!check()) return;
      if (isRefusal(error.kind) || error.kind === 'conflict') return this.finish(e, false, error.kind);
      return this.retry(e, error, e.status);
    }
    if (!check()) return;
    if (decision.kind || decision.record || e.refusal) return this.finish(e, Boolean(decision.record), decision.record ?? decision.kind ?? e.refusal);
    const { attachment } = decision;
    e = await this.afterLookup(e, {
      status: 'sending', ...(attachment ? { targetId: attachment.id, updatedAt: attachment.updated_at } : {}),
      ...(e.status === 'uncertain' ? { resent: true } : {})
    }, otherAt);
    if (!e || !check()) return;
    let record;
    try { record = await attachments.mutate(this.client, e, check, attachment); }
    catch (error) {
      if (error.renewed) return this.update(e, { status: 'waiting', retryAt: 0, renewed: true });
      if (error.kind === 'attachment-reconcile') return this.update(e, { status: 'waiting', retryAt: 0 });
      if (error.kind === 'conflict' || error.kind === 'not-found' && error.sent === false) return this.finish(e, false, error.kind);
      return this.failedSend(e, error);
    }
    return this.finish(e, true, record);
  }
  async reconcile(e) {
    const otherAt = this.otherSuccessAt(e);
    let record;
    try { record = await this.lookup(e); }
    catch (error) {
      if (error.kind !== 'not-found') return this.retry(e, error, e.expect ? e.status : 'uncertain');
    }
    const create = e.op.startsWith('create');
    if (!record && !create) return this.finish(e, false, 'not-found');
    if (e.expect) {
      const decision = guard(e, record);
      if (decision === 'success') return this.finish(e, true, record);
      if (decision === 'conflict') return this.finish(e, false, { kind: 'conflict', record });
    } else {
      if (record && (create || matches(e, record))) return this.finish(e, true, record);
      if (record && record.updated_at !== e.updatedAt) return this.finish(e, false, 'conflict');
    }
    if (e.refusal) return this.finish(e, false, e.refusal);
    const retrying = e.status === 'uncertain' || e.status === 'sending';
    const patch = e.expect ? (retrying ? { resent: true } : {}) : { status: 'waiting', resent: true, retryAt: 0 };
    return this.afterLookup(e, patch, otherAt);
  }
  async failedSend(e, error) {
    const kind = error?.kind || 'linear-error';
    if (error?.renewed && (e.expect || e.guard)) return this.update(e, { status: 'waiting', retryAt: 0, renewed: true });
    if (e.renewed && wasAnswered(error) && !error?.unauthorized) {
      e = await this.update(e, { renewed: false });
      if (!e) return;
    }
    if (kind === 'workspace-changed' && error?.sent === false) return this.update(e, { status: 'waiting', retryAt: 0 });
    if (error?.sent !== false && isRefusal(kind)) {
      if (e.resent && e.op.startsWith('create')) return this.update(e, { status: 'uncertain', refusal: kind, retryAt: 0 });
      return this.finish(e, false, kind);
    }
    const uncertain = error?.sent !== false && !['busy', 'ended', 'signed-out'].includes(kind);
    const refusal = uncertain && e.resent && kind === 'linear-error' ? kind : null;
    return this.retry(e, error, uncertain ? 'uncertain' : 'waiting', refusal);
  }
  async retry(e, error, status, refusal = null) {
    const now = this.hub.now(), kind = error?.kind;
    const busy = kind === 'busy';
    const answered = wasAnswered(error);
    const offline = kind === 'offline' && !answered;
    const unreachable = offline && (error?.answered === false || !error?.retry_at);
    const success = this.otherSuccessAt(e);
    if (answered && e.serverSince != null && now - e.serverSince >= DAY &&
        success != null && success > e.serverSince) {
      return this.finish(e, false, 'linear-error');
    }
    await this.exclusive(async () => {
      if (!this.entries.includes(e) || this.closed || this.signin.storageUnreadable()) return;
      const limitDelay = busy ? (error.retry_at ?? now + 60000) - now : 0;
      const delay = busy && limitDelay > 0 ? limitDelay : offline ? this.holdBackoff : e.backoff || FIRST_RETRY;
      const retryAt = Math.max(now + delay, error?.retry_at || 0);
      const holdUntil = busy || offline ? Math.max(this.holdUntil, retryAt) : this.holdUntil;
      const holdBackoff = offline ? Math.min(this.holdBackoff * 2, MAX_RETRY) : this.holdBackoff;
      const limitedUntil = busy ? Math.max(this.limitedUntil, retryAt) : this.limitedUntil;
      const next = { ...e, status, retryAt, backoff: Math.min((e.backoff || FIRST_RETRY) * 2, MAX_RETRY) };
      if (refusal) next.refusal = refusal;
      if (answered) next.serverSince = e.serverSince ?? now;
      const entries = this.entries.map(item => {
        const candidate = item === e ? next : item;
        if (!unreachable || !Object.hasOwn(candidate, 'serverSince')) return candidate;
        const reset = { ...candidate };
        delete reset.serverSince;
        return reset;
      });
      await this.save(entries, holdUntil, holdBackoff, limitedUntil);
      if (!unreachable && this.lookupSuccesses.has(e)) this.lookupSuccesses.set(next, this.lookupSuccesses.get(e));
    });
  }
}
module.exports = { Writes, AGENT_LINE, withAgentLine, isAgentWritten };

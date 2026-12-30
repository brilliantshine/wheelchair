'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { LinearClient, LinearError, testBaseUrl } = require('./client');
const { LinearReads } = require('./reads');
const { Writes, isAgentWritten } = require('./writes');
const { Registration } = require('./registration');
const { Signin } = require('./signin');
const FIELDS = ['state', 'reason', 'notice', 'since', 'retry_at', 'person', 'workspace', 'waiting_writes', 'client_id', 'registration_url', 'addresses', 'address_changed'];
class Linear {
  constructor(hub, origins) {
    this.hub = hub;
    this.handlers = new Map();
    const projects = { uses: () => true, readable: () => true, parts: project => ({ machine: 'hub', project }) };
    this.writes = new Writes(hub, { file: path.join(hub.stateDir, 'linear', 'writes.json'), workspaceId: 'single', projects, handlers: this.handlers }); this.registration = new Registration(hub, origins);
    this.client = new LinearClient({ baseUrl: testBaseUrl(process.env), now: hub.now, onSuccess: () => { this.writes.resetOfflineBackoff(); if (!this.closed && this.signin.since !== null) { this.signin.resetTrouble(); this.changed(); } } });
    this.reads = new LinearReads({ client: this.client, isAgentWritten });
    this.signin = new Signin(hub, this.client, this.reads, this.writes, this.registration, () => this.changed());
    this.client.useSignin(this.signin);
    this.writes.attach(this.signin, this.reads, this.client, () => this.changed()); this.lastSnapshot = null; this.lastCheck = null; this.checkPromise = null; this.closed = false;
    const gap = Number(process.env.WHEELCHAIR_LINEAR_CHECK_GAP_MS ?? 30000); this.checkGap = Number.isFinite(gap) && gap >= 0 ? gap : 30000;
    for (const name of ['issue', 'issues', 'comment', 'comments', 'people', 'teams', 'projects', 'labels', 'workflowStates']) this[name] = (...args) => this.reads[name](...args);
  }
  async init() {
    await fs.chmod(path.join(this.hub.stateDir, 'linear'), 0o700).catch(error => { if (error.code !== 'ENOENT') this.signin.folderUnreadable = true; });
    await this.registration.init(); await this.writes.init(); await this.signin.init(); this.lastSnapshot = JSON.stringify(this.status()); }
  status() {
    const s = this.signin, r = s.record, reg = this.registration;
    const unreadable = s.storageUnreadable();
    const state = unreadable ? 'ended' : r?.ended ? 'ended' : s.working() ? (s.since !== null ? 'trouble' : 'connected') : reg.record ? 'signed-out' : 'setup';
    const values = { state, reason: unreadable ? 'unreadable' : r?.ended?.reason || null, notice: s.notice, since: s.since, retry_at: s.retryAt, person: r ? { name: r.person.name } : null, workspace: r ? { name: r.workspace.name } : null, waiting_writes: this.writes.waiting(), client_id: reg.record?.client_id || null, registration_url: reg.link(), addresses: reg.addresses, address_changed: reg.changed() };
    return Object.fromEntries(FIELDS.map(name => [name, values[name]]));
  }
  async changed() { const next = JSON.stringify(this.status()); if (this.lastSnapshot !== null && next !== this.lastSnapshot) this.hub.bumpSettingsRevision('linear'); this.lastSnapshot = next; }
  onSettled(prefix, handler) {
    if (typeof prefix !== 'string' || typeof handler !== 'function') throw new LinearError('invalid');
    const token = {}; this.handlers.set(token, { prefix, handler }); this.writes.deliver();
    return () => this.handlers.delete(token);
  }
  identity() { return this.signin.identity(); }
  secretsToRedact() { return this.signin.secrets(); }
  async check() {
    if (this.closed || !this.signin.working() || this.checkPromise || this.lastCheck !== null && this.hub.now() - this.lastCheck < this.checkGap) return this.status();
    this.lastCheck = this.hub.now();
    const promise = this.reads.viewer().catch(async error => { if (this.signin.working()) { this.signin.trouble(error); await this.changed(); } }).finally(() => { if (this.checkPromise === promise) this.checkPromise = null; });
    this.checkPromise = promise; return this.status();
  }
  async tick() {
    if (this.closed) return;
    if (this.signin.folderUnreadable) {
      try { await fs.chmod(path.join(this.hub.stateDir, 'linear'), 0o700); this.signin.folderUnreadable = false; await this.changed(); } catch {}
    }
    if (this.signin.attempt?.expires <= this.hub.now()) this.signin.invalidate();
    if (this.signin.record?.signing_out) {
      await this.writes.tick();
      try { await this.signin.exclusive(() => this.signin.finishSignout()); } catch {}
      return;
    }
    await this.writes.tick();
    if (!this.signin.working()) return;
    try { await this.signin.renew(); } catch {}
    if (this.signin.since !== null && this.signin.retryAt <= this.hub.now() && !this.checkPromise) { this.lastCheck = null; await this.check(); }
  }
  async close() { this.closed = true; const closingWrites = this.writes.close(); await this.signin.close(); await closingWrites; if (this.checkPromise) await this.checkPromise; }
}
module.exports = { Linear, FIELDS };

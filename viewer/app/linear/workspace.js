'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { LinearClient, testBaseUrl } = require('./client');
const { LinearReads } = require('./reads');
const { Writes, isAgentWritten } = require('./writes');
const { Changes, CHECK_INTERVAL_MS } = require('./changes');
const { Notifications } = require('./notifications');
const { Registration } = require('./registration');
const { Signin } = require('./signin');
const { UploadPlans } = require('./upload-plans');
const WORKSPACE_ID = /^[A-Za-z0-9-]{1,64}$/;
function workspaceDir(stateDir, id) {
  if (typeof id !== 'string' || !WORKSPACE_ID.test(id)) throw new Error('Invalid workspace ID');
  return path.join(stateDir, 'linear', 'workspaces', id);
}
class Workspace {
  constructor(hub, id, origins, projects, handlers, changed, projectList, baseUrl, registrations, closing, getMentionHandler = () => null) {
    this.hub = hub; this.id = id; this.dir = workspaceDir(hub.stateDir, id); this.changed = changed;
    const rawChangesGap = testBaseUrl(process.env) ? Number(process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS) : NaN;
    this.changesGap = Number.isFinite(rawChangesGap) && rawChangesGap > 0 ? rawChangesGap : CHECK_INTERVAL_MS;
    this.writes = new Writes(hub, { file: path.join(this.dir, 'writes.json'), workspaceId: id, projects, handlers });
    this.changes = new Changes(hub, { file: path.join(this.dir, 'changes.json'), workspaceId: id, projects, registrations, closing, checkGapMs: this.changesGap });
    this.notifications = new Notifications(hub, { file: path.join(this.dir, 'notifications.json'), workspaceId: id, projects, getHandler: getMentionHandler, closing, checkGapMs: this.changesGap });
    this.uploadPlans = new UploadPlans(path.join(this.dir, 'upload-plans'), hub.now);
    this.registration = new Registration(hub, origins, this.dir);
    this.client = new LinearClient({
      baseUrl: baseUrl ?? testBaseUrl(process.env), now: hub.now,
      onSuccess: () => { this.writes.resetOfflineBackoff(); if (!this.closed && this.signin.since !== null) { this.signin.resetTrouble(); this.changed(); } },
      onUnavailable: error => {
        if (!this.closed && this.signin.working() && this.signin.since === null && !this.checkPromise) {
          this.signin.trouble(error);
          this.changed();
        }
      }
    });
    this.reads = new LinearReads({ client: this.client, isAgentWritten });
    this.signin = new Signin(hub, this.client, this.reads, this.writes, this.registration, changed, this.dir, projects, id, projectList);
    this.changes.attach(this.signin, this.reads); this.notifications.attach(this.signin, this.reads); this.signin.changes = this.changes; this.client.useSignin(this.signin); this.writes.attach(this.signin, this.reads, this.client, changed);
    this.lastCheck = null; this.checkPromise = null; this.closed = false; this.ticking = null;
    const gap = Number(process.env.WHEELCHAIR_LINEAR_CHECK_GAP_MS ?? 30000); this.checkGap = Number.isFinite(gap) && gap >= 0 ? gap : 30000;
  }
  async privateFolders() {
    const root = path.join(this.hub.stateDir, 'linear');
    for (const folder of [root, path.join(root, 'workspaces'), this.dir]) await fs.chmod(folder, 0o700);
  }
  async init() {
    try { await this.privateFolders(); } catch { this.signin.folderUnreadable = true; }
    await this.uploadPlans.sweep({ startup: true }).catch(() => {});
    await this.registration.init(); await this.writes.init(); await this.changes.init(); await this.notifications.init(); await this.signin.init();
  }
  signedIn() { return this.signin.exists; }
  status() {
    const s = this.signin, r = s.record, unreadable = s.storageUnreadable();
    const state = (s.signingOut || r?.signing_out) ? 'signing-out' : unreadable || r?.ended ? 'ended' : s.since !== null ? 'trouble' : 'connected';
    return { state, reason: unreadable ? 'unreadable' : r?.ended?.reason || null, since: s.since, retry_at: s.retryAt, waiting: this.writes.waiting() };
  }
  async check() {
    if (this.closed || !this.signin.working() || this.checkPromise || this.lastCheck !== null && this.hub.now() - this.lastCheck < this.checkGap) return this.status();
    this.lastCheck = this.hub.now();
    const promise = this.reads.viewer().catch(async error => { if (this.signin.working()) { this.signin.trouble(error); await this.changed(); } }).finally(() => { if (this.checkPromise === promise) this.checkPromise = null; });
    this.checkPromise = promise; return this.status();
  }
  async tick() {
    if (this.closed) return;
    if (this.signin.folderUnreadable) { try { await this.privateFolders(); this.signin.folderUnreadable = false; await this.changed(); } catch {} }
    if (this.signin.record?.cleaning_owner && !this.signin.signingOut && !this.signin.record.signing_out) {
      try { await this.signin.exclusive(() => this.signin.finishOwnerCleanup()); } catch {}
    }
    await this.uploadPlans.sweep().catch(() => {});
    await this.writes.tick();
    if (this.signin.signingOut || this.signin.record?.signing_out) {
      await this.notifications.clear().catch(() => {});
      try { await this.signin.exclusive(() => (this.signin.signingOut || this.signin.record?.signing_out) && this.signin.finishSignout()); } catch {}
      return;
    }
    if (!this.signin.working()) return;
    try { await this.signin.renew(); } catch {}
    if (this.signin.since !== null && this.signin.retryAt <= this.hub.now() && !this.checkPromise) { this.lastCheck = null; await this.check(); }
    this.changes.tick();
    this.notifications.tick();
  }
  async close() { this.closed = true; const closingNotifications = this.notifications.close(); const closingChanges = this.changes.close(); const closingWrites = this.writes.close(); await this.signin.close(); await closingWrites; await closingChanges; await closingNotifications; if (this.checkPromise) await this.checkPromise; }
}
module.exports = { WORKSPACE_ID, workspaceDir, Workspace };

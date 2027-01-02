'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const settings = require('../settings');
const { LinearError } = require('./client');
const { fileHandle } = require('./file-handle');
const { findExisting, findById } = require('./resources');
const { Registration } = require('./registration');
const { Workspace, WORKSPACE_ID } = require('./workspace');
const { Projects } = require('./projects');
const { Attempts } = require('./attempts');
const { moveFirstLayout, rememberedFromBefore } = require('./upgrade');

const noticeView = notice => notice && ({ kind: notice.kind, person: notice.person && { name: notice.person.name }, workspace: notice.workspace && { name: notice.workspace.name }, other_person: notice.other_person && { name: notice.other_person.name }, other_workspace: notice.other_workspace && { name: notice.other_workspace.name } });
const settingsHooks = new WeakMap();
function watchSettings(state, listener) {
  if (!state) return () => {};
  let entry = settingsHooks.get(state);
  if (!entry) {
    const prev = state.afterSettingsWrite;
    const listeners = new Set();
    const wrapped = value => {
      for (const fn of [...listeners]) { try { fn(value); } catch {} }
      return prev?.(value);
    };
    entry = { prev, wrapped, listeners };
    state.afterSettingsWrite = wrapped;
    settingsHooks.set(state, entry);
  }
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (!entry.listeners.size && state.afterSettingsWrite === entry.wrapped) {
      state.afterSettingsWrite = entry.prev;
      settingsHooks.delete(state);
    }
  };
}

class Linear {
  commentGuard = null;

  constructor(hub, origins = {}, { baseUrl } = {}) {
    this.hub = hub; this.origins = origins; this.baseUrl = baseUrl; this.handlers = new Map(); this.registrations = new Map(); this.items = new Map();
    this.workspaceLostHandlers = new Set(); this.creating = new Map(); this.dropPending = false; this.changeQueue = Promise.resolve(); this.mentionHandler = null; this.mentionWatcher = null;
    this.unwatchSettings = watchSettings(hub.state, value => { for (const workspace of this.items.values()) workspace.notifications.onSettings(value); });
    this.projects = new Projects(hub, id => this.items.get(id), () => this.changed(), () => this.finishDrops(), () => { this.dropPending = true; });
    this.registration = new Registration(hub, origins); this.attempts = new Attempts(this);
    this.projects.onWorkspaceLost = keys => this.workspaceLost(keys);
    this.projects.onChoice = key => this.attempts.clear(this.attempts.projectKey(key)); this.lastSnapshot = null; this.closed = false;
  }
  async init() {
    await moveFirstLayout(this.hub); await this.projects.init(); await this.registration.init();
    let entries = [];
    try { entries = await fs.readdir(path.join(this.hub.stateDir, 'linear', 'workspaces'), { withFileTypes: true }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const entry of entries) if (entry.isDirectory() && WORKSPACE_ID.test(entry.name)) {
      await this.createWorkspace(entry.name);
    }
    try { await this.dropLeft(); } catch { this.dropPending = true; }
    this.lastSnapshot = await this.snapshot(); this.tick();
  }
  async createWorkspace(id) {
    const existing = this.items.get(id); if (existing) return existing;
    if (this.creating.has(id)) return this.creating.get(id);
    const creating = (async () => {
      const workspace = new Workspace(this.hub, id, this.origins, this.projects, this.handlers, () => this.changed(), key => this.projectList(key), this.baseUrl, this.registrations, () => this.closed, () => this.mentionHandlerFor(id));
      await fs.mkdir(workspace.dir, { recursive: true, mode: 0o700 });
      await workspace.init(); workspace.signin.onSignout = () => { workspace.notifications.clear().catch(() => {}); this.attempts.signedOut(id); };
      this.items.set(id, workspace);
      workspace.writes.setCommentGuard(this.commentGuard);
      return workspace;
    })();
    this.creating.set(id, creating);
    try { return await creating; } finally { this.creating.delete(id); }
  }
  async dropLeft() { for (const workspace of this.items.values()) { await workspace.writes.dropLeft(); await workspace.changes.dropLeft(); } }
  async finishDrops() { if (this.dropPending) { await this.dropLeft(); this.dropPending = false; } }
  async projectList(id) {
    const value = await settings.load(this.hub);
    const result = [], machines = await this.hub.state.machines();
    for (const [key, item] of Object.entries(this.projects.entries)) {
      if (item.workspace_id !== id) continue;
      const group = item.path.startsWith('multi:') ? await settings.getMultiRepoProject(this.hub, item.path.slice(6)) : null;
      let saved;
      for (const dir of value.saved_dirs || []) if (settings.projectKey(await settings.canonicalMachine(this.hub, dir.machine || 'hub', machines), dir.path) === key) { saved = dir; break; }
      const name = group?.name || saved?.name || path.basename(item.path);
      result.push({ key, name, machine: item.machine, disconnected: settings.isDisconnected(value, item.machine, item.path) });
    }
    return result;
  }
  async workspaces() {
    const rows = [];
    for (const [id, workspace] of this.items) {
      if (!workspace.signedIn()) continue;
      const record = workspace.signin.record, status = workspace.status();
      rows.push({ id, name: record?.workspace.name || workspace.registration.record?.workspace_name || id, person: record ? { name: record.person.name } : null, state: status.state, reason: status.reason, since: status.since, retry_at: status.retry_at, waiting: status.waiting, notice: noticeView(this.attempts.workspaceNotice(id)), projects: await this.projectList(id), address_changed: workspace.registration.changed(), needs_client_id: !workspace.registration.record?.client_id || record?.ended?.reason === 'registration' });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }
  async projectView(project) {
    const item = await this.projects.admit(project), id = this.projects.current(item.key), workspace = this.items.get(id);
    const all = await this.workspaces(), choices = all.filter(w => w.state !== 'signing-out');
    const remembered = [...this.items.values()].filter(w => !w.signedIn() && w.registration.record).map(w => ({ name: w.registration.record.workspace_name || w.id, client_id: w.registration.record.client_id }));
    const old = await rememberedFromBefore(this.hub); if (old) remembered.push({ name: 'From before the update', client_id: old.client_id });
    const routingNotices = this.hub.linearComments?.notices(item.key) || [];
    const routing_notices = routingNotices.map(({ kind, identifier, url }) => ({ kind, identifier, url }));
    return { routing_notices, workspace: all.find(w => w.id === id) || null, waiting: workspace?.writes.waiting(item.key) || 0, choices, setup: this.projects.entries[item.key]?.setup ? { client_id: this.projects.entries[item.key].setup.client_id } : null, notice: noticeView(this.attempts.projectNotice(item.key)), remembered, registration_url: this.registration.link(), addresses: this.registration.addresses };
  }
  async snapshot() { return JSON.stringify({ workspaces: await this.workspaces(), projects: this.projects.entries, unreadable: this.projects.unreadable, notices: this.attempts.noticesSnapshot() }); }
  changed() {
    const result = this.changeQueue.then(async () => {
      const snapshot = await this.snapshot();
      if (this.lastSnapshot !== null && snapshot !== this.lastSnapshot) this.hub.bumpSettingsRevision('linear');
      this.lastSnapshot = snapshot;
    });
    this.changeQueue = result.catch(() => {}); return result;
  }
  async forProject({ machine, project }) {
    const item = await this.projects.key({ machine, path: project }), id = this.projects.current(item.key), workspace = this.items.get(id);
    if (!workspace || !workspace.signedIn()) throw new LinearError('not-connected');
    const check = () => { if (!this.projects.uses(item.key, id)) throw new LinearError('workspace-changed'); };
    const handle = { identity: () => { check(); return workspace.signin.identity(); }, status: () => { check(); return { ...workspace.status(), waiting: workspace.writes.waiting(item.key) }; }, writes: {
      add: request => { check(); return workspace.writes.add(item.key, request); },
      addGuardedComment: request => { check(); return workspace.writes.addGuardedComment(item.key, request); },
      hasOutgoingComment: id => { check(); return workspace.writes.hasOutgoingComment(id); },
      get: key => { check(); return workspace.writes.get(item.key, key); }
    }, notifications: {
      status: () => { check(); return workspace.notifications.status(); },
      check: () => { check(); return workspace.notifications.check(); }
    } };
    handle.commentIds = ids => { check(); return workspace.reads.commentIds(ids); };
    for (const name of ['resource', 'issue', 'issues', 'comment', 'comments', 'people', 'teams', 'projects', 'projectTeams', 'labels', 'workflowStates']) handle[name] = (...args) => { check(); return workspace.reads[name](...args); };
    handle.files = fileHandle(workspace, this.projects, item.key);
    handle.findById = (resource, id) => findById(handle, resource, id);
    handle.findExisting = (resource, input) => findExisting(handle, resource, input);
    handle.role = () => { check(); return workspace.reads.role(); };
    handle.activeIssueCount = max => { check(); return workspace.reads.activeIssueCount(max); };
    return handle;
  }
  async watch({ machine, project, name, baselineComments = false }, handler) {
    if (typeof name !== 'string' || !name || typeof handler !== 'function') throw new LinearError('invalid');
    const item = await this.projects.key({ machine, path: project });
    const key = JSON.stringify([item.key, name]);
    const existing = this.registrations.get(key);
    if (existing) {
      existing.handler = handler;
      existing.baselineComments = baselineComments === true;
    } else {
      this.registrations.set(key, { project: item.key, name, handler, forgotten: false, baselineComments: baselineComments === true });
    }
  }
  async unwatch({ machine, project, name }) {
    if (typeof name !== 'string' || !name) throw new LinearError('invalid');
    const item = await this.projects.key({ machine, path: project });
    const key = JSON.stringify([item.key, name]), registration = this.registrations.get(key);
    if (registration) registration.forgotten = true;
    this.registrations.delete(key);
    for (const workspace of this.items.values()) await workspace.changes.unwatch(item.key, name);
  }
  mentionHandlerFor(workspaceId) {
    if (this.mentionWatcher && ![...this.registrations.values()].some(registration =>
      registration.name === this.mentionWatcher && !registration.forgotten && this.projects.uses(registration.project, workspaceId)
    )) return null;
    return this.mentionHandler;
  }
  onCommentMentions(handler, { watcher = null } = {}) {
    if (typeof handler !== 'function' || (watcher !== null && (typeof watcher !== 'string' || !watcher))) throw new LinearError('invalid');
    this.mentionHandler = handler;
    this.mentionWatcher = watcher;
    return () => { if (this.mentionHandler === handler) this.mentionHandler = null; };
  }
  onWorkspaceLost(handler) { this.workspaceLostHandlers.add(handler); return () => this.workspaceLostHandlers.delete(handler); }
  async workspaceLost(keys) {
    for (const key of keys) for (const handler of this.workspaceLostHandlers) {
      try { await handler(key); } catch { console.error('linear workspace lost: internal'); }
    }
  }
  setCommentGuard(handler) {
    if (typeof handler !== 'function') throw new LinearError('invalid');
    this.commentGuard = handler;
    for (const workspace of this.items.values()) workspace.writes.setCommentGuard(handler);
  }
  onSettled(prefix, handler) {
    if (typeof prefix !== 'string' || typeof handler !== 'function') throw new LinearError('invalid');
    const token = {}; this.handlers.set(token, { prefix, handler }); for (const workspace of this.items.values()) workspace.writes.deliver();
    return () => this.handlers.delete(token);
  }
  secretsToRedact() { return [...new Set([...this.items.values()].flatMap(w => w.signin.secrets()).concat(this.attempts.secrets()))]; }
  tick() {
    if (this.closed) return;
    for (const workspace of this.items.values()) if (!workspace.ticking) {
      const promise = workspace.tick().catch(() => {}).finally(() => { if (workspace.ticking === promise) workspace.ticking = null; }); workspace.ticking = promise;
    }
  }
  async close() { this.closed = true; this.unwatchSettings?.(); await this.attempts.close(); await Promise.all([...this.items.values()].map(async w => { await w.close(); if (w.ticking) await w.ticking; })); }
}
module.exports = { Linear };

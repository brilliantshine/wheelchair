'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const settings = require('../settings');
const { appError, atomicWrite, normalizeProjectPath, readJson } = require('../state');

class Projects {
  constructor(hub, workspace, changed = () => {}, dropLeft = async () => {}, dropFailed = () => {}) {
    this.hub = hub; this.workspace = workspace; this.changed = changed; this.dropLeft = dropLeft; this.dropFailed = dropFailed;
    this.file = path.join(hub.stateDir, 'linear', 'projects.json');
    this.entries = {}; this.unreadable = false; this.queue = Promise.resolve();
  }
  async init() {
    try {
      try { await fs.chmod(path.dirname(this.file), 0o700); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const value = await readJson(this.file, null);
      if (value !== null && (!value || value.version !== 1 || !value.projects || typeof value.projects !== 'object' || Array.isArray(value.projects) || Object.entries(value.projects).some(([key, item]) => !item || typeof item.machine !== 'string' || typeof item.path !== 'string' || settings.projectKey(item.machine, item.path) !== key || !(item.workspace_id === null || typeof item.workspace_id === 'string') || !(item.setup === null || item.setup && typeof item.setup.client_id === 'string')))) throw new Error('Invalid projects');
      this.entries = value?.projects || {};
    } catch { this.entries = {}; this.unreadable = true; }
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  readable() { return !this.unreadable; }
  uses(key, workspaceId) { return !this.unreadable && this.entries[key]?.workspace_id === workspaceId; }
  parts(key) {
    try { const parts = JSON.parse(key); if (Array.isArray(parts) && parts.length === 2 && parts.every(p => typeof p === 'string')) return { machine: parts[0], project: parts[1] }; } catch { /* Invalid stored key. */ }
    return null;
  }
  async key({ machine, path: project }) {
    if (typeof machine !== 'string' || !machine.trim() || typeof project !== 'string' || !(project.startsWith('/') || project.startsWith('multi:') && project.length > 6)) throw appError(400, 'Invalid project');
    const machines = await this.hub.state.machines();
    if (!await this.hub.state.resolveMachine(machines, machine)) throw appError(404, 'Unknown machine');
    const canonical = await settings.canonicalMachine(this.hub, machine, machines);
    project = normalizeProjectPath(project);
    if (project.startsWith('multi:')) {
      const group = await settings.getMultiRepoProject(this.hub, project.slice(6));
      if (!group || await settings.canonicalMachine(this.hub, group.machine, machines) !== canonical) throw appError(404, 'Not found');
    }
    return { key: settings.projectKey(canonical, project), machine: canonical, path: project };
  }
  async admit(project) { const parts = await this.key(project); await settings.projectAdmission(this.hub, parts.machine, parts.path); return parts; }
  async save(entries) {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await fs.chmod(path.dirname(this.file), 0o700);
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify({ version: 1, projects: entries }, null, 2)}\n`));
    this.entries = entries; this.unreadable = false; await this.changed();
  }
  current(key) { return this.entries[key]?.workspace_id || null; }
  async move(project, { from, to, waiting, clearSetup = false, onLost = keys => this.onWorkspaceLost?.(keys) }) {
    const admitted = typeof project === 'string' ? this.parts(project) : project;
    const input = admitted && { machine: admitted.machine, path: admitted.path ?? admitted.project };
    let lost = null;
    const result = await this.exclusive(async () => {
      if (this.readable()) await this.dropLeft();
      const item = await this.admit(input || {}), key = item.key;
      const current = this.current(key), old = current && this.workspace(current);
      const change = async () => {
        const count = old?.writes.waiting(key) || 0;
        if (current !== from || count > waiting) { const error = appError(409, 'The project or waiting posts changed'); error.workspace_id = current; error.waiting = count; throw error; }
        const next = to && this.workspace(to);
        if (to && (!next || !next.signedIn())) throw appError(404, 'Not found');
        if (next && (next.signin.signingOut || next.signin.record?.signing_out)) throw appError(409, 'Workspace is signing out');
        if (current === to) {
          if (clearSetup && this.entries[key]?.setup) await this.save({ ...this.entries, [key]: { ...this.entries[key], setup: null } });
          if (this.onChoice) this.onChoice(key);
          await this.changed();
          return;
        }
        if (current) lost = key;
        if (next && this.readable()) await next.writes.exclusive(() => next.writes.drop(e => e.project === key));
        await this.save({ ...this.entries, [key]: { machine: item.machine, path: item.path, workspace_id: to, setup: clearSetup ? null : this.entries[key]?.setup || null } });
        if (this.onChoice) { this.onChoice(key); await this.changed(); }
        if (old) { try { await old.writes.drop(e => e.project === key); await old.changes.drop(key); } catch { this.dropFailed(); } }
      };
      return old ? old.writes.exclusive(change) : change();
    });
    if (lost) await onLost([lost]);
    return result;
  }
  async saveSetup(project, client_id, fence = null) {
    return this.exclusive(async () => {
      const p = typeof project === 'string' ? this.parts(project) : project;
      const item = await this.admit({ machine: p.machine, path: p.path ?? p.project });
      const current = this.current(item.key), old = current && this.workspace(current);
      const save = async () => {
        const count = old?.writes.waiting(item.key) || 0;
        if (fence && (current !== fence.from || count > fence.waiting)) { const error = appError(409, 'The project or waiting posts changed'); error.workspace_id = current; error.waiting = count; throw error; }
        await this.save({ ...this.entries, [item.key]: { machine: item.machine, path: item.path, workspace_id: current, setup: { client_id } } });
      };
      await (old ? old.writes.exclusive(save) : save());
      return item;
    });
  }
  async clearWorkspace(id) {
    const lost = Object.keys(this.entries).filter(key => this.entries[key].workspace_id === id);
    const entries = Object.fromEntries(Object.entries(this.entries).map(([key, item]) => [key, item.workspace_id === id ? { ...item, workspace_id: null } : item]));
    if (lost.length) await this.save(entries);
    return lost;
  }
  async forget(project) {
    if (!this.readable()) return;
    const key = settings.projectKey(project.machine, project.path);
    return this.exclusive(async () => {
      if (!this.readable() || !this.entries[key]) return;
      const current = this.current(key), old = current && this.workspace(current);
      const remove = async () => { const entries = { ...this.entries }; delete entries[key]; await this.save(entries); if (old) { try { await old.writes.drop(e => e.project === key); await old.changes.drop(key); } catch { this.dropFailed(); } } };
      return old ? old.writes.exclusive(remove) : remove();
    });
  }
}
module.exports = { Projects };

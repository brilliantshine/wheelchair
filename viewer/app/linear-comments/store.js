'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readJson } = require('../state');

const EMPTY_WORKSPACE = () => ({ comments: {}, notices: {}, notice_cursor: 0, mentions: {} });
const EMPTY_DATA = () => ({ version: 1, workspaces: {}, refs: {} });
const NO_CHANGE = Symbol('no-change');

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validWorkspace(ws) {
  if (!isPlainObject(ws)) return false;
  if (!isPlainObject(ws.comments) || !isPlainObject(ws.notices) || !isPlainObject(ws.mentions)) return false;
  return ws.notice_cursor === undefined || (Number.isInteger(ws.notice_cursor) && ws.notice_cursor >= 0);
}

function validData(data) {
  if (!isPlainObject(data) || data.version !== 1) return false;
  if (!isPlainObject(data.workspaces) || !isPlainObject(data.refs)) return false;
  for (const ws of Object.values(data.workspaces)) {
    if (!validWorkspace(ws)) return false;
  }
  for (const ref of Object.values(data.refs)) {
    if (!isPlainObject(ref) || typeof ref.workspace_id !== 'string' || typeof ref.comment_id !== 'string') return false;
  }
  return true;
}

class Store {
  constructor(hub) {
    this.hub = hub;
    this.file = path.join(hub.stateDir, 'linear', 'comments.json');
    this.data = EMPTY_DATA();
    this.unreadable = false;
    this.loaded = false;
    this.queue = Promise.resolve();
    this.fences = new Map();
    this.authorityFences = new Map();
    this.threadVersions = new Map();
    this.settingsVersion = 0;
  }

  exclusive(work) {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }

  async init() {
    try {
      const data = await readJson(this.file, null);
      if (data === null) {
        this.data = EMPTY_DATA();
        this.unreadable = false;
      } else if (validData(data)) {
        this.data = {
          version: 1,
          workspaces: data.workspaces,
          refs: data.refs,
        };
        this.unreadable = false;
      } else {
        this.data = EMPTY_DATA();
        this.unreadable = true;
      }
    } catch {
      this.data = EMPTY_DATA();
      this.unreadable = true;
    }
    this.loaded = true;
  }

  // Draft-and-publish transaction: never mutates committed `this.data` or fence
  // counters until `fence()` holds and `atomicWrite()` succeeds. Fails closed
  // when the store is unloaded or unreadable so corrupt files are never reset.
  async mutate(fn, { fence = null } = {}) {
    return this.exclusive(async () => {
      if (!this.loaded || this.unreadable) {
        throw new Error('comment routing store unavailable');
      }
      if (fence && !fence()) return { committed: false, aborted: true, result: undefined };

      const draft = structuredClone(this.data);
      const pendingFences = new Set();
      const pendingAuthFences = new Set();
      const ctx = {
        data: draft,
        workspace: (workspaceId) => this.workspace(draft, workspaceId),
        issueRef: (meta) => this.issueRef(draft, meta),
        dropRefsFor: (workspaceId, commentId) => this.dropRefsFor(draft, workspaceId, commentId),
        bumpFence: (workspaceId, commentId) => pendingFences.add(this.fenceKey(workspaceId, commentId)),
        bumpAuthority: (workspaceId) => pendingAuthFences.add(workspaceId),
      };

      const result = await fn(ctx);
      if (result === NO_CHANGE) {
        return { committed: false, aborted: false, result: undefined };
      }
      if (fence && !fence()) return { committed: false, aborted: true, result: undefined };

      const committed = await this.hub.state.queued(this.file, async () => {
        if (this.unreadable) throw new Error('comment routing store unreadable');
        if (fence && !fence()) return false;
        await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
        await atomicWrite(this.file, `${JSON.stringify(draft, null, 2)}\n`, 0o600);
        return true;
      });
      if (!committed) return { committed: false, aborted: true, result: undefined };

      this.data = draft;
      for (const key of pendingFences) {
        this.fences.set(key, (this.fences.get(key) || 0) + 1);
      }
      for (const workspaceId of pendingAuthFences) {
        this.authorityFences.set(workspaceId, (this.authorityFences.get(workspaceId) || 0) + 1);
      }
      return { committed: true, aborted: false, result };
    });
  }

  read(fn) {
    return this.exclusive(() => {
      if (!this.loaded || this.unreadable) {
        throw new Error('comment routing store unavailable');
      }
      return fn(this.data);
    });
  }

  workspace(data, workspaceId) {
    if (!Object.hasOwn(data.workspaces, workspaceId)) {
      data.workspaces[workspaceId] = EMPTY_WORKSPACE();
    }
    return data.workspaces[workspaceId];
  }

  fenceKey(workspaceId, commentId) {
    return `${workspaceId}:${commentId}`;
  }

  getFence(workspaceId, commentId) {
    return this.fences.get(this.fenceKey(workspaceId, commentId)) || 0;
  }

  bumpFence(workspaceId, commentId) {
    const key = this.fenceKey(workspaceId, commentId);
    const next = (this.fences.get(key) || 0) + 1;
    this.fences.set(key, next);
    return next;
  }

  getAuthorityVersion(workspaceId) {
    return this.authorityFences.get(workspaceId) || 0;
  }

  bumpAuthority(workspaceId) {
    const next = (this.authorityFences.get(workspaceId) || 0) + 1;
    this.authorityFences.set(workspaceId, next);
    return next;
  }

  noteThreadChanged(threadId) {
    if (!threadId) return;
    this.threadVersions.set(threadId, (this.threadVersions.get(threadId) || 0) + 1);
  }

  getThreadVersion(threadId) {
    return this.threadVersions.get(threadId) || 0;
  }

  noteSettingsChanged() {
    this.settingsVersion++;
  }

  getSettingsVersion() {
    return this.settingsVersion;
  }

  issueRef(data, meta) {
    const token = 'lc-' + crypto.randomBytes(18).toString('base64url');
    data.refs[token] = {
      workspace_id: meta.workspace_id,
      comment_id: meta.comment_id,
      revision: meta.revision,
      offer_id: meta.offer_id,
      project_key: meta.project_key,
      role: meta.role,
      thread_id: meta.thread_id || null,
      created_at: new Date(this.hub.now()).toISOString(),
    };
    return token;
  }

  dropRefsFor(data, workspaceId, commentId) {
    for (const [token, entry] of Object.entries(data.refs)) {
      if (entry.workspace_id === workspaceId && entry.comment_id === commentId) {
        delete data.refs[token];
      }
    }
  }

  resolveRef(ref) {
    if (!this.loaded || this.unreadable) return null;
    if (typeof ref !== 'string' || !ref || !Object.hasOwn(this.data.refs, ref)) return null;
    return this.data.refs[ref];
  }
}

Store.NO_CHANGE = NO_CHANGE;

module.exports = { Store, EMPTY_WORKSPACE, EMPTY_DATA };

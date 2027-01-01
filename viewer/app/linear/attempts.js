'use strict';
const crypto = require('node:crypto');
const { appError } = require('../state');
const { LinearClient, testBaseUrl } = require('./client');
const { LinearReads } = require('./reads');
const { clientId } = require('./registration');
const { WORKSPACE_ID } = require('./workspace');
const { forgetUsedRegistration } = require('./upgrade');

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const name = item => item ? { name: item.name } : null;
const MAIN = '/wheelchair/app/settings#linear';
const projectPath = p => `/wheelchair/app/projects?machine=${encodeURIComponent(p.machine)}&project=${encodeURIComponent(p.path)}&tab=settings#linear`;

class Attempts {
  constructor(linear) {
    this.linear = linear; this.hub = linear.hub;
    this.client = new LinearClient({ baseUrl: linear.baseUrl ?? testBaseUrl(process.env), now: this.hub.now });
    this.reads = new LinearReads({ client: this.client });
    this.queue = Promise.resolve(); this.attempt = null; this.outcomes = new Map(); this.notices = new Map();
    this.serial = 0; this.signouts = new Map(); this.temporary = new Set(); this.pending = new Set(); this.closed = false;
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  projectKey(key) { return `project:${key}`; }
  workspaceKey(id) { return `workspace:${id}`; }
  projectNotice(key) { return this.notices.get(this.projectKey(key)) || null; }
  workspaceNotice(id) { return this.notices.get(this.workspaceKey(id)) || null; }
  noticesSnapshot() { return [...this.notices]; }
  secrets() { return [...this.temporary]; }
  clear(key) { this.notices.delete(key); }
  notice(attempt, kind, fields = {}) {
    this.notices.set(attempt.place, { kind, person: null, workspace: null, other_person: null, other_workspace: null, ...fields });
  }
  signedOut(id) {
    this.signouts.set(id, ++this.serial);
    const a = this.attempt;
    if (a?.isNew && a.project && a.from === id && this.linear.projects.uses(a.project.key, id)) a.from = null;
    this.clear(this.workspaceKey(id));
  }
  async start(input, origin) {
    return this.exclusive(async () => {
      if (this.closed) throw appError(409, 'Sign-in is unavailable');
      const redirect = `${origin}/wheelchair/app/linear-return`;
      if (!this.linear.registration.addresses.includes(redirect)) throw appError(400, 'The return address is unavailable');
      let project = null, workspace = null, id;
      if (input.workspace_id) {
        workspace = this.linear.items.get(input.workspace_id);
        if (!workspace || !workspace.signedIn()) throw appError(404, 'Not found');
        if (workspace.status().state !== 'ended') throw appError(409, 'Sign-in has not ended');
        id = input.client_id || (workspace.signin.record?.ended?.reason === 'registration' ? null : workspace.registration.record?.client_id);
        if (!id) throw appError(400, 'Enter a client ID first');
        id = clientId(id);
        if (input.project) project = await this.linear.projects.admit(input.project);
      } else {
        id = clientId(input.client_id);
        project = await this.linear.projects.saveSetup(input.project, id, { from: input.from, waiting: input.waiting });
      }
      const state = crypto.randomBytes(32).toString('base64url'), verifier = crypto.randomBytes(32).toString('base64url');
      const attempt = { hash: hash(state), verifier, redirect, origin, clientId: id, expires: this.hub.now() + 600000, used: false,
        project, isNew: !workspace, from: input.from, waiting: input.waiting, workspaceId: workspace?.id || null,
        place: workspace ? this.workspaceKey(workspace.id) : this.projectKey(project.key), serial: this.serial };
      this.attempt = attempt; this.notice(attempt, 'unfinished'); await this.linear.changed();
      return this.client.authorizeUrl({ response_type: 'code', client_id: id, redirect_uri: redirect, scope: 'read,write', state,
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'consent' });
    });
  }
  async returned(input, origin) {
    const key = hash(input.state), now = this.hub.now();
    for (const [k, v] of this.outcomes) if (v.expires <= now) this.outcomes.delete(k);
    const previous = this.outcomes.get(key); if (previous && previous.origin === origin) return previous.promise;
    const a = this.attempt;
    if (!a || a.hash !== key || a.origin !== origin || a.expires <= now || a.used) {
      if (a && a.hash === key && a.origin === origin) {
        this.notice(a, 'start-again'); await this.linear.changed();
        return { outcome: 'start-again', next: await this.next(a) };
      }
      return { outcome: 'start-again', next: MAIN };
    }
    a.used = true;
    const promise = this.complete(a, input); this.pending.add(promise); promise.finally(() => this.pending.delete(promise)).catch(() => {});
    this.outcomes.set(key, { origin, expires: now + 600000, promise });
    while (this.outcomes.size > 32) this.outcomes.delete(this.outcomes.keys().next().value);
    return promise;
  }
  async next(a) {
    if (!a.project) return MAIN;
    try { await this.linear.projects.admit(a.project); return projectPath(a.project); } catch { return MAIN; }
  }
  async finish(a, outcome, fields = {}) {
    if (this.attempt === a) {
      this.attempt = null;
      if (outcome === 'connected') this.clear(a.place); else this.notice(a, outcome, fields);
      await this.linear.changed();
    }
    return { outcome, next: await this.next(a) };
  }
  async complete(a, input) {
    if (input.error) return this.exclusive(() => this.attempt === a ? this.finish(a, input.error === 'access_denied' ? 'cancelled' : 'refused') : { outcome: 'start-again', next: MAIN });
    let pair, revoke = false;
    try {
      pair = await this.client.exchangeCode({ client_id: a.clientId, code: input.code, redirect_uri: a.redirect, code_verifier: a.verifier });
      this.temporary.add(pair.access_token); this.temporary.add(pair.refresh_token);
      const identity = await this.reads.viewerWith(pair.access_token);
      const result = await (async () => {
        const id = identity.workspace.id;
        let workspace = this.linear.items.get(id);
        if ((this.signouts.get(id) || 0) > a.serial || workspace?.signin.signingOut || workspace?.signin.record?.signing_out) { revoke = true; return this.finish(a, 'start-again'); }
        if (this.closed || this.attempt !== a || a.expires <= this.hub.now()) return this.finish(a, 'start-again');
        if (!WORKSPACE_ID.test(id)) { revoke = true; return this.finish(a, 'start-again'); }
        if (!workspace && a.workspaceId && a.workspaceId !== id) {
          revoke = true;
          const intended = this.linear.items.get(a.workspaceId);
          return this.finish(a, 'different-workspace', { workspace: name(intended?.signin.record?.workspace || { name: intended?.registration.record?.workspace_name || a.workspaceId }), other_workspace: name(identity.workspace) });
        }
        if (!workspace) { workspace = await this.linear.createWorkspace(id); await workspace.writes.dropLeft(); }
        let lost = [];
        const finished = await workspace.signin.exclusive(() => this.exclusive(async () => {
          if ((this.signouts.get(id) || 0) > a.serial || workspace.signin.signingOut || workspace.signin.record?.signing_out) { revoke = true; return this.finish(a, 'start-again'); }
          if (this.closed || this.attempt !== a || a.expires <= this.hub.now()) return this.finish(a, 'start-again');
          const previous = workspace.signin.record;
          const same = previous && previous.person.id === identity.person.id;
          const wrongWorkspace = a.workspaceId && a.workspaceId !== id;
          if (wrongWorkspace && !same || !wrongWorkspace && previous && !same) {
            revoke = true;
            return this.finish(a, wrongWorkspace ? 'different-workspace' : 'different-person', wrongWorkspace
              ? { workspace: name(this.linear.items.get(a.workspaceId)?.signin.record?.workspace || { name: this.linear.items.get(a.workspaceId)?.registration.record?.workspace_name || a.workspaceId }), other_workspace: name(identity.workspace) }
              : { person: name(identity.person), other_person: name(previous.person), workspace: name(identity.workspace) });
          }
          await workspace.writes.exclusive(async () => {
            await workspace.registration.forSignin({ client_id: a.clientId, workspace_name: identity.workspace.name }, () => workspace.signin.save({ ...identity, client_id: a.clientId, access_token: pair.access_token, refresh_token: pair.refresh_token, expires_at: this.hub.now() + pair.expires_in * 1000, scope: pair.scope, renewing_since: null, signing_out: false, ended: null, ...(!previous || workspace.writes.unreadable ? { cleaning_owner: true } : {}) }));
            if (workspace.writes.unreadable) await workspace.writes.clearWaiting();
            else if (!previous) await workspace.writes.drop(e => e.status !== 'settled' && e.owner?.person_id !== identity.person.id);
            if (!previous) await workspace.changes.clear();
            if (workspace.signin.record.cleaning_owner) { const { cleaning_owner, ...record } = workspace.signin.record; await workspace.signin.save(record); }
            workspace.signin.resetRenewal(); workspace.signin.resetTrouble();
          });
          await forgetUsedRegistration(this.hub);
          this.linear.tick();
          if (wrongWorkspace) return this.finish(a, 'different-workspace', { workspace: name(this.linear.items.get(a.workspaceId)?.signin.record?.workspace || { name: this.linear.items.get(a.workspaceId)?.registration.record?.workspace_name || a.workspaceId }), other_workspace: name(identity.workspace) });
          if (a.isNew && a.project) {
            try { await this.linear.projects.move(a.project, { from: a.from, to: id, waiting: a.waiting, clearSetup: true, onLost: keys => { lost = keys; } }); }
            catch (error) {
              try { await this.linear.projects.admit(a.project); } catch { return this.finish(a, 'connected'); }
              return this.finish(a, 'choose-again', { workspace: name(identity.workspace) });
            }
          }
          return this.finish(a, 'connected');
        }));
        await this.linear.workspaceLost(lost);
        return finished;
      })();
      if (revoke) { try { await this.client.revoke(pair); } catch {} }
      return result;
    } catch {
      return this.exclusive(() => this.finish(a, 'start-again'));
    } finally { if (pair) { this.temporary.delete(pair.access_token); this.temporary.delete(pair.refresh_token); } }
  }
  async close() { this.closed = true; this.attempt = null; this.client.close(); await Promise.allSettled([...this.pending]); await this.queue; }
}
module.exports = { Attempts };

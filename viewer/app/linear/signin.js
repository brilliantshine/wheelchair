'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readJson, appError } = require('../state');
const { LinearError } = require('./client');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const ownerOf = record => record ? { workspace_id: record.workspace.id, person_id: record.person.id } : null;
const validIdentity = item => item && typeof item.id === 'string' && typeof item.name === 'string';
const validRecord = r => !(!r || !validIdentity(r.person) || !validIdentity(r.workspace) || typeof r.workspace.url_key !== 'string' || typeof r.client_id !== 'string' || typeof r.scope !== 'string' || (r.ended && (!['expired', 'revoked', 'registration'].includes(r.ended.reason) || !Number.isFinite(r.ended.at))) || (!r.ended && (typeof r.access_token !== 'string' || !r.access_token || typeof r.refresh_token !== 'string' || !r.refresh_token || !Number.isFinite(r.expires_at))));
class Signin {
  constructor(hub, client, reads, writes, registration, changed) {
    Object.assign(this, { hub, client, reads, writes, registration, changed });
    this.file = path.join(hub.stateDir, 'linear', 'signin.json');
    this.queue = Promise.resolve(); this.record = null; this.unreadable = false; this.attempt = null; this.outcomes = new Map();
    this.notice = null; this.since = null; this.retryAt = null; this.backoff = 5000; this.renewBackoff = 5000; this.renewRetryAt = null; this.temporary = new Set(); this.pending = new Set(); this.accessWaiters = new Set(); this.closed = false;
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  async init() {
    try {
      const r = await readJson(this.file, null);
      if (r !== null && !validRecord(r)) throw new Error();
      this.record = r;
    } catch { this.unreadable = true; }
  }
  async save(record) {
    await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify(record, null, 2)}\n`));
    this.record = record; this.unreadable = false;
  }
  async remove() {
    await this.hub.state.queued(this.file, () => fs.unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; }));
    this.record = null; this.unreadable = false;
  }
  owner() { return ownerOf(this.record); }
  identity() { return this.record ? { workspace: { ...this.record.workspace }, person: { ...this.record.person } } : null; }
  secrets() { return [...new Set([this.record?.access_token, this.record?.refresh_token, ...this.temporary].filter(Boolean))]; }
  storageUnreadable() { return Boolean(this.folderUnreadable || this.unreadable || this.registration.unreadable || this.writes.unreadable); }
  working() { return Boolean(!this.storageUnreadable() && this.record && !this.record.ended && !this.record.signing_out); }
  invalidate() { this.attempt = null; }
  async register(body) {
    return this.exclusive(async () => {
      if (body.client_id !== undefined) {
        if (this.working()) throw appError(409, 'Sign out first');
        const endOld = this.storageUnreadable() && this.record && !this.record.ended && !this.record.signing_out;
        await this.registration.save(body.client_id);
        if (endOld) await this.end('registration');
        this.invalidate();
      } else await this.registration.added();
      await this.changed();
    });
  }
  async start(origin) {
    return this.exclusive(async () => {
      if (this.working()) throw appError(409, 'Sign out first');
      const clientId = this.registration.record?.client_id;
      if (!clientId) throw appError(400, 'Enter a client ID first');
      const redirect = `${origin}/wheelchair/app/linear-return`;
      if (!this.registration.addresses.includes(redirect)) throw appError(400, 'The return address is unavailable');
      const state = crypto.randomBytes(32).toString('base64url');
      const verifier = crypto.randomBytes(32).toString('base64url');
      this.attempt = { hash: hash(state), verifier, redirect, origin, clientId, expires: this.hub.now() + 600000, used: false };
      this.notice = { kind: 'unfinished', person: null, workspace: null }; await this.changed();
      return this.client.authorizeUrl({ response_type: 'code', client_id: clientId, redirect_uri: redirect, scope: 'read,write', state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'consent' });
    });
  }
  outcome(kind, identity = null) {
    this.notice = { kind, person: identity ? { name: identity.person.name } : null, workspace: identity ? { name: identity.workspace.name } : null };
  }
  async returned(input, origin) {
    const key = hash(input.state); const now = this.hub.now();
    for (const [k, v] of this.outcomes) if (v.expires <= now) this.outcomes.delete(k);
    const previous = this.outcomes.get(key);
    if (previous && previous.origin === origin) return previous.promise;
    const attempt = this.attempt;
    if (!attempt || attempt.hash !== key || attempt.origin !== origin || attempt.expires <= now || attempt.used) {
      if (!attempt || attempt.hash === key) { this.outcome('start-again'); await this.changed(); }
      return 'start-again';
    }
    attempt.used = true;
    const promise = this.complete(attempt, input);
    this.pending.add(promise); promise.finally(() => this.pending.delete(promise)).catch(() => {});
    this.outcomes.set(key, { origin, expires: now + 600000, promise });
    while (this.outcomes.size > 32) this.outcomes.delete(this.outcomes.keys().next().value);
    return promise;
  }
  async complete(attempt, input) {
    if (input.error) {
      const result = input.error === 'access_denied' ? 'cancelled' : 'refused';
      return this.exclusive(async () => { if (this.attempt !== attempt) return 'start-again'; this.invalidate(); this.outcome(result); await this.changed(); return result; });
    }
    let pair;
    try {
      pair = await this.client.exchangeCode({ client_id: attempt.clientId, code: input.code, redirect_uri: attempt.redirect, code_verifier: attempt.verifier });
      this.temporary.add(pair.access_token); this.temporary.add(pair.refresh_token);
      const identity = await this.reads.viewerWith(pair.access_token);
      const outcome = await this.exclusive(async () => {
        if (this.closed || this.attempt !== attempt || attempt.expires <= this.hub.now()) return 'start-again';
        return this.writes.exclusive(async () => {
          if (!this.writes.belongsTo({ workspace_id: identity.workspace.id, person_id: identity.person.id })) {
            this.invalidate(); this.outcome('different-account', identity); await this.changed();
            return 'different-account';
          }
          if (this.writes.unreadable) await this.writes.clearWaiting();
          const record = { ...identity, client_id: attempt.clientId, access_token: pair.access_token, refresh_token: pair.refresh_token, expires_at: this.hub.now() + pair.expires_in * 1000, scope: pair.scope, renewing_since: null, signing_out: false, ended: null };
          await this.save(record); this.invalidate(); this.notice = null; this.resetRenewal(); this.resetTrouble(); await this.changed(); return 'connected';
        });
      });
      if (outcome === 'different-account') { try { await this.client.revoke(pair); } catch {} }
      return outcome;
    } catch {
      return this.exclusive(async () => { if (this.attempt === attempt) { this.invalidate(); this.outcome('start-again'); await this.changed(); } return 'start-again'; });
    } finally { if (pair) { this.temporary.delete(pair.access_token); this.temporary.delete(pair.refresh_token); } }
  }
  resetRenewal() { this.renewRetryAt = null; this.renewBackoff = 5000; }
  resetTrouble() { this.since = null; this.retryAt = null; this.backoff = 5000; }
  trouble(error) { this.since ??= this.hub.now(); this.retryAt = Math.max(this.hub.now() + this.backoff, error?.retry_at || 0); this.backoff = Math.min(this.backoff * 2, 300000); }
  async end(reason) {
    if (!this.record) return;
    const { access_token, refresh_token, ...rest } = this.record;
    await this.save({ ...rest, renewing_since: null, ended: { reason, at: this.hub.now() } }); this.resetRenewal(); this.resetTrouble(); await this.changed();
  }
  async renew(force = false, rejectedToken = null) {
    return this.exclusive(async () => {
      if (!this.working()) throw new LinearError(this.storageUnreadable() || this.record?.ended ? 'ended' : 'signed-out');
      if (rejectedToken && this.record.access_token !== rejectedToken) return this.record.access_token;
      if (!force && !this.record.renewing_since && this.record.expires_at - this.hub.now() >= 7200000) return this.record.access_token;
      if (this.renewRetryAt && this.renewRetryAt > this.hub.now()) {
        if (this.record.expires_at > this.hub.now() && !force) return this.record.access_token;
        throw new LinearError(this.client.pausedUntil() ? 'busy' : 'offline', { retry_at: this.renewRetryAt });
      }
      const old = this.record;
      if (!old.renewing_since) await this.save({ ...old, renewing_since: this.hub.now() || 1 });
      try {
        const pair = await this.client.refresh({ client_id: old.client_id, refresh_token: old.refresh_token });
        this.temporary.add(pair.access_token); this.temporary.add(pair.refresh_token);
        try { await this.save({ ...this.record, access_token: pair.access_token, refresh_token: pair.refresh_token, expires_at: this.hub.now() + pair.expires_in * 1000, scope: pair.scope, renewing_since: null }); }
        finally { this.temporary.delete(pair.access_token); this.temporary.delete(pair.refresh_token); }
        this.resetRenewal(); this.resetTrouble(); await this.changed(); return this.record.access_token;
      } catch (error) {
        if (error.oauth === 'invalid_grant' || error.oauth === 'invalid_client') { await this.end(error.oauth === 'invalid_grant' ? 'expired' : 'registration'); throw new LinearError('ended'); }
        this.since ??= this.hub.now(); this.renewRetryAt = Math.max(this.hub.now() + this.renewBackoff, error?.retry_at || 0); this.retryAt = this.renewRetryAt; this.renewBackoff = Math.min(this.renewBackoff * 2, 300000); await this.changed();
        if (!force && this.record.expires_at > this.hub.now()) return this.record.access_token;
        const answered = Boolean(error.server || (error.kind === 'linear-error' && error.sent));
        throw new LinearError(error.kind === 'busy' ? 'busy' : 'offline', { retry_at: this.retryAt, answered });
      }
    }).catch(error => { throw this.tokenError(error); });
  }
  tokenError(error) {
    if (!(error instanceof LinearError)) return new LinearError('linear-error', { sent: false });
    const details = { sent: false };
    if (error.retry_at) details.retry_at = error.retry_at;
    if (Object.hasOwn(error, 'answered')) details.answered = error.answered;
    return new LinearError(error.kind, details);
  }
  async fenced(work) {
    if (!this.working()) throw new LinearError(this.storageUnreadable() || this.record?.ended ? 'ended' : 'signed-out', { sent: false });
    let cancel;
    const fence = new Promise((_, reject) => { cancel = () => reject(new LinearError('signed-out', { sent: false })); this.accessWaiters.add(cancel); });
    try { return await Promise.race([work(), fence]); }
    finally { this.accessWaiters.delete(cancel); }
  }
  async accessToken() { return this.fenced(() => this.renew()); }
  async rejected(token, { final = false } = {}) {
    return this.fenced(() => {
      if (final) return this.exclusive(async () => { if (this.working() && this.record.access_token !== token) return this.record.access_token; if (this.working() && this.record.access_token === token) await this.end('revoked'); throw new LinearError('ended'); }).catch(error => { throw this.tokenError(error); });
      return this.renew(true, token);
    });
  }
  async signout(waiting) {
    return this.exclusive(async () => {
      await this.writes.exclusive(async () => {
        const current = this.writes.waiting();
        if (current > waiting) { const error = appError(409, 'More posts are waiting'); error.waiting = current; throw error; }
        if (this.record && !this.record.signing_out) await this.save({ ...this.record, signing_out: true });
        for (const cancel of this.accessWaiters) cancel();
        this.invalidate(); this.notice = null; await this.changed();
      });
      return this.finishSignout();
    });
  }
  async finishSignout() {
    await this.writes.idle(10000);
    if (this.closed) return false;
    let revoked = true;
    if (this.record?.access_token) { try { await this.client.revoke({ access_token: this.record.access_token }); } catch { revoked = false; } }
    if (this.closed) return false;
    await this.writes.exclusive(() => this.writes.clearWaiting());
    await this.registration.clearUnreadable();
    await this.remove(); this.resetRenewal(); this.resetTrouble(); this.invalidate(); this.notice = null; await this.changed(); return revoked;
  }
  async close() { this.closed = true; this.invalidate(); this.client.close(); await Promise.allSettled([...this.pending]); await this.queue; }
}
module.exports = { Signin, validRecord };

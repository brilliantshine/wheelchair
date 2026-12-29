'use strict';
const { atomicWrite, mkdir } = require('./files');
const { json } = require('./values');
const crypto = require('node:crypto');
const path = require('node:path');
const fsp = require('node:fs/promises');
const { HUB_HEADER, TOKEN_HEADER } = require('./constants');
const { adapters } = require('./adapters');

class StateMethods {

  async withThreadLock(id, fn) {
    this.threadLocks ||= new Map();
    const previous = this.threadLocks.get(id);
    let release;
    const current = new Promise(resolve => { release = resolve; });
    this.threadLocks.set(id, current);
    if (previous) await previous;
    try { return await fn(); } finally {
      release();
      if (this.threadLocks.get(id) === current) this.threadLocks.delete(id);
    }
  }
  async persistArchiveMarkers() {
    const write = () => atomicWrite(this.archiveMarkersPath, `${json({ archiving: [...this.archivingThreads], archived: [...this.archivedThreads] })}\n`);
    const pending = this.archiveMarkerWrites.then(write, write);
    this.archiveMarkerWrites = pending.catch(() => {});
    return pending;
  }
  async persistSuccession() {
    const write = () => atomicWrite(this.successionPath, `${json([...this.successionAttempts.values()])}\n`);
    const pending = this.successionWrites.then(write, write);
    this.successionWrites = pending.catch(() => {});
    await pending;
  }
  async persistRetiredRestarts() {
    const write = async () => {
      const entries = [...this.retiredRestarts.entries()];
      await atomicWrite(this.retiredRestartsPath, `${json(entries.map(([, value]) => value))}\n`);
      for (const [key] of entries) this.durableRetiredRestarts.add(key);
    };
    const pending = this.retiredRestartWrites.then(write, write);
    this.retiredRestartWrites = pending.catch(() => {});
    return pending;
  }
  retireKey(name, threadId, attempt) { return `${name}\0${threadId}\0${attempt}`; }
  isRetiredStart(name, threadId, attempt) { return Boolean(attempt && this.retiredRestarts.has(this.retireKey(name, threadId, attempt))); }
  isDurablyRetired(name, threadId, attempt) { return Boolean(attempt && this.durableRetiredRestarts.has(this.retireKey(name, threadId, attempt))); }
  async ensureRetiredPersisted(key) {
    if (this.durableRetiredRestarts.has(key)) return;
    const inFlight = this.retiredPersistInFlight.get(key);
    if (inFlight) { await inFlight; return; }
    const pending = (async () => {
      if (this.durableRetiredRestarts.has(key)) return;
      await this.persistRetiredRestarts();
      this.durableRetiredRestarts.add(key);
    })();
    this.retiredPersistInFlight.set(key, pending);
    try { await pending; } finally {
      if (this.retiredPersistInFlight.get(key) === pending) this.retiredPersistInFlight.delete(key);
    }
  }
  async withSessionLock(name, fn) {
    this.submitQueues ||= new Map();
    const prev = this.submitQueues.get(name) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.submitQueues.set(name, next);
    try { return await next; } finally { if (this.submitQueues.get(name) === next) this.submitQueues.delete(name); }
  }
  async withHookLock(name, fn) {
    this.hookLocks ||= new Map();
    const prev = this.hookLocks.get(name);
    let release;
    const current = new Promise(resolve => { release = resolve; });
    this.hookLocks.set(name, current);
    if (prev) await prev;
    try { return await fn(); } finally {
      release();
      if (this.hookLocks.get(name) === current) this.hookLocks.delete(name);
    }
  }
  async getManagedTurnKey() {
    if (this.managedTurnKey) return this.managedTurnKey;
    if (this.managedTurnKeyPromise) return this.managedTurnKeyPromise;
    this.managedTurnKeyPromise = (async () => {
      if (!this.stateDir) {
        this.managedTurnKey = crypto.randomBytes(32).toString('hex');
        return this.managedTurnKey;
      }
      const keyPath = path.join(this.stateDir, 'managed-turn.key');
      try {
        const existing = (await fsp.readFile(keyPath, 'utf8')).trim();
        if (existing) { this.managedTurnKey = existing; return existing; }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const created = crypto.randomBytes(32).toString('hex');
      await mkdir(this.stateDir);
      await atomicWrite(keyPath, `${created}\n`, 0o600);
      this.managedTurnKey = created;
      return created;
    })();
    try {
      return await this.managedTurnKeyPromise;
    } finally {
      this.managedTurnKeyPromise = null;
    }
  }
  async persistSessions() {
    // Independent sessions share one file. A delayed older rename must not
    // replace a newer protected switch outcome or submission receipt.
    const previous = this.sessionWrite || Promise.resolve();
    const write = previous.catch(() => {}).then(() => atomicWrite(
      this.sessionsPath,
      `${JSON.stringify(this.sessions, (key, value) => key === 'transcript_unsaved' ? undefined : value)}\n`,
    ));
    this.sessionWrite = write;
    try {
      await write;
    } finally {
      if (this.sessionWrite === write) delete this.sessionWrite;
    }
  }
  log(error) { process.stderr.write(`machine: ${error.message || error}\n`); }
  async secret() {
    if (!this.config.secret_file) return '';
    return (await fsp.readFile(this.config.secret_file, 'utf8')).trim();
  }
  async authorize(request, kind, sessionName) {
    if (kind === 'hub') {
      const expected = await this.secret();
      if (!expected || request.headers[HUB_HEADER] !== expected) throw Object.assign(new Error('machine secret required'), { status: 401 });
      return null;
    }
    const token = request.headers[TOKEN_HEADER] || (request.headers.authorization || '').replace(/^Bearer\s+/i, '');
    let startingBuild;
    const found = Object.values(this.sessions).find(session => {
      if (!session.token) return false; // a recovered session has no token and must not match an empty one
      const got = Buffer.from(token || ''); const expected = Buffer.from(session.token || '');
      if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return false;
      if (session.transport === 'native' && session.comparison_launch) {
        if (session.comparison_launch === 'starting') startingBuild = session;
        if (session.status !== 'ready' || !this.nativeOwners.matches(this.nativeOwners.owners.get(session.name), session)) return false;
      }
      return this.hasManagedLaunch(session);
    });
    // A provider may emit its first tool immediately after accepting the role.
    // Join only this launch, then require the same current, admitted identity.
    if (!found && startingBuild && (!sessionName || sessionName === startingBuild.name)) {
      const pending = this.startingNames.get(startingBuild.name);
      if (pending) await pending.catch(() => {});
      else await require('../native/build').recoverRole(this, startingBuild);
      if (this.sessions[startingBuild.name] === startingBuild && startingBuild.status === 'ready'
          && startingBuild.comparison_launch === 'started'
          && this.nativeOwners.matches(this.nativeOwners.owners.get(startingBuild.name), startingBuild)) return startingBuild;
    }
    if (!found || (sessionName && found.name !== sessionName)) throw Object.assign(new Error('session token required'), { status: 401 });
    return found;
  }
  adapterFor(cli) { return adapters[cli] || null; }
  // One invocation per timer. A slow scan must not accumulate queued passes.
  periodic(task, interval) {
    let running = false;
    return setInterval(async () => {
      if (running) return;
      running = true;
      try { await task(); } catch (error) { this.log(error); }
      finally { running = false; }
    }, interval);
  }
  launchDiagnostic(hop, action, attempt, started, outcome, force = false) {
    const elapsed = Date.now() - started;
    if (!force && elapsed < 1000) return;
    const safeAttempt = typeof attempt === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(attempt) ? attempt : '-';
    this.log(`launch hop=${hop} action=${action} attempt=${safeAttempt} elapsed_ms=${elapsed} outcome=${outcome}`);
  }
}
module.exports = { StateMethods };

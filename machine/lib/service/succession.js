'use strict';
const { safeName, die, threadName } = require('./values');
const leadInput = require('../lead-input');
const { adapters } = require('./adapters');
const path = require('node:path');
const fsp = require('node:fs/promises');
const { readJson } = require('./files');

class SuccessionMethods {
  archiveInputClosed(threadId) {
    return this.archiveFenced(threadId) || this.closingThreads.has(threadId)
      || this.archivingThreads.has(threadId) || this.archivedThreads.has(threadId);
  }
  assertSuccessionOpen(threadId) {
    if (this.archiveInputClosed(threadId)) {
      throw Object.assign(new Error('thread is archiving'), { status: 409 });
    }
  }
  assertSuccessionInput(session) {
    if (session.idle_start) this.assertSuccessionOpen(session.thread_id);
    if (session.idle_start && this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
    if (session.idle_start && !session.succession_activated && this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.sessions?.[session.name] !== 'activated') throw Object.assign(new Error('succession candidate not activated'), { status: 409 });
    for (const attempt of this.successionAttempts?.values() || []) {
      if (!attempt.aborted && attempt.thread_id === session.thread_id && ['fencing', 'fenced'].includes(attempt.sessions?.[session.name])) {
        throw Object.assign(new Error('succession fence'), { status: 409 });
      }
    }
  }
  async succession(name, input, { requestUrl } = {}) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    if (!input || !['fence', 'release', 'activate', 'abort', 'status'].includes(input.action) || typeof input.attempt_id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(input.attempt_id)) die('invalid succession body');
    const threadId = threadName(input.thread_id);
    const matchesThread = item => !item || (item.thread_id === threadId && item.role === 'lead');
    if (!matchesThread(this.sessions[name]) || !matchesThread(this.startingMeta.get(name))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const done = requestUrl && input.action !== 'status' ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      return await this.applySuccession(name, input, threadId);
    } finally { done?.(); }
  }
  async applySuccession(name, input, threadId) {
    const key = `${threadId}\0${input.attempt_id}`;
    const result = await this.withThreadLock(`succession:${key}`, () => this.withSessionLock(name, () => this.withHookLock(name, async () => {
      let record = this.successionAttempts.get(key);
      const session = this.sessions[name];
      const starting = this.startingMeta.get(name);
      if ((session && (session.thread_id !== threadId || session.role !== 'lead')) || (starting && (starting.thread_id !== threadId || starting.role !== 'lead'))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      const state = record?.aborted ? 'aborted' : record?.sessions?.[name] || 'none';
      if (input.action === 'status' || (record?.aborted && input.action === 'release')) return { state };
      if (record?.aborted && input.action !== 'abort') throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
      const ensureRecord = () => {
        if (record) return;
        record = { thread_id: threadId, attempt_id: input.attempt_id, sessions: {} };
        this.successionAttempts.set(key, record);
        while (this.successionAttempts.size > 200) this.successionAttempts.delete(this.successionAttempts.keys().next().value);
      };
      if (input.action === 'fence') {
        if (state === 'released' || state === 'activated') throw Object.assign(new Error('succession attempt released'), { status: 409 });
        if (!session) throw Object.assign(new Error('session not found'), { status: 404 });
        if (state !== 'fenced') {
          const li = session.lead_input;
          const unsettled = leadInput.hasUnsettledLeadInput(session) || Object.values(li?.receipts || {}).some(r => r && (r.disposition === 'unknown' || (r.disposition === 'accepted' && !r.no_completion_due && !r.completion_applied)));
          if (unsettled || session.turn_active || li?.active_turn_id || session.managed_turn?.in_flight || this.submitting?.has(name) || this.pendingPastes?.get(name) || session.active_switch || session.compacting) return { state: 'busy', reason: 'lead input or turn unsettled' };
          if (session.transport === 'native') {
            // Abort is addressed to the candidate. Remember which runner to
            // release even if the machine dies before the socket reply.
            ensureRecord();
            record.sessions[name] = 'fencing';
            await this.persistSuccession();
          }
          try {
            if (session.transport === 'native') await this.nativeOwners.succession(session, input.attempt_id, true);
            else await this.assertProtectedIdle(session, adapters[session.cli]);
          } catch (error) {
            if (session.transport === 'native' && error.message === 'session busy') {
              delete record.sessions[name];
              await this.persistSuccession();
            }
            return { state: 'busy', reason: 'session not idle' };
          }
          record = this.successionAttempts.get(key);
          if (record?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
          if (record?.sessions?.[name] === 'released') throw Object.assign(new Error('succession attempt released'), { status: 409 });
        }
      }
      if (input.action === 'abort') {
        for (const [predecessor, phase] of Object.entries(record?.sessions || {})) {
          const prior = this.sessions[predecessor];
          if (prior?.transport === 'native' && prior.thread_id === threadId && ['fencing', 'fenced'].includes(phase)) {
            await this.nativeOwners.succession(prior, input.attempt_id, false);
          }
        }
      }
      if (session?.transport === 'native' && input.action === 'release') {
        await this.nativeOwners.succession(session, input.attempt_id, false);
      }
      if (input.action === 'activate' && (!session || !session.idle_start || session.restart_attempt !== input.attempt_id)) throw Object.assign(new Error('session is not the succession candidate'), { status: 409 });
      // Lock acquisition and the predecessor's idle probe can outlast fence admission.
      if (input.action !== 'abort') this.assertSuccessionOpen(threadId);
      ensureRecord();
      if (input.action === 'abort') record.aborted = true;
      else record.sessions[name] = { fence: 'fenced', release: 'released', activate: 'activated' }[input.action];
      await this.persistSuccession();
      if (input.action === 'activate') {
        this.assertSuccessionOpen(threadId);
        session.succession_activated = true;
        await this.persistSessions();
      }
      return { state: input.action === 'abort' ? 'aborted' : record.sessions[name], ...(input.action === 'fence' ? { pane_generation: session.pane_generation || 1 } : {}) };
    })));
    if (input.action === 'abort') {
      const session = this.sessions[name], starting = this.startingMeta.get(name);
      if ((!session && !starting) || (session?.idle_start && session.restart_attempt === input.attempt_id) || (starting?.restart_attempt === input.attempt_id)) {
        await this.restartSession(name, { action: 'retire', thread_id: threadId, restart_attempt: input.attempt_id });
      }
    }
    if (input.action === 'fence' && result.state === 'fenced') {
      // Do not wait for a hung hub response: the files and in-flight relays below
      // remain pending until the hub acknowledges them. A later fence retries.
      Promise.all([this.drainSpool('cards'), this.drainSpool('events')]).catch(error => this.log(error));
      const dir = path.join(this.stateDir, 'spool', 'cards');
      const files = await fsp.readdir(dir).catch(() => []);
      const cards = await Promise.all(files.filter(f => f.endsWith('.json')).map(f => readJson(path.join(dir, f), null)));
      const pending = new Set(cards.filter(card => card?.session === name && card.thread_id === threadId).map(card => card.delivery_id));
      for (const relay of this.pendingCardRelays.values()) if (relay.session === name && relay.thread_id === threadId) pending.add(relay.delivery_id);
      result.cards_pending = pending.size;
    }
    return result;
  }
}
module.exports = { SuccessionMethods };

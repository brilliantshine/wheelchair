'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const { createMessageStart, messageStartNow } = require('../message-start');
const { writeReportFile } = require('../verifier-report-lookup');
const { adapters } = require('./adapters');
const ownPaste = require('../own-paste');
const { legacyAttempt } = require('./submissions');

class MessageStartRecordsMethods {
  messageStartFile(instance) {
    return path.join(this.stateDir, 'message-start', crypto.createHash('sha256').update(instance).digest('hex') + '.json');
  }
  async messageStartRecord(instance) {
    if (typeof instance !== 'string' || !instance) return null;
    try {
      const record = JSON.parse(await fsp.readFile(this.messageStartFile(instance), 'utf8'));
      if (record?.instance !== instance || !record.data?.chains || !record.data?.retired) throw new Error('invalid watch ledger');
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw Object.assign(new Error('message start ledger unavailable'), { status: 503 });
    }
  }
  indexMessageStart(name, instance) {
    this.messageStartInstances ||= new Map();
    if (!this.messageStartInstances.has(name)) this.messageStartInstances.set(name, new Set());
    this.messageStartInstances.get(name).add(instance);
  }
  hasMessageStart(session) {
    return !!session?.session_instance && !!this.messageStartInstances?.get(session.name)?.has(session.session_instance);
  }
  async isWatchedSubmitId(session, id) {
    if (!id || session.role === 'lead') return false;
    const instances = new Set([session.session_instance, ...(this.messageStartInstances?.get(session.name) || [])]);
    for (const instance of instances) {
      if (instance && await this.messageStartController().hasId(instance, id)) return true;
    }
    return false;
  }
  messageStartController() {
    if (this.messageStart) return this.messageStart;
    const current = instance => Object.values(this.sessions).find(s => s.session_instance === instance);
    const exact = (instance, generation) => {
      const s = current(instance);
      if (!s || (s.pane_generation || 1) !== generation || !this.liveTmux()?.has(s.name)) throw new Error('pane unavailable');
      return s;
    };
    const pane = (instance, generation, keys, opts) => {
      const s = exact(instance, generation);
      if (!keys) return this.pane(s.name);
      const target = writablePane(s, keys, opts);
      return this.pane(s.name, false, 0, target);
    };
    const writablePane = (s, keys, { allowTypingActive = false, allowTakeoverChange = false } = {}) => {
      if (!allowTypingActive) this.typing.assertUnattended(s);
      const physical = this.legacySubmitPane(s);
      const takeover = s.typing_takeover?.stamp;
      keys.physical ??= { ...physical, takeover };
      if (physical.target !== keys.physical.target || physical.server !== keys.physical.server || (!allowTakeoverChange && takeover !== keys.physical.takeover)) throw new Error('session pane changed during watched submission');
      return physical.target;
    };
    this.messageStart = createMessageStart({
      now: this.options.messageStartNow || messageStartNow, cadenceMs: this.options.messageStartSampleMs ?? 10000,
      enterClearTimeoutMs: this.options.messageStartEnterClearTimeoutMs,
      settleMs: this.handoffSettleMs,
      settlePollMs: this.pastePollMs,
      pasteLandTimeoutMs: this.pasteLandTimeoutMs,
      pasteLandStableMs: this.pasteStableMs,
      pasteLandPollMs: this.pastePollMs,
      isTakeoverLive: instance => {
        const s = current(instance);
        return Boolean(s && (this.typing.isActive(s) || this.typing.hasPendingAcquire?.(s)));
      },
      dismissOverlay: async (instance, generation, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys);
        return this.dismissSafeOverlay(s, target);
      },
      load: async instance => (await this.messageStartRecord(instance))?.data || null,
      save: async (instance, data) => {
        const existing = await this.messageStartRecord(instance), s = current(instance);
        if (!existing && !s) throw new Error('unknown session instance');
        const name = existing?.name || s.name;
        await writeReportFile(this.messageStartFile(instance), JSON.stringify({ instance, name, thread_id: existing?.thread_id || s.thread_id, data }));
        this.indexMessageStart(name, instance);
      },
      scope: async (instance, generation) => {
        const s = exact(instance, generation);
        const { cli, cli_session_id, source_transcript, codex_thread_id, agy_conversation_id, kimi_session_id,
          kimi_log_id, account, account_dir, worktree, primary_worktree, pane_generation, turn_end_seq } = s;
        return { cli, cli_session_id, source_transcript, codex_thread_id, agy_conversation_id, kimi_session_id,
          kimi_log_id, account, account_dir, worktree, primary_worktree, pane_generation, turn_end_seq: turn_end_seq || 0,
          typing_stamp: s.typing_takeover?.stamp };
      },
      boundary: async (instance, generation, scope, keys) => adapters[scope.cli].messageStartBoundary(scope, pane(instance, generation, keys)),
      retryAllowed: (instance, attempts) => {
        const stamp = current(instance)?.typing_takeover?.stamp;
        return !stamp || attempts.every(attempt => attempt.no_keys || attempt.scope?.typing_stamp === stamp);
      },
      draftRecoveryEligible: (_instance, attempt) => adapters[attempt.scope?.cli]?.messageStartRecoverDraftMismatch === true,
      canRecoverDraft: (instance, attempt) => {
        if (adapters[attempt.scope?.cli]?.messageStartRecoverDraftMismatch !== true) return false;
        let s;
        try { s = exact(instance, attempt.pane_generation); } catch { return false; }
        return s.status === 'ready' && !s.end_reason && !s.archived_pending &&
          !s.active_switch && !this.archiveInputClosed(s.thread_id);
      },
      evidence: async (instance, attempt) => {
        const adapter = adapters[attempt.scope?.cli];
        if (!adapter?.messageStartEvidence) return { disposition: 'unavailable' };
        let screen = ''; try { screen = pane(instance, attempt.pane_generation); } catch { /* original transcript remains authoritative */ }
        const proof = await adapter.messageStartEvidence(attempt.scope, attempt.boundary, attempt.payload.text, screen);
        const s = current(instance);
        if (proof.disposition === 'started' && (s?.pane_generation || 1) === attempt.pane_generation
            && (s?.turn_end_seq || 0) > attempt.scope.turn_end_seq && proof.turn_state === 'ended') {
          proof.turn_end_seq = s.turn_end_seq;
        }
        return proof;
      },
      observe: async (instance, generation, keys) => {
        const s = exact(instance, generation);
        const screen = pane(instance, generation, keys, { allowTypingActive: true, allowTakeoverChange: true });
        const adapter = adapters[s.cli];
        const o = adapter.observeTerminalState(s, screen);
        let successionOpen = true;
        try { this.assertSuccessionInput(s); } catch { successionOpen = false; }
        const eligible = successionOpen && s.role !== 'lead' && s.status === 'ready' && !s.end_reason && !s.archived_pending && !s.compacting && !s.prompt_open && !s.active_switch && !s.lead_terminal?.active_prompt && !s.lead_input?.enrolled && !this.archiveInputClosed(s.thread_id);
        const physical = this.legacySubmitPane(s);
        const activityRes = this.tmux(['display-message', '-p', '-t', physical.target, ownPaste.CLIENT_ACTIVITY_FORMAT]);
        const client_activity = activityRes.ok ? ownPaste.parseClientActivity(activityRes.stdout) : null;
        return {
          ...ownPaste.normalize(o, screen),
          eligible,
          session_instance: instance,
          pane_generation: generation,
          continuityNow: () => ({
            session_instance: s.session_instance,
            pane_generation: s.pane_generation || 1,
            physical: { server: physical.server, target: physical.target },
            typing_stamp: s.typing_takeover?.stamp ?? null,
            client_activity,
          }),
        };
      },
      paste: async (instance, generation, text, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys), buffer = `wc-${crypto.randomUUID()}`;
        if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: text }).ok) throw new Error('load failed');
        if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', target]).ok) { this.tmux(['delete-buffer', '-b', buffer]); throw new Error('paste failed'); }
      },
      enter: async (instance, generation, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys);
        if (!this.tmux(['send-keys', '-t', target, 'Enter']).ok) throw new Error('enter failed');
        this.activity.input(s.name);
        this.idleSince?.delete(s.name);
        if (s.idle_backstop) s.idle_backstop.submitted_since = true;
      },
      started: async (instance, attempt, verdict) => {
        const s = current(instance);
        if (!s || s.status !== 'ready' || s.end_reason || (s.pane_generation || 1) !== attempt.pane_generation
          || verdict.turn_state === 'ended' || (s.turn_end_seq || 0) !== attempt.scope?.turn_end_seq) return;
        s.turn_active = true;
        await this.persistSessions();
      },
      spool: async (instance, verdict) => {
        const record = await this.messageStartRecord(instance);
        if (!record) throw new Error('unknown session instance');
        const dir = path.join(this.stateDir, 'spool', 'events');
        if (!(await fsp.readdir(dir).catch(() => [])).some(f => f.endsWith(`-${verdict.delivery_id}.json`))) await this.spool('events', { ...verdict, session: record.name, thread_id: record.thread_id, prepared: true }, { durable: true });
      },
    });
    return this.messageStart;
  }
  async messageStartKnown(name, instance) {
    const s = this.sessions[name];
    if (s?.session_instance === instance) return true;
    return (await this.messageStartRecord(instance))?.name === name;
  }
  async withMessageStartLock(name, fn) {
    this.messageStartLocks ||= new Map();
    const prior = this.messageStartLocks.get(name) || Promise.resolve();
    const next = prior.catch(() => {}).then(fn);
    this.messageStartLocks.set(name, next);
    try { return await next; } finally { if (this.messageStartLocks.get(name) === next) this.messageStartLocks.delete(name); }
  }
  async messageStartRoute(name, action, input) {
    return this.withMessageStartLock(name, () => this.messageStartRouteLocked(name, action, input));
  }
  async messageStartRouteLocked(name, action, input) {
    const s = this.sessions[name];
    if (action === 'capability') {
      if (!s) throw Object.assign(new Error('unknown session'), { status: 404, reason: 'unknown_session' });
      const adapter = adapters[s.cli];
      return { version: 1, supported: !!(adapter?.messageStartBoundary && adapter?.messageStartEvidence && adapter?.observeTerminalState), session_instance: s.session_instance, pane_generation: s.pane_generation || 1 };
    }
    const safeId = id => typeof id === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
    if (!input || input.version !== 1 || !safeId(input.chain_id) || (action !== 'ack' && !safeId(input.attempt_id)) || typeof input.session_instance !== 'string' || !input.session_instance || typeof input.chain_id !== 'string' || !input.chain_id || (action !== 'ack' && (typeof input.attempt_id !== 'string' || !input.attempt_id))) throw Object.assign(new Error('invalid request'), { status: 400 });
    if (!await this.messageStartKnown(name, input.session_instance)) throw Object.assign(new Error('unknown session instance'), { status: 404, reason: 'unknown_session' });
    return this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const controller = this.messageStartController();
      if (action === 'submit') {
        const session = this.sessions[name], adapter = adapters[session?.cli];
        if (!session || session.session_instance !== input.session_instance || !adapter?.messageStartBoundary || !adapter?.messageStartEvidence || !adapter?.observeTerminalState) throw Object.assign(new Error('message start unavailable'), { status: 409 });
        if (session.role === 'lead') throw Object.assign(new Error('message start unavailable'), { status: 409 });
        if (legacyAttempt(session, input.attempt_id) || session.accepted_submits?.[input.attempt_id]
            || this.acceptedSubmits?.get(name)?.has(input.attempt_id) || session.managed_turn?.submit_id === input.attempt_id
            || session.restart_submit?.submit_id === input.attempt_id) {
          throw Object.assign(new Error('legacy identity reserved'), { status: 409 });
        }
        const legacyVerifying = this.legacySubmitClaims?.has(name);
        if ((legacyVerifying || this.typing.isActive(session)) && !await controller.hasId(input.session_instance, input.attempt_id)) {
          this.typing.assertUnattended(session);
          throw Object.assign(new Error('submission is being verified'), { status: 503 });
        }
        try { return await controller.submit(input); } catch (error) { error.status ||= 409; throw error; }
      }
      if (action === 'status') return controller.status(input);
      return controller.ack(input);
    }));
  }
  async sampleMessageStarts() {
    const now = (this.options?.messageStartNow || messageStartNow)();
    if (this.messageStartSampledAt !== undefined && now - this.messageStartSampledAt < (this.options?.messageStartSampleMs ?? 10000)) return;
    this.messageStartSampledAt = now;
    let live, liveRead = false;
    for (const s of Object.values(this.sessions)) {
      if (!this.hasMessageStart(s)) continue;
      const record = await this.messageStartRecord(s.session_instance).catch(error => { this.log(error.message); return null; });
      if (!record || !Object.keys(record.data.chains).length) continue;
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        if (this.sessions[s.name] !== s) return;
        if (!liveRead) { live = this.liveTmux(); liveRead = true; }
        if (live && !live.has(s.name) && !s.active_switch) await this.messageStartController().stop(s.session_instance);
        else await this.messageStartController().sample(s.session_instance);
      }));
    }
  }
}
module.exports = { MessageStartRecordsMethods };

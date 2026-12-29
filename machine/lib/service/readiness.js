'use strict';
const { adapters, defaultAccount } = require('./adapters');
const planning = require('../planning');
const { isSessionEnrolled } = require('../lead-terminal');
const leadInput = require('../lead-input');
const path = require('node:path');
const fsp = require('node:fs/promises');
const { readJson } = require('./files');
const crypto = require('node:crypto');
const { submitBinding, sameSubmitBinding } = require('./submissions');
const { SpoolMethods } = require('./spool');

class ReadinessMethods {
  readyText(session, pane) {
    return adapters[session.cli]?.readyText(session, pane) || false;
  }
  async fatalKimi(session, reason) {
    if (!session.end_reason) { session.end_reason = reason; this.copyHashes?.delete(session.name); await this.persistSessions(); }
    return this.stopFatal(session);
  }
  async dismissSafeOverlay(session, target = session?.name) {
    const adapter = session && adapters[session.cli];
    if (typeof adapter?.dismissOverlayKeys !== 'function') return false;
    if (this.typing?.isActive?.(session)) return false;
    const readPane = () => this.pane(session.name, false, 0, target);
    const pane = readPane();
    const keys = typeof pane === 'string' ? adapter.dismissOverlayKeys(session, pane) : null;
    if (!Array.isArray(keys) || !keys.length) return false;
    this.typing?.assertUnattended?.(session);
    for (const key of keys) {
      if (!this.tmux(['send-keys', '-t', target, key]).ok) return false;
    }
    const timeoutMs = Math.min(1000, this.pasteLandTimeoutMs ?? 1000);
    const pollMs = this.pastePollMs ?? 100;
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const nextPane = readPane();
      if (typeof nextPane !== 'string' || !adapter.dismissOverlayKeys(session, nextPane)) break;
      if (Date.now() >= deadline || pollMs <= 0) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, Math.max(1, deadline - Date.now()))));
    }
    return true;
  }
  async stopFatal(session, { exitConfirmed = false } = {}) {
    const verifyHelper = session.role !== 'lead' && session.transport !== 'native';
    if (verifyHelper && !exitConfirmed) {
      const pending = this.confirmLegacyHelperStop(session);
      if (pending) return pending;
    }
    if (this.hasMessageStart(session)) await this.messageStartController().stop(session.session_instance).catch(error => this.log(error.message));
    this.clearSubmitState(session.name);
    this.abortToolRuns(session.name);
    await this.removeMcpConfig(session.name);
    this.win?.onStop(session);
    if (!verifyHelper) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      const live = this.liveTmux();
      if (!live || live.has(session.name)) return { pending: true, end_reason: session.end_reason };
    }
    await this.retainLegacySubmitsOnStop(session);
    session.status = 'stopped'; session.prompt_open = false; session.stopped_at = new Date().toISOString();
    if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
    await this.persistSessions();
    if (planning.isPlanning(session)) await this.removePlanningCheckout(session.name);
    else if (session.role === 'verifier' && session.created_worktree) await this.retireVerifierCheckout(session);
    return { ok: true, end_reason: session.end_reason };
  }
  async checkReady(session, { deferReady = false } = {}) {
    if (!this.hasManagedLaunch(session)) return false;
    this.readyChecks ||= new Set();
    if (this.readyChecks.has(session.name)) return false;
    this.readyChecks.add(session.name);
    try {
    if (session.comparison_launch === 'starting' && !this.startingNames.has(session.name)) {
      this.confirmComparisonLaunch(session);
      await this.persistSessions();
    }
    if (planning.isPlanning(session) && this.isRetiredStart(session.name, session.thread_id, session.attempt_id)) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      return false;
    }
    if (session.restart_attempt && (this.isRetiredStart(session.name, session.thread_id, session.restart_attempt) || this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted)) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      return false;
    }
    if (session.status === 'ready') return true;
    if (session.status === 'switching') return false;
    let pane;
    try { pane = this.pane(session.name); } catch { const live = this.liveTmux(); if (session.active_switch && ((live && !live.has(session.name)) || Date.now() - new Date(session.relaunched_at).getTime() >= 30_000)) await this.failedResume(session); else if (live && !live.has(session.name)) await this.checkStartupExit(session); return false; }
    if (session.active_switch && Date.now() - new Date(session.relaunched_at).getTime() >= 30_000) { await this.failedResume(session); return false; }
    if (this.archiveFenced(session.thread_id)) return false;
    const prompt = adapters[session.cli]?.answerPrompts(session, pane);
    // Someone typing in the terminal owns it. Startup keys and the first message wait.
    if ((prompt || session.pending_initial) && (this.typing?.isActive(session) || this.typing?.hasPendingAcquire?.(session))) return false;
    if (prompt) {
      // A slow screen can still show the old choice. Moving again too soon would
      // leave a queued move to change the choice after it has been read.
      if (prompt.step === 'trust-select') {
        this.trustMoves ||= new WeakMap();
        if (Date.now() - (this.trustMoves.get(session) ?? -Infinity) < (this.trustMoveRetryMs ?? 3000)) return false;
        this.trustMoves.set(session, Date.now());
      }
      for (const key of prompt.keys) this.tmux(['send-keys', '-t', session.name, key]);
      if (prompt.step === 'trust') { session.trust_answered = true; await this.persistSessions(); }
      return false;
    }
    if (this.readyText(session, pane) || (session.pending_initial && this.pendingPastes?.get(session.name) === session.pending_initial)) {
      let submitted = true;
      if (session.pending_initial) {
        try { await this.submit(session.name, session.pending_initial, { allowStarting: true }); session.pending_initial = ''; }
        catch (error) { this.log(error); submitted = false; }
      }
      if (this.archiveFenced(session.thread_id)) return false;
      if (submitted) {
        const previousStatus = session.status;
        const previousReadyAt = session.ready_at;
        const switchId = session.active_switch || null;
        const previousSwitch = switchId ? session.switches?.[switchId] : null;
        const sw = previousSwitch?.protected ? { ...previousSwitch } : previousSwitch;
        if (sw?.protected) {
          // Keep lookups and submissions behind the same write as the ready event.
          this.protectedReadiness ||= new WeakMap();
          this.protectedReadiness.set(session, switchId);
          session.switches[switchId] = sw;
        }
        session.status = 'ready'; session.ready_at = new Date().toISOString();
        if (sw) {
          sw.state = 'done';
          sw.pane_generation = session.pane_generation || 1;
          sw.model = session.model !== undefined ? session.model : (sw.model ?? null);
          sw.effort = session.effort !== undefined ? session.effort : (sw.effort ?? null);
          sw.project_tools = session.project_tools ?? null;
          if (sw.protected) { sw.phase = 'ready'; delete sw.snapshot; }
        }
        if (switchId) delete session.active_switch;
        try {
          await this.persistSessions();
        } catch (error) {
          if (sw?.protected) {
            session.switches[switchId] = previousSwitch;
            if (!session.end_reason && session.status === 'ready') {
              session.status = previousStatus;
              session.ready_at = previousReadyAt;
              session.active_switch = switchId;
            }
          }
          throw error;
        } finally {
          if (sw?.protected) this.protectedReadiness.delete(session);
        }
        if (session.restart_attempt && (this.isRetiredStart(session.name, session.thread_id, session.restart_attempt) || this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted)) {
          this.tmux(['kill-session', '-t', `=${session.name}`]);
          return false;
        }
        if (this.archiveFenced(session.thread_id)) return false;
        await this.emitEvent({
          type: 'ready',
          session: session.name,
          thread_id: session.thread_id,
          pane_generation: session.pane_generation || 1,
          ...(session.restart_attempt ? { restart_attempt: session.restart_attempt } : {}),
          ...(session.idle_start ? { idle_start: true } : {}),
          ...(session.hook_transport ? { hook_transport: session.hook_transport } : {}),
          ...(session.relaunched_at ? { project_tools: session.project_tools, created_at: session.created_at } : {}),
          ...(switchId ? { switch_id: switchId, model: session.model ?? null, effort: session.effort ?? null } : {}),
        }, { defer: deferReady && !switchId });
        return true;
      }
    }
    const age = Date.now() - new Date(session.relaunched_at || session.created_at).getTime();
    if (age >= 30_000 && session.active_switch) { await this.failedResume(session); return false; }
    const pendingMeta = this.pendingPasteMeta?.get(session.name);
    const pendingGraceActive = Boolean(
      session.pending_initial &&
      pendingMeta?.text === session.pending_initial &&
      (Date.now() - pendingMeta.firstUnconfirmedAt) < (this.pendingPasteStuckGraceMs ?? 120_000) &&
      (this.pendingPastes?.get(session.name) === session.pending_initial || pendingMeta.awaitingRepaste)
    ) || Boolean(
      !pendingMeta && session.pending_initial && this.pendingPastes?.get(session.name) === session.pending_initial
    );
    if (age >= 30_000 && session.status !== 'stuck' && !pendingGraceActive) {
      session.status = 'stuck'; await this.persistSessions();
      await this.emitEvent({ type: 'stuck', session: session.name, thread_id: session.thread_id, ...(adapters[session.cli]?.failureNote?.(session) ? { note: adapters[session.cli].failureNote(session) } : {}) });
    }
    return false;
    } finally { this.readyChecks.delete(session.name); }
  }
  // Only a session still coming up (or stuck coming up) is watched: a stopped one shutting down
  // never shows the ready screen and would otherwise be reported stuck.
  async pollReadiness() {
    const watched = Object.values(this.sessions).filter(s => s.transport !== 'native');
    const samples = Promise.all(watched.map(s => this.readActivitySample(s)));
    // A previous pass can be waiting on a submission's lock. Keep observing
    // panes, while allowing only one pass to do lock-taking readiness work.
    if (this.readinessPending) { await samples; return; }
    this.readinessPending = true;
    try {
      const [observations] = await Promise.all([samples, this.pollTerminalReadiness(watched)]);
      await Promise.all(observations.map(sample => this.finishActivitySample(sample)));
    } finally {
      this.readinessPending = false;
    }
  }
  async pollTerminalReadiness(watched) {
    this.idleSince ||= new Map();
    await this.sampleMessageStarts();
    // A receipt can observe a finished transcript before the hub receives its completion.
    const mayNeedCompletion = s => s.turn_active || (isSessionEnrolled(s) &&
      Object.values(s.lead_input.receipts || {}).some(r => r?.disposition === 'accepted' && !r.completion && !r.no_completion_due));
    await Promise.all([
      ...watched.filter(s => adapters[s.cli]?.idleTurnState).map(async s => {
        if (s.status !== 'ready' || s.compacting || s.prompt_open || s.end_reason || this.submitting?.has(s.name) || !mayNeedCompletion(s)) { this.idleSince.delete(s.name); return; }
        let check;
        try { check = await adapters[s.cli].idleTurnState(s, this.pane(s.name)); } catch { this.idleSince.delete(s.name); return; }
        if (check?.state !== 'idle-finished' || !check.event || (!s.turn_active && !check.event.turn_id)) { this.idleSince.delete(s.name); return; }
        const enrolled = isSessionEnrolled(s);
        const activeTurnId = enrolled ? s.lead_input?.active_turn_id ?? null : null;
        const turnId = check.event.turn_id ?? activeTurnId;
        const tx = check.event.source_evidence?.transcript;
        const checkpoint = tx ? `${tx.dev}:${tx.ino}:${tx.last_user_offset}:${tx.complete_offset}` : null;
        const paneGeneration = s.pane_generation;
        const now = Date.now();
        const idle = this.idleSince.get(s.name);
        if (!idle || idle.enrolled !== enrolled || idle.turnId !== turnId || idle.paneGeneration !== paneGeneration || idle.checkpoint !== checkpoint) {
          this.idleSince.set(s.name, { at: now, enrolled, turnId, paneGeneration, checkpoint });
        } else if (now - idle.at >= (this.idleTurnGraceMs ?? 20_000)) {
          this.idleSince.delete(s.name);
          if (enrolled) {
            await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
              const cur = this.sessions[s.name];
              if (cur !== s || !isSessionEnrolled(cur) || !mayNeedCompletion(cur) || cur.status !== 'ready' || cur.end_reason || cur.compacting || cur.prompt_open || this.submitting?.has(cur.name)) return;
              if ((cur.lead_input?.active_turn_id ?? null) !== activeTurnId || cur.pane_generation !== paneGeneration) return;
              const adapter = adapters[cur.cli];
              await this.prepareOfflineHooksForSession(s.name);
              await leadInput.revisitPendingCandidates(this, cur, { adapter });
              if (leadInput.hasApplicablePendingCandidate(cur, turnId) || leadInput.preparedGenuineCompletion(cur, turnId)) return;
              let fresh;
              try { fresh = await adapter.idleTurnState(cur, this.pane(cur.name)); } catch { return; }
              if (fresh?.state !== 'idle-finished' || !fresh.event || (!cur.turn_active && !fresh.event.turn_id) ||
                  (fresh.event.turn_id ?? activeTurnId) !== turnId) return;
              const freshTx = fresh.event.source_evidence?.transcript;
              if (checkpoint !== (freshTx ? `${freshTx.dev}:${freshTx.ino}:${freshTx.last_user_offset}:${freshTx.complete_offset}` : null)) return;
              const sourceEvidence = fresh.event.source_evidence || await this.buildImplicitSourceEvidence(cur, turnId, adapter);
              const result = await this.hook(s.name, { ...fresh.event, turn_id: turnId, source_evidence: sourceEvidence }, { spooled: true, lockHeld: true });
              if (result?.ok && result.event) await this.spool('events', result.event);
            }));
          } else if (s.turn_active) {
            s.turn_active = false;
            await this.hook(s.name, check.event);
          }
        }
      }),
      ...watched.filter(s => s.status === 'starting' || s.status === 'stuck').map(s => this.checkReady(s)),
      ...watched.filter(s => isSessionEnrolled(s) && s.status === 'ready').map(async s => {
        await this.leadTerminal.observePane(s.name);
        if (s.lead_terminal?.active_interrupt && ['sent', 'persisted'].includes(s.lead_terminal.active_interrupt.status)) {
          await this.reconcileEnrolledInterrupt(s.name);
        }
        if (Object.keys(s.lead_input?.pending_candidates || {}).length > 0) {
          await leadInput.refreshPendingInitializeReceipt(this, s.name, { adapters, defaultAccount });
          await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
            const cur = this.sessions[s.name];
            if (!cur?.lead_input) return;
            await leadInput.revisitPendingCandidates(this, cur, { adapter: adapters[cur.cli] });
          }));
        }
      }),
      ...watched.filter(s => !isSessionEnrolled(s) && s.prompt_open && s.status === 'ready').map(s => this.checkPrompt(s)),
      ...watched.filter(s => !isSessionEnrolled(s) && s.status === 'ready' && !s.prompt_open && adapters[s.cli]?.promptText).map(async s => {
        let pane; try { pane = this.pane(s.name); } catch { return; }
        if (adapters[s.cli].promptText(pane)) await this.hook(s.name, { type: 'prompt', notification_type: 'permission_prompt' });
      }),
      this.reconcileLostLeadPanes(),
    ]);
  }
  async pollTrust() {
    const now = Date.now();
    await Promise.all(Object.values(this.sessions)
      .filter(session => adapters[session.cli]?.answerPrompts && session.status === 'starting'
        && now - new Date(session.relaunched_at || session.created_at).getTime() < 30_000)
      .map(session => this.checkReady(session)));
  }
  async settleUntrackedPromptClear(name) {
    await this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const current = this.sessions?.[name];
      if (!current || current.lead_input?.enrolled) return;
      const dir = this.stateDir ? path.join(this.stateDir, 'spool', 'events') : null;
      const files = dir ? await fsp.readdir(dir).catch(() => []) : [];
      let stillPending = false;
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const item = await readJson(path.join(dir, file), null);
        if (item && item.session === current.name && item.type === 'prompt-cleared') { stillPending = true; break; }
      }
      const li = current.lead_input;
      if (!stillPending && !current.prompt_open && !li?.legacy_prompt_pending && !li?.legacy_prompt_id && !li?.legacy_clears?.length) {
        leadInput.markLegacyClearAcknowledged(current);
        await this.persistSessions();
      }
    }));
  }
  // A permission prompt the service relayed is cleared once the pane shows the input screen again.
  async checkPrompt(session) {
    const result = await this.withSessionLock(session.name, () => this.withHookLock(session.name, async () => {
      const current = this.sessions?.[session?.name] || session;
      if (!current.prompt_open || current.lead_input?.enrolled) return { cleared: false };
      let pane;
      try { pane = this.pane(current.name); } catch { const live = this.liveTmux(); if (live && !live.has(current.name)) await this.checkStartupExit(current); return { cleared: false }; }
      if (!this.readyText(current, pane)) return { cleared: false };
      current.prompt_open = false;
      if (!current.lead_input?.enrolled) leadInput.markLegacyPromptCleared(current, false);
      const li = current.lead_input;
      const event = { type: 'prompt-cleared', session: current.name, thread_id: current.thread_id };
      if (li?.legacy_prompt_id) {
        event.legacy_prompt_id = li.legacy_prompt_id;
        if (li.legacy_prompt_generation != null) event.pane_generation = li.legacy_prompt_generation;
        delete li.legacy_prompt_generation;
        if (li.legacy_prompt_observed_at) event.observed_at = li.legacy_prompt_observed_at;
        event.delivery_id = crypto.randomUUID();
        event.prepared = true;
        (li.legacy_clears ||= []).push(event);
        delete li.legacy_prompt_id;
        await this.persistSessions();
        await this.spool('events', event);
        return { cleared: true, drain: true };
      }
      await this.persistSessions();
      if (this.emitEvent === SpoolMethods.prototype.emitEvent) {
        await this.spool('events', { ...event, prepared: true });
        return { cleared: true, drain: true };
      }
      return { cleared: true, emit: event, sessionName: current.name };
    }));
    if (!result.cleared) return false;
    if (result.drain) setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    else if (result.emit) {
      await this.emitEvent(result.emit);
      await this.settleUntrackedPromptClear(result.sessionName);
    }
    return true;
  }
  retryPiStartupEnter(session) {
    this.piStartupRetries ||= new Map();
    const previous = this.piStartupRetries.get(session.name);
    if (previous) clearTimeout(previous.timer);
    const binding = submitBinding(session);
    const retry = { deadline: Date.now() + 60_000, lastEnter: 0 };
    this.piStartupRetries.set(session.name, retry);
    const check = () => {
      if (this.piStartupRetries.get(session.name) !== retry) return;
      if (this.sessions[session.name] !== session || !sameSubmitBinding(session, binding)
          || session.status !== 'ready' || session.end_reason || this.typing.isActive(session) || this.typing.hasTakenOver(session)
          || this.archiveFenced(session.thread_id) || Date.now() >= retry.deadline) {
        this.piStartupRetries.delete(session.name); return;
      }
      let pane; try { pane = this.pane(session.name); } catch { this.piStartupRetries.delete(session.name); return; }
      if (/Working\s*[─-]/.test(pane)) { this.piStartupRetries.delete(session.name); return; }
      if (pane.includes('Startup is still in progress') && Date.now() - retry.lastEnter >= 1000) {
        this.tmux(['send-keys', '-t', session.name, 'Enter']); retry.lastEnter = Date.now();
      }
      retry.timer = setTimeout(check, 500); retry.timer.unref();
    };
    retry.timer = setTimeout(check, 500); retry.timer.unref();
  }
  async checkStartupExit(session) {
    if (session.comparison_launch && session.comparison_launch !== 'started') return;
    const reason = adapters[session.cli]?.startupCheck?.(session);
    if (!reason) return;
    session.end_reason = reason;
    await this.persistSessions();
  }
  async reconcilePiExits() {
    const live = this.liveTmux();
    if (live) for (const session of Object.values(this.sessions)) if (!live.has(session.name)) await this.checkStartupExit(session);
  }
}
module.exports = { ReadinessMethods };

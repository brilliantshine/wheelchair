'use strict';
const { invalidateManagedTurn, managedSubmit, managedRecover } = require('../managed-turns');
const { adapters, defaultAccount } = require('./adapters');
const { limitedUntil } = require('../limits');
const { prepareStructuredCompletion, pollStructuredHooks } = require('../structured-turns');
const { die, json } = require('./values');
const { submitBinding, isProtectedSubmit, sameSubmitBinding, legacyAttempt, legacyTransferResult, recordSessionSubmit, textDigest, submitEvidence } = require('./submissions');
const crypto = require('node:crypto');
const leadInput = require('../lead-input');
const ownPaste = require('../own-paste');

class SubmitMethods {
  async submit(name, text, { allowStarting = false, submitId = null, midTurn = false, restartContext = false } = {}) {
    return this.runSubmit(name, text, {
      allowStarting, submitId, midTurn, restartContext,
      prepareLocked: session => session.managed_turn && this.withHookLock(name, async () => {
        if (invalidateManagedTurn(session, midTurn ? 'send_now' : 'legacy_submit')) await this.persistSessions();
      }),
    });
  }
  async managedSubmit(name, input) {
    return managedSubmit(this, name, input, { adapters });
  }
  async managedRecover(name, input) {
    return managedRecover(this, name, input, { adapters, defaultAccount, limitedUntil });
  }
  async prepareStructuredCompletion(session, evidence, options) {
    return prepareStructuredCompletion(this, session, evidence, { adapter: adapters[session.cli], defaultAccount, ...options });
  }
  async pollStructuredHooks() {
    return pollStructuredHooks(this, adapters, defaultAccount);
  }
  async runSubmit(name, text, {
    allowStarting = false, submitId, midTurn = false, includeTurnEndSeq = false, restartContext = false,
    followUpdate = null, prepareLocked, finishLocked, validateLocked,
  }) {
    this.submitting ||= new Set();
    this.legacySubmitClaims ||= new Map();
    this.idleSince ||= new Map();
    this.pendingPastes ||= new Map();
    this.pendingPasteMeta ||= new Map();
    this.acceptedSubmits ||= new Map();
    if (restartContext && !submitId) die('submit_id required for restart_context');
    if (typeof submitId !== 'string' || !submitId) submitId = null;
    const session = this.managed(name), adapter = adapters[session.cli];
    if (session.transport === 'native') die('use native lead input');
    const binding = submitBinding(session);
    const protectedSubmit = !allowStarting && isProtectedSubmit(session, adapter);
    let trackingId = submitId || crypto.randomUUID();
    const keepSeq = midTurn || includeTurnEndSeq;
    let physical, baseline, intent, prep, managedGeneration, guardedResume;
    let takeoverStamp, needsEmptyComposer = false, claimed = false;
    const stamp = () => session.typing_takeover?.stamp;
    const assertLive = (admitting = false) => {
      if (this.sessions[name] !== session || !sameSubmitBinding(session, binding)) throw Object.assign(new Error('session is not ready'), { status: 409 });
      // A fenced sender must not retry on a transient readiness change.
      if (admitting && !allowStarting) this.assertSuccessionInput(session);
      if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
      if (this.protectedReadiness?.has(session) || session.active_switch || session.archived_pending ||
          !(allowStarting ? ['starting', 'stuck'].includes(session.status) : session.status === 'ready'))
        throw Object.assign(new Error('session is not ready'), { status: 409 });
    };
    const assertAdmitted = () => {
      assertLive(true);
      this.assertSuccessionOpen(session.thread_id);
      if (session.compacting) throw Object.assign(new Error('session is compacting'), { status: 409 });
      if (!allowStarting) {
        if (session.lead_input?.enrolled) throw Object.assign(new Error('session is enrolled in lead-input'), { status: 409 });
        if (leadInput.isFollowUpdateFenced(session, followUpdate && submitId ? { excludeId: submitId } : undefined)) throw Object.assign(new Error('session is fenced by follow update'), { status: 409 });
      }
    };
    const assertWritable = () => {
      assertAdmitted();
      this.typing.assertUnattended(session);
    };
    const assertAttempt = () => {
      if (!allowStarting) {
        const current = this.legacySubmitPane(session);
        if (current.target !== physical.target || current.server !== physical.server || stamp() !== takeoverStamp) {
          throw Object.assign(new Error('session pane changed during submission'), { status: 409 });
        }
        if ((prep?.generation && session.managed_turn?.generation !== prep.generation) ||
            (intent && legacyAttempt(session, intent.id) !== intent)) {
          throw Object.assign(new Error('submission attempt changed'), { status: 409 });
        }
      }
    };
    const assertTarget = () => {
      assertWritable();
      assertAttempt();
      if ((prep?.generation || prep?.guardedResume) && session.managed_turn?.invalidated) {
        throw Object.assign(new Error('managed turn guard superseded'), { status: 409 });
      }
    };
    const transferResult = () => intent?.state === 'terminal_transferred' ? legacyTransferResult(intent) : null;
    const removeIntent = () => {
      if (intent) this.dropLegacyAttempt(session, intent.id);
    };
    const recordAccepted = (turnEndSeq, proven) => {
      if (protectedSubmit || guardedResume) {
        const record = session.accepted_submits?.[trackingId];
        recordSessionSubmit(session, trackingId, { ...(session.hook_transport === 'structured-stop' ? record : {}), id: trackingId, state: record?.state || 'running', accepted: true, turnEndSeq: keepSeq ? turnEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), ...(record?.provider_turn_id ? { provider_turn_id: record.provider_turn_id } : {}), at: new Date().toISOString() });
      }
      if (!submitId) return;
      if (!this.acceptedSubmits.has(name)) this.acceptedSubmits.set(name, new Map());
      const ids = this.acceptedSubmits.get(name); ids.set(submitId, { turnEndSeq: keepSeq ? turnEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), ...(proven ? { provenDigest: textDigest(text) } : {}) });
      if (ids.size > 20) ids.delete(ids.keys().next().value);
    };
    const captureProtectedBoundary = async () => {
      if (!protectedSubmit) return;
      const managed = managedGeneration && session.managed_turn?.generation === managedGeneration ? session.managed_turn.scan : null;
      await adapter.submissionBoundary(session, text, trackingId, managed);
      session.protected_submits ||= {};
      if (session.protected_submit) session.protected_submits[trackingId] = JSON.parse(json(session.protected_submit));
      recordSessionSubmit(session, trackingId, { id: trackingId, state: 'running', accepted: false, turnEndSeq: keepSeq ? attemptEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), at: new Date().toISOString() });
      await this.persistSessions();
      const createdAt = session.protected_submit?.created_at;
      const createdAtMs = typeof createdAt === 'number'
        ? (Number.isFinite(createdAt) ? createdAt : NaN)
        : (typeof createdAt === 'string' ? Date.parse(createdAt) : NaN);
      if (Number.isFinite(createdAtMs)) {
        while (Date.now() <= createdAtMs) await new Promise(resolve => setTimeout(resolve, 1));
      }
    };
    let attemptEndSeq = session.turn_end_seq || 0;
    let attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
    const sendEnter = async () => {
      assertTarget();
      const previous = protectedSubmit ? {
        boundary: session.protected_submit,
        tracked: session.protected_submits?.[trackingId],
        receipt: session.accepted_submits?.[trackingId],
      } : null;
      this.preparingSubmitEnter ||= new WeakMap();
      if (protectedSubmit) this.preparingSubmitEnter.set(session, trackingId);
      try {
        await captureProtectedBoundary();
        if (followUpdate && prep?.followRec) {
          prep.followRec.enter_attempted = true;
          if (protectedSubmit && session.protected_submit) {
            prep.followRec.protected_boundary = JSON.parse(json(session.protected_submit));
          }
          prep.followRec.updated_at = new Date().toISOString();
          await this.persistSessions();
        }
        attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
        let refused;
        try { assertTarget(); } catch (error) { refused = error; }
        if (!refused && this.tmux(['send-keys', '-t', physical.target, 'Enter']).ok) return;
        if (protectedSubmit && trackingId) {
          if (previous.receipt) session.accepted_submits[trackingId] = previous.receipt;
          else delete session.accepted_submits[trackingId];
          if (previous.tracked) session.protected_submits[trackingId] = previous.tracked;
          else delete session.protected_submits[trackingId];
          if (previous.boundary) session.protected_submit = previous.boundary;
          else delete session.protected_submit;
          await this.persistSessions();
        }
        throw refused || Object.assign(new Error('tmux submit failed'), { status: 409 });
      } finally {
        if (protectedSubmit) this.preparingSubmitEnter.delete(session);
      }
    };
    // Completion hooks must see the earlier protected receipt until Enter
    // succeeds or the prepared receipt is rolled back. Archive uses its own fence.
    const enter = () => protectedSubmit ? this.withHookLock(name, sendEnter) : sendEnter();
    const hasOwnPaste = typeof adapter?.observeTerminalState === 'function';
    const observeLegacy = () => {
      const pane = this.pane(name, false, 0, physical.target);
      return ownPaste.normalize(adapter.observeTerminalState(session, pane), pane);
    };
    const stageWrite = async (paste) => {
      assertTarget();
      if (paste) {
        if (hasOwnPaste) {
          await this.dismissSafeOverlay(session, physical.target);
          assertTarget();
          const settledRes = await ownPaste.settled(observeLegacy, {
            settleMs: this.handoffSettleMs,
            pollMs: this.pastePollMs,
            sendNow: midTurn,
          });
          if (!settledRes.ok) {
            throw Object.assign(new Error(`session terminal is not ready: ${settledRes.detail || settledRes.reason}`), {
              status: 409,
              reason: 'not_ready',
              detail: settledRes.detail,
            });
          }
          assertTarget();
        }
        const buffer = `wc-${crypto.randomUUID()}`;
        const previouslyWritten = Boolean(intent);
        let attemptedPaste = false;
        if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: text }).ok) throw Object.assign(new Error('tmux buffer failed'), { status: 409 });
        try {
          if (!allowStarting) {
            if (!intent) {
              intent = { id: trackingId, attempt_id: crypto.randomUUID(), anonymous: !submitId, text, ...binding, ...physical };
              (session.legacy_submit_attempts ||= []).push(intent);
            }
            claim.intent = intent;
            intent.state = 'pending';
            intent.transcript_offset = baseline?.transcriptSize ?? null;
            await this.persistSessions();
          }
          assertTarget();
          if (needsEmptyComposer) this.assertLegacyComposer(session, adapter, physical.target);
          attemptedPaste = true;
          if (followUpdate && prep?.followRec) {
            prep.followRec.paste_attempted = true;
            prep.followRec.updated_at = new Date().toISOString();
          }
          if (allowStarting) {
            const meta = this.pendingPasteMeta.get(name);
            if (meta && meta.text === text && meta.awaitingRepaste) {
              meta.awaitingRepaste = false;
              meta.repasted = true;
            }
          }
          if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', physical.target]).ok) throw Object.assign(new Error('tmux submit failed'), { status: 409 });
        } catch (error) {
          this.tmux(['delete-buffer', '-b', buffer]);
          if (intent && !previouslyWritten && !attemptedPaste) {
            removeIntent();
            await this.persistSessions();
          }
          if (previouslyWritten && error.code === 'typing_draft') throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
          throw error;
        }
        if (hasOwnPaste) {
          const landedRes = await ownPaste.pasteLanded(observeLegacy, {
            timeoutMs: this.pasteLandTimeoutMs,
            stableMs: this.pasteStableMs,
            pollMs: this.pastePollMs,
          });
          if (!landedRes.landed) {
            if (allowStarting) {
              this.pendingPastes.set(name, text);
              const existingMeta = this.pendingPasteMeta.get(name);
              if (!existingMeta || existingMeta.text !== text) {
                this.pendingPasteMeta.set(name, { text, firstUnconfirmedAt: Date.now(), repasted: false, awaitingRepaste: false });
              }
            }
            throw Object.assign(new Error('paste_unconfirmed'), {
              status: 503,
              code: 'paste_unconfirmed',
              reason: 'paste_unconfirmed',
            });
          }
        } else if ((this.pasteSettleMs ?? 50) > 0) {
          await new Promise(resolve => setTimeout(resolve, this.pasteSettleMs ?? 50));
        }
      } else {
        if (intent) {
          claim.intent = intent;
          intent.state = 'pending';
          await this.persistSessions();
        }
        if (hasOwnPaste && allowStarting && this.pendingPastes.get(name) === text) {
          const landedRes = await ownPaste.pasteLanded(observeLegacy, {
            timeoutMs: this.pasteLandTimeoutMs,
            stableMs: this.pasteStableMs,
            pollMs: this.pastePollMs,
          });
          if (!landedRes.landed) {
            const obs = landedRes.observation;
            const droppedEmpty = Boolean(
              obs && obs.empty && obs.focused && !obs.overlay && !obs.paste_indicator &&
              !obs.working && !session.turn_active && (session.turn_end_seq || 0) === attemptEndSeq
            );
            const meta = this.pendingPasteMeta.get(name);
            if (droppedEmpty && (!meta || (meta.text === text && !meta.repasted))) {
              this.pendingPastes.delete(name);
              if (meta) {
                meta.awaitingRepaste = true;
              } else {
                this.pendingPasteMeta.set(name, { text, firstUnconfirmedAt: Date.now(), repasted: false, awaitingRepaste: true });
              }
            } else {
              this.pendingPastes.set(name, text);
            }
            throw Object.assign(new Error('paste_unconfirmed'), {
              status: 503,
              code: 'paste_unconfirmed',
              reason: 'paste_unconfirmed',
            });
          }
        }
      }
      attemptEndSeq = session.turn_end_seq || 0;
      try { await enter(); } catch (error) {
        this.pendingPastes.set(name, text);
        if (intent && error.message === 'tmux submit failed') {
          intent.state = 'pending_enter';
          await this.persistSessions();
        }
        throw error;
      }
    };
    const finishAccepted = async (transcriptOffset = null, proven = false) => {
      if (session.idle_backstop) session.idle_backstop.submitted_since = true;
      this.pendingPastes.delete(name);
      this.pendingPasteMeta.delete(name);
      recordAccepted(attemptEndSeq, proven);
      if (session.project_lead && submitId && proven && !midTurn && (session.turn_end_seq || 0) === attemptEndSeq) {
        session.memory_active_submit = { submit_id: submitId, turn_end_seq: attemptEndSeq, forwarded_turn_end_seq: attemptForwardedEndSeq, ...binding, physical, takeover: JSON.stringify(session.typing_takeover ?? null) };
      }
      if (intent) {
        if (proven || (!submitId && !protectedSubmit) || ['done', 'aborted'].includes(session.accepted_submits?.[trackingId]?.state)) removeIntent();
        else {
          intent.state = 'uncertain';
          intent.acknowledged = true;
          intent.turnEndSeq = keepSeq ? attemptEndSeq : null;
          if (managedGeneration) intent.generation = managedGeneration;
        }
      }
      if (restartContext) {
        const currentForwarded = session.forwarded_turn_end_seq || 0;
        const endedDuringSubmit = currentForwarded > attemptForwardedEndSeq;
        session.restart_submit = {
          submit_id: submitId,
          turn_start_seq: attemptForwardedEndSeq,
          turn_end_seq: endedDuringSubmit ? currentForwarded : null,
        };
        if (!endedDuringSubmit) {
          session.turn_active = true;
          if (transcriptOffset !== null) session.turn_transcript_offset = transcriptOffset;
        }
        await this.persistSessions();
        return {
          ok: true,
          ...(proven ? submitEvidence(submitId) : {}),
          turn_start_seq: attemptForwardedEndSeq,
          ...(endedDuringSubmit ? { turn_end_seq: currentForwarded } : {}),
        };
      }
      if ((session.turn_end_seq || 0) === attemptEndSeq) {
        session.turn_active = true;
        if (transcriptOffset !== null) session.turn_transcript_offset = transcriptOffset;
      }
      if ((session.turn_end_seq || 0) === attemptEndSeq || protectedSubmit || guardedResume || intent) await this.persistSessions();
      return {
        ok: true,
        ...(proven ? submitEvidence(submitId) : {}),
        ...(keepSeq ? { turn_end_seq: attemptEndSeq } : {}),
        ...(protectedSubmit ? { submission: { id: trackingId, state: session.accepted_submits?.[trackingId]?.state || 'running' } } : {}),
      };
    };
    const releaseClaim = () => {
      if (this.legacySubmitClaims.get(name) === claim) {
        this.legacySubmitClaims.delete(name);
        this.submitting.delete(name);
      }
    };
    const claim = { session, binding, submitId };
    const settle = async (result, error, finishHelpers = null) => {
      try {
        if (this.sessions[name] === session && sameSubmitBinding(session, binding) && this.legacySubmitClaims.get(name) === claim) {
          result = await finishLocked?.(session, prep, result, error, finishHelpers || { intent, removeIntent }) ?? result;
        }
        if (error) throw error;
        return result;
      } finally { releaseClaim(); }
    };

    // Recover retained and preexisting protected receipts outside the terminal mutation lock.
    const retainedFollow = followUpdate && submitId && !session.follow_updates?.[submitId]
      ? await this.retainedFollowUpdate(name, submitId)
      : null;
    const retained = !followUpdate && submitId && !legacyAttempt(session, submitId) && await this.retainedLegacySubmit(name, submitId);
    if (!followUpdate && submitId && !this.legacySubmitClaims.has(name) && session.accepted_submits?.[submitId]?.accepted === false && legacyAttempt(session, submitId)?.state !== 'terminal_transferred') {
      await this.getSubmissionStatus(name, submitId);
    }
    try {
      const first = await this.withSessionLock(name, async () => {
        if (await this.isWatchedSubmitId(session, submitId)) throw Object.assign(new Error('message start identity reserved'), { status: 409 });
        const previous = legacyAttempt(session, submitId);
        if (!followUpdate) {
          if (previous?.state === 'terminal_transferred') return legacyTransferResult(previous);
          if (!previous && retained?.state === 'terminal_transferred') return legacyTransferResult(retained);
        }
        if (followUpdate) {
          const priorFollow = session.follow_updates?.[submitId] || (retainedFollow && retainedFollow.session_instance === followUpdate.session_instance ? retainedFollow : null);
          if (priorFollow) {
            if (priorFollow.session_instance !== followUpdate.session_instance ||
                priorFollow.pane_generation !== followUpdate.pane_generation ||
                priorFollow.account !== followUpdate.account ||
                priorFollow.text_digest !== followUpdate.textDigest ||
                Boolean(priorFollow.follow_update_delegated) !== Boolean(followUpdate.follow_update_delegated)) {
              throw Object.assign(new Error('follow_update attempt mismatch'), { status: 409 });
            }
            if (priorFollow.state === 'uncertain' || (priorFollow.state === 'consumed' && !priorFollow.turn_ended)) {
              const ev = await this.checkFollowUpdateEvidence(session, priorFollow, adapter);
              if (priorFollow.state === 'uncertain' && ev?.consumed) {
                priorFollow.state = 'consumed';
                priorFollow.turn_ended = Boolean(ev.turn_ended);
                priorFollow.fenced = !priorFollow.turn_ended;
                if (ev.transcript_path) priorFollow.transcript_path = ev.transcript_path;
                if (priorFollow.turn_ended) delete priorFollow.text;
                priorFollow.updated_at = new Date().toISOString();
              } else if (priorFollow.state === 'consumed' && !priorFollow.turn_ended && ev?.consumed && ev?.turn_ended) {
                priorFollow.turn_ended = true;
                priorFollow.fenced = false;
                delete priorFollow.text;
                priorFollow.updated_at = new Date().toISOString();
              }
              if (session.follow_updates?.[submitId] === priorFollow) await this.persistSessions();
              else await this.updateRetainedFollowUpdate(name, priorFollow);
            }
            if (priorFollow.state === 'consumed' || priorFollow.state === 'uncertain') {
              return this.followUpdateResponse(priorFollow, { duplicate: true });
            }
          }
        }
        assertAdmitted();
        validateLocked?.(session, adapter);
        if (!followUpdate) {
          if (restartContext && session.restart_submit?.submit_id === submitId) {
            return {
              ok: true, duplicate: true, turn_start_seq: session.restart_submit.turn_start_seq,
              ...(Number.isInteger(session.restart_submit.turn_end_seq) ? { turn_end_seq: session.restart_submit.turn_end_seq } : {}),
            };
          }
          const persisted = submitId && Object.hasOwn(session.accepted_submits || {}, submitId) ? session.accepted_submits[submitId] : null;
          const cached = submitId && this.acceptedSubmits.get(name)?.get(submitId);
          const saved = (persisted?.accepted ? persisted : null) || cached || (previous?.acknowledged ? previous : null);
          if (saved) return {
            ok: true, duplicate: true,
            ...(cached?.provenDigest === textDigest(text) ? submitEvidence(submitId) : {}),
            ...(keepSeq && Number.isInteger(saved.turnEndSeq) ? { turn_end_seq: saved.turnEndSeq } : {}),
            ...(saved.generation ? { generation: saved.generation } : {}),
            ...(protectedSubmit ? { submission: { id: submitId, state: saved.state === 'uncertain' ? 'running' : saved.state || 'running' } } : {}),
          };
        }
        if (!allowStarting) this.typing.assertUnattended(session);
        if (!followUpdate && retained && !previous) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
        if (this.legacySubmitClaims.has(name)) throw Object.assign(new Error('submission is being verified'), { status: 503 });
        physical = allowStarting ? { target: name, server: null } : this.legacySubmitPane(session);
        takeoverStamp = stamp();
        needsEmptyComposer = this.typing.hasTakenOver(session);
        // The first message is checked right before its paste, once startup overlays are gone.
        if (needsEmptyComposer && !allowStarting) this.assertLegacyComposer(session, adapter, physical.target);
        if (adapter?.submitBaseline && adapter?.submitCheck) baseline = adapter.submitBaseline(session, this.pane(name, false, 0, physical.target), { midTurn });
        // Only the exact stored draft can resume by Enter. The anonymous
        // compatibility retry is limited to the same live pre-takeover pane.
        const isFollowRetry = Boolean(followUpdate && session.follow_updates?.[submitId]?.state === 'no_effect');
        const pending = isFollowRetry ? null : (previous || (!submitId && !takeoverStamp && session.legacy_submit_attempts?.findLast(item =>
          item.anonymous && item.text === text && item.state === 'pending_enter')));
        const resume = Boolean(!isFollowRetry && pending?.state === 'pending_enter' && pending.text === text && sameSubmitBinding(session, pending) &&
          pending.server === physical.server && pending.target === physical.target && !takeoverStamp && baseline?.hasPendingText);
        if (!isFollowRetry && previous && !resume) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
        if (resume) { intent = pending; trackingId = intent.id; }
        this.legacySubmitClaims.set(name, claim);
        this.submitting.add(name);
        claimed = true;
        this.idleSince.delete(name);
        try {
          prep = await prepareLocked?.(session, adapter, { physical });
          if (prep && 'baseline' in prep) baseline = prep.baseline;
          managedGeneration = prep?.generation;
          guardedResume = prep?.guardedResume;
          attemptEndSeq = session.turn_end_seq || 0;
          attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
          if (session.project_lead) delete session.memory_active_submit;
          await stageWrite(!(resume || (allowStarting && this.pendingPastes.get(name) === text && (baseline?.hasPendingText || hasOwnPaste))));
          if (!baseline) {
            if (allowStarting && adapter?.retryStartupEnter) this.retryPiStartupEnter(session);
            if (followUpdate) {
              const followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
              return settle(null, null, { followEvidence: followEv, intent, removeIntent });
            }
            return settle(await finishAccepted());
          }
        } catch (error) { return settle(null, error); }
        return null;
      });
      if (first) return first;

      for (let attempt = 0; attempt <= (this.submitMaxRetries ?? 2); attempt++) {
        const deadline = Date.now() + (this.submitVerifyTimeoutMs ?? 1000);
        let verdict;
        let followEv = null;
        do {
          if (transferResult()) break;
          assertLive();
          if (followUpdate) {
            followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
            if (followEv?.consumed) { verdict = 'accepted'; break; }
          } else if (!midTurn && (session.turn_end_seq || 0) !== attemptEndSeq) {
            verdict = 'accepted';
            break;
          }
          verdict = await adapter.submitCheck(session, this.pane(name, false, 0, physical.target), baseline, text, { midTurn });
          if (followUpdate ? verdict === 'dropped' : (verdict === 'accepted' || transferResult())) break;
          if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, Math.min(this.submitVerifyPollMs ?? 100, Math.max(0, deadline - Date.now()))));
        } while (Date.now() < deadline);
        if (followUpdate && !followEv?.consumed) {
          followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
        }
        const accepted = followUpdate ? Boolean(followEv?.consumed) : (verdict === 'accepted' || verdict === 'inconclusive');
        const proven = !transferResult() && accepted && Boolean(submitId) && (followUpdate ? true : await adapter.submitEvidence?.(session, baseline, text) === true);
        const result = await this.withSessionLock(name, async () => {
          if (transferResult()) return settle(transferResult());
          assertLive();
          if (this.legacySubmitClaims.get(name) !== claim) throw Object.assign(new Error('submission claim ended'), { status: 409 });
          assertAttempt();
          if (followUpdate) {
            if (followEv?.consumed) {
              return settle(null, null, { followEvidence: followEv, intent, removeIntent });
            }
            if (verdict === 'dropped') {
              if (attempt < (this.submitMaxRetries ?? 2)) {
                if (this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
                await stageWrite(true);
                return null;
              }
              this.pendingPastes.delete(name);
              this.pendingPasteMeta.delete(name);
              return settle(null, null, { followDropped: true, intent, removeIntent });
            }
            if (verdict === 'pending-enter' && attempt < (this.submitMaxRetries ?? 2)) {
              if (intent) {
                intent.state = 'pending_enter';
                this.pendingPastes.set(name, text);
                await this.persistSessions();
              }
              if (this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
              await stageWrite(false);
              return null;
            }
            this.pendingPastes.delete(name);
            this.pendingPasteMeta.delete(name);
            return settle(null, null, { intent, removeIntent });
          }
          if (accepted) return settle(await finishAccepted(baseline.transcriptSize ?? 0, proven));
          if (allowStarting && stamp() !== takeoverStamp) throw Object.assign(new Error('someone typed during startup'), { status: 409 });
          if (intent && verdict === 'pending-enter') {
            intent.state = 'pending_enter';
            this.pendingPastes.set(name, text);
            await this.persistSessions();
          }
          if (attempt < (this.submitMaxRetries ?? 2)) {
            if (!allowStarting && this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
            try {
              if (verdict === 'pending-enter' || verdict === 'dropped') await stageWrite(verdict === 'dropped');
            } catch (error) {
              // The turn can start just after a 'dropped' verdict. Nothing was re-pasted, so
              // check the first paste again rather than leave it looking unsent.
              if (verdict !== 'dropped' || error.reason !== 'not_ready' || error.detail !== 'working') throw error;
            }
            return null;
          }
          if (allowStarting && verdict === 'pending-enter') this.pendingPastes.set(name, text);
          if (verdict !== 'pending-enter') {
            this.pendingPastes.delete(name);
            this.pendingPasteMeta.delete(name);
          }
          if (intent && verdict === 'dropped') {
            removeIntent();
            await this.persistSessions();
          }
          throw Object.assign(new Error('session did not accept submitted message'), { status: 503 });
        });
        if (result) return result;
      }
    } catch (error) {
      if (!claimed || this.legacySubmitClaims.get(name) !== claim) {
        if (transferResult()) return transferResult();
        throw error;
      }
      return this.withSessionLock(name, () => transferResult() ? settle(transferResult()) : settle(null, error));
    } finally {
      if (claimed) releaseClaim();
    }
  }
}
module.exports = { SubmitMethods };

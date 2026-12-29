'use strict';
const { adapters, defaultAccount, isSafeEffort } = require('./adapters');
const { sanitizeIsoTimestamp, sanitizeHookTiming, isTimingConsistent } = require('../hook-timing');
const leadInput = require('../lead-input');
const { verifierReportBinding } = require('../verifier-report-lookup');
const { isTurnSuppressed, hasActiveManagedState, correlateGenuineHook, invalidateManagedTurn } = require('../managed-turns');
const { limitedUntil } = require('../limits');
const { isSessionEnrolled } = require('../lead-terminal');
const connectors = require('../../../connectors');
const path = require('node:path');
const crypto = require('node:crypto');
const { SpoolMethods } = require('./spool');

class HooksMethods {

  async hook(session, event, { spooled = false, receivedAt = null, receiptSource = null, deliveryId = null, spooledAt = null, rawFile = null, lockHeld = false, connectorCursor = null, stoppedReconcile = false, stableIdleTurnId = null } = {}) {
    const current = this.managed(session);
    if (current.transport === 'native') return { ignored: true };
    const adapter = adapters[current.cli];
    const rawOrigin = event?.origin;
    const stampedOrigin = rawOrigin && typeof rawOrigin.account === 'string' && rawOrigin.account && Number.isInteger(rawOrigin.generation) && rawOrigin.generation >= 1 ? { account: rawOrigin.account, generation: rawOrigin.generation } : null;
    let hookTiming = null;
    try {
      const canonicalReceivedAt = sanitizeIsoTimestamp(receivedAt);
      const validSource = spooled ? (receiptSource === 'raw-spool' ? 'raw-spool' : null) : (receiptSource === 'direct' ? 'direct' : null);
      if (!adapter?.turnPoller && canonicalReceivedAt && validSource && event?.hook_timing && typeof event.hook_timing === 'object' && !Array.isArray(event.hook_timing)) {
        const candidate = sanitizeHookTiming(event.hook_timing, {
          provider: current.cli,
          machine_received_at: canonicalReceivedAt,
          receipt_source: validSource,
        });
        if (candidate && isTimingConsistent(current.cli, candidate.provider_event, event.type)) {
          hookTiming = candidate;
        }
      }
    } catch {
      hookTiming = null;
    }
    if (hookTiming) {
      try {
        this.traceLogger.log('receipt', {
          session,
          ...(deliveryId ? { delivery_id: deliveryId } : {}),
          hook_timing: hookTiming,
        });
      } catch { /* diagnostics must never disrupt hook handling */ }
    }
    const runHook = async (initializeObservation = null) => {
      const current = this.managed(session);
      const adapter = adapters[current.cli];
      if (initializeObservation && !leadInput.initializeBindingMatches(current, initializeObservation.stage)) return { deferred: true };
      const rawBridge = spooled && receiptSource === 'raw-spool';
      const hasLaunchStamp = typeof event.session_instance === 'string';
      const matchesLaunch = hasLaunchStamp && event.session_instance === current.session_instance;
      const verifiedBridgeLaunch = matchesLaunch && (rawBridge || receiptSource === 'direct');
      const currentGeneration = current.pane_generation || 1;
      const matchesCurrentPane = stampedOrigin?.account === (current.account || defaultAccount(current.cli))
        && stampedOrigin?.generation === currentGeneration;
      const verifiedRawLaunch = rawBridge && matchesLaunch && matchesCurrentPane;
      const isTerminalHook = ['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type);
      const verifierBinding = event.type === 'turn-ended' && current.hook_transport !== 'structured-stop'
        && adapter?.originalTurnObservation && adapter.readOriginalTurn && verifierReportBinding(current);
      if (verifierBinding) {
        return this.admitVerifierReportStop(current, adapter, verifierBinding, event, {
          receivedAt, receiptSource, deliveryId, spooledAt, rawFile,
        });
      }
      if (rawBridge && hasLaunchStamp && !matchesLaunch) return { ignored: true };
      if (isTerminalHook && isTurnSuppressed(current, event)) {
        return { ignored: true };
      }
      const publish = async forwarded => {
        if (spooled) return { ok: true, event: forwarded };
        if (event.type === 'internal_agent' || this.emitEvent === SpoolMethods.prototype.emitEvent) {
          await this.spool('events', forwarded);
          return { ok: true, drainEvents: true, waitDrain: event.type !== 'internal_agent' };
        }
        return { ok: true, emit: forwarded };
      };
      const forwardSourcePaneTurn = async (sourcePane) => {
        const sourceView = {
          name: current.name,
          role: current.role,
          cli: current.cli,
          thread_id: current.thread_id,
          account: sourcePane.account,
          account_dir: sourcePane.account_dir,
          codex_thread_id: sourcePane.codex_thread_id,
          source_transcript: sourcePane.source_transcript,
          usage_offset: sourcePane.usage_offset || 0,
          pane_baseline: sourcePane.pane_baseline,
          model: sourcePane.model,
          command: sourcePane.command,
          effort: sourcePane.effort,
          pane_generation: sourcePane.generation,
        };
        const result = await adapter.onTurnEnded(sourceView, event);
        if (result.ignored) return { ignored: true };
        sourcePane.usage_offset = sourceView.usage_offset || 0;
        let ev = { ...event };
        if (result.model_evidence) {
          ev = {
            ...ev,
            model_evidence: {
              ...result.model_evidence,
              account: sourcePane.account,
              generation: sourcePane.generation,
              ...(isSafeEffort(sourcePane.effort) ? { launch_effort: sourcePane.effort } : {}),
            },
          };
        }
        if (result.reading) {
          const { reached, ...reading } = result.reading;
          reading.account = sourcePane.account;
          if (reached) reading.limited_until = limitedUntil(reading);
          ev = { ...ev, reading };
        }
        const { session: _s, thread_id: _t, delivery_id: _d, hook_timing: _h, origin: _o, ...rest } = ev;
        const forwarded = { ...rest, session, thread_id: current.thread_id, prepared: true, pane_generation: sourcePane.generation, ...(hookTiming ? { hook_timing: hookTiming } : {}) };
        await this.persistSessions();
        return publish(forwarded);
      };
      if (current.status === 'switching') {
        if (current.role === 'lead' && typeof adapter?.onTurnEnded === 'function' && event.type === 'turn-ended' && stampedOrigin) {
          const runningSw = Object.values(current.switches || {}).find(sw => sw?.state === 'running');
          if (runningSw?.source_pane && stampedOrigin.account === runningSw.source_pane.account && stampedOrigin.generation === runningSw.source_pane.generation) {
            return forwardSourcePaneTurn(runningSw.source_pane);
          }
        }
        return { ignored: true };
      }
      if (current.role === 'lead' && typeof adapter?.onTurnEnded === 'function' && event.type === 'turn-ended' && stampedOrigin && current.previous_pane && stampedOrigin.account === current.previous_pane.account && stampedOrigin.generation === current.previous_pane.generation) {
        return forwardSourcePaneTurn(current.previous_pane);
      }
      // An invalid current or future origin cannot advance the completion sequence.
      // Historical pane evidence still follows the existing report path.
      if (verifiedBridgeLaunch && isTerminalHook && stampedOrigin && stampedOrigin.generation >= currentGeneration
        && !matchesCurrentPane) return { ignored: true };
      if (event.type === 'internal_agent') {
        const payload = adapter.internalAgentHook?.(event.payload);
        if (!payload) return { ignored: true };
        event = { type: 'internal_agent', payload };
      }
      if (current.compacting) {
        if (['turn-ended', 'prompt'].includes(event.type)) return { ignored: true };
        if (['turn-failed', 'limit-hit'].includes(event.type)) {
          const live = this.liveTmux();
          let busy = current.status !== 'stopped' && (!live || live.has(session));
          if (busy) { try { busy = !adapter.compactReady(current, this.pane(session)); } catch { busy = true; } }
          if (busy) {
            current.compacting.cancelling = true; current.compacting.error = event.error || 'compaction failed';
            await this.persistSessions(); this.clearCompactionInput(session); if (!this.recoveringCompactions) this.watchCompaction(session);
            return { ignored: true };
          }
          this.stopCompactionWatcher(session); current.compacting = null; current.context_tokens = adapter.contextTokens(current);
          await this.persistSessions();
          const forwarded = { type: 'compact-ended', session, thread_id: current.thread_id, ok: false, error: event.error || 'compaction failed', context_tokens: current.context_tokens, prepared: true };
          return publish(forwarded);
        }
      }
      const enrolled = isSessionEnrolled(current);
      if (event.type === 'prompt' && enrolled) {
        const obs = await this.leadTerminal.onUnscopedPromptNotificationLocked(current, null, adapter);
        return { ignored: true, relayTerminal: Boolean(obs?.relayNeeded) };
      }
      const sourceId = typeof event.source_id === 'string' && event.source_id ? event.source_id : null;
      if (enrolled && isTerminalHook && sourceId) {
        if (current.lead_input.retired_candidates?.[sourceId]) return { ignored: true };
        const preparedReplay = current.lead_input.prepared_completions?.[sourceId];
        if (preparedReplay) return publish(preparedReplay.event);
      }
      if (isTerminalHook && !enrolled && current.idle_backstop) {
        const backstop = current.idle_backstop;
        delete current.idle_backstop;
        if (event.type === 'turn-ended' && backstop.submitted_since && !hasActiveManagedState(current)) {
          // Claude shows "working" while a valid Stop is still being handled, so it proves the earlier turn
          // from its transcript; other CLIs use the working screen.
          let late = false;
          if (typeof adapter.stopIsFromEarlierTurn === 'function') {
            try { late = (await adapter.stopIsFromEarlierTurn(current, event)) === true; } catch {}
          } else {
            let observation = null;
            try { observation = await adapter.observeTerminalState?.(current, this.pane(session)); } catch {}
            late = observation?.run?.active === true;
          }
          if (late) { this.log(`dropped late turn end for ${session}`); return { ignored: true }; }
        }
      }
      if (isTerminalHook && !enrolled) {
        current.turn_end_seq = (current.turn_end_seq || 0) + 1;
      }
      const priorUsageOffset = current.usage_offset;
      if (isTerminalHook && adapter.beforeTurnEvent) event = await adapter.beforeTurnEvent(this, current, event);
      if (isTerminalHook && event.transcript_path) {
        current.source_transcript = event.transcript_path;
        await this.copyTranscript(current, event.transcript_path);
      }
      const turnEndedResult = (event.type === 'turn-ended' && adapter.onTurnEnded)
        ? await adapter.onTurnEnded(current, event)
        : null;
      if (turnEndedResult?.ignored) {
        current.usage_offset = priorUsageOffset;
        return { ignored: true };
      }
      const liPrep = enrolled && isTerminalHook
        ? await leadInput.prepareCompletionForHook(this, current,
          turnEndedResult?.reading ? { ...event, reading: turnEndedResult.reading } : event, adapter, {
            receivedAt, deliveryId, limitedUntil, defaultAccount, stableIdleTurnId, initializeObservation,
            canStageInitialize: !lockHeld && !stoppedReconcile && !initializeObservation,
            // The second pass holds both locks. Reconcile a verified offline
            // launch here so its original spool file owns the completion.
            stoppedReconcile: lockHeld || stoppedReconcile || Boolean(verifiedRawLaunch && initializeObservation),
          })
        : null;
      if (liPrep?.ignored) {
        current.usage_offset = priorUsageOffset;
        return { ignored: true };
      }
      if (liPrep?.deferred) {
        current.usage_offset = priorUsageOffset;
        if (liPrep.initializeStage) {
          if (!event.source_id) event = { ...event, source_id: liPrep.sourceId };
          return { initializeStage: liPrep.initializeStage };
        }
        return { deferred: true };
      }
      if (liPrep?.replay) {
        current.usage_offset = priorUsageOffset;
        return publish(liPrep.event);
      }
      const turnEndSeq = isTerminalHook ? (enrolled ? (current.turn_end_seq = (current.turn_end_seq || 0) + 1) : current.turn_end_seq) : null;
      if (!isTerminalHook && adapter.beforeTurnEvent) event = await adapter.beforeTurnEvent(this, current, event);
      if (!isTerminalHook && event.transcript_path) { current.source_transcript = event.transcript_path; await this.copyTranscript(current, event.transcript_path); }
      let eventGeneration = null;
      let matchedGeneration = null;
      const compTurnId = liPrep?.compTurnId || null;
      const activeTurnId = current.lead_input?.active_turn_id || null;
      const isDelayedPredecessor = Boolean(
        enrolled &&
        ((activeTurnId && compTurnId && compTurnId !== activeTurnId) ||
         (liPrep?.matchedReceipts?.length === 0 && activeTurnId) ||
         (stampedOrigin && stampedOrigin.generation !== (current.pane_generation || 1)))
      );
      if (event.type === 'turn-ended') {
        const result = turnEndedResult || {};
        if (hasActiveManagedState(current)) matchedGeneration = await correlateGenuineHook(this, current, event, adapter, { skipInvalidateOnMismatch: isDelayedPredecessor });
        if (connectors.manifest(current.cli)?.capabilities.steps) {
          await this.readSteps(current, enrolled ? { spoolOnly: true, flush: true, deferPersist: true } : { spoolOnly: true, flush: true });
          // The hub closes any still-running steps at the turn boundary.
          current.steps_state = { open: {}, yielded: null };
        }
        if (Number.isInteger(result.context_tokens) && result.context_tokens > 0) { current.context_tokens = result.context_tokens; event = { ...event, context_tokens: result.context_tokens }; }
        let provenOrigin = false, evidenceAccount = null, evidenceGeneration = null;
        if (stampedOrigin) {
          provenOrigin = true; evidenceAccount = stampedOrigin.account; evidenceGeneration = stampedOrigin.generation;
        } else if (!spooled) {
          provenOrigin = true; evidenceAccount = current.account || defaultAccount(current.cli); evidenceGeneration = current.pane_generation || 1;
        } else {
          const root = adapter.usual ? path.resolve(current.account_dir || adapter.usual()) : (current.account_dir ? path.resolve(current.account_dir) : '');
          const transcript = event.transcript_path || current.source_transcript;
          const matchingRollout = !!(root && transcript && !path.relative(root, path.resolve(transcript)).startsWith('..'));
          const paneStartMs = Number.isFinite(current.pane_started_ms) ? current.pane_started_ms : Date.parse(current.relaunched_at || current.created_at || '');
          const eventMs = sanitizeIsoTimestamp(event.hook_timing?.bridge_started_at) ? Date.parse(event.hook_timing.bridge_started_at) : (Number.isFinite(spooledAt) ? spooledAt : NaN);
          const gen = current.pane_generation || 1;
          if (matchingRollout && ((gen === 1 && !current.relaunched_at) || (Number.isFinite(paneStartMs) && Number.isFinite(eventMs) && eventMs >= paneStartMs))) {
            provenOrigin = true; evidenceAccount = current.account || defaultAccount(current.cli); evidenceGeneration = gen;
          }
        }
        eventGeneration = stampedOrigin ? stampedOrigin.generation : (provenOrigin ? evidenceGeneration : (current.pane_generation || 1));
        if (result.model_evidence && provenOrigin) {
          const isCurrentPane = evidenceAccount === (current.account || defaultAccount(current.cli)) && evidenceGeneration === (current.pane_generation || 1);
          const launchEffort = isCurrentPane
            ? current.effort
            : (current.previous_pane && evidenceAccount === current.previous_pane.account && evidenceGeneration === current.previous_pane.generation
              ? current.previous_pane.effort
              : null);
          event = {
            ...event,
            model_evidence: {
              ...result.model_evidence,
              account: evidenceAccount,
              generation: evidenceGeneration,
              ...(isSafeEffort(launchEffort) ? { launch_effort: launchEffort } : {}),
            },
          };
          if (isSafeEffort(result.model_evidence.source_effort) && isCurrentPane) {
            current.source_effort = result.model_evidence.source_effort;
          }
        }
        if (result.submission && result.submission.id && (result.submission.state === 'done' || result.submission.state === 'aborted')) {
          if (current.accepted_submits?.[result.submission.id]) {
            current.accepted_submits[result.submission.id].state = result.submission.state;
            current.accepted_submits[result.submission.id].accepted = true;
          }
          if (current.protected_submit?.id === result.submission.id) current.protected_submit.state = result.submission.state;
          if (current.protected_submits) delete current.protected_submits[result.submission.id];
          event = { ...event, submission: { id: result.submission.id, state: result.submission.state } };
        }
        if (current.codex_thread_id && current.source_transcript && current.protected_submits) {
          for (const [pendingId, boundary] of Object.entries(current.protected_submits)) {
            if (!boundary || (!boundary.unbound && boundary.thread_id && boundary.transcript_path)) continue;
            boundary.unbound = false;
            boundary.thread_id = current.codex_thread_id;
            boundary.transcript_path = current.source_transcript;
            if (!Number.isInteger(boundary.offset)) boundary.offset = 0;
            if (current.protected_submit?.id === pendingId && current.protected_submit.created_at) boundary.created_at = current.protected_submit.created_at;
          }
        }
        if (current.protected_submits && typeof adapter?.submissionOutcome === 'function') {
          for (const [pendingId, boundary] of Object.entries(current.protected_submits)) {
            if (pendingId === result.submission?.id) continue;
            const outcome = await adapter.submissionOutcome({ ...current, protected_submit: boundary });
            if (outcome && outcome.id === pendingId && (outcome.state === 'done' || outcome.state === 'aborted')) {
              if (current.accepted_submits?.[pendingId]) current.accepted_submits[pendingId].state = outcome.state;
              if (current.protected_submit?.id === pendingId) current.protected_submit.state = outcome.state;
              delete current.protected_submits[pendingId];
            }
          }
        }
        if (result.reading) {
          const { reached, ...reading } = result.reading;
          const isCurrentPane = !stampedOrigin || (stampedOrigin.account === (current.account || defaultAccount(current.cli)) && stampedOrigin.generation === (current.pane_generation || 1));
          reading.account = stampedOrigin ? stampedOrigin.account : (current.account || defaultAccount(current.cli));
          if (reached) reading.limited_until = limitedUntil(reading);
          if (isCurrentPane && !isDelayedPredecessor && (!spooled || provenOrigin)) current.last_reading = reading;
          event = { ...event, reading };
        }
      }
      if (['turn-failed', 'limit-hit'].includes(event.type) && !isDelayedPredecessor) invalidateManagedTurn(current, event.type);
      if (['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)) {
        if (!enrolled) {
          current.forwarded_turn_end_seq = turnEndSeq;
          if (current.restart_submit?.turn_end_seq === null) current.restart_submit.turn_end_seq = turnEndSeq;
          await this.settleFollowUpdatesOnTurnEnd(current, event, turnEndedResult);
          this.idleSince?.delete(session);
          if (!leadInput.isFollowUpdateFenced(current)) current.turn_active = false;
          await this.persistSessions();
        }
      }
      if (event.type === 'usage-source') {
        const reading = connectors.manifest(current.cli).capabilities.usageEvents ? adapter.usageFrom(event.payload) : null;
        if (!reading) return { ignored: true };
        reading.account = current.account || defaultAccount(current.cli);
        current.last_reading = reading; await this.persistSessions();
        event = { type: 'usage', reading };
      }
      if (event.type === 'limit-hit' && !enrolled) event = { ...event, limited_until: limitedUntil(current.last_reading) };
      if (event.type === 'prompt' && event.notification_type !== 'permission_prompt') return { ignored: true };
      const { session: ignoredSession, thread_id: ignoredThread, delivery_id: ignoredDelivery, hook_timing: ignoredHookTiming, origin: ignoredOrigin, legacy_prompt_id: ignoredLegacyPromptId, session_instance: ignoredInstance, ...rest } = event;
      // An offline bridge preserves the launch only when it proved the original pane.
      // Prepared event replays retain their original identity.
      const completionLaunch = (!spooled || verifiedRawLaunch) && event.type === 'turn-ended' && current.session_instance
        && eventGeneration === current.pane_generation ? { session_instance: current.session_instance } : {};
      const forwarded = { ...rest, ...completionLaunch, session, thread_id: current.thread_id, prepared: true, ...(hookTiming ? { hook_timing: hookTiming } : {}), ...(turnEndSeq !== null ? { turn_end_seq: turnEndSeq } : {}), ...(eventGeneration !== null ? { pane_generation: eventGeneration } : {}), ...(matchedGeneration ? { generation: matchedGeneration } : {}), ...(liPrep?.extra || {}) };
      let relayTerminal = false;
      let cursorCommitted = false;
      if (liPrep?.commitPrepared) {
        liPrep.commitPrepared(forwarded, {
          applyExtra: () => {
            current.forwarded_turn_end_seq = turnEndSeq;
            if (current.restart_submit?.turn_end_seq === null) current.restart_submit.turn_end_seq = turnEndSeq;
            if (connectorCursor && typeof connectorCursor === 'object') {
              if (connectorCursor.kimi_last_turn !== undefined && (current.kimi_last_turn === undefined || current.kimi_last_turn < connectorCursor.kimi_last_turn)) {
                current.kimi_last_turn = connectorCursor.kimi_last_turn;
              }
              if (Number.isInteger(connectorCursor.kimi_offset) && (current.kimi_offset || 0) < connectorCursor.kimi_offset) {
                current.kimi_offset = connectorCursor.kimi_offset;
              }
              if (connectorCursor.kimi_log_id) {
                current.kimi_log_id = connectorCursor.kimi_log_id;
              }
              cursorCommitted = true;
            }
            const stillHasActiveTurn = Boolean(
              current.lead_input?.active_turn_id ||
              Object.values(current.lead_input?.receipts || {}).some(r => r && r.disposition === 'accepted' && r.turn_state !== 'ended')
            );
            if (!stillHasActiveTurn) {
              this.idleSince?.delete(session);
              current.turn_active = false;
            }
          },
        });
        // A permission prompt that a model picker covers is a second tracked prompt with its own hold.
        for (const activePrompt of [current.lead_terminal?.active_prompt, current.lead_terminal?.held_prompt]) {
          if (!activePrompt) continue;
          const clearRes = await this.leadTerminal.clearPromptIfOwnedLocked(current, {
            prompt_id: activePrompt.id,
            pane_generation: forwarded.pane_generation ?? activePrompt.pane_generation,
            turn_id: forwarded.receipt_turn_id ?? null,
            epoch: activePrompt.epoch,
            reason: event.type,
          });
          if (clearRes?.relayNeeded) relayTerminal = true;
        }
        await this.persistSessions();
      }
      if (event.type === 'prompt') {
        if (!enrolled && !current.prompt_open && leadInput.isLeadInputEligible(current, this.manifestFor(current.cli), adapter)) {
          const li = leadInput.ensureLeadInputState(current);
          li.legacy_prompt_id = crypto.randomUUID();
          li.legacy_prompt_generation = forwarded.pane_generation ?? null;
          const previous = Date.parse(li.legacy_prompt_observed_at || '');
          li.legacy_prompt_observed_at = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0)).toISOString();
        }
        if (!enrolled && current.lead_input?.legacy_prompt_id) {
          forwarded.legacy_prompt_id = current.lead_input.legacy_prompt_id;
          if (current.lead_input.legacy_prompt_observed_at) forwarded.observed_at = current.lead_input.legacy_prompt_observed_at;
        }
        current.prompt_open = true;
        if (!enrolled) leadInput.markLegacyPromptObserved(current);
        await this.persistSessions();
      }
      const pub = await publish(forwarded);
      if (relayTerminal) pub.relayTerminal = true;
      if (cursorCommitted) pub.cursorCommitted = true;
      return pub;
    };
    const withHook = observation => this.withHookLock(session, () => runHook(observation));
    let outcome = lockHeld ? await runHook() : await withHook();
    if (outcome.initializeStage) {
      // The validated hook has bound its provider and saved the candidate.
      // Read the bound receipt without holding either terminal mutation lock.
      const observation = await leadInput.observeInitializeReceipt(outcome.initializeStage);
      outcome = await this.withSessionLock(session, () => withHook(observation));
    }
    if (outcome.relayTerminal) this.leadTerminal.scheduleRelay(session);
    if (outcome.drainEvents && !lockHeld) {
      if (outcome.waitDrain) await this.drainSpool('events');
      else this.drainSpool('events').catch(error => this.log(error));
    } else if (outcome.drainEvents && lockHeld) {
      setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    } else if (outcome.emit && !lockHeld) {
      await this.emitEvent(outcome.emit);
    } else if (outcome.emit && lockHeld) {
      await this.spool('events', outcome.emit);
      setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    }
    if (outcome.drainEvents || outcome.emit) return { ok: true, ...(outcome.deferred ? { deferred: true } : {}), ...(outcome.cursorCommitted ? { cursorCommitted: true } : {}) };
    return outcome;
  }
}
module.exports = { HooksMethods };

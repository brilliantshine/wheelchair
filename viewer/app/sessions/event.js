'use strict';
// Run the steps for one agent event
module.exports = { event };
const { appError } = require('../state.js');
const { watchPolicy } = require('./message-watch');
const leadInput = require('../lead-input.js');
const { session } = require('./session-lookup');
const { isDeepStrictEqual } = require('node:util');
const { held, isValidGeneration, needsRestartEndEvidence } = require('./delivery-gates');
const { wakeOrdinary } = require('./delivery-wakes');
const { deliver } = require('./deliver');
const succession = require('../succession.js');
const { activityEvent, endTurn } = require('./turns');
const { hasUntrackedStartupTurn, matchesStartupCompletion, markIdleIfFresh } = require('./readiness');
const usage = require('../usage.js');
const leadRecovery = require('../lead-recovery.js');
const { splitProvider, validPool } = require('./quota-pools');
const { poolForModel, PHYSICAL_PROVIDER } = require('../../../connectors/agy/selection.js');
const { enqueue } = require('./queue');
const { CARRY_ON, rollbackOrdinarySwitch, requestSwitch } = require('./switching');
const crypto = require('node:crypto');
const quotaPending = require('../quota-pending.js');
const connectors = require('../../../connectors');
const { chooseSwitch } = require('../balancer.js');
const { sessionProject } = require('./start-request');
const quiet = require('../quiet.js');
const { dropUnpinnedRefusalFollowUps, isPinnedQueueEntry, isRealQueuedInput, REFUSAL_RECOVERY_SOURCE, refusalFollowUpText, EMPTY_TURN_RECOVERY_SOURCE, emptyTurnFollowUpText } = require('./follow-up-prompts');
const { resolveLeadRecipient, currentLiveLead } = require('../lead-recipient.js');
const planning = require('../planning.js');
const followThrough = require('../follow-through.js');
const { applyProjectTools } = require('./tool-status');
const { launchDiffers } = require('./event-turns');
const { deliverReport } = require('./reports');
const { addCard } = require('../cards.js');
const settingsStore = require('../settings.js');
const { emitAppliedTrace } = require('./applied-trace');
const { nowIso } = require('../../../machine/lib/hook-timing.js');
const { requestCompact } = require('./event-finish');


async function event(hub, payload, receivedAt = new Date().toISOString(), { recovered = false, deliver: shouldDeliver = true, deferDelivery = false, thread: loadedThread = null, skipDefer = false, skipFollowBoundary = false, receiptResult = false, receiptSubmitId = null, settlingEntryId = null, settlingEntrySource = null, skipRecoveryStage = false, authenticateMachine = null } = {}) {
  const thread = loadedThread || await hub.thread(payload.thread_id);
  const requiresRecoveryAuthority = authenticateMachine && (payload.report_lookup !== undefined || payload.type === 'verifier-report-unresolved'
    || thread.comparison_rounds?.some(round => round.slots?.some(slot => slot._recovery?.state === 'pending' && slot._recovery.child.name === payload.session)));
  if (requiresRecoveryAuthority) {
    const machine = await authenticateMachine();
    if (!machine || machine !== thread.machine) throw appError(403, 'comparison machine authority required');
  }
  thread.delivered_ids ||= [];
  if (payload.type === 'message-start-verdict') {
    if (!authenticateMachine || await authenticateMachine() !== thread.machine) throw appError(403, 'message-start machine authority required');
    const owner = (thread.sessions || []).find(item => item.name === payload.session);
    if (owner) {
      const policy = watchPolicy(hub);
      if (await policy.settle(thread, owner, payload, { event: true }) && owner._message_start?.ack_pending) {
        await policy.acknowledge(thread, owner);
      }
    }
    return { ok: true };
  }
  if (payload.delivery_id && thread.delivered_ids.includes(payload.delivery_id)) {
    const isPromptEvent = (payload.type === 'prompt' && payload.notification_type === 'permission_prompt')
      || payload.type === 'prompt-cleared'
      || payload.type === 'permission-cleared';
    if (isPromptEvent) {
      const existingTarget = (thread.sessions || []).find((s) => s.name === payload.session);
      const { result, changed } = leadInput.resolveDuplicatePromptEvent(thread, existingTarget, payload);
      if (changed) await hub.save(thread);
      return result;
    }
    return { ok: true, duplicate: true };
  }
  const target = session(thread, payload.session);
  // Startup notifications can outlive a confirmed stop in the machine spool.
  if (payload.type === 'ready' && target.live === false && ['ended', 'stopped'].includes(target.status)
      && !target.restart_hold && !target.switching) return { ok: true, ignored: 'session ended' };
  if (payload.native_outcome && (target.transport !== 'native' || target.session_instance !== payload.session_instance
      || target.pane_generation !== payload.pane_generation || target.account !== payload.account)) {
    // A replacement can finish before the launch response. Keep its event
    // in the durable machine spool until we can check the admitted identity.
    if (!skipRecoveryStage && requiresRecoveryAuthority && target.comparison_report && !target.launch_confirmed
        && thread.comparison_rounds?.some(r => r.slots.some(slot => slot._recovery?.state === 'pending'
          && slot._recovery.child.name === target.name && slot._recovery.child.attempt_id === target.attempt_id)))
      throw appError(503, 'waiting for native verifier launch receipt');
    // A role can finish while the caller still has only a start reservation.
    // Retry delivery after admission, when the exact instance can be checked.
    if (!target.launch_confirmed && !target.session_instance && payload.account === target.account
        && (target.status === 'starting' || target.unanswered_start?.body?.name === target.name))
      throw appError(503, 'waiting for native launch receipt');
    return { ok: true, ignored: 'stale native launch' };
  }
  if (target.transport === 'native' && target.role === 'verifier' && target.comparison_report
      && payload.native_outcome === 'completed'
      && (!target._native_verifier_turn || payload.receipt_turn_id !== target._native_verifier_turn))
    return { ok: true, ignored: 'stale native verifier turn' };
  if (!skipRecoveryStage && target.comparison_report) {
    const slot = thread.comparison_rounds?.find(r => r.id === target.comparison_report.round_id)?.slots?.find(s => s.slot === target.comparison_report.slot);
    const entry = [slot?._recovery, ...(slot?._recovery_history || [])].find(r => r?.child.name === target.name && r.child.attempt_id === target.attempt_id);
    if (entry && entry.state !== 'started') {
      if (entry.state === 'pending' && (payload.type === 'turn-ended' || payload.type === 'verifier-report-unresolved')) {
        const binding = require('../comparison-results.js').binding(thread, target);
        if (payload.type === 'verifier-report-unresolved' && (!isDeepStrictEqual(payload.binding, binding) || !payload.report_lookup?.event_id || payload.delivery_id === payload.report_lookup.event_id)) return { ok: true, ignored: 'invalid recovery event' };
        if (payload.type === 'turn-ended' && payload.report_lookup && payload.report_lookup.event_id !== payload.delivery_id) return { ok: true, ignored: 'invalid recovery event' };
        const other = entry.completion || entry.unresolved;
        if (other?.session_instance && payload.session_instance && other.session_instance !== payload.session_instance) return { ok: true, ignored: 'invalid recovery instance' };
        require('../comparison-replacement.js').stage(thread, { binding, machine: thread.machine, kind: payload.type === 'turn-ended' ? 'completion' : 'unresolved', event: payload });
        await hub.save(thread);
      }
      return { ok: true, ignored: 'recovery launch not admitted' };
    }
  }
  if (payload.type === 'verifier-report-unresolved') {
    if (!require('../report-lookup.js').eligible(target, payload)) return { ok: true, ignored: 'ineligible' };
    try { require('../report-lookup.js').admit(thread, target, payload, true); } catch { return { ok: true, ignored: 'invalid' }; }
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  const reservedReport = (thread._report_lookup_work || []).find(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  if (reservedReport && ['turn-ended', 'turn_ended', 'turn ended'].includes(payload.type)
      && require('../report-lookup.js').eligible(target, payload)
      && payload.delivery_id !== reservedReport.event_id) return { ok: true, ignored: 'reserved report identity' };
  // After a confirmed Archive a late callback is evidence only: terminal turn/step/context evidence is
  // kept, but no ready event, delivery or follow-up work comes of it.
  if (require('../archive-confirmed.js').closed(thread)) {
    if (['ready', 'switch-failed'].includes(payload.type)) {
      if (payload.delivery_id) { thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500); await hub.save(thread); }
      return { ok: true, ignored: 'archived' };
    }
    shouldDeliver = false;
    const archivedId = payload.submission?.id || payload.submit_id;
    const archivedEntry = (thread._archived_queue || []).find(item => item.submit_id === archivedId && item.session === target.name);
    const admission = archivedEntry?._typing_admission;
    const typingReceipt = admission && !archivedEntry.terminal_transferred
      ? await require('../typing-transfers.js').queryAttempt(hub, admission) : null;
    if (require('../archive-confirmed.js').lateEvidence(thread, payload, typingReceipt)) await hub.save(thread);
  }
  if (payload.type === 'idle' || payload.type === 'idle-blocked') {
    return require('../delivery-checks.js').verdict(hub, thread, target, payload, {
      held,
      end: () => event(hub, {
        type: 'turn-ended', session: payload.session, thread_id: payload.thread_id,
        pane_generation: payload.pane_generation, delivery_id: payload.delivery_id, end_reason: 'idle',
        ...(payload.session_instance !== undefined ? { session_instance: payload.session_instance } : {}),
        ...(Number.isInteger(payload.context_tokens) ? { context_tokens: payload.context_tokens } : {}),
        ...(target.active_submit_id ? { submission: { id: target.active_submit_id, state: 'done' } } : {}),
      }, receivedAt, { thread, deliver: shouldDeliver, deferDelivery }),
      deliver: () => {
        if (!shouldDeliver || !target.queue?.length) return;
        if (deferDelivery) {
          setImmediate(() => {
            if (hub.closed) return;
            wakeOrdinary(hub, thread.id, target.name).catch(() => {});
          });
          return;
        }
        return deliver(hub, thread, target);
      },
    });
  }
  if (await succession.candidateEvent(hub, thread, target, payload)
      || await succession.gatedEvent(hub, thread, target, payload)) return { ok: true };
  const endedRestartIdentity = require('../live-restart.js').isEndedRestartIdentity(thread, target.name);
  if ((target.live || target.restart_hold) && !endedRestartIdentity) target.launch_confirmed = true;
  if (payload.type === 'internal_agent') {
    // Invalid, stale and duplicate evidence is accepted and ignored so delivery never wedges.
    require('../internal-agents.js').ingest(target, payload);
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  if (payload.type === 'step' || payload.type === 'context') {
    await activityEvent(hub, thread, target, payload);
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  const deliveryTargets = new Set();
  const type = payload.type;
  const structured = payload.structured_stop === true;
  recovered ||= structured && payload.recovered === true;
  const turnEnded = ['turn-ended', 'turn_ended', 'turn ended'].includes(type);
  const idleBackstopEnd = turnEnded && payload.end_reason === 'idle';
  const lateIdleEnd = turnEnded && !idleBackstopEnd && target.turn_end_reason === 'idle' && (!target.turn_started_at || Date.parse(target.turn_started_at) <= Date.parse(target.idle_ended_at));
  const hasContextTokens = Number.isInteger(payload.context_tokens);
  const isTurnHook = ['turn-ended', 'turn_ended', 'turn ended', 'turn-failed', 'limit-hit'].includes(type);
  const staleStartupLaunch = target.first_message === true && (target.status === 'starting' || target.roster_ready_pending)
    && typeof target.session_instance === 'string' && typeof payload.session_instance === 'string'
    && payload.session_instance !== target.session_instance;
  // The bridge and its spool can report one completion in either order. Only the
  // first sequence can witness the initial turn before readiness is observed.
  const laterStartupSequence = target.role === 'lead' && !target.ready && target.status === 'starting'
    && turnEnded && Number.isInteger(payload.turn_end_seq) && payload.turn_end_seq > 1
    && typeof target.session_instance === 'string' && payload.session_instance === target.session_instance
    && hasUntrackedStartupTurn(target);
  if (isTurnHook && (staleStartupLaunch || laterStartupSequence)) {
    if (payload.delivery_id) {
      thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      await hub.save(thread);
    }
    return { ok: true };
  }
  const matchesTrackedTurn = leadInput.matchesTrackedTurn(target, payload);
  const matchesHoldTurn = Boolean(
    (target.active_completion_hold
      && payload.receipt_turn_id
      && target.active_completion_hold.turn_id === payload.receipt_turn_id)
    || matchesTrackedTurn,
  );
  const matchesActiveSubmission = Boolean(
    target.active_submit_id
    && payload.submission?.id === target.active_submit_id,
  );
  const startupCompletion = target.live && !endedRestartIdentity && !thread.archived && matchesStartupCompletion(target, payload);
  // Readiness alone is not completion. A roster-recovered turn needs either an
  // exact tracked input or the machine's first completion for the initial prompt.
  if (isTurnHook && target.roster_ready_pending
      && (target.session_instance !== target.roster_ready_pending.session_instance
          || payload.pane_generation !== target.roster_ready_pending.pane_generation
          || !(startupCompletion || matchesHoldTurn || matchesActiveSubmission
            || (structured && isValidGeneration(target.managed_turn_generation)
              && payload.generation === target.managed_turn_generation)))) return { ok: true };
  if (
    isTurnHook
    && !skipDefer
    && leadInput.hasUnresolvedEnrolledReceipt(thread, target)
    && !matchesActiveSubmission
    && !matchesHoldTurn
    && !(succession.gateClosed(target) && (type === 'limit-hit' || payload.limited_until || payload.reading?.limited_until))
  ) {
    leadInput.deferCompletionEvent(thread, payload, receivedAt);
    await hub.save(thread);
    return { ok: true, deferred: true };
  }
  const nativeUsageLimit = type === 'turn-failed' && target.transport === 'native'
    && payload.native_outcome === 'failed' && payload.native_limit === true
    && !payload.native_auth_failed && !payload.native_context_failed;
  if (nativeUsageLimit && (!target.live || endedRestartIdentity || !payload.receipt_turn_id
      || !(matchesHoldTurn || (receiptResult && skipFollowBoundary))
      || (target.active_completion_hold?.turn_id && target.active_completion_hold.turn_id !== payload.receipt_turn_id))) {
    return { ok: true, ignored: 'stale native usage turn' };
  }
  const alreadyAppliedSeq = needsRestartEndEvidence(target) && Number.isInteger(payload.turn_end_seq) && Array.isArray(target.applied_turn_end_seqs) && target.applied_turn_end_seqs.includes(payload.turn_end_seq);
  if ((type === 'ready' || type === 'switch-failed') && ((target.switching && payload.switch_id !== target.switching.id) || (!target.switching && type === 'switch-failed'))) return { ok: true };
  const restartContextReplay = isTurnHook && !matchesTrackedTurn && Number.isInteger(payload.turn_end_seq) && (
    (Number.isInteger(target.restart_context_min_turn_end_seq) && payload.turn_end_seq <= target.restart_context_min_turn_end_seq)
    || alreadyAppliedSeq
  );
  if (restartContextReplay) {
    if (payload.delivery_id) {
      thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    }
    await hub.save(thread);
    return { ok: true };
  }
  if (type === 'ready' && !target.switching && payload.pane_generation != null && target.pane_generation != null && payload.pane_generation < target.pane_generation) return { ok: true };
  if (type === 'ready') {
    if (payload.hook_transport) target.hook_transport = payload.hook_transport;
    else if (payload.pane_generation !== undefined && payload.pane_generation !== target.pane_generation) delete target.hook_transport;
  }
  // The verifier sends only ordinary readings or its explicitly reached bucketless
  // compatibility reading. Do not publish other meters as ordinary placement data.
  if (structured && payload.reading && payload.reading.quota_bucket !== 'ordinary'
    && !(payload.reading.quota_bucket === 'unknown' && payload.reading.reached === true)) {
    payload = { ...payload, reading: undefined };
  }
  if (structured && isValidGeneration(payload.generation) && target.handled_managed_generations?.includes(payload.generation)) {
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true, duplicate: true };
  }
  const staleTurnEndRaw = isTurnHook && !matchesTrackedTurn && Number.isInteger(payload.turn_end_seq) && Number.isInteger(target.min_turn_end_seq) && payload.turn_end_seq <= target.min_turn_end_seq;
  let pendingSwitch;
  if (!structured && ['turn-ended', 'turn-failed', 'limit-hit'].includes(type) && payload.turn_id != null) {
    if (!matchesTrackedTurn && target.last_turn_id != null && payload.turn_id <= target.last_turn_id) return { ok: true, duplicate: true };
    if (target.last_turn_id == null || payload.turn_id > target.last_turn_id) target.last_turn_id = payload.turn_id;
  }
  if (type === 'ready' && payload.pane_generation !== undefined) {
    target.pane_generation = payload.pane_generation;
  } else if (['turn-ended', 'turn_ended', 'turn ended', 'turn-failed', 'limit-hit'].includes(type) && target.pane_generation === undefined && payload.pane_generation !== undefined) {
    target.pane_generation = payload.pane_generation;
  }
  const stalePaneEvent = type !== 'ready' && payload.pane_generation != null && target.pane_generation != null && payload.pane_generation !== target.pane_generation;
  const legacyHold = target.legacy_completion_hold;
  const legacyId = payload.submission?.id || payload.submit_id;
  const legacySeqFloor = Math.max(legacyHold?.start_seq ?? -Infinity, legacyHold?.prior_seq ?? -Infinity, target.min_turn_end_seq ?? -Infinity);
  const legacyCompletion = Boolean(legacyHold && isTurnHook
    && (payload.receipt_turn_id ? legacyId === legacyHold.submit_id : !legacyId || legacyId === legacyHold.submit_id)
    && (!payload.submission?.state || ['done', 'aborted'].includes(payload.submission.state))
    && (!Number.isInteger(payload.turn_end_seq) || payload.turn_end_seq > legacySeqFloor)
    && !stalePaneEvent
    && (legacyHold.pane_generation == null || payload.pane_generation == null || payload.pane_generation === legacyHold.pane_generation)
    && !target.active_completion_hold && !target.active_turns);
  let delayedOlderTurn = Boolean(legacyHold && isTurnHook && !legacyCompletion);
  let endedActiveSubmission = false;
  if (target.active_submit_id) {
    const legacyActive = legacyHold?.submit_id === target.active_submit_id;
    const ownsStructuredSubmission = !structured || (
      payload.owns_turn !== false && !stalePaneEvent
      && (!payload.account || !target.account || payload.account === target.account)
      && (!isValidGeneration(payload.generation) || !isValidGeneration(target.managed_turn_generation)
        || payload.generation === target.managed_turn_generation)
    );
    const terminalSubmission = matchesActiveSubmission && ['done', 'aborted'].includes(payload.submission.state);
    if ((legacyActive ? legacyCompletion : terminalSubmission) && ownsStructuredSubmission) {
      delete target.active_submit_id;
      endedActiveSubmission = true;
    } else if (isTurnHook) {
      delayedOlderTurn = true;
    }
  }
  if (
    target.active_completion_hold
    && payload.receipt_turn_id
    && target.active_completion_hold.turn_id
    && payload.receipt_turn_id !== target.active_completion_hold.turn_id
    && isTurnHook
  ) {
    delayedOlderTurn = true;
  }
  let readingsPromise = null;
  const loadReadings = () => (readingsPromise ||= usage.readings(hub));
  const observedAtForLimit = leadInput.eventObservedAt(payload);
  const hasObservedAccountLimit = Boolean(
    (payload.reading || type === 'limit-hit')
    && observedAtForLimit
    && Number.isFinite(Date.parse(observedAtForLimit))
    && (payload.reading?.account || target.account),
  );
  const staleTurnEnd = endedActiveSubmission ? false : staleTurnEndRaw;
  const mismatchedReadingAccount = Boolean((payload.reading?.account || (structured && payload.account)) && target.account && (payload.reading?.account || payload.account) !== target.account);
  const effectiveStaleTurnEnd = staleTurnEnd || delayedOlderTurn || (structured && (payload.owns_turn === false || stalePaneEvent || mismatchedReadingAccount || (isValidGeneration(payload.generation) && isValidGeneration(target.managed_turn_generation) && payload.generation !== target.managed_turn_generation))) || (leadRecovery.isProtectedLead(target) && stalePaneEvent);
  let reportWork;
  const existingReportWork = (thread._report_lookup_work || []).some(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  const lookupRequested = payload.report_lookup !== undefined || existingReportWork || !(payload['last-assistant-message'] || payload.payload?.last_assistant_message);
  if (turnEnded && !effectiveStaleTurnEnd && !stalePaneEvent && !lateIdleEnd && !payload.interrupted && lookupRequested && require('../report-lookup.js').eligible(target, payload)) {
    try { reportWork = require('../report-lookup.js').admit(thread, target, payload); } catch { return { ok: true, ignored: 'invalid report identity' }; }
    if (!reportWork) return { ok: true, ignored: 'reserved report identity' };
  }
  if (isTurnHook && !effectiveStaleTurnEnd && !lateIdleEnd) {
    delete target.roster_ready_pending;
    if (startupCompletion && !target.ready) {
      target.roster_startup_completion = { session_instance: target.session_instance, pane_generation: target.pane_generation };
    }
  }
  const resumeGuard = structured && (recovered || payload.guarded === true)
    && isValidGeneration(payload.generation) && isValidGeneration(payload.delivery_id);
  if (structured && !effectiveStaleTurnEnd) target.hook_transport = 'structured-stop';
  if (structured && payload.submission?.id && ['done', 'aborted'].includes(payload.submission.state)) {
    const accepted = target.applied_structured_submit_ids || [];
    target.applied_structured_submit_ids = [...accepted.filter(id => id !== payload.submission.id), payload.submission.id].slice(-50);
  }
  const unstampedPostSwitch = Boolean(leadRecovery.isProtectedLead(target) && (target.last_switch || target.switching) && payload.reading && (!payload.reading.account || payload.pane_generation == null));
  // A split-quota session charges only the pool its bound identity names. Trusted actual-model
  // evidence that disagrees withholds attribution, and the account reading is Gemini's own.
  const splitTarget = splitProvider(target.provider);
  const evidence = payload.model_evidence;
  const trustedModel = evidence?.model && evidence.account === target.account && evidence.generation != null
    && (target.pane_generation == null || evidence.generation === target.pane_generation) ? evidence.model : null;
  const boundPools = splitTarget ? new Set([validPool(target.quota_pool), poolForModel(target.model), trustedModel && poolForModel(trustedModel)].filter(Boolean)) : null;
  const accountReading = !splitTarget || (boundPools.size === 1 && boundPools.has(PHYSICAL_PROVIDER));
  const olderThanCurrentLimit = accountReading && leadInput.matchesNewerLimit(
    mismatchedReadingAccount ? null : target,
    payload,
    hasObservedAccountLimit ? await loadReadings() : null,
  );
  const staleOrMismatchedLimit = stalePaneEvent || mismatchedReadingAccount || unstampedPostSwitch || olderThanCurrentLimit;
  // A reported account can update its own usage, but cannot change the emitting pane's limit.
  if (accountReading && payload.reading && !stalePaneEvent && !unstampedPostSwitch && !olderThanCurrentLimit) {
    await usage.record(hub, { ...payload.reading, machine: thread.machine }, { receivedAt });
  }
  if ((!structured || !effectiveStaleTurnEnd) && payload.model_evidence && leadRecovery.isProtectedLead(target) && !leadRecovery.isDowngradedModel(target, payload.model_evidence.model)) {
    const ev = payload.model_evidence;
    if (ev.account && ev.generation != null && ev.account === target.account && (target.pane_generation == null || ev.generation === target.pane_generation)) {
      if (target.pane_generation == null) target.pane_generation = ev.generation;
      if (leadRecovery.confirmDestinationFromEvidence(thread, target, ev)) {
        if (target.last_switch?.needs_carry_on) {
          delete target.last_switch.needs_carry_on;
          await enqueue(hub, thread, target.name, CARRY_ON, 'app', true, { save: false, deliver: false });
        }
        deliveryTargets.add(target.name);
      } else if (!target.recovery && ev.effort && ev.model === target.model) {
        target.source_effort = ev.effort;
      }
    }
  }
  const downgradeHandled = (!recovered || structured) && (!structured || !effectiveStaleTurnEnd) && !target.restart_hold && !endedRestartIdentity && !succession.blocksDelivery(thread, target)
    && await leadRecovery.handleDowngradeEvent(hub, thread, target, structured ? { ...payload, recovered } : payload, receivedAt);
  let limit = structured ? payload.reading?.limited_until : type === 'limit-hit' ? payload.limited_until : payload.reading?.limited_until;
  if (nativeUsageLimit) {
    if (staleOrMismatchedLimit || effectiveStaleTurnEnd || lateIdleEnd) return { ok: true, ignored: 'stale native usage limit' };
    const observedAt = observedAtForLimit || receivedAt;
    const reading = accountReading ? ((await loadReadings())[target.account] || payload.reading) : null;
    const { limitedUntil } = await leadRecovery.resolveOrdinaryLimit(hub, accountReading ? target.account : null,
      reading && { ...reading, quota_bucket: 'ordinary' }, Date.parse(observedAt));
    limit = limitedUntil;
    target.native_limit = { key: crypto.randomUUID(), at: observedAt };
    target.limited_until = limit;
    target.limit_observed_at = observedAt;
    if (!splitTarget) await usage.recordRecoveryLimit(hub, { account: target.account, at: observedAt, limited_until: limit });
  }
  const limitEnded = nativeUsageLimit || (structured ? Boolean(limit) : type === 'limit-hit' || Boolean(limit));
  if (splitTarget && limitEnded && !staleOrMismatchedLimit && !effectiveStaleTurnEnd) {
    // A third-party pool needs a fresh inventory to attribute. Save the exact tuple with this
    // event's delivery id and let the background drain attribute it; the saved entry fences
    // launches for its scope from the same write that acknowledges the event.
    const pending = quotaPending.build(thread, target, {
      deliveryId: payload.delivery_id, payload, observedAt: leadInput.eventObservedAt(payload) || receivedAt, limit, trustedModel,
      canonicalMachine: await usage.canonicalAgyMachine(hub, thread.machine),
    });
    if (pending) quotaPending.save(thread, pending);
    // The bound identity names the pool; usage scopes the requested probe to this target.
    const result = pending ? null : await usage.recordPoolEvent(hub, {
      account: target.account, machine: thread.machine,
      ...(validPool(target.quota_pool) ? { quota_pool: target.quota_pool } : {}),
      ...(target.model ? { model: target.model } : {}),
      ...(trustedModel ? { actual_model: trustedModel } : {}),
      ...(target.sign_in_generation ? { sign_in_generation: target.sign_in_generation } : {}),
      at: leadInput.eventObservedAt(payload) || receivedAt,
      ...(limit ? { limited_until: limit } : { retry_hold: true }),
    });
    // Shown with the session: its limit was not charged to either quota.
    if (result?.conflict) target.quota_attribution_error = `Hit the usage limit; ${result.reason || 'model evidence conflicts with quota pool'}, so quota was not attributed`;
    else if (result?.recorded) delete target.quota_attribution_error;
  }
  let resumeExpiredLimit = false;
  if (downgradeHandled || target.recovery) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd && (turnEnded || type === 'limit-hit')) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (staleOrMismatchedLimit || (structured && effectiveStaleTurnEnd)) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd && (turnEnded || type === 'limit-hit')) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (!nativeUsageLimit && limit && Date.parse(limit) > Date.now()) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd) endTurn(target, new Date().toISOString());
    const observedAt = leadInput.eventObservedAt(payload) || receivedAt;
    const readings = await loadReadings();
    const prior = readings[target.account] || { account: target.account, machine: thread.machine, five_hour: null, week: null };
    if (!structured && !splitTarget) await usage.record(hub, { ...prior, at: observedAt, limited_until: limit }, { receivedAt, limitOnly: true });
    target.limited_until = limit;
    target.limit_observed_at = observedAt;
    if (structured && !succession.gateClosed(target)) target.limit_resume = payload.quota_interrupted === true && resumeGuard;
    const successionOwnsLimit = succession.recordOwnedLimit(thread, target, limit) || succession.ownedLimit(thread, target);
    if (!successionOwnsLimit && !succession.blocksDelivery(thread, target) && !structured && !recovered && target.live && !target.restart_hold && !target.switching && connectors.byProvider(target.provider)?.capabilities.liveSwitch) {
      if (leadInput.hasInheritedPermissionHold(thread, target)
        || leadInput.hasUnresolvedEnrolledReceipt(thread, target) || leadInput.hasBufferedDraft(target)) {
        await leadInput.recordDeferredSwitch(thread, target, 'receipt_unsettled');
      } else {
        const selection = await chooseSwitch(hub, thread, target);
        if (selection) {
          const id = crypto.randomUUID(), from = target.account, account = selection.account;
          target.switching = { id, to: account.id, at: new Date().toISOString(), from, source_generation: target.pane_generation ?? null };
          delete target.limited_until;
          delete target.quiet_check_at;
          delete target.managed_turn_generation;
          pendingSwitch = { id, from, account, request: { machine: thread.machine, body: { switch_id: id, account: { id: account.id, dir: account.id === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${account.id}` }, model: target.model ?? null, ...sessionProject(thread) } } };
        }
      }
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (!nativeUsageLimit && limitEnded && limit && Date.parse(limit) <= Date.now()) {
    let hasNewerHold = Boolean(target.limited_until && Date.parse(target.limited_until) > Date.now());
    if (!hasNewerHold && target.account) {
      const readings = await loadReadings();
      hasNewerHold = Boolean(readings[target.account]?.limited_until && Date.parse(readings[target.account].limited_until) > Date.now());
    }
    if (!hasNewerHold && !olderThanCurrentLimit) {
      delete target.limited_until;
      if (structured) delete target.limit_resume;
      if (!effectiveStaleTurnEnd && !lateIdleEnd) {
        endTurn(target, new Date().toISOString());
        target.turn_ended = true;
        target.turn_ended_at = new Date().toISOString();
        resumeExpiredLimit = target.live && !succession.gateClosed(target)
          && (!structured || (payload.quota_interrupted === true && resumeGuard));
        if (resumeExpiredLimit && !target._follow_update_turn?.schedule_run_id) {
          await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: false, deliver: false });
          resumeExpiredLimit = false;
        }
      }
    } else if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  }
  if (type === 'turn-failed') {
    const failure = { delivery: 'may_have_been_received', error: payload.error };
    const canReportLeadFailure = target.role === 'lead' && !endedRestartIdentity && !succession.gateClosed(target);
    async function carryOnOrReport({ retry = true } = {}) {
      if (!retry || target._carry_on_at) {
        await quiet.report(hub, thread, target, 'turn_failed', failure);
      } else {
        await enqueue(hub, thread, target.name, '[wc:from app] Your turn failed before it finished. Carry on from where you stopped.', 'app', false, { save: false, deliver: false });
        target._carry_on_at = new Date(hub.now?.() ?? Date.now()).toISOString();
        deliveryTargets.add(target.name);
      }
    }
    if (!effectiveStaleTurnEnd) {
      const endedAt = nativeUsageLimit ? new Date(hub.now?.() ?? Date.now()).toISOString() : new Date().toISOString();
      endTurn(target, endedAt);
      target.turn_ended = true;
      target.turn_ended_at = endedAt;
      dropUnpinnedRefusalFollowUps(thread, target);
      delete target._native_empty_turn_streak;
    }
    if (nativeUsageLimit) {
      quiet.clear(thread, target, 'turn', hub);
      quiet.reset(thread, target);
    } else if (target.role === 'lead' && (payload.native_context_failed || payload.native_auth_failed) && payload.native_outcome === 'failed' && target.transport === 'native') {
      // A failed turn consumed its submission. Preserve subsequent input and
      // wait for the owner. No inferred reset time, account switch or resubmit.
      if (!effectiveStaleTurnEnd && !stalePaneEvent && payload.receipt_turn_id
          && (payload.receipt_turn_id === target.active_completion_hold?.turn_id || (receiptResult && skipFollowBoundary))) {
        target.native_limit = payload.native_context_failed ? { context: true, at: receivedAt }
          : { key: crypto.randomUUID(), at: receivedAt, ...(payload.native_auth_failed ? { authentication: true } : {}) };
        if (payload.native_context_failed && canReportLeadFailure) await quiet.report(hub, thread, target, 'turn_failed', failure);
      }
    } else if (!stalePaneEvent && (!structured || !effectiveStaleTurnEnd)) {
      if (target.started_by) {
        const starterName = resolveLeadRecipient(thread, target.started_by);
        const isPinnedComparisonVerifierFailure = Boolean(
          target.role === 'verifier' && target.comparison_report
          && (payload.native_refusal || payload.native_missing_report || target.transport === 'native'),
        );
        const failText = isPinnedComparisonVerifierFailure
          ? `[wc:from app] your session ${target.name}'s turn failed: ${payload.error}. This comparison verifier is pinned to its launch turn and cannot recover on a later turn; reconcile and replace round ${target.comparison_report.round_id} slot ${target.comparison_report.slot} attempt ${target.attempt_id} using the comparison recovery procedure.`
          : `[wc:from app] your session ${target.name}'s turn failed: ${payload.error}`;
        const direct = isPinnedComparisonVerifierFailure || payload.native_auth_failed || payload.native_context_failed || planning.is(target);
        if (direct) {
          const starter = await enqueue(hub, thread, starterName, failText, 'app', false, { save: false, deliver: false, about: target.name });
          deliveryTargets.add(starter.name);
          await quiet.report(hub, thread, target, 'turn_failed', failure);
        } else {
          await carryOnOrReport();
        }
      } else if (canReportLeadFailure) {
        // A restricted follow-update refusal cannot continue in an ordinary turn.
        const restrictedRefusal = payload.follow_update && payload.native_refusal?.outcome === 'not_retried';
        await carryOnOrReport({ retry: !restrictedRefusal });
      }
    }
  }
  if (type === 'switch-failed') {
    if (target.switching?.protected || target.recovery?.attempt?.id === target.switching?.id) {
      await leadRecovery.reconcileFailure(hub, thread, target, payload.error || 'switch failed');
    } else {
      await rollbackOrdinarySwitch(hub, thread, target, undefined, receivedAt);
    }
  }
  if (type === 'ready' && !endedRestartIdentity) {
    // A normal ready event resumes the usual event path for this pane.
    delete target.roster_startup_completion;
    if (target.roster_ready_pending && payload.pane_generation === target.roster_ready_pending.pane_generation
        && target.session_instance === target.roster_ready_pending.session_instance) delete target.roster_ready_pending;
    const releaseCompletedLimit = Boolean(target.switching && target.limit_resume === false);
    if (releaseCompletedLimit) {
      delete target.limited_until;
      delete target.limit_resume;
      if (target.role === 'lead') followThrough.wake(hub, thread);
    }
    if (target.switching && (target.switching.protected || target.recovery?.attempt?.id === target.switching.id)) {
      await leadRecovery.reconcileReady(hub, thread, target, payload, { applyProjectTools, enqueue, suppressCarryOn: releaseCompletedLimit });
    } else {
      applyProjectTools(thread, payload);
      if (target.switching) {
        delete target.managed_turn_guard;
        delete target.managed_turn_generation;
        const ls = {
          id: target.switching.id,
          from: target.switching.from || target.account,
          to: target.account,
          source_generation: target.switching.source_generation ?? null,
          dest_generation: payload.pane_generation ?? null,
          at: target.switching.at,
          completed_at: new Date().toISOString(),
          confirmed: leadRecovery.isConfirmedAssignment(target, payload),
          model: payload.model ?? null,
          effort: payload.effort ?? null,
        };
        if (leadRecovery.isProtectedLead(target)) target.last_switch = ls;
        if (target.switching.downgrade_evidence && !ls.confirmed && leadRecovery.isProtectedLead(target)) {
          if (!releaseCompletedLimit) ls.needs_carry_on = true;
          await leadRecovery.beginHold(hub, thread, target, {
            source: null,
            since: receivedAt,
            generation: payload.pane_generation ?? target.pane_generation ?? null,
            effort: target.switching.downgrade_evidence.effort ?? null,
            retryAt: null,
            reassessDestination: true,
          });
          delete target.switching;
        } else {
          if (!releaseCompletedLimit) await enqueue(hub, thread, target.name, CARRY_ON, 'app', true, { save: false, deliver: false });
          delete target.switching;
        }
      }
      target.ready = true;
      target.status = 'ready';
      markIdleIfFresh(target);
    }
  }
  const recoverableRefusal = Boolean(
    turnEnded && !effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
    && target.transport === 'native' && connectors.manifest(target.cli)?.nativeRefusalRecovery
    && payload.native_outcome === 'completed' && payload.native_refusal?.outcome === 'recoverable'
    && payload.receipt_turn_id && target.session_instance && target.pane_generation != null
  );
  if (turnEnded) {
    // A project update may end without text. Only a turn that owed a reply counts as empty.
    const emptyLeadReply = target.role === 'lead' && target.transport === 'native' && payload.native_empty_output === true && !payload.follow_update;
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
        && !limitEnded && !payload.native_limit && payload.native_outcome !== 'failed'
        && !launchDiffers(target, payload) && (!idleBackstopEnd || target._stall?.reason === 'progress')) {
      if (!emptyLeadReply || target._stall?.reason !== 'turn_failed') quiet.clear(thread, target, 'turn', hub);
      if (!idleBackstopEnd) delete target._carry_on_at;
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
      if (payload.interrupted) {
        dropUnpinnedRefusalFollowUps(thread, target);
        delete target._native_empty_turn_streak;
      }
    }
    if (!stalePaneEvent && (!structured || !effectiveStaleTurnEnd)) {
      if (hasContextTokens) target.context_tokens = payload.context_tokens;
      else if (!idleBackstopEnd && !lateIdleEnd) target.context_tokens = null;
      for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) if (payload[key]) target[key] = payload[key];
      if (target.role === 'lead' && !endedRestartIdentity) {
        const isCurrentLiveLead = currentLiveLead(thread)?.name === target.name && !target.restart_hold;
        for (const card of thread.cards) {
          if (card.kind !== 'needs' || card.answered) continue;
          const closeFailure = card.title === "The lead's turn failed";
          const closeEmpty = card.reason === 'lead_empty_turn' && payload.native_empty_output !== true && !payload.interrupted;
          if (!closeFailure && !closeEmpty) continue;
          if (card.session ? card.session === target.name : isCurrentLiveLead) card.answered = true;
        }
        if (payload.native_empty_output !== true && !payload.interrupted) delete target._native_empty_turn_streak;
      }
    }
    if ((structured || !stalePaneEvent) && !recoverableRefusal) {
      const reportTarget = payload.interrupted || (!lateIdleEnd && !structured && (limitEnded || Date.parse(target.limited_until) > Date.now())) ? null : await deliverReport(hub, thread, target, payload);
      if (reportWork && reportTarget) { reportWork.state = 'settled'; delete reportWork.reason; delete reportWork.observed_unresolved; }
      if (reportTarget?.name) deliveryTargets.add(reportTarget.name);
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !payload.interrupted && !recoverableRefusal) quiet.arm(hub, target);
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
        && !recoverableRefusal && !limitEnded && !payload.native_limit && payload.native_outcome !== 'failed'
        && !launchDiffers(target, payload)) quiet.idleEnd(hub, target);
    if (recoverableRefusal) {
      delete target.quiet_check_at;
      delete target.follow_check_at;
      if (Array.isArray(target.queue)) {
        target.queue = target.queue.filter(entry => !(entry.quiet === 'agent' && !isPinnedQueueEntry(entry)));
        if (thread.queues) thread.queues[target.name] = target.queue;
      }
      const originKey = `${target.session_instance}:${target.pane_generation}:${payload.receipt_turn_id}`;
      target._native_refusal_handled ||= [];
      if (!target._native_refusal_handled.includes(originKey)) {
        target._native_refusal_handled = [...target._native_refusal_handled, originKey].slice(-200);
        const canFollowUp = target.live && !target.finished && !target._native_stop && !target.restart_hold
          && !thread.archived && !thread._archive_input_hold && !require('../handoff.js').frozen(hub, thread)
          && !succession.gateClosed(target) && !endedRestartIdentity
          && !(target.queue || []).some(entry => isRealQueuedInput(entry, settlingEntryId))
          && !(target.queue || []).some(entry => entry.source === REFUSAL_RECOVERY_SOURCE && entry._refusal_origin?.key === originKey);
        if (canFollowUp) {
          target.queue ||= [];
          for (const item of target.queue) {
            if (item.source === followThrough.SOURCE && !isPinnedQueueEntry(item)) followThrough.drop(thread, item);
          }
          target.queue = target.queue.filter(item => item.source !== followThrough.SOURCE || isPinnedQueueEntry(item));
          const followUpEntry = {
            id: crypto.randomUUID(),
            text: refusalFollowUpText(payload.native_refusal),
            source: REFUSAL_RECOVERY_SOURCE,
            at: new Date().toISOString(),
            ...(target.role === 'lead' ? { private: target.turn_visibility !== 'public' } : {}),
            _refusal_origin: {
              key: originKey,
              session_instance: target.session_instance,
              pane_generation: target.pane_generation,
              turn_id: payload.receipt_turn_id,
            },
          };
          target.queue.push(followUpEntry);
          thread.queues ||= {};
          thread.queues[target.name] = target.queue;
          deliveryTargets.add(target.name);
        }
      }
    }
    const emptyLeadTurn = Boolean(
      !effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted && !recoverableRefusal
      && emptyLeadReply && payload.native_outcome === 'completed'
      && payload.receipt_turn_id && target.session_instance && target.pane_generation != null
      && !endedRestartIdentity && !succession.gateClosed(target),
    );
    if (emptyLeadTurn) {
      const turnSource = settlingEntrySource || target._last_turn_source || null;
      const recoverableEmptySource = !followThrough.eligible(thread, target)
        && ['user', 'card', EMPTY_TURN_RECOVERY_SOURCE].includes(turnSource);
      if (recoverableEmptySource) {
        const originKey = `${target.session_instance}:${target.pane_generation}:${payload.receipt_turn_id}`;
        target._native_empty_turn_handled ||= [];
        if (!target._native_empty_turn_handled.includes(originKey)) {
          target._native_empty_turn_handled = [...target._native_empty_turn_handled, originKey].slice(-200);
          const canFollowUp = target.live && !target.finished && !target._native_stop && !target.restart_hold
            && !thread.archived && !thread._archive_input_hold && !require('../handoff.js').frozen(hub, thread)
            && !(target.queue || []).some(entry => isRealQueuedInput(entry, settlingEntryId))
            && !(target.queue || []).some(entry => entry.source === EMPTY_TURN_RECOVERY_SOURCE && entry._empty_turn_origin?.key === originKey);
          if (canFollowUp) {
            if (!target._native_empty_turn_streak) {
              target._native_empty_turn_streak = 1;
              target.queue ||= [];
              target.queue.push({
                id: crypto.randomUUID(),
                text: emptyTurnFollowUpText(),
                source: EMPTY_TURN_RECOVERY_SOURCE,
                at: new Date().toISOString(),
                private: target.turn_visibility !== 'public',
                _empty_turn_origin: {
                  key: originKey,
                  session_instance: target.session_instance,
                  pane_generation: target.pane_generation,
                  turn_id: payload.receipt_turn_id,
                },
              });
              thread.queues ||= {};
              thread.queues[target.name] = target.queue;
              deliveryTargets.add(target.name);
            } else {
              await quiet.report(hub, thread, target, 'turn_failed', {
                delivery: 'may_have_been_received', error: 'it ended without a reply',
              });
            }
          }
        }
      }
    }
  }
  if (type === 'compact-ended') {
    target.compacting = false;
    delete target.compacting_since;
    delete target.managed_turn_generation;
    target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null;
  }
  const promptResult = leadInput.applyPromptEvent(hub, thread, target, payload, { addCard });
  const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target);
  if (type === 'stuck' && !inheritedPermissionHold && !endedRestartIdentity) {
    target.needs_open = true;
    target.permission_open = false;
    await quiet.report(hub, thread, target, 'startup', { delivery: 'not_sent' });
  }
  const enrolledCommitted = target._lead_input_enrollment?.state === 'committed';
  if (!promptResult.handled && !inheritedPermissionHold) {
    if (type === 'ready' && !enrolledCommitted && !target._prompt_guard && !target._legacy_prompt_guard) {
      target.permission_open = false;
      if (target.needs_open) {
        target.needs_open = false;
        const card = thread.cards.find((item) => item.id === target.needs_card);
        if (card) card.answered = true;
      }
    } else if (turnEnded && !effectiveStaleTurnEnd && target.permission_open && !target._prompt_guard && !target._legacy_prompt_guard && !enrolledCommitted) {
      target.permission_open = false;
      if (target.needs_open) {
        target.needs_open = false;
        const card = thread.cards.find((item) => item.id === target.needs_card);
        if (card) card.answered = true;
      }
    }
  }
  // The event and its delivery id become durable before any submit is attempted. A failed
  // submit is retried by the queue timer rather than asking the sender to replay the event.
  // Staged or rejected prompt events skip delivered_ids so the machine can replay the original delivery_id.
  if (payload.delivery_id && (!promptResult.handled || promptResult.applied || promptResult.superseded)) {
    thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
  }
  if (legacyCompletion && !effectiveStaleTurnEnd && type === 'limit-hit' && !limit) {
    target.turn_ended_at = new Date().toISOString();
    endTurn(target, target.turn_ended_at);
    target.turn_ended = true;
  }
  const appliedLimit = Boolean(limit && Number.isFinite(Date.parse(limit)));
  const appliedTurnEnd = !lateIdleEnd && !effectiveStaleTurnEnd && (turnEnded || type === 'turn-failed' || (type === 'limit-hit' && legacyCompletion) || appliedLimit);
  // A native usage failure holds later input until reset and records which account
  // the comparison build exhausted. The failed submission has already been consumed.
  if (appliedTurnEnd && !stalePaneEvent && payload.native_outcome && target.role === 'sub-lead' && target.comparison_build) {
    if (payload.native_outcome === 'failed' && payload.native_limit === true) target._native_build_limit = target.account;
    else if (payload.native_outcome === 'completed') delete target._native_build_limit;
  }
  if (appliedTurnEnd && payload.native_outcome && target._native_stop?.turn === payload.receipt_turn_id) {
    delete target._native_stop;
  }
  if (Number.isInteger(target.awaiting_turn_end_seq) && appliedTurnEnd && payload.turn_end_seq === target.awaiting_turn_end_seq) {
    delete target.awaiting_turn_end_seq;
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, payload.turn_end_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, payload.turn_end_seq);
  }
  if (
    Number.isInteger(target.awaiting_restart_context_start_seq)
    && appliedTurnEnd
    && Number.isInteger(payload.turn_end_seq)
    && payload.turn_end_seq > target.awaiting_restart_context_start_seq
  ) {
    delete target.awaiting_restart_context_start_seq;
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, payload.turn_end_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, payload.turn_end_seq);
  }
  if (appliedTurnEnd && Number.isInteger(payload.turn_end_seq)) {
    target.applied_turn_end_seq = Math.max(target.applied_turn_end_seq || 0, payload.turn_end_seq);
    if (needsRestartEndEvidence(target)) {
      target.applied_turn_end_seqs = [...new Set([...(target.applied_turn_end_seqs || []), payload.turn_end_seq])].slice(-50);
    }
  }
  if (!needsRestartEndEvidence(target)) delete target.applied_turn_end_seqs;
  const eventSubmitId = receiptSubmitId || payload.submission?.id || payload.follow_update?.submit_id || payload.submit_id || null;
  const matchesFollowHoldSubmit = Boolean(eventSubmitId && legacyHold?.submit_id && eventSubmitId === legacyHold.submit_id);
  if (appliedTurnEnd && legacyCompletion && (legacyHold?.kind !== 'follow_update' || matchesFollowHoldSubmit)) {
    delete target.legacy_completion_hold;
  }
  if (appliedTurnEnd || matchesTrackedTurn) {
    if (appliedTurnEnd || turnEnded || type === 'turn-failed' || appliedLimit) {
      leadInput.clearCompletionHold(target, {
        turnId: payload.receipt_turn_id || payload.turn_id || null,
        submitId: payload.submission?.id || null,
      });
    }
  }
  const wasInitializing = succession.gateClosed(target);
  succession.applyInitializationEvent(thread, target, payload, {
    appliedTurnEnd, receiptSubmitId,
    held: !staleOrMismatchedLimit && (Date.parse(limit) > (nativeUsageLimit ? (hub.now?.() ?? Date.now()) : Date.now()) || type === 'limit-hit' || (appliedTurnEnd && appliedLimit)),
  });
  const followEndReason = nativeUsageLimit ? 'limit' : type === 'turn-failed' ? 'failed'
    : type === 'limit-hit' || downgradeHandled || target.recovery || (limit && !staleOrMismatchedLimit) ? 'limit'
      : payload.interrupted ? 'stopped' : null;
  if (appliedTurnEnd && eventSubmitId) {
    const entry = (target.queue || []).find(item => item.submit_id === eventSubmitId && item.schedule_run_id);
    if (entry) { entry._follow_update_ended = true; entry._follow_update_end_reason = followEndReason; }
  }
  if (!wasInitializing && target.role === 'lead' && !endedRestartIdentity && appliedTurnEnd) {
    const reason = followEndReason;
    if (reason) followThrough.interrupt(thread, target, reason);
    else if (!stalePaneEvent && !skipFollowBoundary && !recoverableRefusal) followThrough.boundary(hub, thread, target);
    // A completed turn whose hold had already lapsed leaves the expiry sweep nothing to clear.
    if (reason === 'limit' && structured && turnEnded && payload.quota_interrupted !== true && !payload.interrupted
      && !target.limited_until && !target.recovery) followThrough.wake(hub, thread);
  }
  let compact = false;
  // runtimeCompact requires a terminal prompt. A native turn cannot
  // release that hold through a pane-based compact-ended event.
  if (target.transport !== 'native' && (!lateIdleEnd || hasContextTokens) && !effectiveStaleTurnEnd
      && turnEnded && target.live && target.ready && target.turn_ended && !held(target)
      && !succession.blocksDelivery(thread, target) && !target.finished
      && connectors.byProvider(target.provider)?.capabilities.runtimeCompact === true) {
    const settings = await settingsStore.load(hub);
    const limit = settings.compaction_limits?.[target.provider] ?? null;
    if (Number.isInteger(limit) && limit > 0 && Number.isInteger(target.context_tokens) && target.context_tokens >= limit && target.last_compacted_turn_at !== target.turn_ended_at) {
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.managed_turn_generation;
      compact = true;
    }
  }
  if (appliedTurnEnd) {
    if ((recovered || target.managed_turn_guard || target.managed_turn_generation || isValidGeneration(payload.generation)) && Number.isInteger(payload.turn_end_seq)) {
      target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, payload.turn_end_seq);
    }
    delete target.managed_turn_generation;
    delete target.managed_turn_retry_generation;
    if (structured && isValidGeneration(payload.generation)) target.handled_managed_generations = [...(target.handled_managed_generations || []).filter(g => g !== payload.generation), payload.generation].slice(-20);
    if (recovered || (structured && payload.guarded === true)) {
      if (turnEnded && isValidGeneration(payload.generation) && typeof payload.delivery_id === 'string') {
        target.managed_turn_guard = { generation: payload.generation, delivery_id: payload.delivery_id };
      }
    } else {
      delete target.managed_turn_guard;
      if (isValidGeneration(payload.generation)) {
        target.handled_managed_generations = [...(target.handled_managed_generations || []).filter(g => g !== payload.generation), payload.generation].slice(-20);
      }
    }
  }
  // A replacement lead that has dealt with what it inherited now hears about a waiting draft.
  if (appliedTurnEnd && target.role === 'lead' && !endedRestartIdentity) planning.adopt(hub, thread);
  // A current end of any kind replaces the idle marker (a late real end consumes it); stale events leave it alone.
  if ((turnEnded ? !effectiveStaleTurnEnd : appliedTurnEnd) && !stalePaneEvent) {
    if (idleBackstopEnd) { target.turn_end_reason = 'idle'; target.idle_ended_at = target.turn_ended_at; }
    else delete target.turn_end_reason;
    if (target._follow_update_turn?.state === 'active') {
      const expectedId = target._follow_update_turn.submit_id;
      const matchesFollowPayload = !payload.follow_update
        || (payload.follow_update.state === 'consumed' && payload.follow_update.turn_ended === true);
      const matchesSubmissionState = !payload.submission?.state || ['done', 'aborted'].includes(payload.submission.state);
      const matchesExactEvent = Boolean(
        eventSubmitId && expectedId && eventSubmitId === expectedId && matchesFollowPayload && matchesSubmissionState,
      );
      if (matchesExactEvent) {
        target._follow_update_turn.state = 'ended';
        target._follow_update_turn.end_reason = followEndReason;
        require('../project-follow-delivery.js').settleScheduleTurn(thread, target._follow_update_turn, new Date(hub.now()).toISOString());
      }
    }
  }
  if (resumeExpiredLimit) await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: false, deliver: false });
  await hub.save(thread);
  if (shouldDeliver && thread.project_lead && (appliedTurnEnd || type === 'ready' || type === 'prompt-cleared' || type === 'permission-cleared')) {
    setImmediate(() => { if (!hub.closed) require('../project-follow-delivery.js').schedule(hub, thread.id); });
  }
  if (appliedTurnEnd) {
    emitAppliedTrace(hub, target, type, turnEnded, payload, nowIso());
  }
  if (compact) {
    const turnEndedAt = target.turn_ended_at;
    setImmediate(() => requestCompact(hub, thread.id, target.name, turnEndedAt, thread.machine).catch(() => {}));
    return {
    ok: true,
    ...(receiptResult ? {
      accepted_turn_end: appliedTurnEnd && !stalePaneEvent,
      follow_end_reason: followEndReason,
      ...(recoverableRefusal ? { recoverable_refusal: true } : {}),
      ...(deliveryTargets.size ? { delivery_targets: [...deliveryTargets] } : {}),
    } : {}),
  };
  }
  if (pendingSwitch) setImmediate(() => requestSwitch(hub, thread.id, target.name, pendingSwitch.id, pendingSwitch.from, pendingSwitch.account, pendingSwitch.request).catch(() => {}));
  else if (target.recovery && !target.restart_hold) setImmediate(() => hub.withThread(thread.id, async () => {
    const freshThread = await hub.thread(thread.id);
    const freshTarget = freshThread.sessions.find((s) => s.name === target.name);
    if (freshTarget?.recovery && !freshTarget.restart_hold) await leadRecovery.tick(hub, freshThread, freshTarget, { applyProjectTools, enqueue, deliver });
  }).catch(() => {}));
  if (!nativeUsageLimit && !effectiveStaleTurnEnd && !lateIdleEnd) deliveryTargets.add(target.name);
  if (shouldDeliver && deferDelivery) {
    for (const name of deliveryTargets) setImmediate(() => {
      if (hub.closed) return;
      wakeOrdinary(hub, thread.id, name).catch(() => {});
    });
  } else if (shouldDeliver) for (const name of deliveryTargets) await deliver(hub, thread, session(thread, name));
  if (promptResult.handled) {
    return {
      ok: true,
      applied: Boolean(promptResult.applied),
      ...(promptResult.staged ? { staged: true } : {}),
      ...(promptResult.staged && payload.legacy_prompt_id && payload.delivery_id
        ? { legacy_prompt_id: payload.legacy_prompt_id, delivery_id: payload.delivery_id }
        : {}),
      ...(promptResult.superseded ? { superseded: true } : {}),
      ...(promptResult.duplicate ? { duplicate: true } : {}),
      ...(promptResult.ignored ? { ignored: true } : {}),
      ...(promptResult.stale ? { stale: true } : {}),
    };
  }
  return {
    ok: true,
    ...(receiptResult ? {
      accepted_turn_end: appliedTurnEnd && !stalePaneEvent,
      follow_end_reason: followEndReason,
      ...(recoverableRefusal ? { recoverable_refusal: true } : {}),
      ...(deliveryTargets.size ? { delivery_targets: [...deliveryTargets] } : {}),
    } : {}),
  };
}

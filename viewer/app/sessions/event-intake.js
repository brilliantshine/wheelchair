'use strict';
// Load, check and classify an event
module.exports = { openEvent, checkLaunch, routeSideEvents, classifyTurn, matchTurn };
const { appError } = require('../state.js');
const { watchPolicy } = require('./message-watch');
const leadInput = require('../lead-input.js');
const { CONTINUE } = require('./event-continue');
const { session } = require('./session-lookup');
const { isDeepStrictEqual } = require('node:util');
const { held, isValidGeneration, needsRestartEndEvidence } = require('./delivery-gates');
const { event } = require('./event');
const { wakeOrdinary } = require('./delivery-wakes');
const { deliver } = require('./deliver');
const succession = require('../succession.js');
const { activityEvent } = require('./turns');
const { hasUntrackedStartupTurn, matchesStartupCompletion } = require('./readiness');
const usage = require('../usage.js');
const leadRecovery = require('../lead-recovery.js');

async function openEvent(ctx) {
  const { hub, payload, loadedThread, authenticateMachine } = ctx;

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
  Object.assign(ctx, { thread, requiresRecoveryAuthority });
  return CONTINUE;
}

async function checkLaunch(ctx) {
  const { hub, payload, skipRecoveryStage, thread, requiresRecoveryAuthority } = ctx;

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
  Object.assign(ctx, { target });
  return CONTINUE;
}

async function routeSideEvents(ctx) {
  const { hub, payload, receivedAt, deferDelivery, thread, target } = ctx;
  let { shouldDeliver } = ctx;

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
  Object.assign(ctx, { shouldDeliver, endedRestartIdentity });
  return CONTINUE;
}

async function classifyTurn(ctx) {
  const { hub, payload, receivedAt, skipDefer, skipFollowBoundary, receiptResult, thread, target, endedRestartIdentity } = ctx;
  let { recovered } = ctx;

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
  Object.assign(ctx, { recovered, deliveryTargets, type, structured, turnEnded, idleBackstopEnd, lateIdleEnd, hasContextTokens, isTurnHook, matchesTrackedTurn, matchesActiveSubmission, startupCompletion, nativeUsageLimit });
  return CONTINUE;
}

async function matchTurn(ctx) {
  const { hub, thread, target, type, structured, isTurnHook, matchesTrackedTurn, matchesActiveSubmission } = ctx;
  let { payload } = ctx;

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
  Object.assign(ctx, { payload, pendingSwitch, stalePaneEvent, legacyHold, legacyCompletion, loadReadings, observedAtForLimit, hasObservedAccountLimit, mismatchedReadingAccount, effectiveStaleTurnEnd });
  return CONTINUE;
}


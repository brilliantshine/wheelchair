'use strict';
// Prompts, bookkeeping, save and deliver
module.exports = { applyPrompt, settleTurnEnd, finishTurn, saveAndDeliver };
const { deliver } = require('./deliver');
const leadInput = require('../lead-input.js');
const { addCard } = require('../cards.js');
const quiet = require('../quiet.js');
const { endTurn } = require('./turns');
const { CONTINUE } = require('./event-continue');
const { needsRestartEndEvidence, held, isValidGeneration } = require('./delivery-gates');
const succession = require('../succession.js');
const followThrough = require('../follow-through.js');
const connectors = require('../../../connectors');
const settingsStore = require('../settings.js');
const planning = require('../planning.js');
const { enqueue } = require('./queue');
const { emitAppliedTrace } = require('./applied-trace');
const { nowIso } = require('../../../machine/lib/hook-timing.js');
const { requestSwitch } = require('./switching');
const leadRecovery = require('../lead-recovery.js');
const { applyProjectTools } = require('./tool-status');
const { wakeOrdinary } = require('./delivery-wakes');
const { session } = require('./session-lookup');

async function requestCompact(hub, threadId, name, turnEndedAt, machine) {
  let accepted = false;
  try {
    await hub.call(machine, `/v1/sessions/${encodeURIComponent(name)}/compact`, 'POST', {}, 15_000);
    accepted = true;
  } catch (error) {
    accepted = error.status === 409 && error.message?.includes('session is compacting');
  }
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = thread.sessions.find(s => s.name === name);
    if (!target) return;
    if (accepted) {
      target.last_compacted_turn_at = turnEndedAt;
      delete target.managed_turn_generation;
    } else {
      target.compacting = false;
      delete target.compacting_since;
    }
    await hub.save(thread);
    if (!accepted) await deliver(hub, thread, target);
  });
}
async function applyPrompt(ctx) {
  const { hub, payload, thread, target, endedRestartIdentity, type, turnEnded, legacyCompletion, effectiveStaleTurnEnd, limit } = ctx;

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
  Object.assign(ctx, { promptResult });
  return CONTINUE;
}

async function settleTurnEnd(ctx) {
  const { hub, payload, skipFollowBoundary, receiptSubmitId, thread, target, endedRestartIdentity, type, structured, turnEnded, lateIdleEnd, matchesTrackedTurn, nativeUsageLimit, stalePaneEvent, legacyHold, legacyCompletion, effectiveStaleTurnEnd, staleOrMismatchedLimit, downgradeHandled, limit, recoverableRefusal } = ctx;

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
  Object.assign(ctx, { appliedTurnEnd, eventSubmitId, followEndReason });
  return CONTINUE;
}

async function finishTurn(ctx) {
  const { hub, payload, recovered, thread, target, endedRestartIdentity, structured, turnEnded, idleBackstopEnd, lateIdleEnd, hasContextTokens, stalePaneEvent, effectiveStaleTurnEnd, resumeExpiredLimit, appliedTurnEnd, eventSubmitId, followEndReason } = ctx;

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
  Object.assign(ctx, { compact });
  return CONTINUE;
}

async function saveAndDeliver(ctx) {
  const { hub, payload, shouldDeliver, deferDelivery, receiptResult, thread, target, deliveryTargets, type, turnEnded, lateIdleEnd, nativeUsageLimit, pendingSwitch, stalePaneEvent, effectiveStaleTurnEnd, recoverableRefusal, promptResult, appliedTurnEnd, followEndReason, compact } = ctx;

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


'use strict';
// Send the next waiting message
module.exports = { deliver };
const projectLead = require('../project-lead.js');
const turnInput = require('../turn-input.js');
const { wakeOrdinary, runSplitJob, splitState } = require('./delivery-wakes');
const succession = require('../succession.js');
const { settleExpiredLimit } = require('./usage-holds');
const { canDeliver, filterDeliveryHead, isCompacting, isManagedTurnEligibleSession } = require('./delivery-gates');
const leadRecovery = require('../lead-recovery.js');
const { currentLiveLead } = require('../lead-recipient.js');
const planning = require('../planning.js');
const { refreshRestartContextEntry } = require('./queue');
const leadInput = require('../lead-input.js');
const { deliverEnrolled, publishSubmission } = require('./deliver-enrolled');
const { startWatchedDelivery } = require('./message-watch');
const settingsStore = require('../settings.js');
const crypto = require('node:crypto');
const { cliOf } = require('../providers.js');
const { special } = require('../assistant.js');
const connectors = require('../../../connectors');
const followThrough = require('../follow-through.js');
const helperRecovery = require('../helper-recovery.js');
const quiet = require('../quiet.js');
const { performLegacySubmit, applyLegacyResult } = require('./deliver-legacy');


async function loadStyleTrailer(hub, target, next, savedPayload, submitted) {
  if (savedPayload || ['consultation', 'follow_update', 'linear-comment'].includes(next.source) || target.role !== 'lead' || !target.live) {
    return { submitted, deliveredStyleVersion: savedPayload ? savedPayload.style_version : undefined };
  }
  const settings = await settingsStore.load(hub);
  if ((target.style_version ?? 0) >= settings.style_version) return { submitted, deliveredStyleVersion: undefined };
  return {
    submitted: `${submitted}\n\n[wc:style]\nThis replaces any earlier writing style.\n${settingsStore.renderStyle(settings.style)}`,
    deliveredStyleVersion: settings.style_version,
  };
}

async function dispatchLegacyAttempt(hub, thread, target, next, request, fresh) {
  const lcd = require('../linear-comment-delivery.js');
  const send = async () => {
    const checked = await lcd.runFreshDispatch(hub, thread, target, next, fresh, () => performLegacySubmit(hub, request));
    return checked.ok ? checked.value : { linearCommentVerdict: checked.verdict };
  };
  if (!thread.project_lead) return send();
  return settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
    try { await projectLead.checkCurrent(hub, thread); } catch (error) { return { error }; }
    return send();
  });
}

async function deliver(hub, thread, target, { midTurn = false, successionOnly = false, skipSuccession = false, coordinated = false, split = null, expectedEntry = null } = {}) {
  if (thread.project_lead) { try { await projectLead.checkCurrent(hub, thread); } catch { return false; } }
  // Do not create a new reservation while a manual mutation is identifying the
  // attempts it may have transferred. The reconciliation completion wakes us.
  if (require('../typing-transfers.js').active(hub, thread.id, target.name)) return false;
  // Card and notice creators can call deliver while saving other thread state.
  // Wake the split path to dispatch active-turn input after that lock is released.
  if (!split && !midTurn && !successionOnly && target.transport === 'native' && target.turn_ended === false
      && target.queue?.some(entry => turnInput.isHelperReport(entry, thread))) {
    setImmediate(() => { if (!hub.closed) wakeOrdinary(hub, thread.id, target.name).catch(() => {}); });
  }
  if (!midTurn && !successionOnly && target._message_start && !target.queue?.[0]?.send_now_priority) return false;
  if (succession.blocksDelivery(thread, target) || target.queue?.[0]?.source === 'initialize') return false;
  const checkSuccession = !midTurn && !skipSuccession;
  const ignoreLimit = checkSuccession && Boolean(succession.ownedLimit(thread, target));
  const maySettleLimit = target.managed_turn_guard || target.limit_resume !== undefined;
  if (!successionOnly && !midTurn && maySettleLimit) {
    await settleExpiredLimit(hub, thread, target, { deliver: false });
  } else if (!successionOnly && maySettleLimit && await settleExpiredLimit(hub, thread, target, { deliver: false })) {
    return deliver(hub, thread, target, { midTurn: false });
  }
  if (!canDeliver(hub, thread, target, midTurn, ignoreLimit)) return false;
  const protectedLead = leadRecovery.isProtectedLead(target);
  await filterDeliveryHead(hub, thread, target, midTurn);
  const next = target.queue[0];
  if (expectedEntry && next?.id !== expectedEntry) return false;
  if (checkSuccession) {
    const queueDeliverable = next?.source !== 'consultation' && !(target.init_gate && next?.restart_context)
      && canDeliver(hub, thread, target, false, ignoreLimit);
    const reserved = await succession.tryReserve(hub, thread, target, { queueDeliverable, coordinated });
    if (reserved === 'coordinate') {
      setImmediate(() => {
        const queued = split && { jobs: [] };
        hub.withCoordinatedThread(thread.id, async () => {
          const fresh = await hub.thread(thread.id);
          const lead = currentLiveLead(fresh);
          if (lead?.name === target.name) {
            await deliver(hub, fresh, lead, { coordinated: true, successionOnly, split: queued, expectedEntry });
          }
        }).catch(() => {}).then(async () => {
          for (const job of queued?.jobs || []) await runSplitJob(hub, job).catch(() => {});
        });
      });
    }
    if (reserved) return false;
  }
  if (successionOnly || !canDeliver(hub, thread, target, midTurn)) return false;
  const pending = splitState(hub).inflight.get(thread.id);
  if (next.source !== 'consultation' && pending && (split || pending.name === target.name)) return false;
  const transfers = require('../typing-transfers.js');
  const admission = transfers.admittedAttempt(thread, target, next);
  if (admission && transfers.needsHold(admission, await transfers.queryAttempt(hub, admission))) {
    if (transfers.hold(thread, target, next)) await hub.save(thread);
    if (target.queue?.length) setImmediate(() => wakeOrdinary(hub, thread.id, target.name).catch(() => {}));
    return false;
  }
  // Newer input may start a turn only after the inheritance has been seen to end.
  if (target.inheriting && !midTurn) planning.adopt(hub, thread);
  if (next.restart_context && !next.submit_id && !next._lead_input) {
    refreshRestartContextEntry(hub, thread, target);
  }
  if (next.source === 'follow_update') {
    const followDelivery = require('../project-follow-delivery.js');
    if (!(Number(target.follow_update_protocol) >= followDelivery.PROTOCOL_VERSION)) return false;
    const proto = await followDelivery.checkMachineProtocol(hub, thread);
    if (!proto.ok) {
      if (proto.changed) await hub.save(thread);
      return false;
    }
  } else if (!await require('../linear-comment-delivery.js').gateDelivery(hub, thread, target, next)) return false;
  const enrollable = next.source !== 'consultation' && leadInput.isEnrollableLead(thread, target);
  let pinLegacy = false;
  if (next._lead_input?.protocol === 'enrolled') {
    if (!enrollable) return false;
    const enrollment = await leadInput.ensureEnrollment(hub, thread, target, { isCompacting, admission: split?.status });
    if (enrollment.mode !== 'enrolled') return false;
    return deliverEnrolled(hub, thread, target, next, { midTurn, admissionStatus: enrollment.status || null, split });
  }
  if (enrollable && next._lead_input?.protocol === 'legacy' && midTurn) {
    return false;
  }
  if (enrollable && next._lead_input?.protocol !== 'legacy') {
    const enrollment = await leadInput.ensureEnrollment(hub, thread, target, { isCompacting, admission: split?.status });
    if (enrollment.mode === 'pending' || enrollment.mode === 'deferred') {
      return false;
    }
    if (enrollment.mode === 'legacy') {
      if (midTurn) {
        if (!canDeliver(hub, thread, target, false)) return false;
        midTurn = false;
      }
      pinLegacy = !next._lead_input;
    } else if (enrollment.mode === 'enrolled') {
      return deliverEnrolled(hub, thread, target, next, { midTurn, admissionStatus: enrollment.status || null, split });
    }
  }
  if (next.source === 'follow_update' && !next._lead_input) {
    pinLegacy = true;
  }
  const existingLegacyPin = next._lead_input?.protocol === 'legacy' ? next._lead_input : null;
  const guardedResume = target.hook_transport === 'structured-stop' && target.managed_turn_guard
    && next.source === 'app' && next.text === 'Continue.';
  const managedEligible = next.source !== 'follow_update' && !next.restart_context && !midTurn && (isManagedTurnEligibleSession(thread, target) || guardedResume);
  if (await startWatchedDelivery(hub, thread, target, next, { managedEligible, coordinated, midTurn })) return false;
  const retryState = next._managed_retry && next._managed_retry.session === target.name ? next._managed_retry : null;
  if (existingLegacyPin && existingLegacyPin.state !== 'no_effect' && existingLegacyPin.state !== 'unsent' && !retryState?.managed_ambiguous) {
    return false;
  }
  let backfilledLegacyPin = false;
  if (existingLegacyPin && existingLegacyPin.text === undefined) {
    if (retryState?.text !== undefined) {
      existingLegacyPin.text = retryState.text;
      if (retryState.style_version !== undefined) existingLegacyPin.style_version = retryState.style_version;
      backfilledLegacyPin = true;
    } else {
      return false;
    }
  }
  const savedPayload = existingLegacyPin ?? retryState;
  const baseText = savedPayload ? savedPayload.text : require('../project-lead-attachments.js').deliveryText(next.text, next.attachments);
  let { submitted, deliveredStyleVersion } = await loadStyleTrailer(hub, target, next, savedPayload, baseText);
  if (midTurn && target.managed_turn_generation !== undefined) {
    delete target.managed_turn_generation;
    await hub.save(thread);
  }
  // Submission is the acknowledgement.  Do not discard a message or mark the session busy
  // until the machine accepted it; a transient service failure must leave it retryable.
  const hadSubmitId = Boolean(next.submit_id) && (!next._managed_retry || next._managed_retry.session === target.name);
  const wasLegacyNoEffect = existingLegacyPin?.state === 'no_effect';
  const hadAmbiguous = Boolean(
    retryState?.ambiguous
    || (hadSubmitId && !wasLegacyNoEffect),
  );
  const isFollowUpdate = next.source === 'follow_update';
  if (!hadSubmitId && !isFollowUpdate) {
    delete next._managed_retry;
    next.submit_id = crypto.randomUUID();
  }
  const cli = target.cli || cliOf(target.provider);
  const handoff = !special(thread) && next.attribution === 'project-lead' && next.handoff_operation_id
    && thread.project_lead_handoff_receipts?.[next.handoff_operation_id]?.message_id === next.id;
  const directProjectFile = thread.project_lead && !next.attribution;
  const deliveryMarker = !managedEligible && !thread.assistant && (directProjectFile || handoff) && target.role === 'lead'
    && next.source === 'user' && next.attachments?.length
    && next.attachments.every(item => item?.ref && item.file && typeof item.path === 'string' && item.path)
    && cli && connectors.hub(cli).fileDeliveryMarker;
  const priorDelivery = next._file_delivery;
  if (priorDelivery && (!deliveryMarker || priorDelivery.submit_id !== next.submit_id
    || priorDelivery.session !== target.name || priorDelivery.machine !== thread.machine
    || priorDelivery.thread !== thread.id || priorDelivery.entry_id !== next.id
    || priorDelivery.session_instance !== (target.session_instance ?? null))) return false;
  // A submit with an unknown legacy outcome must replay its original bytes.
  const reserveFileDelivery = deliveryMarker && !hadSubmitId;
  const correlation = reserveFileDelivery ? crypto.randomBytes(24).toString('hex') : null;
  const marker = correlation ? deliveryMarker(correlation) : '';
  if (marker) submitted += marker;
  const followRecord = (isFollowUpdate || next.source === 'linear-comment') ? null : followThrough.reserve(thread, target, next, { retrying: hadSubmitId, midTurn });
  const show = (isFollowUpdate || next.source === 'linear-comment') ? 'private' : followThrough.publication(thread, target, next, { midTurn });
  const unmarked = submitted;
  let followUpdateDelegated = Boolean(savedPayload?.follow_update_delegated);
  let delegatedTargets = Array.isArray(savedPayload?.delegated_targets) ? savedPayload.delegated_targets : [];
  let scheduleRunId = savedPayload?.schedule_run_id;
  if (priorDelivery) {
    submitted = priorDelivery.payload;
    deliveredStyleVersion = priorDelivery.style_version;
  } else if (isFollowUpdate && !savedPayload) {
    const reserved = await require('../project-follow-delivery.js').reserveForDelivery(hub, thread, target, next);
    if (!reserved.ok) {
      await hub.save(thread);
      return false;
    }
    submitted = reserved.submitted;
    followUpdateDelegated = Boolean(reserved.follow_update_delegated);
    delegatedTargets = Array.isArray(reserved.delegated_targets) ? reserved.delegated_targets : [];
    scheduleRunId = reserved.schedule_run_id;
  } else if (!savedPayload && next.submit_id) {
    submitted = publishSubmission(thread, target, next, followRecord, submitted, show);
  }
  const marked = priorDelivery?.marked ?? (Boolean(followRecord) || typeof next.private === 'boolean' || submitted !== unmarked);
  if (reserveFileDelivery) {
    next.raw_text ??= next.text;
    next._file_delivery = {
      thread: thread.id, machine: thread.machine, session: target.name,
      session_instance: target.session_instance ?? null, entry_id: next.id, submit_id: next.submit_id,
      correlation, payload: submitted, marked, style_version: deliveredStyleVersion,
    };
  }
  const submittedAt = new Date().toISOString();
  let legacyTransitionToDispatch = false;
  const now = new Date().toISOString();
  if (pinLegacy) {
    next._lead_input = {
      id: next.submit_id,
      protocol: 'legacy',
      machine: thread.machine,
      session: target.name,
      session_instance: target.session_instance ?? null,
      pane_generation: target.pane_generation ?? null,
      account: target.account ?? null,
      kind: next.source,
      intent: (midTurn || next.send_now_priority) ? 'send_now' : 'ordinary',
      ...(isFollowUpdate && followUpdateDelegated ? { follow_update_delegated: true, delegated_targets: delegatedTargets, ...(scheduleRunId ? { schedule_run_id: scheduleRunId } : {}) } : {}),
      text: submitted,
      ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
      entry_id: next.id,
      state: isFollowUpdate ? 'reserved' : 'possible_dispatch',
      reserved_at: now,
      dispatched_at: now,
    };
  } else if (existingLegacyPin) {
    existingLegacyPin.state = isFollowUpdate ? 'reserved' : 'possible_dispatch';
    delete existingLegacyPin.typing_refusal;
    existingLegacyPin.dispatched_at = now;
    legacyTransitionToDispatch = true;
  }
  const pinNotice = next.source === 'helper_recovery_notice' && next._helper_notice_dispatch?.id !== next.submit_id;
  if (pinNotice) next._helper_notice_dispatch = helperRecovery.dispatchCoordinates(thread, target, next);
  const splitOrdinary = split && (split.manual || (!midTurn && !next.send_now_priority)) && !next.restart_context
    && next.source !== 'consultation' && (target.role !== 'lead' || currentLiveLead(thread)?.name === target.name);
  const linearCommentFresh = next.source === 'linear-comment' && !hadSubmitId && !existingLegacyPin;
  if (pinNotice || reserveFileDelivery || (splitOrdinary && !hadSubmitId) || (marked && next.source !== 'consultation') || pinLegacy || legacyTransitionToDispatch || backfilledLegacyPin || (!hadSubmitId && (protectedLead || (!special(thread) && target.role === 'lead') || next.restart_context) && next.source !== 'consultation')) await hub.save(thread);
  const guard = managedEligible && target.managed_turn_guard
    ? { generation: target.managed_turn_guard.generation, delivery_id: target.managed_turn_guard.delivery_id }
    : undefined;
  const details = {
    submitted, deliveredStyleVersion, hadSubmitId, hadAmbiguous, managedEligible,
    protectedLead, midTurn, marked, followRecord, show, submittedAt,
  };
  const request = {
    id: next.submit_id, name: target.name, machine: thread.machine,
    text: submitted, guard, midTurn,
    managedEligible, managedAmbiguous: retryState?.managed_ambiguous,
    restartContext: next.restart_context,
    ...(isFollowUpdate ? {
      followUpdate: true,
      ...(next._lead_input?.follow_update_delegated ? { follow_update_delegated: true } : {}),
      session_instance: target.session_instance ?? null,
      pane_generation: target.pane_generation ?? null,
      account: target.account ?? null,
    } : {}),
  };
  if (splitOrdinary) {
    const job = {
      threadId: thread.id, machine: thread.machine, name: target.name, legacy: { request, details },
      projectDispatch: thread.project_lead ? { machine: thread.machine, project: thread.project } : null,
      ...(linearCommentFresh ? { linearCommentFresh: true } : {}),
      fence: {
        submit_id: next.submit_id, entry_id: next.id,
        session_instance: target.session_instance ?? null, pane_generation: target.pane_generation ?? null,
        restart_attempt: target.restart_attempt ?? null, protocol: next._lead_input?.protocol,
        state: next._lead_input?.state,
      },
    };
    splitState(hub).inflight.set(thread.id, job);
    split.jobs.push(job);
    return false;
  }
  let outcome;
  if (next.source === 'consultation') {
    const payload = { text: submitted, submit_id: next.submit_id, ...(midTurn ? { mid_turn: true } : {}) };
    try {
      const result = await require('../consultation.js').submit(hub, thread, target, next, payload);
      if (result === null) {
        target.queue.shift(); thread.queues[target.name] = target.queue;
        quiet.headLeft(thread, target, next, hub);
        await hub.save(thread);
        return deliver(hub, thread, target, { midTurn });
      }
      outcome = { submitResult: result };
    } catch (error) { outcome = { error }; }
  } else {
    outcome = await dispatchLegacyAttempt(hub, thread, target, next, request, linearCommentFresh);
  }
  if (Object.hasOwn(outcome, 'linearCommentVerdict')) return require('../linear-comment-delivery.js').settleUnsentFresh(hub, thread, target, next, outcome.linearCommentVerdict);
  return applyLegacyResult(hub, thread, target, next, details, outcome, { split: false });
}

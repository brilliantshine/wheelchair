'use strict';
// Retry waiting messages on a timer
module.exports = { needsQueueRetry, retryQueues };
const leadInput = require('../lead-input.js');
const { isCompacting, isManagedTurnEligibleSession, isValidGeneration, canDeliver, deliveryBlockReason } = require('./delivery-gates');
const { event } = require('./event');
const succession = require('../succession.js');
const helperRecovery = require('../helper-recovery.js');
const planning = require('../planning.js');
const { comparisonAttemptsToClose, retryVerifierRegistrations, closeComparisonAttempts, retryComparisonOmissions } = require('./verifier-recovery');
const { hasNativeUsageHold, checkNativeUsageHold, settleExpiredLimit } = require('./usage-holds');
const { readSnapshotForWork, readThreadForWork, retirementFenced } = require('./work-reads');
const { settleMatchedReport } = require('./reports');
const { currentLiveLead } = require('../lead-recipient.js');
const projectLead = require('../project-lead.js');
const { splitState, collectTurnInput, runSplitJob } = require('./delivery-wakes');
const { reconcileLeadThread } = require('./reconcile');
const { tickMessageStart } = require('./message-watch');
const { deliverInitialization } = require('./deliver-enrolled');
const leadRecovery = require('../lead-recovery.js');
const { applyProjectTools } = require('./tool-status');
const { enqueue } = require('./queue');
const { deliver } = require('./deliver');
const turnInput = require('../turn-input.js');


function canRecover(hub, thread, target) {
  const hasRetainedTurn = Boolean(leadInput.hasUnsettledCompletionHold(thread, target));
  const blockedByHold = Boolean(
    isCompacting(target)
    || target.switching
    || target.recovery
    || target.pending_submit_reconcile
    || target.permission_open
    || target.needs_open
    || target.restart_hold
    || target.retain_queue
    || Number.isInteger(target.awaiting_turn_end_seq)
    || (target.limited_until && Date.parse(target.limited_until) > Date.now()),
  );
  return Boolean(
    isManagedTurnEligibleSession(thread, target)
    && !require('../handoff.js').frozen(hub, thread)
    && target.live
    && target.ready
    && target.turn_ended === false
    && isValidGeneration(target.managed_turn_generation)
    && !blockedByHold
    && (target.queue?.length || hasRetainedTurn || target.managed_turn_retry_generation === target.managed_turn_generation)
  );
}

async function recoverManagedTurn(hub, thread, target) {
  if (!canRecover(hub, thread, target)) return false;
  const gen = target.managed_turn_generation;
  let result;
  try {
    result = await hub.call(
      thread.machine,
      `/v1/managed-turns/${encodeURIComponent(target.name)}/recover`,
      'POST',
      { generation: gen },
      10_000,
    );
  } catch {
    return false;
  }
  const completion = result?.completion;
  if (!completion || !isValidGeneration(completion.delivery_id) || !Number.isInteger(completion.turn_end_seq)) return false;
  if (completion.type !== 'turn-ended' || completion.session !== target.name || completion.generation !== gen) return false;
  if (!target.live || !target.ready || target.turn_ended !== false || target.managed_turn_generation !== gen) return false;
  require('../delivery-status.js').captureCompletionProof(hub, thread, target, { seam: 'managed', completion });
  await event(hub, { ...completion, thread_id: thread.id }, new Date().toISOString(), { recovered: true, deliver: false, thread });
  return true;
}

function needsQueueRetry(thread) {
  if (!thread || !Array.isArray(thread.sessions)) return false;
  if (succession.needsReconcile(thread) || succession.needsGatedReconcile(null, thread)) return true;
  if (thread.archived) return false;
  if (thread._queued_start || thread._peer_outbox?.length || helperRecovery.needsWork(thread)) return true;
  if (require('../report-lookup.js').needsWork(thread)) return true;
  if (thread._deferred_completions?.length || planning.needsWork(thread)) return true;
  if ((thread.comparison_rounds || []).some(round => (round._registrations || []).some(item => item.state === 'pending'))) return true;
  if ((thread.comparison_rounds || []).some(round => round.slots?.some(slot => slot.omission?.state === 'pending'))) return true;
  if (comparisonAttemptsToClose(thread).length) return true;
  return thread.sessions.some((target) => {
    if (!target) return false;
    if (target._message_start || target._message_start_acks?.length) return true;
    if (target.init_gate?.state === 'pending' || succession.gatedRecoveryPending(thread, target)) return true;
    if (target.role === 'lead' && (
      leadInput.hasUnresolvedSessionReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target)
      || target.deferred_switch || (!target.live && leadInput.hasInheritedPermissionHold(thread, target))
      || target._follow_update_turn?.state === 'active'
      || target._follow_update_detached?.some(leadInput.hasUnresolvedEntryReceipt)
    )) return true;
    if (target.transport === 'native' && (
      leadInput.hasUnresolvedSessionReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target)
    )) return true;
    if (target.restart_hold) return false;
    if (target.live && (target.recovery || target.pending_submit_reconcile || target.limit_resume === true || hasNativeUsageHold(target))) return true;
    if (target.managed_turn_guard) return true;
    if (target.live && target.turn_ended === false && isValidGeneration(target.managed_turn_generation)
      && target.managed_turn_retry_generation === target.managed_turn_generation) return true;
    return Boolean(target.live && target.queue?.length);
  });
}

// Retry only queues that could have accepted a message now. Each thread gets its existing
// lock, and one bad machine must not stop the timer from reaching another thread.
const queueRetrySlots = new WeakMap();
const MAX_QUEUE_RETRY_SLOTS = 32;
async function retryQueues(hub) {
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'queue_retry')
    : (await hub.allThreads()).filter(needsQueueRetry).map((thread) => thread.id);
  let state = queueRetrySlots.get(hub);
  if (!state) { state = { slots: new Map(), cursor: 0 }; queueRetrySlots.set(hub, state); }
  const { slots } = state;
  const offset = candidateIds.length ? state.cursor % candidateIds.length : 0;
  const ordered = candidateIds.slice(offset).concat(candidateIds.slice(0, offset));
  state.cursor = candidateIds.length ? (offset + MAX_QUEUE_RETRY_SLOTS) % candidateIds.length : 0;
  await Promise.all(ordered.map((id) => {
    if (slots.has(id)) return null;
    if (slots.size >= MAX_QUEUE_RETRY_SLOTS || hub.isThreadLocked?.(id)) return null;
    const work = (async () => {
      try {
        const snapshot = await readSnapshotForWork(hub, id);
        if (snapshot) await Promise.all([
          require('../peer-log.js').retry(hub, snapshot),
          require('../report-lookup.js').retry(hub, id, snapshot, settleMatchedReport),
          retryVerifierRegistrations(hub, id, snapshot),
          closeComparisonAttempts(hub, id, snapshot),
          retryComparisonOmissions(hub, id, snapshot),
        ]);
        const lead = snapshot && currentLiveLead(snapshot);
        if (lead?._native_stop && !lead._native_stop.ack) require('../native-control').schedule(hub, id, lead._native_stop.id);
        if (lead?.ready && lead.transport !== 'native' && lead.turn_ended === false && lead.queue?.length) {
          await require('../delivery-status.js').probeCompletionProof(hub, snapshot, lead);
        }
        if (snapshot && succession.needsReconcile(snapshot)) await succession.reconcile(hub, id, snapshot._succession.attempt_id);
        if (snapshot && succession.needsGatedReconcile(hub, snapshot)) await succession.reconcileGated(hub, id);
        const split = { jobs: [], notices: [] };
        let followReconcileWake = false;
        try {
          await hub.withCoordinatedThread(id, async () => {
            const thread = await readThreadForWork(hub, id);
            if (!thread || thread.archived) return;
            if (thread._queued_start) return projectLead.startQueued(hub, thread);
            const pendingOrdinary = splitState(hub).inflight.get(id);
            const reconciled = await reconcileLeadThread(hub, thread, { pendingOrdinary });
            if (reconciled && thread.project_lead) followReconcileWake = true;
            if (await retirementFenced(hub, thread)) return;
            if (await helperRecovery.reconcile(hub, thread)) await hub.save(thread);
            const lead = thread.sessions.find(target => target.name === thread.active_lead);
            if (succession.gatedRecoveryPending(thread, lead)) await hub.save(thread);
            for (const target of thread.sessions) {
              if (!target._helper_stop_pending && (target._message_start || target._message_start_acks?.length)
                  && (!helperRecovery.terminal(target) || target._message_start?.ack_pending || target._message_start_acks?.length)) await tickMessageStart(hub, thread, target);
              if (target.init_gate?.state === 'pending') await deliverInitialization(hub, thread, target);
              if (target.name !== pendingOrdinary?.name && !target.restart_hold && !succession.blocksDelivery(thread, target)) {
                if (target.live && target.recovery) {
                  await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
                } else if (target.live && target.pending_submit_reconcile) {
                  const subReconcile = await leadRecovery.reconcileQueuedSubmits(hub, thread, target);
                  if (!subReconcile.unresolved) {
                    delete target.pending_submit_reconcile;
                    await hub.save(thread);
                  } else if (subReconcile.changed) {
                    await hub.save(thread);
                  }
                }
                const previous = thread._succession;
                const ownedReset = target.limited_until && previous?.predecessor === target.name
                  && previous.limit_owned?.limited_until === target.limited_until;
                if (target.live && hasNativeUsageHold(target)) await checkNativeUsageHold(hub, thread, target);
                else if (ownedReset || target.managed_turn_guard || target.limit_resume !== undefined) await settleExpiredLimit(hub, thread, target, { deliver: false });
                if (canRecover(hub, thread, target)) await recoverManagedTurn(hub, thread, target);
                if (!await collectTurnInput(hub, thread, target, split)
                    && canDeliver(hub, thread, target, false, Boolean(succession.ownedLimit(thread, target)))) {
                  await deliver(hub, thread, target, { coordinated: true, split });
                }
              }
              const blockReason = deliveryBlockReason(hub, thread, target, false, Boolean(succession.ownedLimit(thread, target)));
              const watchdogChanged = await require('../delivery-checks.js').checkQueueWatchdog(hub, thread, target, {
                canDeliver: !blockReason,
                blockReason,
                isCompacting,
              });
              if (watchdogChanged) await hub.save(thread);
            }
          });
        } finally {
          // The machine call runs only after the thread lock is released.
          for (const notice of split.notices) turnInput.sendNotice(hub, notice.thread, notice.name, notice.body);
          for (const job of split.jobs) await runSplitJob(hub, job).catch(() => {});
          if (followReconcileWake && !split.jobs.length && !hub.closed) {
            setImmediate(() => { if (!hub.closed) require('../project-follow-delivery.js').schedule(hub, id); });
          }
        }
      } catch {
        // The next interval retries this queue; timer failures never escape the hub.
      }
    })().finally(() => slots.delete(id));
    slots.set(id, work);
    return work;
  }));
}

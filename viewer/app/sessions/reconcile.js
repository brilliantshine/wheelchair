'use strict';
// Restore threads after an app restart
module.exports = { reconcileLeadThread, reconcileStartup };
const { retirementFenced } = require('./work-reads');
const { event } = require('./event');
const leadInput = require('../lead-input.js');
const { confirmOriginalStopped } = require('./stop');
const leadRecovery = require('../lead-recovery.js');
const { currentLiveLead } = require('../lead-recipient.js');
const followThrough = require('../follow-through.js');
const { migrateSettledEndedLeadQueues } = require('./queue');
const succession = require('../succession.js');
const { tryDeferredAutoSwitch } = require('./switching');
const planning = require('../planning.js');
const { deliverInitialization } = require('./deliver-enrolled');


async function reconcileLeadThread(hub, thread, { pendingOrdinary } = {}) {
  const liveRestart = require('../live-restart.js');
  let changed = false;
  const retirementFence = await retirementFenced(hub, thread);
  const applyCompletion = async (h, t, target, completion, receiptSubmitId = null) => {
    return event(h, { ...completion, thread_id: t.id }, new Date().toISOString(), { deliver: false, thread: t, skipDefer: true, receiptSubmitId });
  };
  const applyReceiptCompletion = async (h, t, target, completion, receipt, receiptSubmitId = null, settlingEntryId = null, settlingEntrySource = null) => {
    const sameEndedTurn = receipt?.turn_state === 'ended' && receipt.turn_id && receipt.turn_id === (completion.receipt_turn_id || completion.turn_id);
    return event(h, { ...completion, thread_id: t.id }, new Date().toISOString(), { deliver: false, thread: t, skipDefer: true, skipFollowBoundary: Boolean(sameEndedTurn), receiptResult: true, receiptSubmitId, settlingEntryId, settlingEntrySource });
  };

  for (const target of thread.sessions || []) {
    if (target.role !== 'lead' && target.transport !== 'native') continue;
    // The live ordinary dispatch still owns this reservation. A compatibility receipt
    // can show the paste before the submit reply delivers its managed turn generation.
    if (target.name === pendingOrdinary?.name) continue;
    if (target.role === 'lead') {
      const queue = target.queue?.length ? target.queue : (thread.queues?.[target.name] || []);
      const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target)
        && !liveRestart.isEndedRestartIdentity(thread, target.name);
      const hasConfirmedStopWork = target.legacy_completion_hold
        || inheritedPermissionHold
        || queue.some(entry => entry?._lead_input?.protocol === 'legacy' && entry._lead_input.state === 'no_effect');
      if (hasConfirmedStopWork && target.live === false && target.ended_at
          && await confirmOriginalStopped(hub, thread, target)) {
        if (inheritedPermissionHold) {
          liveRestart.closeSessionHolds(thread, target.name);
          changed = true;
        }
        if (leadInput.retireStoppedLegacyHold(target, thread)) changed = true;
      }
    }
    const res = await leadInput.reconcileSessionReceipts(hub, thread, target, {
      retired: retirementFence,
      applyCompletion: applyReceiptCompletion,
      reconcileLegacyEntry: async (h, t, tgt, entry) => {
        if (entry?._managed_retry && (entry._lead_input?.protocol !== 'legacy' || entry._managed_retry.managed_ambiguous) && !tgt.pending_submit_reconcile && !tgt.recovery && tgt.live && !retirementFence) {
          return { changed: false, unresolved: false };
        }
        return leadRecovery.reconcileLegacySubmit(h, t, tgt, entry, {
          allowUnknownClear: Boolean(
            !retirementFence && leadRecovery.isProtectedLead(tgt)
            && entry?._lead_input?.protocol !== 'legacy'
            && (tgt.live || tgt.pending_submit_reconcile || tgt.recovery),
          ),
        });
      },
    });
    if (res.changed) changed = true;

    if (target.role === 'lead' && !target.live && target.active_submit_id && await leadRecovery.refreshActiveSubmit(hub, thread, target)) {
      changed = true;
    }

    if (await leadInput.reconcileCompletionHold(hub, thread, target, { applyCompletion })) {
      changed = true;
    }

    if (target.role === 'lead' && target._follow_update_turn?.state === 'active'
        && await require('../project-follow-delivery.js').reconcileActiveTurn(hub, thread, target)) {
      changed = true;
    }
  }

  if (Array.isArray(thread._deferred_completions) && thread._deferred_completions.length) {
    const remaining = [];
    for (const item of thread._deferred_completions) {
      const tgt = thread.sessions.find((s) => s.name === item.payload?.session);
      if (tgt && leadInput.hasUnresolvedEnrolledReceipt(thread, tgt)) {
        remaining.push(item);
        continue;
      }
      await event(hub, { ...item.payload, thread_id: thread.id }, item.received_at || new Date().toISOString(), { deliver: false, thread, skipDefer: true });
      changed = true;
    }
    if (remaining.length) thread._deferred_completions = remaining;
    else if (thread._deferred_completions) { delete thread._deferred_completions; changed = true; }
  }

  if (retirementFence) {
    if (changed) await hub.save(thread);
    return changed;
  }

  if (liveRestart.settleReplacedPermissionHolds(thread, currentLiveLead(thread))) changed = true;
  const replacement = currentLiveLead(thread);
  if (replacement && !leadInput.hasUnresolvedOtherLead(thread, replacement.name)
      && followThrough.records(thread).some((record) => record.lead !== replacement.name && record.state !== 'settled')) {
    // A late receipt may establish the old lead's answer after restart was requested.
    // Weigh that answer before transferring ownership or refreshing the queued context.
    const before = JSON.stringify(thread.follow_through);
    await followThrough.settleOutgoing(hub, thread);
    followThrough.transfer(thread, replacement.name);
    if (JSON.stringify(thread.follow_through) !== before) changed = true;
  }
  if (migrateSettledEndedLeadQueues(hub, thread)) {
    changed = true;
  }

  for (const target of thread.sessions || []) {
    if (target.role !== 'lead' || !target.deferred_switch) continue;
    if (target.name === pendingOrdinary?.name) continue;
    if (succession.blocksDelivery(thread, target) || succession.ownedLimit(thread, target)) continue;
    if (await leadInput.evaluateDeferredSwitch(hub, thread, target, { trySwitch: tryDeferredAutoSwitch })) {
      changed = true;
    }
  }

  planning.reconcile(hub, thread);
  if (planning.adopt(hub, thread)) changed = true;

  if (changed) await hub.save(thread);
  return changed;
}

async function reconcileStartup(hub) {
  const threads = await hub.allThreads();
  for (const listed of threads) {
    if (listed.archived) continue;
    if (succession.needsReconcile(listed)) await succession.reconcile(hub, listed.id, listed._succession.attempt_id);
    if (succession.needsGatedReconcile(hub, listed)) await succession.reconcileGated(hub, listed.id);
    await hub.withThread(listed.id, async () => {
      const thread = await hub.thread(listed.id);
      if (thread.archived) return;
      await reconcileLeadThread(hub, thread);
      const lead = currentLiveLead(thread);
      if (lead?.init_gate?.state === 'pending') await deliverInitialization(hub, thread, lead);
      if (succession.gatedRecoveryPending(thread, lead)) await hub.save(thread);
    }).catch(() => {});
  }
}

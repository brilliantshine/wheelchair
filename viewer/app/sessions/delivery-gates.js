'use strict';
// Decide whether a message may be sent now
const connectors = require('../../../connectors');
const { special } = require('../assistant.js');
const leadInput = require('../lead-input.js');
const succession = require('../succession.js');
const followThrough = require('../follow-through.js');
const { REFUSAL_RECOVERY_SOURCE, isRealQueuedInput, EMPTY_TURN_RECOVERY_SOURCE } = require('./follow-up-prompts');
const quiet = require('../quiet.js');

const COMPACT_HOLD_TIMEOUT_MS = 300_000;

function isCodexSession(target) {
  const manifest = (target?.cli && connectors.manifest(target.cli)) || (target?.provider && connectors.byProvider(target.provider));
  return Boolean(manifest?.cli && connectors.hub(manifest.cli)?.managedTurnRecovery === true);
}

function isManagedTurnEligibleSession(thread, target) {
  return Boolean(thread && target && !special(thread) && target.role === 'lead' && isCodexSession(target));
}

function needsRestartEndEvidence(target) {
  return Boolean(
    Number.isInteger(target.awaiting_turn_end_seq)
    || (target.queue || []).some((entry) => entry.restart_context === true && Boolean(entry.submit_id))
  );
}

function isCompacting(target) {
  if (!target.compacting) return false;
  if (Date.now() - Date.parse(target.compacting_since || 0) < COMPACT_HOLD_TIMEOUT_MS) return true;
  target.compacting = false;
  delete target.compacting_since;
  return false;
}
function held(target) {
  return Boolean(target.native_limit || isCompacting(target) || target.switching || target.recovery || target.pending_submit_reconcile || target.permission_open || target.needs_open || target.restart_hold || target.retain_queue || leadInput.hasUnsettledCompletionHold(null, target) || Number.isInteger(target.awaiting_turn_end_seq) || (target.limited_until && Date.parse(target.limited_until) > Date.now()));
}

function isLegacyAmbiguousHead(head) {
  return Boolean(
    head?._lead_input?.protocol === 'legacy'
    && head._lead_input.state !== 'no_effect'
    && head._lead_input.state !== 'unsent'
    && !head._managed_retry?.managed_ambiguous,
  );
}

// `midTurn` skips only the wait for the turn to end; a held or unready session still waits.
function deliveryBlockReason(hub, thread, target, midTurn = false, ignoreLimit = false, revalidatingSuccession = false, { head = target.queue?.[0], ignoreRetainQueue = false } = {}) {
  const hasAmbiguousRetry = Boolean(head?.submit_id && head._managed_retry?.ambiguous && head._managed_retry.session === target.name);
  const legacyAmbiguousHead = isLegacyAmbiguousHead(head);
  const foreignUnresolvedHead = Boolean(head?._lead_input?.session && head._lead_input.session !== target.name && leadInput.hasUnresolvedEntryReceipt(head));
  const hasRestartContextHold = Boolean(
    target.active_completion_hold?.is_restart_context === true
    || Object.values(target.active_turns || {}).some((rec) => rec?.is_restart_context === true),
  );
  const blockedByCompletionHold = Boolean(
    leadInput.hasUnsettledCompletionHold(thread, target)
    && (!midTurn || target.active_completion_hold?.ended_awaiting_completion || hasRestartContextHold),
  );
  const followDelivery = require('../project-follow-delivery.js');
  const blockedByFollowUpdate = head?.source === 'follow_update'
    ? (midTurn || followDelivery.blocksDelivery(hub, thread, target, head))
    : (Boolean(head) && followDelivery.blocksOrdinaryDelivery(hub, thread, target));
  if (require('../handoff.js').frozen(hub, thread)) return 'handoff.frozen';
  if (thread._archive_input_hold) return 'archive_input_hold';
  if (blockedByFollowUpdate) return 'follow_update';
  if (!revalidatingSuccession && succession.blocksDelivery(thread, target)) return 'succession';
  if (target.role === 'lead' && leadInput.hasUnresolvedOtherLead(thread, target.name)) return 'unresolved_other_lead';
  if (foreignUnresolvedHead) return 'foreign_unresolved_head';
  if (!target.live) return 'not_live';
  if (target._helper_stop_pending) return 'helper_stop_pending';
  if (!target.ready) return 'not_ready';
  if (!target.turn_ended && !midTurn) return 'turn_active';
  if (!midTurn && !head?.send_now_priority && target.prompt_hold) return 'prompt_hold';
  if (isCompacting(target)) return 'compacting';
  if (target._native_stop) return 'stopping';
  if (target.native_limit) return 'native_limit';
  if (target.switching) return 'switching';
  if (target.recovery) return 'recovery';
  if (target.pending_submit_reconcile) return 'pending_submit_reconcile';
  if (target.permission_open) return 'permission_open';
  if (target.needs_open) return 'needs_open';
  if (target.restart_hold) return 'restart_hold';
  if (target.retain_queue && !ignoreRetainQueue && !(midTurn && target._message_start_gate === target._message_start?.chain_id && target._message_start_gate)) return 'retain_queue';
  if (blockedByCompletionHold) return 'completion_hold';
  if (Number.isInteger(target.awaiting_turn_end_seq)) return 'awaiting_turn_end_seq';
  if (!ignoreLimit && target.limited_until && Date.parse(target.limited_until) > Date.now()) return 'limited_until';
  if (!midTurn && target.managed_turn_guard?.superseded && !hasAmbiguousRetry) return 'managed_turn_guard.superseded';
  if (!head) return 'no_head';
  if (legacyAmbiguousHead) return 'legacy_ambiguous_head';
  if (leadInput.isPermanentNoEffect(head._lead_input)) return 'lead_input.no_effect';
  if (head._lead_input?.state === 'queued') return 'lead_input.queued';
  return null;
}

function canDeliver(hub, thread, target, midTurn = false, ignoreLimit = false, revalidatingSuccession = false, { head = target.queue?.[0], ignoreRetainQueue = false } = {}) {
  return !deliveryBlockReason(hub, thread, target, midTurn, ignoreLimit, revalidatingSuccession, { head, ignoreRetainQueue });
}

function isValidGeneration(value) {
  return typeof value === 'string' && value.length > 0;
}

async function filterDeliveryHead(hub, thread, target, midTurn = false) {
  if (target.queue?.some((entry) => entry.follow?.carried)) {
    target.queue = followThrough.firstLast(thread, target.queue);
    (thread.queues ||= {})[target.name] = target.queue;
  }
  let dropped = false;
  while (target.queue?.length) {
    const head = target.queue[0];
    const obsoleteGroup = thread.project_lead && head.auto_group === true && require('../project-lead.js').hasPendingUserDecision(thread);
    const invalidConsultation = head.source === 'consultation' && (!hub.consultations.has(head.request_id) || Date.now() >= head.deadline);
    const linearCommentDelivery = require('../linear-comment-delivery.js');
    const pinnedFollow = head._lead_input && head._lead_input.state !== 'no_effect' && leadInput.hasUnresolvedEntryReceipt(head);
    const linearCommentEligibility = linearCommentDelivery.isLinearCommentEntry(head) && !pinnedFollow
      ? await linearCommentDelivery.canDeliver(hub, thread, target, head)
      : null;
    const staleLinearComment = linearCommentDelivery.isLinearCommentEntry(head) && !pinnedFollow
      && linearCommentEligibility === false
      && linearCommentDelivery.canDropStaleEntry(head);
    const staleFollow = head.source === followThrough.SOURCE && !pinnedFollow && !followThrough.mayDispatch(thread, target, head, { midTurn });
    const staleRefusal = head.source === REFUSAL_RECOVERY_SOURCE && !pinnedFollow && (
      midTurn || !target.live || target.finished || target._native_stop || target.restart_hold
      || succession.gateClosed(target) || thread.archived || thread._archive_input_hold
      || !head._refusal_origin
      || head._refusal_origin.session_instance !== target.session_instance
      || head._refusal_origin.pane_generation !== target.pane_generation
      || target.queue.some((entry) => entry !== head && isRealQueuedInput(entry))
    );
    const staleEmptyTurn = head.source === EMPTY_TURN_RECOVERY_SOURCE && !pinnedFollow && (
      midTurn || !target.live || target.finished || target._native_stop || target.restart_hold
      || succession.gateClosed(target) || thread.archived || thread._archive_input_hold
      || !head._empty_turn_origin
      || head._empty_turn_origin.session_instance !== target.session_instance
      || head._empty_turn_origin.pane_generation !== target.pane_generation
      || target.queue.some((entry) => entry !== head && isRealQueuedInput(entry))
    );
    const deferredUnreservedFollowUpdate = head.source === 'follow_update' && !head.submit_id && !head._lead_input
      && target.queue.some((entry) => entry.source !== 'follow_update');
    if (!obsoleteGroup && !invalidConsultation && !staleLinearComment && !staleFollow && !staleRefusal && !staleEmptyTurn && !deferredUnreservedFollowUpdate) break;
    if (staleFollow) followThrough.drop(thread, head);
    target.queue.shift(); thread.queues[target.name] = target.queue; dropped = true;
    quiet.headLeft(thread, target, head, hub);
  }
  if (dropped) await hub.save(thread);
}

async function hasSuccessionWork(hub, thread, predecessor) {
  await filterDeliveryHead(hub, thread, predecessor);
  return predecessor.queue?.[0]?.source !== 'consultation'
    && canDeliver(hub, thread, predecessor, false, Boolean(succession.ownedLimit(thread, predecessor)), true);
}
module.exports = { COMPACT_HOLD_TIMEOUT_MS, isCompacting, canDeliver, deliveryBlockReason, hasSuccessionWork, filterDeliveryHead, isManagedTurnEligibleSession, isValidGeneration, needsRestartEndEvidence, held };

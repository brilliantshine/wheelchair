'use strict';
// What the browser may see of an agent and its waiting messages
module.exports = { publicQueues, publicSession, refusedBeforeTypingWrite };
const helperRecovery = require('../helper-recovery.js');
const followThrough = require('../follow-through.js');
const { REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE } = require('./follow-up-prompts');
const { isPlanningNotice } = require('../planning-contract.js');
const leadInput = require('../lead-input.js');
const { publicContext, publicSteps } = require('../follow-through-publication.js');


const isPublicEntry = (entry) => !helperRecovery.privateEntry(entry) && !entry._idle_lead_reminder && !entry.private_comparison_report && !['consultation', 'initialize', followThrough.SOURCE, 'follow_update', 'linear-comment', REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE].includes(entry.source) && !isPlanningNotice(entry);

function refusedBeforeTypingWrite(entry) {
  const receipt = entry._lead_input;
  return Boolean(entry.submit_id && receipt?.id === entry.submit_id
    && receipt.state === 'no_effect' && receipt.typing_refusal === true);
}

function publicQueueEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const { _managed_retry, _lead_input, _send_now_boundary, _idle_lead_reminder, _message_start_submit, _message_sender, _helper_card_id, _refusal_origin, _empty_turn_origin, follow, follow_id, inherited, queue_key, linear_comment_ref, ...rest } = entry;
  const publicEntry = require('../project-lead-attachments.js').publicStructuredEntry(rest);
  if (entry.source === 'app' && !entry.quiet) delete publicEntry.about;
  // Keep the private reservation for retry. The app uses the public ID to mark uncertain delivery.
  if (_message_start_submit || refusedBeforeTypingWrite(entry)) delete publicEntry.submit_id;
  if (leadInput.isPermanentNoEffect(_lead_input)) {
    publicEntry.permanent_refusal = true;
    if (_lead_input.reason) publicEntry.refusal_reason = _lead_input.reason;
  }
  return publicContext(publicEntry);
}

function publicQueues(queues) {
  if (!queues || typeof queues !== 'object') return queues;
  return Object.fromEntries(
    Object.entries(queues).map(([name, queue]) => [
      name,
      Array.isArray(queue) ? queue.filter(isPublicEntry).map(publicQueueEntry) : queue,
    ]),
  );
}

function publicSession(session) {
  const { token, brief, pending_initial, pending_start, recovery_start, unanswered_start: unanswered, dispatch_attempt_id, retired_dispatches, internal_agents, internal_agent_pending, sign_in_request, recovery, last_switch, completed_switch_ids, active_submit_id, reconciled_submit_ids, source_effort, pending_submit_reconcile, managed_turn_generation, managed_turn_guard, handled_managed_generations, local_run_id, restart_hold, retain_queue, restart_attempt, launch_confirmed, awaiting_turn_end_seq, awaiting_restart_context_start_seq, restart_context_min_turn_end_seq, applied_turn_end_seq, applied_turn_end_seqs, applied_restart_submit_id, _lead_input_enrollment, active_completion_hold, legacy_completion_hold, active_turns, deferred_switch, _prompt_guard, _early_prompt_clears, _retired_prompt_ids, _highest_prompt_epoch, _legacy_prompt_clear_acked, _legacy_prompt_guard, _legacy_untracked_prompt_card, _permission_stop_requested, _early_legacy_prompt_clears, _retired_legacy_prompt_ids, _applied_prompt_delivery_ids, _superseded_prompt_delivery_ids, session_instance, roster_ready_pending, roster_startup_completion, limit_observed_at, brief_ref, brief_title, applied_structured_submit_ids, structured_model_reassessment, managed_turn_retry_generation, follow_check_at, turn_visibility, private_spans, planning: _assignment, inheriting, ...value } = session;
  if (value.init_gate) value.init_gate = { state: value.init_gate.state };
  for (const key of ['_placement', '_comparison_build', 'comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'capture_grant', 'comparison_capture_grant', 'comparison_capture_sources', '_comparison_plan', 'expected_version']) delete value[key];
  delete value._native_stop;
  delete value._native_build_limit;
  delete value._native_verifier_turn;
  delete value._native_refusal_handled;
  delete value._native_empty_turn_handled;
  delete value._native_empty_turn_streak;
  delete value._last_turn_source;
  if (session.transport === 'native') {
    const key = require('../native-control').turnKey(session);
    if (key) value.native_turn = { key, stopping: session._native_stop?.key === key };
  }
  delete value._helper_recovery;
  delete value._helper_recovery_draft;
  delete value._helper_stop_pending;
  delete value._stall;
  delete value._idle_check_at;
  delete value._idle_nudged;
  delete value._helper_task;
  delete value._helper_replacement;
  delete value._previous_lead;
  delete value._launch_binding;
  delete value._launch_failure;
  delete value._first_message_id;
  delete value._message_start;
  delete value._message_start_busy;
  delete value._message_start_acks;
  delete value._message_start_gate;
  delete value._follow_update_turn;
  delete value._follow_update_detached;
  delete value._watchdog_stalled;
  delete value.quiet_card;
  delete value._carry_on_at;
  delete value._watchdog_busy_told_at;
  delete value._finished_at;
  delete value._working_after_finish;
  if (value.steps) value.steps = publicSteps(value.steps);
  if (value.queue) value.queue = value.queue.filter(isPublicEntry).map(entry => {
    const visible = publicQueueEntry(entry);
    return leadInput.nativeSending(session, entry) ? { ...visible, native_sending: true } : visible;
  });
  if (sign_in_request?.active) value.waiting_for_sign_in = true;
  return value;
}

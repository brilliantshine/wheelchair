'use strict';
// Sends without a saved receipt
module.exports = { performLegacySubmit, applyLegacyResult, applyFirstDeliveryEffects, recordDelivery };
const helperRecovery = require('../helper-recovery.js');
const leadInput = require('../lead-input.js');
const { isValidGeneration, needsRestartEndEvidence, canDeliver } = require('./delivery-gates');
const quiet = require('../quiet.js');
const { endTurn, beginTurn, noteVisibility } = require('./turns');
const { deliver } = require('./deliver');
const { DESIGNER_FEEDBACK_MARKER } = require('../lead-recipient.js');
const followThrough = require('../follow-through.js');
const { REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE } = require('./follow-up-prompts');


function isDefiniteLegacyPreEffectError(error) {
  if (!error) return false;
  if (!error.status && (error.code === 'ECONNREFUSED' || error.cause?.code === 'ECONNREFUSED')) return true;
  if (error.status === 400 || error.status === 404 || error.status === 422) return true;
  if (error.status === 409) {
    const msg = error.message || '';
    return msg === 'session is compacting'
      || msg === 'session is enrolled in lead-input'
      || msg === 'thread is archiving'
      || msg === 'receipt finalized unsent';
  }
  return false;
}

async function performLegacySubmit(hub, request) {
  const { name, machine, text, id, guard, midTurn, managedEligible, managedAmbiguous, restartContext, followUpdate, session_instance, pane_generation, account } = request;
  const stem = encodeURIComponent(name);
  let usedLegacyFallback = false;
  try {
    if (followUpdate) {
      const payload = {
        submit_id: id,
        text,
        follow_update: true,
        ...(request.follow_update_delegated ? { follow_update_delegated: true } : {}),
        session_instance: session_instance ?? null,
        pane_generation: pane_generation ?? null,
        account: account ?? null,
      };
      const submitResult = await hub.call(machine, `/v1/sessions/${stem}/submit`, 'POST', payload, 10_000);
      return { submitResult };
    }
    if (managedEligible) {
      try {
        const submitResult = await hub.call(machine, `/v1/managed-turns/${stem}/submit`, 'POST', { text, submit_id: id, ...(guard ? { guard } : {}) }, 10_000);
        return { submitResult };
      } catch (error) {
        const canFallback = !guard && !managedAmbiguous && (
          (error.status === 404 && error.message === 'not found')
          || (error.status === 501 && error.message === 'managed turns unsupported')
        );
        if (!canFallback) throw error;
        usedLegacyFallback = true;
      }
    }
    const payload = {
      text, submit_id: id, ...(restartContext ? { restart_context: true } : {}), ...(midTurn ? { mid_turn: true } : {}),
    };
    const submitResult = await hub.call(machine, `/v1/sessions/${stem}/submit`, 'POST', payload, 10_000);
    return { submitResult, usedLegacyFallback };
  } catch (error) { return { error, usedLegacyFallback }; }
}

async function applyLegacyResult(hub, thread, target, next, details, outcome, { split }) {
  if (next.source === 'follow_update') {
    return require('../project-follow-delivery.js').applyLegacyResponse(hub, thread, target, next, outcome);
  }
  const { submitted, deliveredStyleVersion, hadSubmitId, hadAmbiguous, managedEligible,
    protectedLead, midTurn, marked, followRecord, show, submittedAt } = details;
  const { submitResult, error, usedLegacyFallback = false } = outcome;
  if (require('../typing-transfers.js').active(hub, thread.id, target.name)
      && !['typing_paused', 'typing_draft'].includes(error?.code)) return false;
  let alreadyHandled = false;
  if (submitResult?.submission?.terminal_transferred === true && submitResult.submission.id === next.submit_id) {
    if (require('../typing-transfers.js').hold(thread, target, next)) await hub.save(thread);
    return true;
  }
  if (error) {
    if (!hadAmbiguous && [400, 404].includes(error.status) && helperRecovery.refused(thread, target, next)) {
      await hub.save(thread);
      return false;
    }
    if (['typing_paused', 'typing_draft'].includes(error.code)) {
      if (hadAmbiguous) {
        target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
        await hub.save(thread);
        return false;
      }
      next._lead_input ||= { id: next.submit_id, protocol: 'legacy', machine: thread.machine,
        session: target.name, session_instance: target.session_instance ?? null,
        pane_generation: target.pane_generation ?? null, kind: next.source, text: submitted,
        ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}), entry_id: next.id };
      next._lead_input.state = 'no_effect'; next._lead_input.typing_refusal = true;
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    const initialRefusedConn = !error.status && (error.code === 'ECONNREFUSED' || error.cause?.code === 'ECONNREFUSED');
    if (error.status === 409 && error.message?.includes('session is compacting')) {
      if (!hadSubmitId && !hadAmbiguous) leadInput.clearEntryReservation(next, { preservePriority: true });
      else if (!hadAmbiguous && next._lead_input?.protocol === 'legacy') {
        next._lead_input.state = 'no_effect';
        next._lead_input.reason = error.message;
      }
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.managed_turn_generation;
      delete target.delivery_error;
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('finalized unsent')) {
      leadInput.clearEntryReservation(next, { preservePriority: Boolean(next.send_now_priority) });
      await hub.save(thread);
      return false;
    }
    if (managedEligible) {
      const guardTempBlocked = error.status === 409 && error.message === 'managed turn guard temporarily blocked';
      const guardSuperseded = error.status === 409 && error.message === 'managed turn guard superseded';
      if (guardSuperseded && target.managed_turn_guard) {
        target.managed_turn_guard.superseded = true;
      }
      if (usedLegacyFallback) {
        if (isDefiniteLegacyPreEffectError(error) && !hadAmbiguous) {
          if (initialRefusedConn && !hadSubmitId) {
            leadInput.clearEntryReservation(next, { preservePriority: true });
          } else if (next._lead_input?.protocol === 'legacy') {
            next._lead_input.state = 'no_effect';
            next._lead_input.reason = error.message || 'refused';
          }
        } else {
          next._managed_retry = {
            session: target.name,
            text: submitted,
            ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
            ambiguous: true,
          };
        }
      } else {
        const definiteRefusal = initialRefusedConn
          || guardTempBlocked
          || guardSuperseded
          || error.status === 400
          || error.status === 404;
        if (definiteRefusal) {
          if (!hadSubmitId && !hadAmbiguous) {
            leadInput.clearEntryReservation(next, { preservePriority: true });
          } else if (!hadAmbiguous && next._lead_input?.protocol === 'legacy') {
            next._lead_input.state = 'no_effect';
            next._lead_input.reason = error.message || 'refused';
          }
        } else {
          next._managed_retry = {
            session: target.name,
            text: submitted,
            ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
            ambiguous: true,
            managed_ambiguous: true,
          };
        }
      }
    } else if (next._lead_input?.protocol === 'legacy') {
      if (isDefiniteLegacyPreEffectError(error) && !hadAmbiguous) {
        if (initialRefusedConn && !hadSubmitId) {
          leadInput.clearEntryReservation(next, { preservePriority: true });
        } else if (!hadSubmitId && !next.restart_context && protectedLead && error.status >= 400 && error.status < 500) {
          leadInput.clearEntryReservation(next, { preservePriority: true });
        } else {
          next._lead_input.state = 'no_effect';
          next._lead_input.reason = error.message || 'refused';
        }
      }
    } else if (next.source !== 'consultation' && !hadSubmitId && (initialRefusedConn || (!next.restart_context && protectedLead && error.status >= 400 && error.status < 500))) {
      leadInput.clearEntryReservation(next, { preservePriority: true });
    }
    target.delivery_error = { text: error.message || String(error), at: new Date().toISOString() };
    await hub.save(thread);
    return false;
  }
  if (managedEligible) {
    const result = submitResult;
    if (result?.hook_transport === 'structured-stop') target.hook_transport = result.hook_transport;
    if (target.hook_transport === 'structured-stop' && next._managed_retry?.ambiguous && isValidGeneration(result?.generation)) target.managed_turn_retry_generation = result.generation;
    delete next._managed_retry;
    delete target.managed_turn_guard;
    if (!usedLegacyFallback && Number.isInteger(result?.turn_end_seq)) {
      target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, result.turn_end_seq);
    }
    if (!usedLegacyFallback && isValidGeneration(result?.generation)) {
      if (Array.isArray(target.handled_managed_generations) && target.handled_managed_generations.includes(result.generation)) {
        alreadyHandled = true;
      } else if (target.hook_transport === 'structured-stop' || !['done', 'aborted'].includes(result.submission?.state)) {
        target.managed_turn_generation = result.generation;
      }
    } else {
      delete target.managed_turn_generation;
    }
  } else if (midTurn && Number.isInteger(submitResult?.turn_end_seq)) {
    target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, submitResult.turn_end_seq);
  }
  target.queue.shift();
  const receipt = protectedLead && next.source !== 'consultation' ? submitResult?.submission : null;
  if (target.applied_structured_submit_ids?.includes(next.submit_id)) alreadyHandled = true;
  const terminalReceipt = target.hook_transport !== 'structured-stop' && receipt?.id === next.submit_id && ['done', 'aborted'].includes(receipt.state);
  if (terminalReceipt) {
    if (target.active_submit_id === receipt.id) delete target.active_submit_id;
  } else if (receipt?.id && (target.hook_transport !== 'structured-stop' || !alreadyHandled)) {
    target.active_submit_id = receipt.id;
  }
  applyFirstDeliveryEffects(thread, target, next, alreadyHandled || terminalReceipt, deliveredStyleVersion);
  if (!midTurn && target.role === 'lead') quiet.idleStart(target, next);
  const hasStartBaseline = Number.isInteger(submitResult?.turn_start_seq);
  if (next.restart_context && hasStartBaseline) {
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, submitResult.turn_start_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, submitResult.turn_start_seq);
  }
  const hasEndBoundary = Number.isInteger(submitResult?.turn_end_seq) && (!hasStartBaseline || submitResult.turn_end_seq > submitResult.turn_start_seq);
  const endMatched = hasEndBoundary && (
    (Number.isInteger(target.min_turn_end_seq) && submitResult.turn_end_seq <= target.min_turn_end_seq)
    || (Array.isArray(target.applied_turn_end_seqs) && target.applied_turn_end_seqs.includes(submitResult.turn_end_seq))
  );
  const alreadyEndedRestart = Boolean(
    next.restart_context
    && (
      target.applied_restart_submit_id === next.submit_id
      || submitResult?.turn_ended === true
      || hasEndBoundary
    )
  );
  if (next.restart_context) {
    target.applied_restart_submit_id = next.submit_id;
    if (alreadyEndedRestart) {
      delete target.awaiting_restart_context_start_seq;
      if (hasEndBoundary) {
        if (endMatched) {
          target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, submitResult.turn_end_seq);
          target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, submitResult.turn_end_seq);
        } else {
          target.awaiting_turn_end_seq = submitResult.turn_end_seq;
        }
      }
    } else if (hasStartBaseline) {
      target.awaiting_restart_context_start_seq = submitResult.turn_start_seq;
    }
    if (!needsRestartEndEvidence(target)) delete target.applied_turn_end_seqs;
  }
  if (terminalReceipt) {
    if (!target.active_submit_id) {
      target.turn_ended_at = new Date().toISOString();
      endTurn(target, target.turn_ended_at);
      target.turn_ended = true;
    }
  } else if (!alreadyHandled && !alreadyEndedRestart) {
    target.turn_ended = false;
    target.turn_started_at = new Date().toISOString();
    beginTurn(target, target.turn_started_at);
    if (next._lead_input?.protocol === 'legacy' && !midTurn) {
      target.legacy_completion_hold = {
        submit_id: next.submit_id,
        ...(Number.isInteger(submitResult?.turn_start_seq) ? { start_seq: submitResult.turn_start_seq } : {}),
        ...(Number.isInteger(target.applied_turn_end_seq) ? { prior_seq: target.applied_turn_end_seq } : {}),
        ...(target.pane_generation != null ? { pane_generation: target.pane_generation } : {}),
      };
    }
  }
  await recordDelivery(hub, thread, target, next, {
    submitted, submitResult, midTurn, show, marked, protectedLead, followRecord,
    ended: terminalReceipt ? (receipt.state === 'aborted' ? 'aborted' : 'done') : (alreadyHandled || alreadyEndedRestart) ? 'done' : null,
    submittedAt,
  });
  await hub.save(thread);
  if (!split && alreadyHandled && canDeliver(hub, thread, target, midTurn)) {
    await deliver(hub, thread, target, { midTurn });
  }
  return true;
}

function applyFirstDeliveryEffects(thread, target, next, ended, deliveredStyleVersion) {
  require('../peer-log.js').received(thread, next);
  if (!ended && quiet.watched(target) && !helperRecovery.privateEntry(next) && next.source !== 'linear-comment') target.owes_reply = true;
  if (target.role === 'designer' && target.finished && next.source === 'session') {
    const reopen = Object.hasOwn(next, DESIGNER_FEEDBACK_MARKER)
      ? next[DESIGNER_FEEDBACK_MARKER] === true
      : Boolean(target.started_by && next.text.startsWith(`[wc:from ${target.started_by}] `));
    if (reopen) target.finished = false;
  }
  if (!ended && target.finished) target._working_after_finish = true;
  delete target.awaiting_answer;
  delete target.quiet_check_at;
  if (next.quiet === 'starter') { const about = thread.sessions.find(s => s.name === next.about); if (about) about.quiet_starter_at = new Date().toISOString(); }
  if (deliveredStyleVersion !== undefined) target.style_version = deliveredStyleVersion;
}

async function recordDelivery(hub, thread, target, next, {
  submitted, submitResult, midTurn = false, show, marked, protectedLead, followRecord, ended, submittedAt, watch = false, watchLaunch,
}) {
  if (!watch || (watchLaunch?.session_instance === target.session_instance && watchLaunch?.pane_generation === target.pane_generation)) {
    quiet.clear(thread, target, 'queue', hub);
  }
  delete target.delivery_error;
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;
  followThrough.delivered(hub, thread, target, next, submitResult, { midTurn, show, ended });
  if (target.role === 'lead') {
    noteVisibility(target, submittedAt);
    if (next.source && next.source !== 'consultation') target._last_turn_source = next.source;
    if (['user', 'card'].includes(next.source)) require('../project-follow-delivery.js').clearTurnAuthority(target);
    else require('../project-follow-delivery.js').markPlacingTurn(target, next);
  }
  thread.sent ||= [];
  helperRecovery.accepted(thread, target, next);
  if (!helperRecovery.privateEntry(next) && !next.private_comparison_report && next.source !== 'consultation' && next.source !== followThrough.SOURCE && next.source !== 'follow_update' && next.source !== 'linear-comment' && next.source !== REFUSAL_RECOVERY_SOURCE && next.source !== EMPTY_TURN_RECOVERY_SOURCE) {
    if (submitResult?.transcript_record && next.submit_id) {
      leadInput.recordTranscriptCoordinate(thread, next.submit_id, submitResult.transcript_record);
    }
    thread.sent.push({
      to: target.name,
      text: next._file_delivery ? next.text : marked ? followThrough.strip(submitted) : submitted,
      ...(followRecord ? { follow_id: followRecord.id } : {}),
      ...(typeof next.private === 'boolean' ? { private: next.private } : {}),
      source: next.source,
      at: new Date().toISOString(),
      ...(next.id ? { queue_id: next.id } : {}),
      ...((!watch && (protectedLead || next.submit_id)) ? { submit_id: next.submit_id } : {}),
      ...(submitResult?.transcript_record ? { transcript_record: submitResult.transcript_record } : {}),
      ...(next.private_secret_notice ? { private_secret_notice: true } : {}),
      ...require('../project-lead-attachments.js').sentMetadata(next),
    });
  }
  const trimmed = thread.sent.splice(0, Math.max(0, thread.sent.length - 500));
  if (trimmed.length) thread.sent_spilled = true;
  await hub.appendSent(thread, trimmed);
}

'use strict';
// Failed, ready and ended turns
module.exports = { applyFailure, applyReady, applyTurnEnd };
const succession = require('../succession.js');
const quiet = require('../quiet.js');
const { enqueue } = require('./queue');
const { endTurn } = require('./turns');
const { dropUnpinnedRefusalFollowUps, isPinnedQueueEntry, isRealQueuedInput, REFUSAL_RECOVERY_SOURCE, refusalFollowUpText, EMPTY_TURN_RECOVERY_SOURCE, emptyTurnFollowUpText } = require('./follow-up-prompts');
const crypto = require('node:crypto');
const { resolveLeadRecipient, currentLiveLead } = require('../lead-recipient.js');
const planning = require('../planning.js');
const { CONTINUE } = require('./event-continue');
const leadRecovery = require('../lead-recovery.js');
const { rollbackOrdinarySwitch, CARRY_ON } = require('./switching');
const followThrough = require('../follow-through.js');
const { applyProjectTools } = require('./tool-status');
const { markIdleIfFresh } = require('./readiness');
const connectors = require('../../../connectors');
const { deliverReport } = require('./reports');

function launchDiffers(session, event) {
  return ['session_instance', 'pane_generation'].some(key => session[key] != null && event[key] != null && session[key] !== event[key]);
}
async function applyFailure(ctx) {
  const { hub, payload, receivedAt, skipFollowBoundary, receiptResult, thread, target, endedRestartIdentity, deliveryTargets, type, structured, nativeUsageLimit, stalePaneEvent, effectiveStaleTurnEnd } = ctx;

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
  return CONTINUE;
}

async function applyReady(ctx) {
  const { hub, payload, receivedAt, thread, target, endedRestartIdentity, type, turnEnded, lateIdleEnd, stalePaneEvent, effectiveStaleTurnEnd } = ctx;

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
  Object.assign(ctx, { recoverableRefusal });
  return CONTINUE;
}

async function applyTurnEnd(ctx) {
  const { hub, payload, settlingEntryId, settlingEntrySource, thread, target, endedRestartIdentity, deliveryTargets, structured, turnEnded, idleBackstopEnd, lateIdleEnd, hasContextTokens, stalePaneEvent, effectiveStaleTurnEnd, reportWork, limitEnded, recoverableRefusal } = ctx;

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
  return CONTINUE;
}


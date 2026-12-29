'use strict';
// Stop an agent and tell its starter
module.exports = { cancelPostVerifySessions, needsPostVerifyCancel, notifyEnded, stopManagedSession, exactStopped, confirmOriginalStopped, stopSession, finishManagedStop, legacyStopNeedsProof };
const { session } = require('./session-lookup');
const { appError } = require('../state.js');
const { isDeepStrictEqual } = require('node:util');
const helperRecovery = require('../helper-recovery.js');
const leadInput = require('../lead-input.js');
const succession = require('../succession.js');
const planning = require('../planning.js');
const { hasUnansweredBuild, clearWait } = require('./start-checks');
const { endTurn } = require('./turns');
const quiet = require('../quiet.js');
const leadRecovery = require('../lead-recovery.js');
const { dropUnpinnedRefusalFollowUps } = require('./follow-up-prompts');
const { refreshProjectTools } = require('./tool-status');
const { enqueue } = require('./queue');
const { resolveLeadRecipient } = require('../lead-recipient.js');


async function stopSession(hub, thread, caller, name) {
  const target = session(thread, name);
  const starter = target.started_by && thread.sessions.find((item) => item.name === target.started_by);
  const canResumeRole = ['lead', 'sub-lead'].includes(caller.role) && starter?.role === caller.role;
  const canStop = target.started_by === caller.name || canResumeRole || (
    caller.role === 'lead' && target.started_by && target.role !== 'lead'
  );
  if (!canStop) throw appError(403, 'only the starter may stop this session');
  if (caller.role === 'sub-lead' && caller.comparison_build?.mode === 'comparison' && target.role === 'verifier' && target.comparison_report) {
    const recovery = require('../comparison-recovery.js');
    const binding = require('../comparison-results.js').binding(thread, target);
    const slot = thread.comparison_rounds?.find(item => item.id === binding.round_id)?.slots.find(item => item.slot === binding.slot);
    const relevant = slot?._report_recovery?.some(item => isDeepStrictEqual(item.binding, binding))
      || (thread._report_lookup_work || []).some(item => isDeepStrictEqual(item.binding, binding) && item.state !== 'settled');
    if (relevant) {
      const saved = recovery.status(thread, caller, binding);
      if (saved.state !== 'found') {
        if (saved.custody?.state !== 'preserved') throw appError(409, 'Confirm recovery custody before stopping this verifier.');
        const route = `/v1/sessions/${encodeURIComponent(target.name)}?recovery_stop=1`;
        const receipt = await hub.call(thread.machine, route, 'DELETE', { thread_id: thread.id, binding });
        if (receipt?.state !== 'stopped') return { pending: true, state: 'unknown' };
        const current = recovery.begin(thread, caller, binding, 'stop-status');
        recovery.apply(thread, caller, binding, 'stop-status', current.token, receipt);
        return finishManagedStop(hub, thread, target, receipt, {
          kind: 'comparison-recovery-stop', ...helperRecovery.identity(target),
          pane_generation: target.pane_generation ?? null,
        });
      }
    }
  }
  return stopManagedSession(hub, thread, target);
}

// Receipt-dependent stop transitions require a fresh, unambiguous listing of the original
// session while the thread lock is held. A missing record or unknown tmux state is not proof.
function legacyStopNeedsProof(thread, target) {
  if (target.role !== 'lead') return false;
  const queue = target.queue?.length ? target.queue : (thread.queues?.[target.name] || []);
  return Boolean(leadInput.hasInheritedPermissionHold(thread, target)
    || target.legacy_completion_hold || queue.some(entry => entry.submit_id && entry._lead_input?.protocol === 'legacy')
    || (leadInput.hasUnresolvedSessionReceipt(thread, target) && !leadInput.hasUnresolvedEnrolledReceipt(thread, target)));
}

function exactStopped(listed, name) {
  if (!Array.isArray(listed)) return false;
  const matches = listed.filter(item => item && item.name === name);
  return matches.length === 1 && matches[0].running === false;
}

async function confirmOriginalStopped(hub, thread, target) {
  try { return exactStopped(await hub.call(thread.machine, '/v1/sessions', 'GET'), target.name); }
  catch { return false; }
}

// The caller holds the thread lock. Authorization is checked by sessionRequest; export
// stops its own sessions through the same lifecycle without needing a session caller.
async function stopManagedSession(hub, thread, target, { cleanup = false } = {}) {
  if (require('../typing-transfers.js').active(hub, thread.id, target.name)) return { pending: true };
  if (succession.gateClosed(target) && target.restart_attempt && require('../handoff.js').frozen(hub, thread)) {
    return { pending: true }; // The gated lifecycle owns exact retirement on Freeze.
  }
  // A planning attempt is released only by its own exact retirement.
  if (planning.is(target)) return planning.stop(hub, thread, target, { legacy: cleanup });
  const route = `/v1/sessions/${encodeURIComponent(target.name)}`;
  if (cleanup) {
    const archive = require('../archive-confirmed.js');
    const find = fresh => fresh.sessions.find(session => session.name === target.name && session.attempt_id === target.attempt_id);
    const apply = (fresh, result) => {
      const current = find(fresh);
      if (current?.live) return finishManagedStop(hub, fresh, current, result);
    };
    if (target.status === 'waiting') {
      return archive.whileOpen(hub, thread.id, async () => {
        const fresh = await hub.thread(thread.id);
        if (find(fresh)?.live && find(fresh).status === 'waiting') return apply(fresh);
      });
    }
    return archive.dispatchCleanup(hub, thread, { kind: 'session', target: target.name, attempt: target.attempt_id },
      `${route}?cleanup_thread_id=${encodeURIComponent(thread.id)}`, {
        needed: fresh => Boolean(find(fresh)?.live),
        proved: (result, error) => !error && result?.ok === true && !result.pending
          && (!legacyStopNeedsProof(thread, target) || confirmOriginalStopped(hub, thread, target)),
        apply,
      });
  }
  let result;
  if (helperRecovery.terminal(target)) return { ok: true };
  if (helperRecovery.helper(target)) {
    if (target.status === 'waiting' && !target.unanswered_start && !target.session_instance) {
      return finishManagedStop(hub, thread, target, null, { kind: 'cancelled-before-launch', attempt: target.attempt_id });
    }
    try { result = await hub.call(thread.machine, route, 'DELETE'); }
    catch (error) {
      if (error.status && error.status !== 404 && error.status < 500) throw error;
    }
    return stopHelperWithRoster(hub, thread, target, result);
  }
  if (target.status !== 'waiting') {
    result = await hub.call(thread.machine, route, 'DELETE');
    if (result?.pending) return result;
  }
  if (legacyStopNeedsProof(thread, target) && !(await confirmOriginalStopped(hub, thread, target))) {
    throw appError(409, `cannot confirm ${target.name} stopped; try again`);
  }
  return finishManagedStop(hub, thread, target, result);
}

async function stopHelperWithRoster(hub, thread, target, result) {
  if (!result?.pending) {
    const roster = await hub.call(thread.machine, '/v1/sessions', 'GET').catch(() => null);
    const remote = helperRecovery.exactObservation(thread, target, roster);
    if (remote?.running === false) {
      return finishManagedStop(hub, thread, target, { ...remote, ...result }, helperRecovery.rosterProof(target, remote));
    }
  }
  target._helper_stop_pending = true;
  await hub.save(thread);
  const matches = result?.name === target.name && result.thread_id === thread.id
    && result.session_instance === target.session_instance && result.pane_generation === target.pane_generation;
  return { pending: true, state: matches && result.state === 'running' ? 'running' : 'unknown', name: target.name,
    thread_id: thread.id, session_instance: target.session_instance, pane_generation: target.pane_generation };
}

async function finishManagedStop(hub, thread, target, result, proof, { unexpected = false } = {}) {
  const wasLive = target.live === true;
  const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target);
  if (result?.end_reason) target.end_reason = result.end_reason;
  if (hasUnansweredBuild(target)) delete target.unanswered_start;
  target.ended_at = new Date().toISOString();
  endTurn(target, target.ended_at);
  target.live = false;
  quiet.clear(thread, target, 'ended', hub);
  if (target.internal_agents?.length) require('../internal-agents.js').markRecovered(target, target.ended_at);
  target.status = unexpected ? 'ended' : 'stopped';
  delete target.pending_start; clearWait(target);
  await require('../start-problems.js').syncCard(hub, thread);
  if (proof) {
    delete target._helper_stop_pending;
    helperRecovery.capture(thread, target, proof);
  }
  if (inheritedPermissionHold) require('../live-restart.js').closeSessionHolds(thread, target.name);
  if (result && target.role === 'lead') leadInput.retireStoppedLegacyHold(target, thread);
  target.compacting = false;
  delete target.compacting_since;
  leadRecovery.clearOnStop(thread, target);
  delete target.managed_turn_generation;
  delete target.managed_turn_guard;
  dropUnpinnedRefusalFollowUps(thread, target);
  refreshProjectTools(thread);
  quiet.reset(thread, target, true);
  if (wasLive && (result?.end_reason || unexpected)) await notifyEnded(hub, thread, target);
  if (proof && !require('../handoff.js').frozen(hub, thread)) await helperRecovery.reconcile(hub, thread);
  await hub.save(thread);
  return { ok: true };
}

async function notifyEnded(hub, thread, target) {
  if (helperRecovery.helper(target)) {
    const text = `[wc:from app] your session ${target.name} ended${target.end_reason ? `: ${target.end_reason}` : ''}`;
    if (planning.is(target)) {
      await enqueue(hub, thread, resolveLeadRecipient(thread, target.started_by), text, helperRecovery.EXIT_NOTICE);
    } else {
      helperRecovery.capture(thread, target);
      const record = target._helper_recovery;
      if (record && !record.items.length && !target.end_reason) {
        const recipient = helperRecovery.owner(thread, target);
        if (recipient) await enqueue(hub, thread, recipient.name, text, helperRecovery.EXIT_NOTICE);
      }
    }
    return;
  }
  if (target.started_by) {
    const text = `[wc:from app] your session ${target.name} ended${target.end_reason ? `: ${target.end_reason}` : ''}`;
    await enqueue(hub, thread, resolveLeadRecipient(thread, target.started_by), text, 'app', false, { about: target.name });
  } else if (target.role === 'lead' && !target.restart_hold) {
    await quiet.report(hub, thread, target, 'ended', { delivery: 'may_have_been_received' });
  }
}

async function cancelPostVerifySessions(hub, threadId, cardId) {
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    for (const target of thread.sessions.filter(s => s.post_verify_card === cardId && s.post_verify_cancel_pending)) {
      try {
        const result = await stopManagedSession(hub, thread, target);
        if (!result?.pending) { delete target.post_verify_cancel_pending; delete target.unanswered_start; await hub.save(thread); }
      } catch { /* retain cancellation intent for the next sweep */ }
    }
  });
}

function needsPostVerifyCancel(thread) {
  return Boolean(thread && Array.isArray(thread.sessions) && thread.sessions.some((s) => s.post_verify_cancel_pending));
}

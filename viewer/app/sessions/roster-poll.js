'use strict';
// Notice agents that ended
module.exports = { pollDead };
const { readSnapshotForWork, readThreadForWork } = require('./work-reads');
const { cancelPostVerifySessions, finishManagedStop, legacyStopNeedsProof, exactStopped, notifyEnded } = require('./stop');
const { currentLiveLead } = require('../lead-recipient.js');
const helperRecovery = require('../helper-recovery.js');
const planning = require('../planning.js');
const { hasUnansweredBuild } = require('./start-checks');
const succession = require('../succession.js');
const { recoverRosterReady } = require('./readiness');
const { endTurn } = require('./turns');
const leadInput = require('../lead-input.js');
const { refreshProjectTools } = require('./tool-status');
const leadRecovery = require('../lead-recovery.js');
const { dropUnpinnedRefusalFollowUps } = require('./follow-up-prompts');
const quiet = require('../quiet.js');
const projectLead = require('../project-lead.js');


// tmux decides: a listed session with `running: true` is live even if recorded stopped (a failed
// kill records stopped too). Without `running` the machine could not check tmux, so only its record
// can say stopped.
function liveNames(listed) {
  return new Set(
    listed
      .filter((item) => item.running === true || (item.running === undefined && item.status !== 'stopped'))
      .map((item) => item.name),
  );
}

// Polls overlap, but each machine request and thread application has its own slot.
// The lock never decides whether to look: other timers take it at the same moments, so a busy thread
// could be passed over at every poll. It only spares a thread whose agents are all there the wait.
const rosterWork = new WeakMap();
const MAX_ROSTER_SLOTS = 32;
async function pollDead(hub) {
  let state = rosterWork.get(hub);
  if (!state) { state = { machines: new Map(), threads: new Map(), threadCursor: 0, reconcile: null }; rosterWork.set(hub, state); }
  const recovering = id => hub._recoveries?.has(id);
  const useIndex = hub.threadWork && hub.initialized !== false;
  const all = useIndex ? null : await hub.allThreads();
  const cancelIds = useIndex ? await hub.threadWork.candidateIds(hub, 'post_verify_cancel') : all.filter(t => t.sessions?.some(s => s.post_verify_cancel_pending)).map(t => t.id);
  const activeIds = useIndex ? await hub.threadWork.candidateIds(hub, 'non_archived') : all.filter(t => !t.archived).map(t => t.id);
  const admit = (id, work) => {
    if (state.threads.has(id) || state.threads.size >= MAX_ROSTER_SLOTS || recovering(id)) return null;
    const promise = Promise.resolve().then(work).catch(() => {}).finally(() => state.threads.delete(id));
    state.threads.set(id, promise);
    return promise;
  };
  // A cancellation can wait for the next poll; its slot and its thread's turn go to the roster check.
  const cancellations = cancelIds.map(id => hub.isThreadLocked?.(id) ? null : admit(id, async () => {
    const thread = await readSnapshotForWork(hub, id);
    if (!thread || hub.isThreadLocked?.(id)) return;
    for (const cardId of new Set((thread.sessions || []).filter(s => s.post_verify_cancel_pending).map(s => s.post_verify_card))) await cancelPostVerifySessions(hub, id, cardId).catch(() => {});
  })).filter(Boolean);
  const getRoster = machine => {
    if (state.machines.has(machine)) return state.machines.get(machine);
    if (state.machines.size >= MAX_ROSTER_SLOTS) return null;
    const observedAt = Date.now();
    const request = Promise.resolve().then(() => hub.call(machine, '/v1/sessions', 'GET'))
      .then(listed => ({ listed, observedAt }))
      .finally(() => state.machines.delete(machine));
    state.machines.set(machine, request);
    return request;
  };
  const offset = activeIds.length ? state.threadCursor % activeIds.length : 0;
  state.threadCursor = activeIds.length ? (offset + MAX_ROSTER_SLOTS) % activeIds.length : 0;
  const jobs = activeIds.slice(offset).concat(activeIds.slice(0, offset)).map(id => admit(id, async () => {
    const snapshot = await readSnapshotForWork(hub, id);
    if (!snapshot || snapshot.archived) return;
    const machine = snapshot.machine;
    const request = getRoster(machine);
    if (!request) return;
    const { listed, observedAt } = await request;
    const snapshotLead = currentLiveLead(snapshot);
    if (snapshotLead && !snapshotLead.ready) {
      require('../delivery-status.js').captureReadiness(hub, snapshot, snapshotLead, listed.find(item => item.name === snapshotLead.name), observedAt);
    }
    const early = liveNames(listed);
    const gone = snapshot.sessions.some((item) => item.live && item.status !== 'waiting' && !early.has(item.name));
    if (!gone && hub.isThreadLocked?.(id)) return;
    const missing = (thread, live) => thread.sessions.filter((item) => (
      (!helperRecovery.helper(item) || planning.is(item)) && item.live && item.status !== 'waiting' && !hasUnansweredBuild(item) && !planning.unsettled(item) && !item.restart_hold && !item.succession_candidate && !item.superseded_at && !succession.ownsStartup(thread, item) && !live.has(item.name)
    ));
    await hub.withThread(id, async () => {
        const thread = await readThreadForWork(hub, id);
        if (!thread || thread.archived || thread.machine !== machine) return;
        let changed = false;
        let wakeDelivery = false;
        for (const target of thread.sessions) {
          if (target.succession_candidate || succession.ownsStartup(thread, target) || hasUnansweredBuild(target)) continue;
          const remote = listed.find((item) => item.name === target.name);
          require('../native-activity').remember(hub, thread, target, remote);
          if (target.live && early.has(target.name) && (!target.launch_confirmed || target.start_unconfirmed)) { target.launch_confirmed = true; delete target.start_unconfirmed; delete target._previous_lead; changed = true; }
          for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) if (remote?.[key] && remote[key] !== target[key]) { target[key] = remote[key]; changed = true; }
          if (remote?.recovered === true && target.live && target.internal_agents?.length && require('../internal-agents.js').markRecovered(target)) changed = true;
          if (recoverRosterReady(hub, thread, target, remote, observedAt)) {
            changed = true;
            wakeDelivery ||= target.turn_ended === true;
          }
        }
        const helpersNeedCheck = thread.sessions.some(target => helperRecovery.helper(target) && !helperRecovery.terminal(target)
          && !planning.is(target) && !hasUnansweredBuild(target) && target.status !== 'waiting'
          && (target._helper_stop_pending || (!target.live && (target.queue?.length || thread.queues?.[target.name]?.length))
            || (target.live && !early.has(target.name))));
        if (!helpersNeedCheck && !missing(thread, early).length) {
          if (changed) await hub.save(thread);
          if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
          return;
        }
        // The early listing was taken before this thread's lock, and the wait for the lock can
        // be long; a session started meanwhile is absent from it. Ask again under the lock, where
        // no start for this thread can be in flight, and act only on that answer.
        let fresh, confirming;
        try {
          confirming = await hub.call(machine, '/v1/sessions', 'GET');
          fresh = liveNames(confirming);
        } catch {
          if (changed) await hub.save(thread);
          if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
          return;
        }
        if (helpersNeedCheck) {
          for (const target of thread.sessions) {
            if (!helperRecovery.helper(target) || helperRecovery.terminal(target) || planning.is(target)
                || target.status === 'waiting' || hasUnansweredBuild(target)) continue;
            const remote = helperRecovery.exactObservation(thread, target, confirming);
            if (!remote) continue;
            if (!remote.running && (target.live || target._helper_stop_pending || target.queue?.length || thread.queues?.[target.name]?.length)) {
              await finishManagedStop(hub, thread, target, remote, helperRecovery.rosterProof(target, remote),
                { unexpected: !target._helper_stop_pending });
            } else if (remote.running && (target._helper_stop_pending || (!target.live && (target.queue?.length || thread.queues?.[target.name]?.length)))) {
              delete target._helper_stop_pending;
              target.live = true;
              if (!target.queue?.length && thread.queues?.[target.name]?.length) target.queue = thread.queues[target.name];
              thread.queues[target.name] = target.queue;
              if (remote.status === 'ready') target.ready = true;
              target.status = target.ready ? 'ready' : 'starting';
              if (remote.turn_active === true) target.turn_ended = false;
              delete target.ended_at;
              delete target.end_reason;
              changed = true;
              wakeDelivery = true;
            }
          }
        }
        const recover = [];
        for (const target of missing(thread, fresh)) {
          const promotedExit = await succession.confirmPromotedExit(hub, thread, target);
          if (promotedExit === false) continue;
          if (legacyStopNeedsProof(thread, target) && !exactStopped(confirming, target.name)) continue;
          if (planning.is(target)) {
            if (planning.exited(hub, thread, target, confirming.find((item) => item.name === target.name)?.end_reason)) changed = true;
            continue;
          }
          if (thread.project_lead && target.role === 'lead') recover.push(thread.id);
          target.end_reason = confirming.find((item) => item.name === target.name)?.end_reason;
          target.ended_at = new Date().toISOString();
          endTurn(target, target.ended_at);
          target.live = false;
          if (target.internal_agents?.length) require('../internal-agents.js').markRecovered(target, target.ended_at);
          target.status = 'ended';
          if (leadInput.hasInheritedPermissionHold(thread, target)) {
            require('../live-restart.js').closeSessionHolds(thread, target.name);
          }
          leadInput.retireStoppedLegacyHold(target, thread);
          refreshProjectTools(thread);
          leadRecovery.clearOnStop(thread, target);
          delete target.managed_turn_generation;
          delete target.managed_turn_guard;
          dropUnpinnedRefusalFollowUps(thread, target);
          quiet.reset(thread, target, true);
          changed = true;
          if (!promotedExit || !await succession.recordPromotedExit(hub, thread, target)) await notifyEnded(hub, thread, target);
        }
        if (changed) await hub.save(thread);
        if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
        // Detached from this sweep: the start may be slow and runs under its own lock turn.
        if (recover.length) {
          projectLead.scheduleRecovery(hub, thread.id);
          require('../project-follow-delivery.js').schedule(hub, thread.id);
        }
    });
  })).filter(Boolean);
  if (!state.reconcile) {
    state.reconcile = require('../live-restart.js').reconcilePending(hub).catch(() => {}).finally(() => { state.reconcile = null; });
  }
  await Promise.allSettled([...cancellations, ...jobs, state.reconcile]);
}

'use strict';
// Decide that an agent is ready or idle
module.exports = { markIdleIfFresh, recoverRosterReady, hasUntrackedStartupTurn, matchesStartupCompletion };
const { currentLiveLead } = require('../lead-recipient.js');
const succession = require('../succession.js');


// A session that has just become ready, with no first message of its own, has had no turn
// to end, so no turn-ended event will ever arrive to release its queue.
function markIdleIfFresh(target) {
  if (target.ready && target.turn_ended === undefined && target.first_message === false) {
    target.turn_ended = true;
    target.turn_ended_at = new Date().toISOString();
  }
}
// The machine submits the initial prompt itself, before the hub owns any submit ID.
function hasUntrackedStartupTurn(target) {
  return target.first_message === true && target.turn_ended !== true && Boolean(target.turn_started_at)
    && !target.active_submit_id && !target.active_completion_hold && !target.legacy_completion_hold
    && !target.managed_turn_generation && !Object.keys(target.active_turns || {}).length
    && (target.turns || []).length <= 1 && !(target.turns || []).some(turn => turn.ended_at);
}

function matchesStartupCompletion(target, payload) {
  return payload.type === 'turn-ended' && payload.turn_end_seq === 1 && hasUntrackedStartupTurn(target)
    && typeof target.session_instance === 'string' && payload.session_instance === target.session_instance
    && Number.isInteger(target.pane_generation) && payload.pane_generation === target.pane_generation;
}

function recoverRosterReady(hub, thread, target, remote, observedAt) {
  // The saved launch and pane must match the fresh, positive machine observation.
  // A roster cannot complete an initial or active turn; only the no-prompt launch
  // has no turn whose completion must be observed.
  const freshIdle = target.first_message === false && target.turn_ended === undefined && !target.turn_started_at
    && !target.active_submit_id && !target.active_completion_hold && !target.legacy_completion_hold
    && !target.managed_turn_generation && !Object.keys(target.active_turns || {}).length
    && !(target.turns || []).some(turn => !turn.ended_at);
  // An active launch can become ready, but remains held for its normal completion.
  const awaitingCompletion = typeof target.first_message === 'boolean' && target.turn_ended !== true && !freshIdle;
  const completedStartup = target.first_message === true && target.turn_ended === true
    && target.roster_startup_completion?.session_instance === target.session_instance
    && target.roster_startup_completion?.pane_generation === target.pane_generation;
  if (!target.ready && target.live && target.status === 'starting'
      && (freshIdle || awaitingCompletion || completedStartup)
      && (target.role !== 'lead' || currentLiveLead(thread)?.name === target.name)
      && !target.switching && !target.restart_hold && !target.superseded_at
      && !target.succession_candidate && !succession.ownsStartup(thread, target)
      && !succession.blocksDelivery(thread, target) && !succession.gateClosed(target)
      && !require('../live-restart.js').isEndedRestartIdentity(thread, target.name)
      && !require('../handoff.js').frozen(hub, thread) && !thread._archive_input_hold
      && !require('../archive-confirmed.js').closed(thread)
      && remote?.managed === true && remote.running === true && remote.status === 'ready'
      && remote.thread_id === thread.id && remote.name === target.name
      && typeof target.session_instance === 'string' && target.session_instance.length > 0
      && remote.session_instance === target.session_instance
      && Number.isInteger(target.pane_generation) && remote.pane_generation === target.pane_generation
      && Date.now() - observedAt <= 10_000) {
    target.ready = true;
    target.status = 'ready';
    if (freshIdle) markIdleIfFresh(target);
    else if (awaitingCompletion) target.roster_ready_pending = { session_instance: target.session_instance, pane_generation: target.pane_generation };
    delete target.roster_startup_completion;
    return true;
  }
  return false;
}

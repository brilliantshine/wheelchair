'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { currentLiveLead } = require('./lead-recipient');
const { appError } = require('./state');

function turnKey(target) {
  const hold = target?.active_completion_hold;
  if (!target?.live || target.transport !== 'native' || target.native_runtime?.version !== 1
      || !target.native_runtime.capabilities?.includes('interrupt') || target.turn_ended !== false
      || !hold?.turn_id || hold.initial_role || hold.ended_awaiting_completion
      || hold.session_instance !== target.session_instance || hold.pane_generation !== target.pane_generation) return null;
  return createHash('sha256').update(JSON.stringify([target.name, target.session_instance, target.pane_generation, hold.turn_id])).digest('hex');
}

function reserve(hub, thread, key) {
  const target = currentLiveLead(thread);
  require('./handoff').refuseFrozen(hub, thread);
  if (!key || key !== turnKey(target) || thread.archived || thread._archive_input_hold
      || target.switching || target.restart_hold || target.recovery || target.pending_submit_reconcile
      || target.queue?.some(entry => entry.submit_id || entry._lead_input)
      || require('./live-restart').isSendNowBlocked(thread, target)) throw appError(409, 'This turn is no longer available to stop');
  if (target._native_stop?.key === key) return target._native_stop;
  require('./follow-through').interrupt(thread, target, 'stopped');
  return target._native_stop = { id: randomUUID(), key, turn: target.active_completion_hold.turn_id };
}

// A control acknowledgement does not release the queue. Only the exact turn
// completion does. Retry the same durable command after a lost reply or restart.
function schedule(hub, threadId, id) {
  const active = hub.nativeStops ||= new Set();
  if (active.has(id) || hub.closed) return;
  active.add(id);
  hub.trackDelivery(async () => {
    try {
      const thread = await hub.thread(threadId);
      const lead = currentLiveLead(thread);
      const stop = lead?._native_stop;
      if (stop?.id !== id || stop.key !== turnKey(lead) || stop.ack || thread.archived || thread._archive_input_hold) return;
      const result = await hub.call(thread.machine, '/v1/lead-input/' + encodeURIComponent(lead.name) + '/interrupt', 'POST', {
        id, turn: stop.turn, account: lead.account, session_instance: lead.session_instance, pane_generation: lead.pane_generation,
      }, 5000);
      if (result?.outcome !== 'accepted') return;
      await hub.withThread(threadId, async () => {
        const current = await hub.thread(threadId);
        const target = currentLiveLead(current);
        if (target?._native_stop?.id !== id || stop.key !== turnKey(target)) return;
        target._native_stop.ack = true;
        await hub.save(current);
      });
    } finally { active.delete(id); }
  });
}

// Command details stay on the runner. Fetch only for the browser viewing the
// active thread. Never persist a reusable permission or trust client-supplied text.
function reviewTarget(hub, thread) {
  const lead = currentLiveLead(thread);
  const hold = lead?.active_completion_hold;
  require('./handoff').refuseFrozen(hub, thread);
  if (!lead?.live || lead.transport !== 'native' || lead.native_runtime?.version !== 1
      || !lead.native_runtime.capabilities?.includes('answer') || !hold?.turn_id
      || hold.session_instance !== lead.session_instance || hold.pane_generation !== lead.pane_generation
      || lead.turn_ended !== false || lead._native_stop || lead.switching || lead.restart_hold || lead.recovery
      || thread.archived || thread._archive_input_hold || require('./live-restart').isSendNowBlocked(thread, lead)) {
    throw appError(409, 'No active native turn to review');
  }
  return { machine: thread.machine, name: lead.name, account: lead.account, turn: hold.turn_id,
    session_instance: lead.session_instance, pane_generation: lead.pane_generation };
}

async function review(hub, id, input = null) {
  const thread = await hub.thread(id);
  const lead = currentLiveLead(thread);
  if (!input && lead?.live && lead.transport === 'native' && lead.native_runtime?.version === 1
      && !lead.active_completion_hold && !thread.archived && !thread._archive_input_hold) {
    const state = await hub.call(thread.machine, '/v1/lead-input/' + encodeURIComponent(lead.name) + '/review', 'GET', undefined, 3000);
    if (!state || ['account', 'session_instance', 'pane_generation'].some(k => state[k] !== lead[k])) {
      throw appError(409, 'The native session changed');
    }
    return { work: state.work, commands: state.commands, latest: state.latest, review: null };
  }
  const target = reviewTarget(hub, thread);
  const path = '/v1/lead-input/' + encodeURIComponent(target.name);
  const state = await hub.call(target.machine, path + '/review', 'GET', undefined, 3000);
  if (!state || ['account', 'session_instance', 'pane_generation', 'turn'].some(k => state[k] !== target[k])) {
    throw appError(409, 'The native turn changed');
  }
  const request = state.review;
  const key = request && createHash('sha256').update(JSON.stringify([target, request])).digest('hex');
  if (!input) {
    return { work: state.work, commands: state.commands, latest: state.latest, review: request
      ? { key, command: request.command, cwd: request.cwd } : null };
  }
  if (!key || input.key !== key || !['allow', 'deny'].includes(input.decision)) throw appError(409, 'This request is no longer available');
  await hub.withThread(id, async () => {
    const current = reviewTarget(hub, await hub.thread(id));
    if (Object.keys(target).some(k => current[k] !== target[k])) throw appError(409, 'The native turn changed');
  });
  const { machine, name, ...scope } = target;
  return hub.call(machine, path + '/answer', 'POST', { ...scope, permission: request.permission, decision: input.decision }, 3000);
}

module.exports = { turnKey, reserve, schedule, review };

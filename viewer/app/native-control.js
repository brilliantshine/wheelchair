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
  if (Array.isArray(target.queue) && target.queue.some(entry => ['native_refusal', 'native_empty_turn'].includes(entry.source) && !entry.submit_id && !entry._lead_input)) {
    target.queue = target.queue.filter(entry => !(['native_refusal', 'native_empty_turn'].includes(entry.source) && !entry.submit_id && !entry._lead_input));
    if (thread.queues) thread.queues[target.name] = target.queue;
  }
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
function reviewable(session) {
  return session?.live && !session.finished && session.transport === 'native' && session.native_runtime?.version === 1
    && session.native_runtime.capabilities?.includes('answer') && session.turn_ended === false
    && !session._native_stop && !session.switching && !session.restart_hold && !session.recovery
    && session.active_completion_hold?.turn_id
    && session.active_completion_hold.session_instance === session.session_instance
    && session.active_completion_hold.pane_generation === session.pane_generation;
}

// Initialization owns its own turn. The delivery fence must hold messages,
// but waiting for it to open before reading the handoff is a deadlock.
function initializing(thread, lead) {
  const gate = lead.init_gate, hold = lead.active_completion_hold;
  const op = thread._gated_restart;
  const succession = require('./succession');
  if (thread.active_lead !== lead.name || !hold.submit_id || hold.ended_awaiting_completion
      || lead.retain_queue || Number.isInteger(lead.awaiting_turn_end_seq)
      || require('./live-restart').isPending(thread) || succession.pending(thread)
      || require('./lead-input').hasUnresolvedOtherLead(thread, lead.name)) return false;
  if (!succession.gateClosed(lead)) {
    // A stopped lead first consumes its role, then the queued restart
    // context. Both can require paging before ordinary delivery resumes.
    if (succession.gatedPending(thread)) return false;
    return hold.is_restart_context === true || (hold.initial_role === true
      && hold.submit_id === 'role-' + lead.session_instance && lead.queue?.some(entry => entry.restart_context));
  }
  return gate.state === 'pending' && !gate.stop_decision
    && Date.parse(gate.deadline_at) > Date.now() && gate.dispatched_at
    && (gate.activated_at || (thread._succession?.state === 'promoted'
      && thread._succession.candidate === lead.name && thread._succession.activated_at))
    && gate.turn_id === hold.turn_id && gate.submit_id === hold.submit_id
    && (!succession.gatedPending(thread)
      || (op.name === lead.name && op.phase === 'initializing' && !op.cancel_for));
}

function reviewTarget(hub, thread, helper) {
  const lead = currentLiveLead(thread);
  const session = helper ? thread.sessions.find(s => s.name === helper && s.role !== 'lead') : lead;
  require('./handoff').refuseFrozen(hub, thread);
  if (!lead || !reviewable(session) || thread.archived || thread._archive_input_hold)
    throw appError(409, 'No active native turn to review');
  const blocked = require('./live-restart').isSendNowBlocked(thread, lead);
  if (blocked && (helper || !initializing(thread, lead))) throw appError(409, 'No active native turn to review');
  return { initialization: blocked ? session.active_completion_hold.submit_id : null, machine: thread.machine, name: session.name, account: session.account, turn: session.active_completion_hold.turn_id,
    session_instance: session.session_instance, pane_generation: session.pane_generation };
}

async function review(hub, id, input = null) {
  const thread = await hub.thread(id);
  const lead = currentLiveLead(thread);
  let helper, pending;
  if (!thread.archived && !thread._archive_input_hold && lead && (!input || input.helper)) {
    const eligible = thread.sessions.filter(s => s.role !== 'lead' && reviewable(s) && (!input || s.name === input.helper));
    if (eligible.length) {
      const result = await hub.call(thread.machine, '/v1/native-helper-reviews/' + encodeURIComponent(id), 'GET', undefined, 3000);
      pending = result?.pending?.find(r => r.review && eligible.some(s => s.name === r.name
        && s.session_instance === r.session_instance && s.pane_generation === r.pane_generation
        && s.account === r.account && s.active_completion_hold.turn_id === r.turn));
      helper = pending?.name;
    }
  }
  if (input?.helper && !helper) throw appError(409, 'This helper request is no longer available');
  if (!input && !helper && lead?.live && lead.transport === 'native' && lead.native_runtime?.version === 1
      && (!lead.active_completion_hold || !lead.native_runtime.capabilities?.includes('answer'))
      && !thread.archived && !thread._archive_input_hold) {
    const state = await hub.call(thread.machine, '/v1/lead-input/' + encodeURIComponent(lead.name) + '/review', 'GET', undefined, 3000);
    if (!state || ['account', 'session_instance', 'pane_generation'].some(k => state[k] !== lead[k])) {
      throw appError(409, 'The native session changed');
    }
    return { work: state.work, commands: state.commands, latest: state.latest, review: null };
  }
  const target = reviewTarget(hub, thread, helper);
  const path = '/v1/lead-input/' + encodeURIComponent(target.name);
  const state = pending || await hub.call(target.machine, path + '/review', 'GET', undefined, 3000);
  if (!state || ['account', 'session_instance', 'pane_generation', 'turn'].some(k => state[k] !== target[k])) {
    throw appError(409, 'The native turn changed');
  }
  const request = state.review;
  if (target.initialization && request && (request.kind !== 'tool'
      || !/^Wheelchair tool wheelchair_(read|ack)_context\(\)$/.test(request.command)))
    throw appError(409, 'Only handoff access can be reviewed during initialization');
  const key = request && createHash('sha256').update(JSON.stringify([target, request])).digest('hex');
  if (!input) {
    return { work: state.work, commands: state.commands, latest: state.latest, review: request
      ? { key, command: request.command, cwd: request.cwd, ...(helper && { helper }),
          ...(request.kind === 'tool' && { kind: 'tool' }) } : null };
  }
  if (!key || input.key !== key || !['allow', 'deny'].includes(input.decision)) throw appError(409, 'This request is no longer available');
  await hub.withThread(id, async () => {
    const current = reviewTarget(hub, await hub.thread(id), helper);
    if (Object.keys(target).some(k => current[k] !== target[k])) throw appError(409, 'The native turn changed');
  });
  const { machine, name, initialization, ...scope } = target;
  return hub.call(machine, path + '/answer', 'POST', { ...scope, permission: request.permission, decision: input.decision }, 3000);
}

module.exports = { turnKey, reserve, schedule, review };

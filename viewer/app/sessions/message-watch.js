'use strict';
// Check that a sent message really started a turn
module.exports = { startWatchedDelivery, tickMessageStart, watchPolicy };
const { canDeliver } = require('./delivery-gates');
const { applyFirstDeliveryEffects, recordDelivery } = require('./deliver-legacy');
const followThrough = require('../follow-through.js');
const quiet = require('../quiet.js');
const { beginTurn } = require('./turns');
const helperRecovery = require('../helper-recovery.js');
const { deliver } = require('./deliver');
const crypto = require('node:crypto');


const activeWatchCalls = new WeakMap();

function watchedRoute(target, operation, payload) {
  const base = `/v1/sessions/${encodeURIComponent(target.name)}/message-start/v1/${operation}`;
  return operation === 'status' ? `${base}?${new URLSearchParams(payload)}` : base;
}

async function messageStartCapability(hub, thread, target) {
  try {
    const result = await hub.call(thread.machine, watchedRoute(target, 'capability'), 'GET');
    if (result?.version !== 1 || typeof result.supported !== 'boolean'
      || typeof result.session_instance !== 'string' || !result.session_instance
      || !Number.isInteger(result.pane_generation) || result.pane_generation < 1
      || (target.session_instance && target.session_instance !== result.session_instance)
      || (target.pane_generation && target.pane_generation !== result.pane_generation)) return null;
    return result;
  } catch (error) {
    if (error.status === 404 && error.message === 'not found') return { supported: false };
    return null;
  }
}

function watchPolicy(hub) {
  return require('../message-start.js').create({
    now: () => hub.now?.() ?? Date.now(),
    save: thread => hub.save(thread),
    call: (thread, target, operation, input) => hub.call(thread.machine, watchedRoute(target, operation, input),
      operation === 'status' ? 'GET' : 'POST', operation === 'status' ? undefined : input, 5000),
    admit(thread, target, chain, attempt) {
      if (require('../typing-transfers.js').active(hub, thread.id, target.name)) return false;
      if (target.session_instance !== chain.session_instance || target.pane_generation !== attempt.payload.pane_generation
        || (!chain.first_delivered && target.queue?.[0]?.id !== chain.entry.id)) return false;
      const head = chain.first_delivered ? { id: chain.entry.id } : target.queue[0];
      return canDeliver(hub, thread, target, false, false, false, {
        head, ignoreRetainQueue: target._message_start_gate === chain.chain_id,
      });
    },
    async firstDelivery(thread, target, original, payload, evidence) {
      const index = (target.queue || []).findIndex(entry => entry.id === original.id);
      if (index !== -1) target.queue.splice(index, 1);
      applyFirstDeliveryEffects(thread, target, original, evidence.turn_state === 'ended', undefined);
      await recordDelivery(hub, thread, target, original, {
        submitted: payload.text, submitResult: evidence, show: followThrough.publication(thread, target, original),
        ended: evidence.turn_state === 'ended' ? 'done' : null, watch: true,
        watchLaunch: { session_instance: payload.session_instance, pane_generation: payload.pane_generation },
      });
    },
    provisional(_thread, target, _chain, attempt) {
      if (target.turn_ended && (!target.turn_ended_at || target.turn_ended_at < attempt.dispatched_at)) {
        target.turn_ended = false;
        target._message_start_busy = attempt.payload.attempt_id;
      }
    },
    releaseBusy: (_thread, target, _chain, attempt) => releaseWatchBusy(target, attempt),
    beginTurn(_thread, target, chain, attempt, evidence) {
      if (evidence.state === 'started' && target.live && target.session_instance === chain.session_instance
          && attempt.payload.pane_generation === target.pane_generation) quiet.clear(_thread, target, 'message', hub);
      releaseWatchBusy(target, attempt);
      if (!target.live || target.session_instance !== chain.session_instance || attempt.payload.pane_generation !== target.pane_generation
        || evidence.turn_state === 'ended'
        || (target.turn_ended_at && target.turn_ended_at >= attempt.dispatched_at)
        || (!target.turn_ended && target.turn_started_at && target.turn_started_at >= attempt.dispatched_at)) return;
      target.turn_ended = false;
      target.turn_started_at = attempt.dispatched_at || new Date().toISOString();
      beginTurn(target, target.turn_started_at);
    },
    blockedInitial(_thread, target, _chain, _attempt, evidence) {
      if (evidence.reason === 'not_ready') return;
      require('../delivery-checks.js').blocked(_thread, target,
        ['draft_not_empty', 'draft_mismatch'].includes(evidence.reason) ? 'draft' : 'unknown');
    },
    report: (thread, target, _chain, reason, detail) => quiet.report(hub, thread, target, reason, detail),
  });
}

function releaseWatchBusy(target, attempt) {
  if (target._message_start_busy !== attempt.payload.attempt_id) return;
  delete target._message_start_busy;
  if (!target.turn_started_at || target.turn_started_at < attempt.dispatched_at) target.turn_ended = true;
}

async function tickMessageStart(hub, thread, target) {
  const policy = watchPolicy(hub);
  const chain = policy.get(target);
  await policy.retryAcks(thread, target);
  if (!chain) return;
  if (chain.ack_pending) { await policy.acknowledge(thread, target); return; }
  const attempt = chain.attempts[chain.current];
  if (attempt.state !== 'reserved' || !target.live) {
    await policy.lookup(thread, target, { scan: true });
    if (chain.ack_pending) { await policy.acknowledge(thread, target); return; }
  }
  if (!target.live) return;
  if (chain.attempts[chain.current].state === 'reserved') await policy.reportDue(thread, target);
  await policy.bind(thread, target, target.pane_generation);
  let inflight = activeWatchCalls.get(hub);
  if (!inflight) { inflight = new Set(); activeWatchCalls.set(hub, inflight); }
  if (inflight.has(chain.chain_id)) return;
  const payload = await policy.prepareSubmit(thread, target);
  if (!payload) return;
  inflight.add(chain.chain_id);
  const request = new Promise(resolve => setImmediate(resolve)).then(async () => {
    let response;
    try { response = await hub.call(thread.machine, watchedRoute(target, 'submit'), 'POST', payload, 5000); } catch { /* use status after ambiguity */ }
    await hub.withThread(thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = fresh.sessions.find(item => item.name === target.name);
      if (current?._message_start?.chain_id !== payload.chain_id) return;
      if (current._message_start.ack_pending) { await policy.acknowledge(fresh, current); return; }
      if (!response || !await policy.settle(fresh, current, response)) await policy.failure(fresh, current);
      if (current._message_start?.ack_pending) await policy.acknowledge(fresh, current);
    });
  }).catch(() => {}).finally(() => { inflight.delete(chain.chain_id); hub.queueRetryRuns?.delete(request); });
  hub.queueRetryRuns?.add(request);
}

async function startWatchedDelivery(hub, thread, target, next, { managedEligible, coordinated, midTurn }) {
  if (target.role === 'lead' || managedEligible || midTurn || next.restart_context || next.send_now_priority
    || helperRecovery.privateEntry(next) || next.source === 'consultation' || next.submit_id || next._managed_retry || next._lead_input) return false;
  const capability = await messageStartCapability(hub, thread, target);
  if (!capability) return true;
  if (!capability.supported) return false;
  if (!coordinated && hub.scheduleBackground) {
    hub.scheduleBackground(`message-start:${thread.id}:${target.name}`, thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = fresh.sessions.find(item => item.name === target.name);
      if (current) await deliver(hub, fresh, current, { coordinated: true });
    });
    return true;
  }
  if (!canDeliver(hub, thread, target)) return true;
  const { session_instance: sessionInstance, pane_generation: paneGeneration } = capability;
  target.session_instance ??= sessionInstance;
  target.pane_generation ??= paneGeneration;
  next.id ||= crypto.randomUUID();
  next._message_start_submit = true;
  const chain = await watchPolicy(hub).reserve(thread, target, next, { sessionInstance, paneGeneration, sender: next._message_sender });
  if (chain) await tickMessageStart(hub, thread, target);
  return true;
}

'use strict';

// Private exact-delivery work. Mutations run under the same thread lock as events.
const { isDeepStrictEqual: equal } = require('node:util');
const connectors = require('../../connectors');
const results = require('./comparison-results.js');
const RETENTION_MS = 24 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 10_000;
const RECOVERY_BUDGET_MS = 90_000;

function eligible(target, payload) {
  return target.role === 'verifier' && target.comparison_build?.mode === 'comparison' && target.comparison_report
    && payload.structured_stop !== true && connectors.manifest(target.cli)
    && connectors.hub(target.cli).managedTurnRecovery === true;
}
function identity(thread, target, eventId) {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 512) throw Error('invalid report event');
  return results.verifierAttempt(thread, target, thread.machine);
}
function safeReason() { return 'The original report could not yet be verified.'; }
function admit(thread, target, payload, observation = false) {
  if (target.finished) return null;
  const eventId = payload.report_lookup?.event_id || (!observation && payload.delivery_id);
  if (!eventId || (!observation && payload.report_lookup && eventId !== payload.delivery_id)) throw Error('invalid report event');
  if (observation && (typeof payload.delivery_id !== 'string' || !payload.delivery_id || payload.delivery_id === eventId)) throw Error('invalid observation identity');
  const binding = identity(thread, target, eventId);
  if (observation && !equal(payload.binding, binding)) throw Error('invalid report binding');
  const work = thread._report_lookup_work ||= [];
  let item = work.find(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  if (item && (item.event_id !== eventId || !equal(item.binding, binding))) return null;
  const launch = { session_instance: target.session_instance ?? null, pane_generation: target.pane_generation ?? null };
  const turn = { turn_id: payload.turn_id ?? null, turn_end_seq: payload.turn_end_seq ?? null };
  if (item?.completion && !observation && (!equal(item.launch, launch) || !equal(item.turn, turn))) return null;
  if (!item) {
    item = { thread_id: thread.id, session: target.name, event_id: eventId, binding, machine: thread.machine, state: 'pending', completion: false, launch, admitted_at: Date.now() };
    work.push(item);
  }
  if (observation && item.state !== 'settled') { item.observed_unresolved = true; item.state = 'unresolved'; item.reason = safeReason(); }
  if (!observation) { item.completion = true; item.launch = launch; item.turn = turn; }
  return item;
}
function needsWork(thread) {
  return (thread._report_lookup_work || []).some(recoverable);
}
const recoverable = item => (item.completion || item.observed_unresolved) && item.state !== 'settled' && !item.expired;
const cursors = new WeakMap();
async function retry(hub, threadId, snapshot, settle) {
  const now = (hub.reportNow || Date.now)();
  const pending = (snapshot._report_lookup_work || []).filter(x => recoverable(x) && (!x.retry_at || now >= x.retry_at));
  if (!pending.length) return;
  let byThread = cursors.get(hub);
  if (!byThread) { byThread = new Map(); cursors.set(hub, byThread); }
  const offset = (byThread.get(threadId) || 0) % pending.length;
  const items = structuredClone(pending.slice(offset).concat(pending.slice(0, offset)).slice(0, 8));
  byThread.set(threadId, (offset + items.length) % pending.length);
  await Promise.all(items.map(async item => {
    let reply;
    const expired = now >= (item.admitted_at || now) + RETENTION_MS;
    if (!expired) {
      try {
        reply = await hub.call(item.machine, '/v1/report-lookup', 'POST', { thread_id: item.thread_id, session: item.session, event_id: item.event_id, binding: item.binding }, 5000);
      } catch { /* The saved item is still eligible during its retry window. */ }
    }
    await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      const current = (thread._report_lookup_work || []).find(x => x.thread_id === item.thread_id && x.session === item.session && x.event_id === item.event_id && x.machine === item.machine && equal(x.binding, item.binding) && equal(x.launch, item.launch) && equal(x.turn, item.turn));
      if (!current || !recoverable(current)) return;
      current.admitted_at ||= now;
      if (reply?.state === 'found' && typeof reply.text === 'string' && Buffer.byteLength(reply.text) <= 128 * 1024 && reply.text.trim()
          && await settle(hub, thread, current, reply.text)) {
        current.state = 'settled';
        delete current.reason;
        delete current.observed_unresolved;
        delete current.retry_at;
      } else {
        if (expired) current.expired = true;
        if (expired || reply?.state === 'unresolved' || now >= current.admitted_at + RECOVERY_BUDGET_MS) {
          current.state = 'unresolved';
          current.reason = safeReason();
        }
        // Give the initial recovery attempts the normal queue cadence, then
        // leave a bounded recheck window for an unresolved original.
        if (now >= current.admitted_at + RECOVERY_BUDGET_MS) current.retry_at = now + RETRY_DELAY_MS;
      }
      await hub.save(thread);
    });
  }));
}
module.exports = { eligible, admit, needsWork, retry };

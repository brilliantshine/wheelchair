'use strict';

// Private exact-delivery work. Mutations run under the same thread lock as events.
const { isDeepStrictEqual: equal } = require('node:util');
const results = require('./comparison-results.js');

function eligible(target, payload) {
  return target.cli === 'codex' && target.role === 'verifier'
    && target.comparison_build?.mode === 'comparison' && target.comparison_report
    && payload.structured_stop !== true;
}
function identity(thread, target, eventId) {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 512) throw Error('invalid report event');
  // Apply the existing exact roster/attempt checks without selecting a result.
  const trial = structuredClone(thread);
  const session = trial.sessions.find(s => s.name === target.name && s.attempt_id === target.attempt_id);
  return results.reserveVerifier(trial, session, thread.machine, { event_id: eventId }).binding;
}
function safeReason() { return 'The original report could not yet be verified.'; }
function admit(thread, target, payload, observation = false) {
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
    item = { thread_id: thread.id, session: target.name, event_id: eventId, binding, machine: thread.machine, state: 'pending', completion: false, launch };
    work.push(item);
  }
  if (observation && item.state !== 'settled') { item.observed_unresolved = true; item.state = 'unresolved'; item.reason = safeReason(); }
  if (!observation) { item.completion = true; item.launch = launch; item.turn = turn; }
  return item;
}
function needsWork(thread) {
  return (thread._report_lookup_work || []).some(x => x.completion && x.state !== 'settled');
}
const cursors = new WeakMap();
async function retry(hub, threadId, snapshot, settle) {
  const pending = (snapshot._report_lookup_work || []).filter(x => x.completion && x.state !== 'settled');
  if (!pending.length) return;
  let byThread = cursors.get(hub);
  if (!byThread) { byThread = new Map(); cursors.set(hub, byThread); }
  const offset = (byThread.get(threadId) || 0) % pending.length;
  const items = structuredClone(pending.slice(offset).concat(pending.slice(0, offset)).slice(0, 8));
  byThread.set(threadId, (offset + items.length) % pending.length);
  await Promise.all(items.map(async item => {
    let reply;
    let timer;
    try {
      reply = await Promise.race([
        hub.call(item.machine, '/v1/report-lookup', 'POST', { thread_id: item.thread_id, session: item.session, event_id: item.event_id, binding: item.binding }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error('report lookup timeout')), 5000); }),
      ]);
    } catch { return; } finally { clearTimeout(timer); }
    await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      const current = (thread._report_lookup_work || []).find(x => x.thread_id === item.thread_id && x.session === item.session && x.event_id === item.event_id && x.machine === item.machine && equal(x.binding, item.binding) && equal(x.launch, item.launch) && equal(x.turn, item.turn));
      if (!current || current.state === 'settled' || !current.completion) return;
      if (reply?.state === 'found' && typeof reply.text === 'string' && reply.text.trim()) {
        if (await settle(hub, thread, current, reply.text)) { current.state = 'settled'; delete current.reason; delete current.observed_unresolved; }
      } else if (reply?.state === 'pending' || reply?.state === 'unresolved') {
        current.state = reply.state; current.reason = safeReason();
      }
      await hub.save(thread);
    });
  }));
}
module.exports = { eligible, admit, needsWork, retry };

'use strict';
const workRounds = require('./rounds.js');

// Private operations: invoke under the thread lock and save each mutation before
// dispatch or acknowledgement. Machine replies are authenticated by the adapter.
const crypto = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const rounds = require('./comparison-rounds');
const results = require('./comparison-results');
const workflow = require('./comparison-workflow');
const fail = () => { throw Object.assign(new Error('historical recovery identity rejected'), { status: 409 }); };
const copy = structuredClone;
const text = x => typeof x === 'string' && x.length > 0;
const fence = session => ({ session_instance: session.session_instance ?? null, pane_generation: session.pane_generation ?? null, comparison_instance: session.comparison_instance ?? null });

function owner(thread, caller) {
  rounds.authorize(thread, caller);
  const active = workRounds.currentSessions(thread).filter(s => s.role === 'sub-lead' && s.live && !s.planning && !s.post_verify_card && s.local_run_id === thread.local_run_id && equal(s.comparison_build, thread.comparison_build));
  if (active.length !== 1 || active[0] !== caller || !text(caller.name) || !text(caller.attempt_id) || !text(thread.id) || !text(thread.machine) || (caller.machine && caller.machine !== thread.machine)) fail();
}
function exact(thread, caller, binding, { historicalOnly = true } = {}) {
  owner(thread, caller);
  if (!binding || binding.role !== 'verifier') fail();
  const matchingRounds = (thread.comparison_rounds || []).filter(r => r.id === binding.round_id);
  const round = matchingRounds[0];
  const slots = round?.slots?.filter(s => s.slot === binding.slot) || [];
  const slot = slots[0], child = slot?.children?.at(-1);
  const sessions = workRounds.currentSessions(thread).filter(s => s.name === binding.reporter && s.attempt_id === binding.attempt_id);
  const session = sessions[0];
  if (matchingRounds.length !== 1 || slots.length !== 1 || sessions.length !== 1 || !equal(round.build, thread.comparison_build) || round.local_run_id !== thread.local_run_id || slot.omission || !child || !session || child.name !== session.name || child.attempt_id !== session.attempt_id || child.started_by !== session.started_by || child.started_by !== round.starter || child.machine !== thread.machine || (session.machine && session.machine !== thread.machine) || child.replaces !== session.comparison_report?.replaces || !equal(child.revision, round.revision)) fail();
  const historical = workflow.historical(thread, round);
  if (!historical && (historicalOnly || round.sealed || thread.comparison_rounds.at(-1) !== round || round.starter !== caller.name || round.starter_attempt !== caller.attempt_id)) fail();
  let actual;
  try { actual = results.binding(thread, session); } catch { fail(); }
  if (!equal(actual, binding) || round.pass !== binding.pass || !equal(round.revision, binding.revision)) fail();
  return { round, slot, session, historical };
}
function request(thread, caller, binding, action) {
  exact(thread, caller, binding, { historicalOnly: false });
  if (!['reconcile', 'preserve', 'stop-status'].includes(action)) fail();
  return { action, thread_id: thread.id, binding: copy(binding) };
}
// begin/apply bracket machine I/O. Repeating begin invalidates an older reply,
// including one from the same owner and action.
function begin(thread, caller, binding, action) {
  const body = request(thread, caller, binding, action);
  const { slot, session } = exact(thread, caller, binding, { historicalOnly: false });
  const saved = (slot._report_recovery ||= []).find(item => equal(item.binding, binding)) || { binding: copy(binding) };
  if (!slot._report_recovery.includes(saved)) slot._report_recovery.push(saved);
  if (!equal(saved.binding, binding)) fail();
  if (action === 'stop-status' && (saved.custody?.state !== 'preserved' || !equal(saved.custody_fence, fence(session)))) fail();
  const token = crypto.randomUUID();
  (saved.requests ||= {})[action] = { token, owner: caller.name, attempt_id: caller.attempt_id, owner_fence: fence(caller), source_fence: fence(session) };
  return { token, body };
}
function apply(thread, caller, binding, action, token, response) {
  const { slot, session, historical } = exact(thread, caller, binding, { historicalOnly: false });
  const saved = slot._report_recovery?.find(item => equal(item.binding, binding)), pending = saved?.requests?.[action];
  if (!saved || !equal(saved.binding, binding) || !pending || pending.token !== token || pending.owner !== caller.name || pending.attempt_id !== caller.attempt_id || !equal(pending.owner_fence, fence(caller)) || !equal(pending.source_fence, fence(session)) || !response || typeof response !== 'object') fail();
  const reason = response.reason;
  if (reason !== undefined && (typeof reason !== 'string' || reason.length > 200 || !/^[a-zA-Z0-9 _.-]*$/.test(reason))) fail();
  if (action === 'reconcile') {
    if (!['found', 'pending', 'unresolved'].includes(response.state)) fail();
    if (response.state === 'found') {
      if (!text(response.event_id) || typeof response.text !== 'string' || !response.text.trim() || Buffer.byteLength(response.text) > 128 * 1024) fail();
      const work = (thread._report_lookup_work || []).find(item => equal(item.binding, binding));
      if (work && work.event_id !== response.event_id) fail();
      if (historical) {
        const entry = workflow.selectVerifier(thread, session, thread.machine, { event_id: response.event_id, report_text: response.text });
        session.finished = true;
        session._finished_at = new Date().toISOString();
        delete session._working_after_finish;
        session.owes_reply = false;
        if (work) { work.state = 'settled'; delete work.reason; }
        saved.reconcile = { state: 'found' };
      } else {
        // The active verifier still uses its ordinary intake and result path.
        saved.reconcile = { state: 'pending' };
      }
    } else saved.reconcile = { state: response.state, ...(reason === undefined ? {} : { reason }) };
  } else if (action === 'preserve') {
    if (!['preserved', 'pending', 'unresolved'].includes(response.state) || (response.state === 'preserved' && typeof response.stop_required !== 'boolean')) fail();
    const sourceFence = fence(session);
    const sameSource = equal(saved.custody_fence, sourceFence);
    const stopRequired = response.stop_required || (sameSource && saved.custody?.stop_required === true);
    const missing = Number.isSafeInteger(response.missing_sources) && response.missing_sources >= 0 ? { missing_sources: response.missing_sources } : {};
    saved.custody = { state: response.state, ...(response.state === 'preserved' ? { stop_required: stopRequired, ...missing } : {}), ...(reason === undefined ? {} : { reason }) };
    saved.custody_fence = sourceFence;
    if (!sameSource) delete saved.stop;
  } else if (action === 'stop-status') {
    if (saved.custody?.state !== 'preserved' || !equal(saved.custody_fence, fence(session)) || !['stopped', 'pending'].includes(response.state)) fail();
    saved.stop = { state: response.state };
  } else fail();
  delete saved.requests[action];
  return copy(saved);
}
function status(thread, caller, binding) {
  const { round, slot, session, historical } = exact(thread, caller, binding, { historicalOnly: false });
  const entries = (thread._comparison_results || []).filter(e => equal(e.binding, binding));
  if (entries.length > 1) fail();
  const entry = entries[0];
  const registrations = entry ? (round._registrations || []).filter(r => r.result_id === entry.id) : [];
  if (registrations.length > 1) fail();
  const registration = registrations[0];
  const disposition = slot._report_recovery?.find(item => equal(item.binding, binding));
  const custodyValid = disposition && equal(disposition.custody_fence, fence(session));
  const work = (thread._report_lookup_work || []).find(item => equal(item.binding, binding));
  const safe = { historical, ...(work?.reason ? { reason: work.reason } : {}), ...(disposition?.reconcile ? { reconcile: { state: disposition.reconcile.state, ...(disposition.reconcile.reason ? { reason: disposition.reconcile.reason } : {}) } } : {}), ...(custodyValid && disposition.custody ? { custody: copy(disposition.custody) } : {}), ...(custodyValid && disposition.stop ? { stop: copy(disposition.stop) } : {}) };
  if (!registration) return { state: work?.state === 'pending' || disposition?.reconcile?.state === 'pending' ? 'pending' : 'unresolved', ...safe };
  // Older accepted registrations predate the saved receipt field. The durable
  // accepted state is itself proof of the journal acknowledgement.
  if (registration.state !== 'accepted') return { state: 'pending', ...safe };
  if (registration.receipt && (registration.receipt.accepted !== true || registration.receipt.result_id !== entry.id)) fail();
  return { state: 'found', ...(historical ? { result_id: entry.id } : {}), ...safe };
}
function read(thread, caller, binding, resultId) {
  const state = status(thread, caller, binding);
  if (state.state !== 'found' || state.result_id !== resultId) fail();
  const { round } = exact(thread, caller, binding);
  const item = round._registrations.find(r => r.result_id === resultId);
  if (typeof item.payload?.report_text !== 'string') fail();
  return { result_id: resultId, text: item.payload.report_text };
}
function list(thread, caller) {
  owner(thread, caller);
  const out = [];
  for (const round of thread.comparison_rounds || []) {
    const historical = workflow.historical(thread, round);
    if ((!historical && (round.sealed || thread.comparison_rounds.at(-1) !== round)) || !equal(round.build, thread.comparison_build) || round.local_run_id !== thread.local_run_id) continue;
    for (const slot of round.slots || []) {
      const child = slot.children?.at(-1);
      if (!child || slot.omission) continue;
      const session = workRounds.currentSessions(thread).find(s => s.name === child.name && s.attempt_id === child.attempt_id);
      if (!session) fail();
      const binding = results.binding(thread, session);
      if (!historical && !slot._report_recovery?.some(item => equal(item.binding, binding)) && !(thread._report_lookup_work || []).some(item => equal(item.binding, binding) && item.state !== 'settled')) continue;
      out.push({ binding, ...status(thread, caller, binding) });
    }
  }
  return out;
}
// Call before opening a fresh round, under the same lock as open. Validate all
// attempts before marking any registration historical; save together with open.
function prepareFresh(thread, caller) {
  const previous = thread.comparison_rounds?.at(-1);
  if (!previous) return [];
  if (!workflow.historical(thread, previous)) {
    if (list(thread, caller).some(entry => entry.binding.round_id === previous.id && entry.state === 'unresolved')) fail();
    return [];
  }
  const entries = list(thread, caller).filter(entry => entry.binding.round_id === previous.id && entry.state !== 'found');
  for (const entry of entries) {
    if (entry.custody?.state !== 'preserved' || (entry.custody.stop_required && entry.stop?.state !== 'stopped')) fail();
  }
  for (const entry of entries) {
    const { round, slot } = exact(thread, caller, entry.binding);
    slot._report_recovery.find(item => equal(item.binding, entry.binding)).historical = true;
    for (const item of round._registrations || []) if (item.payload?.session === entry.binding.reporter && item.payload?.attempt_id === entry.binding.attempt_id) workflow.classifyRegistration(thread, round.id, item.result_id);
  }
  return entries;
}

function requestBinding(thread, caller, input, options) {
  const round = thread.comparison_rounds?.find(item => item.id === input.verification_round);
  const slot = round?.slots?.find(item => item.slot === input.verification_slot);
  const reporter = slot?.children?.at(-1);
  if (!reporter || reporter.attempt_id !== input.attempt) fail();
  const session = workRounds.currentSessions(thread).find(item => item.name === reporter.name && item.attempt_id === reporter.attempt_id);
  if (!session) fail();
  const binding = results.binding(thread, session);
  exact(thread, caller, binding, options);
  return binding;
}

function readRequest(thread, input) {
  const caller = workRounds.currentSessions(thread).find(item => item.name === input.calling_session);
  return read(thread, caller, requestBinding(thread, caller, input), input.result);
}

async function reconcileRequest(hub, id, input) {
  const underLock = fn => hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const caller = workRounds.currentSessions(thread).find(item => item.name === input.calling_session);
    const binding = requestBinding(thread, caller, input, { historicalOnly: false });
    return fn(thread, caller, binding);
  });
  let current;
  for (const action of ['reconcile', 'preserve', 'stop-status']) {
    const pending = await underLock(async (thread, caller, binding) => {
      const saved = status(thread, caller, binding);
      if (action === 'stop-status' && (saved.custody?.state !== 'preserved' || !saved.custody.stop_required)) return null;
      const result = begin(thread, caller, binding, action);
      await hub.save(thread);
      return { ...result, machine: thread.machine };
    });
    if (!pending) continue;
    let reply;
    try { reply = await hub.call(pending.machine, '/v1/comparisons/recovery', 'POST', pending.body); }
    catch { continue; }
    current = await underLock(async (thread, caller, binding) => {
      if (thread.machine !== pending.machine || !equal(pending.body.binding, binding)) fail();
      apply(thread, caller, binding, action, pending.token, reply);
      await hub.save(thread);
      return status(thread, caller, binding);
    });
  }
  return current ?? underLock((thread, caller, binding) => status(thread, caller, binding));
}

module.exports = { exact, request, begin, apply, status, read, list, prepareFresh, requestBinding, readRequest, reconcileRequest };

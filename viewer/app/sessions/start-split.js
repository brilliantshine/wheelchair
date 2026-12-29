'use strict';
// Starts that draw on a split quota
const { preparePlacement } = require('./placement');
const { antigravitySelection: { PHYSICAL_PROVIDER } } = require('../../../connectors');
const { outOfDate } = require('../ready.js');
const { isDeepStrictEqual } = require('node:util');
const { checkedBuildStart, UNANSWERED } = require('./start-request');
const { setWaitDetail } = require('./start-checks');
const { appError } = require('../state.js');


// The admission tuple of a split start: a change in any field is a different start for the machine.
const SPLIT_TUPLE = ['cli', 'account', 'machine', 'quota_pool', 'model', 'effort', 'sign_in_generation'];
const dispatchAttempt = body => body.dispatch_attempt_id || body.attempt_id;

const frozenTuple = (pending, thread) => ({
  cli: pending.body.cli, account: pending.body.account?.id, machine: pending.machine || thread.machine,
  quota_pool: pending.body.quota_pool, model: pending.body.model, effort: pending.body.effort, sign_in_generation: pending.body.sign_in_generation,
});
// A fresh placement either confirms the frozen start, identifies a change, or keeps it waiting.
async function splitPlacement(hub, thread, session, pending) {
  let candidate;
  try { candidate = await preparePlacement(hub, structuredClone(thread), session.role, pending.input, { saveOnError: false }); }
  catch (error) { return { changed: false, wait: { provider: PHYSICAL_PROVIDER, quota_pool: pending.body.quota_pool, reason: error.message } }; }
  if (candidate.wait) return { changed: false, wait: candidate.selection?.wait || candidate.wait };
  const fresh = {
    cli: candidate.cli, account: candidate.selection.account.id, machine: thread.machine,
    quota_pool: candidate.selection.quota_pool, model: candidate.resolved.model, effort: candidate.sessionEffort, sign_in_generation: candidate.selection.sign_in_generation,
  };
  const stored = frozenTuple(pending, thread);
  return { changed: SPLIT_TUPLE.some((field) => (stored[field] ?? null) !== (fresh[field] ?? null)), wait: null };
}

// Asks the target to admit nothing more under the exact frozen dispatch. Only an admitted
// receipt for that dispatch or a durable retirement is an answer; anything else keeps it.
async function retireSplitStart(hub, thread, pending) {
  const { body } = pending;
  try {
    const answer = await hub.call(pending.machine || thread.machine, '/v1/sessions/retire-if-unadmitted', 'POST', { name: body.name, thread_id: body.thread_id, attempt_id: dispatchAttempt(body) }, 10_000);
    const admitted = answer?.session;
    if (answer?.state === 'admitted' && admitted && typeof admitted === 'object' && admitted.name === body.name && (admitted.attempt_id ?? body.attempt_id) === body.attempt_id) return answer;
    if (answer?.state === 'retired') return answer;
    return { state: 'unknown', error: 'the machine gave no retirement receipt' };
  } catch (error) { return { state: 'unknown', error: error.body?.error || error.message }; }
}

// Spec 5: a saved split dispatch is sent, replayed or retired only while its physical target
// runs this hub's commit. Null when it may proceed, else why it is held; no answer holds it.
async function splitTargetGate(hub, machine) {
  let status;
  try { status = await hub.call(machine, '/v1/status', 'GET'); }
  catch (error) { return `machine service status unavailable: ${error.body?.error || error.message}`; }
  if (!status || typeof status !== 'object') return 'machine service status unavailable';
  if (await outOfDate(hub, status)) return 'machine service out of date';
  return null;
}

// Read-only: the target's own listing of this exact dispatch, if it was admitted. It launches
// and retires nothing, so a held start can still collect a receipt during an upgrade.
async function admittedSplitReceipt(hub, machine, body) {
  if (body.comparison_build) {
    try {
      const { status, body: receipt } = await hub.client.startReceipt(machine, body);
      return status === 200 && receipt.state === 'started' && receipt.name === body.name
        && receipt.thread_id === body.thread_id && receipt.role === body.role && receipt.attempt_id === dispatchAttempt(body)
        && isDeepStrictEqual(receipt.comparison_build, body.comparison_build) ? checkedBuildStart(body, receipt.session) : null;
    } catch { return null; }
  }
  let listed;
  try { listed = await hub.call(machine, '/v1/sessions', 'GET'); } catch { return null; }
  if (!Array.isArray(listed)) return null;
  const entry = listed.find((item) => item && typeof item === 'object' && item.managed !== false
    && item.name === body.name && item.thread_id === body.thread_id && item.attempt_id === body.attempt_id);
  if (!entry) return null;
  const { managed: _managed, running: _running, ...receipt } = entry;
  return receipt;
}

// Leaves a split start whose dispatch is still open to the waiting retry, which repeats it.
function holdSplitStart(session, reason, wait = null) {
  Object.assign(session, { live: true, status: 'waiting', waiting_until: wait?.until || new Date(Date.now() + 60000).toISOString(), waiting_reason: reason, error: reason });
  if (wait?.provider) session.waiting_provider = wait.provider;
  else delete session.waiting_provider;
  setWaitDetail(session, wait);
  delete session.ended_at;
}

// A caller with an attempt runs the same command again; a start without one is left waiting.
function heldSplitStart(session) {
  if (!session.attempt_id) return session;
  throw appError(503, UNANSWERED);
}
module.exports = { splitTargetGate, admittedSplitReceipt, holdSplitStart, heldSplitStart, splitPlacement, retireSplitStart, dispatchAttempt };

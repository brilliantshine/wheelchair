'use strict';

const { appError } = require('./state.js');
const { publicDelivery, resolveRetry } = require('./delivery-status.js');

const activeRetries = new WeakMap();

function getActiveMap(hub) {
  let active = activeRetries.get(hub);
  if (!active) { active = new Map(); activeRetries.set(hub, active); }
  return active;
}

async function admitCandidate(hub, threadId, token) {
  const sessions = require('./sessions.js');
  const thread = await hub.thread(threadId);
  if (thread.project_lead) await require('./project-lead.js').checkCurrent(hub, thread);
  const action = resolveRetry(hub, thread, token);
  if (!action.eligible) return null;
  const { target, entry } = action;
  if (action.kind === 'ready') return { ready: true, name: target.name, entryId: entry.id };

  if (action.kind === 'completion') {
    const completion = action.completion || {
      type: 'turn-ended', session: target.name, thread_id: threadId,
      pane_generation: target.pane_generation,
      submission: { id: target.active_submit_id, state: 'done' },
    };
    await sessions.event(hub, completion, new Date().toISOString(), {
      thread, deliver: false, recovered: action.seam === 'managed',
      skipDefer: true, skipFollowBoundary: action.seam === 'receipt',
    });
  }

  return sessions.canDeliver(hub, thread, target) && target.queue?.[0]?.id === entry.id
    ? { name: target.name, entryId: entry.id, identity: sessions.retryHeadIdentity(thread, target, target.queue[0]) }
    : null;
}

async function dispatchRetry(hub, threadId, token, candidate, { recoverReady, submitHead }) {
  if (candidate?.ready) await recoverReady(threadId, token, candidate.name, candidate.entryId);
  else if (candidate) await submitHead(threadId, candidate.name, candidate.entryId, candidate.identity);
  const current = publicDelivery(hub, await hub.thread(threadId));
  return {
    ok: true,
    delivery: current?.delivery || null,
    ...(current?.follow_update ? { delivery_status: { follow_update: current.follow_update } } : {}),
  };
}

function retryDelivery(hub, threadId, token, callbacks) {
  const active = getActiveMap(hub);
  const key = JSON.stringify([threadId, token]);
  if (active.has(key)) return active.get(key);
  const work = (async () => {
    const candidate = await hub.withCoordinatedThread(threadId, () => admitCandidate(hub, threadId, token));
    return dispatchRetry(hub, threadId, token, candidate, callbacks);
  })().finally(() => active.delete(key));
  active.set(key, work);
  return work;
}

async function admitRetryDelivery(hub, threadId, token, callbacks) {
  const active = getActiveMap(hub);
  let existingWork = null;
  let dispatchFn = null;
  await hub.withCoordinatedThread(threadId, async () => {
    const target = await hub.thread(threadId);
    require('./handoff.js').refuseFrozen(hub, target);
    const resolvedToken = token || publicDelivery(hub, target)?.delivery?.retry_token;
    if (!resolvedToken) throw appError(409, 'no retryable delivery failure on this thread');
    const key = JSON.stringify([threadId, resolvedToken]);
    if (active.has(key)) {
      existingWork = active.get(key);
      return;
    }
    // Registered before anything is awaited, so a press on the route during admission joins this retry.
    let startDispatch, failAdmission;
    const admitted = new Promise((resolve, reject) => { startDispatch = resolve; failAdmission = reject; });
    const work = admitted
      .then((candidate) => dispatchRetry(hub, threadId, resolvedToken, candidate, callbacks))
      .finally(() => active.delete(key));
    work.catch(() => {});
    active.set(key, work);
    let candidate;
    try { candidate = await admitCandidate(hub, threadId, resolvedToken); }
    catch (error) { failAdmission(error); throw error; }
    dispatchFn = () => {
      startDispatch(candidate);
      return work;
    };
  });
  return existingWork ? () => existingWork : dispatchFn;
}

module.exports = { retryDelivery, admitRetryDelivery };

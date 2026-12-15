'use strict';

const { publicDelivery, resolveRetry } = require('./delivery-status.js');

const activeRetries = new WeakMap();

function retryDelivery(hub, threadId, token, { recoverReady, submitHead }) {
  let active = activeRetries.get(hub);
  if (!active) { active = new Map(); activeRetries.set(hub, active); }
  const key = JSON.stringify([threadId, token]);
  if (active.has(key)) return active.get(key);
  const work = retry(hub, threadId, token, { recoverReady, submitHead }).finally(() => active.delete(key));
  active.set(key, work);
  return work;
}

async function retry(hub, threadId, token, { recoverReady, submitHead }) {
  const sessions = require('./sessions.js');
  const candidate = await hub.withCoordinatedThread(threadId, async () => {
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
  });
  if (candidate?.ready) await recoverReady(threadId, token, candidate.name, candidate.entryId);
  else if (candidate) await submitHead(threadId, candidate.name, candidate.entryId, candidate.identity);
  const current = publicDelivery(hub, await hub.thread(threadId));
  return {
    ok: true,
    delivery: current?.delivery || null,
    ...(current?.follow_update ? { delivery_status: { follow_update: current.follow_update } } : {}),
  };
}

module.exports = { retryDelivery };

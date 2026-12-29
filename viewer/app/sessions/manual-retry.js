'use strict';
// Retry a message or agent check when the user asks
module.exports = { retryOrdinaryHead, retryRosterReadiness, retryHeadIdentity };
const { currentLiveLead } = require('../lead-recipient.js');
const { isDeepStrictEqual } = require('node:util');
const { deliver } = require('./deliver');
const { runSplitJob } = require('./delivery-wakes');
const { readSnapshotForWork } = require('./work-reads');
const { recoverRosterReady } = require('./readiness');


function retryHeadIdentity(thread, target, entry) {
  return [
    thread.machine, target.session_instance ?? null, target.pane_generation ?? null,
    target.restart_attempt ?? null, entry.submit_id ?? null,
  ];
}

// Retry only the requested head, sharing normal admission and split transport with queue wakes.
async function retryOrdinaryHead(hub, threadId, name, entryId, identity) {
  const split = { jobs: [] };
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = currentLiveLead(thread);
    const entry = target?.queue?.[0];
    if (target?.name !== name || entry?.id !== entryId || thread.archived
        || !isDeepStrictEqual(retryHeadIdentity(thread, target, entry), identity)) return;
    await deliver(hub, thread, target, { coordinated: true, split, expectedEntry: entryId });
  });
  for (const job of split.jobs) await runSplitJob(hub, job);
}

async function retryRosterReadiness(hub, threadId, token, name, entryId) {
  const before = await readSnapshotForWork(hub, threadId);
  if (!before || before.archived) return;
  const observedAt = Date.now();
  const listed = await hub.call(before.machine, '/v1/sessions', 'GET', undefined, 5000).catch(() => []);
  if (!Array.isArray(listed)) return;
  const remote = listed.find(item => item.name === name);
  const repaired = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (thread.machine !== before.machine || thread.archived) return null;
    const action = require('../delivery-status.js').resolveRetry(hub, thread, token);
    if (!action.eligible || action.kind !== 'ready' || action.target.name !== name || action.entry.id !== entryId) return null;
    if (!recoverRosterReady(hub, thread, action.target, remote, observedAt)) return null;
    await hub.save(thread);
    return retryHeadIdentity(thread, action.target, action.entry);
  });
  if (repaired) await retryOrdinaryHead(hub, threadId, name, entryId, repaired);
}

'use strict';
// Retry starts that are waiting
const { hasUnansweredBuild } = require('./start-checks');
const { resumeUnanswered } = require('./start-resume');
const planning = require('../planning.js');
const { appError } = require('../state.js');
const { startSession } = require('./start');
const projectLead = require('../project-lead.js');
const { deliver } = require('./deliver');
const succession = require('../succession.js');
const { currentLiveLead } = require('../lead-recipient.js');
const leadRecovery = require('../lead-recovery.js');
const { applyProjectTools } = require('./tool-status');
const { enqueue } = require('./queue');


const awaitingWaitingReceipt = target => Boolean(hasUnansweredBuild(target) && target.unanswered_start.from_waiting);

async function retryWaiting(hub) {
  // Only the retry_waiting bucket's records: the predicate covers every branch below.
  const threads = await require('../thread-work.js').snapshotsFor(hub, 'retry_waiting');
  const awaitingReceipt = awaitingWaitingReceipt;
  // Once capacity freed the reservation, no foreground command remained to retry its lost reply.
  for (const snapshot of threads.filter(thread => !thread.archived && thread.sessions.some(awaitingReceipt))) {
    await hub.withThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      if (thread.archived || require('../handoff.js').frozen(hub, thread)) return;
      for (const target of thread.sessions.filter(awaitingReceipt)) {
        if (target.role !== 'lead' && (require('../round-start.js').pending(thread) || require('../base-switch.js').preparing(thread))) continue;
        await resumeUnanswered(hub, thread, target).catch(() => {});
      }
    }).catch(() => {});
  }
  const waiting = threads.flatMap((t) => t.sessions.filter((s) => s.live && s.status === 'waiting').map((s) => ({ thread: t.id, name: s.name, role: s.role, package_of: t.package_of || null, restart_attempt: s.restart_attempt || null, at: s.created_at }))).sort((a, b) => a.at.localeCompare(b.at));
  for (const item of waiting) {
    if (item.role !== 'lead' && threads.some(t => t.id === item.thread && (require('../round-start.js').pending(t) || require('../base-switch.js').preparing(t)))) continue;
    if (threads.some((t) => t.id === item.thread && t.sessions.some((s) => s.name === item.name && planning.is(s)))) {
      // Not awaited: slow placement must not hold up other waiting starts and queue retries.
      planning.launch(hub, item.thread, item.name).catch(() => {});
      continue;
    }
    if (item.role === 'lead' && item.restart_attempt) {
      await require('../live-restart.js').resumeWaiting(hub, item.thread, item.name, item.restart_attempt).catch(() => {});
      continue;
    }
    const retry = async () => {
      const thread = await hub.thread(item.thread);
      const target = thread.sessions.find((s) => s.name === item.name && s.live && s.status === 'waiting');
      if (target) {
        if (target.role === 'lead' && thread.package_of) {
          if (thread.archived) throw appError(409, 'this thread is archived');
          await require('../threads.js').assertPackageMemberStartAllowed(hub, thread);
        }
        let started;
        try { started = await startSession(hub, thread, { ...target.pending_start, _waiting: target }); }
        catch (error) { await projectLead.waitingStart(hub, thread.id, item.name, error).catch(() => {}); throw error; }
        finally { await require('../start-problems.js').closeEnded(hub, thread.id); }
        await projectLead.waitingStart(hub, thread.id, item.name, null);
        if (thread.imported && started.role === 'lead' && started.status !== 'waiting') await deliver(hub, thread, started);
      }
    };
    const start = item.role === 'lead' && item.package_of
      ? hub.withCoordinatedThread(item.thread, retry)
      : hub.withThread(item.thread, retry);
    await start.catch(() => {});
  }
  await Promise.all(threads.map(async snapshot => {
    if (succession.needsGatedReconcile(hub, snapshot)) await succession.reconcileGated(hub, snapshot.id);
    if (succession.needsReconcile(snapshot)) {
      await succession.reconcile(hub, snapshot.id, snapshot._succession.attempt_id);
      return;
    }
    const target = currentLiveLead(snapshot);
    if (snapshot.archived || !target?.queue?.length) return;
    await hub.withCoordinatedThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      const lead = currentLiveLead(thread);
      if (lead) {
        if (succession.ownedLimit(thread, lead)) await succession.refreshOwnedLimit(hub, thread, lead);
        await deliver(hub, thread, lead, { successionOnly: true, coordinated: true });
      }
    }).catch(() => {});
  }));
  for (const t of threads.filter((item) => !item.archived && item.sessions.some((s) => s.live && s.recovery))) {
    await hub.withThread(t.id, async () => {
      const thread = await hub.thread(t.id);
      for (const target of thread.sessions) {
        if (target.live && target.recovery && !target.restart_hold) {
          await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
        }
      }
    }).catch(() => {});
  }
}
module.exports = { awaitingWaitingReceipt, retryWaiting };

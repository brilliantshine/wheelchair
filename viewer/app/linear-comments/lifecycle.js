'use strict';

const settings = require('../settings');
const projectLead = require('../project-lead');
const { currentLiveLead } = require('../lead-recipient');
const liveRestart = require('../live-restart');
const followRecovery = require('../project-follow-recovery');
const { isEligibleLinkThread } = require('./scope');

function parseProjectKey(projectKey) {
  try {
    const parsed = JSON.parse(projectKey);
    if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(p => typeof p === 'string')) {
      return { machine: parsed[0], project: parsed[1] };
    }
  } catch { /* invalid */ }
  return null;
}

// Strict check for the exact active eligible lead session (rejects waiting slots,
// retired/failed succession candidates, and mismatched session instances).
function isEligibleLiveLead(thread, callingSession = null, { sessionInstance = undefined, allowStarting = false } = {}) {
  if (!thread || thread.archived || thread.handed_off) return null;
  const live = currentLiveLead(thread);
  if (!live) return null;
  if (live.retired_unadmitted || live.succession_candidate || live.succession_failed) return null;
  if (live.status === 'waiting' || live.status === 'pending') return null;
  if (!allowStarting && live.status === 'starting') return null;
  if (thread.active_lead && thread.active_lead !== live.name) return null;
  if (callingSession && live.name !== callingSession) return null;
  if (sessionInstance !== undefined && (live.session_instance ?? null) !== (sessionInstance ?? null)) return null;
  return live;
}

async function resolveThreadLead(hub, projectKey, threadIds) {
  const parts = parseProjectKey(projectKey);
  if (!parts || !threadIds.length) return null;
  for (const threadId of threadIds) {
    let thread;
    try { thread = await hub.threadSnapshot(threadId); } catch { continue; }
    if (!isEligibleLinkThread(thread)) continue;
    const lead = isEligibleLiveLead(thread, null, { allowStarting: true });
    return { thread, lead, live: Boolean(lead) };
  }
  return null;
}

async function findProjectLeadThread(hub, projectKey) {
  const parts = parseProjectKey(projectKey);
  if (!parts) return null;
  const [registry, threads, value] = await Promise.all([
    hub.machines(),
    hub.pollingThreads(),
    settings.load(hub),
  ]);
  if (value.project_leads !== 'on') return { off: true, thread: null, lead: null };
  const found = await projectLead.find(hub, registry, threads, projectKey);
  if (!found) return { off: false, thread: null, lead: null, missing: true };
  // Load full thread snapshot because pollingThreads() omits session_instance.
  let thread;
  try { thread = await hub.threadSnapshot(found.id); } catch { return { off: false, thread: null, lead: null, missing: true }; }
  const canonical = await settings.canonicalMachine(hub, thread.machine, registry);
  const refusal = projectLead.eligibility(thread, value, canonical, hub.removingProjects);
  if (refusal) return { off: refusal.status === 404, refusal, thread: null, lead: null };
  const lead = isEligibleLiveLead(thread, null, { allowStarting: true });
  return { off: false, thread, lead, live: Boolean(lead) };
}

function projectLeadHoldReason(thread) {
  if (!thread) return null;
  if (thread.stop_pending) return 'stopped';
  if (liveRestart.isPending(thread)) return 'restart-pending';
  if (thread.lead_start_error) return 'start-error';
  if (followRecovery.hasPendingRecovery(thread) || followRecovery.hasUncertainFollowUpdate(thread)) return 'recovery-pending';
  const leads = (thread.sessions || []).filter(s => s.role === 'lead');
  if (leads.some(s => s.live && s.status === 'waiting')) return 'waiting-slot';
  if (leads.length && !leads.some(s => s.live)) {
    const latest = leads.at(-1);
    if (latest.status === 'failed' || latest.error || latest._launch_failure) return 'start-error';
    // Real explicit stop clears `stop_pending` once machine confirms stop, leaving status='stopped'.
    if (latest.status === 'stopped') return 'stopped';
    if (['stopped', 'user', 'explicit'].includes(latest.end_reason)) return 'stopped';
  }
  return null;
}

async function wakeProjectLead(router, projectKey) {
  if (router.wakingProjects.has(projectKey)) return { waking: true };
  const parts = parseProjectKey(projectKey);
  if (!parts) return { ok: false, reason: 'invalid-project' };

  const promise = (async () => {
    const existingInfo = await findProjectLeadThread(router.hub, projectKey);
    if (existingInfo?.off) return { ok: false, reason: 'project-leads-off' };
    if (existingInfo?.refusal) return { ok: false, reason: 'unavailable' };

    let plThread = existingInfo?.thread || null;
    if (plThread) {
      // Do NOT call projectLead.ensure() on an existing thread because ensure() clears stop_pending.
      const holdBeforeLock = projectLeadHoldReason(plThread);
      if (holdBeforeLock) return { ok: false, reason: holdBeforeLock };
    } else {
      try {
        plThread = await projectLead.ensure(router.hub, { machine: parts.machine, path: parts.project });
      } catch (error) {
        return { ok: false, reason: error.status === 404 ? 'project-leads-off' : 'unavailable' };
      }
    }

    return router.hub.withThread(plThread.id, async () => {
      const current = await router.hub.thread(plThread.id);
      try {
        await projectLead.guard(router.hub, current);
      } catch (error) {
        return { ok: false, reason: error.status === 404 ? 'project-leads-off' : 'unavailable' };
      }
      const hold = projectLeadHoldReason(current);
      if (hold) return { ok: false, reason: hold };
      const live = isEligibleLiveLead(current, null, { allowStarting: true });
      if (live) return { ok: true, thread: current, lead: live, mode: 'live' };
      try {
        const started = await projectLead.startLead(router.hub, current, null, {});
        const refreshed = await router.hub.thread(plThread.id);
        if (!started) {
          const postHold = projectLeadHoldReason(refreshed);
          return { ok: false, reason: postHold || 'restart-pending' };
        }
        if (started.lead?.status === 'waiting') return { ok: false, reason: 'waiting-slot' };
        if (started.lead?.status === 'failed') return { ok: false, reason: 'start-error' };
        const lead = isEligibleLiveLead(refreshed, null, { allowStarting: true });
        return { ok: Boolean(lead), thread: refreshed, lead, mode: started.first ? 'started' : 'restarted' };
      } catch {
        const refreshed = await router.hub.thread(plThread.id).catch(() => null);
        const postHold = projectLeadHoldReason(refreshed);
        return { ok: false, reason: postHold || 'start-failed' };
      }
    });
  })().finally(() => {
    if (router.wakingProjects.get(projectKey) === promise) router.wakingProjects.delete(projectKey);
  });

  router.wakingProjects.set(projectKey, promise);
  return promise;
}

function enqueueDelivery(hub, thread, lead, ref, options) {
  const delivery = require('../linear-comment-delivery.js');
  return delivery.enqueue(hub, thread, lead, ref, options);
}

module.exports = {
  parseProjectKey,
  isEligibleLiveLead,
  resolveThreadLead,
  findProjectLeadThread,
  projectLeadHoldReason,
  wakeProjectLead,
  enqueueDelivery,
};

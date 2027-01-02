'use strict';
// Run sends outside the thread lock and wake waiting messages
module.exports = { wakeOrdinary, isFollowUpdateDispatching, releaseTransferred, runSplitJob, splitState, collectTurnInput };
const { currentLiveLead } = require('../lead-recipient.js');
const succession = require('../succession.js');
const { performLegacySubmit, applyLegacyResult } = require('./deliver-legacy');
const settingsStore = require('../settings.js');
const { appError } = require('../state.js');
const projectLead = require('../project-lead.js');
const { applyEnrolledResult, enrolledAccountLimit, deliverEnrolled } = require('./deliver-enrolled');
const turnInput = require('../turn-input.js');
const { canDeliver } = require('./delivery-gates');
const { deliver } = require('./deliver');


// Ordinary enrolled submits made outside the thread lock. `inflight` holds the one job per thread
// between its saved reservation and its settlement, so another wake cannot send the same entry twice;
// `wakes` coalesces repeated wakes of a thread into one running pass.
const splitStates = new WeakMap();
const MAX_ORDINARY_WAKES = 32;
function splitState(hub) {
  let state = splitStates.get(hub);
  if (!state) { state = { inflight: new Map(), wakes: new Map() }; splitStates.set(hub, state); }
  return state;
}

// The saved reservation must still be exactly the one the job sent: same thread machine, session
// instance and pane, the same head entry and submit ID, and the same receipt state. Anything else
// (an archive, a restart, a hold, a new head) leaves the entry for its own reconciliation.
function splitFence(hub, fresh, job) {
  if (!fresh || fresh.archived || fresh._archive_input_hold || fresh.machine !== job.machine
      || require('../archive-confirmed.js').closed(fresh) || require('../handoff.js').frozen(hub, fresh)) return null;
  const target = fresh.sessions.find(item => item.name === job.name);
  if (!target || !target.live || target.restart_hold
      || (target.session_instance ?? null) !== job.fence.session_instance
      || (target.pane_generation ?? null) !== job.fence.pane_generation
      || (target.restart_attempt ?? null) !== job.fence.restart_attempt
      || (target.role === 'lead' && currentLiveLead(fresh)?.name !== target.name) || succession.blocksDelivery(fresh, target)) return null;
  const next = target.queue?.[0];
  const submitId = job.legacy ? job.fence.submit_id : job.body.id;
  if (!next || next.id !== job.fence.entry_id || next.submit_id !== submitId) return null;
  if (job.legacy) {
    if (next._lead_input?.protocol !== job.fence.protocol || next._lead_input?.state !== job.fence.state
        || (next._lead_input && next._lead_input.id !== submitId)) return null;
    const guard = target.managed_turn_guard;
    const sentGuard = job.legacy.request.guard;
    if (job.legacy.request.managedEligible
        && (guard?.generation !== sentGuard?.generation || guard?.delivery_id !== sentGuard?.delivery_id)) return null;
  } else if (next._lead_input?.id !== submitId || next._lead_input.protocol !== 'enrolled'
      || next._lead_input.state !== job.fence.state) return null;
  return { target, next };
}

// Make one collected ordinary submit with no thread lock held, then settle it under a fresh
// coordinated read. A pending or ambiguous outcome keeps the saved submit ID for the next retry.
async function runSplitJob(hub, job) {
  const state = splitState(hub);
  let outcome;
  const dispatch = async () => {
    if (job.linearCommentFresh) {
      const fresh = await hub.thread(job.threadId);
      const found = splitFence(hub, fresh, job);
      if (!found) return { error: Object.assign(new Error('linear comment fence changed'), { linearCommentVerdict: null }) };
      const verdict = await require('../linear-comment-delivery.js').canDeliver(hub, fresh, found.target, found.next);
      if (verdict !== true) return { error: Object.assign(new Error(verdict === false ? 'linear comment stale' : 'linear comment unavailable'), { linearCommentVerdict: verdict }) };
    }
    if (job.legacy) return performLegacySubmit(hub, job.legacy.request);
    try { return { res: await hub.call(job.machine, job.route, 'POST', job.body, 10_000) }; }
    catch (error) { return { error }; }
  };
  let more = false, accepted = false;
  try {
    try {
      if (job.projectDispatch) {
        const started = await settingsStore.withProjectDispatch(hub, job.projectDispatch.machine, job.projectDispatch.project, async () => {
          const fresh = await hub.thread(job.threadId);
          if (!fresh.project_lead || fresh.machine !== job.projectDispatch.machine || fresh.project !== job.projectDispatch.project) {
            throw appError(409, 'project dispatch scope changed');
          }
          await projectLead.checkCurrent(hub, fresh);
          return { result: dispatch() };
        });
        outcome = await started.result;
      } else outcome = await dispatch();
    } catch (error) { outcome = { error }; }
    await hub.withCoordinatedThread(job.threadId, async () => {
      try {
        if (hub.closed) return;
        const fresh = await hub.thread(job.threadId);
        const found = splitFence(hub, fresh, job);
        if (!found) return;
        if (job.linearCommentFresh && outcome?.error && Object.hasOwn(outcome.error, 'linearCommentVerdict')) {
          await require('../linear-comment-delivery.js').settleUnsentFresh(hub, fresh, found.target, found.next, outcome.error.linearCommentVerdict);
          return;
        }
        const applied = job.legacy
          ? await applyLegacyResult(hub, fresh, found.target, found.next, job.legacy.details, outcome, { split: true })
          : await applyEnrolledResult(hub, fresh, found.target, found.next, { initializing: false, sendNowMode: job.sendNowMode, safeTypingRefusal: job.safeTypingRefusal, ...outcome });
        accepted = Boolean(applied);
        more = Boolean(!job.manual && found.target.queue?.length && (applied
          || (job.body?.report && !found.next.submit_id && (found.target.turn_ended || found.target.queue[0] !== found.next))
          || (found.next.source === 'follow_update' && found.target.queue[0] !== found.next)));
      } finally { if (state.inflight.get(job.threadId) === job) state.inflight.delete(job.threadId); }
    });
  } finally { if (state.inflight.get(job.threadId) === job) state.inflight.delete(job.threadId); }
  if (more && !hub.closed) setImmediate(() => { if (!hub.closed) wakeOrdinary(hub, job.threadId, job.name).catch(() => {}); });
  else if (!hub.closed) setImmediate(() => { if (!hub.closed) require('../project-follow-delivery.js').schedule(hub, job.threadId); });
  return accepted;
}

function selectTurnInput(hub, thread, target) {
  return turnInput.select(hub, thread, target, { canDeliver, inFlight: splitState(hub).inflight.has(thread.id) });
}

async function collectTurnInput(hub, thread, target, split) {
  const input = selectTurnInput(hub, thread, target);
  if (!input) return false;
  if (input.notice) {
    if (await enrolledAccountLimit(hub, target)) return false;
    split.notices.push({ thread, name: target.name, body: input.notice });
  } else {
    const { entry, turnId, report } = input;
    if (!report) {
      target.queue.unshift(...target.queue.splice(target.queue.indexOf(entry), 1));
      (thread.queues ||= {})[target.name] = target.queue;
    }
    // The runner checks the committed native launch and turn before writing.
    await deliverEnrolled(hub, thread, target, entry, { midTurn: true, report, split, admissionStatus: {
      turn_id: turnId, session_instance: target.session_instance, pane_generation: target.pane_generation, account: target.account,
    } });
  }
  return true;
}

// Deliver on a fresh read. Repeated wakes join the running pass, which goes round again once.
function wakeOrdinary(hub, threadId, name) {
  const state = splitState(hub);
  const running = state.wakes.get(threadId);
  // A wake that joins a running pass returns at once: the pass picks its name up on the next round,
  // and the joiner's caller must not wait on another delivery's machine call.
  if (running) {
    running.names.add(name);
    running.again = true;
    return Promise.resolve();
  }
  if (state.wakes.size >= MAX_ORDINARY_WAKES) return Promise.resolve();
  const record = { names: new Set([name]), again: false, promise: null };
  state.wakes.set(threadId, record);
  record.promise = (async () => {
    try {
      while (!hub.closed) {
        record.again = false;
        const names = [...record.names];
        record.names.clear();
        const split = { jobs: [], notices: [] };
        try {
          // The plain thread lock, taken at once, as the event and message wakes always took it.
          await hub.withThread(threadId, async () => {
            const current = await hub.thread(threadId);
            if (current.archived) return;
            for (const wanted of names) {
              const recipient = current.sessions.find(item => item.name === wanted);
              if (!recipient) continue;
              if (!await collectTurnInput(hub, current, recipient, split)) await deliver(hub, current, recipient, { split });
            }
          });
        } catch { /* the periodic retry reaches it again */ }
        for (const notice of split.notices) turnInput.sendNotice(hub, notice.thread, notice.name, notice.body);
        for (const job of split.jobs) { record.job = job; await runSplitJob(hub, job).catch(() => {}); record.job = null; }
        if (record.retired || !record.again) break;
      }
    } finally { if (state.wakes.get(threadId) === record) state.wakes.delete(threadId); }
  })();
  return record.promise;
}

function isFollowUpdateDispatching(hub, thread, target, entry) {
  const job = splitState(hub).inflight.get(thread.id);
  return job?.name === target.name && job.fence.entry_id === entry.id
    && (job.legacy ? job.fence.submit_id : job.body.id) === entry.submit_id;
}

// A transferred exact attempt no longer owns the automatic dispatch slot. The old
// network reply remains fenced by splitFence and cannot settle the new queue head.
function releaseTransferred(hub, threadId, name, entry) {
  const state = splitState(hub);
  const job = state.inflight.get(threadId);
  if (!job || job.name !== name || job.fence.entry_id !== entry.id
      || (job.legacy ? job.fence.submit_id : job.body.id) !== entry.submit_id) return;
  state.inflight.delete(threadId);
  const wake = state.wakes.get(threadId);
  if (wake?.job === job) { wake.retired = true; state.wakes.delete(threadId); }
}

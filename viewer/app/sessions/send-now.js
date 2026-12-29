'use strict';
// Send now, and moving a message to the front
module.exports = { sendNow, requestSendNow };
const leadInput = require('../lead-input.js');
const { currentLiveLead } = require('../lead-recipient.js');
const { splitState, runSplitJob } = require('./delivery-wakes');
const { deliver } = require('./deliver');
const projectLead = require('../project-lead.js');
const { appError } = require('../state.js');
const succession = require('../succession.js');
const { isUnresolvedPinnedEntry } = require('./follow-up-prompts');
const { isCompacting } = require('./delivery-gates');


// The user's "Send now" on one of their queued messages: it goes to the lead at once instead of
// at the turn's end. Both CLIs take input typed mid-turn and read it at their next step, so
// the message joins the running turn rather than interrupting it.
// Save priority first. Status reads and submits run without the thread lock. Recheck
// the exact queue head and launch on every re-entry, including after restart context.
async function requestSendNow(hub, id, at, { background = false } = {}) {
  const plan = await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    require('../handoff.js').refuseFrozen(hub, thread);
    return prioritize(hub, thread, at);
  });
  if (!plan) return false;
  const execute = async () => {
    for (const entry of plan.entries) {
      if (hub.closed) return false;
      const split = { jobs: [], manual: true };
      if (plan.enrollable) {
        try { split.status = { value: await leadInput.fetchAdmissionStatus(hub, plan, plan) }; }
        catch (error) { split.status = { error }; }
      }
      const result = await hub.withThread(id, async () => {
        const thread = await hub.thread(id);
        const lead = currentLiveLead(thread);
        if (thread.archived || thread._archive_input_hold || require('../handoff.js').frozen(hub, thread)
            || thread.machine !== plan.machine || !lead || lead.name !== plan.name
            || lead.session_instance !== plan.session_instance || lead.pane_generation !== plan.pane_generation
            || lead.restart_attempt !== plan.restart_attempt || lead.account !== plan.account
            || lead.queue?.[0]?.id !== entry || splitState(hub).inflight.has(id)
            || require('../live-restart.js').isSendNowBlocked(thread, lead)
            || require('../project-follow-delivery.js').blocksSendNow(thread, lead)) return false;
        return deliver(hub, thread, lead, { midTurn: true, split, expectedEntry: entry });
      });
      const job = split.jobs[0];
      if (job) job.manual = true;
      if (!(job ? await runSplitJob(hub, job) : result)) return false;
    }
    return true;
  };
  if (!background) return execute();
  hub.trackDelivery(execute);
  return { queued: true };
}

// For internal callers that already own the thread lock.
async function sendNow(hub, thread, at) {
  const plan = await prioritize(hub, thread, at);
  if (!plan) return false;
  for (const expectedEntry of plan.entries) {
    if (!await deliver(hub, thread, currentLiveLead(thread), { midTurn: true, expectedEntry })) return false;
  }
  return true;
}

async function prioritize(hub, thread, at) {
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  if (require('../typing-transfers.js').matches(thread, '', at)) throw appError(409, 'this message may already have been sent to the lead');
  const lead = currentLiveLead(thread);
  if (!lead) throw appError(409, 'no live lead');
  if (require('../typing-transfers.js').active(hub, thread.id, lead.name)) throw appError(409, 'terminal input is being reconciled');
  if (succession.blocksDelivery(thread, lead)) throw appError(409, 'cannot send now during lead succession');
  if (require('../live-restart.js').isSendNowBlocked(thread, lead)) throw appError(409, 'cannot send now while restart is in progress');
  if (require('../project-follow-delivery.js').blocksSendNow(thread, lead)) {
    throw appError(409, 'cannot send now while a thread update is active or unresolved');
  }
  const index = (lead.queue || []).findIndex((item) => item.source === 'user' && item.at === at);
  if (index < 0) throw appError(404, 'message is no longer queued');
  const hasOtherUnresolvedPinned = (lead.queue || []).some(
    (entry, idx) => idx !== index && isUnresolvedPinnedEntry(entry),
  );
  if (hasOtherUnresolvedPinned) {
    throw appError(409, 'an unresolved message already owns the next dispatch');
  }
  if (isUnresolvedPinnedEntry(lead.queue[index]) && lead.queue[index]._lead_input?.protocol === 'legacy') {
    return false;
  }
  const blockedForSendNow = Boolean(
    isCompacting(lead)
    || lead.native_limit || lead._native_stop
    || lead.switching
    || lead.recovery
    || lead.pending_submit_reconcile
    || lead.permission_open
    || lead.needs_open
    || lead.restart_hold
    || lead.retain_queue
    || lead.active_completion_hold?.ended_awaiting_completion
    || Number.isInteger(lead.awaiting_turn_end_seq)
    || (lead.limited_until && Date.parse(lead.limited_until) > Date.now()),
  );
  if (!lead.ready || blockedForSendNow) throw appError(409, 'the lead cannot take a message right now');
  if (splitState(hub).inflight.has(thread.id)) return false;
  const targetEntry = lead.queue[index];
  targetEntry.send_now_priority = true;
  if (targetEntry._lead_input) delete targetEntry._lead_input.last_enter_only_at;
  targetEntry.send_now_at ||= new Date().toISOString();
  if (!targetEntry._send_now_boundary && lead.active_completion_hold?.turn_id) {
    targetEntry._send_now_boundary = { turn_id: lead.active_completion_hold.turn_id };
  }
  const restartIndex = thread.project_lead ? lead.queue.findIndex((item) => item.source === 'context' && item.text.startsWith('[wc:context restart]')) : -1;
  if (restartIndex >= 0 && restartIndex < index) {
    const [userMsg] = lead.queue.splice(index, 1);
    const [restartEntry] = lead.queue.splice(restartIndex, 1);
    lead.queue.unshift(restartEntry, userMsg);
  } else lead.queue.unshift(...lead.queue.splice(index, 1));
  thread.queues ||= {};
  thread.queues[lead.name] = lead.queue;
  await hub.save(thread);
  return {
    machine: thread.machine, name: lead.name, session_instance: lead.session_instance,
    pane_generation: lead.pane_generation, restart_attempt: lead.restart_attempt, account: lead.account,
    enrollable: leadInput.isEnrollableLead(thread, lead),
    entries: lead.queue.slice(0, lead.queue.indexOf(targetEntry) + 1).map(item => item.id),
  };
}

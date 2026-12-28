'use strict';

const { currentLiveLead } = require('./lead-recipient.js');
const { queueHeadKey } = require('./delivery-checks.js');
const leadInput = require('./lead-input.js');
const followDelivery = require('./project-follow-delivery.js');

function isHelperReport(entry, thread) {
  if (!entry) return false;
  if (['result', 'helper_exit_notice', 'helper_recovery_notice'].includes(entry.source)) return true;
  return entry.source === 'app' && entry.quiet !== 'agent'
    && thread.sessions.some(session => session.name === entry.about);
}

// All inline input depends on the live launch and its exact open turn.
function select(hub, thread, target, { canDeliver, inFlight }) {
  const hold = target.active_completion_hold;
  const capabilities = target.native_runtime?.capabilities;
  if (target.transport !== 'native' || target.native_runtime?.version !== 1
      || target._lead_input_enrollment?.state !== 'committed' || target.turn_ended !== false
      || !hold?.turn_id || hold.session_instance !== target.session_instance || hold.pane_generation !== target.pane_generation
      || target.prompt_hold || target._message_start || inFlight
      || followDelivery.blocksSendNow(thread, target)
      || require('./typing-transfers.js').active(hub, thread.id, target.name)) return null;

  const queue = target.queue || [];
  const admissible = entry => canDeliver(hub, thread, target, true, false, false, { head: entry });
  const reserved = queue.find(entry => leadInput.canRepeatMidTurn(entry, thread, target, hold.turn_id));
  if (queue.some(entry => entry !== reserved && (entry.submit_id || entry._lead_input || entry.restart_context || entry.send_now_priority
      || entry.source === 'initialize' || entry.source === 'context'))) return null;

  const isLead = target.role === 'lead';
  if (isLead && (currentLiveLead(thread)?.name !== target.name || require('./live-restart.js').isSendNowBlocked(thread, target))) return null;
  if (isLead && capabilities?.includes('steer') && !hold.initial_role) {
    const entry = reserved || queue.find(item => item.source === 'user' && item.delivery_intent !== 'next');
    if (entry?.source === 'user' && (entry.delivery_intent === 'direct' || (reserved && entry.send_now_priority)) && admissible(entry)) {
      return { entry, turnId: hold.turn_id };
    }
  }
  if (reserved && !reserved._lead_input.report) return null;

  const joins = !isLead && capabilities?.includes('report_steer');
  if (!joins && !capabilities?.includes('report_notice')) return null;
  const entry = reserved || queue.find(item => isHelperReport(item, thread) && item.report_refused_turn !== hold.turn_id && (joins || item.quiet !== 'starter'));
  if (!entry || !admissible(entry)) return null;
  if (joins) return { entry, turnId: hold.turn_id, report: true };
  if (reserved) return null;
  return {
    notice: {
      account: target.account,
      session_instance: target.session_instance,
      pane_generation: target.pane_generation,
      turn_id: hold.turn_id,
      key: queueHeadKey(entry),
    },
  };
}

const pendingNotices = new WeakMap();

// Called after the thread lock is released. A notice never takes a submit slot, and
// the next queue retry can try again once the call returns.
function sendNotice(hub, thread, name, body) {
  if (hub.closed) return;
  let pending = pendingNotices.get(hub);
  if (!pending) pendingNotices.set(hub, pending = new Set());
  const key = JSON.stringify([thread.id, name, body.session_instance, body.pane_generation, body.turn_id]);
  if (pending.has(key)) return;
  pending.add(key);
  const route = `/v1/lead-input/${encodeURIComponent(name)}/report-notice`;
  const dispatch = () => hub.call(thread.machine, route, 'POST', body, 10_000);
  const send = async () => {
    if (!thread.project_lead) return dispatch();
    const started = await require('./settings.js').withProjectDispatch(hub, thread.machine, thread.project, async () => {
      const fresh = await hub.thread(thread.id);
      if (!fresh.project_lead || fresh.archived || fresh.machine !== thread.machine || fresh.project !== thread.project) return {};
      await require('./project-lead.js').checkCurrent(hub, fresh);
      return { result: dispatch() };
    });
    return started.result;
  };
  send().catch(() => {}).finally(() => pending.delete(key));
}

module.exports = { isHelperReport, select, sendNotice };

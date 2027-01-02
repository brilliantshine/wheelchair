'use strict';
// Add, take back and restore waiting messages
module.exports = { enqueue, takeBack, mayHaveBeenSent, isTakeBackableUserEntry, restoreUnresolvedEntriesToOriginals, migrateSettledEndedLeadQueues, refreshRestartContextEntry };
const leadInput = require('../lead-input.js');
const { session } = require('./session-lookup');
const { REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE, dropUnpinnedRefusalFollowUps, isUnresolvedPinnedEntry } = require('./follow-up-prompts');
const followThrough = require('../follow-through.js');
const crypto = require('node:crypto');
const helperRecovery = require('../helper-recovery.js');
const { deliver } = require('./deliver');
const projectLead = require('../project-lead.js');
const { appError } = require('../state.js');
const { refusedBeforeTypingWrite } = require('./public-view');
const quiet = require('../quiet.js');
const { currentLiveLead } = require('../lead-recipient.js');
const planning = require('../planning.js');


function restoreUnresolvedEntriesToOriginals(hub, thread, target) {
  if (!thread || !target?.queue?.length) return false;
  const threads = require('../threads.js');
  const preservedList = hub?._restartPreserved?.get(thread.id) || [];
  const originByEntryKey = new Map();
  for (const item of preservedList) {
    for (const entry of item.unresolved || []) {
      const key = entry.id || entry.submit_id;
      if (key) originByEntryKey.set(key, item.sessionName);
    }
  }
  const movedByOrigin = new Map();
  const kept = [];
  for (const entry of target.queue) {
    if (!leadInput.shouldPreserveOnEndedLead(entry, null)) {
      kept.push(entry);
      continue;
    }
    const key = entry.id || entry.submit_id;
    const owner = (entry._lead_input?.session && entry._lead_input.session !== target.name ? entry._lead_input.session : null)
      || (key && originByEntryKey.get(key) !== target.name ? originByEntryKey.get(key) : null);
    if (owner && (thread.sessions || []).some((s) => s.name === owner && s.role === 'lead' && !s.live)) {
      if (!movedByOrigin.has(owner)) movedByOrigin.set(owner, []);
      movedByOrigin.get(owner).push(entry);
    } else {
      kept.push(entry);
    }
  }
  if (!movedByOrigin.size) return false;
  target.queue = kept;
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;
  for (const [owner, entries] of movedByOrigin) {
    const orig = (thread.sessions || []).find((s) => s.name === owner);
    if (!orig) continue;
    orig.queue ||= [];
    const seen = new Set(orig.queue.map((e) => e.id || e.submit_id).filter(Boolean));
    for (const entry of entries) {
      const k = entry.id || entry.submit_id;
      if (!k || !seen.has(k)) {
        orig.queue.push(entry);
        if (k) seen.add(k);
      }
    }
    thread.queues[orig.name] = orig.queue;
  }
  if (typeof threads.migrateEndedLeadQueues === 'function' || typeof threads.buildRestartContext === 'function') {
    refreshRestartContextEntry(hub, thread, target, { threads });
  }
  return true;
}

function refreshRestartContextEntry(hub, thread, target, { threads = require('../threads.js') } = {}) {
  const ctx = target?.queue?.[0];
  if (!ctx || (ctx.restart_context !== true && !(ctx.source === 'context' && /^\[wc:context import\]/.test(ctx.text || ''))) || ctx.submit_id || ctx._lead_input) return false;
  if (leadInput.hasUnresolvedOtherLead(thread, target.name)) return false;
  let by = null;
  try {
    const parsed = JSON.parse(String(ctx.text || '').replace(/^\[wc:context (?:restart|import)\] Thread state:\n/, ''));
    if (parsed?.by === 'assistant') by = 'assistant';
  } catch {}
  let nextText = null;
  if (typeof threads.buildRestartContext === 'function') {
    nextText = threads.buildRestartContext(thread, by, target.queue.slice(1));
  } else if (typeof threads.migrateEndedLeadQueues === 'function') {
    const tempTarget = { ...target, queue: target.queue.slice(1) };
    const tempThread = { ...thread, sessions: [tempTarget], queues: { [target.name]: tempTarget.queue } };
    nextText = threads.migrateEndedLeadQueues(hub, tempThread, tempTarget, by)?.context || null;
  }
  if (nextText && nextText !== ctx.text) {
    ctx.text = nextText;
    return true;
  }
  return false;
}

async function enqueue(hub, thread, name, text, source = 'app', first = false, { save = true, deliver: deliverNow = true, quiet: quietTag, about, autoGroup = false, linearSetup = false, restartContext = false, onEnqueued, followThrough: tracked, _entry } = {}) {
  const target = session(thread, name);
  if (require('../handoff.js').frozen(hub, thread)) return target;
  target.queue ||= [];
  if (_entry && target.queue.some(item => item.id === _entry.id)) return target;
  thread.queues ||= {};
  if (source !== REFUSAL_RECOVERY_SOURCE && source !== EMPTY_TURN_RECOVERY_SOURCE && source !== followThrough.SOURCE && quietTag !== 'agent') {
    dropUnpinnedRefusalFollowUps(thread, target);
    delete target._native_empty_turn_streak;
  }
  const message = _entry || { id: crypto.randomUUID(), text, source, at: new Date().toISOString(), ...(source === 'follow_update' || source === 'linear-comment' ? { private: true } : {}), ...(quietTag ? { quiet: quietTag } : {}), ...(about ? { about } : {}), ...(autoGroup === true ? { auto_group: true } : {}), ...(linearSetup === true ? { linear_setup: true } : {}), ...(restartContext === true ? { restart_context: true } : {}) };
  onEnqueued?.(message);
  if (source !== 'follow_update' && source !== 'linear-comment') {
    if (tracked) followThrough.prepare(message, { ...tracked, kind: tracked.first ? 'first' : 'card' });
    followThrough.continuation(thread, target, message);
    if (text === 'Continue.' && source === 'app') {
      const lastRun = thread._project_schedule_runs?.[target._follow_update_turn?.schedule_run_id];
      if (lastRun?.outcome === 'interrupted' && !lastRun.quiet) message.private = false;
    }
    require('../follow-through-consent.js').associate(thread, target, message);
  }
  // The thread list orders threads by when the user last wrote or pressed a card in them (see threads.js press), not by any activity.
  if (source === 'user') thread.user_at = message.at;
  if (first) {
    let lastPinnedIdx = -1;
    for (let i = target.queue.length - 1; i >= 0; i -= 1) {
      if (isUnresolvedPinnedEntry(target.queue[i])) {
        lastPinnedIdx = i;
        break;
      }
    }
    const minIndex = lastPinnedIdx + 1;
    let insertAt;
    if (restartContext) {
      insertAt = minIndex;
    } else {
      const rel = target.queue.slice(minIndex).findIndex((entry) => entry.restart_context !== true && !(source === 'app' && entry.send_now_priority === true));
      insertAt = rel < 0 ? -1 : minIndex + rel;
    }
    if (insertAt < 0) target.queue.push(message);
    else target.queue.splice(insertAt, 0, message);
  } else if (source !== 'follow_update') {
    const unreservedFollowIdx = target.queue.findIndex((entry) => entry.source === 'follow_update' && !entry.submit_id && !entry._lead_input);
    if (unreservedFollowIdx >= 0) target.queue.splice(unreservedFollowIdx, 0, message);
    else target.queue.push(message);
  } else target.queue.push(message);
  thread.queues[name] = target.queue;
  helperRecovery.capture(thread, target);
  if (restartContext) restoreUnresolvedEntriesToOriginals(hub, thread, target);
  if (save) await hub.save(thread);
  // Archive committed from another copy while this one was being prepared: the saved text went to the
  // archive history and nothing is delivered.
  if (deliverNow && !(await require('../archive-confirmed.js').closedNow(hub, thread.id))) await deliver(hub, thread, target);
  return target;
}

function mayHaveBeenSent(entry) {
  return Boolean(
    entry?.submit_id
    && !refusedBeforeTypingWrite(entry)
    && !(leadInput.isPermanentNoEffect(entry._lead_input) || entry._lead_input?.state === 'unsent'),
  );
}

function isTakeBackableUserEntry(entry, thread) {
  return Boolean(
    entry
    && entry.source === 'user'
    && !entry.attribution
    && !entry.handoff_operation_id
    && ((thread && (thread.project_lead || Array.isArray(entry.attachments) || typeof entry.raw_text === 'string')) || !/^\[wc:(?:assistant|project-lead)\](?:\s|$)/.test(String(entry.text || ''))),
  );
}

async function takeBack(hub, thread, { id, at, ack }) {
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  if (thread.archived) throw appError(409, 'thread is archived');
  if (thread.project_lead) {
    await require('../settings.js').projectAdmission(hub, thread.machine, thread.project);
    await projectLead.guard(hub, thread);
  }
  const msgId = typeof id === 'string' && id.trim() ? id.trim() : '';
  const msgAt = typeof at === 'string' && at.trim() ? at.trim() : '';
  if (!msgId && !msgAt) throw appError(400, 'missing message id or timestamp');
  if (thread.project_lead && msgId) {
    const recoveryMap = thread._take_back_recovery;
    const recovery = recoveryMap && typeof recoveryMap === 'object' && !Array.isArray(recoveryMap) && Object.hasOwn(recoveryMap, msgId)
      ? recoveryMap[msgId]
      : null;
    if (ack === true) {
      if (recovery) {
        delete recoveryMap[msgId];
        await hub.save(thread);
      }
      return { acknowledged: true };
    }
    if (recovery) return { taken_back: true, text: recovery.text, attachments: require('../project-lead-attachments.js').publicAttachments(recovery.attachments) };
    if ((thread.taken_back || []).some(entry => entry.id === msgId)) return { disposition: 'already_taken_back' };
  }
  if (require('../typing-transfers.js').matches(thread, msgId, msgAt)) throw appError(409, 'this message may already have been sent to the lead');
  const leads = [...thread.sessions].reverse().filter(s => s.role === 'lead');
  for (const lead of [...leads.filter(s => s.live), ...leads.filter(s => !s.live)]) {
    if (require('../typing-transfers.js').active(hub, thread.id, lead.name)) throw appError(409, 'terminal input is being reconciled');
    const index = (lead.queue || []).findIndex(item => isTakeBackableUserEntry(item, thread) && (msgId ? item.id === msgId : item.at === msgAt));
    if (index < 0) continue;
    const candidate = lead.queue[index];
    if (mayHaveBeenSent(candidate)) {
      const canFinalizeEnrolled = candidate._lead_input?.protocol === 'enrolled' || lead._lead_input_enrollment?.state === 'committed';
      if (!canFinalizeEnrolled) throw appError(409, 'this message may already have been sent to the lead');
      let finalized;
      try {
        finalized = await leadInput.finalizeReceipt(hub, thread, lead, candidate.submit_id, candidate._lead_input || {});
      } catch {
        throw appError(409, 'this message may already have been sent to the lead');
      }
      const disp = finalized?.disposition;
      if (disp === 'accepted') {
        await leadInput.settleAcceptedEntry(hub, thread, lead, candidate, {
          submitted: candidate._lead_input?.text ?? candidate.text,
          deliveredStyleVersion: candidate._lead_input?.style_version,
          turnId: finalized.turn_id || null,
          turnState: finalized.turn_state || null,
          transcriptRecord: finalized.transcript_record || null,
        });
        await hub.save(thread);
        if (thread.project_lead && msgId) return { disposition: 'delivered' };
        throw appError(409, 'this message may already have been sent to the lead');
      }
      if (!['unsent', 'no_effect', 'absent'].includes(disp)) {
        throw appError(409, 'this message may already have been sent to the lead');
      }
    }
    const [removed] = lead.queue.splice(index, 1);
    if (index === 0 || lead._stall?.head) quiet.headLeft(thread, lead, removed, hub);
    thread.queues ||= {};
    thread.queues[lead.name] = lead.queue;
    thread.taken_back = [...(thread.taken_back || []), { id: removed.id || null, at: removed.at, taken_back_at: new Date().toISOString() }].slice(-50);
    if (thread.project_lead) {
      const recovery = { text: removed.text, attachments: Array.isArray(removed.attachments) ? removed.attachments : [] };
      thread._take_back_recovery ||= {};
      if (removed.id) {
        Object.defineProperty(thread._take_back_recovery, removed.id, {
          value: recovery,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      await hub.save(thread);
      return { taken_back: true, text: recovery.text, attachments: require('../project-lead-attachments.js').publicAttachments(recovery.attachments) };
    }
    await hub.save(thread);
    return { taken_back: true, text: removed.text };
  }
  if (thread.project_lead && msgId) {
    if (leads.some(lead => (lead.queue || []).some(entry => entry.id === msgId))) throw appError(409, 'this message cannot be taken back');
    return { disposition: (thread.sent || []).some(entry => entry.queue_id === msgId) ? 'delivered' : 'missing' };
  }
  throw appError(404, 'message is no longer queued');
}

function migrateSettledEndedLeadQueues(hub, thread) {
  const liveLead = currentLiveLead(thread);
  if (!liveLead || liveLead.restart_hold) return false;
  const threads = require('../threads.js');
  let migrated = false;
  for (const s of thread.sessions || []) {
    if (s.role !== 'lead' || s.live || s.name === liveLead.name || leadInput.hasInheritedPermissionHold(thread, s)) continue;
    const raw = (s.queue?.length ? s.queue : thread.queues?.[s.name]) || [];
    if (!raw.length) continue;
    const settled = [];
    const stillUnresolved = [];
    for (const entry of raw) {
      if (leadInput.hasUnresolvedEntryReceipt(entry)) stillUnresolved.push(entry);
      else if (entry.source !== 'follow_update' && entry.source !== 'linear-comment') settled.push(entry);
    }
    if (!settled.length && stillUnresolved.length === raw.length) continue;
    const filtered = threads.filterLeadQueueItems(thread, settled);
    s.queue = stillUnresolved;
    thread.queues ||= {};
    if (stillUnresolved.length) thread.queues[s.name] = stillUnresolved;
    else delete thread.queues[s.name];

    liveLead.queue ||= [];
    const hasRestartContext = liveLead.queue[0]?.restart_context === true || ['context', 'initialize'].includes(liveLead.queue[0]?.source);
    const insertAt = hasRestartContext ? 1 : 0;
    liveLead.queue.splice(insertAt, 0, ...filtered);
    if (filtered.some((entry) => ['user', 'card'].includes(entry.source))) planning.inherit(liveLead, filtered);
    thread.queues[liveLead.name] = liveLead.queue;
    migrated = true;
  }
  if (refreshRestartContextEntry(hub, thread, liveLead, { threads })) {
    migrated = true;
  }
  return migrated;
}

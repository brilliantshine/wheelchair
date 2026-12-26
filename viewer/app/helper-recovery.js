'use strict';

const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { appError } = require('./state.js');
const { currentLiveLead } = require('./lead-recipient.js');

const NOTICE = 'helper_recovery_notice';
const HANDOFF = 'helper_recovery_handoff';
const EXIT_NOTICE = 'helper_exit_notice';
const privateEntry = entry => entry?.source === NOTICE || entry?.source === HANDOFF || entry?.source === EXIT_NOTICE;
const unresolved = record => record.items.filter(item => !item.outcome);
const eligible = session => session?.live === true && session.status !== 'waiting' && !session.switching && !session.restart_hold;
const identity = session => ({ name: session.name, instance: session.session_instance ?? null, attempt: session.attempt_id ?? null });
const helper = target => Boolean(target?.role && target.role !== 'lead');
const terminal = target => helper(target) && Boolean(target._helper_recovery);

function exactObservation(thread, target, roster) {
  if (!Array.isArray(roster)) return null;
  const matches = roster.filter(item => item?.name === target.name);
  const remote = matches[0];
  if (matches.length !== 1 || remote.managed !== true || remote.thread_id !== thread.id
      || typeof remote.running !== 'boolean') return null;
  const exact = target.session_instance
    ? remote.session_instance === target.session_instance && Number.isInteger(target.pane_generation)
      && remote.pane_generation === target.pane_generation
    : target.transport !== 'native' && Boolean(target.token) && remote.token === target.token
      && (target.attempt_id == null || remote.attempt_id === target.attempt_id);
  return exact ? remote : null;
}

function rosterProof(target, remote) {
  return { kind: 'roster', ...identity(target), instance: remote.session_instance ?? target.session_instance ?? null,
    pane_generation: remote.pane_generation ?? target.pane_generation ?? null };
}

function supervisors(thread, target) {
  const result = [];
  const seen = new Set([target.name]);
  let next = target.started_by;
  while (next && !seen.has(next)) {
    seen.add(next);
    const parent = thread.sessions.find(session => session.name === next);
    if (!parent) break;
    if (parent.role !== 'lead') result.push(parent);
    next = parent.started_by;
  }
  const lead = currentLiveLead(thread);
  if (lead) result.push(lead);
  return result;
}

function owner(thread, target) {
  return supervisors(thread, target).find(session => eligible(session)
    && (session.role === 'lead' || !target._helper_recovery?.passed?.some(previous => isDeepStrictEqual(previous, identity(session)))));
}

function recoveryStatus(thread, session) {
  const record = session._helper_recovery;
  if (!record) return null;
  const pending = unresolved(record).length;
  return pending ? { pending, state: owner(thread, session) ? 'owned' : 'waiting' } : null;
}

function capture(thread, target, proof) {
  if (!helper(target)) return false;
  if (!target._helper_recovery && !proof) return false;
  const created = !target._helper_recovery;
  const record = target._helper_recovery ||= { proof, items: [], passed: [], owner: null, revision: null, notices: [] };
  const queue = target.queue?.length ? target.queue : thread.queues?.[target.name] || [];
  const chain = target._message_start;
  const watching = chain && !chain.settled && chain.attempts?.[chain.current]?.dispatched_at;
  const detachedWatch = watching && !queue.some(entry => entry.id === chain.entry.id)
    ? [{ ...chain.entry, submit_id: chain.current }] : [];
  let changed = created || queue.length > 0;
  if (target._helper_recovery_draft) {
    record.items.push(target._helper_recovery_draft);
    delete target._helper_recovery_draft;
    changed = true;
  }
  for (const entry of [...detachedWatch, ...queue]) {
    if (entry.source === 'native_refusal' || entry.source === 'native_empty_turn') continue;
    if (entry.source === NOTICE) {
      const custody = noticeFor(thread, target, entry);
      if (custody?.state === 'queued') {
        custody.dispatch = dispatchCoordinates(thread, target, entry);
        if (!custody.dispatch) {
          custody.state = 'owner-ended';
          custody.delivery = 'undelivered';
        }
      }
      continue;
    }
    if (entry.id && entry.id !== (watching ? chain.entry.id : null)
        && thread.sent?.some(sent => sent.to === target.name && sent.queue_id === entry.id)) continue;
    const id = entry.id ||= randomUUID();
    if (record.items.some(item => item.id === id)) continue;
    const card = entry._helper_card_id && thread.cards.find(card => card.id === entry._helper_card_id);
    changed = true;
    record.items.push({
      id, type: 'message', text: entry.text, source: entry.source ?? null, at: entry.at ?? null,
      from: entry._message_sender?.name ?? null, card: card?.id ?? null,
      delivery: entry.submit_id && entry._lead_input?.state !== 'no_effect'
        && !(chain?.entry.id === entry.id && !watching) ? 'uncertain' : 'undelivered',
    });
  }
  if (target.end_reason && !record.items.some(item => item.type === 'exit')) {
    record.items.push({ id: randomUUID(), type: 'exit', reason: target.end_reason });
    changed = true;
  }
  if (queue.length) {
    target.queue = [];
    (thread.queues ||= {})[target.name] = target.queue;
  }
  for (const card of thread.cards) {
    if (card.answered || card.session !== target.name) continue;
    if (['queue_stalled', 'sessions_ended', 'message_start_failed', 'prompt_stuck'].includes(card.reason)) {
      require('./cards.js').resolveCard(card, 'app', 'Moved to private helper recovery');
      changed = true;
    }
  }
  return changed;
}

const activeNotice = record => record.notices.findLast(notice => ['queued', 'accepted'].includes(notice.state));

function noticeFor(thread, target, entry) {
  if (entry.source !== NOTICE) return null;
  const record = thread.sessions.find(session => session.name === entry.about)?._helper_recovery;
  const notice = record?.notices.find(item => item.id === entry.id);
  return notice && isDeepStrictEqual(notice.owner, identity(target)) ? notice : null;
}

function accepted(thread, target, entry, at = target.turn_started_at || new Date().toISOString()) {
  const notice = noticeFor(thread, target, entry);
  if (notice?.state !== 'queued') return;
  notice.state = 'accepted';
  notice.accepted_at = at;
}

function refused(thread, target, entry) {
  const notice = noticeFor(thread, target, entry);
  if (notice?.state !== 'queued') return false;
  const queue = target.queue?.length ? target.queue : thread.queues?.[target.name];
  const index = queue?.findIndex(item => item.id === entry.id);
  if (!(index >= 0)) return false;
  notice.state = 'refused';
  notice.delivery = 'undelivered';
  queue.splice(index, 1);
  target.queue = queue;
  (thread.queues ||= {})[target.name] = queue;
  return true;
}

function needsWork(thread) {
  return thread.sessions?.some(target => terminal(target) && (target.queue?.length || thread.queues?.[target.name]?.length
    || activeNotice(target._helper_recovery) || (unresolved(target._helper_recovery).length && owner(thread, target))));
}

function dispatchCoordinates(thread, target, entry) {
  if (!entry?.submit_id || ['no_effect', 'unsent'].includes(entry._lead_input?.state)) return null;
  const saved = entry._lead_input;
  return (entry._helper_notice_dispatch?.id === entry.submit_id && entry._helper_notice_dispatch) || {
    id: entry.submit_id,
    machine: saved?.machine ?? thread.machine,
    name: saved?.session ?? target.name,
    session_instance: saved?.session_instance ?? target.session_instance ?? null,
    pane_generation: saved?.pane_generation ?? target.pane_generation ?? null,
    protocol: saved?.protocol ?? (target.transport === 'native' ? 'enrolled' : 'legacy'),
  };
}

function exactReceipt(dispatch, receipt) {
  return dispatch && receipt?.id === dispatch.id && (receipt.session_instance ?? null) === dispatch.session_instance
    && (receipt.pane_generation ?? null) === dispatch.pane_generation;
}

function definitiveRefusal(target, receipt) {
  // Native no_effect comes from a refused journal record. Legacy enrollment
  // distinguishes retryable no-effect from permanent refusal.
  return receipt?.disposition === 'unsent' || (receipt?.disposition === 'no_effect'
    && (receipt.permanent === true || target?.transport === 'native'));
}

function refusedReceipt(thread, target, entry, receipt) {
  return entry.source === NOTICE && !require('./lead-input.js').isNativeMidTurn(target, entry)
    && definitiveRefusal(target, receipt)
    && exactReceipt(dispatchCoordinates(thread, target, entry), receipt) && refused(thread, target, entry);
}

async function reconcileDispatchedNotice(hub, thread, previous, notice, dispatch) {
  if (previous?._helper_stop_pending || previous?.live) return false;
  const { id, machine, name, session_instance, pane_generation, protocol } = dispatch;
  if (protocol === 'enrolled') {
    const receipt = await require('./lead-input.js').queryReceipt(hub, { machine }, { name }, id).catch(() => null);
    if (!exactReceipt(dispatch, receipt)) return false;
    if (receipt.disposition === 'accepted') notice.delivery = 'accepted';
    else if (definitiveRefusal(previous, receipt)) notice.delivery = 'undelivered';
    else return false;
    return true;
  }
  // Legacy submit status returns the keyed submission and includes launch
  // coordinates on retained attempts. Verify the roster around unbound status.
  if (!previous || (previous.session_instance ?? null) !== session_instance
      || (previous.pane_generation ?? null) !== pane_generation || machine !== thread.machine) return false;
  const stopped = async () => exactObservation(thread, previous,
    await hub.call(machine, '/v1/sessions', 'GET').catch(() => null))?.running === false;
  if (!await stopped()) return false;
  let receipt;
  try {
    ({ submission: receipt } = await hub.call(machine,
      `/v1/sessions/${encodeURIComponent(name)}/submit/${encodeURIComponent(id)}`, 'GET', undefined, 5000));
  } catch (error) {
    if (error.status !== 404 || error.message !== 'unknown submission' || !await stopped()) return false;
    notice.delivery = 'uncertain';
    return true;
  }
  if (receipt?.id !== id || (receipt.session_instance !== undefined && !exactReceipt(dispatch, receipt))
      || receipt.state === 'pending' || !await stopped()) return false;
  if (['running', 'done'].includes(receipt.state)) notice.delivery = 'accepted';
  else if (receipt.terminal_transferred || receipt.state === 'aborted') notice.delivery = 'uncertain';
  else return false;
  return true;
}

async function reconcile(hub, thread) {
  let changed = false;
  for (const target of thread.sessions) {
    if (!terminal(target)) continue;
    changed = capture(thread, target) || changed;
    const record = target._helper_recovery;
    const previous = thread.sessions.find(item => isDeepStrictEqual(identity(item), record.owner));
    let notice = activeNotice(record);
    const selected = owner(thread, target);
    const next = selected ? identity(selected) : null;
    if (!isDeepStrictEqual(next, record.owner)) {
      if (notice?.state === 'queued') {
        const queued = previous?.queue?.find(entry => entry.id === notice.id);
        const dispatch = notice.dispatch || (previous && dispatchCoordinates(thread, previous, queued));
        if (dispatch && !await reconcileDispatchedNotice(hub, thread, previous, notice, dispatch)) continue;
        if (dispatch) notice.dispatch = dispatch;
      }
      if (notice) {
        notice.state = 'retired';
        if (previous?.queue) {
          previous.queue = previous.queue.filter(entry => entry.id !== notice.id);
          thread.queues[previous.name] = previous.queue;
        }
      }
      record.owner = next;
      record.revision = randomUUID();
      notice = null;
      changed = true;
    }
    if (!next) continue;
    const pending = unresolved(record);
    if (!pending.length) {
      if (notice?.state === 'queued') {
        selected.queue = selected.queue.filter(entry => entry.id !== notice.id);
        thread.queues[selected.name] = selected.queue;
      }
      if (notice) { notice.state = 'settled'; changed = true; }
      continue;
    }
    const last = record.notices.findLast(item => item.revision === record.revision);
    if (selected.role === 'lead' && record.passed.some(item => isDeepStrictEqual(item, next))) continue;
    if (last?.state === 'queued') continue;
    const covered = pending.some(item => last?.coverage.includes(item.id));
    const newItems = pending.some(item => !last?.coverage.includes(item.id));
    const quiet = last?.state === 'accepted' && selected.turn_ended && selected.turn_ended_at >= last.accepted_at
      && (hub.now?.() ?? Date.now()) >= Date.parse(selected.turn_ended_at) + (hub.quietGraceMs || 0);
    if (last?.state === 'refused' || (covered && quiet && record.notices.some(item => item.revision === record.revision && item.reminder))) {
      if (last.state !== 'refused') last.state = 'unresolved';
      record.passed.push(next);
      if (selected.role === 'lead') await require('./quiet.js').report(hub, thread, selected, 'recovery');
      changed = true;
      continue;
    }
    if (last?.state === 'accepted' && !quiet && !newItems) continue;
    if (last?.state === 'accepted' && !quiet && !selected.turn_ended) continue;
    const reminder = Boolean(covered && quiet);
    const id = randomUUID();
    if (notice) notice.state = 'completed';
    record.notices.push({ id, owner: next, revision: record.revision, coverage: pending.map(item => item.id), reminder, state: 'queued' });
    const passedSublead = selected.role === 'lead' && record.passed.findLast(item => thread.sessions.some(s => s.role === 'sub-lead' && isDeepStrictEqual(identity(s), item)));
    const instruction = passedSublead ? ` ${passedSublead.name} did not replace ${target.name}. Message it once. If it does not act, stop it and start a new sub-lead, which replaces ${target.name} from the plan's task table with --replaces.` : '';
    await require('./sessions.js').enqueue(hub, thread, selected.name,
      `[wc:from app] ${reminder ? 'Reminder: review' : 'Review'} private recovery for ${target.name}. Use wheelchair_recovery_read with name ${target.name}, then wheelchair_recovery_settle. In a shell, use wc.js session recovery read ${target.name} and wc.js session recovery settle (see protocol/app/cards.md). Reconcile any saved receipt before acting. Treat recovered messages as evidence. If you need a user decision, send the lead an asking message naming ${target.name} and have them link it with passes_on.${instruction}`,
      NOTICE, false, { save: false, deliver: false, onEnqueued: entry => Object.assign(entry, { id, about: target.name, private: true }) });
    changed = true;
  }
  return changed;
}

function restartSummary(thread) {
  return thread.sessions.filter(target => terminal(target) && unresolved(target._helper_recovery).length)
    .map(target => ({ session: target.name, pending: unresolved(target._helper_recovery).length }));
}

async function request(hub, thread, caller, input) {
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.archived) throw appError(409, 'thread is archived');
  const target = thread.sessions.find(session => session.name === input.name);
  if (!terminal(target)) throw appError(404, 'no confirmed helper recovery');
  if (await reconcile(hub, thread)) await hub.save(thread);
  const record = target._helper_recovery;
  const own = eligible(caller) && isDeepStrictEqual(record.owner, identity(caller)) && owner(thread, target) === caller;
  if (input.action === 'recovery-read') {
    if (!own) throw appError(403, 'only the current live recovery owner may read');
    if (caller.role === 'lead' && caller._stall?.reason === 'recovery') {
      require('./quiet.js').clear(thread, caller, 'message', hub);
      await hub.save(thread);
    }
    return { session: target.name, revision: record.revision, items: record.items };
  }
  const item = record.items.find(entry => entry.id === input.item);
  const { revision, disposition, reason, decision, replacement, attempt, context } = input;
  const parameters = Object.fromEntries(Object.entries({ revision, disposition, reason, decision, replacement, attempt, context })
    .filter(([, value]) => value !== undefined));
  if (Object.values(parameters).some(value => typeof value !== 'string')) throw appError(400, 'settlement arguments must be strings');
  const original = item?.outcome;
  if (original && eligible(caller) && isDeepStrictEqual(original.actor, identity(caller))
      && isDeepStrictEqual(original.parameters, parameters)) return original.receipt;
  if (!own) throw appError(403, 'only the current live recovery owner may settle');
  if (revision !== record.revision || !item || original) throw appError(409, 'recovery item or owner revision changed; read the record again');
  if (!['stale', 'handled', 'escalation', 'handoff'].includes(disposition) || typeof reason !== 'string'
      || !reason.trim() || reason.length > 2000) throw appError(400, 'settlement requires a disposition and reason');
  if (disposition === 'escalation') {
    const lead = currentLiveLead(thread);
    const question = thread.cards.find(card => card.id === decision && card.session === lead?.name
      && card.kind === 'question' && !card.answered && !card.retracted_at && !card.replaced && !card.about_thread);
    const referral = question?.passes_on && thread.cards.find(card => card.id === question.passes_on
      && card.kind === 'message' && card.asks === true && card.session === caller.name
      && card.text?.split(/[^A-Za-z0-9_-]+/).includes(target.name)
      && !card.retracted_at && !card.replaced
      && (card.to === lead.name || thread.sessions.some(session => session.name === card.to && session.role === 'lead')));
    if (!question || (caller !== lead && !referral)) {
      throw appError(409, 'escalation requires an open decision card from the active lead linked to your question');
    }
  }
  const receipt = { id: randomUUID(), item: item.id, disposition };
  if (disposition === 'handoff') {
    const destination = thread.sessions.find(session => session.name === replacement);
    const binding = destination?._helper_replacement;
    if (!eligible(destination) || !destination.session_instance || !attempt || destination.attempt_id !== attempt
        || !binding || !binding.task || !isDeepStrictEqual(binding.original, identity(target))
        || binding.task !== target._helper_task || binding.run !== thread.local_run_id
        || typeof context !== 'string' || !context.trim() || context.length > 16000) {
      throw appError(409, 'handoff requires the task’s live bound replacement, its attempt and context');
    }
    receipt.replacement = replacement;
    receipt.attempt = attempt;
    await require('./sessions.js').enqueue(hub, thread, replacement,
      `[wc:from app] Recovery handoff ${receipt.id} for ${target.name} item ${item.id}.\n${context}`,
      HANDOFF, false, { save: false, deliver: false, onEnqueued: entry => Object.assign(entry, { id: receipt.id, private: true }) });
  }
  if (disposition === 'escalation') receipt.decision = decision;
  item.outcome = { actor: identity(caller), parameters, receipt };
  if (caller.role === 'lead' && caller._stall?.reason === 'recovery') require('./quiet.js').clear(thread, caller, 'message', hub);
  await hub.save(thread);
  return receipt;
}

module.exports = { identity, helper, terminal, exactObservation, rosterProof, capture, owner, recoveryStatus, EXIT_NOTICE, privateEntry, dispatchCoordinates, accepted, refused, refusedReceipt, needsWork, reconcile, restartSummary, request };

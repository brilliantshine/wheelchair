'use strict';

const { currentLiveLead } = require('./lead-recipient.js');
const { randomUUID } = require('node:crypto');
const { stripVTControlCharacters, isDeepStrictEqual } = require('node:util');
const activity = require('./native-activity.js');
const recovery = require('./helper-recovery.js');

const stopWaitMs = 5 * 60_000;
const refusedRetryMs = 60_000;
const reminderMs = 30 * 60_000;
const reasons = {
  queue: 'a queued message has not started',
  draft: 'text is in its input',
  progress: 'it has made no progress',
  prompt: 'its screen is blocked',
  startup: 'it did not finish starting',
  ended: 'it ended',
  turn_failed: 'its turn failed',
  quiet: 'it stopped without reporting back',
  recovery: 'it did not act on a stopped agent',
  recovery_failed: 'it could not get its model back',
  limit: 'its account hit its usage limit',
};
// The lead a restart would replace. The card and its press must name the same one.
const cardLead = thread => require('./live-restart.js').latestRootLead(thread);
const quietNativeKinds = new Set(['turn', 'response']);
const leadCardWait = {
  ended: 0, startup: 0, turn_failed: 0, limit: 0, recovery_failed: 0,
  idle: stopWaitMs, draft: stopWaitMs, prompt: stopWaitMs, recovery: stopWaitMs,
  midTurn: stopWaitMs, working: 2 * 60 * 60_000,
};
const restartBody = 'The lead stopped responding. Restarting it keeps your messages and the work so far.';
const limitBody = "The lead's account hit its usage limit. Restarting moves it to another account.";
const restartingBody = 'The lead is being restarted.';

// The log is deliberately limited to structured metadata; detail can contain message text.
function logStep(hub, thread, session, reason, step, outcome, cause) {
  const entry = { at: new Date(hub.now?.() ?? Date.now()).toISOString(), session: session.name, reason, step, outcome };
  if (cause !== undefined) entry.cause = cause;
  thread._stall_log = [...(thread._stall_log || []), entry].slice(-50);
  console.info('stall', JSON.stringify({ thread: thread.id, ...entry }));
}

// Callers hold the thread lock and save the authoritative thread after reporting.
async function report(hub, thread, session, reason, detail) {
  if (session._stall) {
    const general = new Set(['queue', 'progress']);
    const current = session._stall.reason;
    const replace = !general.has(reason) || (general.has(current) && (reason === 'queue' || current === 'progress'));
    if (replace && (reason !== current || !isDeepStrictEqual(detail, session._stall.detail))) {
      session._stall.reason = reason;
      session._stall.detail = detail;
    }
    return session._stall;
  }
  session._stall = { id: randomUUID(), reason, detail, since: new Date(hub.now?.() ?? Date.now()).toISOString(), told_at: null, step: 0 };
  const head = require('./delivery-checks.js').queueHeadKey(session.queue?.[0]);
  if (head) session._stall.head = head;
  logStep(hub, thread, session, reason, 0, 'reported');
  if (session.role !== 'lead') {
    await tell(hub, thread, session);
  }
  return session._stall;
}

async function leadStartFailed(hub, thread, error) {
  // A first start that waits for another branch has its own card, and no restart can answer it.
  if (error.restartNotNeeded || thread.base_problem || thread.archived || thread.sessions.some(s => s.role === 'lead' && s.live)) return false;
  const lead = cardLead(thread);
  if (!lead || require('./assistant-notices.js').firstStart(thread, lead)) return false;
  await report(hub, thread, lead, 'startup', { delivery: 'not_sent', error: error.message });
  return true;
}

async function tell(hub, thread, session, reminder = false) {
  const stall = session._stall;
  const starter = thread.sessions.find(s => s.name === session.started_by && s.live);
  const lead = currentLiveLead(thread);
  const targets = [...new Map([starter, lead].filter(Boolean).map(s => [s.name, s])).values()];
  const plain = `${reasons[stall.reason] || 'it has stopped responding'}${stall.detail?.error ? ` (${stall.detail.error})` : ''}`;
  const delivery = stall.detail?.delivery === 'not_sent' ? 'Its message was not sent' : 'Its message may have been received';
  const instruction = reminder
    ? 'Wheelchair cannot tell whether it is working, so it will not stop it. If you agree it is stuck, stop it now.'
    : 'Wheelchair will stop it in 5 minutes unless it moves. To act sooner, stop it now.';
  const text = `[wc:from app] ${session.name} is ${reminder ? 'still ' : ''}stuck: ${plain}. ${delivery}. ${instruction} Do not resend its message.`;
  for (const target of targets) await require('./sessions.js').enqueue(hub, thread, target.name, text, 'app', false, { save: false, deliver: false, about: session.name });
  stall.told_at = new Date(hub.now?.() ?? Date.now()).toISOString();
  stall.step = 1;
  logStep(hub, thread, session, stall.reason, 1, reminder ? 'reminded' : 'told');
}

async function tellBusyQueue(hub, thread, session) {
  const starter = thread.sessions.find(s => s.name === session.started_by && s.live);
  const lead = currentLiveLead(thread);
  const targets = [...new Map([starter, lead].filter(Boolean).map(s => [s.name, s])).values()];
  const text = `[wc:from app] ${session.name} has been working for 30 minutes with no visible output while ${session.queue.length} message(s) wait. Wheelchair will not stop it for this. If you agree it is stuck, you can stop it.`;
  for (const target of targets) await require('./sessions.js').enqueue(hub, thread, target.name, text, 'app', false, { save: false, deliver: false, about: session.name });
}

function clear(thread, session, cause, hub = {}) {
  const stall = session._stall;
  if (!stall || (cause === 'ended' && session.role === 'lead')) return false;
  delete session._stall;
  const card = stall.card && (thread.cards || []).find(item => item.id === stall.card && openRestartCard(item));
  if (card) require('./cards.js').resolveCard(card, 'app', null);
  logStep(hub, thread, session, stall.reason, stall.step, 'cleared', cause);
  return true;
}

// A message that left without being delivered clears only the stall it caused. One put in
// front of the stuck message can leave while that message still waits.
function headLeft(thread, session, entry, hub) {
  const stuck = session._stall?.head;
  if (stuck && stuck !== require('./delivery-checks.js').queueHeadKey(entry)) return false;
  return clear(thread, session, 'queue', hub);
}

function observedActivity(observation, now) {
  const at = observation?.activity_at;
  return Number.isSafeInteger(at) && at > 0 && at <= now ? at : null;
}

function nativeStep(observation) {
  return observation?.native_activity !== undefined && !quietNativeKinds.has(observation.native_activity?.kind);
}

function openStep(session) {
  return session.turn_ended === false && session.steps?.some(step => step && !step.ended_at);
}

function inactive(observation, now, wait) {
  const at = observedActivity(observation, now);
  return at !== null && (!wait || at + stopWaitMs <= now) && !nativeStep(observation);
}

function mayStop(hub, thread, session, stall, now, wait) {
  const since = Date.parse(stall?.since);
  return Boolean(stall && session._stall === stall && session.live && recovery.helper(session)
    && !recovery.terminal(session) && session.status !== 'waiting'
    && Number.isFinite(since) && since <= now && (!wait || since + stopWaitMs <= now)
    && stall.step < 2 && !session._helper_stop_pending
    && !(Date.parse(stall.refused_at) + refusedRetryMs > now)
    && !session.switching && !session.compacting && !thread.archived && !thread._archive_input_hold
    && !require('./handoff.js').frozen(hub, thread)
    && !require('./typing-transfers.js').active(hub, thread.id, session.name)
    && !waiting(thread, session) && !waitingOnUser(thread, session, 0, now)
    && !session.permission_open && !(thread.cards || []).some(card => card.session === session.name
      && card.reason === 'permission_prompt' && !card.answered && !card.retracted_at)
    && !openStep(session));
}

// Call under the thread lock and save the outcome with the authoritative thread.
async function stopStalled(hub, thread, session, { wait = true } = {}) {
  const stall = session._stall;
  const clock = () => hub.now?.() ?? Date.now();
  const now = clock();
  if (!mayStop(hub, thread, session, stall, now, wait)
      || !inactive(activity.evidence(hub, thread, session, now), now, wait)) return null;

  const { stopManagedSession } = require('./sessions.js');
  const route = `/v1/sessions/${encodeURIComponent(session.name)}`;
  let remote, pane;
  try {
    const roster = await hub.call(thread.machine, '/v1/sessions', 'GET');
    remote = recovery.exactObservation(thread, session, roster);
    if (remote?.running !== true || !inactive(remote, clock(), wait)) return null;
    if (session.transport !== 'native') {
      pane = await hub.call(thread.machine, route + '/pane', 'GET');
      const typing = pane?.typing;
      // The machine returns idle metadata for an unowned pane when no view is supplied.
      if (typing?.state !== 'idle' || typing.session_instance !== session.session_instance
          || typing.pane_generation !== session.pane_generation) return null;
    }
  } catch {
    return null;
  }
  const checkedAt = clock();
  if (!mayStop(hub, thread, session, stall, checkedAt, wait) || !inactive(remote, checkedAt, wait)) return null;
  if (pane && stall.reason === 'draft') {
    if (typeof pane.pane !== 'string') return null;
    const draft = stripVTControlCharacters(pane.pane).split(/\r?\n/).slice(-60).join('\n');
    session._helper_recovery_draft = { id: stall.id, type: 'draft', text: draft };
  }
  let outcome;
  try {
    const result = await stopManagedSession(hub, thread, session);
    outcome = result?.pending ? 'pending' : 'stopped';
    stall.step = 2;
  } catch (error) {
    // A DELETE refusal leaves the original launch in place.
    if (!error.status || error.status >= 500) throw error;
    delete session._helper_recovery_draft;
    stall.refused_at = new Date(clock()).toISOString();
    outcome = 'refused';
  }
  logStep(hub, thread, session, stall.reason, 2, outcome);
  return outcome;
}

function midTurnStall(stall) {
  return stall.reason === 'progress' || (stall.reason === 'queue' && stall.detail?.case === 'busy');
}

function leadCardDue(stall, session, observation, now) {
  const since = Date.parse(stall.since);
  const lastActivity = observedActivity(observation, now);
  if (midTurnStall(stall)) {
    if (openStep(session) || nativeStep(observation) || (lastActivity !== null && lastActivity + stopWaitMs > now)) {
      const started = Date.parse(session.turn_started_at);
      const observed = observation?.progress_at;
      const progress = [started, observed].filter(at => Number.isFinite(at) && at <= now);
      return progress.length > 0 && Math.max(...progress) + leadCardWait.working <= now;
    }
    return since + leadCardWait.midTurn <= now;
  }
  const reason = stall.reason === 'queue' ? stall.detail?.case : stall.reason;
  const wait = leadCardWait[reason] ?? leadCardWait.idle;
  return since + wait <= now && (!wait || lastActivity === null || lastActivity + wait <= now);
}

function openRestartCard(card) {
  return card.reason === 'lead_restart' && !card.answered && !card.retracted_at && !card.replaced;
}

function permissionOpen(thread, session) {
  return session.permission_open || (thread.cards || []).some(card => card.session === session.name
    && card.reason === 'permission_prompt' && !card.answered && !card.retracted_at && !card.replaced);
}

function leadRecoveryPending(hub, thread, session) {
  const succession = require('./succession.js');
  return Boolean(session.recovery?.attempt || succession.pending(thread)
    || (thread._succession?.candidate === session.name && thread._succession.recovery_required)
    || hub._recoveries?.has(thread.id));
}

function restartInProgress(hub, thread) {
  const leads = (thread.sessions || []).filter(s => s.role === 'lead' && !s.succession_candidate && !s.succession_failed && !s.retired_unadmitted);
  return Boolean(hub._leadRestartCalls?.has(thread.id) || require('./live-restart.js').isPending(thread)
    || require('./succession.js').gatedPending(thread)
    || (leads.length > 1 && leads.some(lead => lead.live
      && (lead.status === 'waiting' || (lead.status === 'starting' && !lead._stall)))));
}

function restartCardLead(thread, card) {
  const lead = cardLead(thread);
  return !thread.archived && card?.system && openRestartCard(card)
    && lead && lead.name === card.session && lead._stall?.card === card.id ? lead : null;
}

function dismissibleRestartCardLead(thread, card) {
  const lead = restartCardLead(thread, card);
  return lead?._stall.reason === 'ended' ? lead : null;
}

// A press stands only while the same lead has the same open stall and this is the card's latest press.
function pressedLead(thread, { cardId, attemptId, stallId }) {
  const card = (thread.cards || []).find(item => item.id === cardId);
  const lead = restartCardLead(thread, card);
  return card?.attempt?.id === attemptId && lead?._stall.id === stallId ? lead : null;
}

function closeForArchive(card) {
  if (!openRestartCard(card)) return;
  delete card.attempt;
  require('./cards.js').resolveCard(card, 'app', 'Thread archived');
}

function restartCardBody(stall, error) {
  if (error) return `That restart did not work: ${error.replace(/\.$/, '')}. Try again.`;
  return stall.reason === 'limit' ? limitBody : restartBody;
}

function gatedRestartFailure(thread, lead) {
  const gated = thread._gated_restart;
  if (gated?.phase === 'recovery' && lead?.init_gate?.state === 'recovering' && gated.name === lead.name) {
    return gated.request?.error || lead.init_gate.failure_detail || lead.init_gate.failure;
  }
}

function syncRestartCards(hub, thread, failure) {
  const cards = require('./cards.js');
  const lead = cardLead(thread);
  const running = restartInProgress(hub, thread);
  let changed = false;
  for (const card of (thread.cards || []).filter(openRestartCard)) {
    const source = thread.sessions.find(session => session.name === card.session);
    let stall = source?._stall;
    if (thread.archived || stall?.card !== card.id) {
      cards.resolveCard(card, 'app', null);
      changed = true;
      continue;
    }
    const outcome = require('./live-restart.js').findAttempt(thread, card.attempt?.id);
    const gated = thread._gated_restart;
    const failedGate = card.attempt && !gated?.request && gated?.from === source.name && gated.phase === 'recovery';
    const gateError = !card.attempt && (lead === source || gated?.from === source.name)
      && gatedRestartFailure(thread, lead);
    const error = (failure?.id === card.attempt?.id ? failure?.message : null)
      || (outcome?.state === 'failed' ? outcome.error : null)
      || (failedGate ? lead?.init_gate?.failure : null)
      || gateError
      || (card.attempt && lead && lead !== source && lead.status === 'failed' ? lead.error : null)
      || card.attempt?.error;
    if (error && card.attempt && card.attempt.error !== error) {
      card.attempt.error = error;
      changed = true;
    }
    if (lead !== source && !running) {
      if (lead && error && (lead.status === 'failed' || outcome?.state === 'failed' || failedGate || gateError)) {
        // The failed replacement owns the queue. Keep this card as the way to retry it.
        stall = lead._stall ||= { ...stall, reason: 'startup', detail: { error } };
        Object.assign(stall, { card: card.id, step: 2 });
        card.session = lead.name;
        delete source._stall.card;
      }
      clear(thread, source, 'replaced', hub);
      changed = true;
      if (!openRestartCard(card)) continue;
    }
    const body = running ? restartingBody : restartCardBody(stall, error);
    if (card.body !== body) {
      card.body = body;
      changed = true;
    }
  }
  return changed;
}

function leadCardHeld(hub, thread, session, now) {
  const waitingForLimit = !['limit', 'recovery_failed'].includes(session._stall.reason)
    && !(session._stall.reason === 'startup' && session.init_gate?.state === 'recovering')
    && Date.parse(session.limited_until) > now;
  return permissionOpen(thread, session) || require('./typing-transfers.js').active(hub, thread.id, session.name)
    || session.switching || require('./sessions.js').isCompacting(session) || session.status === 'waiting'
    || waitingForLimit
    || leadRecoveryPending(hub, thread, session) || restartInProgress(hub, thread);
}

function answeredEnd(thread, session) {
  return thread.cards.some(card => card.reason === 'sessions_ended' && card.answered
    && card.resolved_note !== 'Handled by Wheelchair'
    && (card.session === session.name || (!card.session && card.title === 'Sessions ended'
      && Date.parse(card.created_at || card.at) >= Date.parse(session.ended_at))));
}

function leadStall(hub, thread, session, now, observation) {
  if (cardLead(thread) !== session) {
    return restartInProgress(hub, thread) ? false : clear(thread, session, 'replaced', hub);
  }
  const stall = session._stall;
  if (stall.reason === 'recovery_failed' && stall.card && leadRecoveryPending(hub, thread, session)) {
    const card = thread.cards.find(item => item.id === stall.card && openRestartCard(item));
    if (card) require('./cards.js').resolveCard(card, 'app', null);
    delete stall.card;
    stall.step = 0;
    return true;
  }
  if (require('./assistant-notices.js').firstStart(thread, session)
      || (stall.reason === 'ended' && answeredEnd(thread, session))
      || leadCardHeld(hub, thread, session, now) || !leadCardDue(stall, session, observation, now)) return false;
  const body = restartCardBody(stall, stall.reason === 'startup' && gatedRestartFailure(thread, session));
  const existing = thread.cards.find(openRestartCard);
  const card = existing || require('./cards.js').addCard(thread,
    { kind: 'needs', reason: 'lead_restart', title: 'Restart lead', body },
    { system: true, session: session.name });
  if (stall.card === card.id && stall.step === 2) return false;
  Object.assign(card, { session: session.name });
  Object.assign(stall, { card: card.id, step: 2 });
  if (!existing) logStep(hub, thread, session, stall.reason, 2, 'card');
  return true;
}

const roles = new Set(['worker', 'mapper', 'designer', 'sub-lead', 'reviewer', 'verifier', 'researcher']);
const { RETIRED_CARD_REASONS: retiredReasons } = require('./stall-reasons.js');
const reportRole = s => ['reviewer', 'verifier', 'researcher'].includes(s.role);
const watched = s => Boolean(s.live && s.started_by && roles.has(s.role) && !(reportRole(s) && s.finished));
const waiting = (thread, s) => thread.sessions.some(c => c.started_by === s.name && c.live && (c.owes_reply || c.awaiting_answer || c.status === 'waiting' || c.queue?.length));
const asked = (thread, question, s) => require('./agents.js').questionChain(question, thread.cards).some(h => h.kind === 'message' && h.session === s.name);
// A question this agent raised, passed on to the user, is still open or was answered so recently that
// the answer may not have reached the agent yet. The lead's "I've asked" message re-creates the debt.
// A failed turn is a real stop, so it is never held back.
const waitingOnUser = (thread, s, graceMs = 0, now = Date.now()) => s._stall?.reason !== 'turn_failed' && (thread.cards || []).some(c => c.kind === 'question' && c.passes_on &&
  (!c.answered && !c.retracted_at || Date.parse(c.retracted_at || c.answered_at) + graceMs > now) && asked(thread, c, s));
const isQuiet = (thread, s, graceMs) => watched(s) && !s.switching && s.owes_reply && s.turn_ended && !s.queue?.length && !s.permission_open && !s.needs_open && !(Date.parse(s.limited_until) > Date.now()) && !waiting(thread, s) && !waitingOnUser(thread, s, graceMs);
const agentText = s => reportRole(s)
  ? '[wc:from app] Your turn ended with no report. If you ended it to wait on your own background work, wait for it in the foreground now. End your next turn with your report as your last message.'
  : '[wc:from app] Your turn ended without a result or a question (a message card with asks: true), and the session that started you is waiting for one. A status message does not count: it leaves you looking idle. Your own wc.js and card.js commands are always allowed, whatever your brief says about ports or the network. If your task is done, post your result. If you cannot finish, post a result with outcome blocked and the reason. If you need an answer, send a message with asks: true. If work remains, carry on with it. If you ended your turn to wait on your own background work, wait for it in the foreground now and report when it is done. If you already posted a result or a question, ignore this.';
const starterText = s => `[wc:from app] your session ${s.name} ended two turns ${reportRole(s) ? 'with no report' : 'without a result or question'}, one of them after a reminder from the app. Check on it: message it, or stop and replace it.`;
const idleText = '[wc:from app] Nothing is running in this thread and no card is waiting on the user. If you meant to start something, start it now. If you need the user, post a card. If the work is waiting on something else, or you were only answering a question, end your turn.';
const idleNudged = s => typeof s._idle_nudged === 'object' && s._idle_nudged !== null ? s._idle_nudged.nudged === true : Boolean(s._idle_nudged);
function idleStart(s, entry) {
  if (s.role !== 'lead') return;
  const id = entry?.id || entry?.submit_id || null;
  // Only a dispatch time orders two turns. The time a message was queued says nothing about it.
  const at = Date.parse(entry?._lead_input?.dispatched_at);
  const previous = typeof s._idle_nudged === 'object' && s._idle_nudged !== null ? s._idle_nudged : null;
  if (id && previous?.id === id) return;
  if (Number.isFinite(at) && Number.isFinite(previous?.at) && at < previous.at) return;
  if (!s.turn_ended && Number.isFinite(at) && Date.parse(s.turn_started_at) > at
      && (!entry?.submit_id || s.active_completion_hold?.submit_id !== entry.submit_id)) return;
  s._idle_nudged = { nudged: idleNudged(s), reminder: entry?._idle_lead_reminder === true, id, at: Number.isFinite(at) ? at : null };
  delete s._idle_check_at;
}
function idleEnd(hub, s) {
  if (s.role !== 'lead') return;
  if (s._idle_nudged && typeof s._idle_nudged === 'object') s._idle_nudged.nudged = s._idle_nudged.reminder;
  else if (s._idle_nudged === 'reminder_turn') s._idle_nudged = true;
  else delete s._idle_nudged;
  if (!idleNudged(s)) s._idle_check_at = new Date((hub.now?.() ?? Date.now()) + 180_000).toISOString();
}
async function checkIdleLead(hub, thread, s, now) {
  if (!s._idle_check_at || Date.parse(s._idle_check_at) > now || idleNudged(s)
      || !s.live || !s.ready || !s.turn_ended || s.queue?.length || thread.queues?.[s.name]?.length
      || thread.sessions.some(other => other.role !== 'lead' && other.live
        && (other.turn_ended === false || other.status === 'starting' || other.status === 'waiting' || !other.ready))
      || s.native_limit || s.switching || s.recovery || Date.parse(s.limited_until) > now
      || thread.sessions.some(other => other.live && (other.native_limit || Date.parse(other.limited_until) > now))
      || thread.sessions.some(other => other.live && other.permission_open)
      || (thread.cards || []).some(card => !card.answered && !card.retracted_at && !card.replaced
        && (['question', 'approval', 'offer', 'needs', 'permit', 'reach', 'linear_create', 'sudo', 'command', 'private_secret'].includes(card.kind)
          || card.reason === 'permission_prompt' || card.reason === 'signin'
          || (card.kind === 'post_verify' && card.state === 'running')))) return false;
  const status = await require('./views.js').currentStatus(hub, thread);
  const progress = thread.pinned?.progress;
  if ((!status || status === 'done') && (!progress || progress.phase === 'clean' || progress.replaced || progress.retracted_at)) {
    delete s._idle_check_at;
    return true;
  }
  await require('./sessions.js').enqueue(hub, thread, s.name, idleText, 'app', false,
    { save: false, deliver: false, onEnqueued: entry => { entry._idle_lead_reminder = true; entry.private = true; } });
  if (s._idle_nudged && typeof s._idle_nudged === 'object') s._idle_nudged.nudged = true;
  else s._idle_nudged = true;
  delete s._idle_check_at;
  return true;
}
function arm(hub, s) { if (watched(s) && !s.switching && s.owes_reply) s.quiet_check_at = new Date(Date.now() + hub.quietGraceMs).toISOString(); }
function reset(thread, s, stopped = false) {
  if (!stopped) { s.quiet_stage = 0; delete s.quiet_starter_at; }
  delete s.quiet_check_at;
  for (const target of thread.sessions) {
    if (!target.queue) continue;
    target.queue = target.queue.filter(entry => {
      const withdrawn = (target.name === s.name && entry.quiet === 'agent') || (entry.quiet === 'starter' && entry.about === s.name);
      if (!withdrawn) return true;
      const leadInput = require('./lead-input.js');
      if (target.transport !== 'native' || !entry._lead_input || !leadInput.hasUnresolvedEntryReceipt(entry)) return false;
      entry._lead_input.quiet_withdrawn = true;
      return true;
    });
    if (thread.queues) thread.queues[target.name] = target.queue;
  }
}
// Its starter messaged an agent reported as silent, or that agent started a helper: begin again.
function revive(hub, thread, s) {
  if (s.quiet_stage !== 3) return false;
  reset(thread, s);
  if (s._stall?.reason === 'quiet') clear(thread, s, 'message', hub);
  return true;
}
// The question reached the user: drop reminders not sent yet for the agents that asked it.
// A fresh check, held by waitingOnUser, takes over once the question closes.
function passedToUser(hub, thread, question) {
  for (const s of thread.sessions) if (s._stall?.reason !== 'turn_failed' && asked(thread, question, s)) { reset(thread, s); if (s.turn_ended) arm(hub, s); }
}
async function alert(hub, thread, s) {
  await report(hub, thread, s, 'quiet', { delivery: 'may_have_been_received' });
  s.quiet_stage = 3; delete s.quiet_check_at;
}
// Reconcile saved cards before helper recovery can resolve them with a different note.
async function retireOldCards(hub, thread) {
  let changed = false;
  for (const card of thread.cards || []) {
    if (card.answered || card.retracted_at || card.replaced || !retiredReasons.has(card.reason)) continue;
    require('./cards.js').resolveCard(card, 'app', 'Handled by Wheelchair');
    changed = true;
    const session = thread.sessions.find(s => s.name === card.session);
    if (!session) continue;
    let reason;
    if (session.live && session.prompt_hold) reason = session.prompt_hold.reason === 'draft' ? 'draft' : 'prompt';
    else if (session.live && session.needs_open) reason = 'startup';
    else if (!session.live && session.role === 'lead' && !session.restart_hold
        && (session.queue?.length || thread.queues?.[session.name]?.length)) reason = 'ended';
    if (reason) await report(hub, thread, session, reason, { delivery: reason === 'ended' ? 'may_have_been_received' : 'not_sent' });
  }
  return changed;
}
function recoveringSetupLead(thread, hub = {}) {
  const lead = cardLead(thread);
  if (lead?.init_gate?.state !== 'recovering' || lead._stall) return null;
  if (thread.archived || require('./handoff.js').frozen(hub, thread)
      || require('./assistant-notices.js').firstStart(thread, lead)
      || restartInProgress(hub, thread)
      || (!lead.live && thread.sessions.some(s => s.role === 'lead' && s.live))) return null;
  return lead;
}

function needsCheck(thread) {
  if (!thread || thread.archived || !Array.isArray(thread.sessions)) return false;
  if (require('./helper-recovery.js').needsWork(thread)) return true;
  if ((thread.cards || []).some(c => openRestartCard(c)
      || (!c.answered && !c.retracted_at && !c.replaced && retiredReasons.has(c.reason)))) return true;
  if (recoveringSetupLead(thread)) return true;
  const leads = thread.sessions.filter(s => s?.role === 'lead');
  if (leads.length && !leads.some(s => s.live) && leads.some(s => s.live === false)) return true;
  return thread.sessions.some((s) => {
    if (s?._stall || (s?.role === 'lead' && s._idle_check_at) || (s?.live && s.turn_ended === false)) return true;
    if (!s || s.switching) return false;
    if (s.quiet_check_at) return true;
    return (s.quiet_stage || 0) === 2 && (Boolean(s.quiet_starter_at) || (watched(s) && Boolean(s.owes_reply)));
  });
}
async function checkQuiet(hub) {
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'quiet_check')
    : (await hub.allThreads()).filter(t => !t.archived).map(t => t.id);
  await Promise.all(candidateIds.map(async id => {
    try { await hub.withThread(id, async () => {
      const probe = hub.threadWork?.beginProbe?.(id);
      let thread;
      try {
        thread = await hub.thread(id);
      } catch (error) {
        if (error?.status === 404) {
          if (probe) hub.threadWork.removeIfUntouched(id, probe);
          else hub.threadWork?.remove(id);
          return;
        }
        throw error;
      } finally {
        if (probe) hub.threadWork?.endProbe?.(id, probe);
      }
      if (thread.archived || require('./handoff.js').frozen(hub, thread)) return;
      const { enqueue, deliver, isCompacting } = require('./sessions.js');
      let changed = await retireOldCards(hub, thread);
      changed = syncRestartCards(hub, thread) || changed; const targets = new Set();
      const recovering = recoveringSetupLead(thread, hub);
      if (recovering) {
        const gate = recovering.init_gate;
        const error = gate.failure_detail || gate.failure;
        await report(hub, thread, recovering, 'startup', { delivery: 'not_sent', ...(error ? { error } : {}) });
        changed = true;
      }
      if (!require('./handoff.js').frozen(hub, thread) && !thread._archive_input_hold) {
        changed = await require('./helper-recovery.js').reconcile(hub, thread) || changed;
      }
      for (const s of thread.sessions) {
        const now = hub.now?.() ?? Date.now();
        const observation = activity.evidence(hub, thread, s, now);
        const started = Date.parse(s.turn_started_at);
        const progress = observation?.progress_at;
        const permission = permissionOpen(thread, s);
        if (!s._stall && s.live && s.turn_ended === false && !s.switching && !isCompacting(s)
            && !s.native_limit && !(Date.parse(s.limited_until) > now) && !permission
            && s.status !== 'waiting' && !waiting(thread, s) && !waitingOnUser(thread, s, 0, now)
            && Number.isFinite(started) && Number.isSafeInteger(progress) && progress > 0 && progress <= now
            && Math.max(started, progress) + reminderMs <= now) {
          await report(hub, thread, s, 'progress');
          changed = true;
        }
        if (s._stall && !s.live && s.role !== 'lead') { clear(thread, s, 'ended', hub); changed = true; }
        if (s._stall && s.live) {
          const evidence = activity.evidence(hub, thread, s, hub.now?.() ?? Date.now());
          const clearable = !s._helper_stop_pending && (s.role === 'lead' || s._stall.step < 2);
          if (clearable && s._stall.reason === 'startup' && !s.needs_open
              && !(s.role === 'lead' && s._stall.detail?.error && s.init_gate?.state !== 'open')
              && !require('./succession.js').gateClosed(s)) {
            clear(thread, s, 'ready', hub);
            changed = true;
          }
          else if (clearable && midTurnStall(s._stall)
              && evidence?.progress_at > Date.parse(s._stall.since)) {
            clear(thread, s, 'progress', hub);
            changed = true;
          }
          else if (s.role !== 'lead') {
            const outcome = await stopStalled(hub, thread, s);
            if (outcome) changed = true;
            if (s.live && s._stall.step < 2 && !s._helper_stop_pending
                && Date.parse(s._stall.told_at) + reminderMs <= (hub.now?.() ?? Date.now())) {
              await tell(hub, thread, s, true);
              changed = true;
            }
          }
        }
        if (s.role === 'lead' && s._stall && await module.exports.leadStall(hub, thread, s, now, observation)) changed = true;
        if (s.switching || isCompacting(s)) continue;
        if (s.role === 'lead' && await checkIdleLead(hub, thread, s, now)) { changed = true; targets.add(s.name); }
        const stage = s.quiet_stage || 0;
        const originalStarter = thread.sessions.find(x => x.name === s.started_by);
        const starter = originalStarter?.role === 'lead' && !originalStarter.live
          ? currentLiveLead(thread) || originalStarter : originalStarter;
        if (s.quiet_check_at && (!watched(s) || !s.owes_reply)) { delete s.quiet_check_at; changed = true; }
        if (stage === 2 && !s.quiet_starter_at && !starter?.live && watched(s) && s.owes_reply) { await alert(hub, thread, s); changed = true; continue; }
        if (s.quiet_check_at && Date.parse(s.quiet_check_at) <= Date.now() && isQuiet(thread, s, hub.quietEscalateMs)) {
          if (stage === 2 && !s.quiet_starter_at) continue;
          delete s.quiet_check_at; changed = true;
          if (stage === 0) { s.quiet_stage = 1; await enqueue(hub, thread, s.name, agentText(s), 'app', false, { save: false, deliver: false, quiet: 'agent' }); targets.add(s.name); }
          else if (stage === 1) {
            if (!starter?.live) await alert(hub, thread, s);
            else { s.quiet_stage = 2; await enqueue(hub, thread, starter.name, starterText(s), 'app', false, { save: false, deliver: false, quiet: 'starter', about: s.name }); targets.add(starter.name); }
          } else if (stage === 2) await alert(hub, thread, s);
        } else if (stage === 2 && s.quiet_starter_at && Date.parse(s.quiet_starter_at) + hub.quietEscalateMs <= Date.now() && watched(s) && s.owes_reply && !waiting(thread, s) && !waitingOnUser(thread, s, hub.quietEscalateMs)) { await alert(hub, thread, s); changed = true; }
      }
      if (changed) await hub.save(thread);
      for (const name of targets) await deliver(hub, thread, thread.sessions.find(s => s.name === name));
    }); } catch { /* retry on the next tick */ }
  }));
}
module.exports = { watched, waiting, waitingOnUser, isQuiet, arm, idleStart, idleEnd, reset, revive, passedToUser, alert, checkQuiet, needsCheck, logStep, report, leadStartFailed, clear, headLeft, leadStall, stopStalled, tellBusyQueue, restartInProgress, restartCardLead, dismissibleRestartCardLead, pressedLead, closeForArchive, syncRestartCards };

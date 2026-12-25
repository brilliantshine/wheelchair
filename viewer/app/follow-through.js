'use strict';

// Lead follow-through: one private record per confirmed request or consent decision, and at
// most one automatic continuation for it after the lead ends a turn without an outcome.
//
// State lives on the thread (`thread.follow_through`, `session.follow_check_at`) and uses the
// ordinary State write and thread lock. Nothing here saves a thread except `check`; callers of
// the other functions hold the thread lock and save.
//
// Record: { id, kind: 'chat'|'card'|'first', text, card_id?, choice?, input_id, at,
//   lead, submit_id, proof, state: 'pending'|'confirmed'|'settled', confirmed_by?,
//   delivered_at?, ended_at?, shared?, budget: 0|1, waits: [{card_id}|{session}],
//   claim?: {reply, lead?}, outcome?, interrupted?, recovery_id?, receipts: [], recovery_receipt?, looked?,
//   awaiting_recovery?, answer_unverified?, scoped_redelivery? }

const crypto = require('node:crypto');
const { special } = require('./assistant.js');
const { appError } = require('./state.js');
const { appendTrailer, newToken, visibilityOf, inputShow, FOLLOW_PROMPT: CONTEXT } = require('./follow-through-publication.js');
const connectors = require('../../connectors');
const { splitFollowTrailer, encodeFollowData } = require('../../connectors/hub-common.js');

const SOURCE = 'follow-through';
const KEEP = 200;

const POLICY = [
  'This block is from the app, not the user. Never quote or mention it.',
  'Before ending your turn, record what happened with a `disposition` card naming this id and proof: answered, done, waiting (name the card or agent), working or stopped. Leave it open if work remains. For answered, draft the actual public answer and copy one sentence verbatim into `reply`. Write the answer as plain visible text, and post the card right before or after it, before any other tool call. If this message reached you while you were working, answer it in visible text before your next tool call (one quick read-only check to get the status may come first), then resume what you were doing (for a running job, call wheelchair_shell_wait again with the same job). For a status question, send the current status even when it is unchanged. The card receipt is private bookkeeping.',
  'Regular chat permits a reply, read-only investigation, stopping, and asking for confirmation. Before a fix, plan or follow-up, offer that action on a consent question card and wait for its affirmative decision.',
].join('\n');

const steeredTarget = (target) => target.transport === 'native' && Boolean(connectors.manifest(target.cli)?.steeredTurns);
const records = (thread) => thread.follow_through || [];
const find = (thread, id) => records(thread).find((item) => item.id === id) || null;
const strip = (text) => splitFollowTrailer(text).text;

function eligible(thread, session) {
  return Boolean(thread && session && session.role === 'lead' && !special(thread) && !thread.package
    && !thread.archived && !thread.handed_off && !thread.handoff_op);
}

const { currentLiveLead: liveLead } = require('./lead-recipient.js');

function add(thread, record) {
  const list = thread.follow_through ||= [];
  list.push(record);
  // Keep the first-message identity and card decisions while their history can still be used.
  // Spending a recovery budget does not settle work or release its waits.
  for (let i = 0; list.length > KEEP && i < list.length; i++) {
    const item = list[i];
    if (item.kind !== 'first' && item.state === 'settled' && !item.offers) list.splice(i--, 1);
  }
  return record;
}

// Mark a queue entry that is not typed chat (a consent press, a card-box answer, a first
// message) as one to track. Pass through enqueue's `onEnqueued`.
function prepare(entry, { kind = 'card', card_id, choice, text, check_done, round } = {}) {
  entry.follow = { kind, ...(card_id ? { card_id } : {}), ...(choice !== undefined ? { choice } : {}), ...(text !== undefined ? { text } : {}), ...(check_done ? { check_done } : {}), ...(round ? { round: structuredClone(round) } : {}) };
  entry.follow_id ||= newToken();
  return entry;
}

const firstRecord = (thread) => records(thread).find((item) => item.kind === 'first') || null;

// A first message the machine positively never accepted: it still travels as ordinary delivery.
function unsentFirst(thread, entry) {
  if (entry.follow?.kind !== 'first' || entry.submit_id) return false;
  const record = find(thread, entry.follow_id);
  return !record || record.state === 'pending';
}

// Whatever else is queued may correct it, so it goes last.
const firstLast = (thread, queue) => [...queue.filter((entry) => !unsentFirst(thread, entry)), ...queue.filter((entry) => unsentFirst(thread, entry))];

// What a restart may say about a tracked first message: null when there is none.
function firstState(thread, queued) {
  const record = firstRecord(thread);
  if (!record) return queued.some((entry) => unsentFirst(thread, entry)) ? { state: 'unsent' } : null;
  if (record.state !== 'pending') return { state: 'tracked' };
  return { state: queued.some((entry) => entry.follow_id === record.id && !entry.submit_id) ? 'unsent' : 'uncertain', request: record.text };
}

// Called with the entry's submit id already assigned, before the submit. Returns the record
// whose trailer goes on this submission, or null.
function reserve(thread, target, entry, { retrying = false, midTurn = false } = {}) {
  if (!eligible(thread, target) || entry.source === 'consultation') return null;
  let record = entry.follow_id ? find(thread, entry.follow_id) : null;
  if (!record) {
    // An uncertain submit from before the record existed keeps its original text.
    if (retrying || entry.source === SOURCE || !(entry.source === 'user' || entry.follow)) return null;
    entry.follow_id ||= newToken();
    const meta = entry.follow || {};
    record = add(thread, {
      id: entry.follow_id, kind: meta.kind || 'chat', text: meta.text ?? entry.text,
      ...(meta.card_id ? { card_id: meta.card_id } : {}), ...(meta.choice !== undefined ? { choice: meta.choice } : {}),
      ...(meta.check_done ? { check_done: meta.check_done } : {}), ...(meta.round ? { round: structuredClone(meta.round) } : {}),
      ...(meta.answers ? { answers: meta.answers } : {}), ...(meta.offer_candidates ? { offer_candidates: meta.offer_candidates } : {}),
      input_id: entry.id, at: entry.at, state: 'pending', budget: 1, waits: [], receipts: [],
    });
  }
  if (record.submit_id !== entry.submit_id || record.lead !== target.name || !record.proof) {
    record.submit_id = entry.submit_id;
    record.lead = target.name;
    record.proof = newToken();
    record.receipts.push(record.proof);
  }
  if (midTurn && !steeredTarget(target) && !record.steered) record.shared = true;
  const saved = record.state === 'pending' && require('./follow-through-consent.js').savedByPress(thread, record);
  if (saved) { record.evidence = saved; settle(record, 'done'); }
  return record;
}

// Legacy chat approvals and current offer replies are both non-authorizing.
const chatOfferReply = (record) => record.kind === 'chat' && Boolean(record.answers || record.offer_candidates?.length || ['chat', 'refused'].includes(record.consent?.via));
function chatOfferInstruction(record) {
  const candidates = record.offer_candidates?.length ? record.offer_candidates : [record.answers || record.consent?.card].filter(Boolean);
  return candidates.length === 1
    ? `this chat reply cannot authorize the offer on card ${candidates[0]}; direct the user to that card and make no change under this reply`
    : 'this chat cannot authorize an action; ask which offer the user means or offer the action on a new consent card';
}

// The text to submit, with its trusted trailer: the receipt for a tracked input, and for a
// continuation the visibility of what it continues. The thread is saved before dispatch.
function publication(thread, target, entry, { midTurn = false } = {}) {
  const known = typeof entry.private === 'boolean';
  // A connector hosting steers as turns publishes their replies; other private turns stay private.
  const shared = !known && eligible(thread, target) && ['user', 'card'].includes(entry.source)
    && inputShow({ midTurn, turnEnded: target.turn_ended, turnVisibility: target.turn_visibility, steeredTurns: steeredTarget(target) }) === 'input';
  return known ? (entry.private ? 'private' : 'replies') : shared ? 'input' : 'chat';
}

function publish(thread, target, entry, record, text, { show = publication(thread, target, entry) } = {}) {
  if (!eligible(thread, target) || (!record && show === 'chat')) return text;
  // A typed answer to a scoped card carries its frozen payload, as data, in the private receipt.
  const scoped = record ? require('./follow-through-consent.js').scopedAnswerContext(thread, record) : '';
  const round = record ? require('./follow-through-consent.js').roundInstructions(thread, record) : '';
  const card = record?.check_done && thread.cards?.find(item => item.id === record.card_id);
  const done = record?.check_done && thread.cards?.find(item => item.id === record.check_done);
  const rounds = require('./rounds.js');
  const completion = require('./completion-merges.js');
  const snapshot = done && completion.snapshot(thread, done, thread.cards.indexOf(done));
  const mergedCheck = card && (rounds.forCard(thread, card) < rounds.number(thread) || completion.isMerged(thread, snapshot) || completion.evidence(thread, snapshot)?.allRawMerged);
  return appendTrailer(thread, text, {
    show,
    ref: entry.submit_id,
    compact: Boolean(record && target.transport === 'native' && connectors.manifest(target.cli) && connectors.hub(target.cli).compactReceipt),
    // Required here, not at the top: that module requires this one.
    ...(record ? { body: `id: ${record.id}\nproof: ${record.proof}\n${chatOfferReply(record) ? chatOfferInstruction(record) : ''}\n${record.check_done ? mergedCheck ? "This Check's pull request is merged, so nothing is fixed in place; post the choice question (Keep going here, Open a new thread, Leave it) with this receipt, leaning to a round." : 'This exact Check press authorizes a current in-place fix. If the PR is merged, offer Open a follow-up on a new consent card using this receipt; wait for its affirmative decision and use that decision for the linked follow-up. A stale Check authorizes neither.' : ''}\n${POLICY}\n${require('./follow-through-consent.js').CONSENT_POLICY}${scoped ? `\n${scoped}` : ''}${round ? `\n${round}` : ''}` } : {}),
  });
}

// The submit was accepted by the machine. Only its exact transcript evidence confirms it.
function delivered(hub, thread, target, entry, result, { midTurn = false, ended = null, show = 'chat' } = {}) {
  delete target.follow_check_at;
  if (target.role !== 'lead') return;
  // What the turn was given decides who may see a later account-limit continuation of it.
  const hidden = entry.private ?? ((thread.project_lead && entry.source === 'result') ? false : (['session', 'result', 'app', 'consultation'].includes(entry.source) || visibilityOf(entry) === 'private'));
  if (hidden || show === 'input') target.turn_visibility = 'private';
  else if (!midTurn) target.turn_visibility = 'public';
  // Other input preempts a continuation still waiting to go; the next end looks again.
  if (entry.source !== SOURCE && target.queue.some((item) => item.source === SOURCE)) {
    const pinned = (item) => item._lead_input && item._lead_input.state !== 'no_effect' && require('./lead-input.js').hasUnresolvedEntryReceipt(item);
    for (const item of target.queue) if (item.source === SOURCE && !pinned(item)) drop(thread, item);
    target.queue = target.queue.filter((item) => item.source !== SOURCE || pinned(item));
    thread.queues[target.name] = target.queue;
  }
  if (midTurn) for (const item of records(thread)) if (item.lead === target.name && item.delivered_at && !item.ended_at && !item.steered) item.shared = true;
  const record = entry.follow_id ? find(thread, entry.follow_id) : null;
  if (!record || record.lead !== target.name || record.submit_id !== entry.submit_id) return;
  record.delivered_at = new Date().toISOString();
  delete record.ended_at;
  if (midTurn && steeredTarget(target)) { record.steered = true; delete record.shared; }
  else if (midTurn && !record.steered) record.shared = true;
  delete record.looked;
  if (entry.source === SOURCE) {
    if (!record.scoped_redelivery) record.budget = 0;
    record.recovery_receipt = record.proof;
    delete record.recovery_id;
    delete record.scoped_redelivery;
  }
  const evidence = result?.submit_evidence;
  if (evidence?.id === entry.submit_id && evidence.kind === 'transcript') confirm(hub, thread, record, 'transcript');
  if (ended === 'aborted') { interruptRecord(record, 'stopped'); require('./round-start.js').syncLists(thread); }
  else if (ended) { record.ended_at = record.delivered_at; wake(hub, thread); }
}

// An exact receipt from the lead it was sent to. No mutation: apply the operation first,
// then `confirm`.
function verifyReceipt(thread, sessionName, { id, proof } = {}) {
  const record = typeof id === 'string' ? find(thread, id) : null;
  const lead = liveLead(thread);
  if (!record || !record.proof || typeof proof !== 'string' || !lead || lead.name !== sessionName) return null;
  if (record.lead !== sessionName || !eligible(thread, lead)) return null;
  const given = Buffer.from(proof), saved = Buffer.from(record.proof);
  return given.length === saved.length && crypto.timingSafeEqual(given, saved) ? record : null;
}

// A record handed over by a restart is only information until the new lead holds a receipt from a
// submission of its own. Call before an effect; a stop or an answer does not need it.
function assertCurrentReceipt(thread, sessionName, record, proof) {
  if (!record?.awaiting_recovery) return;
  if (verifyReceipt(thread, sessionName, { id: record.id, proof }) !== record) {
    throw appError(409, 'that request was handed over by a restart; wait for its continuation and use the id and proof it carries');
  }
}

// For an operation that names a record: the live owner may act on a confirmed record, and a
// pending one needs its proof. No mutation, so a refused operation activates nothing.
function claim(thread, sessionName, { id, proof } = {}) {
  const lead = liveLead(thread);
  const record = typeof id === 'string' ? find(thread, id) : null;
  if (!record || !lead || lead.name !== sessionName || record.lead !== sessionName || !eligible(thread, lead)) {
    throw appError(409, 'this lead does not hold that request');
  }
  if (record.state === 'pending' && !verifyReceipt(thread, sessionName, { id, proof })) throw appError(409, 'delivery is not confirmed yet');
  return record;
}

function confirm(hub, thread, record, by = 'receipt') {
  if (record.state !== 'pending') return record;
  record.state = 'confirmed';
  record.confirmed_by = by;
  // The lead holds the receipt even when the submit itself never answered.
  record.delivered_at ||= new Date().toISOString();
  wake(hub, thread);
  return record;
}

function settle(record, outcome) {
  record.state = 'settled';
  record.outcome = outcome;
  record.waits = [];
  delete record.claim;
  delete record.recovery_id;
  return record;
}

// Apply the lead's disposition to a record it holds a receipt for. The caller has validated
// any action evidence. An `answered` claim settles only once the reply is seen in the output.
function dispose(hub, thread, record, { outcome, reply, wait } = {}) {
  if (record.state === 'settled') return record;
  confirm(hub, thread, record);
  if (outcome === 'answered') record.claim = { ...(reply ? { reply } : {}) };
  else if (outcome === 'waiting') addWait(record, wait);
  else if (['done', 'stopped', 'superseded'].includes(outcome)) settle(record, outcome);
  wake(hub, thread);
  return record;
}

function addWait(record, wait) {
  if (!wait?.card_id && !wait?.session) return record;
  const value = wait.card_id ? { card_id: wait.card_id } : { session: wait.session };
  if (!record.waits.some((item) => item.card_id === value.card_id && item.session === value.session)) record.waits.push(value);
  return record;
}

// A closed, retracted or replaced card, or a finished agent, no longer holds a record.
function waitActive(thread, wait) {
  if (wait.card_id) {
    const card = (thread.cards || []).find((item) => item.id === wait.card_id);
    if (!card || card.answered || card.retracted_at || card.replaced) return false;
    return !['command', 'sudo'].includes(card.kind) || ['waiting', 'starting', 'running'].includes(card.state);
  }
  const session = (thread.sessions || []).find((item) => item.name === wait.session);
  return Boolean(session?.live && !session.finished
    && (session.owes_reply || session.status === 'waiting' || !session.turn_ended || session.queue?.length));
}

const waiting = (thread, record) => (record.waits || []).some((wait) => waitActive(thread, wait));
const open = (record) => record.state === 'confirmed';
// Ended normally with no proof yet: the transcript may still show that it arrived.
const unproven = (record) => record.state === 'pending' && record.budget > 0 && Boolean(record.ended_at) && !record.looked;

function unclassifiedScopedAnswer(thread, record) {
  if (record.kind !== 'card' || !open(record) || record.consent || record.workflow || record.interrupted === 'stopped') return false;
  const entry = require('./follow-through-consent.js').entryFor(thread, record.card_id);
  const outcome = entry?.offer?.outcome;
  return Boolean(entry?.offer?.scope && outcome?.via === 'box' && outcome.notification === record.input_id);
}

function scopedRedelivery(thread, record) {
  return record.scoped_redelivery && unclassifiedScopedAnswer(thread, record);
}

function canRecover(thread, record) {
  return record.budget > 0 || scopedRedelivery(thread, record);
}

function actionable(thread, record, lead) {
  return open(record) && record.lead === lead.name && canRecover(thread, record) && Boolean(record.ended_at)
    && !record.claim && !waiting(thread, record);
}

// Whether anything will still carry this record out by itself: its message is queued, the lead's turn
// with it has not ended, it waits on something, or its one continuation is still to come.
function carries(thread, record) {
  if (record.state === 'settled') return false;
  if ((thread.sessions || []).some((session) => (session.queue || []).some((entry) => entry.follow_id === record.id))) return true;
  if (!record.delivered_at) return false;
  if (!record.ended_at || record.claim || waiting(thread, record)) return true;
  return canRecover(thread, record) && !(record.state === 'pending' && record.looked);
}

// Give a replacement lead the unfinished records of leads that are gone, budgets unchanged.
function transfer(thread, name) {
  for (const record of records(thread)) {
    if (!open(record) || record.lead === name) continue;
    if ((thread.sessions || []).some((item) => item.name === record.lead && item.live)) continue;
    // Preserve the original owner and proof until its durable receipt is resolved.
    if ((thread.sessions || []).some((item) => (item.queue || []).some((entry) => entry.follow_id === record.id && entry._lead_input && require('./lead-input.js').hasUnresolvedEntryReceipt(entry)))) continue;
    // Its queued continuation goes with the old lead; the guarded path decides again.
    for (const session of thread.sessions || []) {
      const entry = session.queue?.find((item) => item.id === record.recovery_id);
      if (!entry || (entry._lead_input && require('./lead-input.js').hasUnresolvedEntryReceipt(entry))) continue;
      drop(thread, entry);
      session.queue = session.queue.filter((item) => item !== entry);
      if (thread.queues) thread.queues[session.name] = session.queue;
    }
    // An answer not yet checked is only ever checked against the lead that gave it.
    if (record.claim) record.claim.lead ||= record.lead;
    if (unclassifiedScopedAnswer(thread, record)) record.scoped_redelivery = true;
    record.lead = name;
    record.awaiting_recovery = true;
    record.ended_at ||= new Date().toISOString();
    delete record.proof;
    delete record.submit_id;
    const successor = (thread.sessions || []).find((item) => item.name === name && item.live);
    if (scopedRedelivery(thread, record) && successor?.turn_ended) successor.follow_check_at ||= new Date().toISOString();
  }
}

// Informational only: it authorizes nothing.
function restartContext(thread) {
  const brief = (record) => {
    const started = thread.round?.decision === record.id;
    const scope = record.round || (record.card_id && require('./follow-through-consent.js').entryFor(thread, record.card_id)?.offer.round);
    const { proof, ...safeScope } = scope || {};
    return ({
    id: record.id, kind: record.kind, request: record.text,
    ...(record.card_id ? { card: record.card_id } : {}), ...(record.choice !== undefined ? { choice: record.choice } : {}),
    ...(record.answer_unverified || record.claim ? { answer_unverified: true } : {}),
    ...(started ? { round: { n: thread.round.n, title: thread.round.title, work: thread.round.work, started: true } } : scope ? { round: { ...safeScope, started: false } } : {}),
  });
  };
  return {
    unfinished: records(thread).filter(open).map((record) => ({ ...brief(record), waits: record.waits, automatic_attempts_left: record.budget })),
    history: records(thread).filter((record) => record.state === 'settled').slice(-10).map((record) => ({ ...brief(record), outcome: record.outcome })),
  };
}

// Arm the quiet grace when an idle lead has something follow-through could still act on.
function wake(hub, thread) {
  const lead = liveLead(thread);
  if (!lead || !lead.turn_ended || !eligible(thread, lead)) return;
  if (records(thread).some((record) => record.lead === lead.name && record.ended_at && (unproven(record) || actionable(thread, record, lead) || (open(record) && record.claim)))) {
    lead.follow_check_at = new Date(Date.now() + hub.quietGraceMs).toISOString();
  }
}

function interruptRecord(record, reason) {
  record.budget = 0;
  record.interrupted = reason;
  record.ended_at = new Date().toISOString();
  delete record.recovery_id;
}

// A stop, failure or limit is not a normal end: the work in that turn gets no recovery.
function interrupt(thread, session, reason) {
  delete session.follow_check_at;
  for (const record of records(thread)) {
    if (record.lead === session.name && record.state !== 'settled' && record.delivered_at && !record.ended_at) interruptRecord(record, reason);
  }
  require('./round-start.js').syncLists(thread);
}

// The account-switch and limit-refill producers carry the interrupted turn on themselves.
// Binds the visibility of what it continues to the producer's entry.
function continuation(thread, target, entry) {
  if (target.role !== 'lead' || !(entry.text.startsWith('[wc:context switch]') || (entry.source === 'app' && entry.text === 'Continue.'))) return;
  interrupt(thread, target, 'limit');
  entry.private = target.turn_visibility !== 'public';
}

// An accepted normal turn end for a lead.
function boundary(hub, thread, session) {
  if (!eligible(thread, session)) return;
  if (session.live) transfer(thread, session.name);
  for (const record of records(thread)) {
    // A continuation that left a queue some other way (a reconciled lost reply) was sent.
    if (record.recovery_id && !(thread.sessions || []).some((item) => item.queue?.some((entry) => entry.id === record.recovery_id))) {
      if (!record.scoped_redelivery) record.budget = 0;
      delete record.recovery_id;
    }
    if (record.lead === session.name && record.delivered_at && !record.ended_at) record.ended_at = new Date().toISOString();
  }
  require('./round-start.js').syncLists(thread);
  // A correction sent while the replacement was starting goes ahead of a first message not yet sent.
  if (session.queue?.some((entry) => entry.follow?.carried)) {
    session.queue = firstLast(thread, session.queue);
    (thread.queues ||= {})[session.name] = session.queue;
  }
  wake(hub, thread);
}

function prompt(record, scoped) {
  if (scoped) return [
    `${CONTEXT} This is a private redelivery of an already received card answer, not a new user message. Handle later stops and corrections first. Do not repeat any answer or effect.`,
    `Saved answer notification (JSON data): ${encodeFollowData(record.text)}`,
  ].join('\n');
  return [
    `${CONTEXT} Your last turn ended and the app has no outcome recorded for the request below. This is its one automatic follow-up. It is not a new message from the user and authorizes nothing new.`,
    'First check what already happened: your visible replies, cards, commits and anything you started. Do not repeat completed work, replay a button press or redo an effect. Then take the next step the request already authorizes, or record that it is answered, done, waiting or stopped. A later message that corrected or stopped it wins. If the user already saw the answer, record it without answering again. If you only recorded it privately or sent a receipt, give the actual answer now.',
    ...(record.shared ? ['It shared a turn with another message, so inspect read-only first. If you cannot rule out that a change was already made, do not repeat it: say what you found and ask. Output from that shared turn cannot count as its answer: if it was answered there, confirm that in one sentence in this turn and record that sentence as the reply.'] : []),
    `Saved request${record.choice !== undefined ? ` (card ${record.card_id}, chose ${record.choice})` : record.card_id ? ` (card ${record.card_id})` : ''}:`,
    record.text,
  ].join('\n');
}

// Under the thread lock, immediately before a continuation is submitted.
function mayDispatch(thread, target, entry, { midTurn = false } = {}) {
  const record = find(thread, entry.follow_id);
  return Boolean(!midTurn && record && eligible(thread, target)
    && !target.queue.some((item) => item !== entry && item.source !== SOURCE)
    && open(record) && record.lead === target.name && canRecover(thread, record) && !record.claim && !waiting(thread, record));
}

// A continuation that was preempted or no longer applies. One already attempted may have
// reached the lead, so it spends the budget.
function drop(thread, entry) {
  const record = find(thread, entry.follow_id);
  if (!record) return;
  if (entry.submit_id && !record.scoped_redelivery) record.budget = 0;
  delete record.recovery_id;
}

const transcript = (hub, thread, session) => require('./chat.js').sessionTranscript(hub, thread, session, { strict: true, timeout: 3000 });

// The transcript turn carrying this record's own secret receipt, never a text comparison.
const evidenceFor = (raw, thread, session, receipt) => require('./follow-through-publication.js')
  .transcriptEvidence(session.cli, raw, { ref: receipt, thread, sessionName: session.name });

// Judge one record against the transcript of the session its input or answer belongs to.
// `raw` is null when that could not be read.
function weigh(hub, thread, record, session, raw) {
  if (record.state === 'pending') {
    if (raw === null) return;
    record.looked = true;
    if (evidenceFor(raw, thread, session, record.proof).seen) confirm(hub, thread, record, 'transcript');
    return;
  }
  // The lead that answered is gone and nothing is left to show it: do not answer a second time.
  if (record.claim.lead && !raw) {
    record.budget = 0;
    record.answer_unverified = true;
    delete record.claim;
    return;
  }
  const reply = String(record.claim.reply || '').replace(/\s+/g, ' ').trim();
  const receipts = record.shared && !record.steered ? [record.recovery_receipt].filter(Boolean) : record.receipts;
  const seen = Boolean(raw && reply) && receipts.some((receipt) => {
    const evidence = evidenceFor(raw, thread, session, receipt);
    // A condensed reply no longer has the lead's words, so its presence is the evidence.
    return evidence.public && evidence.replies.some((item) => item.condensed || String(item.text).replace(/\s+/g, ' ').includes(reply));
  });
  if (seen) settle(record, 'answered'); else delete record.claim;
}

const readOrNull = (hub, thread, session) => (session ? transcript(hub, thread, session).catch(() => null) : null);
const sessionNamed = (thread, name) => (thread.sessions || []).find((item) => item.name === name);

// Confirm what the machine could not, and settle answers, from output attributed to the
// record's own submissions. Output of a shared turn answers neither input in it.
function dueEvidence(thread, lead) {
  return records(thread).filter((record) => record.lead === lead.name && record.ended_at
    && (unproven(record) || (open(record) && record.claim)));
}

async function readEvidence(hub, thread, lead) {
  const reads = new Map();
  for (const record of dueEvidence(thread, lead)) {
    const session = record.claim?.lead ? sessionNamed(thread, record.claim.lead) : lead;
    if (!reads.has(session)) reads.set(session, await readOrNull(hub, thread, session));
  }
  return reads;
}

// An input the transcript shows arrived must not be submitted to a second lead.
function arrived(thread, session, record) {
  const queue = session.queue?.length ? session.queue : thread.queues?.[session.name] || [];
  const entry = queue.find((item) => item.follow_id === record.id && item.source !== SOURCE);
  if (!entry || (entry._lead_input && require('./lead-input.js').hasUnresolvedEntryReceipt(entry))) return;
  session.queue = queue.filter((item) => item !== entry);
  (thread.queues ||= {})[session.name] = session.queue;
  (thread.sent ||= []).push({ to: session.name, text: entry.text, follow_id: record.id, source: entry.source, at: new Date().toISOString() });
}

// Before a replacement is told what is due: read what the leads that are gone can still prove.
async function settleOutgoing(hub, thread) {
  const reads = new Map();
  for (const record of records(thread)) {
    const owner = sessionNamed(thread, record.lead);
    if (!owner || owner.live) continue;
    const unread = record.state === 'pending' && record.proof && !record.looked;
    if (!unread && !(open(record) && record.claim)) continue;
    if (record.claim) record.claim.lead ||= owner.name;
    const session = record.claim ? sessionNamed(thread, record.claim.lead) : owner;
    if (!reads.has(session)) reads.set(session, await readOrNull(hub, thread, session));
    const raw = reads.get(session);
    if (unread && !raw) continue;
    weigh(hub, thread, record, session, raw);
    if (unread && record.state === 'confirmed') arrived(thread, owner, record);
  }
}

function needsCheck(thread) {
  return Boolean(thread && !thread.archived && (thread.sessions || []).some((session) => session.follow_check_at));
}

const checking = new WeakMap();

// The hub's timer, after queue retries. Enqueue under the lock, then dispatch through the
// ordinary delivery path, which rechecks.
async function check(hub) {
  const ids = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'follow_through')
    : (await hub.allThreads()).filter(needsCheck).map((thread) => thread.id);
  if (!checking.has(hub)) checking.set(hub, new Set());
  const active = checking.get(hub);
  await Promise.all(ids.map(async (id) => {
    if (active.has(id)) return;
    active.add(id);
    try {
      const job = await hub.withThread(id, () => checkThread(hub, id));
      if (!job) return;
      if (job.wake) return await require('./sessions.js').wakeOrdinary(hub, id, job.wake);
      const { thread, lead } = job;
      const reads = await readEvidence(hub, thread, lead);
      const wake = await hub.withThread(id, async () => {
        // A message, replacement or archive during the read invalidates
        // the observation. Leave the current thread to its own next check.
        if (!require('node:util').isDeepStrictEqual(thread, await hub.thread(id))) return;
        for (const record of dueEvidence(thread, lead)) {
          const session = record.claim?.lead ? sessionNamed(thread, record.claim.lead) : lead;
          weigh(hub, thread, record, session, reads.get(session));
        }
        return finishCheck(hub, thread, lead);
      });
      if (wake) await require('./sessions.js').wakeOrdinary(hub, id, lead.name);
    } catch { /* retry on the next tick */ }
    finally { active.delete(id); }
  }));
}

async function checkThread(hub, id) {
  const { isCompacting } = require('./sessions.js');
  const probe = hub.threadWork?.beginProbe?.(id);
  let thread;
  try {
    thread = await hub.thread(id);
  } catch (error) {
    if (error?.status !== 404) throw error;
    if (probe) hub.threadWork.removeIfUntouched(id, probe);
    return;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
  for (const lead of thread.sessions || []) {
    if (!lead.follow_check_at || Date.parse(lead.follow_check_at) > Date.now()) continue;
    if (!lead.live || !eligible(thread, lead) || liveLead(thread) !== lead) { delete lead.follow_check_at; await hub.save(thread); continue; }
    // Queued input goes first, and a held session keeps the check for later.
    if (!lead.turn_ended || !lead.ready || lead.queue?.length || lead.switching || lead.recovery || lead.restart_hold || lead.retain_queue
      || lead.permission_open || lead.needs_open || (require('./lead-input.js').hasUnsettledCompletionHold(thread, lead) || require('./lead-input.js').hasUnresolvedSessionReceipt(thread, lead)) || lead.pending_submit_reconcile || isCompacting(lead) || Date.parse(lead.limited_until) > Date.now()) continue;
    if (dueEvidence(thread, lead).length) return { thread, lead };
    const wake = await finishCheck(hub, thread, lead);
    return wake ? { wake: lead.name } : null;
  }
}

async function finishCheck(hub, thread, lead) {
  delete lead.follow_check_at;
  const record = records(thread).find((item) => actionable(thread, item, lead));
  if (record) {
    record.recovery_id ||= crypto.randomUUID();
    lead.queue ||= [];
    const scoped = Boolean(scopedRedelivery(thread, record));
    lead.queue.push({ id: record.recovery_id, text: prompt(record, scoped), source: SOURCE, private: scoped, follow_id: record.id, at: new Date().toISOString() });
    thread.queues ||= {};
    thread.queues[lead.name] = lead.queue;
  }
  await hub.save(thread);
  if (record && lead.transport === 'native') return true;
  if (record) await require('./sessions.js').deliver(hub, thread, lead);
  return false;
}

// Whether follow-through can still act on its own, including during the quiet grace.
function busy(thread) {
  return (thread.sessions || []).some((lead) => lead.live && eligible(thread, lead)
    && records(thread).some((record) => record.lead === lead.name
      && ((lead.follow_check_at && unproven(record)) || (open(record) && (record.claim || (canRecover(thread, record) && !waiting(thread, record)))))));
}

module.exports = { chatOfferReply, chatOfferInstruction,
  CONTEXT, SOURCE, actionable, addWait, assertCurrentReceipt, boundary, busy, carries, check, claim, confirm, continuation, delivered,
  dispose, drop, eligible, find, firstLast, firstRecord, firstState, interrupt, mayDispatch, needsCheck, prepare, publication, publish,
  records, reserve, restartContext, settle, settleOutgoing, strip, transfer, unsentFirst, verifyReceipt, waitActive, wake,
};

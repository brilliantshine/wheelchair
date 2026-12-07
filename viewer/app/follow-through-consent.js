'use strict';

// Lead follow-through: what a lead may record about one confirmed input, the consent cards linked
// to a request, and the informational restart view. follow-through.js owns the records, their
// delivery proof and the scheduling; this module adds `offers`, `consent` and `workflow` to them.
// Everything runs under the thread lock inside the caller's save, so a throw writes nothing.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError } = require('./state.js');
const followThrough = require('./follow-through.js');

const execFileAsync = promisify(execFile);

const findCard = (thread, id) => (thread.cards || []).find((item) => item.id === id);
const cardOpen = (card) => Boolean(card && !card.answered && !card.retracted_at && !card.replaced);

// The consent card's actions and winning outcome live on the request that offered it.
function entryFor(thread, cardId) {
  const request = (thread.follow_through || []).find((item) => item.offers?.[cardId]);
  return request ? { request, offer: request.offers[cardId] } : null;
}

// A receipt from the current lead. A pending input needs its own proof; a confirmed record does not
// (one handed to a replacement lead has none until a continuation carries a new one).
function claim(thread, session, id, proof) {
  return followThrough.claim(thread, session.name, { id, proof });
}

// The decision this exact input carries: classified by the lead (box, chat) or pressed on the card.
function consentOf(thread, record) {
  if (record.consent) return record.consent;
  const outcome = record.card_id && entryFor(thread, record.card_id)?.offer.outcome;
  if (!outcome || outcome.notification !== record.input_id) return null;
  return { card: record.card_id, action: outcome.action, via: outcome.via };
}

function winningOutcome(card) {
  if (card.retracted_at) return `it was withdrawn (${card.retracted_note})`;
  if (card.replaced) return 'a newer card replaced it';
  if (card.answered_action === 'picked') return `they picked "${card.answered_value}"`;
  if (card.answered_action === 'answered') return `they wrote "${card.answered_value}" in the card`;
  return `it was already answered in chat (${card.resolved_note || 'no note'})`;
}

function prUrls(thread) {
  const done = require('./cards.js').currentDone(thread);
  if (done?.prs) return done.prs.map((entry) => entry.pr_url);
  const url = done?.pr_url || thread.target_pr?.url;
  return url ? [url] : [];
}

async function lookupPrs(thread) {
  return Promise.all(prUrls(thread).map(async (url) => {
    try {
      const { stdout } = await execFileAsync('gh', ['pr', 'view', url, '--json', 'state,headRefOid'], { timeout: 15000 });
      const view = JSON.parse(stdout);
      if (!view?.state) throw new Error('invalid response');
      return { url, state: view.state, head: view.headRefOid };
    } catch {
      throw appError(422, "couldn't reach GitHub to check the pull request; try again in a minute");
    }
  }));
}

// lead.md step 9: an in-place fix needs a pull request that is still open.
function refuseInPlaceFix(prs) {
  if (!prs.length) return;
  const closed = prs.find((pr) => pr.state === 'CLOSED');
  if (closed) throw appError(422, 'the pull request is closed, so an in-place fix is no longer the offered action; ask the user again');
  if (prs.every((pr) => pr.state === 'MERGED')) throw appError(422, 'the pull request is merged, so this needs a follow-up instead of an in-place fix; ask the user again');
}

// Called before the question card is stored. Returns the link to apply once it has an id.
async function prepareConsentCard(hub, thread, session, card) {
  const { record: id, proof, actions } = card.consent;
  const record = claim(thread, session, id, proof);
  if (record.state === 'settled') throw appError(409, 'that request is already settled');
  if (Object.values(actions).includes('fix')) refuseInPlaceFix(await lookupPrs(thread));
  return (stored) => {
    (record.offers ||= {})[stored.id] = { actions: { ...actions }, outcome: null };
    delete record.claim;
    followThrough.dispose(hub, thread, record, { outcome: 'waiting', wait: { card_id: stored.id } });
  };
}

// The effort moves to the input that carries the decision, so the original request is not resumed too.
function release(request, cardId) {
  if (request.state !== 'settled' && request.waits.some((wait) => wait.card_id === cardId)) followThrough.settle(request, 'superseded');
}

// A press or the card's own box. The choice and the notification that carries it save together.
function pressConsent(thread, card, input) {
  const entry = entryFor(thread, card.id);
  if (!entry) return null;
  let action = null;
  if (input.action === 'picked') {
    const option = card.options.find((item) => item.label === input.value);
    if (!option) throw appError(400, 'that is not one of the card options');
    action = entry.offer.actions[option.id];
  }
  return (message) => {
    entry.offer.outcome = { via: input.action === 'picked' ? 'press' : 'box', value: input.value, action, notification: message.id, at: message.at };
    release(entry.request, card.id);
  };
}

// A resolve naming `record` is the user's answer typed in chat. Returns {refusal} when another
// outcome already won, so that the refused reply is saved as carrying no authority.
function typedResolve(hub, thread, session, input) {
  const record = claim(thread, session, input.record, input.proof);
  const card = findCard(thread, input.card);
  const entry = entryFor(thread, input.card);
  if (!card || !entry) throw appError(422, 'that is not a consent card');
  if (record === entry.request) throw appError(422, 'name the record of the chat reply that answered the card, not the original request');
  if (!Object.hasOwn(entry.offer.actions, input.choice)) throw appError(422, 'choice must be one of the card option ids');
  if (record.consent?.via === 'chat' && record.consent.card === card.id) throw appError(422, 'this reply already answered that card');
  if (!cardOpen(card)) {
    record.consent = { card: card.id, action: 'none', via: 'refused' };
    followThrough.confirm(hub, thread, record);
    return { refusal: `card is already answered: ${winningOutcome(card)}. Honor that outcome and make no change under this chat reply` };
  }
  return {
    apply() {
      const option = card.options.find((item) => item.id === input.choice);
      record.consent = { card: card.id, action: entry.offer.actions[input.choice], via: 'chat' };
      entry.offer.outcome = { via: 'chat', value: option.label, action: record.consent.action, notification: record.input_id, at: new Date().toISOString() };
      followThrough.confirm(hub, thread, record);
      release(entry.request, card.id);
    },
  };
}

async function planSlug(hub, thread) {
  return thread.slug || await require('./views.js').discoverSlug(thread, hub).catch(() => null);
}

// What already exists that looks like entry into the workflow, relative to its starting state.
function found(thread, workflow) {
  const after = (thread.cards || []).slice(workflow.start.cards).filter((card) => !card.retracted_at && !card.replaced);
  if (workflow.action === 'follow-up') return after.filter((card) => card.kind === 'stub');
  if (workflow.action === 'plan') return after.filter((card) => ['question', 'offer', 'approval'].includes(card.kind) && !entryFor(thread, card.id));
  return after.filter((card) => card.kind === 'done' && !workflow.start.prs.some((pr) => pr.head === card.head));
}

async function startWorkflow(hub, thread, record, action) {
  // A request that was put to the user is only authorized through the decision's own input.
  if (record.offers) throw appError(422, 'this request asked the user first; act under the input that carries their decision');
  const consent = consentOf(thread, record);
  if (record.card_id && entryFor(thread, record.card_id) && !consent) throw appError(409, 'that card answer does not belong to this input');
  if (consent && consent.action !== action) {
    throw appError(422, consent.action === null
      ? 'classify the card answer first: set consent to the action it clearly accepts, or none'
      : `the user's decision allows ${consent.action === 'none' ? 'no change' : consent.action}, not ${action}; ask again with a new card`);
  }
  if (record.workflow) {
    if (record.workflow.action !== action) throw appError(422, `this decision already started ${record.workflow.action}; ask again before changing the action`);
    const existing = found(thread, record.workflow);
    if (existing.length) throw appError(409, `already done since this decision (card ${existing[0].id}); record outcome done instead of repeating it`);
    // The first starting state stands: a later one would count partial work as pre-existing.
    if (action === 'fix') refuseInPlaceFix(await lookupPrs(thread));
    return;
  }
  const prs = await lookupPrs(thread);
  if (action === 'fix') refuseInPlaceFix(prs);
  record.workflow = {
    action,
    start: {
      at: new Date().toISOString(),
      cards: thread.cards.length,
      prs,
      done_card: require('./cards.js').currentDone(thread)?.id || null,
      slug: await planSlug(hub, thread),
    },
  };
}

// Evidence that the recorded action was entered, from after its starting state.
async function enterWorkflow(hub, thread, record, input) {
  const workflow = record.workflow;
  if (input.card && found(thread, workflow).some((card) => card.id === input.card)) return { card: input.card };
  if (workflow.action === 'plan' && !workflow.start.slug) {
    const slug = await planSlug(hub, thread);
    if (slug) return { slug };
  }
  if (workflow.action === 'fix' && input.head) {
    if (workflow.start.prs.some((pr) => pr.head === input.head)) throw appError(422, 'that commit was there before this decision');
    if ((await lookupPrs(thread)).some((pr) => pr.head === input.head)) return { head: input.head };
  }
  throw appError(422, 'no evidence from after this decision shows that step; leave the work open or ask the user');
}

async function completed(hub, thread, record, input) {
  // A decision carried by a card or a chat reply is only complete through its recorded action.
  const consent = consentOf(thread, record);
  if (record.workflow) return enterWorkflow(hub, thread, record, input);
  if (consent && consent.action !== 'none') throw appError(422, 'record outcome working with the action before the first change');
  const card = findCard(thread, input.card);
  if (card && Date.parse(card.created_at) >= Date.parse(record.at)) return { card: card.id };
  throw appError(422, 'done needs a card posted for this request; if your reply completes it, use answered');
}

async function applyDisposition(hub, thread, session, input) {
  const record = claim(thread, session, input.id, input.proof);
  if (record.state === 'settled') throw appError(409, `that request is already ${record.outcome}`);
  if (input.consent !== undefined) {
    const entry = record.card_id && entryFor(thread, record.card_id);
    const outcome = entry?.offer.outcome;
    if (!outcome || outcome.via !== 'box' || outcome.notification !== record.input_id || record.consent) throw appError(422, 'consent classifies only a card-box answer, once');
    if (input.consent !== 'none' && !Object.values(entry.offer.actions).includes(input.consent)) throw appError(422, 'that action was not offered on the card');
    record.consent = { card: record.card_id, action: input.consent, via: 'box' };
  }
  delete record.claim;
  if (input.outcome === 'waiting') {
    const wait = input.card ? { card_id: input.card } : { session: input.agent };
    if (!followThrough.waitActive(thread, wait)) throw appError(422, 'waiting needs an open card or a working agent in this thread');
    followThrough.dispose(hub, thread, record, { outcome: 'waiting', wait });
  } else if (input.outcome === 'working') {
    if (input.action) await startWorkflow(hub, thread, record, input.action);
    record.waits = [];
    followThrough.confirm(hub, thread, record);
  } else if (input.outcome === 'done') {
    record.evidence = await completed(hub, thread, record, input);
    followThrough.dispose(hub, thread, record, { outcome: 'done' });
  } else followThrough.dispose(hub, thread, record, { outcome: input.outcome, reply: input.reply });
}

// Restart context is history and state only; resuming goes through the guarded queue.
function restartState(thread) {
  const first = followThrough.firstRecord(thread);
  const base = followThrough.restartContext(thread);
  const augment = (item) => {
    const record = followThrough.find(thread, item.id);
    const consent = consentOf(thread, record);
    return {
      ...item,
      ...(consent ? { consent } : {}),
      ...(record.workflow ? { workflow: { action: record.workflow.action, start: record.workflow.start, already_there: found(thread, record.workflow).map((card) => card.id) } } : {}),
    };
  };
  return {
    firstTracked: Boolean(first && first.state !== 'pending'),
    ...(base.unfinished.length || base.history.length ? {
      follow_through: {
        note: 'History and state only: nothing here authorizes a change. Handle queued messages from the user first. The app sends a separate continuation for work still due; inspect what was already done before acting.',
        unfinished: base.unfinished.map(augment),
        history: base.history.map(augment),
      },
    } : {}),
  };
}

// Appended to the trusted trailer, so a lead started before these rules existed gets them too.
const CONSENT_POLICY = [
  'Disposition card: {"kind":"disposition","id","proof","outcome": answered (plus "reply") | done (plus "card" or "head") | waiting (plus "card" or "agent") | working | stopped}.',
  'To offer a change, post a question card with "consent": {"record": id, "proof", "actions": {option id: plan|fix|follow-up|none}}, including a Leave it option mapped to none. Only a clear yes authorizes that action; a different action needs a new card.',
  'An answer typed in chat to such a card: post resolve with "card", "note", "record": this id, "proof" and "choice": option id. You are authorized only if it is accepted; if it is refused, honor the outcome it names and change nothing.',
  'A [card <id>] answered: reply to such a card is consent only if it clearly accepts: add "consent": the action, or none, to a disposition. A question gets an answer and a new card if still needed.',
  'Before any change, inspect what is already done, then post outcome working with "action": plan|fix|follow-up. When that workflow has it, post done with the new card, or the pushed commit as "head". Never repeat an effect.',
].join('\n');

module.exports = { CONSENT_POLICY, applyDisposition, consentOf, entryFor, pressConsent, prepareConsentCard, restartState, typedResolve };

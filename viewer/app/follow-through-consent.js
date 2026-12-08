'use strict';

// Lead follow-through: what a lead may record about one confirmed input, the consent cards linked
// to a request, and the informational restart view. follow-through.js owns the records, their
// delivery proof and the scheduling; this module adds `offers`, `consent` and `workflow` to them.
// Everything runs under the thread lock inside the caller's save, so a throw writes nothing.
const { appError } = require('./state.js');
const { readPrView } = require('./pr-gate.js');
const followThrough = require('./follow-through.js');

const findCard = (thread, id) => (thread.cards || []).find((item) => item.id === id);
const cardOpen = (card) => Boolean(card && !card.answered && !card.retracted_at && !card.replaced);

// Bind affirmative and referential replies while an offer is open; possible consent must be clarified.
const GENERIC_YES = /^(?:(?:yes|yeah|yep|yup|y|ok|okay|sure|please|thanks|thank you|go ahead|go for it|do it|do that|do so|fix it|fix that|plan it|plan the fix|open a follow[ -]?up|open the follow[ -]?up|sounds good|looks good|lgtm|proceed|approved|agreed|lets do it|lets do that)(?: |$))+$/;
const words = (text) => String(text).replace(/^\s*\[wc:(?:assistant|project-lead)\]/, '').toLowerCase()
  .replace(/['\u2019]/g, '').replace(/[.,!;:\s]+/g, ' ').trim();

// At queue insertion, under the thread lock: remember which open offer a bare go-ahead replies to,
// so that a press which wins the race still governs it.
function associate(thread, target, entry) {
  if (entry.source !== 'user' || !followThrough.eligible(thread, target)) return;
  const card = [...(thread.cards || [])].reverse().find((item) => cardOpen(item) && entryFor(thread, item.id));
  if (!card) return;
  const said = words(entry.text);
  const { offer: { actions } } = entryFor(thread, card.id);
  const affirmative = /^(?:yes|yeah|yep|yup|y|ok|okay|sure|agreed|approved)\b/.test(said);
  const referential = /\b(?:you (?:just )?asked|that (?:one|issue|problem|fix|change)|the (?:one|issue|problem|fix|change) (?:you|we)|(?:fix|change|plan|do) (?:it|that))\b/.test(said);
  const elliptical = /^(?:please )?(?:fix|repair|change|update|implement|plan|build)(?: please)?$/.test(said);
  if (!GENERIC_YES.test(said) && !affirmative && !referential && !elliptical && !card.options.some((option) => actions[option.id] !== 'none' && words(option.label) === said)) return;
  entry.follow = { ...entry.follow, answers: card.id };
}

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
  const completion = require('./completion-merges.js').canonical(thread);
  const recorded = (completion?.prs || []).map((entry) => entry.pr_url).filter(Boolean);
  if (recorded.length) return recorded;
  const url = thread.imported?.pr_url || thread.target_pr?.url;
  return url ? [url] : [];
}

async function lookupPrs(thread) {
  return Promise.all(prUrls(thread).map(async (url) => {
    try {
      const view = await readPrView(url, 'state,headRefOid');
      if (!['OPEN', 'CLOSED', 'MERGED'].includes(view.state)) throw new Error('invalid pull request state');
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
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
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
  if (record.kind !== 'chat') throw appError(422, 'only a message the user typed in chat can answer a card this way');
  if (record.state === 'settled') throw appError(409, `that request is already ${record.outcome}`);
  followThrough.assertCurrentReceipt(thread, session.name, record, input.proof);
  if (!followThrough.verifyReceipt(thread, session.name, { id: input.record, proof: input.proof })) {
    throw appError(409, 'send the proof that came with that chat reply');
  }
  if (record.consent?.via === 'chat' && record.consent.card === card.id) throw appError(422, 'this reply already answered that card');
  const refused = record.consent?.via === 'refused' && record.consent.card === card.id;
  if ((record.consent && !refused) || record.workflow) throw appError(422, 'this reply already carries another decision');
  if (record.answers && record.answers !== card.id) throw appError(422, `that reply was sent while card ${record.answers} was the offer, not this one`);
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

// The cards that can show entry into each action. Only one posted for this exact decision counts.
const EVIDENCE = { plan: ['question', 'offer', 'approval'], 'follow-up': ['stub'], fix: ['done'] };

function evidenceCards(thread, workflow) {
  return (thread.cards || []).slice(workflow.start.cards).filter((card) => !card.retracted_at && !card.replaced
    && EVIDENCE[workflow.action].includes(card.kind) && !entryFor(thread, card.id)
    && !(card.kind === 'done' && workflow.start.prs.some((pr) => pr.head === card.head)));
}

const found = (thread, workflow) => evidenceCards(thread, workflow).filter((card) => workflow.cards?.includes(card.id));

// Cards of the right kind that no decision claims: perhaps this work, perhaps not.
function unattributed(thread, workflow) {
  const claimed = new Set((thread.follow_through || []).flatMap((item) => item.workflow?.cards || []));
  return evidenceCards(thread, workflow).filter((card) => !claimed.has(card.id));
}

// A card posted with `decision` names the working decision it carries out. Checked before the card
// has any effect; the link is kept on the record, never on the card.
function prepareWorkflowCard(thread, session, card) {
  const { record: id, proof } = card.decision;
  const record = claim(thread, session, id, proof);
  if (record.state === 'settled') throw appError(409, `that request is already ${record.outcome}`);
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
  if (!followThrough.verifyReceipt(thread, session.name, { id, proof })) throw appError(409, 'send the proof that came with that decision');
  const workflow = record.workflow;
  if (!workflow || !EVIDENCE[workflow.action].includes(card.kind)) throw appError(422, `post outcome working with the action a ${card.kind} card carries out before naming this decision`);
  const existing = found(thread, workflow);
  // A follow-up is created once. A plan takes several cards and a fix may need a newer Done.
  if (workflow.action === 'follow-up' && existing.length) throw appError(409, `already done since this decision (card ${existing[0].id}); record outcome done instead of repeating it`);
  return (stored) => { (workflow.cards ||= []).push(stored.id); };
}

async function startWorkflow(hub, thread, session, record, action, proof) {
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
  // A request that was put to the user is only authorized through the decision's own input.
  if (record.offers) throw appError(422, 'this request asked the user first; act under the input that carries their decision');
  const consent = consentOf(thread, record);
  if (record.answers && !consent) {
    const card = findCard(thread, record.answers);
    throw appError(422, cardOpen(card)
      ? `that message answers card ${record.answers}: post resolve with its record, proof and choice, and wait for it to be accepted`
      : `card is already answered: ${card ? winningOutcome(card) : 'it is gone'}. Make no change under this chat reply; ask again with a new card if needed`);
  }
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

// A head already accepted as evidence, including through a linked Done, belongs to that decision.
function headClaimed(thread, record, head) {
  return (thread.follow_through || []).some((other) => other !== record && (other.evidence?.head === head
    || (other.workflow?.cards || []).some((id) => findCard(thread, id)?.head === head)));
}

// Evidence that the recorded action was entered, from after its starting state.
async function enterWorkflow(hub, thread, record, input) {
  const workflow = record.workflow;
  if (input.card) {
    const card = found(thread, workflow).find((item) => item.id === input.card);
    if (card) {
      if (workflow.action === 'fix' && card.head && headClaimed(thread, record, card.head)) throw appError(422, 'that head already belongs to another decision');
      if (workflow.action === 'plan' && !workflow.start.slug) {
        const slug = await planSlug(hub, thread);
        if (slug && (thread.follow_through || []).some((other) => other !== record
          && (other.workflow?.plan_slug === slug || other.evidence?.slug === slug))) {
          return { card: input.card };
        }
        workflow.plan_slug = slug;
      }
      return { card: input.card };
    }
  }
  if (workflow.action === 'plan' && !workflow.start.slug) {
    const slug = await planSlug(hub, thread);
    if (slug) {
      const shared = (thread.follow_through || []).some((other) => other !== record && other.workflow?.action === 'plan'
        && ((!other.workflow.start.slug && other.state !== 'settled') || other.workflow.plan_slug === slug || other.evidence?.slug === slug));
      if (shared) throw appError(422, 'this plan may belong to another decision; use a decision-linked plan card');
      return { slug };
    }
  }
  if (workflow.action === 'fix' && input.head) {
    if (workflow.start.prs.some((pr) => pr.head === input.head)) throw appError(422, 'that commit was there before this decision');
    const shared = (thread.follow_through || []).some((other) => other !== record && other.workflow?.action === 'fix'
      && other.workflow.start.prs.some((pr) => workflow.start.prs.some((start) => start.url === pr.url && start.head === pr.head)));
    if (shared || headClaimed(thread, record, input.head)) throw appError(422, 'this head may belong to another decision; use a decision-linked Done card');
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
    if (input.action) await startWorkflow(hub, thread, session, record, input.action, input.proof);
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
      ...(record.answers ? { replies_to: record.answers } : {}),
      ...(record.workflow ? { workflow: { action: record.workflow.action, start: record.workflow.start, already_there: found(thread, record.workflow).map((card) => card.id), possibly_there: unattributed(thread, record.workflow).map((card) => card.id) } } : {}),
    };
  };
  return {
    firstTracked: Boolean(first),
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
  'Treat ambiguous possible consent as a question and clarify it before effects. An answer typed in chat to such a card: post resolve with "card", "note", "record": this id, "proof" (required) and "choice": option id. You are authorized only if it is accepted; if it is refused, honor the outcome it names and change nothing.',
  'A [card <id>] answered: reply to such a card is consent only if it clearly accepts: add "consent": the action, or none, to a disposition. A question gets an answer and a new card if still needed.',
  'Before any change, inspect what is already done, then post outcome working with "action": plan|fix|follow-up and wait for the app to accept it. Put "decision": {"record": id, "proof"} on the card that carries it out (plan: question, offer or approval; follow-up: stub; fix: done). When that workflow has it, post done with that card, or the pushed commit as "head". A card posted without "decision" is not evidence. Never repeat an effect: if one may already exist and you cannot tell, ask.',
].join('\n');

module.exports = { CONSENT_POLICY, applyDisposition, associate, consentOf, entryFor, pressConsent, prepareConsentCard, prepareWorkflowCard, restartState, typedResolve };

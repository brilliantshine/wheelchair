'use strict';

// Lead follow-through: what a lead may record about one confirmed input, the consent cards linked
// to a request, and the informational restart view. follow-through.js owns the records, their
// delivery proof and the scheduling; this module adds `offers`, `consent` and `workflow` to them.
// Everything runs under the thread lock inside the caller's save, so a throw writes nothing.
const { appError } = require('./state.js');
const { readPrView } = require('./pr-gate.js');
const followThrough = require('./follow-through.js');

const findCard = (thread, id) => (thread.cards || []).find((item) => item.id === id);

// Snapshot reply provenance under the thread lock, including closed offers: a later
// go-ahead cannot turn a declined offer into an independent request.
const words = (text) => String(text).replace(/^\s*\[wc:(?:assistant|project-lead)\]/, '').toLowerCase()
  .replace(/['\u2019]/g, '').replace(/[.,!?;:\s]+/g, ' ').trim();
function associate(thread, target, entry) {
  if (entry.source !== 'user' || !followThrough.eligible(thread, target)) return;
  const said = words(entry.text);
  const offers = (thread.cards || []).filter((card) => entryFor(thread, card.id));
  if (!offers.length) return;
  const explicit = offers.filter((card) => said.includes(card.id.toLowerCase()));
  const reply = /^(?:please )?(?:yes|yeah|yep|yup|y|ok|okay|sure|agreed|approved|go ahead|go for it|proceed|sounds good|looks good|lgtm|lets)\b/.test(said)
    || /^(?:(?:please|maybe) )?(?:fix|repair|change|update|implement|plan|build|do)(?: (?:it|that|this|those|what you (?:just )?(?:asked|offered)(?: about)?))?(?: please)?$/.test(said)
    || /^(?:(?:what|how|why|when|where) (?:would|could|will|does|is|did) |(?:would|could|will|does|is|did) )(?:it|that|this|those)\b/.test(said)
    || /\b(?:(?:the|this|that|your|first|second|other|previous|earlier|last) (?:offer|card)(?=$| (?:you|we|before|after)\b)|you (?:just )?(?:asked|offered))\b/.test(said)
    || offers.some((card) => card.options.some((option) => entryFor(thread, card.id).offer.actions[option.id] !== 'none' && words(option.label) === said));
  if (!reply && !explicit.length) return;
  const candidates = explicit.length ? explicit : offers;
  entry.follow = { ...entry.follow, offer_candidates: candidates.map((card) => card.id), ...(candidates.length === 1 ? { answers: candidates[0].id } : {}) };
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

// Authority comes from the notification tied to the exact card's accepted outcome.
function consentOf(thread, record) {
  if (record.kind !== 'card') return null;
  const review = findCard(thread, record.card_id);
  if (review?.review_stub && review._review_answer?.notification === record.input_id && review._review_answer.option === review.review_stub.option) {
    return record.consent?.card === record.card_id ? record.consent : { card: record.card_id, action: null, via: 'box' };
  }
  const outcome = record.card_id && entryFor(thread, record.card_id)?.offer.outcome;
  if (!outcome || outcome.notification !== record.input_id || !['press', 'box'].includes(outcome.via)) return null;
  if (outcome.via === 'box' && record.consent?.via === 'box' && record.consent.card === record.card_id) return record.consent;
  return { card: record.card_id, action: outcome.action, via: outcome.via };
}

// All workflow effects must come from the affirmative outcome on this exact card.
function assertWorkflowConsent(thread, record, action) {
  if (record.kind === 'chat') throw appError(422, followThrough.chatOfferInstruction(record));
  const consent = consentOf(thread, record);
  if (!consent) throw appError(409, 'that card answer does not belong to this input or has no affirmative consent');
  if (consent.action !== action) {
    throw appError(422, consent.action === null
      ? 'classify the card answer first: set consent to the action it clearly accepts, or none'
      : `the user's decision allows ${consent.action === 'none' ? 'no change' : consent.action}, not ${action}; ask again with a new card`);
  }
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

// Compare complete PR evidence independently of Done identity and member ordering.
function sameCheckCompletion(thread, done) {
  if (!done) return false;
  const completion = require('./completion-merges.js');
  const original = completion.snapshot(thread, done, thread.cards.indexOf(done));
  const current = completion.canonical(thread);
  const evidence = snapshot => JSON.stringify((snapshot?.prs || []).map(p => [p.repo || '', p.pr_url || '', p.head || '']).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  return Boolean(current && evidence(original) === evidence(current));
}

// A tracked Check notification is valid only while its original Done and PR head remain current.
async function checkAuthority(thread, record, { liveHeads = true } = {}) {
  if (!record.check_done) return false;
  const card = findCard(thread, record.card_id);
  const done = findCard(thread, record.check_done);
  if (record.kind !== 'card' || record.choice !== 'fix' || !record.input_id ||
      card?.kind !== 'check' || card.retracted_at || card.replaced || !card.answered || card.answered_action !== 'fix' ||
      !card.steps?.some((step) => step.agent === 'broken') ||
      done?.kind !== 'done' || done.head !== card.head || !sameCheckCompletion(thread, done)) {
    throw appError(422, 'this check is no longer current');
  }
  if (!liveHeads) return true;
  const snapshot = require('./completion-merges.js').canonical(thread);
  const prs = await lookupPrs(thread);
  if (prs.some((pr) => snapshot?.prs.find((saved) => saved.pr_url === pr.url)?.head !== pr.head)) throw appError(422, 'the pull request changed since this check');
  return prs;
}

function sourceCheck(thread, record) {
  const seen = new Set();
  while (record && !seen.has(record)) {
    seen.add(record);
    record = record.card_id && entryFor(thread, record.card_id)?.request;
    if (record?.check_done) return record;
  }
  return null;
}

async function checkSource(thread, record) {
  const source = sourceCheck(thread, record);
  if (source) await checkAuthority(thread, source);
}

// Called before the question card is stored. Returns the link to apply once it has an id.
async function prepareConsentCard(hub, thread, session, card) {
  const { record: id, proof, actions } = card.consent;
  const record = claim(thread, session, id, proof);
  if (record.state === 'settled') throw appError(409, 'that request is already settled');
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
  await checkSource(thread, record);
  const checkPrs = await checkAuthority(thread, record);
  if (Object.values(actions).includes('fix')) refuseInPlaceFix(checkPrs || await lookupPrs(thread));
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
  if (record.kind === 'chat') throw appError(422, followThrough.chatOfferInstruction(record));
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
  if (!followThrough.verifyReceipt(thread, session.name, { id, proof })) throw appError(409, 'send the proof that came with that decision');
  const workflow = record.workflow;
  const review = findCard(thread, record.card_id);
  if (review?.review_stub && (card.kind !== 'stub' || card.review_approval !== review.id)) throw appError(422, 'this review decision only authorizes its saved child');
  if (!workflow || !EVIDENCE[workflow.action].includes(card.kind)) throw appError(422, `post outcome working with the action a ${card.kind} card carries out before naming this decision`);
  if (!record.check_done) assertWorkflowConsent(thread, record, workflow.action);
  const finish = () => {
    const existing = found(thread, workflow);
    // A follow-up is created once. A plan takes several cards and a fix may need a newer Done.
    if (workflow.action === 'follow-up' && existing.length) throw appError(409, `already done since this decision (card ${existing[0].id}); record outcome done instead of repeating it`);
    return (stored) => { (workflow.cards ||= []).push(stored.id); };
  };
  const source = sourceCheck(thread, record);
  if (source) return checkAuthority(thread, source).then(finish);
  if (record.check_done) return checkAuthority(thread, record, { liveHeads: false }).then(finish);
  return finish();
}

async function startWorkflow(hub, thread, session, record, action, proof) {
  if (record.kind === 'chat') throw appError(422, followThrough.chatOfferInstruction(record));
  followThrough.assertCurrentReceipt(thread, session.name, record, proof);
  // A request that was put to the user is only authorized through the decision's own input.
  if (record.offers) throw appError(422, 'this request asked the user first; act under the input that carries their decision');
  await checkSource(thread, record);
  const checkPrs = await checkAuthority(thread, record);
  if (checkPrs) {
    if (action !== 'fix') throw appError(422, 'this check press authorizes only an in-place fix; ask for follow-up consent');
    refuseInPlaceFix(checkPrs);
  } else assertWorkflowConsent(thread, record, action);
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
  if (record.workflow) {
    if (record.check_done) {
      if (!input.card || !found(thread, record.workflow).some((card) => card.id === input.card)) throw appError(422, 'this check fix needs its decision-linked Done card');
    } else assertWorkflowConsent(thread, record, record.workflow.action);
    return enterWorkflow(hub, thread, record, input);
  }
  if (followThrough.chatOfferReply(record)) throw appError(422, 'chat cannot authorize an offered action');
  if (consent && consent.action !== 'none') throw appError(422, 'record outcome working with the action before the first change');
  const card = findCard(thread, input.card);
  // Workflow effects cannot settle a chat request merely by being newer than it.
  // Read-only cards such as checks remain valid evidence; an unlinked plan approval is not chat evidence.
  const effect = card && (['stub', 'done', 'offer'].includes(card.kind) || (record.kind === 'chat' && card.kind === 'approval')
    || (thread.follow_through || []).some(item => item.workflow?.cards?.includes(card.id)));
  if (card && !effect && Date.parse(card.created_at) >= Date.parse(record.at)) return { card: card.id };
  throw appError(422, 'done needs a card posted for this request; if your reply completes it, use answered');
}

async function applyDisposition(hub, thread, session, input) {
  const record = claim(thread, session, input.id, input.proof);
  if (record.state === 'settled') throw appError(409, `that request is already ${record.outcome}`);
  if (input.consent !== undefined) {
    const review = findCard(thread, record.card_id);
    const reviewAnswer = review?.review_stub && review._review_answer?.notification === record.input_id && review._review_answer.option === review.review_stub.option;
    if (reviewAnswer) {
      if (!followThrough.verifyReceipt(thread, session.name, { id: input.id, proof: input.proof })) throw appError(409, 'send the proof that came with that decision');
      if (record.consent || !['follow-up', 'none'].includes(input.consent)) throw appError(422, 'classify this review answer once as follow-up or none');
      record.consent = { card: record.card_id, option: review.review_stub.option, action: input.consent, via: 'box' };
    } else {
      const entry = record.card_id && entryFor(thread, record.card_id);
      const outcome = entry?.offer.outcome;
      if (!outcome || outcome.via !== 'box' || outcome.notification !== record.input_id || record.consent) throw appError(422, 'consent classifies only a card-box answer, once');
      if (input.consent !== 'none' && !Object.values(entry.offer.actions).includes(input.consent)) throw appError(422, 'that action was not offered on the card');
      record.consent = { card: record.card_id, action: input.consent, via: 'box' };
    }
  }
  delete record.claim;
  if (input.outcome === 'waiting') {
    const wait = input.card ? { card_id: input.card } : { session: input.agent };
    if (!followThrough.waitActive(thread, wait)) throw appError(422, 'waiting needs an open card or a working agent in this thread');
    followThrough.dispose(hub, thread, record, { outcome: 'waiting', wait });
  } else if (input.outcome === 'working') {
    if (input.action) await startWorkflow(hub, thread, session, record, input.action, input.proof);
    else if (followThrough.chatOfferReply(record)) throw appError(422, followThrough.chatOfferInstruction(record));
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
  'Regular chat cannot authorize a fix, plan or follow-up, including a separate direct request. Ask on a new consent card for that action. Chat replies cannot authorize an offered action. Direct the user to the exact card when known; otherwise ask which offer they mean. Only an accepted affirmative button or an affirmative answer in that card’s text box authorizes it.',
  'For a review_stub text-box answer, classify follow-up only for a clear unconditional acceptance of the exact displayed child; classify questions, conditions, changed target or scope, and declines as none. Use the delivered notification id and proof. Start working with action follow-up, then post the exact saved child with both review_approval and decision bound to that receipt.',
  'A [card <id>] answered: reply to such a card is consent only if it clearly accepts: add "consent": the action, or none, to a disposition. A question gets an answer and a new card if still needed.',
  'Before any change, inspect what is already done, then post outcome working with "action": plan|fix|follow-up and wait for the app to accept it. Put "decision": {"record": id, "proof"} on the card that carries it out (plan: question, offer or approval; follow-up: stub; fix: done). When that workflow has it, post done with that card, or the pushed commit as "head". A card posted without "decision" is not evidence. Never repeat an effect: if one may already exist and you cannot tell, ask.',
].join('\n');

module.exports = { sameCheckCompletion, CONSENT_POLICY, applyDisposition, associate, consentOf, entryFor, pressConsent, prepareConsentCard, prepareWorkflowCard, restartState };

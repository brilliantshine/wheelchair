'use strict';

// Lead follow-through: what a lead may record about one confirmed input, the consent cards linked
// to a request, and the informational restart view. follow-through.js owns the records, their
// delivery proof and the scheduling; this module adds `offers`, `consent` and `workflow` to them.
// Everything runs under the thread lock inside the caller's save, so a throw writes nothing.
const { appError, refusal } = require('./state.js');
const crypto = require('node:crypto');
const followThrough = require('./follow-through.js');
const rounds = require('./rounds.js');
const { encodeFollowData } = require('../../connectors/hub-common.js');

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
  if (record.round) return { card: record.round.card, action: 'round', via: 'press' };
  const review = findCard(thread, record.card_id);
  if (review?.review_stub && review._review_answer?.notification === record.input_id && review._review_answer.option === review.review_stub.option) {
    return record.consent?.card === record.card_id ? record.consent : { card: record.card_id, action: null, via: 'box' };
  }
  const outcome = record.card_id && entryFor(thread, record.card_id)?.offer.outcome;
  if (!outcome || outcome.notification !== record.input_id || !['press', 'box'].includes(outcome.via)) return null;
  if (outcome.via === 'box' && record.consent?.via === 'box' && record.consent.card === record.card_id) return record.consent;
  // A scoped offer keeps the exact option and frozen scope that the user's press chose.
  return { card: record.card_id, action: outcome.action, via: outcome.via, ...(outcome.scope_digest ? { offer: record.card_id, option: outcome.option, digest: outcome.scope_digest } : {}) };
}

// A press of an offer's option: frozen scope and its binding, or null for an offer with no scope.
const scopedEntry = (thread, record) => {
  const entry = record.card_id && entryFor(thread, record.card_id);
  return entry?.offer.scope || entry?.offer.round ? entry : null;
};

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
  // A scoped follow-up applies only under the exact option and frozen scope the decision was bound to.
  const scoped = record.card_id && entryFor(thread, record.card_id);
  const scope = action === 'follow-up' ? scoped?.offer.scope : action === 'round' ? scoped?.offer.round : null;
  if (scope && (consent.offer !== record.card_id || consent.option !== scope.option || consent.digest !== scopeDigest(scope))) {
    throw appError(422, 'this decision is not bound to the exact scope on its card; ask again with a new card');
  }
}

// The bases this command names, `{alias: branch}`. A frozen one is replaced only for a member whose
// base was just refused as missing; a start under way or done is repeated only with its own.
function roundBases(thread, record, begun, frozen, base) {
  const { parseBases } = require('./threads.js');
  const asked = Object.entries(parseBases(thread, base));
  if (begun) {
    const saved = begun === thread._round_start ? begun.bases : begun.start_bases;
    if (asked.some(([alias, branch]) => saved?.[alias] !== branch)) throw appError(422, 'that decision already began a different round scope');
    return {};
  }
  if (!frozen) return Object.fromEntries(asked);
  const fixed = parseBases(thread, frozen.base);
  if (asked.some(([alias, branch]) => fixed[alias] !== branch && !record.round_missing?.includes(alias))) throw appError(422, 'that decision approved a different round scope');
  return { ...fixed, ...Object.fromEntries(asked) };
}

function roundDecision(thread, session, input) {
  const record = claim(thread, session, input.record, input.proof);
  // The start under way, or the round this decision already began.
  const begun = thread._round_start?.id === record.id ? thread._round_start : rounds.begunBy(thread, record.id);
  const repeat = Boolean(begun);
  followThrough.assertCurrentReceipt(thread, session.name, record, input.proof);
  assertWorkflowConsent(thread, record, 'round');
  const offered = record.card_id && entryFor(thread, record.card_id)?.offer.round;
  const frozen = offered || record.round;
  if (!frozen) throw appError(422, 'that decision has no round scope');
  if (offered?.when === 'after-merge') throw appError(422, 'that round is saved and starts by itself');
  const source = offered ? 'question' : frozen.source;
  if (!repeat) require('./round-start.js').assertChosen(thread, record);
  if (source !== 'merged' && (input.title !== frozen.title || input.work !== frozen.work || (input.list ?? null) !== (frozen.list ?? null))) throw appError(422, 'that decision approved a different round scope');
  if (begun && begun !== thread._round_start && begun !== thread.round) throw appError(409, `that decision already started round ${begun.n}`);
  // A typed request has no frozen title: a repeat must name the round it already began.
  if (source === 'merged' && begun && (input.title !== begun.title || input.work !== begun.work)) throw appError(422, 'that decision already began a different round scope');
  const named = roundBases(thread, record, begun, source === 'merged' ? null : frozen, input.base);
  return { record, scope: { ...(Object.keys(named).length ? { named } : {}), title: source === 'merged' ? input.title : frozen.title, work: source === 'merged' ? input.work : frozen.work, summary: frozen.summary, list: source === 'merged' ? input.list : frozen.list, source, card: offered ? record.card_id : frozen.card }, repeat };
}

function prUrls(thread) {
  const completion = require('./completion-merges.js').canonical(thread);
  const recorded = (completion?.prs || []).map((entry) => entry.pr_url).filter(Boolean);
  if (recorded.length) return recorded;
  const url = require('./rounds.js').imported(thread)?.pr_url || thread.target_pr?.url;
  return url ? [url] : [];
}

async function lookupPrs(thread) {
  return Promise.all(prUrls(thread).map(async (url) => {
    try {
      const view = await require('./pr-gate.js').readPrView(url, 'state,headRefOid');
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
  if (prs.every((pr) => pr.state === 'MERGED')) throw appError(422, 'the pull request is merged, so this needs a round or a new thread instead of an in-place fix; ask the user again');
}

// The round a decision is about: behind each question, that of the offer it repeats or of the request
// it asked about. The choice that began a round, made on the round before's card, is about the new one.
function originRound(thread, record) {
  const seen = new Set();
  for (let request = record, card = null; ; ) {
    const begun = rounds.begunBy(thread, request?.id);
    if (begun) return begun.n;
    const next = request?.kind === 'card' && request.card_id;
    if (!next || seen.has(next)) return card && rounds.forCard(thread, card);
    seen.add(next); card = findCard(thread, next);
    const entry = entryFor(thread, next), repeated = entry?.offer.scope?.repeat_of;
    request = repeated ? { kind: 'card', card_id: repeated } : entry?.request;
  }
}

// The frozen record of the finished round a card belongs to, or null for the current round.
function finishedRoundOf(thread, card) {
  const round = rounds.ofCard(thread, card);
  return round?.ended_at ? round : null;
}

// Compare complete PR evidence independently of Done identity and member ordering. A finished
// round's Done is compared with the one that closed that round.
function sameCheckCompletion(thread, done) {
  if (!done) return false;
  const completion = require('./completion-merges.js');
  const original = completion.snapshot(thread, done, thread.cards.indexOf(done));
  const finished = finishedRoundOf(thread, done);
  const closing = finished && findCard(thread, finished.done_card);
  const current = finished ? closing && completion.snapshot(thread, closing, thread.cards.indexOf(closing)) : completion.canonical(thread);
  const evidence = snapshot => JSON.stringify((snapshot?.prs || []).map(p => [p.repo || '', p.pr_url || '', p.head || '']).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  return Boolean(current && evidence(original) === evidence(current));
}

// Find the Done card a Check card belongs to when it still matches the current completion.
function currentCheckDone(thread, card) {
  const cards = thread?.cards;
  if (!Array.isArray(cards) || !card) return null;
  const index = cards.indexOf(card);
  if (index < 0) return null;
  const done = cards.slice(0, index).findLast((item) => item.kind === 'done' && !item.retracted_at && !item.replaced
    && rounds.forCard(thread, item) === rounds.forCard(thread, card));
  if (!done || done.head !== card.head || !sameCheckCompletion(thread, done)) return null;
  return done;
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
  // A round only finishes once its pull requests merged, so its Check can never allow an in-place fix.
  const finished = finishedRoundOf(thread, done);
  if (finished) return finished.prs.map((pr) => ({ url: pr.pr_url, state: 'MERGED', head: pr.head }));
  const snapshot = require('./completion-merges.js').canonical(thread);
  const prs = await lookupPrs(thread);
  // New commits make a check stale only while a fix could still go into the pull request. Once all are
  // merged only a fix is refused (refuseInPlaceFix): a round or a new thread starts from the merge.
  if (prs.some((pr) => pr.state !== 'MERGED') && prs.some((pr) => snapshot?.prs.find((saved) => saved.pr_url === pr.url)?.head !== pr.head)) throw appError(422, 'the pull request changed since this check');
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

// ---- Scoped follow-up offers -------------------------------------------------------------------
// A new ordinary follow-up offer carries a frozen scope on its offer record (`offer.scope`, private):
//   open: { op: 'open', option, proposal, stub: { title, summary, depends_on_parent, commits, group_id, group_name }, repeat_of }
//   add:  { op: 'add', option, adds_to, add_text, target_title, repeat_of: null }
// `proposal` is the durable identity every confirmation of one proposal shares. An offer stored before
// this feature has actions but no scope and keeps its former rules. The card's own `follow_up_scope`
// is the display-only projection: { option, kind: 'open'|'add', ... }.
const stable = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])) : item));
const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const scopeDigest = (scope) => sha(stable(scope));

const groupById = (board, id) => (typeof id === 'string' && board.groups.find(group => group.id === id)) || null;

async function freezeStub(hub, thread, stub) {
  const boards = require('./boards.js');
  const group = stub.group === undefined ? null : boards.resolveGroup(await boards.getBoard(hub, { machine: thread.machine, project: thread.project }), stub.group);
  if (stub.group !== undefined && !group) throw appError(422, `no such group: ${stub.group}`);
  return { title: stub.title, summary: stub.summary, depends_on_parent: stub.depends_on_parent, commits: stub.commits || [], group_id: group?.id || null, group_name: group?.name || null };
}

// What the user reads: never the proposal identity, group ID or receipts.
function displayScope(scope, reuse, short) {
  if (scope.op === 'add') return { option: scope.option, kind: 'add', target_title: scope.target_title, summary: scope.add_text, ...(short ? { short } : {}) };
  const s = scope.stub;
  return { option: scope.option, kind: 'open', title: s.title, summary: s.summary, depends_on_parent: s.depends_on_parent, commits: s.commits, group: s.group_name, ...(reuse ? { reuse } : {}), ...(short ? { short } : {}) };
}

const shortCopy = (consequence) => String(consequence || '').split(/\r?\n/).filter(line => !/^(Title|Summary|Depends on parent|Commits|Group):/.test(line)).join('\n').trim();

// Stamp a newly accepted structured review offer: freeze its group by ID and mark its scope as saved
// by the hub, which separates it from an old record whose exact fields exist only as visible text.
async function prepareReviewCard(hub, thread, card) {
  const stub = await freezeStub(hub, thread, card.review_stub.stub);
  card._proposal = crypto.randomUUID();
  card._review_scope_saved = true;
  if (stub.group_id) card._review_group_id = stub.group_id;
  const option = card.options.find(item => item.id === card.review_stub.option);
  card.follow_up_scope = displayScope({ op: 'open', option: option.id, stub }, null, shortCopy(option.consequence));
}

// Legacy exact display: the five labelled fields shown in the option's consequence, complete,
// each once and in the canonical form the review rules produce. Returns null when anything is off.
function legacyFields(consequence) {
  const REVIEW_FIELD = /^(Title|Summary|Depends on parent|Commits|Group):/;
  const lines = String(consequence || '').split(/\r?\n/).filter(line => REVIEW_FIELD.test(line));
  if (!lines.length) return { none: true };
  const seen = {};
  for (const line of lines) {
    const label = REVIEW_FIELD.exec(line)[1];
    if (seen[label] !== undefined) return null;
    seen[label] = line.slice(label.length + 1).trimStart();
  }
  if (Object.keys(seen).length !== 5) return null;
  try {
    const title = JSON.parse(seen.Title), summary = JSON.parse(seen.Summary), commits = JSON.parse(seen.Commits), group = JSON.parse(seen.Group);
    if (typeof title !== 'string' || typeof summary !== 'string' || !['yes', 'no'].includes(seen['Depends on parent'])
      || !(commits === null || (Array.isArray(commits) && commits.every(item => typeof item === 'string'))) || !(group === null || typeof group === 'string')) return null;
    const stub = { title, summary, depends_on_parent: seen['Depends on parent'] === 'yes', ...(commits === null ? {} : { commits }), ...(group === null ? {} : { group }) };
    return require('./card.js').reviewStubDetails(stub) === lines.join('\n') ? { stub, short: shortCopy(consequence) } : null;
  } catch { return null; }
}

// The affirmative follow-up option of an old card, from its saved action or an unambiguous stored
// choice. Several candidates, or none, leave the card as it was saved.
function legacyOption(thread, card) {
  const entry = entryFor(thread, card.id);
  if (entry) {
    const ids = Object.entries(entry.offer.actions).filter(([, action]) => action === 'follow-up').map(([id]) => id);
    return ids.length === 1 ? card.options.find(option => option.id === ids[0]) || null : null;
  }
  const exact = card.options.filter(option => Object.values(require('./card.js').REVIEW_LABELS).includes(option.label) && legacyFields(option.consequence)?.stub);
  return exact.length === 1 ? exact[0] : null;
}

// The display projection of any question card: the saved one for a new card, a derived one for an
// old card. Display only: it changes no stored approval and never supplies a missing scope.
function followUpScope(thread, card) {
  if (card.kind !== 'question' || card.mockups || card.roadmap_rev !== undefined) return null;
  if (card.follow_up_scope) return card.follow_up_scope;
  const option = legacyOption(thread, card);
  if (!option || new Set(card.options.map(item => item.id)).size !== card.options.length || card.options.filter(item => item.label === option.label).length !== 1) return null;
  const fields = legacyFields(option.consequence);
  if (!fields?.stub) return null;
  const { reviewStubDetails, reviewOptionMatches } = require('./card.js');
  // A trailing canonical block separates the saved scope from the visible choice prose.
  const s = fields.stub;
  const text = option.consequence.replace(/\r\n/g, '\n').trimEnd();
  const block = reviewStubDetails(s);
  if (text !== block && !text.endsWith(`\n${block}`)) return null;
  const review = card.review_stub;
  if (review && !reviewOptionMatches(review.type, option, s)) return null;
  return { option: option.id, kind: 'open', title: s.title, summary: s.summary, depends_on_parent: s.depends_on_parent, commits: s.commits || [], group: s.group || null, ...(fields.short ? { short: fields.short } : {}), legacy: true };
}
// A read path: a card or thread that does not look like a saved question is shown as it is.
const withFollowUpScope = (thread, card) => {
  try {
    const shown = card?.kind === 'question' && Array.isArray(card.options) && Array.isArray(thread.follow_through || []) ? followUpScope(thread, card) : null;
    return shown && shown !== card.follow_up_scope ? { ...card, follow_up_scope: shown } : card;
  } catch { return card; }
};

// The proposal a card offered: its scope's identity, a review card's stamp, or (for an exact legacy
// review card) an identity derived from the card itself.
function proposalOf(thread, card) {
  const scope = entryFor(thread, card.id)?.offer.scope;
  if (scope?.op === 'open') return scope.proposal;
  if (card._proposal) return card._proposal;
  if (card.kind !== 'question' || card._review_scope_saved || entryFor(thread, card.id)) return null;
  const exact = card.review_stub
    ? require('./card.js').reviewOptionMatches(card.review_stub.type, card.options?.find(o => o.id === card.review_stub.option), card.review_stub.stub)
    : Boolean(legacyOption(thread, card));
  return exact ? `legacy-review:${card.id}` : null;
}

function savedReviewScope(thread, source) {
  const proposal = proposalOf(thread, source);
  const review = source.review_stub;
  const legacy = !review && legacyOption(thread, source);
  const fields = review ? review.stub : legacy && legacyFields(legacy.consequence)?.stub;
  if (!proposal || !fields) return null;
  const groupName = source._review_scope_saved ? source.follow_up_scope?.group : fields.group;
  return {
    op: 'open',
    proposal,
    stub: {
      title: fields.title,
      summary: fields.summary,
      depends_on_parent: fields.depends_on_parent,
      commits: fields.commits || [],
      group_id: source._review_group_id || null,
      group_name: groupName || fields.group || null,
    },
  };
}

function approvedReviewScope(thread, record, sourceId) {
  const source = findCard(thread, record?.card_id || sourceId);
  const review = source?.review_stub;
  if (!review || !source.answered || source.retracted_at || source.replaced
    || !thread.sessions.some(session => session.name === source.session && session.role === 'lead')) return null;
  const option = source.options?.find(item => item.id === review.option);
  if (!option || (!source._review_scope_saved && !require('./card.js').reviewOptionMatches(review.type, option, review.stub))) return null;
  if (source.answered_action === 'picked' && !record && source.answered_value === option.label
    && source._review_press?.notification && source._review_press.option === option.id) return savedReviewScope(thread, source);
  if (source.answered_action !== 'answered' || record?.workflow?.action !== 'follow-up') return null;
  const consent = consentOf(thread, record);
  return consent?.action === 'follow-up' && consent.option === option.id ? savedReviewScope(thread, source) : null;
}

// Reconcile the saved approval, reservation, and original stub before offering or applying a repeat.
async function repeatEvidence(hub, thread, proposal, excludeRecord = null) {
  const children = require('./follow-up-children.js');
  const reservation = await children.lookup(hub, thread, proposal);
  const matches = [];
  let unsettled = false;
  for (const offered of thread.cards.filter(item => item.kind === 'question' && proposalOf(thread, item) === proposal)) {
    const ids = offered._review_child ? [offered._review_child] : [];
    for (const record of thread.follow_through || []) {
      if (record.id === excludeRecord || record.card_id !== offered.id || record.workflow?.action !== 'follow-up') continue;
      const mine = record.workflow.cards || [];
      ids.push(...mine);
      if (!mine.length && record.state !== 'settled') unsettled = true;
    }
    for (const id of ids) {
      const card = findCard(thread, id);
      if (card?.kind === 'stub' && card.thread_id && !card.adds_to && !matches.some(item => item.id === card.id)) matches.push(card);
    }
  }
  if (matches.length > 1) return { state: 'blocked', reason: 'conflicting follow-up evidence' };
  if (reservation) {
    if (reservation.state === 'retired') return { state: 'blocked', reason: 'the approved group no longer exists' };
    if (matches.length && (matches[0].id !== reservation.card_id || matches[0].thread_id !== reservation.child_id)) return { state: 'blocked', reason: 'conflicting follow-up evidence' };
    if (!['reserved', 'placed', 'published'].includes(reservation.state) || !/^[a-f0-9]{12}$/.test(reservation.child_id || '') || typeof reservation.card_id !== 'string' || !reservation.card_id || typeof reservation.decision_id !== 'string' || !reservation.decision_id || (findCard(thread, reservation.card_id) && !matches.length)) return { state: 'blocked', reason: 'the reservation identity is missing or conflicting' };
    const child = await hub.thread(reservation.child_id).catch(() => null);
    if (child && !children.witness(child, thread.id, proposal)) return { state: 'blocked', reason: 'the child provenance does not match' };
    if (reservation.state === 'published' && child) return { state: 'published', child: child.id, card: reservation.card_id, reservation };
    const first = followThrough.find(thread, reservation.decision_id);
    const scoped = first && scopedEntry(thread, first)?.offer.scope;
    const original = scoped || approvedReviewScope(thread, first, reservation.decision_id);
    const unavailable = { state: 'blocked', reason: 'the original decision evidence is unavailable or conflicting' };
    if (original?.op !== 'open' || original.proposal !== proposal || original.stub.group_id !== reservation.group_id) return unavailable;
    if (scoped) {
      if (first.workflow?.action !== 'follow-up') return unavailable;
      try { assertWorkflowConsent(thread, first, 'follow-up'); } catch { return unavailable; }
    }
    if (reservation.state === 'placed' && !child) return { state: 'blocked', reason: 'the placed child is missing' };
    const placement = await children.placement(hub, thread, reservation);
    if (!placement) return { state: 'blocked', reason: 'the approved destination or placement is missing or conflicting' };
    return { state: 'recoverable', child: reservation.child_id, card: reservation.card_id, reservation, original };
  }
  if (matches.length) {
    const card = matches[0], child = await hub.thread(card.thread_id).catch(() => null);
    if (!child || child.parent !== thread.id || child._proposal) return { state: 'blocked', reason: 'the original child cannot be verified' };
    return { state: 'published', child: child.id, card: card.id };
  }
  if (unsettled) return { state: 'blocked', reason: 'an earlier decision started the follow-up without recording its result' };
  return { state: 'none' };
}

// A reserved child becomes an addition target once publication is durable.
const unpublishedChild = async (hub, thread) => !require('./follow-up-children.js').visible(await require('./follow-up-children.js').snapshot(hub), thread);

async function repeatScope(hub, thread, f) {
  const source = thread.cards.find(item => item.id === f.repeat && item.kind === 'question');
  if (!source) throw appError(422, 'repeat needs the id of an earlier question card in this thread');
  const prior = entryFor(thread, source.id)?.offer.scope;
  let scope;
  if (prior?.op === 'open') scope = structuredClone(prior);
  else if (prior?.op === 'add') throw appError(422, 'an addition has no proposal to repeat; offer the addition again with follow_up.add');
  else {
    scope = savedReviewScope(thread, source);
    if (!scope) throw appError(422, 'repeat needs an earlier question that saved a verifiable follow-up scope; offer fresh scope with follow_up.open');
  }
  const evidence = await repeatEvidence(hub, thread, scope.proposal);
  if (evidence.state === 'blocked') throw appError(422, `repeat blocked: ${evidence.reason}`);
  let reuse = 'conditional';
  if (evidence.state === 'published') reuse = 'existing';
  else if (scope.stub.group_name && !scope.stub.group_id) throw appError(422, 'repeat needs fresh scope: the original group identity was not saved; offer it with follow_up.open');
  else if (scope.stub.group_id) {
    const boards = require('./boards.js');
    if (!groupById(await boards.getBoard(hub, { machine: thread.machine, project: thread.project }), scope.stub.group_id)) throw appError(422, 'repeat blocked: the approved group no longer exists; offer fresh scope');
  }
  return { scope: { ...scope, repeat_of: source.id }, reuse };
}

// Resolve the chosen input and freeze it before the card is stored. The display is not authority.
async function freezeOffer(hub, thread, card) {
  const f = card.follow_up;
  if (!f) return null;
  let scope, reuse = null;
  if (f.open) scope = { op: 'open', option: f.option, proposal: crypto.randomUUID(), stub: await freezeStub(hub, thread, f.open), repeat_of: null };
  else if (f.add) {
    let target;
    try { target = await hub.thread(f.add.adds_to); } catch (error) { if (error.status === 404) throw appError(422, 'no such stub'); throw error; }
    const peers = require('./peers.js');
    if (!target.stub || target.project !== thread.project || !(await peers.sameMachine(hub, await hub.machines(), thread.machine, target.machine))) throw appError(422, 'no such stub');
    if (!peers.candidateStub(hub, target) || target.package_of || (target.sessions || []).length || await unpublishedChild(hub, target)) throw appError(422, 'that stub is unavailable or has started; post your own offer to open a follow-up');
    scope = { op: 'add', option: f.option, adds_to: target.id, add_text: f.add.summary, target_title: peers.threadName(target), repeat_of: null };
  } else ({ scope, reuse } = await repeatScope(hub, thread, f));
  scope.option = f.option;
  const option = card.options.find(item => item.id === f.option);
  card.follow_up_scope = displayScope(scope, reuse, shortCopy(option.consequence));
  delete card.follow_up;
  return scope;
}

// A stub posted for a scoped decision is exactly the approved one, checked before any effect.
function assertScopedStub(scope, stub) {
  const other = stub.done_row || stub.build_handoff || stub.review_approval;
  if (other) throw appError(422, 'this decision approved only its saved follow-up');
  if (scope.op === 'add') {
    if (stub.adds_to !== scope.adds_to || stub.summary !== scope.add_text) throw appError(422, 'this decision approved adding exactly its saved text to its saved stub; ask again with a new card for anything else');
    return;
  }
  const s = scope.stub;
  const group = stub.group === undefined ? null : stub.group.trim().toLowerCase();
  const sameGroup = s.group_name === null ? group === null : group !== null && (group === s.group_name.toLowerCase() || (s.group_id && group === s.group_id.toLowerCase()));
  if (stub.adds_to !== undefined || stub.duplicate !== undefined || stub.title !== s.title || stub.summary !== s.summary || stub.depends_on_parent !== s.depends_on_parent
    || stable(stub.commits || []) !== stable(s.commits) || !sameGroup) {
    throw appError(422, 'this decision approved a different follow-up: post exactly the saved title, summary, dependency, commits and group, or ask again with a new card');
  }
}

// The private record delivered with a typed answer to a scoped card: the frozen payload as data.
// The trailer line is one escaped line, so saved text can never end or fake the trailer.
function scopedAnswerContext(thread, record) {
  const entry = record.kind === 'card' && !record.consent ? scopedEntry(thread, record) : null;
  const outcome = entry?.offer.outcome;
  if (!outcome || outcome.via !== 'box' || outcome.notification !== record.input_id) return '';
  const scopes = [entry.offer.scope, entry.offer.round].filter(Boolean);
  const contexts = scopes.map(scope => {
    const option = (thread.cards.find(item => item.id === record.card_id)?.options || []).find(item => item.id === scope.option);
    const payload = scope === entry.offer.round
      ? { operation: 'round', when: scope.when, title: scope.title, work: scope.work, summary: scope.summary, ...(scope.list === undefined ? {} : { list: scope.list }), ...(scope.base ? { base: scope.base } : {}) }
      : scope.op === 'add'
        ? { operation: 'add', adds_to: scope.adds_to, target_title: scope.target_title, text: scope.add_text }
        : { operation: 'open', title: scope.stub.title, summary: scope.stub.summary, depends_on_parent: scope.stub.depends_on_parent, commits: scope.stub.commits, group: scope.stub.group_name };
    return { option: scope.option, label: option?.label ?? null, ...payload };
  });
  record.scope_context = { offer: record.card_id, digests: Object.fromEntries(scopes.map(scope => [scope.option, scopeDigest(scope)])), answer: sha(outcome.value), proof: record.proof };
  return `Scoped answer context (JSON data): ${encodeFollowData(contexts.length === 1 ? { offer: record.card_id, ...contexts[0] } : { offer: record.card_id, scopes: contexts })}\n`
    + 'Classify as the offered action only if the answer unconditionally accepts exactly its payload; a condition, a different scope or target, a question or a decline is none.';
}

// A pressed choice that only saves a next round did all of its work in the press.
function savedByPress(thread, record) {
  const outcome = record.card_id && entryFor(thread, record.card_id)?.offer.outcome;
  return outcome?.next_card && outcome.notification === record.input_id ? { card: outcome.next_card } : null;
}

// Instructions are carried with the decision, including when a lead is replaced.
function roundInstructions(thread, record) {
  const decision = consentOf(thread, record);
  if (decision?.action !== 'round') return '';
  if (thread.round?.decision === record.id) return 'This round has started; continue it and do not start it again.';
  const offered = record.card_id && entryFor(thread, record.card_id)?.offer.round;
  const scope = offered || record.round;
  if (!scope) return '';
  if (offered?.when === 'after-merge') return 'This round is saved and starts by itself; run nothing. The app has recorded this request as done, so post no disposition for it.';
  if (!require('./round-start.js').chosen(thread, record)) return 'A newer choice replaced this one, or its round has ended. Start nothing, and record it as stopped.';
  const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'";
  const prefix = `wc.js round start --record ${quote(record.id)} --proof ${quote(record.proof)}`;
  if (scope.source === 'merged') return `${prefix} --title <title> --work <work> or wheelchair_round with the same fields. Choose title and work; post the choice question first if the request is clearly unrelated or too unclear to scope. Run no other command beside it.`;
  const title = String(scope.title).replace(/[\r\n]+/g, ' ');
  const bases = (scope.base || []).map(base => ` --base ${quote(base)}`).join('');
  const command = `${prefix} --title ${quote(title)} --work ${quote(scope.work)}${scope.list ? ` --list ${quote(scope.list)}` : ''}${bases}`;
  return `${command} or wheelchair_round with the same fields. Run no other command beside it.\nRound scope (JSON data): ${encodeFollowData({ title: scope.title, work: scope.work, ...(scope.base ? { base: scope.base } : {}) })}`;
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
  if (card.round) await require('./round-start.js').assertOffer(hub, thread, card.round.when);
  if (card.round) require('./round-start.js').assertList(thread, card.round.list);
  if (card.round?.base) {
    require('./threads.js').parseBases(thread, card.round.base);
    // The card shows the base with its round option, on every page and in every copy of the text.
    const option = card.options.find(item => item.id === card.round.option);
    option.consequence = `${option.consequence} Starts from ${card.round.base.map(base => `\`${base}\``).join(', ')}.`;
  }
  // Validated and frozen before anything is stored; a refusal here writes nothing.
  const scope = await freezeOffer(hub, thread, card);
  return (stored) => {
    (record.offers ||= {})[stored.id] = { actions: { ...actions }, outcome: null, ...(scope ? { scope } : {}), ...(card.round ? { round: structuredClone(card.round) } : {}) };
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
  let action = null, binding = {};
  if (input.action === 'picked') {
    const option = card.options.find((item) => item.label === input.value);
    if (!option) throw appError(400, 'that is not one of the card options');
    action = entry.offer.actions[option.id];
    // The press chose this option under this frozen scope; both are checked again before applying it.
    const scope = action === 'follow-up' ? entry.offer.scope : action === 'round' ? entry.offer.round : null;
    if (scope) {
      if (option.id !== scope.option) throw appError(409, 'that option is not the scoped action');
      binding = { option: option.id, scope_digest: scopeDigest(scope) };
    } else if (action === 'round') throw appError(409, 'that option is not the scoped action');
  }
  const scope = action === 'round' ? entry.offer.round : null;
  const roundStart = require('./round-start.js');
  // Checked before the card is marked answered: a refused press leaves it open.
  if (scope) roundStart.assertOpen(thread, card, scope.list);
  return (message) => {
    entry.offer.outcome = { via: input.action === 'picked' ? 'press' : 'box', value: input.value, action, ...binding, notification: message.id, at: message.at };
    release(entry.request, card.id);
    // The request asked about no longer counts by itself, whatever the answer is.
    roundStart.syncChoices(thread);
    if (scope?.when === 'after-merge') entry.offer.outcome.next_card = roundStart.saveNext(thread, scope, message.at).id;
    else if (scope) roundStart.choose(thread, message, scope);
  };
}

async function planSlug(hub, thread) {
  return thread.slug || await require('./views.js').discoverSlug(thread, hub).catch(() => null);
}

// The cards that can show entry into each action. Only one posted for this exact decision counts.
const EVIDENCE = { plan: ['question', 'offer', 'approval'], 'follow-up': ['stub'], fix: ['done'] };

function roundWorkflow(thread, record) {
  if (!record.workflow && thread.round?.decision === record.id) {
    const boundary = rounds.boundaryIndex(thread);
    if (boundary >= 0) record.workflow = { action: 'round', work: thread.round.work, start: { at: thread.round.started_at, cards: boundary + 1, prs: [], done_card: null, slug: null } };
  }
  return record.workflow;
}

function evidenceKinds(workflow) { return EVIDENCE[workflow.action === 'round' ? workflow.work : workflow.action] || []; }

function evidenceCards(thread, workflow) {
  return (thread.cards || []).slice(workflow.start.cards).filter((card) => !card.retracted_at && !card.replaced
    && evidenceKinds(workflow).includes(card.kind) && !entryFor(thread, card.id)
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
  const workflow = roundWorkflow(thread, record);
  const review = findCard(thread, record.card_id);
  if (review?.review_stub && (card.kind !== 'stub' || card.review_approval !== review.id)) throw appError(422, 'this review decision only authorizes its saved child');
  if (!workflow || !evidenceKinds(workflow).includes(card.kind)) throw appError(422, `post outcome working with the action a ${card.kind} card carries out before naming this decision`);
  if (!record.check_done) assertWorkflowConsent(thread, record, workflow.action);
  const scoped = workflow.action === 'follow-up' && scopedEntry(thread, record);
  if (scoped) assertScopedStub(scoped.offer.scope, card);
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
    const repeat = workflow.repeat_link;
    const scoped = scopedEntry(thread, record);
    if (workflow.action === 'follow-up' && repeat && repeat.card === input.card && repeat.proof === input.proof && scoped && repeat.digest === scopeDigest(scoped.offer.scope) && followThrough.verifyReceipt(thread, record.lead, { id: record.id, proof: input.proof }) === record) return { card: repeat.card };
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
  roundWorkflow(thread, record);
  if (record.workflow) {
    if (record.workflow.action === 'round' && (!input.card || !found(thread, record.workflow).some(card => card.id === input.card))) throw (input.consent === undefined ? refusal : appError)(422, 'this round needs its decision-linked card');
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
      const scope = input.consent === 'follow-up' ? entry.offer.scope : input.consent === 'round' ? entry.offer.round : null;
      if (input.consent === 'round' && !scope) throw appError(422, 'a round needs its saved scope');
      // Accepting it in words follows the button's rule.
      if (input.consent === 'round') {
        require('./round-start.js').assertOpen(thread, findCard(thread, record.card_id), scope.list);
        require('./round-start.js').assertNewest(thread, scope, outcome.at);
      }
      if (scope) {
        // Only the exact receipt of the lead that was given this answer and its saved scope can classify it.
        const context = record.scope_context;
        if (!followThrough.verifyReceipt(thread, session.name, { id: input.id, proof: input.proof })
          || context?.offer !== record.card_id || (context.digests?.[scope.option] ?? (context.option === scope.option ? context.digest : null)) !== scopeDigest(scope)
          || context.answer !== sha(outcome.value) || context.proof !== input.proof) {
          throw appError(422, 'a scoped follow-up needs the answer context delivered with this receipt; send the proof that came with that decision or ask again with a new card');
        }
      }
      record.consent = { card: record.card_id, action: input.consent, via: 'box', ...(scope ? { offer: record.card_id, option: scope.option, digest: scopeDigest(scope) } : {}) };
    }
  }
  delete record.claim;
  const accepted = input.consent === 'round' && entryFor(thread, record.card_id).offer.round;
  const sent = accepted && entryFor(thread, record.card_id).offer.outcome.at;
  if (accepted?.when === 'now') require('./round-start.js').choose(thread, { id: record.input_id, at: sent }, accepted);
  if (accepted?.when === 'after-merge') {
    // Accepting it in words does what the press does: the round is saved and the request is complete.
    record.evidence = { card: require('./round-start.js').saveNext(thread, accepted, sent).id };
    followThrough.dispose(hub, thread, record, { outcome: 'done' });
    return;
  }
  if (input.outcome === 'waiting') {
    const wait = input.card ? { card_id: input.card } : { session: input.agent };
    if (!followThrough.waitActive(thread, wait)) throw appError(422, 'waiting needs an open card or a working agent in this thread');
    followThrough.dispose(hub, thread, record, { outcome: 'waiting', wait });
  } else if (input.outcome === 'working') {
    if (input.action === 'round') throw appError(422, 'run wc.js round start (or wheelchair_round) with this decision');
    if (input.action) await startWorkflow(hub, thread, session, record, input.action, input.proof);
    else if (followThrough.chatOfferReply(record)) throw appError(422, followThrough.chatOfferInstruction(record));
    record.waits = [];
    followThrough.confirm(hub, thread, record);
  } else if (input.outcome === 'done') {
    record.evidence = await completed(hub, thread, record, input);
    followThrough.dispose(hub, thread, record, { outcome: 'done' });
  } else followThrough.dispose(hub, thread, record, { outcome: input.outcome, reply: input.reply });
  // A round decision that was accepted or stopped takes or frees the saved list it names.
  require('./round-start.js').syncChoices(thread);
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
  'A round option uses action round and the question carries round: {option, when, title, work, summary, list?, base?}. Carry it out with wc.js round start --record ID --proof PROOF --title TITLE --work fix|plan [--list CARD] [--base BRANCH] (or wheelchair_round), using a saved title and work exactly, instead of working.',
  'A follow-up option needs its exact scope on the same card or the app refuses the card: add \"follow_up\": {\"option\": that option id, plus exactly one of \"open\": {title, summary, depends_on_parent, commits?, group?} to open a new thread, \"repeat\": an earlier question id in this thread to confirm the same proposal again, or \"add\": {adds_to, summary} to add exact text to an unopened stub}. Keep the option copy short; the app saves and shows the full brief. Changed scope needs a new card. A typed answer to such a card arrives with a Scoped answer context (JSON data) line holding the exact payload: classify follow-up only if the answer unconditionally accepts exactly that payload, otherwise none. The app refuses a scoped follow-up classification that does not use the receipt delivered with that context.',
  'Regular chat cannot authorize a fix, plan or follow-up, including a separate direct request. Ask on a new consent card for that action. Chat replies cannot authorize an offered action. Direct the user to the exact card when known; otherwise ask which offer they mean. Only an accepted affirmative button or an affirmative answer in that card’s text box authorizes it.',
  'For a review_stub text-box answer, classify follow-up only for a clear unconditional acceptance of the exact displayed child; classify questions, conditions, changed target or scope, and declines as none. Use the delivered notification id and proof. Start working with action follow-up, then post the exact saved child with both review_approval and decision bound to that receipt.',
  'A [card <id>] answered: reply to such a card is consent only if it clearly accepts: add "consent": the action, or none, to a disposition. A question gets an answer and a new card if still needed.',
  'Before any change, inspect what is already done, then post outcome working with "action": plan|fix|follow-up and wait for the app to accept it. Put "decision": {"record": id, "proof"} on the card that carries it out (plan: question, offer or approval; follow-up: stub; fix: done). When that workflow has it, post done with that card, or the pushed commit as "head". A card posted without "decision" is not evidence. Never repeat an effect: if one may already exist and you cannot tell, ask.',
].join('\n');

module.exports = { originRound, savedByPress, roundInstructions, prUrls, roundDecision, assertWorkflowConsent, assertScopedStub, followUpScope, freezeOffer, legacyFields, prepareReviewCard, proposalOf, repeatEvidence, scopeDigest, scopedAnswerContext, withFollowUpScope, sameCheckCompletion, currentCheckDone, CONSENT_POLICY, applyDisposition, associate, consentOf, entryFor, pressConsent, prepareConsentCard, prepareWorkflowCard, restartState };

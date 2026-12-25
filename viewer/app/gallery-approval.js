'use strict';

// Exact mockup approval: a question card carries a frozen ordered snapshot of existing
// published member cards, and a lead-only transition promotes that snapshot to current
// once there is explicit saved evidence of approval.

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const rounds = require('./rounds.js');

const isLive = (t, session) => !!session && session.role === 'lead' && session.live && t.sessions.findLast(s => s.role === 'lead' && s.live) === session;
const fresh = c => c && !c.retracted_at && !c.replaced;
const open = c => fresh(c) && !c.answered && !c.mockups?.read_only;
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// The version that introduced the exact card id, even when later versions reuse it.
function introducingVersion(t, id) {
  return (t.gallery?.versions || []).find(v => v.members.includes(id))?.id ?? null;
}

// The request as the lead made it, normalized so a retry can be compared with it.
function requestOf(card) {
  const m = card.mockups;
  // The selection and every displayed part of the proposal: a retry that changes any of them is a different request.
  return { ...(m.version !== undefined ? { version: m.version } : { members: [...m.members] }), approve: m.approve, swap: m.swap ?? null,
    fits: card.fits, question: card.question, why: card.why, leaning: card.leaning, options: card.options.map(o => [o.id, o.label, o.consequence]) };
}

// Called from card admission before the card is stored. Returns {replay} for a repeat
// of the same retry key, otherwise freezes the snapshot onto card.mockups.
function admit(t, card, session) {
  const fail = (status, reason) => { throw appError(status, reason); };
  if (!isLive(t, session)) fail(409, 'the current lead must present the mockup approval');
  const input = card.mockups, request = requestOf(card);
  if (!card.options.some(o => o.id === input.approve)) fail(422, 'approve must name an option');
  if (input.swap !== undefined && (input.swap === input.approve || !card.options.some(o => o.id === input.swap))) fail(422, 'swap must name a different option');
  const existing = t.cards.find(c => c.kind === 'question' && c.mockups?.retry_key === input.key);
  if (existing) {
    if (JSON.stringify(existing.mockups.request) !== JSON.stringify(request)) fail(409, 'this retry key was used for a different mockup selection');
    const members = existing.mockups.members.map(m => m.id);
    const files = existing.mockups.files ?? filesOf(t, { members });
    return { replay: { id: existing.id, kind: 'question', group_id: existing.mockups.group_id, version_id: existing.mockups.version_id, members, files, replay: true } };
  }
  const gallery = t.gallery;
  if (!gallery?.versions?.length) fail(422, 'there is no saved mockup version; publish or recover one first');
  if (rounds.currentCards(t).some(c => c.kind === 'question' && c.mockups && open(c))) fail(409, 'retire the open mockup approval before presenting another');
  let ids, versionId = null;
  if (input.version !== undefined) {
    const version = gallery.versions.find(v => v.id === input.version);
    if (!version) fail(422, 'unknown mockup version');
    if (gallery.current !== version.id) fail(409, 'that version is no longer the current mockup set');
    ids = [...version.members]; versionId = version.id;
  } else {
    ids = input.members;
    if (new Set(ids).size !== ids.length) fail(422, 'duplicate mockup in selection');
    const published = new Set(gallery.versions.flatMap(v => v.members));
    for (const id of ids) if (!published.has(id)) fail(422, 'selection names a card that is not a published mockup member');
  }
  const gone = new Set(t.cards.filter(c => c.retracted_at).map(c => c.id));
  const byId = new Map(t.cards.map(c => [c.id, c]));
  for (const id of ids) if (!byId.has(id) || gone.has(id) || !['artifact', 'diagram'].includes(byId.get(id).kind)) fail(422, 'selection names a missing or withdrawn mockup');
  card.mockups = {
    group_id: `ga-${crypto.randomUUID()}`, retry_key: input.key, mode: versionId ? 'version' : 'members', version_id: versionId,
    current_at: gallery.current || null, approve: input.approve, swap: input.swap ?? null,
    members: ids.map(id => ({ id, version_id: introducingVersion(t, id) })), proposed_at: new Date().toISOString(), request,
  };
  card.mockups.files = filesOf(t, { members: ids });
  return null;
}

// Ordered exact files of a version, so the lead can write the Decision and Spec without a second lookup.
// Only the safe public fields: card id, plan-relative path, title and dimensions (never any import proof).
function filesOf(t, version) {
  const byId = new Map((t.cards || []).map(c => [c.id, c]));
  return version.members.map(id => {
    const c = byId.get(id), file = c && ['artifact', 'diagram'].includes(c.kind) && c.plan ? `docs/plans/${c.plan}/${c.kind === 'artifact' ? 'artifacts' : 'graphs'}/${c.kind === 'artifact' ? c.artifact : c.graph}.html` : null;
    return { id, path: file, title: c?.title ?? null, width: c?.width ?? null, height: c?.height ?? null };
  });
}
function receiptOf(t, a, version, replay, promoted) {
  return { question_id: a.question_id, group_id: a.group_id, version_id: a.version_id, members: [...version.members], files: filesOf(t, version), replay, promoted };
}

// Lead-only: make a recorded, already-agreed version current again (from the sanitized recorded agreement and the
// validated version membership only; never through an imported question or any question action) as the baseline of a reopened
// design, by version id. It never answers, reuses or promotes any (possibly imported) question.
function restoreBaseline(t, payload) {
  const fail = (status, reason) => { throw appError(status, reason); };
  const gallery = t.gallery;
  const id = payload.version_id;
  if (typeof id !== 'string' || !id) fail(422, 'version_id is required: name the recorded agreed version');
  if (payload.group_id !== undefined && (typeof payload.group_id !== 'string' || !payload.group_id)) fail(422, 'invalid group id');
  const version = gallery?.versions?.find(v => v.id === id);
  if (!version) fail(422, 'unknown mockup version');
  const agreed = Object.values(gallery.agreements || {}).filter(a => a.version_id === version.id);
  if (!agreed.length) fail(422, 'that version has no recorded agreement');
  const matches = payload.group_id === undefined ? agreed : agreed.filter(a => a.group_id === payload.group_id);
  if (!matches.length) fail(422, 'that agreement does not belong to that version');
  const byId = new Map(t.cards.map(c => [c.id, c]));
  for (const m of version.members) {
    const c = byId.get(m);
    if (!c || c.retracted_at || !['artifact', 'diagram'].includes(c.kind) || c.format !== 'mockup') fail(409, 'an agreed screen is missing or withdrawn; the baseline cannot be restored');
  }
  const restored = gallery.current !== version.id;
  gallery.current = version.id; gallery.warning = null;
  const a = matches[0];
  return { version_id: version.id, group_id: matches.length === 1 ? a.group_id : null, members: [...version.members], files: filesOf(t, version), replay: !restored, restored };
}

// The lead-only transitions: `agree` promotes the exact snapshot; `restore-agreed`
// makes a recorded agreed set current again for a reopened revision (no reply).
async function transition(hub, t, payload, ctx, userMessages) {
  const fail = (status, reason) => { throw appError(status, reason); };
  if (payload.op === 'restore-baseline') return restoreBaseline(t, payload);
  const q = t.cards.find(c => c.id === payload.question_id && c.kind === 'question' && c.mockups);
  if (!q) fail(422, 'no mockup approval question with that id');
  const gallery = t.gallery ||= { versions: [], current: null, publications: {}, recoveries: {}, warning: null };
  const agreements = gallery.agreements ||= {};
  if (q.mockups.read_only) fail(409, 'an imported approval is read-only');
  const known = agreements[q.id];
  if (payload.op === 'restore-agreed') {
    if (!known) fail(422, 'that approval has no recorded agreement');
    const version = gallery.versions.find(v => v.id === known.version_id);
    const restored = gallery.current !== version.id;
    gallery.current = version.id; gallery.warning = null;
    return { ...receiptOf(t, known, version, !restored, false), restored };
  }
  if (known) return receiptOf(t, known, gallery.versions.find(v => v.id === known.version_id), true, false);
  if (q.retracted_at || rounds.forCard(t, q) !== rounds.number(t)) fail(409, 'that approval question was withdrawn');
  if (q.replaced) fail(409, 'that approval question was superseded');
  // An accepted newer local proposal permanently supersedes this unpromoted snapshot for every kind of
  // evidence (press, typed or chat), even if an old Approve press already closed this question or the
  // newer proposal is later withdrawn; current never rolls back through it.
  if (t.cards.slice(t.cards.indexOf(q) + 1).some(c => rounds.forCard(t, c) === rounds.forCard(t, q) && c.kind === 'question' && c.mockups && !c.mockups.read_only)) fail(409, 'a newer mockup approval supersedes this question');
  const decision = payload.decision;
  if (typeof decision !== 'string' || !decision.trim() || decision.length > 200 || /[\r\n]/.test(decision)) fail(422, 'decision is required: name the recorded design decision on one line');
  const label = id => q.options.find(o => o.id === id)?.label;
  let evidence;
  if (payload.message_id !== undefined) {
    const id = payload.message_id;
    if (typeof id !== 'string' || !id) fail(422, 'invalid chat message id');
    const typed = id === `card:${q.id}`;
    const answered = q.answered && !q.resolved_at;
    if (typed) {
      if (!(answered && q.answered_action === 'answered')) fail(422, 'that question has no typed answer');
      evidence = { type: 'typed', message_id: id };
    } else {
      const rows = ctx.userIds ? new Map([...ctx.userIds].map(x => [x, null])) : await userMessages(hub, t);
      if (!rows.has(id)) fail(422, 'chat message id names no user message in this thread');
      // Ordinary chat agreement must come after this exact proposal and after any Swap answer on it.
      const floor = [q.mockups.proposed_at, q.answered_action === 'picked' && q.mockups.swap && q.answered_value === label(q.mockups.swap) ? q.answered_at : null].filter(Boolean).sort().at(-1);
      const at = rows.get(id);
      if (at && floor && at < floor) fail(409, 'that chat message predates this approval; ask the user again');
      if (answered && q.answered_action === 'picked' && q.answered_value === label(q.mockups.approve)) evidence = { type: 'press', message_id: null };
      else if (answered && !(q.answered_action === 'picked' && q.mockups.swap && q.answered_value === label(q.mockups.swap))) fail(422, 'that question was answered another way; present a new approval');
      else evidence = { type: 'chat', message_id: id };
    }
  } else if (q.answered && !q.resolved_at && q.answered_action === 'picked' && q.answered_value === label(q.mockups.approve)) evidence = { type: 'press', message_id: null };
  else fail(422, 'no explicit approval evidence: the question has no Approve press; pass the chat message that agrees');
  const byId = new Map(t.cards.map(c => [c.id, c]));
  const ids = q.mockups.members.map(m => m.id);
  for (const id of ids) if (!byId.has(id) || byId.get(id).retracted_at) fail(409, 'a proposed screen was withdrawn');
  const now = new Date().toISOString();
  const current = gallery.versions.find(v => v.id === gallery.current) || null;
  let version = current && sameList(current.members, ids) ? current : null;
  if (!version) {
    version = { id: `gv-${crypto.randomUUID()}`, label: 'Agreed mockups', origin: 'agreement', question_id: q.id, members: ids, created_at: now, prev_version_id: current?.id || null };
    gallery.versions.push(version);
  }
  if (open(q) && evidence.type === 'chat') require('./cards.js').resolveCard(q, 'lead', 'Approved in chat');
  const promoted = gallery.current !== version.id;
  gallery.current = version.id; gallery.warning = null;
  agreements[q.id] = { question_id: q.id, group_id: q.mockups.group_id, version_id: version.id, decision, evidence, at: now, promoted };
  return receiptOf(t, agreements[q.id], version, false, promoted);
}

// The one public projection of a question card's frozen snapshot. Lifecycle stays on the card
// itself (answered / retracted_at / replaced); read_only is set by import and never pressable.
function publicApproval(card) {
  const m = card?.mockups;
  if (card?.kind !== 'question' || !m) return null;
  const sources = Object.fromEntries(m.members.map(x => [x.id, x.version_id]));
  return { id: m.group_id, key: `approval:${m.group_id}`, question_id: card.id, version_id: m.version_id || null, members: m.members.map(x => x.id), sources, approve: m.approve, swap: m.swap || null, proposed_at: m.proposed_at, read_only: m.read_only === true };
}

module.exports = { admit, transition, publicApproval };

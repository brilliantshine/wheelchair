'use strict';

const number = thread => thread.round?.n || 1;
const earlier = thread => thread.rounds || [];
const boundaryIndex = thread => thread.round ? (thread.cards || []).findIndex(c => c.id === thread.round.card) : -1;
const currentCards = thread => (thread.cards || []).slice(Math.max(0, boundaryIndex(thread)));
// Import facts belong to the round the import landed in; records from before rounds have no number.
const imported = thread => thread.imported && number(thread) === (thread.imported.round ?? 1) ? thread.imported : null;

function current(thread) {
  const round = thread.round || {};
  return { n: number(thread), title: round.title || thread.title, started_at: round.started_at || thread.created_at,
    slug: thread.slug, branch: thread.branch, target_pr: thread.target_pr, last_status: thread.last_status,
    local_run_id: thread.local_run_id, ended_at: null };
}
function forSlug(thread, slug) {
  if (typeof slug !== 'string' || !slug.trim()) return null;
  const now = current(thread);
  if (now.slug === slug) return now;
  return [...earlier(thread)].reverse().find(r => r.slug === slug) || null;
}
// The current round's plan among the plan directories its branch added: the only one left once those
// of finished rounds are set aside, or null.
function ownSlug(thread, names) {
  const own = names.filter(name => name && !earlier(thread).some(round => round.slug === name));
  return own.length === 1 ? own[0] : null;
}
function at(thread, time) {
  const stamp = typeof time === 'number' ? time : typeof time === 'string' && time ? Date.parse(time) : NaN;
  if (!Number.isFinite(stamp)) return null;
  const all = [...earlier(thread), current(thread)];
  for (let i = all.length - 1; i > 0; i--) {
    if (stamp >= Date.parse(all[i].started_at)) return all[i];
  }
  return all[0];
}
const numbered = (thread, n) => (n === number(thread) ? current(thread) : earlier(thread).find(round => round.n === n));
// The parent's round a follow-up builds on. One saved before rounds existed uses the round at its creation.
function builtOn(parent, child) {
  const round = child.parent_round != null ? numbered(parent, child.parent_round) : at(parent, child.created_at);
  return round || current(parent);
}
function currentSessions(thread) {
  return (thread.sessions || []).filter(s => s.role !== 'lead' && (!thread.round || at(thread, s.created_at)?.n === number(thread)));
}
function cardsOf(thread, n) {
  const cards = thread.cards || [];
  return cards.filter(card => forCard(thread, card) === n);
}
// Card order, not timestamps, defines membership across round boundaries. The pages' copy of a card counts as that card.
function forCard(thread, card) {
  const cards = thread.cards || [];
  let index = cards.indexOf(card);
  if (index < 0 && card?.id) index = cards.findIndex(c => c.id === card.id);
  if (index < 0) return null;
  let n = 1;
  for (const round of [...earlier(thread), thread.round].filter(Boolean)) {
    if (round.n === 1) continue;
    const boundary = cards.findIndex(c => c.id === (round.first_card || round.card));
    if (boundary >= 0 && index >= boundary) n = round.n;
  }
  return n;
}
function presentBases(thread) {
  if (thread.multi_repo?.repos) return Object.fromEntries(thread.multi_repo.repos.filter(repo => repo.default_branch).map(repo => [repo.alias, repo.default_branch]));
  return thread.default_branch ? { primary: thread.default_branch } : {};
}
function basesOf(thread, round) { return round?.bases ?? presentBases(thread); }
function keepBases(thread) {
  for (const round of earlier(thread)) if (round.bases == null) round.bases = presentBases(thread);
}
function freeze(thread, { title, done_card, prs, tips, ended_at }) {
  const now = current(thread);
  return { n: now.n, title, started_at: now.started_at, ended_at,
    first_card: thread.round?.card || thread.cards?.[0]?.id || null,
    slug: now.slug, branch: now.branch, tips, done_card, prs, bases: presentBases(thread),
    ...(now.target_pr ? { target_pr: now.target_pr } : {}), last_status: now.last_status,
    local_run_id: now.local_run_id, gallery_current: thread.gallery?.current || null };
}
function labels(thread) {
  const n = number(thread);
  const facts = thread[require('./polling.js').POLLING_FACTS];
  const done = facts ? facts.done : Boolean(require('./completion-merges.js').canonical(thread));
  return { ...(n > 1 ? { round: { n, title: thread.round?.title ?? null } } : {}),
    ...(n > 1 || done ? { round_number: n } : {}) };
}
// The record of the round a card belongs to: frozen (with ended_at) once that round is finished.
const ofCard = (thread, card) => numbered(thread, forCard(thread, card));
// The round a decision began.
const begunBy = (thread, id) => (id && [thread.round, ...earlier(thread)].find(round => round?.decision === id)) || null;
// The same round as ofCard's, named for the page.
function nameOf(thread, card) {
  const record = ofCard(thread, card);
  return { round_number: forCard(thread, card), round_title: record?.title ?? null };
}
// What a finished round shipped, for the line under the next round's divider.
function shipped(thread, n) {
  const round = earlier(thread).find(item => item.n === n);
  if (!round) return null;
  const done = (thread.cards || []).find(card => card.id === round.done_card);
  return { n, title: round.title ?? null, prs: (round.prs || []).map(({ repo, pr_url }) => ({ ...(repo ? { repo } : {}), pr_url })),
    ...(done ? { done: { title: done.title, can_do: done.can_do || [], ...(done.note ? { note: done.note } : {}) } } : {}) };
}
module.exports = { basesOf, keepBases, ownSlug, ofCard, begunBy, nameOf, shipped, labels, number, boundaryIndex, currentCards, currentSessions, imported, earlier, cardsOf, forCard, forSlug, at, builtOn, freeze };

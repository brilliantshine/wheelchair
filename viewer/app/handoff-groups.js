'use strict';

// Mockup replies and approvals in a handoff file (version 5): a strict projection of the
// gallery storage in gallery.js / gallery-approval.js.
//
//   thread.gallery.versions[]    gain origin/prev_version_id/baseline/delta/reply_id/question_id
//   thread.gallery.replies[]     {id, version_id, result_id, accepted_at, seq, kind, caption, reply_to, notes}
//   thread.gallery.agreements{}  {[questionId]: {question_id, group_id, version_id, decision, evidence, at, promoted}} (only ids, version, time exported)
//   approvals                    question cards carrying card.mockups (no thread.gallery.approvals)
//
// File shape: gallery.groups = {replies, agreements, approvals}. Group members are card ids that
// travel in gallery.members, so the existing mockup file resolver authenticates them. Private
// replay and proof data (result_id, retry key, request, publication_meta, decision text, evidence,
// message ids, approve/swap actions, promoted) is never exported. Restored approvals are read-only question cards.
const { appError } = require('./state.js');

const LIMITS = { replies: 200, approvals: 200, agreements: 200, members: 50, id: 200, caption: 140, note: 200, notes: 50, reply_to: 200, decision: 200, question: 20000, label: 200, options: 20, key: 128 };
const KINDS = ['initial', 'revision', 'removal', 'reorder', 'mixed'];
const BASELINES = ['known', 'initial', 'unavailable'];
const ORIGINS = ['publication', 'recovery', 'agreement'];
const STATES = ['pending', 'answered', 'withdrawn', 'replaced'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v, required, optional = []) => object(v) && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const iso = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v));
const line = (v, max) => typeof v === 'string' && !!v.trim() && v.length <= max && !/[\r\n\v\f\u0085\u2028\u2029]/.test(v);
const sid = v => typeof v === 'string' && v.length > 0 && v.length <= LIMITS.id;
const nullable = (v, ok) => v === null || ok(v);
const idList = (v, known, { min = 0 } = {}) => Array.isArray(v) && v.length >= min && v.length <= LIMITS.members && new Set(v).size === v.length && v.every(id => known.has(id));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const empty = () => ({ replies: [], agreements: [], approvals: [] });
const isEmpty = g => !g || (!g.replies?.length && !g.agreements?.length && !g.approvals?.length);
const VERSION_EXTRAS = ['prev_version_id', 'baseline', 'delta', 'reply_id', 'question_id', 'provisional'];
const hasExtras = v => VERSION_EXTRAS.some(k => Object.hasOwn(v, k));

// A version's provenance fields; ids must name carried members/versions.
function validateVersion(v, members, versions) {
  if (Object.hasOwn(v, 'origin') && !ORIGINS.includes(v.origin)) return false;
  if (Object.hasOwn(v, 'prev_version_id') && !(v.prev_version_id === null || versions.has(v.prev_version_id) && v.prev_version_id !== v.id)) return false;
  if (Object.hasOwn(v, 'baseline') && !BASELINES.includes(v.baseline)) return false;
  if (Object.hasOwn(v, 'reply_id') && !(v.reply_id === null || sid(v.reply_id))) return false;
  if (Object.hasOwn(v, 'question_id') && !sid(v.question_id)) return false;
  if (Object.hasOwn(v, 'provisional') && !(v.provisional === true && v.origin === 'recovery')) return false;
  if (Object.hasOwn(v, 'delta')) {
    const d = v.delta;
    if (!exactKeys(d, ['added', 'removed', 'reordered', 'order']) || typeof d.reordered !== 'boolean'
      || !idList(d.added, members) || !idList(d.removed, members) || !same(d.order, v.members)
      || d.added.some(id => !v.members.includes(id)) || d.removed.some(id => v.members.includes(id))) return false;
  }
  return true;
}

// ctx: { members: Set<cardId>, versions: Map<versionId, version> }
function validate(groups, ctx) {
  if (!exactKeys(groups, ['replies', 'agreements', 'approvals']) || !['replies', 'agreements', 'approvals'].every(k => Array.isArray(groups[k]))) return 'invalid mockup groups';
  if (groups.replies.length > LIMITS.replies || groups.approvals.length > LIMITS.approvals || groups.agreements.length > LIMITS.agreements) return 'too many mockup groups';
  for (const v of ctx.versions.values()) if (!validateVersion(v, ctx.members, ctx.versions)) return 'invalid gallery version';
  const ids = new Set(), seqs = new Set();
  for (const r of groups.replies) {
    const v = ctx.versions.get(r.version_id);
    if (!exactKeys(r, ['id', 'version_id', 'accepted_at', 'seq', 'kind', 'caption', 'reply_to', 'notes']) || !sid(r.id) || ids.has(r.id) || !v || v.reply_id !== r.id
      || !iso(r.accepted_at) || !Number.isInteger(r.seq) || r.seq < 1 || seqs.has(r.seq) || !KINDS.includes(r.kind)
      || !nullable(r.caption, c => line(c, LIMITS.caption)) || !nullable(r.reply_to, t => line(t, LIMITS.reply_to))) return 'invalid mockup reply';
    ids.add(r.id); seqs.add(r.seq);
    const entries = object(r.notes) ? Object.entries(r.notes) : null;
    if (!entries || entries.length > LIMITS.notes || !entries.every(([k, t]) => v.delta?.added.includes(k) && line(t, LIMITS.note))) return 'invalid mockup reply notes';
  }
  for (const v of ctx.versions.values()) if (v.reply_id && !groups.replies.some(r => r.id === v.reply_id)) return 'invalid gallery version';
  const questions = new Set(), agreed = new Set();
  for (const a of groups.approvals) {
    if (!exactKeys(a, ['id', 'group_id', 'question', 'options', 'mode', 'version_id', 'members', 'proposed_at', 'state', 'settled_version_id', 'answered_value', 'at'])
      || !sid(a.id) || questions.has(a.id) || !sid(a.group_id) || ids.has(a.group_id) || typeof a.question !== 'string' || !a.question.trim() || a.question.length > LIMITS.question
      || !Array.isArray(a.options) || a.options.length < 1 || a.options.length > LIMITS.options
      || !a.options.every(o => exactKeys(o, ['id', 'label']) && sid(o.id) && line(o.label, LIMITS.label)) || new Set(a.options.map(o => o.id)).size !== a.options.length
      || !['version', 'members'].includes(a.mode) || !(a.version_id === null || ctx.versions.has(a.version_id)) || (a.mode === 'version') !== (a.version_id !== null)
      || !iso(a.proposed_at) || !STATES.includes(a.state) || !nullable(a.settled_version_id, x => ctx.versions.has(x)) || !nullable(a.answered_value, x => a.options.some(o => o.label === x)) || !nullable(a.at, iso)) return 'invalid mockup approval';
    questions.add(a.id); ids.add(a.group_id);
    if (!Array.isArray(a.members) || !a.members.length || a.members.length > LIMITS.members || new Set(a.members.map(m => m?.id)).size !== a.members.length
      || !a.members.every(m => exactKeys(m, ['id', 'version_id']) && ctx.members.has(m.id) && nullable(m.version_id, x => ctx.versions.get(x)?.members.includes(m.id)))) return 'invalid mockup approval members';
    if (a.version_id !== null && !same(a.members.map(m => m.id), ctx.versions.get(a.version_id).members)) return 'invalid mockup approval members';
  }
  for (const g of groups.agreements) {
    if (!exactKeys(g, ['question_id', 'group_id', 'version_id', 'at']) || !questions.has(g.question_id) || agreed.has(g.question_id)
      || groups.approvals.find(a => a.id === g.question_id).group_id !== g.group_id || !ctx.versions.has(g.version_id) || !iso(g.at)) return 'invalid mockup agreement';
    // The agreed version is exactly the proposal: the same screens in the same order, and the question's settled version.
    const q = groups.approvals.find(a => a.id === g.question_id);
    if (!same(ctx.versions.get(g.version_id).members, q.members.map(m => m.id)) || q.settled_version_id !== g.version_id) return 'invalid mockup agreement';
    agreed.add(g.question_id);
  }
  for (const a of groups.approvals) if (a.settled_version_id !== null && !agreed.has(a.id)) return 'invalid mockup agreement';
  return null;
}

// ---- storage readers ----
const galleryOf = t => t?.gallery || {};
const replyRecords = t => Array.isArray(galleryOf(t).replies) ? galleryOf(t).replies : [];
const approvalCards = t => (t?.cards || []).filter(c => c.kind === 'question' && c.mockups && object(c.mockups));
const cardState = c => c.mockups.read_only ? c.mockups.original_state : c.retracted_at ? 'withdrawn' : c.replaced ? 'replaced' : c.answered ? 'answered' : 'pending';
const cardAt = c => c.retracted_at || c.answered_at || c.resolved_at || null;

function versionFields(v) {
  const out = {};
  for (const k of ['origin', ...VERSION_EXTRAS]) if (v[k] !== undefined) out[k] = structuredClone(v[k]);
  return out;
}
function collect(thread) {
  const g = galleryOf(thread);
  const replies = replyRecords(thread).map(r => ({ id: r.id, version_id: r.version_id, accepted_at: r.accepted_at, seq: r.seq, kind: r.kind, caption: r.caption ?? null, reply_to: r.reply_to ?? null, notes: structuredClone(r.notes || {}) }))
    .sort((a, b) => a.accepted_at < b.accepted_at ? -1 : a.accepted_at > b.accepted_at ? 1 : a.seq - b.seq);
  const cards = approvalCards(thread);
  const approvals = cards.map(c => {
    const m = c.mockups, state = cardState(c), read = m.read_only;
    // A member's source is the version that introduced it, whatever later version also holds it.
    const intro = id => (g.versions || []).find(v => v.members.includes(id))?.id ?? null;
    return { id: c.id, group_id: m.group_id, question: c.question || '', options: (c.options || []).map(o => ({ id: o.id, label: o.label })), mode: m.mode, version_id: m.version_id ?? null,
      members: m.members.map(x => ({ id: x.id, version_id: intro(x.id) })), proposed_at: m.proposed_at, state,
      settled_version_id: g.agreements?.[c.id]?.version_id ?? (m.read_only ? (m.settled_version_id ?? null) : null),
      // Only a picked option's own label is public; a typed answer is never copied.
      answered_value: state === 'answered' && (c.options || []).some(o => o.label === c.answered_value) ? c.answered_value : null, at: read ? (m.original_at ?? null) : cardAt(c) };
  }).sort((a, b) => a.proposed_at < b.proposed_at ? -1 : a.proposed_at > b.proposed_at ? 1 : 0);
  const known = new Set(approvals.map(a => a.id));
  const agreements = Object.values(g.agreements || {}).filter(a => known.has(a.question_id)).map(a => ({ question_id: a.question_id, group_id: a.group_id, version_id: a.version_id, at: a.at }));
  const out = { replies, agreements, approvals };
  return isEmpty(out) ? null : out;
}
function memberIds(groups) { return new Set((groups?.approvals || []).flatMap(a => a.members.map(m => m.id))); }
function upgrades(versions) { return versions.some(v => hasExtras(v) || v.origin === 'agreement'); }

// Keep a reply target only when a carried user history entry bears exactly that public id.
function trimTargets(groups, history) {
  if (!groups) return groups;
  const carried = new Set(history.filter(e => e.who === 'user' && typeof e.id === 'string').map(e => e.id));
  for (const r of groups.replies) if (r.reply_to !== null && !carried.has(r.reply_to)) r.reply_to = null;
  return groups;
}

// ---- pre-claim conflict check ----
const conflict = () => appError(409, 'handoff mockup groups conflict with this thread');
function check(thread, file) {
  const incoming = file?.groups;
  if (!incoming) return;
  const g = galleryOf(thread), localVersions = new Map((g.versions || []).map(v => [v.id, v]));
  const inVersions = new Map((file.versions || []).map(v => [v.id, v]));
  for (const [id, v] of inVersions) {
    const have = localVersions.get(id);
    if (have && VERSION_EXTRAS.some(k => have[k] !== undefined && v[k] !== undefined && !same(have[k], v[k]))) throw conflict();
  }
  const addedOf = (versions, id) => versions.get(id)?.delta?.added ?? null;
  const mine = replyRecords(thread);
  const cards = approvalCards(thread);
  const groupIds = new Set([...mine.map(r => r.id), ...cards.map(c => c.mockups.group_id)]);
  for (const r of incoming.replies) {
    const have = mine.find(x => x.id === r.id);
    if (have && (have.version_id !== r.version_id || have.kind !== r.kind || have.accepted_at !== r.accepted_at || !same(have.caption, r.caption) || (have.reply_to && r.reply_to && have.reply_to !== r.reply_to) || !same(have.notes || {}, r.notes)
      || !same(addedOf(localVersions, have.version_id), addedOf(inVersions, r.version_id)))) throw conflict();
    if (!have && (groupIds.has(r.id) || cards.some(c => c.id === r.id))) throw conflict();
  }
  for (const a of incoming.approvals) {
    const byQuestion = cards.find(c => c.id === a.id), byGroup = cards.find(c => c.mockups.group_id === a.group_id);
    for (const c of new Set([byQuestion, byGroup].filter(Boolean))) {
      if (c.id !== a.id || c.mockups.group_id !== a.group_id || !same(c.mockups.members.map(m => m.id), a.members.map(m => m.id)) || !same(c.mockups.version_id ?? null, a.version_id)) throw conflict();
    }
    if (byQuestion?.mockups.imported && a.settled_version_id && byQuestion.mockups.settled_version_id && a.settled_version_id !== byQuestion.mockups.settled_version_id) throw conflict();
    if (!byQuestion && (mine.some(r => r.id === a.group_id || r.id === a.id) || (thread.cards || []).some(c => c.id === a.id))) throw conflict();
  }
  for (const a of incoming.agreements) {
    const have = g.agreements?.[a.question_id];
    if (have && (have.version_id !== a.version_id || have.group_id !== a.group_id)) throw conflict();
  }
}

// ---- the one merge ----
function restoredCard(a) {
  const base = { id: a.id, kind: 'question', question: a.question, options: a.options.map(o => ({ ...o })), created_at: a.proposed_at, at: a.proposed_at, session: null, system: false };
  const mockups = { group_id: a.group_id, mode: a.mode, version_id: a.version_id, current_at: null, approve: null, swap: null, members: a.members.map(m => ({ ...m })), proposed_at: a.proposed_at, read_only: true, imported: true, settled_version_id: a.settled_version_id, original_state: a.state, original_at: a.at };
  const card = { ...base, mockups, answered: true, answered_at: a.at || a.proposed_at };
  if (a.state === 'answered') Object.assign(card, { answered_action: 'imported', answered_value: a.answered_value });
  else if (a.state === 'withdrawn') Object.assign(card, { retracted_at: a.at || a.proposed_at, retracted_by: 'import', retracted_note: 'Imported' });
  else if (a.state === 'replaced') Object.assign(card, { replaced: true });
  else Object.assign(card, { resolved_at: a.proposed_at, resolved_note: 'Imported from a handoff; this choice was still open' });
  return card;
}
function apply(thread, incoming) {
  if (!incoming || isEmpty(incoming)) return;
  const g = thread.gallery ||= { versions: [], current: null, publications: {}, recoveries: {}, warning: null };
  const known = new Set(replyRecords(thread).map(r => r.id));
  const added = incoming.replies.filter(r => !known.has(r.id)).sort((a, b) => a.accepted_at < b.accepted_at ? -1 : a.accepted_at > b.accepted_at ? 1 : a.seq - b.seq)
    .map(r => ({ ...structuredClone(r), result_id: null, imported: true }));
  // Another replica may have used the same sequence number for a different reply: renumber the
  // imported ones after every local one, keeping their own order.
  const used = new Set(replyRecords(thread).map(r => r.seq));
  if (added.some(r => used.has(r.seq))) {
    let next = Math.max(g.seq || 0, 0, ...used);
    for (const r of added) r.seq = ++next;
  }
  g.replies = [...replyRecords(thread), ...added];
  g.seq = Math.max(g.seq || 0, ...g.replies.map(r => r.seq || 0));
  g.agreements ||= {};
  for (const a of incoming.agreements) if (!g.agreements[a.question_id]) g.agreements[a.question_id] = { question_id: a.question_id, group_id: a.group_id, version_id: a.version_id, at: a.at, read_only: true, imported: true };
  thread.cards ||= [];
  for (const a of incoming.approvals) {
    const index = thread.cards.findIndex(c => c.id === a.id);
    if (index === -1) thread.cards.push(restoredCard(a));
    else if (thread.cards[index].mockups?.imported && greater(rank(a), rank(importedView(thread.cards[index])))) thread.cards[index] = restoredCard(a);
  }
}
// How far an approval has settled: a closed state beats open, then a settled version, then the later time.
const importedView = c => ({ state: c.mockups.original_state, settled_version_id: c.mockups.settled_version_id ?? null, at: c.mockups.original_at ?? null });
const rank = a => [a.state === 'pending' ? 0 : 1, a.settled_version_id ? 1 : 0, a.at || ''];
const greater = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

// Question cards whose approval this thread holds and the incoming file matches: Advance keeps them.
function trustedCardIds(thread, incoming) {
  const ids = new Set();
  for (const c of approvalCards(thread)) {
    const a = (incoming?.approvals || []).find(x => x.id === c.id);
    if (a && a.group_id === c.mockups.group_id && same(a.members.map(m => m.id), c.mockups.members.map(m => m.id))) ids.add(c.id);
  }
  return ids;
}

module.exports = { LIMITS, empty, isEmpty, validate, validateVersion, collect, memberIds, upgrades, versionFields, trimTargets, check, apply, trustedCardIds };

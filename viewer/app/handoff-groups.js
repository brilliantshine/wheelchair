'use strict';

// Mockup reply and approval groups in a handoff file (version 5).
//
// The file section is gallery.groups = { replies: [...], approvals: [...] }. A group names its
// members only by id; the member records themselves travel in gallery.members, so the
// existing mockup file resolver authenticates every imported member the same way it
// authenticates a legacy one. This module owns the file shape, its validation, export
// collection, the pre-claim conflict check and the one idempotent merge. It reads and writes
// the provisional storage `thread.gallery.replies` / `thread.gallery.approvals`; see
// /tmp/wc-eddd9bc09298-mockup-replies/T4-seam.md for the shapes the gallery storage must match.
const { appError } = require('./state.js');

const LIMITS = { replies: 200, approvals: 200, members: 50, id: 100, caption: 300, note: 500, names: 50, name: 200, value: 2000, label: 100 };
const CHANGES = ['initial', 'added', 'removed', 'reordered', 'mixed'];
const STATES = ['open', 'answered', 'withdrawn', 'replaced'];
const GROUP_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v, required, optional = []) => object(v) && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const iso = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v));
const text = (v, max, { line = false } = {}) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !(line && /[\r\n]/.test(v));
const gid = v => typeof v === 'string' && v.length <= LIMITS.id && GROUP_ID.test(v);
const cardId = v => typeof v === 'string' && v.length > 0 && v.length <= LIMITS.id;
const memberList = (v, known) => Array.isArray(v) && v.length > 0 && v.length <= LIMITS.members && new Set(v).size === v.length && v.every(id => known.has(id));

const empty = () => ({ replies: [], approvals: [] });
const isEmpty = g => !g || (!g.replies?.length && !g.approvals?.length);

// ctx: { members: Set<string>, versions: Map<versionId, string[]> }
function validate(groups, ctx) {
  if (!exactKeys(groups, ['replies', 'approvals']) || !Array.isArray(groups.replies) || !Array.isArray(groups.approvals)) return 'invalid mockup groups';
  if (groups.replies.length > LIMITS.replies || groups.approvals.length > LIMITS.approvals) return 'too many mockup groups';
  const seen = new Set(), questions = new Set();
  for (const r of groups.replies) {
    if (!exactKeys(r, ['id', 'version_id', 'at', 'members'], ['caption', 'notes', 'reply_to', 'change', 'removed_names'])
      || !gid(r.id) || seen.has(r.id) || !iso(r.at) || !ctx.versions.has(r.version_id) || !memberList(r.members, ctx.members)) return 'invalid mockup reply';
    seen.add(r.id);
    const inVersion = new Set(ctx.versions.get(r.version_id));
    if (!r.members.every(id => inVersion.has(id))) return 'invalid mockup reply members';
    if (Object.hasOwn(r, 'caption') && !text(r.caption, LIMITS.caption, { line: true })) return 'invalid mockup reply caption';
    if (Object.hasOwn(r, 'change') && !CHANGES.includes(r.change)) return 'invalid mockup reply change';
    if (Object.hasOwn(r, 'notes')) {
      const entries = object(r.notes) ? Object.entries(r.notes) : null;
      if (!entries || !entries.length || !entries.every(([id, note]) => r.members.includes(id) && text(note, LIMITS.note))) return 'invalid mockup reply notes';
    }
    if (Object.hasOwn(r, 'reply_to') && !(exactKeys(r.reply_to, ['id', 'at']) && cardId(r.reply_to.id) && iso(r.reply_to.at))) return 'invalid mockup reply target';
    if (Object.hasOwn(r, 'removed_names') && !(Array.isArray(r.removed_names) && r.removed_names.length > 0 && r.removed_names.length <= LIMITS.names && r.removed_names.every(n => text(n, LIMITS.name, { line: true })))) return 'invalid mockup reply names';
  }
  for (const a of groups.approvals) {
    if (!exactKeys(a, ['id', 'question_id', 'version_id', 'at', 'members', 'sources', 'settlement', 'read_only'])
      || !gid(a.id) || seen.has(a.id) || !(a.question_id === null || cardId(a.question_id)) || !(a.question_id === null || !questions.has(a.question_id))
      || !(a.version_id === null || ctx.versions.has(a.version_id)) || !iso(a.at) || !memberList(a.members, ctx.members) || a.read_only !== true) return 'invalid mockup approval';
    seen.add(a.id); if (a.question_id !== null) questions.add(a.question_id);
    if (!object(a.sources) || Object.keys(a.sources).length !== a.members.length || !a.members.every(id => exactKeys(a.sources[id], ['version_id', 'label'])
      && ctx.versions.get(a.sources[id].version_id)?.includes(id) && (a.sources[id].label === null || text(a.sources[id].label, LIMITS.label, { line: true })))) return 'invalid mockup approval sources';
    if (a.version_id !== null && !a.members.every(id => ctx.versions.get(a.version_id).includes(id))) return 'invalid mockup approval members';
    const s = a.settlement;
    if (!exactKeys(s, ['state', 'value', 'at']) || !STATES.includes(s.state) || !(s.value === null || text(s.value, LIMITS.value)) || !(s.at === null || iso(s.at))) return 'invalid mockup approval settlement';
  }
  return null;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stored = thread => ({ replies: Array.isArray(thread?.gallery?.replies) ? thread.gallery.replies : [], approvals: Array.isArray(thread?.gallery?.approvals) ? thread.gallery.approvals : [] });

function settlement(thread, approval) {
  if (approval.imported && approval.settlement) return structuredClone(approval.settlement);
  const card = (thread.cards || []).find(c => c.id === approval.question_id && c.kind === 'question');
  if (!card) return approval.settlement ? structuredClone(approval.settlement) : { state: 'open', value: null, at: null };
  if (card.retracted_at) return { state: 'withdrawn', value: null, at: card.retracted_at };
  if (card.replaced) return { state: 'replaced', value: null, at: card.replaced_at || null };
  if (card.answered) return { state: 'answered', value: [card.answered_value, card.resolved_note, card.answered_action].find(v => typeof v === 'string' && v.trim() && v.length <= LIMITS.value) || null, at: card.answered_at || card.resolved_at || null };
  return { state: 'open', value: null, at: null };
}

// The groups this thread carries. Imported groups keep their place; the sort is stable on time.
function collect(thread) {
  const { replies, approvals } = stored(thread);
  const byAt = (a, b) => String(a.at).localeCompare(String(b.at));
  const out = {
    replies: replies.map(r => { const { imported, ...rest } = r; return structuredClone(rest); }).sort(byAt),
    approvals: approvals.map(a => { const { imported, ...rest } = a; return { ...structuredClone(rest), settlement: settlement(thread, a), read_only: true }; }).sort(byAt),
  };
  return isEmpty(out) ? null : out;
}
// Every gallery member id the groups reference, so the export always carries those cards.
function memberIds(groups) { return new Set([...(groups?.replies || []), ...(groups?.approvals || [])].flatMap(g => g.members)); }

// After the history is trimmed, keep a reply link only when exactly one carried user entry has its time.
function trimTargets(groups, history) {
  if (!groups) return groups;
  for (const reply of groups.replies) {
    if (!reply.reply_to) continue;
    const matches = history.filter(e => e.who === 'user' && ['message', 'press'].includes(e.kind) && e.at === reply.reply_to.at);
    if (matches.length !== 1) delete reply.reply_to;
  }
  return groups;
}

function ids(groups) { return [...(groups?.replies || []), ...(groups?.approvals || [])]; }
// Before the branch claim: a group id may denote only one set of members, across both kinds.
function check(thread, incoming) {
  if (!incoming) return;
  const local = stored(thread), mine = [...local.replies.map(g => ({ ...g, kind: 'reply' })), ...local.approvals.map(g => ({ ...g, kind: 'approval' }))];
  const theirs = [...(incoming.replies || []).map(g => ({ ...g, kind: 'reply' })), ...(incoming.approvals || []).map(g => ({ ...g, kind: 'approval' }))];
  for (const g of theirs) {
    const have = mine.find(x => x.id === g.id);
    if (have && (have.kind !== g.kind || !same(have.members, g.members) || (g.kind === 'reply' && have.version_id !== g.version_id)
      || (g.kind === 'approval' && (have.question_id ?? null) !== g.question_id))) throw appError(409, 'handoff mockup groups conflict with this thread');
    const sameQuestion = g.kind === 'approval' && g.question_id !== null && mine.find(x => x.kind === 'approval' && x.question_id === g.question_id && x.id !== g.id);
    if (sameQuestion) throw appError(409, 'handoff mockup groups conflict with this thread');
  }
}

// The one merge. It adds what the thread lacks, marks it imported, and keeps what is already here;
// running it again with the same file changes nothing.
function apply(thread, incoming) {
  if (!incoming || isEmpty(incoming)) return;
  const gallery = thread.gallery ||= { versions: [], current: null, publications: {}, recoveries: {}, warning: null };
  const merge = (key, list) => {
    const have = Array.isArray(gallery[key]) ? gallery[key] : [];
    const known = new Set(have.map(g => g.id));
    const added = list.filter(g => !known.has(g.id)).map(g => ({ ...structuredClone(g), imported: true }));
    gallery[key] = [...have, ...added].map((g, i) => [g, i]).sort(([a, i], [b, j]) => String(a.at).localeCompare(String(b.at)) || i - j).map(([g]) => g);
  };
  merge('replies', incoming.replies || []);
  merge('approvals', incoming.approvals || []);
}

// Ids of question cards whose approval group this thread holds or is receiving: Advance keeps them.
function trustedCardIds(thread, incoming) {
  const local = stored(thread).approvals.map(a => a.question_id).filter(Boolean);
  const have = new Set((thread.cards || []).filter(c => c.kind === 'question').map(c => c.id));
  const coming = (incoming?.approvals || []).map(a => a.question_id).filter(q => q && have.has(q));
  return new Set([...local, ...coming]);
}

module.exports = { LIMITS, empty, isEmpty, validate, collect, memberIds, trimTargets, check, apply, trustedCardIds, ids };

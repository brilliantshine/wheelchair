'use strict';

// Public chat projection of published design replies and exact planning approvals.
//
// Input is T1's public gallery view (gallery.js `view`): `replies[]` {id, key, version_id, accepted_at,
// seq, kind, caption, byline, reply_to, notes, added, removed[{id,title}], reordered, order} and, on a
// question card, the public `mockup_approval` from gallery-approval.js `publicApproval`. Result IDs,
// retry keys and approval evidence never appear in either, and the page only ever sees what is built here.
const { createHash } = require('node:crypto');

// The browser's change names for T1's reply kinds.
const CHANGE = { initial: 'initial', revision: 'added', removal: 'removed', reorder: 'reordered', mixed: 'mixed' };
const strings = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry) : []);

// The ID a user message has in `wc.js session history` (history.js uses this same function), so a
// reply target is one public ID for validation and navigation.
function publicMessageId(item) {
  const session = item.session || item.to;
  return item.id || item.queue_id || item.submit_id
    || `m:${createHash('sha1').update(`${session}|${item.at}|${item.type}|${item.text}`).digest('hex').slice(0, 16)}`;
}

const approvalOf = (card) => {
  const value = card?.kind === 'question' ? card.mockup_approval : null;
  return value && typeof value === 'object' && typeof value.id === 'string' && value.id ? value : null;
};
const approvalKey = (approval) => approval.key || `approval:${approval.id}`;

// A reply can target a user message from before an import cutoff. T4 carries exactly those messages in
// `thread.imported.history` with their public history ID. When no surviving timeline row has that ID, the
// carried entry becomes one deterministic historical row (`history:<id>`), shaped like a user message.
function historicalRows(thread, gallery, humanRows) {
  const wanted = new Set((gallery?.replies || []).map((reply) => reply?.reply_to).filter((id) => typeof id === 'string' && id));
  if (!wanted.size) return [];
  const live = new Set(humanRows.filter(({ item }) => item.type === 'human' && !item.card).map(({ item }) => publicMessageId(item)));
  const out = new Map();
  for (const entry of Array.isArray(thread.imported?.history) ? thread.imported.history : []) {
    if (entry?.who !== 'user' || typeof entry.id !== 'string' || !wanted.has(entry.id) || live.has(entry.id) || out.has(entry.id)) continue;
    if (typeof entry.text !== 'string' || !Number.isFinite(Date.parse(entry.at))) continue;
    out.set(entry.id, { key: `history:${entry.id}`, item: { type: 'human', id: entry.id, text: entry.text, at: entry.at, imported: true } });
  }
  return [...out.values()];
}

// `humanRows` are keyed user-message rows; a reply target resolves to a public chat row key here,
// before any page is sliced, so it still works when that row is off-page.
function replyRows(gallery, humanRows, historical = []) {
  const rowOfMessage = new Map();
  for (const { key, item } of [...humanRows, ...historical]) {
    if (item.type !== 'human' || item.card) continue;
    const id = publicMessageId(item);
    if (!rowOfMessage.has(id)) rowOfMessage.set(id, key);
  }
  const seen = new Set();
  return (Array.isArray(gallery?.replies) ? gallery.replies : [])
    .filter((reply) => reply && typeof reply.id === 'string' && reply.id && typeof reply.version_id === 'string'
      && Number.isFinite(Date.parse(reply.accepted_at)) && !seen.has(reply.id) && seen.add(reply.id))
    .map((reply, order) => {
      const members = [...new Set(strings(reply.added))];
      const notes = {};
      if (reply.notes && typeof reply.notes === 'object') {
        for (const id of members) if (typeof reply.notes[id] === 'string' && reply.notes[id]) notes[id] = reply.notes[id];
      }
      const target = typeof reply.reply_to === 'string' ? rowOfMessage.get(reply.reply_to) : undefined;
      const change = CHANGE[reply.kind];
      const removed = change === 'removed' ? (Array.isArray(reply.removed) ? reply.removed : []).map((entry) => entry?.title).filter((title) => typeof title === 'string' && title) : [];
      const order_ids = change === 'reordered' || change === 'mixed' ? strings(reply.order) : [];
      const mockup_reply = {
        id: reply.id, version_id: reply.version_id, members,
        ...(typeof reply.caption === 'string' && reply.caption ? { caption: reply.caption } : {}),
        ...(typeof reply.byline === 'string' && reply.byline ? { byline: reply.byline } : {}),
        ...(Object.keys(notes).length ? { notes } : {}),
        ...(target ? { reply_to: target } : {}),
        ...(change ? { change } : {}),
        ...(removed.length ? { removed_names: removed } : {}),
        ...(order_ids.length ? { order: order_ids } : {}),
      };
      return { key: typeof reply.key === 'string' && reply.key ? reply.key : `reply:${reply.id}`, mockup_reply, at: reply.accepted_at, order };
    });
}

// The thread keeps no gallery detail: the public view travels as the top-level `gallery`.
function publicGallery(gallery) {
  if (!gallery || typeof gallery !== 'object') return gallery;
  const out = {};
  for (const field of ['current', 'warning']) if (field in gallery) out[field] = gallery[field];
  // Older clients read the nested versions: keep only the identity fields the gallery view already publishes.
  if (Array.isArray(gallery.versions)) {
    out.versions = gallery.versions.filter((v) => v && typeof v.id === 'string')
      .map(({ id, label, created_at, members }) => ({ id, label: label ?? null, created_at, members: Array.isArray(members) ? members.filter((m) => typeof m === 'string') : [] }));
  }
  return out;
}

module.exports = { historicalRows, publicMessageId, approvalOf, approvalKey, replyRows, publicGallery };

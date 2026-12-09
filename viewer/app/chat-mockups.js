'use strict';

// Public chat projection of published design replies and exact planning approvals.
//
// Stored shape read here (see the T1 adapter notes in the plan's report):
//   thread.gallery.replies[] = { id, version_id, accepted_at, seq, caption, notes, reply_to, change,
//                                removed_names, members? }
//   thread.gallery.versions[].changed_members   (ordered exact delta IDs, when provenance is known)
//   question card `mockup_approval` (or `data.mockup_approval`) = { id, version_id, members, sources, read_only }
// Everything below whitelists public fields, so result IDs, receipts and other ingress metadata
// never reach a page.
const { createHash } = require('node:crypto');

const CHANGES = new Set(['initial', 'added', 'removed', 'reordered', 'mixed']);
const strings = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry) : []);

// The ID a user message has in `wc.js session history` (history.js), so a reply target is one public ID.
function publicMessageId(item) {
  const session = item.session || item.to;
  return item.id || item.queue_id || item.submit_id
    || `m:${createHash('sha1').update(`${session}|${item.at}|${item.type}|${item.text}`).digest('hex').slice(0, 16)}`;
}

const approvalOf = (card) => {
  const value = card?.kind === 'question' ? (card.mockup_approval ?? card.data?.mockup_approval) : null;
  return value && typeof value === 'object' && typeof value.id === 'string' && value.id ? value : null;
};

// Stored replies in persistent first-acceptance order (time, then the saved sequence).
function storedReplies(gallery) {
  const seen = new Set();
  return (Array.isArray(gallery?.replies) ? gallery.replies : [])
    .map((reply, index) => ({ reply, index }))
    .filter(({ reply }) => reply && typeof reply === 'object' && typeof reply.id === 'string' && reply.id
      && typeof reply.version_id === 'string' && Number.isFinite(Date.parse(reply.accepted_at)) && !seen.has(reply.id) && seen.add(reply.id))
    .map(({ reply, index }) => ({ reply, order: Number.isFinite(reply.seq) ? reply.seq : index, time: Date.parse(reply.accepted_at) }))
    .sort((a, b) => a.time - b.time || a.order - b.order);
}

// `humanRows` are the keyed user-message rows after the import cutoff; the reply target resolves to a
// public chat row key here, before any page is sliced, so it still works when that row is off-page.
function replyRows(thread, humanRows) {
  const gallery = thread.gallery;
  const versions = new Map((gallery?.versions || []).map((version) => [version.id, version]));
  const rowOfMessage = new Map();
  for (const { key, item } of humanRows) {
    if (item.type !== 'human' || item.card) continue;
    const id = publicMessageId(item);
    if (!rowOfMessage.has(id)) rowOfMessage.set(id, key);
  }
  return storedReplies(gallery).map(({ reply, order, time }) => {
    const members = [...new Set(strings(reply.members ?? versions.get(reply.version_id)?.changed_members))];
    const notes = {};
    if (reply.notes && typeof reply.notes === 'object') {
      for (const id of members) if (typeof reply.notes[id] === 'string' && reply.notes[id]) notes[id] = reply.notes[id];
    }
    const target = typeof reply.reply_to === 'string' ? rowOfMessage.get(reply.reply_to) : undefined;
    const removed = strings(reply.removed_names);
    const mockup_reply = {
      id: reply.id, version_id: reply.version_id, members,
      ...(typeof reply.caption === 'string' && reply.caption ? { caption: reply.caption } : {}),
      ...(Object.keys(notes).length ? { notes } : {}),
      ...(target ? { reply_to: target } : {}),
      ...(CHANGES.has(reply.change) ? { change: reply.change } : {}),
      ...(removed.length ? { removed_names: removed } : {}),
    };
    return { key: `mockup:${reply.id}`, mockup_reply, at: reply.accepted_at, time, order };
  });
}

// What the thread keeps of the stored gallery: no replies, receipts or result IDs.
function publicGallery(gallery) {
  if (!gallery || typeof gallery !== 'object') return gallery;
  const out = {};
  for (const field of ['current', 'warning']) if (field in gallery) out[field] = gallery[field];
  if (Array.isArray(gallery.versions)) {
    out.versions = gallery.versions.map(({ id, label, created_at, members, changed_members }) =>
      ({ id, label, created_at, members, ...(Array.isArray(changed_members) ? { changed_members } : {}) }));
  }
  return out;
}

module.exports = { publicMessageId, approvalOf, replyRows, publicGallery };

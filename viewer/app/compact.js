'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { appError } = require('./state.js');
const { containsCredential } = require('../pages/credential-guard.js');
const KINDS = new Set(['offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'private_secret']);
const hash = (value) => createHash('sha256').update(value).digest('base64url');
const cursor = (key) => Buffer.from(key).toString('base64url');
function decodeCursor(value) {
  try {
    const key = Buffer.from(value, 'base64url').toString();
    if (!key || cursor(key) !== value) throw Error();
    return key;
  } catch { throw appError(400, 'invalid chat cursor'); }
}
function normalizeQuery(params) {
  const modes = ['older', 'newer', 'item', 'card', 'row'].filter((name) => params.has(name));
  if (modes.length > 1) throw appError(400, 'chat page modes are exclusive');
  const mode = modes[0] || 'latest';
  const value = mode === 'latest' ? null : params.get(mode);
  if (mode !== 'latest' && (!value || value.length > 4096)) throw appError(400, 'invalid chat page');
  if (mode !== 'latest' && params.has('pending')) throw appError(400, 'pending is only valid for latest chat');
  const pending = [...new Set((params.get('pending') || '').split(',').filter(Boolean))].sort();
  if (pending.length > 100 || pending.some((id) => id.length > 256)) throw appError(400, 'too many pending ids');
  return { mode, value, pending };
}
function since(time, cutoff) {
  const t = Date.parse(time), c = Date.parse(cutoff);
  return !Number.isFinite(t) || !Number.isFinite(c) || t >= c;
}
function textWithoutAttachments(text) {
  const lines = String(text || '').split('\n');
  let found = false;
  while (lines.length) {
    if (/^\[attached: (.+)\]$/.test(lines.at(-1))) { found = true; lines.pop(); }
    else if (found && !lines.at(-1).trim()) lines.pop();
    else break;
  }
  return { text: lines.join('\n').trim(), files: found };
}
// A revision tracks the ordered prefix, rather than the newest page's contents.
class RevisionIndex {
  constructor() { this.threads = new Map(); this.serial = 0; this.fingerprints = new WeakMap(); }
  begin() { return ++this.serial; }
  fingerprint(value) {
    if (value && typeof value === 'object' && Object.isFrozen(value)) {
      let f = this.fingerprints.get(value); if (!f) { f = hash(JSON.stringify(value)); this.fingerprints.set(value, f); } return f;
    }
    return hash(JSON.stringify(value));
  }
  revision(id, cutoff, rows, sequence, proved = true) {
    const proof = rows.map((row) => row.key + ':' + this.fingerprint(row.item || row.card));
    const previous = this.threads.get(id);
    const append = proved && previous?.proved && previous.cutoff === cutoff && previous.proof.length <= proof.length && previous.proof.every((v, i) => v === proof[i]);
    const revision = append ? previous.revision : randomUUID();
    if (!previous || sequence >= previous.sequence) {
      this.threads.delete(id); this.threads.set(id, { cutoff, proof, revision, sequence, proved });
      while (this.threads.size > 256) this.threads.delete(this.threads.keys().next().value);
    }
    return revision;
  }
}
function projectChat(result, query, { revisionIndex, sequence = 0, proved = true } = {}) {
  const cutoff = result.thread.imported?.at || null;
  const cards = result.cards.filter((c) => since(c.created_at || c.at, cutoff));
  const items = result.items.filter((i) => since(i.at, cutoff) && !(i.type === 'notice' && i.id && i.thread));
  const used = new Map();
  const unique = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return `${base}:${n}`; };
  const itemRows = items.map((item) => {
    const base = item.id ? `item:${item.type}:${item.id}` : item.queue_id ? `queue:${item.queue_id}` : `item:${hash(JSON.stringify([item.type, item.at, item.text, item.title, item.by]))}`;
    return { key: unique(base), item };
  });
  const replacementTargets = {};
  const exposed = itemRows.filter(({ item }) => item.type === 'human' && !item.card && containsCredential(textWithoutAttachments(item.text).text));
  for (const card of cards) {
    const data = card.data && typeof card.data === 'object' ? card.data : card;
    if (card.kind !== 'private_secret' || card.retracted_at || data.replaces_exposed_key !== true || (data.state || card.state || 'unavailable') !== 'waiting' || !data.code) continue;
    const t = Date.parse(card.at);
    const target = exposed.filter(({ item }) => !Number.isFinite(t) || !Number.isFinite(Date.parse(item.at)) || Date.parse(item.at) <= t).at(-1);
    if (target) replacementTargets[card.id] = target.key;
  }
  const rows = []; let next = 0;
  const addCards = (when) => {
    while (next < cards.length && (when === undefined || Date.parse(cards[next].at) < when)) {
      const card = cards[next++];
      if (KINDS.has(card.kind) && !replacementTargets[card.id]) rows.push({ key: unique(`card:${card.id}`), card_id: card.id, card });
    }
  };
  for (const row of itemRows) {
    addCards(Date.parse(row.item.at));
    const item = row.item;
    if (['assistant', 'tool', 'peer', 'context'].includes(item.type) || (item.type === 'human' && (item.card || textWithoutAttachments(item.text).text || textWithoutAttachments(item.text).files))) rows.push(row);
  }
  addCards();
  const revision = revisionIndex ? revisionIndex.revision(result.thread.id, JSON.stringify(result.thread.imported || null), rows, sequence, proved) : hash(JSON.stringify([cutoff, rows]));
  let start = Math.max(0, rows.length - 50), end = rows.length;
  if (query.mode !== 'latest') {
    const key = ['older', 'newer'].includes(query.mode) ? decodeCursor(query.value) : query.value;
    const index = rows.findIndex((row) => query.mode === 'item' ? row.item?.type === 'assistant' && row.item.id === key : query.mode === 'card' ? row.card_id === key : row.key === key);
    if (index < 0) throw appError(404, 'chat row not found');
    if (query.mode === 'older') { end = index; start = Math.max(0, end - 50); }
    else if (query.mode === 'newer') { start = index + 1; end = Math.min(rows.length, start + 50); }
    else { start = Math.max(0, Math.min(index - 25, rows.length - 50)); end = Math.min(rows.length, start + 50); }
  }
  const pageRows = rows.slice(start, end);
  const newestDone = cards.findLast((c) => c.kind === 'done' && !c.retracted_at);
  const active = cards.filter((c) => (KINDS.has(c.kind) && !c.answered && !c.retracted_at && (['offer', 'question', 'approval', 'needs', 'reach', 'permit', 'command', 'sudo', 'private_secret'].includes(c.kind))) || ['artifact', 'diagram', 'image', 'file', 'check'].includes(c.kind) || c === newestDone);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const pinned = result.pinned.map((c) => c.id).filter((id) => byId.has(id));
  const ids = new Set([...pageRows.map((r) => r.card_id).filter(Boolean), ...active.map((c) => c.id), ...pinned]);
  const card_bodies = Object.fromEntries([...ids].filter((id) => byId.has(id)).map((id) => [id, byId.get(id)]));
  const thread = { ...result.thread }; delete thread.cards; delete thread.pinned; delete thread.sent; delete thread.peer_log; delete thread.asides; delete thread.taken_back;
  const delivered = query.pending.filter((id) => itemRows.some(({ item }) => item.type === 'human' && item.queue_id === id));
  return { thread, asides: result.asides, taken_back: result.taken_back, documents: result.documents, queued: result.queued,
    page: { rows: pageRows.map(({ key, item, card_id }) => item ? { key, item } : { key, card_id }), older: start > 0 && pageRows.length ? cursor(pageRows[0].key) : null, newer: end < rows.length && pageRows.length ? cursor(pageRows.at(-1).key) : null, revision },
    card_bodies, active: active.map((c) => c.id), pinned, delivered, replacement_targets: replacementTargets };
}
module.exports = { normalizeQuery, projectChat, RevisionIndex };

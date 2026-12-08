'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { appError } = require('./state.js');
const { containsCredential } = require('../pages/credential-guard.js');
const { deliveredAt } = require('./chat-sent.js');
const { view, selectionFor, isMockupCard } = require('./gallery.js');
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
  if (mode !== 'latest' && (params.has('pending') || params.has('pending_at'))) throw appError(400, 'pending is only valid for latest chat');
  const pending = [...new Set((params.get('pending') || '').split(',').filter(Boolean))].sort();
  const pendingAt = [...new Set((params.get('pending_at') || '').split(',').filter(Boolean))].sort();
  if (pending.length + pendingAt.length > 100 || pending.some((id) => id.length > 256) ||
      pendingAt.some((at) => at.length > 40 || !Number.isFinite(Date.parse(at)))) throw appError(400, 'invalid pending messages');
  return { mode, value, pending, pendingAt };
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
const itemDetails = new WeakMap();
function inspectItem(item) {
  const saved = itemDetails.get(item);
  if (saved) return saved;
  const key = item.id ? `item:${item.type}:${item.id}` : item.queue_id ? `queue:${item.queue_id}` : `item:${hash(JSON.stringify([item.type, item.at, item.text, item.title, item.by]))}`;
  const parts = item.type === 'human' && !item.card ? textWithoutAttachments(item.text) : null;
  const detail = {
    key,
    visible: ['assistant', 'tool', 'peer', 'context'].includes(item.type) || (item.type === 'human' && (item.card || parts.text || parts.files)),
    exposed: Boolean(parts?.text && containsCredential(parts.text)),
  };
  if (Object.isFrozen(item)) itemDetails.set(item, detail);
  return detail;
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
  revision(id, cutoff, rows, sequence, gallery) {
    const proof = rows.map((row) => row.key + ':' + this.fingerprint(row.item || row.card || row.galleryProof));
    const previous = this.threads.get(id);
    const galleryFingerprint = this.fingerprint(gallery ?? null);
    const append = previous?.galleryFingerprint === galleryFingerprint && previous?.cutoff === cutoff && previous.proof.length <= proof.length && previous.proof.every((v, i) => v === proof[i]);
    const revision = append ? previous.revision : randomUUID();
    if (!previous || sequence >= previous.sequence) {
      this.threads.delete(id); this.threads.set(id, { cutoff, proof, revision, sequence, galleryFingerprint });
      while (this.threads.size > 256) this.threads.delete(this.threads.keys().next().value);
    }
    return revision;
  }
}
function projectChat(result, query, { revisionIndex, sequence = 0 } = {}) {
  const cutoff = result.thread.imported?.at || null;
  const cards = result.cards.filter((c) => since(c.created_at || c.at, cutoff));
  const items = result.items.filter((i) => since(i.at, cutoff) && !(i.type === 'notice' && i.id && i.thread));
  const used = new Map();
  const unique = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return `${base}:${n}`; };
  const itemRows = items.map((item) => ({ key: unique(inspectItem(item).key), item }));
  const replacementTargets = {};
  const exposed = itemRows.filter(({ item }) => inspectItem(item).exposed);
  for (const card of cards) {
    const data = card.data && typeof card.data === 'object' ? card.data : card;
    if (card.kind !== 'private_secret' || card.retracted_at || data.replaces_exposed_key !== true || (data.state || card.state || 'unavailable') !== 'waiting' || !data.code) continue;
    const t = Date.parse(card.at);
    const target = exposed.findLast(({ item }) => !Number.isFinite(t) || !Number.isFinite(Date.parse(item.at)) || Date.parse(item.at) <= t);
    if (target) replacementTargets[card.id] = target.key;
  }
  const gallery = view(result.thread);
  const galleryWarning = result.thread.gallery?.warning;
  const target = query.mode === 'card' && gallery ? selectionFor(gallery, query.value) : null;
  const anchor = gallery && result.thread.cards?.find((card) => card.id === gallery.anchor);
  const effectiveAt = anchor?.gallery_at || anchor?.at;
  const atBoundary = gallery && cutoff && (!anchor || !cards.some((card) => card.id === anchor.id) || !since(effectiveAt, cutoff));
  const events = cards.filter((card) => !isMockupCard(card)).map((card) => ({ card, at: card.at }));
  if (gallery && !atBoundary) events.push({ gallery: true, at: effectiveAt });
  events.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  const rows = []; let next = 0;
  if (atBoundary) rows.push({ key: 'gallery', gallery: true, galleryProof: gallery });
  const addCards = (when) => {
    while (next < events.length && (when === undefined || Date.parse(events[next].at) < when)) {
      const event = events[next++], card = event.card;
      if (event.gallery) rows.push({ key: 'gallery', gallery: true, galleryProof: gallery });
      else if (KINDS.has(card.kind) && !replacementTargets[card.id]) rows.push({ key: unique(`card:${card.id}`), card_id: card.id, card });
    }
  };
  for (const row of itemRows) {
    addCards(Date.parse(row.item.at));
    const item = row.item;
    if (inspectItem(item).visible) rows.push(row);
  }
  addCards();
  const revision = revisionIndex ? revisionIndex.revision(result.thread.id, JSON.stringify(result.thread.imported || null), rows, sequence, [gallery, galleryWarning]) : hash(JSON.stringify([cutoff, rows, gallery, galleryWarning]));
  let start = Math.max(0, rows.length - 50), end = rows.length;
  if (query.mode !== 'latest') {
    const key = ['older', 'newer'].includes(query.mode) ? decodeCursor(query.value) : query.value;
    const index = rows.findIndex((row) => query.mode === 'item' ? row.item?.type === 'assistant' && row.item.id === key : query.mode === 'card' ? (target && row.gallery) || row.card_id === key || row.key === replacementTargets[key] : row.key === key);
    if (index < 0) throw appError(404, 'chat row not found');
    if (query.mode === 'older') { end = index; start = Math.max(0, end - 50); }
    else if (query.mode === 'newer') { start = index + 1; end = Math.min(rows.length, start + 50); }
    else { start = Math.max(0, Math.min(index - 25, rows.length - 50)); end = Math.min(rows.length, start + 50); }
  }
  const pageRows = rows.slice(start, end);
  const newestDone = cards.findLast((c) => c.kind === 'done' && !c.retracted_at);
  const active = cards.filter((c) => (KINDS.has(c.kind) && !c.answered && !c.retracted_at && (['offer', 'question', 'approval', 'needs', 'reach', 'permit', 'command', 'sudo', 'private_secret', 'post_verify'].includes(c.kind))) || ['artifact', 'diagram', 'image', 'file', 'check'].includes(c.kind) || c === newestDone);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const pinned = result.pinned.map((c) => c.id).filter((id) => byId.has(id));
  const ids = new Set([...pageRows.map((r) => r.card_id).filter(Boolean), ...active.map((c) => c.id), ...pinned]);
  const card_bodies = Object.fromEntries([...ids].filter((id) => byId.has(id)).map((id) => [id, byId.get(id)]));
  const card_order = Object.fromEntries(cards.flatMap((card, index) => ids.has(card.id) ? [[card.id, index]] : []));
  const merged_pr_urls = [...new Set(cards.filter((card) => card.kind === 'merged')
    .flatMap((card) => (card.prs || []).map((pr) => pr.pr_url)))];
  const thread = { ...result.thread }; delete thread.cards; delete thread.pinned; delete thread.sent; delete thread.peer_log; delete thread.asides; delete thread.taken_back;
  const delivered = new Set(), deliveredTimes = new Set();
  if (query.pending.length || query.pendingAt?.length) {
    const pending = new Set(query.pending), pendingAt = new Set(query.pendingAt);
    for (const { item } of itemRows) {
      if (item.type !== 'human') continue;
      if (pending.has(item.queue_id)) delivered.add(item.queue_id);
      const at = deliveredAt(item);
      if (pendingAt.has(at)) deliveredTimes.add(at);
    }
  }
  return { thread, asides: result.asides, taken_back: result.taken_back, documents: result.documents, queued: result.queued,
    page: { rows: pageRows.map(({ key, item, card_id, gallery }) => item ? { key, item } : gallery ? { key, gallery: true } : { key, card_id }), older: start > 0 && pageRows.length ? cursor(pageRows[0].key) : null, newer: end < rows.length && pageRows.length ? cursor(pageRows.at(-1).key) : null, revision },
    ...(galleryWarning ? { gallery_warning: galleryWarning } : {}),
    ...(gallery ? { gallery } : {}), ...(target ? { gallery_target: { card: query.value, ...target } } : {}),
    card_bodies, card_order, merged_pr_urls, active: active.map((c) => c.id), pinned,
    delivered: [...delivered], delivered_at: [...deliveredTimes], replacement_targets: replacementTargets };
}
module.exports = { normalizeQuery, projectChat, RevisionIndex };

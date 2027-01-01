'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { appError } = require('./state.js');
const { containsCredential } = require('../pages/credential-guard.js');
const { deliveredAt } = require('./chat-sent.js');
const { view, selectionFor, isMockupCard } = require('./gallery.js');
const mockups = require('./chat-mockups.js');
const { splitAttached } = require('../pages/attachment-body.js');
const KINDS = new Set(['round', 'next_round', 'offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'linear_create', 'private_secret']);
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
const itemDetails = new WeakMap();
function inspectItem(item) {
  const saved = itemDetails.get(item);
  if (saved) return saved;
  const key = item.id ? `item:${item.type}:${item.id}` : item.queue_id ? `queue:${item.queue_id}` : `item:${hash(JSON.stringify([item.type, item.at, item.text, item.title, item.by, ...(Array.isArray(item.attachments) ? [item.attachments] : [])]))}`;
  const structured = item.type === 'human' && !item.card && (Array.isArray(item.attachments) || item.by === 'project-lead');
  const parts = item.type === 'human' && !item.card && !structured ? splitAttached(item.text) : null;
  const bodyText = structured ? String(item.text || '') : parts?.text;
  const detail = {
    key,
    visible: ['assistant', 'tool', 'peer', 'context'].includes(item.type) || (item.type === 'notice' && ['delegation_finished', 'scheduled_run'].includes(item.kind)) || (item.type === 'human' && (item.card || (structured ? Boolean(bodyText || (Array.isArray(item.attachments) && item.attachments.length)) : Boolean(parts.text || parts.files.length)))),
    exposed: Boolean(bodyText && containsCredential(bodyText)),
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
    const proof = rows.map((row) => row.key + ':' + this.fingerprint(row.item || row.card || row.galleryProof || row.mockup_reply || row.comparison));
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
const shownItems = (result, cutoff) => result.items.filter((i) => since(i.at, cutoff) && !(i.type === 'notice' && i.id && i.thread && !['delegation_finished', 'scheduled_run'].includes(i.kind)));
// The one place design replies are assembled, so the full (non-compact) chat and every compact page agree.
function mockupReplyRows(result) {
  const cutoff = result.thread.imported?.at || null;
  const used = new Map();
  const humans = shownItems(result, cutoff).map((item) => {
    const base = inspectItem(item).key, n = (used.get(base) || 0) + 1;
    used.set(base, n);
    return { key: `${base}:${n}`, item };
  });
  const gallery = result.gallery !== undefined ? result.gallery : view(result.thread);
  const historical = mockups.historicalRows(result.thread, gallery, humans);
  return { replies: mockups.replyRows(gallery, humans, historical), historical };
}
// A card's home is legacy unless a version that carried a reply introduced it; reuse never moves it.
const legacyCard = (gallery, card) => {
  const source = gallery.sources?.[card.id];
  const version = source && gallery.versions.find((v) => v.id === source);
  return !version?.reply_id;
};
// The gallery row stands for legacy mockups only; a thread without replies keeps its old row as it was.
function legacyProof(gallery, legacyIds) {
  return [{ anchor: gallery.anchor, earlier: gallery.earlier, aliases: gallery.aliases, warning: gallery.warning,
    versions: gallery.versions.filter((v) => !v.reply_id),
    members: Object.fromEntries(Object.entries(gallery.members).filter(([id]) => legacyIds.has(id))) }];
}
function projectChat(result, query, { revisionIndex, sequence = 0 } = {}) {
  const cutoff = result.thread.imported?.at || null;
  const cards = result.cards.filter((c) => since(c.created_at || c.at, cutoff));
  // An imported approval group stays readable ahead of the current activity.
  const importedApprovals = result.cards.filter((c) => !since(c.created_at || c.at, cutoff) && mockups.approvalOf(c)?.read_only === true);
  const items = shownItems(result, cutoff);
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
  const gallery = result.gallery !== undefined ? result.gallery : view(result.thread);
  const historical = gallery ? mockups.historicalRows(result.thread, gallery, itemRows) : [];
  const replies = gallery ? mockups.replyRows(gallery, itemRows, historical) : [];
  const galleryWarning = result.thread.gallery?.warning;
  const target = query.mode === 'card' && gallery ? selectionFor(gallery, query.value) : null;
  // The first reply that presented a card is its target; a retracted or missing member keeps its shape.
  const memberId = query.mode === 'card' ? gallery?.aliases?.[query.value] || query.value : null;
  const legacy = replies.length ? (result.thread.cards || []).filter((c) => isMockupCard(c) && legacyCard(gallery, c)).sort((a, b) => (a.at || '').localeCompare(b.at || '')) : null;
  // A legacy card is never retargeted by later reuse; a new card goes to the first reply that added it.
  const presenting = memberId && !(replies.length && result.thread.cards?.some((c) => c.id === memberId && legacyCard(gallery, c))) ? replies.find((r) => r.mockup_reply.members.includes(memberId)) : null;
  const mockupTarget = presenting ? { key: presenting.key, member: memberId } : null;
  const showGallery = Boolean(gallery && (!legacy || legacy.length));
  const anchor = showGallery && result.thread.cards?.find((card) => card.id === (legacy ? legacy[0].id : gallery.anchor));
  const effectiveAt = anchor?.gallery_at || anchor?.at;
  const atBoundary = showGallery && cutoff && (!anchor || !cards.some((card) => card.id === anchor.id) || !since(effectiveAt, cutoff));
  const comparisonRows = result.comparison_rows || require('./chat-comparisons.js').rows(result.thread, result.cards);
  const groupedIds = new Set(result.comparison_card_ids || require('./chat-comparisons.js').groupedIds(result.thread));
  for (const row of comparisonRows) for (const entry of row.comparison.entries) if (entry.built.card?.id) groupedIds.add(entry.built.card.id);
  const events = [...cards, ...importedApprovals].filter((card) => !isMockupCard(card) && !groupedIds.has(card.id)).map((card) => ({ card, at: card.at }));
  if (showGallery) events.push({ gallery: true, at: atBoundary && since(effectiveAt, cutoff) ? 0 : effectiveAt });
  events.forEach((event, index) => { event.rank = 0; event.order = index; });
  for (const row of historical) events.push({ hist: row, at: row.item.at, rank: 0, order: events.length });
  for (const reply of replies) events.push({ reply, at: reply.at, rank: 1, order: reply.order });
  for (const comparison of comparisonRows) events.push({ comparison, at: comparison.at, rank: 2, order: comparison.order, seq: comparison.seq });
  // Time first; at a tie, ordinary events keep their order and replies follow in saved acceptance order.
  events.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || a.rank - b.rank || (a.seq || 0) - (b.seq || 0) || a.order - b.order);
  const rows = []; let next = 0;
  const addCards = (when) => {
    while (next < events.length && (when === undefined || Date.parse(events[next].at) < when)) {
      const event = events[next++], card = event.card;
      if (event.gallery) rows.push({ key: 'gallery', gallery: true, galleryProof: legacy ? legacyProof(gallery, new Set(legacy.map((c) => c.id))) : gallery });
      else if (event.hist) rows.push(event.hist);
      else if (event.comparison) rows.push({ key: event.comparison.key, kind: 'comparison', comparison: event.comparison.comparison });
      else if (event.reply) rows.push({ key: event.reply.key, mockup_reply: event.reply.mockup_reply });
      else if (KINDS.has(card.kind) && !replacementTargets[card.id]) rows.push({ key: unique(`card:${card.id}`), card_id: card.id, card });
    }
  };
  for (const row of itemRows) {
    addCards(Date.parse(row.item.at));
    const item = row.item;
    if (inspectItem(item).visible) rows.push(row);
  }
  addCards();
  const approvalCard = new Map(cards.concat(importedApprovals).flatMap((card) => { const a = mockups.approvalOf(card); return a ? [[mockups.approvalKey(a), card.id]] : []; }));
  const revision = revisionIndex ? revisionIndex.revision(result.thread.id, JSON.stringify(result.thread.imported || null), rows, sequence, [legacy && gallery ? legacyProof(gallery, new Set(legacy.map((c) => c.id))) : gallery, galleryWarning, result.gallery_built]) : hash(JSON.stringify([cutoff, rows, gallery, galleryWarning, result.gallery_built]));
  if (query.mode === 'search') {
    const eligible = new Set(itemRows);
    function* candidates() {
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        if (!eligible.has(row)) continue;
        const json = require('./chat-cache.js').serializeChatJson(row.item);
        const item = json === undefined ? null : JSON.parse(json);
        if (!item || !['human', 'assistant'].includes(item.type) || typeof item.text !== 'string') continue;
        const structured = item.type === 'human' && !item.card && (Array.isArray(item.attachments) || item.by === 'project-lead');
        const body = item.type === 'human' && !item.card && !structured ? splitAttached(item.text).text : item.text;
        if (containsCredential(item.text)) continue;
        const text = item.type === 'assistant' ? require('../pages/md.js').text(body) : body;
        if (containsCredential(text)) continue;
        const author = item.type === 'human' ? (item.by === 'project-lead' ? 'Project lead' : item.by === 'assistant' ? 'Assistant' : 'You') : result.thread.assistant ? 'Assistant' : result.thread.project_lead ? result.thread.title : result.thread.lead_name || 'Lead';
        yield { key: row.key, author, at: item.at, text };
      }
    }
    return { revision, import_identity: JSON.stringify(result.thread.imported || null), ...require('./chat-search.js').search(candidates(), query.value) };
  }
  let start = Math.max(0, rows.length - 50), end = rows.length;
  let comparisonTarget;
  let comparisonEntry;
  if (query.mode !== 'latest') {
    const key = ['older', 'newer'].includes(query.mode) ? decodeCursor(query.value) : query.value;
    comparisonTarget = rows.find((row) => row.comparison && (query.mode === 'card' ? row.comparison.entries.some((entry) => entry.built.card?.id === key) : query.mode === 'row' && row.comparison.entries.some((entry) => `${row.key}:${entry.id}` === key)));
    comparisonEntry = comparisonTarget?.comparison.entries.find((entry) => query.mode === 'card'
      ? entry.built.card?.id === key
      : `${comparisonTarget.key}:${entry.id}` === key);
    const matches = (row) => row === comparisonTarget || (query.mode === 'item' ? row.item?.type === 'assistant' && row.item.id === key
      : query.mode === 'card' ? (mockupTarget ? row.key === mockupTarget.key : (target && row.gallery)) || row.card_id === key || (approvalCard.has(key) && row.card_id === approvalCard.get(key)) || row.key === replacementTargets[key]
      : row.key === key || (approvalCard.has(key) && row.card_id === approvalCard.get(key)));
    const index = rows.findIndex(matches);
    // A design card nothing presented in a row is opened from the overlay history, so the page stays at the latest rows.
    if (index < 0 && !(query.mode === 'card' && target)) throw appError(404, 'chat row not found');
    if (index < 0) { /* latest window */ }
    else if (query.mode === 'older') { end = index; start = Math.max(0, end - 50); }
    else if (query.mode === 'newer') { start = index + 1; end = Math.min(rows.length, start + 50); }
    else { start = Math.max(0, Math.min(index - 25, rows.length - 50)); end = Math.min(rows.length, start + 50); }
  }
  const pageRows = rows.slice(start, end);
  const newestDone = cards.findLast((c) => c.kind === 'done' && !c.retracted_at);
  const active = cards.filter((c) => (KINDS.has(c.kind) && !c.answered && !c.retracted_at && (['offer', 'question', 'approval', 'needs', 'reach', 'permit', 'linear_create', 'command', 'sudo', 'private_secret', 'post_verify'].includes(c.kind))) || ['artifact', 'diagram', 'image', 'file', 'check'].includes(c.kind) || c === newestDone);
  const shown = cards.concat(importedApprovals);
  const byId = new Map(shown.map((c) => [c.id, c]));
  const pinned = result.pinned.map((c) => c.id).filter((id) => byId.has(id));
  const ids = new Set([...pageRows.map((r) => r.card_id).filter(Boolean), ...active.map((c) => c.id), ...pinned]);
  const card_bodies = Object.fromEntries([...ids].filter((id) => byId.has(id)).map((id) => [id, groupedIds.has(id) ? require('./chat-comparisons.js').publicCard(byId.get(id)) : byId.get(id)]));
  const card_order = Object.fromEntries(shown.flatMap((card, index) => ids.has(card.id) ? [[card.id, index]] : []));
  const merged_pr_urls = [...new Set(cards.filter((card) => card.kind === 'merged')
    .flatMap((card) => (card.prs || []).map((pr) => pr.pr_url)))];
  const thread = { ...result.thread }; delete thread.cards; delete thread.pinned; delete thread.sent; delete thread.peer_log; delete thread.asides; delete thread.taken_back;
  for (const key of require('./chat-comparisons.js').PRIVATE_KEYS) delete thread[key];
  for (const key of require('./project-lead-attachments.js').PRIVATE_THREAD_FIELDS) delete thread[key];
  if (thread.gallery) thread.gallery = mockups.publicGallery(thread.gallery);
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
  return { thread, asides: result.asides, taken_back: result.taken_back, documents: result.documents, ...(result.earlier_rounds ? { earlier_rounds: result.earlier_rounds } : {}), queued: result.queued,
    page: { rows: pageRows.map(({ key, item, card_id, gallery, mockup_reply, comparison }) => comparison ? { key, kind: 'comparison', comparison } : item ? { key, item } : gallery ? { key, gallery: true } : mockup_reply ? { key, mockup_reply } : { key, card_id }), older: start > 0 && pageRows.length ? cursor(pageRows[0].key) : null, newer: end < rows.length && pageRows.length ? cursor(pageRows.at(-1).key) : null, revision },
    ...(galleryWarning ? { gallery_warning: galleryWarning } : {}),
    ...(comparisonEntry ? { comparison_target: { group: comparisonTarget.comparison.id, entry: comparisonEntry } } : {}),
    ...(gallery ? { gallery } : {}), ...(result.gallery_built ? { gallery_built: result.gallery_built } : {}), ...(target ? { gallery_target: { card: query.value, ...target } } : {}), ...(mockupTarget ? { mockup_target: mockupTarget } : {}),
    card_bodies, card_order, merged_pr_urls, active: active.map((c) => c.id), pinned,
    delivered: [...delivered], delivered_at: [...deliveredTimes], replacement_targets: replacementTargets };
}
module.exports = { normalizeQuery, projectChat, mockupReplyRows, RevisionIndex };

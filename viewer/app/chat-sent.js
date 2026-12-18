'use strict';

const fs = require('node:fs/promises');
const connectors = require('../../connectors');
const { FOLLOW_MARKER, stripStyleTrailer, renderTurn, matchTranscriptRecord, stripPrivateChatFields, splitFollowTrailer, followHash } = require('../../connectors/hub-common');
const { internalEntry } = require('./follow-through-publication.js');
const { publicChatAttachments } = require('./project-lead-attachments.js');

// Cache only a successfully read spill whose file identity was stable across the read.
const caches = new WeakMap();
const deliveryTimes = new WeakMap();
const renderedEntries = new WeakMap();
const matchedEntries = new WeakMap();
const deliveredAt = (item) => deliveryTimes.get(item);
async function sentInputs(hub, thread) {
  const state = hub?.state;
  let cache = state && caches.get(state);
  if (state && !cache) caches.set(state, cache = new Map());
  let revision = null, spilled = [], proved = false;
  const stamp = async () => {
    try {
      const s = await fs.stat(state.sentPath(thread.id), { bigint: true });
      return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
    } catch (e) { if (e.code === 'ENOENT') return 'missing'; throw e; }
  };
  if (typeof state?.readSent === 'function') {
    try {
      if (typeof state.sentPath === 'function') revision = await stamp();
      const old = cache?.get(thread.id);
      if (revision !== null && old?.revision === revision) { spilled = old.spilled; proved = true; }
      else {
        spilled = await state.readSent(thread.id);
        proved = revision !== null && revision === await stamp();
      }
    } catch { spilled = []; proved = false; }
  } else { revision = 'no-store'; proved = true; }
  const old = cache?.get(thread.id);
  if (proved && old?.revision === revision && old.sent === thread.sent && (!thread.sent || Object.isFrozen(thread.sent))) return old.entries;
  const sentKey = JSON.stringify(thread.sent || []);
  if (proved && old?.revision === revision && old.sentKey === sentKey) return old.entries;
  const byKey = new Map();
  for (const entry of [...spilled, ...(thread.sent || [])]) {
    if (!entry?.submit_id || entry.source === 'consultation' || entry.source === 'context' || entry.private_secret_notice || internalEntry(entry)) continue;
    const prev = byKey.get(entry.submit_id);
    byKey.set(entry.submit_id, !prev ? { ...entry, visible_text: stripStyleTrailer(entry.visible_text || entry.text) } : {
      ...prev, ...entry, queue_id: entry.queue_id || prev.queue_id,
      ...(prev.private === true || entry.private === true ? { private: true } : {}),
      visible_text: stripStyleTrailer(entry.visible_text || prev.visible_text || entry.text || prev.text),
      account: entry.account || prev.account, style_version: entry.style_version ?? prev.style_version,
      transcript_record: entry.transcript_record || prev.transcript_record,
      receipt_binding: entry.receipt_binding || prev.receipt_binding,
      ...(entry._file_delivery || prev._file_delivery ? { _file_delivery: entry._file_delivery || prev._file_delivery } : {}),
      ...(entry.raw_text !== undefined || prev.raw_text !== undefined ? { raw_text: entry.raw_text ?? prev.raw_text } : {}),
      ...(Array.isArray(entry.attachments) || Array.isArray(prev.attachments) ? { attachments: entry.attachments ?? prev.attachments } : {}),
      ...(entry.attribution || prev.attribution ? { attribution: entry.attribution || prev.attribution } : {}),
    });
  }
  const entries = [...byKey.values()];
  if (proved && cache) {
    cache.delete(thread.id);
    cache.set(thread.id, { revision, spilled, sent: thread.sent, sentKey, entries });
    if (cache.size > 256) cache.delete(cache.keys().next().value);
  }
  return entries;
}

function sentRow(entry, thread) {
  const isStructured = Array.isArray(entry.attachments) || typeof entry.raw_text === 'string' || Boolean(entry.attribution);
  if (isStructured) {
    const { trailer } = splitFollowTrailer(entry._file_delivery?.payload ?? entry.text);
    const visibility = trailer && thread.follow_publication?.[followHash(trailer)];
    if (entry.private === true || visibility === 'private' || visibility === 'replies') return null;
    const context = JSON.stringify([thread.project_lead, entry.attribution, entry.raw_text, entry.attachments]);
    const cached = renderedEntries.get(entry);
    if (cached?.context === context) return cached.row;
    const text = typeof entry.raw_text === 'string' ? entry.raw_text : stripStyleTrailer(entry.visible_text || entry.text);
    const row = Object.freeze({
      type: 'human',
      text,
      attachments: Array.isArray(entry.attachments) ? publicChatAttachments(entry.attachments) : [],
      ...(entry.attribution ? { by: entry.attribution } : {}),
      at: entry.at,
      id: entry.queue_id || entry.submit_id,
      ...(entry.queue_id ? { queue_id: entry.queue_id } : {}),
      submit_id: entry.submit_id,
      ...(entry.to ? { to: entry.to } : {}),
    });
    deliveryTimes.set(row, entry.at);
    renderedEntries.set(entry, { context, row });
    return row;
  }
  const { trailer } = splitFollowTrailer(entry.text);
  const visibility = trailer && thread.follow_publication?.[followHash(trailer)];
  const context = JSON.stringify([thread.parent, thread.parent_title, visibility, Boolean(thread.project_lead)]);
  const cached = renderedEntries.get(entry);
  if (cached?.context === context) return cached.row;
  // Use the recorded trailer for visibility even when the sent row has separate display text.
  const human = visibility ? entry.text : entry.visible_text || entry.text;
  const [rendered] = renderTurn({ human, replies: [], at: entry.at }, thread);
  const row = rendered ? Object.freeze({
    ...rendered,
    ...(thread.project_lead && rendered.type === 'human' && !rendered.card && !Array.isArray(rendered.attachments) ? { attachments: [] } : {}),
    id: entry.queue_id || entry.submit_id,
    ...(entry.queue_id ? { queue_id: entry.queue_id } : {}),
    submit_id: entry.submit_id,
    ...(entry.to ? { to: entry.to } : {}),
  }) : null;
  if (row) deliveryTimes.set(row, entry.at);
  renderedEntries.set(entry, { context, row });
  return row;
}

function matchedRow(item, entry, thread) {
  const cached = Object.isFrozen(item) && matchedEntries.get(item);
  const isProjectLead = Boolean(thread?.project_lead);
  if (cached?.entry === entry && cached?.isProjectLead === isProjectLead) return cached.row;
  const base = stripPrivateChatFields(item);
  const isStructured = Array.isArray(entry.attachments) || typeof entry.raw_text === 'string' || Boolean(entry.attribution);
  const next = {
    ...base,
    id: entry.queue_id || entry.submit_id,
    ...(entry.queue_id ? { queue_id: entry.queue_id } : {}),
    submit_id: entry.submit_id,
  };
  if (isStructured) {
    // Pi's receipt proof already renders the original body with known references redacted.
    if (!entry._file_delivery) next.text = typeof entry.raw_text === 'string' ? entry.raw_text : stripStyleTrailer(entry.visible_text || entry.text);
    next.attachments = Array.isArray(entry.attachments) ? publicChatAttachments(entry.attachments) : [];
    if (entry.attribution) next.by = entry.attribution;
    else delete next.by;
    delete next.card;
  } else if (isProjectLead && next.type === 'human' && !next.card && !Array.isArray(next.attachments)) {
    next.attachments = [];
  }
  const row = Object.freeze(next);
  deliveryTimes.set(row, entry.at);
  if (Object.isFrozen(item)) matchedEntries.set(item, { entry, isProjectLead, row });
  return row;
}

function bindingCompatibleWithSession(entry, s) {
  const b = entry?.receipt_binding;
  if (!b || !s) return true;
  for (const key of ['pane_generation', 'session_instance']) if (b[key] != null && s[key] != null && b[key] !== s[key]) return false;
  for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) if (b[key] && s[key] && b[key] !== s[key]) return false;
  return true;
}

function fileDeliveryAdapter(cli) {
  const adapter = connectors.manifest(cli) && connectors.hub(cli);
  return adapter?.fileDeliveryView ? adapter : null;
}

function add(map, key, index) { if (!map.has(key)) map.set(key, []); map.get(key).push(index); }

// An implicit treap records insertion order and the maximum valid timestamp in each subtree.
// This handles invalid dates: they are appended, but a later dated row may precede them.
function max(node) { return node ? node.max : -Infinity; }
function update(n) { if (n) { n.size = 1 + size(n.left) + size(n.right); n.max = Math.max(n.time, max(n.left), max(n.right)); } return n; }
function size(n) { return n ? n.size : 0; }
function split(n, k) {
  if (!n) return [null, null];
  if (size(n.left) >= k) { const [a, b] = split(n.left, k); n.left = b; return [a, update(n)]; }
  const [a, b] = split(n.right, k - size(n.left) - 1); n.right = a; return [update(n), b];
}
function join(a, b) {
  if (!a || !b) return a || b;
  if (a.priority < b.priority) { a.right = join(a.right, b); return update(a); }
  b.left = join(a, b.left); return update(b);
}
function firstGreater(n, time, stats) {
  if (!n || n.max <= time) return -1;
  if (stats) stats.placementSteps++;
  if (max(n.left) > time) return firstGreater(n.left, time, stats);
  if (n.time > time) return size(n.left);
  const i = firstGreater(n.right, time, stats);
  return i < 0 ? -1 : size(n.left) + 1 + i;
}
function flatten(n, out) { if (!n) return; flatten(n.left, out); out.push(n.row); flatten(n.right, out); }

// The stream adapters have isolated conversations with no manual input.
// Their transcript turn IDs are unrelated to the runner's. Match visible
// echoes only for presentation, never as proof of delivery or completion.
function echoMode(cli) {
  return connectors.manifest(cli) && connectors.hub(cli).nativeEcho;
}
function nativeDisplayKey(session, item, turn, provider, cardHash) {
  if (session?.transport !== 'native' || !item.text || (item.card && !cardHash) || item.attachments?.length) return null;
  const mode = echoMode(session.cli);
  if (!mode || (provider !== undefined && (connectors.hub(session.cli).nativeEchoProvider || connectors.manifest(session.cli).provider) !== provider)) return null;
  if (mode === 'turn' && !turn) return null;
  if (mode === 'stream') turn = null;
  return JSON.stringify([session.name, turn, item.by || null, cardHash || null, item.text]);
}

async function mergeDurableSentItems(hub, thread, transcriptItemsList, stats, sentEntries) {
  const finalizeRow = (item) => {
    const pub = stripPrivateChatFields(item);
    if (thread?.project_lead && pub?.type === 'human' && !pub.card && !Array.isArray(pub.attachments)) {
      return Object.freeze({ ...pub, attachments: [] });
    }
    return pub;
  };
  const entries = sentEntries || await sentInputs(hub, thread);
  // The provider can write its echo seconds before the submit receipt.
  // Keep the queue bubble until confirmation. A matching echo is display
  // evidence only and must never retire the queue or acknowledge delivery.
  const { nativeSending } = require('./lead-input');
  const sending = new Map();
  for (const session of thread.sessions || []) {
    for (const entry of session.queue || []) {
      if (!nativeSending(session, entry)) continue;
      const { trailer } = splitFollowTrailer(entry._lead_input.text);
      if (!trailer || trailer.slice(FOLLOW_MARKER.length).split('\n', 1)[0] !== 'ref: ' + entry.submit_id) continue;
      const hash = followHash(trailer);
      if (thread.follow_publication?.[hash]) sending.set(hash, session.name);
    }
  }
  if (sending.size) transcriptItemsList = transcriptItemsList.filter(item => {
    const hash = item._transcript_record?.publicationHash;
    if (item.type !== 'human' || !hash || !item.session || sending.get(hash) !== item.session) return true;
    sending.delete(hash);
    return false;
  });
  if (!entries.length) return transcriptItemsList.map(finalizeRow);
  const result = transcriptItemsList.slice();
  // Codex steering can add several identical inputs to one turn. Consume
  // transcript rows once, in order, within the confirmed session and turn.
  const sessions = new Map((thread.sessions || []).map((s) => [s.name, s]));
  const nativeTurns = new Map();
  const uuid = new Map(), offset = new Map(), ordinal = new Map(), legacy = new Map();
  for (let i = 0; i < result.length; i++) {
    const item = result[i], c = item._transcript_record;
    if (item.type !== 'human' || !c) continue;
    const key = c.provider && nativeDisplayKey(sessions.get(item.session), item, c.turn_id, c.provider, c.cardHash);
    if (key) {
      if (!nativeTurns.has(key)) nativeTurns.set(key, { rows: [], next: 0 });
      const group = nativeTurns.get(key);
      group.rows.push(i);
      if (c.publicationHash) {
        group.published ||= new Map();
        group.published.set(c.publicationHash, i);
      }
    }
    if (typeof c.uuid === 'string' && c.uuid) add(uuid, c.uuid, i);
    if (Number.isInteger(c.offset)) add(offset, c.offset, i);
    if (Array.isArray(c.offsets)) for (const o of new Set(c.offsets)) if (Number.isInteger(o) && o !== c.offset) add(offset, o, i);
    if (Number.isInteger(c.ordinal)) add(ordinal, c.ordinal, i);
    if (c.legacy_submit_id && item.session) add(legacy, JSON.stringify([item.session, c.legacy_submit_id]), i);
  }
  const used = new Set(), gaps = Array.from({ length: result.length + 1 }, () => null);
  const prefix = []; let high = -Infinity;
  for (const item of result) { const t = Date.parse(item.at); if (Number.isFinite(t)) high = Math.max(high, t); prefix.push(high); }
  let serial = 0;
  for (const entry of entries) {
    const row = sentRow(entry, thread);
    if (!row) continue;
    const coord = entry.transcript_record || thread._receipt_transcript_records?.[entry.submit_id] || null;
    const session = entry.to ? sessions.get(entry.to) : null;
    const fallback = entry.receipt_binding?.cli_session_id || entry.receipt_binding?.agy_conversation_id || session?.cli_session_id || session?.agy_conversation_id || null;
    const target = coord && !coord.conversation_id && !coord.session_id && fallback ? { ...coord, conversation_id: fallback } : coord;
    let matched;
    if (entry._file_delivery) {
      const candidates = legacy.get(JSON.stringify([entry.to, entry.submit_id]));
      if (candidates?.length === 1 && !used.has(candidates[0])) matched = candidates[0];
    } else if (target && !(entry.attachments?.length && fileDeliveryAdapter(session?.cli)) && bindingCompatibleWithSession(entry, session)) {
      const candidates = new Set();
      if (typeof target.uuid === 'string' && target.uuid) for (const i of uuid.get(target.uuid) || []) candidates.add(i);
      const list = Number.isInteger(target.offset) ? offset.get(target.offset) : Number.isInteger(target.ordinal) ? ordinal.get(target.ordinal) : null;
      for (const i of list || []) candidates.add(i);
      for (const i of [...candidates].sort((a, b) => a - b)) {
        if (stats) stats.receiptCandidates++;
        const item = result[i];
        if (!used.has(i) && (!entry.to || !item.session || item.session === entry.to) && matchTranscriptRecord(item, target)) { matched = i; break; }
      }
    }
    if (!target && !entry._file_delivery && session?.transport === 'native' && session.session_instance
        && (echoMode(session.cli) === 'turn' || entry.source === 'user' || (entry.source === 'card' && row.card))
        && entry.receipt_binding?.session_instance === session.session_instance && bindingCompatibleWithSession(entry, session)
        && row.text && !row.attachments?.length) {
      const cardHash = row.card && entry.source === 'card' ? followHash(
        splitFollowTrailer(entry.text).trailer || stripStyleTrailer(entry.visible_text || entry.text).trim()
      ) : null;
      const key = nativeDisplayKey(session, row, entry.receipt_binding.native_turn_id, undefined, cardHash);
      const group = nativeTurns.get(key);
      if (group) {
        // Prefer the exact receipt over an earlier identical input.
        const trailer = group.published && splitFollowTrailer(entry.text).trailer;
        const exact = trailer ? group.published.get(followHash(trailer)) : undefined;
        if (exact !== undefined && !used.has(exact)) matched = exact;
        else {
          while (group.next < group.rows.length && used.has(group.rows[group.next])) group.next++;
          if (group.next < group.rows.length) matched = group.rows[group.next++];
        }
      }
    }
    if (matched !== undefined) {
      used.add(matched);
      result[matched] = matchedRow(result[matched], entry, thread);
      continue;
    }
    const parsed = Date.parse(row.at), time = Number.isFinite(parsed) ? parsed : -Infinity;
    let lo = 0, hi = result.length;
    if (Number.isFinite(parsed)) while (lo < hi) { if (stats) stats.placementSteps++; const mid = (lo + hi) >>> 1; if (prefix[mid] > parsed) hi = mid; else lo = mid + 1; }
    else lo = result.length;
    let tree = gaps[lo];
    const place = Number.isFinite(parsed) ? firstGreater(tree, parsed, stats) : -1;
    const [a, b] = split(tree, place < 0 ? size(tree) : place);
    // Deterministic pseudo-random priorities keep the tree balanced without global state.
    serial++; let priority = serial; priority = Math.imul(priority ^ (priority >>> 16), 0x45d9f3b); priority = Math.imul(priority ^ (priority >>> 16), 0x45d9f3b); priority = (priority ^ (priority >>> 16)) >>> 0;
    gaps[lo] = join(join(a, { row, time, priority, size: 1, max: time, left: null, right: null }), b);
  }
  const out = [];
  for (let i = 0; i <= result.length; i++) { flatten(gaps[i], out); if (i < result.length) out.push(result[i]); }
  return out.map(finalizeRow);
}

module.exports = { mergeDurableSentItems, deliveredAt, sentInputs, bindingCompatibleWithSession, fileDeliveryAdapter };

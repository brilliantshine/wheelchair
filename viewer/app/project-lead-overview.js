'use strict';

// A compact, bounded overview of one thread for the native project-lead tool. Recent history comes only
// from an existing, validated public chat cache entry; this module never assembles chat or reads transcripts.
const { appError } = require('./state.js');

const LIMITS = {
  title: 1000,
  status: 500,
  waiting: 25,
  waitingText: 500,
  cards: 25,
  cardTitle: 300,
  queued: 10,
  queuedText: 1000,
  contextBytes: 16 * 1024,
  attachments: 50,
  recent: 30,
  recentText: 4000,
  responseBytes: 450 * 1024,
};
const HISTORY_BUDGET_MS = 3000;
const STATUS_BUDGET_MS = 2000;
const ELLIPSIS = '…';
const CHAT_TYPES = ['human', 'assistant', 'context'];

// Clip to at most `max` code points, never splitting a surrogate pair.
function clipChars(value, max) {
  if (typeof value !== 'string' || value.length <= max) return value;
  let index = 0, cut = 0;
  for (let count = 0; index < value.length; count++) {
    if (count === max) return value.slice(0, cut) + ELLIPSIS;
    if (count === max - 1) cut = index;
    index += value.codePointAt(index) > 0xffff ? 2 : 1;
  }
  return value;
}

// Clip to at most `max` UTF-8 bytes, cutting at a character boundary.
function clipBytes(value, max) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') <= max) return value;
  const bytes = Buffer.from(value, 'utf8');
  let end = max - Buffer.byteLength(ELLIPSIS, 'utf8');
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString('utf8') + ELLIPSIS;
}

// Settle a step within `ms`. The abandoned promise keeps running but cannot become an unhandled rejection.
function within(start, ms) {
  let pending;
  try { pending = Promise.resolve(start()); } catch (error) { pending = Promise.reject(error); }
  pending.catch(() => {});
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve({ timedOut: true }), ms); });
  return Promise.race([pending.then((value) => ({ value }), (error) => ({ error })), deadline]).finally(() => clearTimeout(timer));
}

function firstLine(value) {
  return typeof value === 'string' && value.trim() ? value.split('\n').find((line) => line.trim()) ?? null : null;
}

function cardTitle(card) {
  for (const value of [card.question, card.title]) if (typeof value === 'string' && value.trim()) return value;
  return firstLine(card.text) ?? firstLine(card.label) ?? firstLine(card.summary) ?? null;
}

const unavailable = (reason) => ({ history: { status: 'unavailable', reason }, items: [] });

// The thread page reads the compact latest page and the browser asks for gzip; the full chat read is the
// fallback. Exact keys only, in this order: no scan of the cache, and pending variants are never read.
function cachedEntry(hub, id) {
  const entries = hub.chatCache?.entries;
  if (!entries) return null;
  const { chatCacheKey } = require('./chat-cache.js');
  const latest = require('./compact.js').normalizeQuery(new URLSearchParams({ compact: '1' }));
  for (const [compact, encoding, source] of [[latest, 'gzip', 'compact'], [latest, 'identity', 'compact'], [undefined, 'gzip', 'full'], [undefined, 'identity', 'full']]) {
    const entry = entries.get(chatCacheKey(id, compact, encoding));
    if (entry) return { entry, encoding, source };
  }
  return null;
}

// The stored bytes are already bounded by the cache's own size limit; check them before decoding.
function decodeBody(entry, encoding) {
  const bytes = entry.bodyBytes;
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return null;
  try {
    const raw = encoding === 'gzip' ? require('node:zlib').gunzipSync(bytes) : Buffer.from(bytes);
    return JSON.parse(raw.toString('utf8'));
  } catch { return null; }
}

// Validation uses only in-memory proofs: the entry has not expired, the unlocked snapshot is the very object the
// entry was built from, and the cache's own dynamic proof (parsed transcripts still in memory) holds. It never
// reads a transcript, the sent spill or the machine, so a cold or evicted source is stale rather than reloaded.
async function cachedHistory(hub, id, snapshot, policy, budgetMs) {
  const found = cachedEntry(hub, id);
  const entry = found?.entry;
  if (!entry?.bodyBytes || !entry.deps) return unavailable('not-loaded');
  const now = typeof hub.now === 'function' ? hub.now() : Date.now();
  if (entry.expiresAt !== null && entry.expiresAt !== undefined && now >= entry.expiresAt) return unavailable('stale');
  const ref = entry.deps.threadRef;
  const expected = ref instanceof WeakRef ? ref.deref() : ref;
  if (!snapshot || !expected || snapshot !== expected) return unavailable('stale');
  const { isDynamicProofCurrent } = require('./chat-cache.js');
  const check = await within(() => isDynamicProofCurrent(hub, id, snapshot, { ...entry.deps, expiresAt: entry.expiresAt }, hub.assistantNotices), budgetMs);
  if (check.timedOut || check.error) return unavailable('timed-out');
  if (check.value !== true) return unavailable('stale');
  const { source } = found;
  const body = decodeBody(entry, found.encoding);
  if (!body || typeof body !== 'object') return unavailable('stale');
  let all;
  if (source === 'compact') {
    if (!body.page || typeof body.page !== 'object' || !Array.isArray(body.page.rows)) return unavailable('stale');
    all = body.page.rows.filter((row) => row?.item && typeof row.item === 'object').map((row) => row.item);
  } else {
    if (!Array.isArray(body.items)) return unavailable('stale');
    all = body.items;
  }
  if (body.thread && (body.thread.id !== id || !policy.include(body.thread))) return unavailable('stale');
  const cutoff = policy.filterImported ? Date.parse((body.thread || snapshot)?.imported?.at) : NaN;
  const relevant = all.filter((item) => {
    if (!CHAT_TYPES.includes(item?.type)) return false;
    if (!Number.isFinite(cutoff)) return true;
    const when = Date.parse(item.at);
    return !Number.isFinite(when) || when >= cutoff;
  });
  let items;
  if (policy.cleanChat) {
    items = [];
    for (let i = relevant.length - 1; i >= 0 && items.length < LIMITS.recent; i--) {
      const cleaned = await policy.cleanChat([relevant[i]]);
      if (Array.isArray(cleaned) && cleaned.length === 1 && CHAT_TYPES.includes(cleaned[0]?.type)) items.push(cleaned[0]);
    }
    items.reverse();
  } else items = relevant.slice(-LIMITS.recent);
  // A compact page holds only the newest rows; when it has older rows and too few eligible items, say so.
  const truncated = source === 'compact' && body.page.older != null && items.length < LIMITS.recent;
  return { history: { status: truncated ? 'partial' : 'complete', source }, items };
}

async function overview(hub, input, policy, options = {}) {
  const historyBudgetMs = options.historyBudgetMs ?? HISTORY_BUDGET_MS;
  const statusBudgetMs = options.statusBudgetMs ?? STATUS_BUDGET_MS;
  const id = input.thread;
  if (!id || typeof id !== 'string') throw appError(400, 'thread is required');
  await policy.target(id);
  const { threadRow, threadDetail } = require('./assistant-actions.js');
  const views = require('./views.js');
  // Every plan-status lookup shares one deadline; an abandoned or failed lookup yields its fallback.
  const statusDeadline = Date.now() + statusBudgetMs;
  const raceStatus = async (target, lookup, fallback) => {
    const outcome = await within(() => views.currentStatus(hub, target, lookup), Math.max(0, statusDeadline - Date.now()));
    return outcome.timedOut || outcome.error ? fallback : outcome.value;
  };
  const list = await require('./routes.js').listThreads(hub, true, {
    include: (t) => t.id === id && policy.include(t),
    currentStatus: (target) => raceStatus(target, { list: true }, null),
  });
  const summary = list.find((row) => row.id === id);
  if (!summary) throw appError(404, 'thread not found');
  const snapshot = hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.thread(id);
  if (!snapshot || !policy.include(snapshot)) throw appError(404, 'thread not found');
  const currentStatus = (target) => raceStatus(target, undefined, summary.last_status);
  const { row, cleanedCards } = await threadRow(hub, policy, summary, snapshot, { currentStatus });
  const detail = await threadDetail(hub, policy, snapshot);
  const { history, items } = await cachedHistory(hub, id, snapshot, policy, historyBudgetMs);

  const clipped = new Set();
  const omitted = {};
  const clip = (field, value, max) => {
    const out = clipChars(value, max);
    if (out !== value) clipped.add(field);
    return out;
  };
  const bound = (field, values, max) => {
    if (values.length > max) omitted[field] = values.length - max;
    return values.slice(0, max);
  };

  const url = `/wheelchair/app/thread?id=${id}`;
  const result = {
    id,
    title: clip('title', row.title ?? null, LIMITS.title),
    last_status: clip('last_status', row.last_status ?? null, LIMITS.status),
    lead_live: row.lead_live,
    ...(row.archived !== undefined ? { archived: row.archived } : {}),
    url,
    note: `The thread page (${url}) shows the history available there; \`wc.js project-lead thread ${id}\` is the full read.`,
  };

  const waitingRows = Array.isArray(row.waiting) ? row.waiting : [];
  result.waiting = bound('waiting', waitingRows, LIMITS.waiting).map((w) => ({ id: w.id, kind: w.kind, text: clip('waiting.text', w.text, LIMITS.waitingText) }));
  const waitingIds = new Set(waitingRows.map((w) => w.id));

  const cards = Array.isArray(cleanedCards) ? cleanedCards.filter((card) => card && typeof card === 'object') : [];
  const byId = new Map(cards.map((card) => [card.id, card]));
  const seen = new Set();
  const ordered = [];
  for (const w of waitingRows) {
    const card = byId.get(w.id);
    if (card && !seen.has(card)) { seen.add(card); ordered.push(card); }
  }
  for (const card of cards) if (!seen.has(card)) { seen.add(card); ordered.push(card); }
  result.cards = bound('cards', ordered, LIMITS.cards).map((card) => ({ id: card.id, kind: card.kind, title: clip('cards.title', cardTitle(card), LIMITS.cardTitle) }));

  const queued = Array.isArray(detail.queued) ? detail.queued : [];
  result.queued = bound('queued', queued, LIMITS.queued).map((text) => typeof text === 'string' ? clip('queued', text, LIMITS.queuedText) : text);

  if (typeof detail.context === 'string') {
    result.context = clipBytes(detail.context, LIMITS.contextBytes);
    if (result.context !== detail.context) clipped.add('context');
  }
  if (detail.attachments.length) result.attachments = bound('attachments', detail.attachments, LIMITS.attachments);

  result.recent = items.map((item) => {
    const out = { type: item.type };
    for (const key of ['at', 'session', 'by']) if (item[key] !== undefined) out[key] = item[key];
    for (const key of ['text', 'visible_text']) if (typeof item[key] === 'string') out[key] = clip(`recent.${key}`, item[key], LIMITS.recentText);
    if (Array.isArray(item.attachments)) out.attachments = item.attachments;
    return out;
  });
  result.history = history;

  // Fit the serialized response: drop oldest history first, then queue texts, then cards that are not waiting.
  const finish = () => {
    const out = { ...result };
    if (Object.keys(omitted).length) out.omitted = { ...omitted };
    if (clipped.size) out.clipped = [...clipped];
    return out;
  };
  const drop = (field) => { omitted[field] = (omitted[field] || 0) + 1; };
  let response = finish();
  while (Buffer.byteLength(JSON.stringify(response), 'utf8') > LIMITS.responseBytes) {
    if (result.recent.length) {
      result.recent.shift();
      drop('recent');
      result.history = { status: 'partial', source: history.source };
    } else if (result.queued.length) {
      result.queued.pop();
      drop('queued');
    } else {
      const index = result.cards.findLastIndex((card) => !waitingIds.has(card.id));
      if (index === -1) break;
      result.cards.splice(index, 1);
      drop('cards');
    }
    response = finish();
  }
  return response;
}

module.exports = { overview, clipChars, clipBytes, LIMITS, HISTORY_BUDGET_MS, STATUS_BUDGET_MS };

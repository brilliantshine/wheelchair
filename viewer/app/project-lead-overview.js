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
  peerLog: 10,
  peerLogText: 500,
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
function cachedEntries(hub, id) {
  const entries = hub.chatCache?.entries;
  if (!entries) return [];
  const { chatCacheKey } = require('./chat-cache.js');
  const latest = require('./compact.js').normalizeQuery(new URLSearchParams({ compact: '1' }));
  const found = [];
  for (const [compact, encoding, source] of [[latest, 'gzip', 'compact'], [latest, 'identity', 'compact'], [undefined, 'gzip', 'full'], [undefined, 'identity', 'full']]) {
    const entry = entries.get(chatCacheKey(id, compact, encoding));
    if (entry) found.push({ entry, encoding, source });
  }
  return found;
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

// Check one entry with in-memory proofs only: the entry has not expired, the unlocked snapshot is the very object the
// entry was built from, and the cache's own dynamic proof (parsed transcripts still in memory) holds. It never reads a
// transcript, the sent spill or the machine, so a cold or evicted source is stale rather than reloaded. The delegation
// lookup reuses the polling rows this request already scanned, so the proof makes no hub-wide scan. Returns the
// decoded body and its items, or `{ failed: 'stale' | 'timed-out' }`.
async function checkEntry(hub, id, snapshot, policy, found, ms, pollingThreads) {
  const { entry, source } = found;
  const now = typeof hub.now === 'function' ? hub.now() : Date.now();
  if (entry.expiresAt !== null && entry.expiresAt !== undefined && now >= entry.expiresAt) return { failed: 'stale' };
  const ref = entry.deps.threadRef;
  const expected = ref instanceof WeakRef ? ref.deref() : ref;
  if (!snapshot || !expected || snapshot !== expected) return { failed: 'stale' };
  const { isDynamicProofCurrent } = require('./chat-cache.js');
  const check = await within(() => isDynamicProofCurrent(hub, id, snapshot, { ...entry.deps, expiresAt: entry.expiresAt }, hub.assistantNotices, { pollingThreads }), ms);
  if (check.timedOut || check.error) return { failed: 'timed-out' };
  if (check.value !== true) return { failed: 'stale' };
  const body = decodeBody(entry, found.encoding);
  if (!body || typeof body !== 'object') return { failed: 'stale' };
  let all;
  if (source === 'compact') {
    if (!body.page || typeof body.page !== 'object' || !Array.isArray(body.page.rows)) return { failed: 'stale' };
    all = body.page.rows.filter((row) => row?.item && typeof row.item === 'object').map((row) => row.item);
  } else {
    if (!Array.isArray(body.items)) return { failed: 'stale' };
    all = body.items;
  }
  if (body.thread && (body.thread.id !== id || !policy.include(body.thread))) return { failed: 'stale' };
  return { body, all };
}

// Try the exact keys in order and use the first entry that passes every proof. The proofs share one budget.
// Without this request's polling rows no proof runs: the proof would otherwise scan every thread.
async function cachedHistory(hub, id, snapshot, policy, budgetMs, pollingThreads) {
  if (!Array.isArray(pollingThreads)) return unavailable('not-loaded');
  const deadline = Date.now() + budgetMs;
  let existed = false, timedOut = false, chosen = null;
  for (const found of cachedEntries(hub, id)) {
    if (!found.entry.bodyBytes || !found.entry.deps) continue;
    existed = true;
    const checked = await checkEntry(hub, id, snapshot, policy, found, Math.max(0, deadline - Date.now()), pollingThreads);
    if (checked.failed === 'timed-out') timedOut = true;
    if (!checked.failed) { chosen = { ...checked, source: found.source }; break; }
  }
  if (!chosen) return unavailable(timedOut ? 'timed-out' : existed ? 'stale' : 'not-loaded');
  const { body, all, source } = chosen;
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
  // A live lead's transcript can advance without a page read, so cached history is only as of the hub's last
  // proved read of those transcripts: the oldest provedAt, which chat.js sets only when a machine reply confirmed
  // the stored entry (a fallback after a failed read moves lastRead, never provedAt). It is left out when any live
  // lead has no proved time. Live is the complement of the chat read's `ended` (chat.js). No machine call or
  // transcript read is made here.
  const live = (snapshot.sessions || []).filter((session) => session?.role === 'lead' && !(session.live === false && session.ended_at));
  if (live.length) {
    const times = live.map((session) => hub.transcripts?.get(`${snapshot.machine}/${session.name}`)?.provedAt);
    const history = { status: 'partial', source, reason: 'as-of' };
    if (times.every((time) => Number.isFinite(time))) history.as_of = new Date(Math.min(...times)).toISOString();
    return { history, items };
  }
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
  // The list's own scan of the polling rows, kept for the history proof's delegation lookup.
  let pollingThreads;
  const list = await require('./routes.js').listThreads(hub, true, {
    include: (t) => t.id === id && policy.include(t),
    onPollingThreads: (rows) => { pollingThreads = rows; },
    currentStatus: (target) => raceStatus(target, { list: true }, null),
  });
  const summary = list.find((row) => row.id === id);
  if (!summary) throw appError(404, 'thread not found');
  const snapshot = hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.thread(id);
  if (!snapshot || !policy.include(snapshot)) throw appError(404, 'thread not found');
  const currentStatus = (target) => raceStatus(target, undefined, summary.last_status);
  const { row, cleanedCards } = await threadRow(hub, policy, summary, snapshot, { currentStatus });
  const detail = await threadDetail(hub, policy, snapshot);
  const { history, items } = await cachedHistory(hub, id, snapshot, policy, historyBudgetMs, pollingThreads);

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

  // Peer history comes from the cleaned row, as in the thread read: the newest entries, with texts clipped.
  const peerRows = Array.isArray(row.peer_log) ? row.peer_log : [];
  if (peerRows.length) {
    if (peerRows.length > LIMITS.peerLog) omitted.peer_log = peerRows.length - LIMITS.peerLog;
    result.peer_log = peerRows.slice(-LIMITS.peerLog).map((entry) => entry && typeof entry === 'object' && typeof entry.text === 'string' ? { ...entry, text: clip('peer_log.text', entry.text, LIMITS.peerLogText) } : entry);
  }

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

  // Fit the serialized response: drop oldest history first, then queue texts, then the oldest peer history, then
  // cards that are not waiting.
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
      // Trimming makes history partial; any as-of reason and time still apply.
      result.history = { ...history, status: 'partial' };
    } else if (result.queued.length) {
      result.queued.pop();
      drop('queued');
    } else if (result.peer_log?.length) {
      result.peer_log.shift();
      drop('peer_log');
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

'use strict';

// Spec "How the app reads and drives a session": transcript-to-chat assembly.
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { publicQueues, publicSession } = require('./sessions.js');
const { privateFields: privateCompletionFields } = require('./completion-merges.js');
const { PRIVATE_THREAD_FIELDS: privateLeadInputFields } = require('./lead-input.js');

const rounds = require('./rounds.js');
const connectors = require('../../connectors');
const { mergeDurableSentItems, sentInputs, bindingCompatibleWithSession, fileDeliveryAdapter } = require('./chat-sent.js');
const { textOf, unwrap, stripStyleTrailer, cardBubble, stripPrivateChatFields, matchTranscriptRecord, memoryCall } = require('../../connectors/hub-common');
const followThrough = require('./follow-through-publication.js');

function transcriptItems(cli, raw, thread, sessionName) {
  const parser = connectors.manifest(cli) && connectors.hub(cli).parseChat;
  return parser ? parser(raw, thread, sessionName) : [{ type: 'notice', text: `This session's CLI (${cli}) has no transcript reader.`, at: new Date(0).toISOString() }];
}

// The machine service keeps each session's transcript copy (a Claude Stop hook or a bound
// Codex rollout tells it where the source is), so the hub reads it from there; the hub's own
// record never learns the path.
// Report reads never use the chat cache, so they cannot return a stale message.
async function sessionTranscript(hub, thread, session, { strict = false, timeout = 5000 } = {}) {
  if (strict) {
    let timer;
    const controller = new AbortController();
    try {
      return await Promise.race([
        (async () => {
          const result = await hub.client.passThrough(thread.machine, `/v1/sessions/${encodeURIComponent(session.name)}/transcript`, 'GET', undefined, timeout, controller.signal);
          if (result.status !== 404 && (result.status < 200 || result.status >= 300)) throw new Error('machine refused transcript');
          if (result.status !== 404 && result.body?.data) return result.body.data;
          return session.transcript_path ? fs.readFile(session.transcript_path, 'utf8') : '';
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('machine timeout')); }, timeout); }),
      ]);
    } finally { clearTimeout(timer); controller.abort(); }
  }
  const route = `/v1/sessions/${encodeURIComponent(session.name)}/transcript`;
  try {
    const result = await hub.call(thread.machine, route, 'GET');
    if (result?.data) return result.data;
  } catch { /* fall back to the local file */ }
  if (!session.transcript_path) return '';
  return fs.readFile(session.transcript_path, 'utf8').catch(() => '');
}

const endedCheckedAt = new WeakMap();
const ENDED_REVALIDATE_MS = 30_000;
const EMPTY_HASH = createHash('sha256').update('').digest('hex');
const publishedReads = new WeakMap();
const parsedPublication = new WeakMap();
const parsedFollowUpdates = new WeakMap();
let readSequence = 0;
const sessionRows = new WeakMap();

function attachSession(row, name) {
  if (row.session === name) return row;
  const cached = sessionRows.get(row);
  if (cached?.session === name) return cached;
  const value = Object.freeze({ ...row, session: row.session || name });
  if (Object.isFrozen(row)) sessionRows.set(row, value);
  return value;
}

function parsedKeyOf(session, thread) {
  const conversation = session.transport === 'native' ? session.cli_session_id : null;
  return session.cli + JSON.stringify([thread.parent, thread.parent_title, conversation]);
}

// An appended input may add visibility without changing any cached turn. Only a change
// to a trailer already seen in this transcript invalidates the parse.
function compatibleParse(entry, parsedKey, thread) {
  if (entry?.parsedKey !== parsedKey) return false;
  for (const [hash, show] of parsedPublication.get(entry) || []) {
    if (thread.follow_publication?.[hash] !== show) return false;
  }
  for (const [submitId, expected] of parsedFollowUpdates.get(entry) || []) {
    if ((thread._follow_update_publications?.[submitId] ?? null) !== expected) return false;
  }
  return true;
}

function trackPublication(thread, publication, followUpdates) {
  return {
    ...thread,
    collectPublication(hash, show) { publication.set(hash, show); },
    ...(followUpdates ? { collectFollowUpdate(submitId, hash) { followUpdates.set(submitId, hash); } } : {}),
  };
}

// A trailer can reach the transcript after `thread` was read. Its visibility is saved before the
// submit, so a transcript carrying one is parsed against the newest saved record.
async function publicationView(hub, thread, raw, checkPrior = false) {
  const hasMarker = raw.includes('[wc:follow-through]') || raw.includes('[wc:follow-update ');
  if ((!checkPrior && !hasMarker) || typeof hub.readSnapshot !== 'function') return thread;
  const latest = await hub.readSnapshot(thread.id, { locked: false }).catch(() => null);
  if (!latest) return thread;
  const next = { ...thread };
  let changed = false;
  if (latest.follow_publication) { next.follow_publication = latest.follow_publication; changed = true; }
  if (latest._follow_update_publications) { next._follow_update_publications = latest._follow_update_publications; changed = true; }
  return changed ? next : thread;
}

async function parseCurrent(hub, thread, session, raw) {
  const view = await publicationView(hub, thread, raw);
  if (!thread.legacyFileDelivery || typeof hub.readSnapshot !== 'function') {
    return module.exports.transcriptItems(session.cli, raw, view, session.name);
  }
  // Local-file fallback can also observe a paste after the initial snapshot.
  const latest = await hub.readSnapshot(thread.id, { locked: false }).catch(() => null);
  const current = latest?.sessions.find(candidate => candidate.name === session.name);
  if (!current) return [];
  const legacyFileDelivery = legacyFileDeliveryView(fileDeliveryAdapter(session.cli), latest, current, await sentInputs(hub, latest));
  return module.exports.transcriptItems(session.cli, raw, { ...view, legacyFileDelivery }, session.name);
}

async function readLocalFallback(hub, session, store, key, expectedEntry, thread, parsedKey, now) {
  if (!session.transcript_path) return null;
  const text = await fs.readFile(session.transcript_path, 'utf8').catch(() => '');
  const latest = store.get(key);
  if (latest !== expectedEntry) {
    if (compatibleParse(latest, parsedKey, thread)) {
      latest.lastRead = now();
      return { items: latest.parsed };
    }
    return { items: await parseCurrent(hub, thread, session, text) };
  }
  if (!text) return null;
  if (expectedEntry?.hash === EMPTY_HASH) store.delete(key);
  return { items: await parseCurrent(hub, thread, session, text) };
}

// Index receipt coordinates once; matching still uses the reconciliation predicate, including
// its conversation and turn guards, for every candidate.
function literalReceiptMatcher(targets) {
  const uuid = new Map(), offset = new Map(), ordinal = new Map();
  const add = (map, key, target) => { if (!map.has(key)) map.set(key, []); map.get(key).push(target); };
  for (const target of targets) {
    const coord = target.coord;
    if (typeof coord.uuid === 'string' && coord.uuid) add(uuid, coord.uuid, target);
    if (Number.isInteger(coord.offset)) add(offset, coord.offset, target);
    else if (Number.isInteger(coord.ordinal)) add(ordinal, coord.ordinal, target);
  }
  return turn => {
    const coord = turn.coord;
    if (!coord) return false;
    const candidates = new Set();
    if (typeof coord.uuid === 'string' && coord.uuid) for (const target of uuid.get(coord.uuid) || []) candidates.add(target);
    if (Number.isInteger(coord.offset)) for (const target of offset.get(coord.offset) || []) candidates.add(target);
    if (Array.isArray(coord.offsets)) for (const value of coord.offsets) for (const target of offset.get(value) || []) candidates.add(target);
    if (Number.isInteger(coord.ordinal)) for (const target of ordinal.get(coord.ordinal) || []) candidates.add(target);
    const item = { type: 'human', _transcript_record: coord };
    return [...candidates].find(target => matchTranscriptRecord(item, target.coord)) || null;
  };
}

function legacyFileDeliveryView(adapter, thread, session, sent) {
  if (thread.assistant || !adapter?.fileDeliveryView) return null;
  return adapter.fileDeliveryView(thread, session, sent, [...(session.queue || []), ...(thread.queues?.[session.name] || [])]);
}

function fileReferenceRedactors(thread, sessions, sent) {
  const adapters = new Map();
  const queued = sessions.flatMap(session => {
    const adapter = fileDeliveryAdapter(session.cli);
    if (!adapter) return [];
    adapters.set(session.name, adapter);
    return [...(session.queue || []), ...(thread.queues?.[session.name] || [])];
  });
  if (!adapters.size) return [];
  const correlations = new Map();
  for (const { _file_delivery: binding } of [...sent, ...queued]) {
    if (!binding || binding.thread !== thread.id) continue;
    const adapter = adapters.get(binding.session);
    if (!adapter) continue;
    if (!correlations.has(adapter)) correlations.set(adapter, new Set());
    correlations.get(adapter).add(binding.correlation);
  }
  return [...correlations].map(([adapter, known]) => adapter.redactFileReferences(known));
}

function redactChat(value, redactors) {
  if (typeof value === 'string') return redactors.reduce((text, redact) => redact(text), value);
  if (!value || typeof value !== 'object') return value;
  let result = value;
  for (const [key, field] of Object.entries(value)) {
    const redacted = redactChat(field, redactors);
    if (redacted === field) continue;
    if (result === value) result = Array.isArray(value) ? value.slice() : { ...value };
    result[key] = redacted;
  }
  return result;
}

async function sessionChatItemsWithProof(hub, thread, session, refreshes = 0) {
  const key = `${thread.machine}/${session.name}`;
  const route = `/v1/sessions/${encodeURIComponent(session.name)}/transcript`;
  const store = hub.transcripts ??= new Map();
  const adapter = connectors.manifest(session.cli) && connectors.hub(session.cli);
  const entries = await sentInputs(hub, thread);
  const legacy = legacyFileDeliveryView(adapter, thread, session, entries);
  const legacyKey = legacy && JSON.stringify(legacy);
  const targets = entries.filter(entry => !entry._file_delivery && entry.source === 'user' && entry.private !== true && Array.isArray(entry.attachments)
    && !(adapter?.fileDeliveryView && entry.attachments.length)
    && entry.to === session.name && bindingCompatibleWithSession(entry, session))
    .map(entry => {
      const coord = entry.transcript_record || thread._receipt_transcript_records?.[entry.submit_id];
      const fallback = entry.receipt_binding?.cli_session_id || entry.receipt_binding?.agy_conversation_id || session.cli_session_id || session.agy_conversation_id;
      if (!coord) return null;
      const bound = !coord.conversation_id && !coord.session_id && fallback ? { ...coord, conversation_id: fallback } : coord;
      return { coord: bound, text: typeof entry.raw_text === 'string' ? entry.raw_text : '' };
    }).filter(Boolean);
  thread = { ...thread, literalStructuredTurn: literalReceiptMatcher(targets), legacyFileDelivery: legacy };
  const receiptKey = '\0' + JSON.stringify(targets) + (legacyKey ? '\0' + legacyKey : '');
  const parsedKey = parsedKeyOf(session, thread) + receiptKey;
  const now = () => hub.now ? hub.now() : Date.now();
  const ended = session.live === false && Boolean(session.ended_at);
  const sequence = ++readSequence;
  try {
    const entry = store.get(key);
    if (ended && compatibleParse(entry, parsedKey, thread) && endedCheckedAt.has(entry) && now() - endedCheckedAt.get(entry) < ENDED_REVALIDATE_MS) {
      if (entry.hash === EMPTY_HASH) {
        const fallback = await readLocalFallback(hub, session, store, key, entry, thread, parsedKey, now);
        if (fallback) return { items: fallback.items, proved: false };
      }
      entry.lastRead = now();
      return { items: entry.parsed, proved: true };
    }
    const fullRoute = adapter?.createChatState ? route + '?tail=1' : route;
    const compatible = compatibleParse(entry, parsedKey, thread);
    const tailSeed = compatible && entry.state && entry.gen && Number.isSafeInteger(entry.end) ? entry : null;
    const conditional = compatible && entry.gen
      ? route + `?known=${encodeURIComponent(`${entry.gen}:${entry.end}`)}${adapter?.createChatState ? '&tail=1' : ''}${tailSeed ? `&offset=${entry.end}` : ''}`
      : fullRoute;
    const read = async route => {
      const result = await hub.call(thread.machine, route, 'GET');
      if (!legacy || typeof hub.readSnapshot !== 'function') return { result };
      // A paste can land after the request's first snapshot, even in a tail.
      // Load the current write-ahead evidence after reading the native rows.
      const latest = await hub.readSnapshot(thread.id, { locked: false }).catch(() => null);
      const current = latest?.sessions.find(candidate => candidate.name === session.name);
      if (!current) return {};
      const view = legacyFileDeliveryView(adapter, latest, current, await sentInputs(hub, latest));
      return JSON.stringify(view) === legacyKey ? { result } : { latest, current };
    };
    const refresh = ({ latest, current }) => current && refreshes < 2
      ? sessionChatItemsWithProof(hub, latest, current, refreshes + 1)
      : { items: [], proved: false };
    let fetched = await read(conditional);
    if (!Object.hasOwn(fetched, 'result')) return refresh(fetched);
    let { result } = fetched;
    if (result?.unchanged) {
      const current = store.get(key);
      if (
        current
        && compatibleParse(current, parsedKey, thread)
        && typeof current.gen === 'string'
        && current.gen.length > 0
        && typeof current.end === 'number'
        && current.gen === result.gen
        && current.end === result.end
      ) {
        if (current.hash === EMPTY_HASH) {
          const fallback = await readLocalFallback(hub, session, store, key, current, thread, parsedKey, now);
          if (fallback) return { items: fallback.items, proved: false };
        }
        current.lastRead = now();
        // The machine confirmed the stored entry: only a confirmed read advances provedAt, never a fallback.
        current.provedAt = now();
        if (ended) endedCheckedAt.set(current, now());
        return { items: current.parsed, proved: true };
      }
      fetched = await read(fullRoute);
      if (!Object.hasOwn(fetched, 'result')) return refresh(fetched);
      result = fetched.result;
    }
    if (typeof result?.data === 'string' && tailSeed && result.start !== 0) {
      const valid = result.start === tailSeed.end && result.gen === tailSeed.gen &&
        result.end === result.start + Buffer.byteLength(result.data) && (!result.data || result.data.endsWith('\n'));
      const view = valid ? await publicationView(hub, thread, result.data, Boolean(parsedPublication.get(tailSeed)?.size || parsedFollowUpdates.get(tailSeed)?.size)) : thread;
      const current = store.get(key);
      // A visibility change can affect previously rendered turns. Reparse from the start in that case.
      if (valid && current?.state && current.gen === result.gen && compatibleParse(current, parsedKey, view) && current.end >= result.start) {
        if (result.end <= current.end) {
          if (result.end === current.end) current.provedAt = now();
          return { items: current.parsed, proved: result.end === current.end };
        }
        // A concurrent poll may have applied some of this proved range already.
        const suffix = current.end === result.start ? result.data
          : Buffer.from(result.data).subarray(current.end - result.start).toString('utf8');
        const publication = parsedPublication.get(current) || new Map();
        const followUpdates = parsedFollowUpdates.get(current) || new Map();
        const parsed = adapter.appendChat(current.state, suffix, current.end, trackPublication(view, publication, followUpdates), session.name);
        const stored = { ...current, end: result.end, hash: null, parsed, lastRead: now(), provedAt: now() };
        if (publication.size) parsedPublication.set(stored, publication);
        if (followUpdates.size) parsedFollowUpdates.set(stored, followUpdates);
        publishedReads.set(stored, Math.max(sequence, publishedReads.get(current) || 0));
        store.set(key, stored);
        if (ended) endedCheckedAt.set(stored, now());
        return { items: parsed, proved: true };
      }
      fetched = await read(fullRoute);
      if (!Object.hasOwn(fetched, 'result')) return refresh(fetched);
      result = fetched.result;
    }
    if (typeof result?.data === 'string') {
      if (result.start !== 0 && result.start !== undefined) throw new Error('unproven transcript range');
      const view = await publicationView(hub, thread, result.data);
      const current = store.get(key);
      const currentCompatible = compatibleParse(current, parsedKey, view);
      if (current && publishedReads.get(current) > sequence &&
          (current.gen !== result.gen || !currentCompatible)) {
        return { items: currentCompatible ? current.parsed : [], proved: false };
      }
      if (currentCompatible && current.gen === result.gen && typeof current.end === 'number' && typeof result.end === 'number' && result.end < current.end) {
        current.lastRead = now();
        current.provedAt = now();
        if (ended) endedCheckedAt.set(current, now());
        return { items: current.parsed, proved: true };
      }
      if (result.data === '') {
        // Preserve an existing populated entry against a no-gen empty receipt,
        // and keep consulting local transcript_path before caching an empty result.
        if (currentCompatible && current.hash !== EMPTY_HASH && !result.gen) {
          current.lastRead = now();
          return { items: current.parsed, proved: false };
        }
        const fallback = await readLocalFallback(hub, session, store, key, current, thread, parsedKey, now);
        if (fallback) return { items: fallback.items, proved: false };
      }
      const hash = createHash('sha256').update(result.data).digest('hex');
      const publication = currentCompatible && current.hash === hash ? parsedPublication.get(current) || new Map() : new Map();
      const followUpdates = currentCompatible && current.hash === hash ? parsedFollowUpdates.get(current) || new Map() : new Map();
      const parseView = trackPublication(view, publication, followUpdates);
      let state;
      let parsed;
      if (currentCompatible && current.hash === hash) {
        state = current.state;
        parsed = current.parsed;
      } else if (adapter?.createChatState && result.data.endsWith('\n') && result.end === Buffer.byteLength(result.data) && (result.start === 0 || result.start === undefined)) {
        state = adapter.createChatState();
        parsed = adapter.appendChat(state, result.data, 0, parseView, session.name);
      } else parsed = module.exports.transcriptItems(session.cli, result.data, parseView, session.name);
      const stored = { gen: result.gen, end: result.end, hash, parsedKey, parsed, ...(state ? { state } : {}), lastRead: now(), provedAt: now(), thread: thread.id };
      if (publication.size) parsedPublication.set(stored, publication);
      if (followUpdates.size) parsedFollowUpdates.set(stored, followUpdates);
      publishedReads.set(stored, Math.max(sequence, publishedReads.get(current) || 0));
      store.set(key, stored);
      if (ended) endedCheckedAt.set(stored, now());
      return { items: parsed, proved: true };
    }
  } catch {
    /* the service may be down or the session unknown to it */
    const text = session.transcript_path ? await fs.readFile(session.transcript_path, 'utf8').catch(() => '') : '';
    if (text) {
      const hash = createHash('sha256').update(text).digest('hex');
      const current = store.get(key);
      if (current?.hash === hash && compatibleParse(current, parsedKey, thread)) {
        current.lastRead = now();
        return { items: current.parsed, proved: false };
      }
      return { items: await parseCurrent(hub, thread, session, text), proved: false };
    }
  }
  const entry = store.get(key);
  if (entry && entry.parsedKey.endsWith(receiptKey) && compatibleParse(entry, entry.parsedKey, thread)) { entry.lastRead = now(); return { items: entry.parsed, proved: false }; }
  const text = session.transcript_path ? await fs.readFile(session.transcript_path, 'utf8').catch(() => '') : '';
  if (text || !connectors.manifest(session.cli)) return { items: await parseCurrent(hub, thread, session, text), proved: false };
  return { items: [], proved: false };
}

async function sessionChatItems(hub, thread, session) {
  return (await sessionChatItemsWithProof(hub, thread, session)).items;
}

// A reviewer's or verifier's report is the last assistant message of its turn.
function lastAssistantText(cli, raw, turnId, entryId) {
  return connectors.manifest(cli) ? connectors.hub(cli).readReport(raw, { turn_id: turnId, entry_id: entryId }).text : '';
}

// Which cards the chat lists: live cards, plus a replaced verify progress card with gaps unless
// the next progress card re-posts the same pass (its last card stays as history). One reverse pass.
function chatCardSelector(cards, thread) {
  const kept = new Set();
  const current = new Set(require('./rounds.js').currentCards(thread).map(card => card.id));
  let nextProgress;
  for (let i = cards.length - 1; i >= 0; i--) {
    const card = cards[i];
    const repost = nextProgress && nextProgress.stage === 'verify' && nextProgress.pass === card.pass && ['fixing', 'clean'].includes(nextProgress.phase);
    if (!card.replaced || (card.kind === 'done' && !current.has(card.id)) || (card.kind === 'progress' && card.stage === 'verify' && Array.isArray(card.gaps) && !repost)) kept.add(card.id);
    if (card.kind === 'progress') nextProgress = card;
  }
  return (card) => kept.has(card.id);
}

// Threads from before an answered offer and a started build left the pin still carry them there.
function shownPins(thread) {
  const current = require('./rounds.js').currentCards(thread);
  const built = current.some((card) => card.kind === 'approval' && card.answered_action === 'start-building');
  const shownList = require('./round-start.js').listWaits;
  const saved = (thread.cards || []).filter(shownList);
  return [...Object.values(thread.pinned || {}).filter(card => !saved.some(item => item.id === card.id)), ...saved].filter((card) => {
    if (card.kind === 'deferred' && card.saved && !shownList(card)) return false;
    if (card.kind === 'progress') { const { activeProgress, doneBoundary } = require('./status.js'); if (!activeProgress(thread, doneBoundary(thread))) return false; }
    if (card.kind === 'offer') return (!thread.round || current.some(item => item.id === card.id)) && !current.find((item) => item.id === card.id)?.answered;
    if (card.kind === 'idea' && thread.round && !current.some(item => item.id === card.id)) return false;
    if (card.kind === 'idea') return !built;
    return true;
  });
}

// Lead-to-lead traffic as "Talked with" lines (no message text). Entries before an import cutoff
// drop first (the page's rule), then sent/received entries to one thread fold while each is within
// 30 minutes of the previous one for that thread; each limit entry is its own item. A folded item
// keeps its first entry's `at` (its place in the chat) and carries the newest entry's time as `last_at`.
const PEER_FOLD_MS = 30 * 60 * 1000;
function peerItems(thread) {
  const cutoff = thread.imported ? Date.parse(thread.imported.at) : NaN;
  const log = (Array.isArray(thread.peer_log) ? thread.peer_log : []).filter((entry) => {
    if (!entry || typeof entry.at !== 'string' || typeof entry.thread !== 'string') return false;
    const when = Date.parse(entry.at);
    return !Number.isFinite(when) || !Number.isFinite(cutoff) || when >= cutoff;
  });
  const out = [], open = new Map();
  for (const entry of log) {
    if (entry.direction === 'limit') { out.push({ type: 'peer', at: entry.at, thread: entry.thread, title: entry.title, limit: true }); continue; }
    if (entry.direction !== 'sent' && entry.direction !== 'received') continue;
    const last = open.get(entry.thread);
    const when = Date.parse(entry.at);
    if (last && Number.isFinite(when) && when - last.lastAt <= PEER_FOLD_MS) {
      last.item.count++; last.item.title = entry.title; last.item.last_at = entry.at; last.lastAt = when;
    } else {
      const item = { type: 'peer', at: entry.at, last_at: entry.at, thread: entry.thread, title: entry.title, count: 1 };
      out.push(item);
      open.set(entry.thread, { item, lastAt: when });
    }
  }
  return out;
}
function withPeerItems(items, thread) {
  const result = items.slice();
  for (const peer of peerItems(thread)) {
    const when = Date.parse(peer.at);
    const at = result.findIndex((item) => Date.parse(item.at) > when);
    if (at < 0) result.push(peer); else result.splice(at, 0, peer);
  }
  return result;
}

async function chat(hub, id) { return (await chatWithSnapshot(hub, id)).result; }

// The pull request a follow-up builds on, from the parent's round it came from.
function parentPr(parent, child) {
  if (!parent) return { parent_pr_url: null };
  const rounds = require('./rounds.js'), multi = require('./multi-repo.js').isMultiRepoThread(parent);
  const round = rounds.builtOn(parent, child);
  if (round.n !== rounds.number(parent)) {
    const prs = round.prs || [];
    return { parent_pr_url: (prs.find(pr => pr.repo === parent.multi_repo?.primary) || prs[0])?.pr_url || null, ...(multi ? { parent_prs: prs } : {}) };
  }
  return { parent_pr_url: require('./handoff.js').donePr(parent, { includeReplaced: true }), ...(multi ? { parent_prs: require('./cards.js').currentDone(parent)?.prs } : {}) };
}
const parentPrKey = (parent, child) => (parent ? JSON.stringify(parentPr(parent, child)) : null);

// Memory carries references to visible messages, so resolve them with the same
// transcript visibility and durable sent-item matching as conversation history.
async function visibleConversationItems(hub, thread) {
  const leads = (thread.sessions || []).filter(session => session.role === 'lead');
  const rows = await Promise.all(leads.map(async session => {
    const { items, proved } = await sessionChatItemsWithProof(hub, thread, session);
    return proved ? items.map(item => attachSession(item, session.name)) : [];
  }));
  const items = await mergeDurableSentItems(hub, thread, rows.flat());
  return items.filter(item => item.type === 'human' || item.type === 'assistant');
}

async function gatherDependencies(hub, id, { noticeIndex = hub.assistantNotices, prefetched, compact = false } = {}) {
  const prefetchedThread = prefetched?.forThread;
  let thread = prefetchedThread || (hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.threadSnapshot(id));
  const views = require('./views.js');
  let slugPersisted = true;
  if (!(prefetched?.slugChecked && prefetchedThread === thread)) {
    const slug = await views.discoverSlug(thread, hub);
    if (slug) {
      const persisted = await views.recordSlug(hub, structuredClone(thread), slug);
      if (persisted) thread = hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.threadSnapshot(id);
      else { thread = { ...thread, slug }; slugPersisted = false; }
    }
  }
  const canUsePrefetched = Boolean(prefetchedThread && thread === prefetchedThread);
  const leadSessions = (thread.sessions || []).filter((item) => item.role === 'lead');
  let sessionParsed;
  let sessionProved;
  if (canUsePrefetched && prefetched.sessionParsed !== undefined) {
    sessionParsed = prefetched.sessionParsed;
    sessionProved = Array.isArray(prefetched.sessionProved) && prefetched.sessionProved.length === leadSessions.length
      ? prefetched.sessionProved
      : leadSessions.map(() => false);
  } else {
    const sessionResults = await Promise.all(leadSessions.map((session) => sessionChatItemsWithProof(hub, thread, session)));
    sessionParsed = sessionResults.map((entry) => entry.items);
    sessionProved = sessionResults.map((entry) => entry.proved);
  }
  const sentEntries = await sentInputs(hub, thread);
  const hasStructuredPublication = sentEntries.some(entry => {
    const text = entry._file_delivery?.payload ?? entry.text;
    return (Array.isArray(entry.attachments) || typeof entry.raw_text === 'string' || Boolean(entry.attribution))
      && typeof text === 'string' && text.includes('[wc:follow-through]');
  });
  const mergeThread = hasStructuredPublication ? await publicationView(hub, thread, '[wc:follow-through]') : thread;
  // A publication recorded while transcripts were being read must govern both
  // their parsed replies and the subsequently merged receipts.
  if (JSON.stringify(mergeThread.follow_publication || {}) !== JSON.stringify(thread.follow_publication || {})) {
    const refreshed = await Promise.all(leadSessions.map(session => sessionChatItemsWithProof(hub, mergeThread, session)));
    sessionParsed = refreshed.map(entry => entry.items);
    sessionProved = refreshed.map(entry => entry.proved);
  }
  const items = await mergeDurableSentItems(hub, mergeThread, sessionParsed.flatMap((rows, index) =>
    rows.map(item => attachSession(item, leadSessions[index].name))), undefined, sentEntries);
  // A draft can be saved and read back after `thread` was taken, so compare with the newest record too.
  const latest = hub.readSnapshot && items.some((item) => item.type === 'tool')
    ? await hub.readSnapshot(id, { locked: false }).catch(() => null) : null;
  const reports = followThrough.savedReports(thread, latest);
  const settingsStore = require('./settings.js');
  const settings = canUsePrefetched && prefetched.settings !== undefined
    ? prefetched.settings
    : await settingsStore.load(hub);
  let notices = null;
  let noticeVersion = null;
  let noticesFromIndex = false;
  if (thread.assistant) {
    if (noticeIndex?.isReady()) {
      if (!compact) notices = noticeIndex.list();
      noticeVersion = noticeIndex.version;
      noticesFromIndex = true;
    } else if (!compact) {
      const collected = [];
      for (const source of await hub.allThreads()) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(source.id)) continue;
        collected.push(...(source._assistant_notices || []).map(entry => ({ ...entry, thread: source.id })));
      }
      collected.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.id || '').localeCompare(String(b.id || '')) || String(a.thread || '').localeCompare(String(b.thread || '')));
      notices = collected;
    }
  } else if (thread.project_lead) {
    notices = (thread._project_lead_notices || []).map((entry) => ({
      type: 'notice',
      id: entry.id,
      at: entry.ts,
      kind: entry.kind,
      thread: entry.thread_id,
      title: entry.thread_title,
      target_finish_label: entry.target_finish_label,
      summary: entry.summary,
      text: `Finished: ${entry.thread_title || 'Untitled thread'}${entry.target_finish_label ? ' — ' + entry.target_finish_label : ''}`,
    })).concat(require('./project-schedule.js').runLines(thread, hub.now?.() ?? Date.now()));
  }
  const parent = canUsePrefetched && prefetched.parent !== undefined
    ? prefetched.parent
    : (thread.parent ? await (hub.readSnapshot ? hub.readSnapshot(thread.parent, { locked: false }) : hub.threadSnapshot(thread.parent)).catch(() => null) : null);
  const isSpecial = require('./assistant.js').special(thread);
  const canReadDelegation = !isSpecial && typeof hub?.threadSnapshot === 'function' && typeof hub?.allThreads === 'function';
  const projectLeadDelegation = canReadDelegation
    ? (canUsePrefetched && prefetched.projectLeadDelegation !== undefined
      ? prefetched.projectLeadDelegation
      : await require('./project-delegation.js').publicForTarget(hub, id))
    : null;
  const planStatus = canUsePrefetched && prefetched.planStatus !== undefined
    ? prefetched.planStatus
    : await views.currentStatus(hub, thread);
  const board = canUsePrefetched && prefetched.board !== undefined
    ? prefetched.board
    : (!isSpecial ? (!thread.project || typeof hub.machines !== 'function' ? { groups: [], group: null, group_explicit: false } : await require('./boards.js').getThreadGroup(hub, thread)) : undefined);
  const documents = canUsePrefetched && prefetched.documents !== undefined
    ? prefetched.documents
    : await require('./documents.js').list(thread, hub);
  const earlierRounds = require('./rounds.js').earlier(thread).length ? await require('./documents.js').earlierRounds(thread, hub) : null;
  const packageParts = canUsePrefetched && prefetched.packageParts !== undefined
    ? prefetched.packageParts
    : await require('./packages.js').archivePartWarnings(hub, thread);
  return {
    thread,
    slugPersisted,
    leadSessions,
    sessionParsed,
    sessionProved,
    items,
    fileReferenceRedactors: fileReferenceRedactors(thread, leadSessions, sentEntries),
    reports,
    settings,
    notices,
    noticeVersion,
    noticesFromIndex,
    compact,
    parent,
    isSpecial,
    projectLeadDelegation,
    planStatus,
    board,
    documents,
    earlierRounds,
    packageParts,
  };
}

function assembleChatFromDeps(hub, deps, sample) {
  const { thread, sessionParsed, settings, notices, parent, isSpecial, planStatus, board, documents, earlierRounds } = deps;
  const now = sample?.now !== undefined ? sample.now : (typeof hub.now === 'function' ? hub.now() : Date.now());
  const frozen = sample?.frozen !== undefined ? sample.frozen : require('./handoff.js').frozen(hub, thread);
  const settingsStore = require('./settings.js');
  const items = deps.items || sessionParsed.flat();
  // Settings "Tool steps: Hide" drops the lead's tool calls (commands, file reads) entirely.
  const { tool_steps: toolSteps } = settings;
  const published = toolSteps === 'hide' ? items.filter((item) => item.type !== 'tool')
    : followThrough.withoutReportSteps(items, deps.reports || followThrough.savedReports(thread));
  const shown = withPeerItems(published, thread).map(stripPrivateChatFields).map(item => {
    if (item.type !== 'tool') return item;
    if (memoryCall(item.text) || memoryCall(item.detail)) return { ...item, text: 'Project memory', detail: '' };
    return item;
  });
  if ((thread.assistant && (notices || deps.compact)) || (thread.project_lead && notices && notices.length)) {
    if (notices) shown.push(...notices);
    shown.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.id || '').localeCompare(String(b.id || '')) || String(a.thread || '').localeCompare(String(b.thread || '')));
  }
  // The pull request each thread produced, from its latest done card, so the page can link it
  // and a stub can link the one it waits on.
  const prOf = (item) => item ? require('./handoff.js').donePr(item, { includeReplaced: true }) : null;
  let expiresAt = null;
  const { currentCheckDone } = require('./follow-through-consent.js');
  const quiet = require('./quiet.js');
  const restarting = sample?.leadRestartInProgress ?? quiet.restartInProgress(hub, thread);
  const publicRestartCard = (card) => {
    if (card?.reason !== 'lead_restart') return card;
    const { attempt, ...publicCard } = card;
    if (card.kind === 'needs' && card.system && !card.answered && !card.retracted_at && !card.replaced) {
      publicCard.restarting = restarting;
      if (!quiet.dismissibleRestartCardLead(thread, card)) publicCard.blocking = true;
    }
    return publicCard;
  };
  const cards = thread.cards.map((card) => {
    if (card.reason === 'lead_restart') return publicRestartCard(card);
    if (card.kind === 'check') return { ...card, check_current: Boolean(currentCheckDone(thread, card)) };
    if (!card.replaced && card.kind === 'command' && card.state === 'starting') {
      const fresh = typeof card.starting_at === 'number' && now - card.starting_at < 10_000;
      if (fresh) {
        const deadline = card.starting_at + 10_000;
        expiresAt = expiresAt === null ? deadline : Math.min(expiresAt, deadline);
      }
      return { ...card, starting_fresh: fresh };
    }
    if (!card.replaced && card.kind === 'needs' && card.system && require('./card.js').blockingNeeds(thread, card.id)) {
      return { ...card, blocking: true };
    }
    return card;
  }).map((card) => followThrough.publicRecord(require('./follow-through-consent.js').withFollowUpScope(thread, card)));
  // A question's frozen mockup snapshot reaches pages only as its public `mockup_approval`; the stored one carries retry keys.
  // The gallery view needs the stored snapshots (for approvals); everything else sees the public cards.
  const galleryView = require('./gallery.js').view({ ...followThrough.publicRecord(thread), cards });
  const approvals = new Map((galleryView?.approvals || []).map((a) => [a.question_id, a]));
  const comparisons = require('./chat-comparisons.js');
  const groupedCardIds = comparisons.groupedIds(thread);
  const privateResultIds = new Set((thread._comparison_results || []).map(result => result.id));
  const comparisonRows = comparisons.rows(thread, cards);
  const galleryBuilt = require('./gallery-built.js')(comparisonRows, galleryView, { archived: thread.archived, keptFiles: thread.kept_files });
  const keptInChat = chatCardSelector(cards, thread);
  const publicCards = cards.filter((card) => keptInChat(card) && !(card.kind === 'result' && (privateResultIds.has(card.id) || card._comparison_private_report))).map((card) => {
    // Files groups pictures by round, and its page may not hold the round's divider.
    if (thread.round && ['artifact', 'diagram'].includes(card.kind)) card = { ...card, round_number: rounds.forCard(thread, card) };
    if (groupedCardIds.has(card.id)) return comparisons.publicCard(card);
    // The document a question is about is its own round's, also once a later round has its own.
    if (card.kind === 'question' && card.doc) card = { ...card, doc_slug: rounds.ofCard(thread, card)?.slug || null };
    if (card.kind === 'deferred' && card.saved) return { ...card, ...rounds.nameOf(thread, card) };
    if (card.kind === 'round') return { ...card, previous: rounds.shipped(thread, card.n - 1) };
    if (!card.mockups) return card;
    const { mockups, ...rest } = card, settled = approvals.get(card.id);
    // Public state and settled version only; imported snapshots are read-only and carry no approval proof.
    return { ...rest, mockup_approval: { ...require('./gallery-approval.js').publicApproval(card), ...(settled ? { state: settled.state, agreement: settled.agreement } : {}) } };
  });
  const publicThread = {
    ...followThrough.publicRecord(thread),
    ...(!isSpecial ? { board } : {}),
    status: require('./status.js').resolveThreadStatus(thread, planStatus),
    verification: thread.verification || null,
    project_verification: settingsStore.projectVerificationFor(settings, thread.project),
    effective_verification: settingsStore.effectiveVerification(thread, settings),
    verification_locked: Boolean(isSpecial || thread.archived || frozen || planStatus === 'verifying' || (thread.sessions || []).some(s => s.live && s.role === 'verifier')),
    sessions: thread.sessions.filter((session) => !deps.compact || session.live || session.role === 'lead').map(publicSession).map(require('./chat-comparisons.js').publicRecord).map(followThrough.publicRecord).map((item) => (item.queue ? { ...item, queue: followThrough.publicEntries(item.queue, thread) } : item)),
    cards: publicCards,
    // Archive confirmation and status: warnings before the second tap, then the durable operation status.
    ...require('./archive-confirmed.js').publicArchive(thread, { machine: hub?.machineReachability?.(thread.machine), packageParts: deps.packageParts }),
    pr_url: prOf(thread),
    ...(require('./multi-repo.js').isMultiRepoThread(thread) ? { prs: require('./cards.js').currentDone(thread)?.prs, pr_states: thread.pr_states_head === require('./cards.js').currentDone(thread)?.head ? thread.pr_states : undefined } : {}),
    ...parentPr(parent, thread),
  };
  const transfers = require('./typing-transfers.js');
  for (const session of publicThread.sessions) {
    const held = followThrough.publicEntries(transfers.rows(thread, session.name), thread);
    if (held.length) session.queue = [...held, ...(session.queue || [])].sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  }
  delete publicThread.rounds;
  delete publicThread.round;
  delete publicThread._round_start;
  delete publicThread._base_switch;
  delete publicThread._base_switch_last;
  delete publicThread._round_choice;
  delete publicThread._round_newest;
  delete publicThread.next_round;
  if (!isSpecial) {
    const roundStart = require('./round-start.js');
    publicThread.round_start = roundStart.publicState(hub, thread);
    const next = roundStart.nextState(hub, thread);
    if (next) publicThread.next_round = next;
  }
  Object.assign(publicThread, require('./rounds.js').labels(thread));
  delete publicThread._typing_transferred;
  delete publicThread.plan_discovery_pending;
  require('./threads.js').publicBases(publicThread, settings, parent);
  if (deps.compact) {
    delete publicThread.queues;
    delete publicThread.sent;
  } else {
    publicThread.queues = comparisons.publicRecord(Object.fromEntries(Object.entries(publicQueues(thread.queues || {})).map(([name, queue]) => [name, Array.isArray(queue) ? followThrough.publicEntries(queue, thread) : queue])));
    for (const session of thread.sessions || []) {
      const held = followThrough.publicEntries(transfers.rows(thread, session.name), thread);
      if (held.length) publicThread.queues[session.name] = [...held, ...(publicThread.queues[session.name] || [])].sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    }
    publicThread.sent = comparisons.publicRecord(followThrough.publicEntries((thread.sent || []).filter(entry => entry.source !== 'consultation'), thread));
  }
  if (publicThread.taken_back) publicThread.taken_back = followThrough.publicEntries(publicThread.taken_back, thread);
  for (const field of require('./project-lead-attachments.js').PRIVATE_THREAD_FIELDS) delete publicThread[field];
  if (publicThread.pinned) publicThread.pinned = Object.fromEntries(Object.entries(publicThread.pinned).map(([name, card]) => [name, groupedCardIds.has(card.id) ? comparisons.publicCard(card) : followThrough.publicRecord(publicRestartCard(card))]));
  delete publicThread._assistant_notices;
  delete publicThread._assistant_notice_episodes;
  delete publicThread._project_delegations;
  delete publicThread._project_lead_notices;
  for (const key of comparisons.PRIVATE_KEYS) delete publicThread[key];
  delete publicThread.local_run_id;
  delete publicThread.pending_quota;
  delete publicThread.private_secret_admissions;
  delete publicThread.private_secret_admissions_by_delivery;
  delete publicThread.private_secret_notice_keys;
  for (const field of privateCompletionFields) delete publicThread[field];
  for (const field of privateLeadInputFields) delete publicThread[field];
  for (const field of require('./packages.js').privateFields) delete publicThread[field];
  if (isSpecial) delete publicThread.board;
  if (!isSpecial) publicThread.project_lead_delegation = deps.projectLeadDelegation ?? null;
  const result = {
    thread: { ...publicThread, asides: (thread.asides || []).map(require('./asides.js').brief) },
    asides: (thread.asides || []).map(require('./asides.js').brief),
    taken_back: followThrough.publicEntries(thread.taken_back || [], thread),
    documents,
    ...(earlierRounds !== null ? { earlier_rounds: earlierRounds } : {}),
    ...(thread.gallery?.warning ? { gallery_warning: thread.gallery.warning } : {}),
    ...(galleryView ? { gallery: galleryView } : {}),
    ...(galleryBuilt ? { gallery_built: galleryBuilt } : {}),
    items: shown,
    comparison_rows: comparisonRows,
    comparison_card_ids: [...groupedCardIds],
    cards: publicCards.filter(keptInChat),
    pinned: shownPins(thread).map((card) => { const projected = publicCards.find((item) => item.id === card.id) || followThrough.publicRecord(publicRestartCard(card)); return card.kind === 'deferred' && card.saved ? { ...projected, ...rounds.nameOf(thread, card) } : projected; }),
    // Only messages waiting for a lead count: the note under the composer is about what the
    // user sent. Queues for workers, sub-leads or reviewers (often left behind by stopped ones)
    // are not the user's and never say the lead is busy.
    queued: Object.entries(thread.queues || {}).flatMap(([name, queue]) => { const session = (thread.sessions || []).find((item) => item.name === name); if (!session) return queue.filter((entry) => entry.source !== 'app' && entry.source !== 'consultation' && !followThrough.internalEntry(entry)); return session.role === 'lead' ? queue.filter((entry) => entry.source !== 'app' && entry.source !== 'consultation' && !followThrough.internalEntry(entry) && !require('./peer-log.js').heldEntry(session, entry)) : []; }).length,
  };
  // Design replies are assembled once here and by the compact projection from the same helper. The thread
  // keeps only the public gallery, never replies, receipts or result IDs.
  const { replies, historical } = require('./compact.js').mockupReplyRows(result);
  if (replies.length) result.mockup_replies = replies.map(({ key, mockup_reply, at }) => ({ key, mockup_reply, at }));
  // Carried historical messages a reply targets, as ordinary user-message rows ({key, item}) the fallback merges by time.
  if (historical.length) result.mockup_history_rows = historical;
  if (result.thread.gallery) result.thread.gallery = require('./chat-mockups.js').publicGallery(result.thread.gallery);
  return { result: deps.fileReferenceRedactors?.length ? redactChat(result, deps.fileReferenceRedactors) : result, thread, expiresAt };
}

async function chatWithSnapshot(hub, id) {
  const deps = await gatherDependencies(hub, id);
  const { result, thread } = assembleChatFromDeps(hub, deps);
  const delivery = require('./delivery-status.js');
  delivery.decorateChat(result.thread, delivery.publicDelivery(hub, thread));
  return { result, thread };
}

module.exports = { visibleConversationItems, literalReceiptMatcher, assembleChatFromDeps, cardBubble, chat, chatWithSnapshot, gatherDependencies, lastAssistantText, parentPrKey, sessionChatItems, sessionChatItemsWithProof, sessionTranscript, stripStyleTrailer, textOf, transcriptItems, unwrap };

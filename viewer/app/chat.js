'use strict';

// Spec "How the app reads and drives a session": transcript-to-chat assembly.
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { publicQueues, publicSession } = require('./sessions.js');
const { privateFields: privateCompletionFields } = require('./completion-merges.js');
const { PRIVATE_THREAD_FIELDS: privateLeadInputFields } = require('./lead-input.js');

const connectors = require('../../connectors');
const { textOf, unwrap, stripStyleTrailer, cardBubble, renderTurn, matchTranscriptRecord, stripPrivateChatFields } = require('../../connectors/hub-common');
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

function parsedKeyOf(session, thread) {
  return session.cli + JSON.stringify([thread.parent, thread.parent_title, followThrough.publicationKey(thread)]);
}

// A trailer can reach the transcript after `thread` was read. Its visibility is saved before the
// submit, so a transcript carrying one is parsed against the newest saved record.
async function publicationView(hub, thread, raw) {
  if (!raw.includes('[wc:follow-through]') || typeof hub.readSnapshot !== 'function') return thread;
  const latest = await hub.readSnapshot(thread.id, { locked: false }).catch(() => null);
  return latest?.follow_publication ? { ...thread, follow_publication: latest.follow_publication } : thread;
}

async function parseCurrent(hub, thread, session, raw) {
  return module.exports.transcriptItems(session.cli, raw, await publicationView(hub, thread, raw), session.name);
}

async function readLocalFallback(hub, session, store, key, expectedEntry, thread, parsedKey, now) {
  if (!session.transcript_path) return null;
  const text = await fs.readFile(session.transcript_path, 'utf8').catch(() => '');
  const latest = store.get(key);
  if (latest !== expectedEntry) {
    if (latest && latest.parsedKey === parsedKey) {
      latest.lastRead = now();
      return { items: latest.parsed };
    }
    return { items: await parseCurrent(hub, thread, session, text) };
  }
  if (!text) return null;
  if (expectedEntry?.hash === EMPTY_HASH) store.delete(key);
  return { items: await parseCurrent(hub, thread, session, text) };
}

async function sessionChatItemsWithProof(hub, thread, session) {
  const key = `${thread.machine}/${session.name}`;
  const route = `/v1/sessions/${encodeURIComponent(session.name)}/transcript`;
  const store = hub.transcripts ??= new Map();
  const parsedKey = parsedKeyOf(session, thread);
  const now = () => hub.now ? hub.now() : Date.now();
  const ended = session.live === false && Boolean(session.ended_at);
  try {
    const entry = store.get(key);
    if (ended && entry && entry.parsedKey === parsedKey && endedCheckedAt.has(entry) && now() - endedCheckedAt.get(entry) < ENDED_REVALIDATE_MS) {
      if (entry.hash === EMPTY_HASH) {
        const fallback = await readLocalFallback(hub, session, store, key, entry, thread, parsedKey, now);
        if (fallback) return { items: fallback.items, proved: false };
      }
      entry.lastRead = now();
      return { items: entry.parsed, proved: true };
    }
    const known = entry?.gen && entry.parsedKey === parsedKey ? `?known=${encodeURIComponent(`${entry.gen}:${entry.end}`)}` : '';
    let result = await hub.call(thread.machine, route + known, 'GET');
    if (result?.unchanged) {
      const current = store.get(key);
      if (
        current
        && current.parsedKey === parsedKey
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
        if (ended) endedCheckedAt.set(current, now());
        return { items: current.parsed, proved: true };
      }
      result = await hub.call(thread.machine, route, 'GET');
    }
    if (typeof result?.data === 'string') {
      const current = store.get(key);
      if (current && current.parsedKey === parsedKey && current.gen === result.gen && typeof current.end === 'number' && typeof result.end === 'number' && result.end < current.end) {
        current.lastRead = now();
        if (ended) endedCheckedAt.set(current, now());
        return { items: current.parsed, proved: true };
      }
      if (result.data === '') {
        // Preserve an existing populated entry against a no-gen empty receipt,
        // and keep consulting local transcript_path before caching an empty result.
        if (current && current.hash !== EMPTY_HASH && !result.gen) {
          current.lastRead = now();
          return { items: current.parsed, proved: false };
        }
        const fallback = await readLocalFallback(hub, session, store, key, current, thread, parsedKey, now);
        if (fallback) return { items: fallback.items, proved: false };
      }
      const hash = createHash('sha256').update(result.data).digest('hex');
      const view = await publicationView(hub, thread, result.data);
      const viewKey = parsedKeyOf(session, view);
      const parsed = current?.hash === hash && current.parsedKey === viewKey
        ? current.parsed : module.exports.transcriptItems(session.cli, result.data, view, session.name);
      const stored = { gen: result.gen, end: result.end, hash, parsedKey: viewKey, parsed, lastRead: now(), thread: thread.id };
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
      if (current?.hash === hash && current.parsedKey === parsedKey) {
        current.lastRead = now();
        return { items: current.parsed, proved: false };
      }
      return { items: await parseCurrent(hub, thread, session, text), proved: false };
    }
  }
  const entry = store.get(key);
  if (entry) { entry.lastRead = now(); return { items: entry.parsed, proved: false }; }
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

// Threads from before an answered offer and a started build left the pin still carry them there.
function shownPins(thread) {
  const built = thread.cards.some((card) => card.kind === 'approval' && card.answered_action === 'start-building');
  return Object.values(thread.pinned || {}).filter((card) => {
    if (card.kind === 'progress') { const { activeProgress, doneBoundary } = require('./status.js'); if (!activeProgress(thread, doneBoundary(thread))) return false; }
    if (card.kind === 'offer') return !thread.cards.find((item) => item.id === card.id)?.answered;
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

function bindingCompatibleWithSession(entry, origSession) {
  const b = entry?.receipt_binding;
  if (!b || !origSession) return true;
  if (b.pane_generation != null && origSession.pane_generation != null && b.pane_generation !== origSession.pane_generation) return false;
  if (b.session_instance != null && origSession.session_instance != null && b.session_instance !== origSession.session_instance) return false;
  if (b.cli_session_id && origSession.cli_session_id && b.cli_session_id !== origSession.cli_session_id) return false;
  if (b.codex_thread_id && origSession.codex_thread_id && b.codex_thread_id !== origSession.codex_thread_id) return false;
  if (b.agy_conversation_id && origSession.agy_conversation_id && b.agy_conversation_id !== origSession.agy_conversation_id) return false;
  return true;
}

async function mergeDurableSentItems(hub, thread, transcriptItemsList) {
  const spilled = typeof hub?.state?.readSent === 'function'
    ? await hub.state.readSent(thread.id).catch(() => [])
    : [];
  const combined = [...spilled, ...(thread.sent || [])];
  if (!combined.length) return transcriptItemsList.map(stripPrivateChatFields);

  const byKey = new Map();
  for (const entry of combined) {
    if (!entry || !entry.submit_id) continue;
    if (entry.source === 'consultation' || entry.source === 'context' || entry.private_secret_notice || followThrough.internalEntry(entry)) continue;
    const key = entry.submit_id;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        ...entry,
        visible_text: stripStyleTrailer(entry.visible_text || entry.text),
      });
    } else {
      byKey.set(key, {
        ...prev,
        ...entry,
        queue_id: entry.queue_id || prev.queue_id,
        visible_text: stripStyleTrailer(entry.visible_text || prev.visible_text || entry.text || prev.text),
        account: entry.account || prev.account,
        style_version: entry.style_version ?? prev.style_version,
        transcript_record: entry.transcript_record || prev.transcript_record,
        receipt_binding: entry.receipt_binding || prev.receipt_binding,
      });
    }
  }
  const durableEntries = [...byKey.values()];
  if (!durableEntries.length) return transcriptItemsList.map(stripPrivateChatFields);

  const result = transcriptItemsList.map((item) => ({ ...item }));
  const originalItems = new Set(result);
  const coordMap = thread._receipt_transcript_records || {};
  const sessionByName = new Map((thread.sessions || []).map((s) => [s.name, s]));
  const usedItems = new Set();

  for (const entry of durableEntries) {
    const rendered = renderTurn({ human: stripStyleTrailer(entry.visible_text || entry.text), replies: [], at: entry.at }, thread);
    if (!rendered.length) continue;
    const row = rendered[0];
    const stableId = entry.queue_id || entry.submit_id;
    const coord = entry.transcript_record || coordMap[entry.submit_id] || null;
    const origSession = entry.to ? sessionByName.get(entry.to) : null;
    const convFallback = entry.receipt_binding?.cli_session_id
      || entry.receipt_binding?.agy_conversation_id
      || origSession?.cli_session_id
      || origSession?.agy_conversation_id
      || null;
    const matchTarget = coord && !coord.conversation_id && !coord.session_id && convFallback
      ? { ...coord, conversation_id: convFallback }
      : coord;
    const matched = matchTarget && bindingCompatibleWithSession(entry, origSession)
      ? result.find((item) => {
          if (!originalItems.has(item) || usedItems.has(item)) return false;
          if (entry.to && item.session && item.session !== entry.to) return false;
          return matchTranscriptRecord(item, matchTarget);
        })
      : null;

    if (matched) {
      usedItems.add(matched);
      if (stableId) matched.id = stableId;
      if (entry.queue_id) matched.queue_id = entry.queue_id;
      matched.submit_id = entry.submit_id;
      continue;
    }

    const durableRow = {
      ...row,
      id: stableId,
      ...(entry.queue_id ? { queue_id: entry.queue_id } : {}),
      submit_id: entry.submit_id,
      ...(entry.to ? { to: entry.to } : {}),
    };
    const when = Date.parse(durableRow.at);
    const insertAt = Number.isFinite(when)
      ? result.findIndex((item) => Date.parse(item.at) > when)
      : -1;
    if (insertAt < 0) result.push(durableRow);
    else result.splice(insertAt, 0, durableRow);
  }

  return result.map(stripPrivateChatFields);
}

async function chat(hub, id) { return (await chatWithSnapshot(hub, id)).result; }

function parentPrKey(parent) {
  if (!parent) return null;
  const prUrl = require('./handoff.js').donePr(parent, { includeReplaced: true });
  const prs = require('./multi-repo.js').isMultiRepoThread(parent) ? require('./cards.js').currentDone(parent)?.prs : undefined;
  return JSON.stringify([prUrl, prs]);
}

async function gatherDependencies(hub, id, { noticeIndex = hub.assistantNotices, prefetched } = {}) {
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
  const items = await mergeDurableSentItems(hub, thread, sessionParsed.flatMap((rows, index) =>
    rows.map(item => ({ ...item, session: item.session || leadSessions[index].name }))));
  const settingsStore = require('./settings.js');
  const settings = canUsePrefetched && prefetched.settings !== undefined
    ? prefetched.settings
    : await settingsStore.load(hub);
  let notices = null;
  let noticeVersion = null;
  let noticesFromIndex = false;
  if (thread.assistant) {
    if (noticeIndex?.isReady()) {
      notices = noticeIndex.list();
      noticeVersion = noticeIndex.version;
      noticesFromIndex = true;
    } else {
      const collected = [];
      for (const source of await hub.allThreads()) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(source.id)) continue;
        collected.push(...(source._assistant_notices || []).map(entry => ({ ...entry, thread: source.id })));
      }
      collected.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.id || '').localeCompare(String(b.id || '')) || String(a.thread || '').localeCompare(String(b.thread || '')));
      notices = collected;
    }
  }
  const parent = canUsePrefetched && prefetched.parent !== undefined
    ? prefetched.parent
    : (thread.parent ? await (hub.readSnapshot ? hub.readSnapshot(thread.parent, { locked: false }) : hub.threadSnapshot(thread.parent)).catch(() => null) : null);
  const isSpecial = require('./assistant.js').special(thread);
  const planStatus = canUsePrefetched && prefetched.planStatus !== undefined
    ? prefetched.planStatus
    : await views.currentStatus(hub, thread);
  const board = canUsePrefetched && prefetched.board !== undefined
    ? prefetched.board
    : (!isSpecial ? (!thread.project || typeof hub.machines !== 'function' ? { groups: [], group: null, group_explicit: false } : await require('./boards.js').getThreadGroup(hub, thread)) : undefined);
  const documents = canUsePrefetched && prefetched.documents !== undefined
    ? prefetched.documents
    : await require('./documents.js').list(thread, hub);
  return {
    thread,
    slugPersisted,
    leadSessions,
    sessionParsed,
    sessionProved,
    items,
    settings,
    notices,
    noticeVersion,
    noticesFromIndex,
    parent,
    isSpecial,
    planStatus,
    board,
    documents,
  };
}

function assembleChatFromDeps(hub, deps, sample) {
  const { thread, sessionParsed, settings, notices, parent, isSpecial, planStatus, board, documents } = deps;
  const now = sample?.now !== undefined ? sample.now : (typeof hub.now === 'function' ? hub.now() : Date.now());
  const frozen = sample?.frozen !== undefined ? sample.frozen : require('./handoff.js').frozen(hub, thread);
  const settingsStore = require('./settings.js');
  const items = deps.items || sessionParsed.flat();
  // Settings "Tool steps: Hide" drops the lead's tool calls (commands, file reads) entirely.
  const { tool_steps: toolSteps } = settings;
  const shown = withPeerItems(toolSteps === 'hide' ? items.filter((item) => item.type !== 'tool') : items, thread).map(stripPrivateChatFields);
  if (thread.assistant && notices) {
    shown.push(...notices);
    shown.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.id || '').localeCompare(String(b.id || '')) || String(a.thread || '').localeCompare(String(b.thread || '')));
  }
  // The pull request each thread produced, from its latest done card, so the page can link it
  // and a stub can link the one it waits on.
  const prOf = (item) => item ? require('./handoff.js').donePr(item, { includeReplaced: true }) : null;
  let expiresAt = null;
  const sameCheckCompletion = require('./follow-through-consent.js').sameCheckCompletion;
  let checkOrigin = null;
  const cards = thread.cards.map((card) => {
    if (card.kind === 'done' && !card.retracted_at && !card.replaced) checkOrigin = card;
    if (card.kind === 'check') return { ...card, check_current: Boolean(checkOrigin && checkOrigin.head === card.head && sameCheckCompletion(thread, checkOrigin)) };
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
  }).map(followThrough.publicRecord);
  const publicThread = {
    ...followThrough.publicRecord(thread),
    ...(!isSpecial ? { board } : {}),
    status: require('./status.js').resolveThreadStatus(thread, planStatus),
    verification: thread.verification || null,
    project_verification: settingsStore.projectVerificationFor(settings, thread.project),
    effective_verification: settingsStore.effectiveVerification(thread, settings),
    verification_locked: Boolean(isSpecial || thread.archived || frozen || planStatus === 'verifying' || (thread.sessions || []).some(s => s.live && s.role === 'verifier')),
    sessions: thread.sessions.map(publicSession).map(followThrough.publicRecord).map((item) => (item.queue ? { ...item, queue: followThrough.publicEntries(item.queue, thread) } : item)),
    cards,
    pr_url: prOf(thread),
    ...(require('./multi-repo.js').isMultiRepoThread(thread) ? { prs: require('./cards.js').currentDone(thread)?.prs, pr_states: thread.pr_states_head === require('./cards.js').currentDone(thread)?.head ? thread.pr_states : undefined } : {}),
    parent_pr_url: prOf(parent),
    ...(require('./multi-repo.js').isMultiRepoThread(parent) ? { parent_prs: require('./cards.js').currentDone(parent)?.prs } : {}),
  };
  publicThread.queues = Object.fromEntries(Object.entries(publicQueues(thread.queues || {})).map(([name, queue]) => [name, Array.isArray(queue) ? followThrough.publicEntries(queue, thread) : queue]));
  publicThread.sent = followThrough.publicEntries((thread.sent || []).filter(entry => entry.source !== 'consultation'), thread);
  if (publicThread.taken_back) publicThread.taken_back = followThrough.publicEntries(publicThread.taken_back, thread);
  if (publicThread.pinned) publicThread.pinned = Object.fromEntries(Object.entries(publicThread.pinned).map(([name, card]) => [name, followThrough.publicRecord(card)]));
  delete publicThread._assistant_notices;
  delete publicThread._assistant_notice_episodes;
  delete publicThread.local_run_id;
  delete publicThread.private_secret_admissions;
  delete publicThread.private_secret_admissions_by_delivery;
  delete publicThread.private_secret_notice_keys;
  for (const field of privateCompletionFields) delete publicThread[field];
  for (const field of privateLeadInputFields) delete publicThread[field];
  for (const field of require('./packages.js').privateFields) delete publicThread[field];
  if (isSpecial) delete publicThread.board;
  const result = {
    thread: { ...publicThread, asides: (thread.asides || []).map(require('./asides.js').brief) },
    asides: (thread.asides || []).map(require('./asides.js').brief),
    taken_back: followThrough.publicEntries(thread.taken_back || [], thread),
    documents,
    items: shown,
    cards: cards.filter((card) => !card.replaced),
    pinned: shownPins(thread).map((card) => cards.find((projected) => projected.id === card.id) || followThrough.publicRecord(card)),
    // Only messages waiting for a lead count: the note under the composer is about what the
    // user sent. Queues for workers, sub-leads or reviewers (often left behind by stopped ones)
    // are not the user's and never say the lead is busy.
    queued: Object.entries(thread.queues || {}).flatMap(([name, queue]) => { const session = (thread.sessions || []).find((item) => item.name === name); if (!session) return queue.filter((entry) => entry.source !== 'app' && entry.source !== 'consultation' && !followThrough.internalEntry(entry)); return session.role === 'lead' ? queue.filter((entry) => entry.source !== 'app' && entry.source !== 'consultation' && !followThrough.internalEntry(entry) && !require('./peer-log.js').heldEntry(session, entry)) : []; }).length,
  };
  return { result, thread, expiresAt };
}

async function chatWithSnapshot(hub, id) {
  const deps = await gatherDependencies(hub, id);
  const { result, thread } = assembleChatFromDeps(hub, deps);
  return { result, thread };
}

module.exports = { assembleChatFromDeps, cardBubble, chat, chatWithSnapshot, gatherDependencies, lastAssistantText, parentPrKey, sessionChatItems, sessionChatItemsWithProof, sessionTranscript, stripStyleTrailer, textOf, transcriptItems, unwrap };

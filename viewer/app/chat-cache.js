'use strict';

const { createHash } = require('node:crypto');
const {
  assembleChatFromDeps,
  gatherDependencies,
  parentPrKey,
  sessionChatItems,
} = require('./chat.js');

const PRIVATE_CHAT_KEYS = new Set([
  '_assistant_notices',
  '_assistant_notice_episodes',
  '_live_restart',
  '_live_restart_history',
  '_ended_restart_identities',
]);

function serializeChatResponse(body) {
  const packages = require('./packages.js');
  const { privateFields: privateCompletionFields } = require('./completion-merges.js');
  return Buffer.from(JSON.stringify(body, (key, value) => {
    if (privateCompletionFields.has(key) || packages.privateFields.has(key) || PRIVATE_CHAT_KEYS.has(key) || value?.source === 'consultation') return undefined;
    return Array.isArray(value) ? value.filter((entry) => entry?.source !== 'consultation') : value;
  }), 'utf8');
}

function computeEtag(bodyBytes) {
  return `"${createHash('sha256').update(bodyBytes).digest('hex')}"`;
}

function etagMatches(headerValue, etag) {
  if (typeof headerValue !== 'string' || !headerValue.trim() || !etag) return false;
  const trimmed = headerValue.trim();
  if (trimmed === '*') return true;
  const tags = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;
  for (const ch of trimmed) {
    if (escaped) { current += ch; escaped = false; continue; }
    if (ch === '\\' && inQuotes) { current += ch; escaped = true; continue; }
    if (ch === '"') { inQuotes = !inQuotes; current += ch; continue; }
    if (ch === ',' && !inQuotes) { tags.push(current.trim()); current = ''; continue; }
    current += ch;
  }
  if (current.trim()) tags.push(current.trim());
  return tags.some((tag) => !tag.startsWith('W/') && tag === etag);
}

function settingsSliceKey(settings, thread) {
  const settingsStore = require('./settings.js');
  return JSON.stringify([
    settings.tool_steps,
    settingsStore.projectVerificationFor(settings, thread.project),
    settingsStore.effectiveVerification(thread, settings),
  ]);
}

/** Bounded LRU cache for serialized public chat responses and dependency proofs. */
class ChatResponseCache {
  constructor({ maxBytes = 32 * 1024 * 1024, maxEntries = 256 } = {}) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.epochs = new Map();
    this.totalBytes = 0;
    this.clearGen = 0;
  }

  get(id) {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry;
  }

  epoch(id) {
    return { clearGen: this.clearGen, epoch: this.epochs.get(id) || 0 };
  }

  invalidate(id) {
    const existing = this.entries.get(id);
    if (existing) {
      this.entries.delete(id);
      this.totalBytes -= existing.bodyBytes.length;
    }
    this.epochs.set(id, (this.epochs.get(id) || 0) + 1);
  }

  delete(id) {
    this.invalidate(id);
  }

  clear() {
    this.entries.clear();
    this.totalBytes = 0;
    this.clearGen += 1;
  }

  setIfUnchanged(id, startToken, entry) {
    if (!startToken || startToken.clearGen !== this.clearGen || startToken.epoch !== (this.epochs.get(id) || 0)) {
      return false;
    }
    if (this.maxEntries <= 0 || this.maxBytes <= 0 || entry.bodyBytes.length > this.maxBytes) {
      const existing = this.entries.get(id);
      if (existing) {
        this.entries.delete(id);
        this.totalBytes -= existing.bodyBytes.length;
      }
      return false;
    }
    const existing = this.entries.get(id);
    if (existing) {
      this.entries.delete(id);
      this.totalBytes -= existing.bodyBytes.length;
    }
    while (this.entries.size >= this.maxEntries || this.totalBytes + entry.bodyBytes.length > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.totalBytes -= oldest.bodyBytes.length;
    }
    this.entries.set(id, entry);
    this.totalBytes += entry.bodyBytes.length;
    return true;
  }

  stats() {
    return {
      entries: this.entries.size,
      bytes: this.totalBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
    };
  }
}

function createChatCache(options) {
  return new ChatResponseCache(options);
}

async function validateCachedEntry(hub, id, entry, { noticeIndex }) {
  const now = typeof hub.now === 'function' ? hub.now() : Date.now();
  if (entry.expiresAt !== null && now >= entry.expiresAt) {
    return { valid: false, prefetched: {} };
  }
  const thread = hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.threadSnapshot(id);
  if (!Object.isFrozen(thread) || thread !== entry.deps.threadRef) {
    return { valid: false, prefetched: { thread } };
  }
  const views = require('./views.js');
  if (entry.deps.needsSlugCheck) {
    const slug = await views.discoverSlug(thread, hub);
    if (slug) return { valid: false, prefetched: { thread } };
  }
  if (thread.assistant) {
    if (!noticeIndex?.isReady() || noticeIndex.version !== entry.deps.noticeVersion) {
      return { valid: false, prefetched: { thread, slugChecked: true } };
    }
  }
  const parent = thread.parent
    ? await (hub.readSnapshot ? hub.readSnapshot(thread.parent, { locked: false }) : hub.threadSnapshot(thread.parent)).catch(() => null)
    : null;
  if (parentPrKey(parent) !== entry.deps.parentPrKey) {
    return { valid: false, prefetched: { thread, slugChecked: true, parent } };
  }
  const settingsStore = require('./settings.js');
  const settings = await settingsStore.load(hub);
  const liveRestart = require('./live-restart.js');
  const restartCanQueue = liveRestart.isPending(thread) ? await liveRestart.canAcceptHeldInput(hub, thread) : false;
  if (settingsSliceKey(settings, thread) !== entry.deps.settingsSlice || restartCanQueue !== entry.deps.restartCanQueue) {
    return { valid: false, prefetched: { thread, slugChecked: true, parent, settings } };
  }
  const board = !entry.deps.isSpecial
    ? (!thread.project || typeof hub.machines !== 'function' ? { groups: [], group: null, group_explicit: false } : await require('./boards.js').getThreadGroup(hub, thread))
    : undefined;
  const boardJson = board === undefined ? undefined : JSON.stringify(board);
  if (boardJson !== entry.deps.boardJson) {
    return { valid: false, prefetched: { thread, slugChecked: true, parent, settings, board } };
  }
  const planStatus = await views.currentStatus(hub, thread);
  const documents = await require('./documents.js').list(thread, hub);
  const documentsJson = JSON.stringify(documents);
  if (planStatus !== entry.deps.planStatus || documentsJson !== entry.deps.documentsJson) {
    return { valid: false, prefetched: { thread, slugChecked: true, parent, settings, board, planStatus, documents } };
  }
  const runningHandoffOp = Boolean(hub.runningHandoffOps?.has(id));
  const uploadsInFlight = hub.uploadsInFlight?.get(id) || 0;
  const handoffStatusJson = JSON.stringify(hub.handoffStatus?.get(id) ?? null);
  if (
    runningHandoffOp !== entry.deps.runningHandoffOp
    || uploadsInFlight !== entry.deps.uploadsInFlight
    || handoffStatusJson !== entry.deps.handoffStatusJson
  ) {
    return { valid: false, prefetched: { thread, slugChecked: true, parent, settings, board, planStatus, documents } };
  }
  const leadSessions = entry.deps.leadSessions;
  const sessionParsed = await Promise.all(leadSessions.map((session) => sessionChatItems(hub, thread, session)));
  for (let i = 0; i < leadSessions.length; i++) {
    const key = `${thread.machine}/${leadSessions[i].name}`;
    const storeEntry = hub.transcripts?.get(key);
    if (!storeEntry || storeEntry.parsed !== sessionParsed[i] || sessionParsed[i] !== entry.deps.sessionParsed[i]) {
      return { valid: false, prefetched: { thread, slugChecked: true, parent, settings, board, planStatus, documents, sessionParsed } };
    }
  }
  return { valid: true, thread };
}

function canPublishEntry(hub, id, deps, snapshotMeta, noticeIndex) {
  if (!Object.isFrozen(deps.thread) || !deps.slugPersisted) return false;
  if (deps.thread.assistant && (!deps.noticesFromIndex || !noticeIndex?.isReady() || noticeIndex.version !== deps.noticeVersion)) {
    return false;
  }
  if (Boolean(hub.runningHandoffOps?.has(id)) !== snapshotMeta.runningHandoffOp) return false;
  if ((hub.uploadsInFlight?.get(id) || 0) !== snapshotMeta.uploadsInFlight) return false;
  if (JSON.stringify(hub.handoffStatus?.get(id) ?? null) !== snapshotMeta.handoffStatusJson) return false;
  for (let i = 0; i < deps.leadSessions.length; i++) {
    const key = `${deps.thread.machine}/${deps.leadSessions[i].name}`;
    const storeEntry = hub.transcripts?.get(key);
    if (!storeEntry || storeEntry.parsed !== deps.sessionParsed[i]) return false;
  }
  return true;
}

/**
 * Compute a conditional chat response (`304` or `200` with strong ETag and exact JSON bytes).
 * Falls back to a non-304 `200` response whenever cache or notice index is unavailable/unseeded.
 */
async function conditionalChat(hub, id, {
  ifNoneMatch,
  cache,
  noticeIndex = hub.assistantNotices,
  decorate,
  onDueWork,
  includeResult = false,
} = {}) {
  const remotePlan = require('./remote-plan.js');
  const startToken = cache ? cache.epoch(id) : null;
  let prefetched;
  const cached = cache ? cache.get(id) : undefined;
  if (cached) {
    const check = await validateCachedEntry(hub, id, cached, { noticeIndex });
    if (check.valid) {
      remotePlan.refresh(hub, check.thread);
      if (onDueWork) await onDueWork(check.thread, hub);
      if (etagMatches(ifNoneMatch, cached.etag)) {
        return { status: 304, etag: cached.etag, cacheHit: true };
      }
      return {
        status: 200,
        etag: cached.etag,
        bodyBytes: cached.bodyBytes,
        cacheHit: true,
        ...(includeResult ? { result: JSON.parse(cached.bodyBytes.toString('utf8')) } : {}),
      };
    }
    prefetched = check.prefetched;
  }

  const deps = await gatherDependencies(hub, id, { noticeIndex, prefetched });
  const liveRestart = require('./live-restart.js');
  const snapshotMeta = {
    runningHandoffOp: Boolean(hub.runningHandoffOps?.has(id)),
    uploadsInFlight: hub.uploadsInFlight?.get(id) || 0,
    handoffStatusJson: JSON.stringify(hub.handoffStatus?.get(id) ?? null),
    restartCanQueue: liveRestart.isPending(deps.thread) ? await liveRestart.canAcceptHeldInput(hub, deps.thread) : false,
  };
  const { result, thread, expiresAt } = assembleChatFromDeps(hub, deps);
  if (decorate) await decorate(result, thread, hub);
  const bodyBytes = serializeChatResponse(result);
  const etag = computeEtag(bodyBytes);

  remotePlan.refresh(hub, thread);
  if (onDueWork) await onDueWork(thread, hub);

  const canFallback304 = Boolean(cache) && (!thread.assistant || Boolean(noticeIndex?.isReady()));
  if (cache && canPublishEntry(hub, id, deps, snapshotMeta, noticeIndex)) {
    const latestThread = await (hub.readSnapshot ? hub.readSnapshot(id, { locked: false }) : hub.threadSnapshot(id)).catch(() => null);
    if (latestThread === deps.thread) {
      const { primaryRepo } = require('./multi-repo.js');
      cache.setIfUnchanged(id, startToken, {
        etag,
        bodyBytes,
        expiresAt,
        deps: {
          threadRef: deps.thread,
          needsSlugCheck: Boolean(!deps.isSpecial && !deps.thread.target_pr && !deps.thread.slug && primaryRepo(deps.thread).worktree),
          noticeVersion: deps.noticeVersion,
          parentPrKey: parentPrKey(deps.parent),
          settingsSlice: settingsSliceKey(deps.settings, deps.thread),
          restartCanQueue: snapshotMeta.restartCanQueue,
          isSpecial: deps.isSpecial,
          boardJson: deps.board === undefined ? undefined : JSON.stringify(deps.board),
          planStatus: deps.planStatus,
          documentsJson: JSON.stringify(deps.documents),
          runningHandoffOp: snapshotMeta.runningHandoffOp,
          uploadsInFlight: snapshotMeta.uploadsInFlight,
          handoffStatusJson: snapshotMeta.handoffStatusJson,
          leadSessions: deps.leadSessions,
          sessionParsed: deps.sessionParsed,
        },
      });
    }
  }

  if (canFallback304 && etagMatches(ifNoneMatch, etag)) {
    return { status: 304, etag, cacheHit: false };
  }
  return {
    status: 200,
    etag,
    bodyBytes,
    cacheHit: false,
    ...(includeResult ? { result } : {}),
  };
}

module.exports = {
  ChatResponseCache,
  computeEtag,
  conditionalChat,
  createChatCache,
  etagMatches,
  serializeChatResponse,
};

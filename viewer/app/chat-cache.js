'use strict';

const { createHash } = require('node:crypto');
const { publicThread } = require('./branch-name.js');
const {
  assembleChatFromDeps,
  gatherDependencies,
  parentPrKey,
  sessionChatItemsWithProof,
} = require('./chat.js');
const { restartInProgress } = require('./quiet.js');
const { PRIVATE_KEYS: FOLLOW_THROUGH_KEYS, internalEntry, publicContext, publicText, publicSteps } = require('./follow-through-publication.js');
const {
  PRIVATE_THREAD_FIELDS: PROJECT_LEAD_PRIVATE_FIELDS,
  publicChatAttachments,
  isStructuredRecord,
  publicStructuredEntry,
} = require('./project-lead-attachments.js');

const PRIVATE_CHAT_KEYS = new Set([
  '_assistant_notices',
  '_assistant_notice_episodes',
  '_live_restart',
  '_live_restart_history',
  '_ended_restart_identities',
  '_typing_transferred',
  '_typing_admissions',
  '_typing_admission',
  'handoff_operation_id',
  'raw_text',
  'attribution',
  ...PROJECT_LEAD_PRIVATE_FIELDS,
  'sourceGeneration',
  'project_lead_generation',
  ...FOLLOW_THROUGH_KEYS,
  ...require('./chat-comparisons.js').PRIVATE_KEYS,
]);

function serializeChatJson(body) {
  const packages = require('./packages.js');
  const { privateFields: privateCompletionFields } = require('./completion-merges.js');
  const hidden = (value) => value?.source === 'consultation' || internalEntry(value);
  const owners = new WeakMap();
  return JSON.stringify(body, function (key, value) {
    if (value && typeof value === 'object') value = publicThread(value);
    const owner = (value && typeof value === 'object' && value.follow_publication) ? value : owners.get(this);
    if (value && typeof value === 'object' && owner) owners.set(value, owner);
    if (privateCompletionFields.has(key) || packages.privateFields.has(key) || PRIVATE_CHAT_KEYS.has(key) || hidden(value)) return undefined;
    if (
      value && typeof value === 'object' && !Array.isArray(value)
      && value.taken_back !== true
      && isStructuredRecord(value)
      && (Object.hasOwn(value, 'raw_text') || Object.hasOwn(value, 'attribution') || Object.hasOwn(value, 'handoff_operation_id'))
    ) {
      const projected = publicStructuredEntry(value);
      if (owner) owners.set(projected, owner);
      return projected;
    }
    if (key === 'attachments' && Array.isArray(value) && !(this && typeof this === 'object' && this.taken_back === true) && value.some(item => item && typeof item === 'object')) return publicChatAttachments(value);
    if ((key === 'text' || key === 'visible_text') && owner && !(this && typeof this === 'object' && (Array.isArray(this.attachments) || this.by === 'project-lead'))) return publicText(value, owner);
    if (key === 'steps' && Array.isArray(value)) return publicSteps(value);
    const result = Array.isArray(value) ? value.filter((entry) => !hidden(entry)) : publicContext(value);
    if (result && typeof result === 'object' && owner) owners.set(result, owner);
    return result;
  });
}

function serializeChatResponse(body) {
  const json = serializeChatJson(body);
  return json === undefined ? undefined : Buffer.from(json, 'utf8');
}

function decorateChatResult(result, thread, sample) {
  require('./delivery-status.js').decorateChat(result.thread, sample.delivery);
  if (result.thread.stub) {
    const parts = require('./threads.js').stubParts(result.thread);
    result.thread.stub_text = parts.text;
    result.thread.stub_attachments = parts.attachments;
  }
  const handoff = require('./handoff.js');
  const reason = handoff.exportReason(sample.hub, thread, sample.handoffStatus);
  result.thread.export = { ok: !reason, reason };
  result.thread.handoff_op = thread.handoff_op
    ? { kind: thread.handoff_op.kind, last_error: thread.handoff_op.last_error, can_cancel: !thread.handoff_op.claim_landed }
    : null;
  const liveRestart = require('./live-restart.js');
  const currentLead = require('./lead-recipient.js').currentLiveLead(thread) || liveRestart.heldQueueTarget(thread);
  result.thread.restart_pending = liveRestart.isPending(thread);
  result.thread.restart_can_queue = sample.restartCanQueue;
  result.thread.first_start_waiting = Boolean(require('./threads.js').firstStartQueueTarget(thread));
  result.thread.restart_start_wait = require('./succession.js').gatedStartWait(thread);
  result.thread.restart_send_now_blocked = liveRestart.isSendNowBlocked(thread, currentLead);
  result.thread.restart = liveRestart.latestOutcome(thread);
  delete result.thread._live_restart;
  delete result.thread._live_restart_history;
  delete result.thread._ended_restart_identities;
}

function computeEtag(bodyBytes) {
  return `"${createHash('sha256').update(bodyBytes).digest('hex')}"`;
}

function stripWeakPrefix(tag) {
  return tag.startsWith('W/') ? tag.slice(2) : tag;
}

function etagMatches(headerValue, etag) {
  if (typeof headerValue !== 'string' || !headerValue.trim() || typeof etag !== 'string' || !etag) return false;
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
    if (ch === ',' && !inQuotes) {
      if (current.trim()) tags.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (inQuotes || escaped) return false;
  if (current.trim()) tags.push(current.trim());
  const target = stripWeakPrefix(etag);
  return tags.some((tag) => stripWeakPrefix(tag) === target);
}

function settingsSliceKey(settings, thread, parent) {
  const settingsStore = require('./settings.js');
  return JSON.stringify([
    settings?.tool_steps,
    thread.project_lead ? settings?.project_lead_generations : null,
    thread.project_lead ? settings?.multi_repo_projects : null,
    settingsStore.projectVerificationFor(settings, thread.project),
    settingsStore.effectiveVerification(thread, settings),
    // Moves with the project's branch setting and with the parent's bases.
    require('./threads.js').baseFallback(thread, settings, parent),
  ]);
}

function computeProofBytes(entry) {
  const deps = entry?.deps;
  if (!deps) return 0;
  let bytes = 128 + Buffer.byteLength(entry.etag || '', 'utf8');
  for (const field of [
    deps.parentPrKey,
    deps.settingsSlice,
    deps.boardJson,
    deps.planStatus,
    deps.documentsJson,
    deps.handoffStatusJson,
  ]) {
    if (typeof field === 'string') bytes += Buffer.byteLength(field, 'utf8');
  }
  if (Array.isArray(deps.sessionParsedRefs)) {
    bytes += deps.sessionParsedRefs.length * 32;
  }
  return bytes;
}

/** Bounded LRU cache for serialized public chat responses and weak-referenced dependency proofs. */
class ChatResponseCache {
  constructor({ maxBytes = 32 * 1024 * 1024, maxEntries = 256 } = {}) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.inFlight = new Map();
    this.totalBytes = 0;
    this.totalBodyBytes = 0;
    this.totalProofBytes = 0;
    this.clearGen = 0;
    this.revisions = new (require('./compact.js').RevisionIndex)();
  }

  get(id) {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry;
  }

  beginRead(id) {
    let state = this.inFlight.get(id);
    if (!state) {
      state = { epoch: 0, count: 0 };
      this.inFlight.set(id, state);
    }
    state.count += 1;
    return { id, clearGen: this.clearGen, epoch: state.epoch, state };
  }

  endRead(token) {
    if (!token || !token.state) return;
    token.state.count -= 1;
    if (token.state.count <= 0 && this.inFlight.get(token.id) === token.state) {
      this.inFlight.delete(token.id);
    }
  }

  isTokenCurrent(id, token) {
    if (!token || token.clearGen !== this.clearGen) return false;
    const state = this.inFlight.get(id);
    return Boolean(state && state === token.state && token.epoch === state.epoch);
  }

  _removeEntry(id) {
    const existing = this.entries.get(id);
    if (!existing) return false;
    this.entries.delete(id);
    this.totalBytes -= existing.totalBytes;
    this.totalBodyBytes -= existing.bodyBytes.length;
    this.totalProofBytes -= existing.proofBytes;
    return true;
  }

  invalidate(id) {
    for (const key of this.entries.keys()) if (key === id || key.startsWith(id + '\0')) this._removeEntry(key);
    for (const [key, active] of this.inFlight) if (key === id || key.startsWith(id + '\0')) active.epoch += 1;
  }

  delete(id) {
    this.invalidate(id);
  }

  clear() {
    this.entries.clear();
    this.inFlight.clear();
    this.totalBytes = 0;
    this.totalBodyBytes = 0;
    this.totalProofBytes = 0;
    this.clearGen += 1;
    this.revisions = new (require('./compact.js').RevisionIndex)();
  }

  setIfUnchanged(id, startToken, entry) {
    if (!this.isTokenCurrent(id, startToken)) return false;
    const bodyLen = entry.bodyBytes.length;
    const proofBytes = computeProofBytes(entry);
    const totalBytes = bodyLen + proofBytes;
    if (this.maxEntries <= 0 || this.maxBytes <= 0 || totalBytes > this.maxBytes) {
      this._removeEntry(id);
      return false;
    }
    this._removeEntry(id);
    while (this.entries.size >= this.maxEntries || this.totalBytes + totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this._removeEntry(oldestKey);
    }
    const stored = { ...entry, proofBytes, totalBytes };
    this.entries.set(id, stored);
    this.totalBytes += totalBytes;
    this.totalBodyBytes += bodyLen;
    this.totalProofBytes += proofBytes;
    return true;
  }

  stats() {
    return {
      entries: this.entries.size,
      inFlight: this.inFlight.size,
      bytes: this.totalBytes,
      bodyBytes: this.totalBodyBytes,
      proofBytes: this.totalProofBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
    };
  }
}

function createChatCache(options) {
  return new ChatResponseCache(options);
}

// The Archive warning reads machine reachability, which changes without any thread write; only an
// unarchived thread carries that warning.
const machineStateOf = (hub, thread) => (thread.archived ? undefined : hub.machineReachability?.(thread.machine));

function planDiscoveryPending(hub, thread) {
  return !thread.slug && !thread.target_pr && require('./remote-plan.js').isRemote(hub, thread);
}

function canReadDelegation(hub, isSpecial) {
  return !isSpecial && typeof hub?.threadSnapshot === 'function' && typeof hub?.allThreads === 'function';
}

function captureDynamicSample(hub, id, thread, { restartCanQueue = false, now } = {}) {
  const machineState = machineStateOf(hub, thread);
  const sampleNow = now !== undefined ? now : (typeof hub.now === 'function' ? hub.now() : Date.now());
  const runningHandoffOp = Boolean(hub.runningHandoffOps?.has(id));
  const leadRestartInProgress = restartInProgress(hub, thread);
  const uploadsInFlight = hub.uploadsInFlight?.get(id) || 0;
  const rawStatus = hub.handoffStatus?.get(id) ?? null;
  const handoffStatus = rawStatus && typeof rawStatus === 'object' ? structuredClone(rawStatus) : rawStatus;
  const handoffStatusJson = JSON.stringify(handoffStatus);
  const frozen = Boolean(thread.handed_off || (thread.handoff_op && !runningHandoffOp));
  const sampleHub = Object.assign(Object.create(hub), {
    now: () => sampleNow,
    runningHandoffOps: new Set(runningHandoffOp ? [id] : []),
    uploadsInFlight: new Map(uploadsInFlight ? [[id, uploadsInFlight]] : []),
    handoffStatus: new Map(handoffStatus !== null ? [[id, handoffStatus]] : []),
    machineReachability: () => machineState,
  });
  return {
    machineState,
    now: sampleNow,
    frozen,
    runningHandoffOp,
    leadRestartInProgress,
    uploadsInFlight,
    handoffStatus,
    handoffStatusJson,
    restartCanQueue,
    delivery: require('./delivery-status.js').publicDelivery(hub, thread, sampleNow),
    hub: sampleHub,
  };
}

// `options.pollingThreads`: polling rows the caller already scanned in this request; the delegation lookup uses
// them instead of scanning every thread again.
async function isDynamicProofCurrent(hub, id, thread, deps, noticeIndex, options = {}) {
  const now = typeof hub.now === 'function' ? hub.now() : Date.now();
  if (deps.expiresAt !== null && deps.expiresAt !== undefined && now >= deps.expiresAt) return false;
  if (thread.assistant && (!noticeIndex?.isReady() || noticeIndex.version !== deps.noticeVersion)) return false;
  if (canReadDelegation(hub, deps.isSpecial) && (await require('./project-delegation.js').cacheKeyForTarget(hub, id, { threads: options.pollingThreads })) !== deps.delegationKey) return false;
  if (Boolean(hub.runningHandoffOps?.has(id)) !== deps.runningHandoffOp) return false;
  if (restartInProgress(hub, thread) !== deps.leadRestartInProgress) return false;
  if ((hub.uploadsInFlight?.get(id) || 0) !== deps.uploadsInFlight) return false;
  if (JSON.stringify(hub.handoffStatus?.get(id) ?? null) !== deps.handoffStatusJson) return false;
  if (machineStateOf(hub, thread) !== deps.machineState) return false;
  if (JSON.stringify(require('./delivery-status.js').publicDelivery(hub, thread, now)) !== deps.deliveryJson) return false;
  const leadSessions = (thread.sessions || []).filter((item) => item.role === 'lead');
  if (leadSessions.length !== deps.sessionParsedRefs.length) return false;
  for (let i = 0; i < leadSessions.length; i++) {
    const key = `${thread.machine}/${leadSessions[i].name}`;
    const storeEntry = hub.transcripts?.get(key);
    const ref = deps.sessionParsedRefs[i];
    const expected = ref instanceof WeakRef ? ref.deref() : ref;
    if (!expected || !storeEntry || storeEntry.parsed !== expected) return false;
  }
  return true;
}

async function validateCachedEntry(hub, id, entry, { noticeIndex }) {
  const now = typeof hub.now === 'function' ? hub.now() : Date.now();
  if (entry.expiresAt !== null && now >= entry.expiresAt) {
    return { valid: false, prefetched: undefined };
  }
  const thread = hub.readSnapshot ? await hub.readSnapshot(id, { locked: false }) : await hub.threadSnapshot(id);
  const expectedThread = entry.deps.threadRef instanceof WeakRef ? entry.deps.threadRef.deref() : entry.deps.threadRef;
  if (!Object.isFrozen(thread) || !expectedThread || thread !== expectedThread) {
    return { valid: false, prefetched: { forThread: thread } };
  }
  const views = require('./views.js');
  if (entry.deps.needsSlugCheck) {
    const slug = await views.discoverSlug(thread, hub);
    if (slug) return { valid: false, prefetched: { forThread: thread } };
  }
  if (thread.assistant) {
    if (!noticeIndex?.isReady() || noticeIndex.version !== entry.deps.noticeVersion) {
      return { valid: false, prefetched: { forThread: thread, slugChecked: true } };
    }
  }
  const parent = thread.parent
    ? await (hub.readSnapshot ? hub.readSnapshot(thread.parent, { locked: false }) : hub.threadSnapshot(thread.parent)).catch(() => null)
    : null;
  if (parentPrKey(parent, thread) !== entry.deps.parentPrKey) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent } };
  }
  const settingsStore = require('./settings.js');
  const settings = await settingsStore.load(hub);
  const liveRestart = require('./live-restart.js');
  const restartCanQueue = liveRestart.isPending(thread) ? await liveRestart.canAcceptHeldInput(hub, thread) : false;
  if (settingsSliceKey(settings, thread, parent) !== entry.deps.settingsSlice || restartCanQueue !== entry.deps.restartCanQueue) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings } };
  }
  const board = !entry.deps.isSpecial
    ? (!thread.project || typeof hub.machines !== 'function' ? { groups: [], group: null, group_explicit: false } : await require('./boards.js').getThreadGroup(hub, thread))
    : undefined;
  const boardJson = board === undefined ? undefined : JSON.stringify(board);
  if (boardJson !== entry.deps.boardJson) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board } };
  }
  const planStatus = await views.currentStatus(hub, thread);
  const documents = await require('./documents.js').list(thread, hub);
  const documentsJson = JSON.stringify(documents);
  if (planStatus !== entry.deps.planStatus || documentsJson !== entry.deps.documentsJson) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents } };
  }
  const packageParts = await require('./packages.js').archivePartWarnings(hub, thread);
  if (JSON.stringify(packageParts) !== entry.deps.packageParts) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents, packageParts } };
  }
  if (canReadDelegation(hub, entry.deps.isSpecial)) {
    const projectLeadDelegation = await require('./project-delegation.js').publicForTarget(hub, id);
    if (require('./project-delegation.js').cacheKeyOf(projectLeadDelegation) !== entry.deps.delegationKey) {
      return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents, packageParts, projectLeadDelegation } };
    }
  }
  const runningHandoffOp = Boolean(hub.runningHandoffOps?.has(id));
  const uploadsInFlight = hub.uploadsInFlight?.get(id) || 0;
  const handoffStatusJson = JSON.stringify(hub.handoffStatus?.get(id) ?? null);
  if (
    machineStateOf(hub, thread) !== entry.deps.machineState
    || runningHandoffOp !== entry.deps.runningHandoffOp
    || restartInProgress(hub, thread) !== entry.deps.leadRestartInProgress
    || uploadsInFlight !== entry.deps.uploadsInFlight
    || handoffStatusJson !== entry.deps.handoffStatusJson
  ) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents } };
  }
  const leadSessions = (thread.sessions || []).filter((item) => item.role === 'lead');
  if (leadSessions.length !== entry.deps.sessionParsedRefs.length) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents } };
  }
  const sessionResults = await Promise.all(leadSessions.map((session) => sessionChatItemsWithProof(hub, thread, session)));
  const sessionParsed = sessionResults.map((item) => item.items);
  const sessionProved = sessionResults.map((item) => item.proved);
  for (let i = 0; i < leadSessions.length; i++) {
    const key = `${thread.machine}/${leadSessions[i].name}`;
    const storeEntry = hub.transcripts?.get(key);
    const ref = entry.deps.sessionParsedRefs[i];
    const expectedParsed = ref instanceof WeakRef ? ref.deref() : ref;
    if (!sessionProved[i] || !expectedParsed || !storeEntry || storeEntry.parsed !== sessionParsed[i] || sessionParsed[i] !== expectedParsed) {
      return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents, sessionParsed, sessionProved } };
    }
  }
  if (!(await isDynamicProofCurrent(hub, id, thread, { ...entry.deps, expiresAt: entry.expiresAt }, noticeIndex))) {
    return { valid: false, prefetched: { forThread: thread, slugChecked: true, parent, settings, board, planStatus, documents, sessionParsed, sessionProved } };
  }
  return { valid: true, thread };
}

/** The cache key for one chat representation: thread id, normalized compact query (if any) and encoding. */
function chatCacheKey(id, compact, encoding) {
  return id + (compact ? '\0' + JSON.stringify(compact) : '') + (encoding === 'gzip' ? '\0gzip' : '');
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
  includeThread = false,
  compact,
  encoding = 'identity',
} = {}) {
  const remotePlan = require('./remote-plan.js');
  const searching = compact?.mode === 'search';
  const cacheKey = chatCacheKey(id, compact, encoding);
  const representation = encoding === 'gzip' ? { encoding } : {};
  const sequence = compact && cache ? cache.revisions.begin() : 0;
  let startToken = cache && !searching ? cache.beginRead(cacheKey) : null;
  let dueWorkRan = false;
  let prefetched;
  try {
    const cached = cache && !searching ? cache.get(cacheKey) : undefined;
    if (cached) {
      const check = await validateCachedEntry(hub, id, cached, { noticeIndex });
      if (check.valid) {
        remotePlan.refresh(hub, check.thread);
        if (onDueWork) await onDueWork(check.thread, hub);
        dueWorkRan = true;
        const stillValidAfterDueWork = cache.isTokenCurrent(cacheKey, startToken)
          && cache.entries.get(cacheKey) === cached
          && await isDynamicProofCurrent(hub, id, check.thread, { ...cached.deps, expiresAt: cached.expiresAt }, noticeIndex)
          && await planDiscoveryPending(hub, check.thread) === cached.deps.planDiscoveryPending
          && restartInProgress(hub, check.thread) === cached.deps.leadRestartInProgress
          && cache.isTokenCurrent(cacheKey, startToken)
          && cache.entries.get(cacheKey) === cached;
        if (stillValidAfterDueWork) {
          if (etagMatches(ifNoneMatch, cached.etag)) {
            return { status: 304, etag: cached.etag, cacheHit: true, ...representation, ...(includeThread ? { thread: check.thread } : {}) };
          }
          return {
            status: 200,
            etag: cached.etag,
            bodyBytes: cached.bodyBytes,
            cacheHit: true,
            ...representation,
            ...(includeResult ? { result: JSON.parse(encoding === 'gzip' ? require('node:zlib').gunzipSync(cached.bodyBytes) : cached.bodyBytes) } : {}),
            ...(includeThread ? { thread: check.thread } : {}),
          };
        }
        cache.endRead(startToken);
        startToken = cache.beginRead(cacheKey);
      } else if (cache.isTokenCurrent(cacheKey, startToken)) {
        prefetched = check.prefetched;
      } else {
        cache.endRead(startToken);
        startToken = cache.beginRead(cacheKey);
      }
    }

    const deps = await gatherDependencies(hub, id, { noticeIndex, prefetched, compact: Boolean(compact) });
    prefetched = undefined;

    const liveRestart = require('./live-restart.js');
    let restartCanQueue = false;
    let sampleConsistent = true;
    if (liveRestart.isPending(deps.thread)) {
      const preRunning = Boolean(hub.runningHandoffOps?.has(id));
      const preRestarting = restartInProgress(hub, deps.thread);
      restartCanQueue = await liveRestart.canAcceptHeldInput(hub, deps.thread);
      const postRunning = Boolean(hub.runningHandoffOps?.has(id));
      const postRestarting = restartInProgress(hub, deps.thread);
      if (preRunning !== postRunning || preRestarting !== postRestarting) {
        restartCanQueue = await liveRestart.canAcceptHeldInput(hub, deps.thread);
        if (Boolean(hub.runningHandoffOps?.has(id)) !== postRunning
          || restartInProgress(hub, deps.thread) !== postRestarting) sampleConsistent = false;
      }
    }

    const sample = captureDynamicSample(hub, id, deps.thread, { restartCanQueue });
    const delegationKey = canReadDelegation(hub, deps.isSpecial) ? require('./project-delegation.js').cacheKeyOf(deps.projectLeadDelegation) : '';
    const { result, thread, expiresAt } = assembleChatFromDeps(hub, deps, sample);
    if (decorate) await decorate(result, thread, sample, hub);
    if (thread.project_lead) {
      result.thread.project_lead_retired = (thread.project_lead_generation || 0) !== (await require('./project-lead.js').currentGeneration(hub, thread)).generation || await require('./project-lead.js').deleted(hub, thread.project);
      delete result.thread.project_lead_generation;
    }
    delete result.thread.sourceGeneration;
    const discoveryPending = !searching && await planDiscoveryPending(hub, thread);
    if (discoveryPending) result.thread.plan_discovery_pending = true;
    const responseResult = compact ? require('./compact.js').projectChat(result, compact, { revisionIndex: cache?.revisions, sequence }) : result;
    if (compact?.mode === 'latest' && thread.assistant) responseResult.notice_revision = noticeIndex?.revision?.() ?? null;
    if (searching) {
      remotePlan.refresh(hub, thread);
      if (onDueWork) await onDueWork(thread, hub);
      return { status: 200, result: responseResult, thread };
    }
    const identity = serializeChatResponse(responseResult);
    const { bodyBytes, etag } = encoding === 'gzip'
      ? require('./chat-encoding.js').encode(identity, encoding)
      : { bodyBytes: identity, etag: computeEtag(identity) };

    if (!dueWorkRan) {
      remotePlan.refresh(hub, thread);
      if (onDueWork) await onDueWork(thread, hub);
    }

    const { primaryRepo } = require('./multi-repo.js');
    const proofDeps = {
      threadRef: Object.isFrozen(deps.thread) ? new WeakRef(deps.thread) : null,
      needsSlugCheck: Boolean(!deps.isSpecial && !deps.thread.target_pr && !deps.thread.slug && primaryRepo(deps.thread).worktree),
      isAssistant: Boolean(deps.thread.assistant),
      noticeVersion: deps.noticeVersion,
      parentPrKey: parentPrKey(deps.parent, deps.thread),
      settingsSlice: settingsSliceKey(deps.settings, deps.thread, deps.parent),
      restartCanQueue: sample.restartCanQueue,
      isSpecial: deps.isSpecial,
      delegationKey,
      boardJson: deps.board === undefined ? undefined : JSON.stringify(deps.board),
      planStatus: deps.planStatus,
      packageParts: JSON.stringify(deps.packageParts),
      documentsJson: JSON.stringify(deps.documents),
      machineState: sample.machineState,
      planDiscoveryPending: discoveryPending,
      deliveryJson: JSON.stringify(sample.delivery),
      runningHandoffOp: sample.runningHandoffOp,
      leadRestartInProgress: sample.leadRestartInProgress,
      uploadsInFlight: sample.uploadsInFlight,
      handoffStatusJson: sample.handoffStatusJson,
      sessionParsedRefs: deps.sessionParsed.map((parsed) => (parsed && typeof parsed === 'object' ? new WeakRef(parsed) : parsed)),
    };

    const canFallback304 = Boolean(cache) && (!thread.assistant || Boolean(noticeIndex?.isReady()));
    const allTranscriptsProved = Array.isArray(deps.sessionProved)
      && deps.sessionProved.length === deps.leadSessions.length
      && deps.sessionProved.every(Boolean);
    let published = false;
    let freshAfterDueWork = false;
    if (cache && allTranscriptsProved && sampleConsistent && Object.isFrozen(deps.thread) && deps.slugPersisted && (!thread.assistant || deps.noticesFromIndex)) {
      const latestThread = await (hub.readSnapshot ? hub.readSnapshot(id, { locked: false }) : hub.threadSnapshot(id)).catch(() => null);
      // Machine aliases can change without a thread write. Check the classification for both
      // stored responses and freshly built responses that might satisfy If-None-Match.
      if (latestThread === deps.thread && cache.isTokenCurrent(cacheKey, startToken)
        && await planDiscoveryPending(hub, thread) === discoveryPending) {
        const dynamicCurrent = await isDynamicProofCurrent(hub, id, deps.thread, { ...proofDeps, expiresAt }, noticeIndex);
        if (dynamicCurrent && restartInProgress(hub, deps.thread) === sample.leadRestartInProgress
          && cache.isTokenCurrent(cacheKey, startToken)) {
          published = cache.setIfUnchanged(cacheKey, startToken, {
            etag,
            bodyBytes,
            expiresAt,
            deps: proofDeps,
          });
          freshAfterDueWork = true;
        } else if (cache.isTokenCurrent(cacheKey, startToken)) {
          // Local transcript fallback (no hub.transcripts entry) cannot be cached across requests,
          // but can still satisfy If-None-Match on the freshly rebuilt response if nothing changed after assembly.
          const nowAfter = typeof hub.now === 'function' ? hub.now() : Date.now();
          const notExpired = expiresAt === null || nowAfter < expiresAt;
          const noticeCurrent = !thread.assistant || (noticeIndex?.isReady() && noticeIndex.version === deps.noticeVersion);
          const delegationCurrent = !canReadDelegation(hub, deps.isSpecial) || (await require('./project-delegation.js').cacheKeyForTarget(hub, id)) === delegationKey;
          const metaCurrent = machineStateOf(hub, deps.thread) === sample.machineState
            && Boolean(hub.runningHandoffOps?.has(id)) === sample.runningHandoffOp
            && restartInProgress(hub, deps.thread) === sample.leadRestartInProgress
            && (hub.uploadsInFlight?.get(id) || 0) === sample.uploadsInFlight
            && JSON.stringify(hub.handoffStatus?.get(id) ?? null) === sample.handoffStatusJson;
          const transcriptsConsistent = deps.leadSessions.every((session, i) => {
            const storeEntry = hub.transcripts?.get(`${deps.thread.machine}/${session.name}`);
            return !storeEntry || storeEntry.parsed === deps.sessionParsed[i];
          });
          if (notExpired && noticeCurrent && delegationCurrent && metaCurrent && transcriptsConsistent && cache.isTokenCurrent(cacheKey, startToken)) {
            freshAfterDueWork = true;
          }
        }
      }
    }

    if (canFallback304 && (published || freshAfterDueWork) && etagMatches(ifNoneMatch, etag)) {
      return { status: 304, etag, cacheHit: false, ...representation, ...(includeThread ? { thread } : {}) };
    }
    return {
      status: 200,
      etag,
      bodyBytes,
      cacheHit: false,
      ...representation,
      ...(includeResult ? { result: responseResult } : {}),
      ...(includeThread ? { thread } : {}),
    };
  } finally {
    if (cache && startToken) cache.endRead(startToken);
  }
}

module.exports = {
  ChatResponseCache,
  captureDynamicSample,
  chatCacheKey,
  computeEtag,
  conditionalChat,
  createChatCache,
  decorateChatResult,
  etagMatches,
  serializeChatJson,
  serializeChatResponse,
  isDynamicProofCurrent,
};

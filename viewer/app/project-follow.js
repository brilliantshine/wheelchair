'use strict';

const { createHash } = require('node:crypto');
const { collectNeeds, doneBoundary, resolveThreadStatus } = require('./status.js');
const completion = require('./completion-merges.js');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const projectLead = require('./project-lead.js');

const PRIVATE_KEYS = Object.freeze([
  '_project_follow_journal',
  '_project_follows',
  '_project_follow_pending',
  '_project_follow_ops',
  '_project_delegations',
  '_project_schedules',
  '_project_schedule_runs',
  '_project_stopped_threads',
  '_project_lead_notices',
]);
const ALLOW_FOLLOW_WRITE = Symbol('wheelchair.projectFollowWrite');
const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');
const HISTORY_LIMIT = 50;
const COMPACT_THRESHOLD = 100;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;

const VALID_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

const DECISION_LABELS = Object.freeze({
  question: 'Question needs an answer',
  approval: 'Approval needed',
  reach: 'Cross-project message permission needed',
  permit: 'Pull request permission needed',
  command: 'Command approval needed',
  sudo: 'Root command approval needed',
});

const NEEDS_REASON_LABELS = Object.freeze({
  startup_stuck: 'Session stuck at startup',
  permission_prompt: 'Permission needed',
  lead_turn_failure: 'Lead turn failed',
  sessions_ended: 'Sessions ended',
  quiet_agent: 'Agent needs attention',
  message_start_failed: 'An agent may have missed a message',
  prompt_stuck: 'An agent is stuck on its screen',
  lead_recovery_failed: 'Model recovery paused',
  initialization_recovery: 'The new lead could not finish starting',
});

const BLOCKER_TYPE_LABELS = Object.freeze({
  sign_in: 'Sign-in required',
  codex_preflight: 'Codex preflight failed',
  wait_provider: 'Provider is left out in Settings',
  wait_models: 'Check provider settings in Models',
  wait_other: 'Lead is waiting to start',
  failed_start: "Lead couldn't start",
  usage_limit: 'Lead paused at a usage limit',
});

const ALLOWED_CARD_BLOCKER_TYPES = new Set(['sign_in', 'codex_preflight']);
const DEFAULT_NEEDS_LABEL = 'Thread needs attention';

function safeId(value) {
  return typeof value === 'string' && VALID_ID_RE.test(value) ? value : null;
}

function waitCategory(reason) {
  if (/left out in Settings/i.test(reason || '')) return 'provider';
  if (/Settings → Models/i.test(reason || '')) return 'models';
  return 'other';
}

function waitText(category) {
  return BLOCKER_TYPE_LABELS[`wait_${category}`] || BLOCKER_TYPE_LABELS.wait_other;
}

function mergeText(snapshot, earlier) {
  const plural = (snapshot?.prs?.length || 0) > 1;
  if (!earlier) return plural ? 'Pull requests merged' : 'Pull request merged';
  return plural ? 'Pull requests merged for earlier work' : 'Pull request merged for earlier work';
}

function buildNeedFactFields(need, card) {
  const cardId = safeId(need.card_id);
  const cardKind = Object.hasOwn(DECISION_LABELS, need.kind) ? need.kind : (need.kind === 'needs' ? 'needs' : null);
  if (cardKind !== 'needs') {
    return {
      category: 'decision',
      ...(cardId ? { card_id: cardId } : {}),
      ...(cardKind ? { card_kind: cardKind } : {}),
      label: DECISION_LABELS[cardKind] || DEFAULT_NEEDS_LABEL,
    };
  }
  const blockerType = card?.blocker_type && ALLOWED_CARD_BLOCKER_TYPES.has(card.blocker_type) ? card.blocker_type : null;
  const reason = card?.reason && Object.hasOwn(NEEDS_REASON_LABELS, card.reason) ? card.reason : null;
  const session = safeId(card?.waiting_session);
  const label = (blockerType && BLOCKER_TYPE_LABELS[blockerType])
    || (reason && NEEDS_REASON_LABELS[reason])
    || DEFAULT_NEEDS_LABEL;
  return {
    category: 'blocker',
    ...(cardId ? { card_id: cardId } : {}),
    card_kind: 'needs',
    ...(reason ? { reason } : {}),
    ...(blockerType ? { blocker_type: blockerType } : {}),
    ...(session ? { session } : {}),
    label,
  };
}

function makeFactId(threadId, key) {
  return createHash('sha256').update(JSON.stringify([threadId, key])).digest('hex');
}

function pendingKey(sourceId, generation, factId) {
  return `${sourceId}:${generation}:${factId}`;
}

function authorizeFollowWrite(thread) {
  if (thread && typeof thread === 'object') {
    thread[ALLOW_FOLLOW_WRITE] = true;
  }
  return thread;
}

function scheduleDelivery(hub, threadId) {
  if (!hub || hub.closed || !threadId) return;
  const invoke = () => {
    if (hub.closed) return;
    try {
      const delivery = hub.followDelivery || require('./project-follow-delivery.js');
      if (typeof delivery?.schedule === 'function') delivery.schedule(hub, threadId);
    } catch (error) {
      if (error?.code !== 'MODULE_NOT_FOUND') throw error;
    }
  };
  const lock = hub.threadLocks?.get(threadId);
  if (lock) {
    const tracked = lock.catch(() => {}).then(invoke);
    hub._projectFollowOps ||= new Set();
    hub._projectFollowOps.add(tracked);
    tracked.finally(() => hub._projectFollowOps?.delete(tracked));
    return;
  }
  invoke();
}

function withSourceGate(hub, sourceId, operation) {
  if (!hub || !sourceId) return operation();
  hub._projectFollowSourceGates ||= new Map();
  const previous = hub._projectFollowSourceGates.get(sourceId) || Promise.resolve();
  const work = previous.catch(() => {}).then(operation);
  const retained = work.catch(() => {}).finally(() => {
    if (hub._projectFollowSourceGates?.get(sourceId) === retained) {
      hub._projectFollowSourceGates.delete(sourceId);
    }
  });
  hub._projectFollowSourceGates.set(sourceId, retained);
  return work;
}

function ensureJournal(previous, thread) {
  const base = (thread?.[ALLOW_FOLLOW_WRITE] && thread?._project_follow_journal)
    || previous?._project_follow_journal
    || (!previous && thread?._project_follow_journal)
    || null;
  if (!base || typeof base !== 'object') {
    return { seq: 0, compacted_before_seq: 0, facts: [], episodes: {} };
  }
  return {
    seq: Number.isInteger(base.seq) && base.seq >= 0 ? base.seq : 0,
    compacted_before_seq: Number.isInteger(base.compacted_before_seq) && base.compacted_before_seq >= 0 ? base.compacted_before_seq : 0,
    facts: Array.isArray(base.facts) ? structuredClone(base.facts) : [],
    episodes: base.episodes && typeof base.episodes === 'object' ? structuredClone(base.episodes) : {},
  };
}

function withFollowAndSourceLock(hub, destinationId, sourceId, fn) {
  return withSourceGate(hub, sourceId, () =>
    hub.withThread(destinationId, () =>
      hub.withThread(sourceId, fn)));
}

function isOpenOfferCard(card) {
  return Boolean(card && card.kind === 'offer' && !card.replaced && !card.answered && !card.retracted_at);
}

function isOpenPrivateSecretCard(card) {
  return Boolean(card && card.kind === 'private_secret' && !card.answered && !card.replaced && !card.retracted_at);
}

function isStartBuildingApprovalCard(card) {
  return Boolean(card && card.kind === 'approval' && card.answered && card.answered_action === 'start-building' && !card.replaced && !card.retracted_at);
}

function isOpenBrokenCurrentCheck(thread, card) {
  if (!thread || !card || card.kind !== 'check' || card.replaced || card.answered || card.retracted_at) return false;
  if (!Array.isArray(card.steps) || !card.steps.some((s) => s.agent === 'broken')) return false;
  return Boolean(require('./follow-through-consent.js').currentCheckDone(thread, card));
}

function ensureFollowActiveInPlace(dest, source, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  dest._project_follows ||= {};
  dest._project_follow_pending ||= {};
  const existing = dest._project_follows[source.id];
  if (existing && existing.status === 'active') {
    return { follow: existing, created: false, reactivated: false };
  }
  if (existing && existing.status === 'paused') {
    existing.status = 'active';
    delete existing.pause_reason;
    existing.updated_at = nowIso;
    return { follow: existing, created: false, reactivated: true };
  }
  const generation = (existing?.generation || 0) + 1;
  const baselineSeq = source._project_follow_journal?.seq || 0;
  const entry = {
    thread_id: source.id,
    generation,
    status: 'active',
    followed_at: nowIso,
    updated_at: nowIso,
    baseline_seq: baselineSeq,
    observed_through_seq: baselineSeq,
    recent_facts: [],
    truncated: false,
  };
  dest._project_follows[source.id] = entry;
  return { follow: entry, created: true, reactivated: false };
}

function protectDestinationState(previous, thread) {
  if (!previous || !thread) return;
  if (!thread[ALLOW_FOLLOW_WRITE]) {
    for (const key of ['_project_follows', '_project_follow_pending', '_project_follow_ops', '_project_delegations', '_project_lead_notices', '_project_schedules', '_project_schedule_runs', '_project_stopped_threads']) {
      if (Object.hasOwn(previous, key)) {
        thread[key] = structuredClone(previous[key]);
      } else {
        delete thread[key];
      }
    }
  }
  if (thread.project_lead && thread._project_delegations) {
    require('./project-delegation.js').reconcileLimitPauses(thread);
  }
}

function deriveCompletionFacts(previous, after, emit) {
  if (after.package) return;
  const current = completion.canonical(after);
  const done = doneBoundary(after)?.card;
  const accepted = Boolean(done?.id && !(previous.cards || []).some((c) => c.id === done.id));
  const prevCanonical = completion.canonical(previous);
  for (const [identity, evidence] of Object.entries(after._completion_evidence || {})) {
    if (after.round && current?.identity !== identity) continue;
    if (!evidence.merged || previous._completion_evidence?.[identity]?.merged || evidence.historical) continue;
    if (current?.identity === identity && accepted) continue;
    if (completion.sameSnapshot(prevCanonical, evidence.snapshot) && completion.isMerged(previous, prevCanonical)) continue;
    const safeIdentity = safeId(identity);
    emit(`merge:${identity}`, {
      category: 'completion',
      milestone: 'merged',
      ...(safeIdentity ? { completion_identity: safeIdentity } : {}),
      label: mergeText(evidence.snapshot, true),
    });
  }
  if (accepted) {
    const doneId = safeId(done.id);
    if (current && completion.isMerged(after, current)) {
      const safeIdentity = safeId(current.identity);
      emit(`merge:${current.identity}`, {
        category: 'completion',
        milestone: 'merged',
        ...(safeIdentity ? { completion_identity: safeIdentity } : {}),
        ...(doneId ? { card_id: doneId } : {}),
        card_kind: 'done',
        label: mergeText(current, false),
      });
    } else {
      emit(`done:${done.id}`, {
        category: 'completion',
        milestone: 'done',
        ...(doneId ? { card_id: doneId } : {}),
        card_kind: 'done',
        label: 'Lead posted Done',
      });
    }
  }
}

function derivePackageFacts(previous, after, emit) {
  if (!after.package) return;
  const finishedAt = after.package.finished_at;
  if (!finishedAt) return;
  if (after[LIVE_FINISH] !== finishedAt) return;
  if (previous?.package?.finished_at === finishedAt) return;
  if (after._package_reconcile?.restored_finish_at === finishedAt) return;
  emit(`package-finish:${finishedAt}`, {
    category: 'completion',
    milestone: after.package.stopped_at ? 'package_stopped' : 'package_finished',
    label: after.package.stopped_at ? 'Package stopped' : 'Package finished',
  });
}

/**
 * Derive source-thread follow facts atomically with the thread write and preserve
 * journal/destination follow state across stale full saves.
 */
function deriveSourceFacts(previous, thread, now = Date.now()) {
  if (!thread || typeof thread !== 'object') return;
  protectDestinationState(previous, thread);
  const journal = ensureJournal(previous, thread);
  const old = previous || {};
  const eligible = Boolean(
    previous
    && !thread.assistant
    && !thread.project_lead
    && !thread.archived
    && !thread.handed_off
    && !old.handed_off
    && !(thread.stub && !(thread.sessions || []).length),
  );

  if (!eligible) {
    thread._project_follow_journal = journal;
    delete thread[ALLOW_FOLLOW_WRITE];
    return;
  }

  const atIso = new Date(now).toISOString();
  const emit = (key, fields) => {
    if (journal.episodes[key]) return;
    journal.episodes[key] = true;
    journal.seq += 1;
    journal.facts.push({
      seq: journal.seq,
      fact_id: makeFactId(thread.id, key),
      key,
      at: atIso,
      ...fields,
    });
  };

  const emitRecurring = (baseKey, active, fields, extraEpisode = {}) => {
    const prevEp = journal.episodes[baseKey];
    const count = typeof prevEp === 'object' && prevEp ? (prevEp.count || 0) : 0;
    const wasActive = typeof prevEp === 'object' && prevEp ? Boolean(prevEp.active) : false;
    if (active) {
      if (!wasActive) {
        const nextCount = count + 1;
        journal.episodes[baseKey] = { count: nextCount, active: true, ...extraEpisode };
        const key = `${baseKey}:${nextCount}`;
        journal.seq += 1;
        journal.facts.push({
          seq: journal.seq,
          fact_id: makeFactId(thread.id, key),
          key,
          at: atIso,
          ...fields,
        });
      }
    } else if (wasActive) {
      journal.episodes[baseKey] = { count, active: false };
    }
  };

  deriveCompletionFacts(old, thread, emit);
  derivePackageFacts(old, thread, emit);

  const previousNeeds = new Set(collectNeeds(old).map((n) => n.card_id));
  const currentNeeds = collectNeeds(thread);
  const currentNeedIds = new Set(currentNeeds.map((n) => n.card_id));

  for (const [epKey, epVal] of Object.entries(journal.episodes)) {
    if (epKey.startsWith('blocker:') && epVal && typeof epVal === 'object' && epVal.active && epVal.card_id && !currentNeedIds.has(epVal.card_id)) {
      journal.episodes[epKey] = { count: epVal.count || 0, active: false };
    }
  }

  const signInWaitSessions = new Set();
  for (const need of currentNeeds) {
    if (!need.card_id) continue;
    const card = (thread.cards || []).find((c) => c.id === need.card_id);
    if (card?.blocker_type === 'sign_in' && card.waiting_session) {
      signInWaitSessions.add(card.waiting_session);
    }
    if (previousNeeds.has(need.card_id)) continue;
    const fields = buildNeedFactFields(need, card);
    if (fields.blocker_type === 'sign_in') {
      emit(`need:${need.card_id}`, fields);
      continue;
    }
    if (fields.session && fields.blocker_type) {
      const baseKey = `blocker:${fields.session}:${fields.blocker_type}`;
      emitRecurring(baseKey, true, fields, { card_id: need.card_id });
      continue;
    }
    emit(`need:${need.card_id}`, fields);
  }

  const prevCardsById = new Map((old.cards || []).filter((c) => c?.id).map((c) => [c.id, c]));
  const currentCardIds = new Set(require('./rounds.js').currentCards(thread).map(c => c.id));
  for (const card of thread.cards || []) {
    const cardId = safeId(card?.id);
    if (!cardId) continue;
    const prevCard = prevCardsById.get(card.id);
    if (currentCardIds.has(card.id) && isOpenOfferCard(card) && !isOpenOfferCard(prevCard)) {
      emit(`offer:${card.id}`, {
        category: 'decision',
        card_id: cardId,
        card_kind: 'offer',
        label: 'Offer ready (plan or keep talking)',
        delegation_only: true,
      });
    }
    if (isOpenBrokenCurrentCheck(thread, card) && !isOpenBrokenCurrentCheck(old, prevCard)) {
      emit(`check:${card.id}`, {
        category: 'decision',
        card_id: cardId,
        card_kind: 'check',
        label: 'Check found broken steps',
        delegation_only: true,
      });
    }
    if (isOpenPrivateSecretCard(card) && !isOpenPrivateSecretCard(prevCard)) {
      emit(`private_secret:${card.id}`, {
        category: 'decision',
        card_id: cardId,
        card_kind: 'private_secret',
        label: 'Private credential needed (requires you)',
        delegation_only: true,
      });
    }
    if (currentCardIds.has(card.id) && isStartBuildingApprovalCard(card) && !isStartBuildingApprovalCard(prevCard)) {
      emit(`plan_approved:${card.id}`, {
        category: 'completion',
        kind: 'plan_approved',
        card_id: cardId,
        label: 'Plan approved and building started',
        delegation_only: true,
      });
    }
  }

  const priorSessions = new Map((old.sessions || []).map((s) => [s.name, s]));
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || !session.name) continue;
    const sessionId = safeId(session.name);
    if (!sessionId) continue;
    const prior = priorSessions.get(session.name);

    const isWaiting = session.status === 'waiting';
    const wCat = isWaiting ? waitCategory(session.waiting_reason) : null;
    for (const cat of ['provider', 'models', 'other']) {
      const active = isWaiting && wCat === cat && !(cat === 'other' && signInWaitSessions.has(session.name));
      emitRecurring(`wait:${sessionId}:${cat}`, active, {
        category: 'blocker',
        blocker_type: `wait_${cat}`,
        session: sessionId,
        label: waitText(cat),
      });
    }

    const isFailed = session.status === 'failed' && !session.live;
    emitRecurring(`failed:${sessionId}`, isFailed, {
      category: 'blocker',
      blocker_type: 'failed_start',
      session: sessionId,
      label: session.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start",
    });

    const paused = Boolean(session.live && session.limited_until && Date.parse(session.limited_until) > now);
    const deadline = Date.parse(prior?.limited_until);
    const resumed = deadline <= now && (old.sent || []).some((m) => m.to === session.name && Date.parse(m.at) >= deadline);
    const wasPaused = Boolean(prior?.limited_until && !resumed);
    if (paused && !wasPaused) {
      emitRecurring(`pause:${sessionId}`, true, {
        category: 'blocker',
        blocker_type: 'usage_limit',
        session: sessionId,
        label: 'Lead paused at a usage limit',
      });
    } else if (!paused && (!session.limited_until || !wasPaused || resumed)) {
      emitRecurring(`pause:${sessionId}`, false, {});
    }
  }

  thread._project_follow_journal = journal;
  delete thread[ALLOW_FOLLOW_WRITE];
}

function isHandoffInFlight(hub, thread) {
  if (!thread) return false;
  if (thread.handoff_op) return true;
  try {
    return Boolean(require('./handoff.js').hasUnresolvedExport(thread));
  } catch {
    return false;
  }
}

function isUnopenedStub(hub, thread) {
  return Boolean(thread?.stub && !(thread.sessions || []).length);
}

/**
 * Validate destination (and optional source) eligibility and canonical project scope.
 */
async function eligibility(hub, destination, source = null, ctx = {}) {
  if (!destination || !destination.project_lead || destination.assistant || destination.archived || destination.handed_off) {
    return { eligible: false, reason: 'invalid_destination' };
  }
  const settingsValue = ctx.settingsValue || await require('./settings.js').load(hub);
  const registry = ctx.registry || await hub.machines();
  const canonical = await require('./settings.js').canonicalMachine(hub, destination.machine, registry);
  const destErr = projectLead.eligibility(destination, settingsValue, canonical, hub.removingProjects);
  const runtimeHold = ['project leads are off', 'this project is disconnected'].includes(destErr?.error);
  if (destErr && !runtimeHold) return { eligible: false, reason: destErr.error };
  const destKey = await projectLead.identity(hub, registry, destination.machine, destination.project);
  if (!destKey) {
    return { eligible: false, reason: 'missing_project_identity' };
  }
  if (!source) {
    if (ctx.requireSource) return { eligible: false, reason: 'source_missing', destination_key: destKey };
    return runtimeHold
      ? { eligible: false, reason: destErr.error, runtime_hold: true, destination_key: destKey }
      : { eligible: true, destination_key: destKey };
  }
  if (special(source)) return { eligible: false, reason: 'special_thread', destination_key: destKey };
  if (isUnopenedStub(hub, source)) return { eligible: false, reason: 'unopened_stub', destination_key: destKey };
  if (source.archived) return { eligible: false, reason: 'archived', destination_key: destKey };
  if (source.handed_off) return { eligible: false, reason: 'handed_off', destination_key: destKey };
  const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
  if (!sourceKey || sourceKey !== destKey) {
    return { eligible: false, reason: 'outside_project', destination_key: destKey, source_key: sourceKey };
  }
  if (isHandoffInFlight(hub, source)) return { eligible: false, reason: 'handoff_in_flight', destination_key: destKey };
  return runtimeHold
    ? { eligible: false, reason: destErr.error, runtime_hold: true, destination_key: destKey, source_key: sourceKey }
    : { eligible: true, destination_key: destKey, source_key: sourceKey };
}

function collectOpenBaselineFacts(source, now, { includeDelegationOnly = false } = {}) {
  const facts = [];
  const seenCardIds = new Set();
  const journalFacts = source._project_follow_journal?.facts || [];
  const byCardId = new Map();
  for (const f of journalFacts) {
    if (f.card_id) byCardId.set(f.card_id, f);
  }
  const signInWaitSessions = new Set();

  for (const need of collectNeeds(source)) {
    if (!need.card_id || seenCardIds.has(need.card_id)) continue;
    seenCardIds.add(need.card_id);
    const card = (source.cards || []).find((c) => c.id === need.card_id);
    if (card?.blocker_type === 'sign_in' && card.waiting_session) signInWaitSessions.add(card.waiting_session);
    const fields = buildNeedFactFields(need, card);
    const existing = byCardId.get(need.card_id);
    if (existing) {
      facts.push({
        seq: existing.seq,
        fact_id: existing.fact_id,
        key: existing.key,
        at: existing.at,
        ...fields,
        baseline: true,
      });
      continue;
    }
    const key = `need:${need.card_id}`;
    facts.push({
      seq: 0,
      fact_id: makeFactId(source.id, key),
      key,
      at: card?.created_at || card?.at || new Date(now).toISOString(),
      ...fields,
      baseline: true,
    });
  }

  if (includeDelegationOnly) {
    const currentCardIds = new Set(require('./rounds.js').currentCards(source).map(c => c.id));
    for (const card of source.cards || []) {
      const cardId = safeId(card?.id);
      if (!cardId || seenCardIds.has(card.id)) continue;
      let delFields = null;
      let keyPrefix = null;
      if (currentCardIds.has(card.id) && isOpenOfferCard(card)) {
        keyPrefix = 'offer';
        delFields = {
          category: 'decision',
          card_id: cardId,
          card_kind: 'offer',
          label: 'Offer ready (plan or keep talking)',
          delegation_only: true,
        };
      } else if (isOpenBrokenCurrentCheck(source, card)) {
        keyPrefix = 'check';
        delFields = {
          category: 'decision',
          card_id: cardId,
          card_kind: 'check',
          label: 'Check found broken steps',
          delegation_only: true,
        };
      } else if (isOpenPrivateSecretCard(card)) {
        keyPrefix = 'private_secret';
        delFields = {
          category: 'decision',
          card_id: cardId,
          card_kind: 'private_secret',
          label: 'Private credential needed (requires you)',
          delegation_only: true,
        };
      }
      if (!delFields) continue;
      seenCardIds.add(card.id);
      const existing = byCardId.get(card.id);
      if (existing && existing.key === `${keyPrefix}:${card.id}`) {
        facts.push({
          seq: existing.seq,
          fact_id: existing.fact_id,
          key: existing.key,
          at: existing.at,
          ...delFields,
          baseline: true,
        });
      } else {
        const key = `${keyPrefix}:${card.id}`;
        facts.push({
          seq: 0,
          fact_id: makeFactId(source.id, key),
          key,
          at: card.created_at || card.at || new Date(now).toISOString(),
          ...delFields,
          baseline: true,
        });
      }
    }
  }

  const latestLead = [...(source.sessions || [])].reverse().find((s) => s.role === 'lead' && s.name);
  const sessionId = latestLead ? safeId(latestLead.name) : null;
  if (latestLead && sessionId) {
    if (latestLead.status === 'waiting') {
      const cat = waitCategory(latestLead.waiting_reason);
      if (!(cat === 'other' && signInWaitSessions.has(latestLead.name))) {
        const key = `baseline:wait:${sessionId}:${cat}`;
        facts.push({
          seq: 0,
          fact_id: makeFactId(source.id, key),
          key,
          category: 'blocker',
          at: new Date(now).toISOString(),
          blocker_type: `wait_${cat}`,
          session: sessionId,
          label: waitText(cat),
          baseline: true,
        });
      }
    }
    if (latestLead.status === 'failed' && !latestLead.live) {
      const key = `baseline:failed:${sessionId}`;
      facts.push({
        seq: 0,
        fact_id: makeFactId(source.id, key),
        key,
        category: 'blocker',
        at: latestLead.ended_at || new Date(now).toISOString(),
        blocker_type: 'failed_start',
        session: sessionId,
        label: latestLead.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start",
        baseline: true,
      });
    }
    if (latestLead.live && latestLead.limited_until && Date.parse(latestLead.limited_until) > now) {
      const key = `baseline:pause:${sessionId}`;
      facts.push({
        seq: 0,
        fact_id: makeFactId(source.id, key),
        key,
        category: 'blocker',
        at: new Date(now).toISOString(),
        blocker_type: 'usage_limit',
        session: sessionId,
        label: 'Lead paused at a usage limit',
        baseline: true,
      });
    }
  }

  return facts;
}

/**
 * Remove unreserved (`status === 'pending'`) records for (sourceId, generation)
 * while leaving reserved/uncertain records intact so they can settle for their old generation.
 */
function cancelUnreserved(destination, sourceId, generation, reason = 'unfollow', now = Date.now()) {
  if (!destination?._project_follow_pending || typeof destination._project_follow_pending !== 'object') return 0;
  let removed = 0;
  for (const [key, entry] of Object.entries(destination._project_follow_pending)) {
    if (!entry || entry.source_thread_id !== sourceId) continue;
    if (generation != null && entry.generation !== generation) continue;
    if (entry.status === 'pending') {
      delete destination._project_follow_pending[key];
      removed += 1;
    }
  }
  if (removed > 0) destination[ALLOW_FOLLOW_WRITE] = true;
  return removed;
}

function appendRecentFact(follow, fact, deliveredAt) {
  follow.recent_facts ||= [];
  if (follow.recent_facts.some((f) => f.fact_id === fact.fact_id)) return;
  follow.recent_facts.push({
    fact_id: fact.fact_id,
    seq: fact.seq,
    key: fact.key,
    category: fact.category,
    at: fact.at,
    label: fact.label,
    ...(fact.card_id ? { card_id: fact.card_id } : {}),
    ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
    ...(fact.reason ? { reason: fact.reason } : {}),
    ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
    ...(fact.session ? { session: fact.session } : {}),
    ...(fact.milestone ? { milestone: fact.milestone } : {}),
    ...(fact.kind ? { kind: fact.kind } : {}),
    ...(fact.baseline ? { baseline: true } : {}),
    delivered_at: deliveredAt,
  });
  if (follow.recent_facts.length > HISTORY_LIMIT) {
    // Keep the recap window in source order when a stopped session settles late.
    follow.recent_facts.sort(compareEntriesSameSource);
    follow.recent_facts.splice(0, follow.recent_facts.length - HISTORY_LIMIT);
    follow.truncated = true;
  }
}

function computeFactOpenState(fact, source, now = Date.now()) {
  if (!source || source.archived || source.handed_off) return false;
  if (fact.category === 'completion') return false;
  if (fact.card_id) {
    if (fact.card_kind === 'offer') {
      return require('./rounds.js').currentCards(source).some((c) => c.id === fact.card_id && isOpenOfferCard(c));
    }
    if (fact.card_kind === 'check') {
      const card = (source.cards || []).find((c) => c.id === fact.card_id);
      return isOpenBrokenCurrentCheck(source, card);
    }
    if (fact.card_kind === 'private_secret') {
      return (source.cards || []).some((c) => c.id === fact.card_id && isOpenPrivateSecretCard(c));
    }
    return collectNeeds(source).some((n) => n.card_id === fact.card_id);
  }
  if (fact.session && fact.blocker_type) {
    const session = (source.sessions || []).find((s) => s.name === fact.session);
    if (!session) return false;
    if (fact.blocker_type.startsWith('wait_')) {
      const cat = fact.blocker_type.slice(5);
      if (session.status !== 'waiting' || waitCategory(session.waiting_reason) !== cat) return false;
      if (cat === 'other') {
        const hasSignIn = collectNeeds(source).some((n) => {
          const card = (source.cards || []).find((c) => c.id === n.card_id);
          return card?.blocker_type === 'sign_in' && card.waiting_session === fact.session;
        });
        if (hasSignIn) return false;
      }
      return true;
    }
    if (fact.blocker_type === 'failed_start') {
      return session.status === 'failed' && !session.live;
    }
    if (fact.blocker_type === 'usage_limit') {
      return Boolean(session.live && session.limited_until && Date.parse(session.limited_until) > now);
    }
  }
  return false;
}

function validateOperationId(operationId) {
  if (operationId === undefined || operationId === null) return null;
  if (typeof operationId !== 'string' || !operationId.trim() || operationId.length > 128) {
    throw appError(400, 'invalid operation_id');
  }
  return operationId;
}

function validateExpectedGeneration(expectedGeneration) {
  if (expectedGeneration === undefined || expectedGeneration === null) return null;
  if (!Number.isInteger(expectedGeneration) || expectedGeneration < 0) {
    throw appError(400, 'invalid expected_generation');
  }
  return expectedGeneration;
}

function getRecordedOp(dest, operationId) {
  const records = dest._project_follow_ops?.records;
  return operationId && records && Object.hasOwn(records, operationId) ? records[operationId] : null;
}

function recordOp(dest, operationId, info) {
  if (!operationId) return;
  // These identities keep a delayed retry bound to its original generation.
  dest._project_follow_ops = { records: { ...dest._project_follow_ops?.records, [operationId]: info } };
  dest[ALLOW_FOLLOW_WRITE] = true;
}

function publicFollowSummary(follow, source, pendingMap) {
  const pendingCount = Object.values(pendingMap || {}).filter(
    (p) => p && p.source_thread_id === follow.thread_id && p.generation === follow.generation,
  ).length;
  return {
    thread_id: follow.thread_id,
    title: source?.title || 'Untitled thread',
    generation: follow.generation,
    status: follow.status,
    ...(follow.pause_reason ? { pause_reason: follow.pause_reason } : {}),
    ...(follow.retire_reason ? { retire_reason: follow.retire_reason } : {}),
    followed_at: follow.followed_at,
    updated_at: follow.updated_at,
    pending_count: pendingCount,
    url: `/wheelchair/app/thread?id=${follow.thread_id}`,
  };
}

/**
 * Start following a source thread from a project-lead destination.
 */
async function follow(hub, destinationId, sourceId, options = {}) {
  const opId = validateOperationId(options.operation_id);
  const expGen = validateExpectedGeneration(options.expected_generation);
  if (destinationId === sourceId) {
    throw appError(409, 'cannot follow thread (special_thread)');
  }
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  let result;
  await withSourceGate(hub, sourceId, async () => {
    await hub.withThread(destinationId, async () => {
      await hub.withThread(sourceId, async () => {
        const [dest, source] = await Promise.all([
          hub.thread(destinationId),
          hub.thread(sourceId).catch(() => null),
        ]);

        const priorOp = getRecordedOp(dest, opId);
        if (priorOp) {
          if (priorOp.action !== 'follow' || priorOp.source_id !== sourceId) {
            throw appError(409, 'operation_id conflict');
          }
          const existing = dest._project_follows?.[sourceId];
          if (existing && ['active', 'paused'].includes(existing.status) && existing.generation === priorOp.generation) {
            result = {
              ok: true,
              already_following: true,
              replayed: true,
              follow: publicFollowSummary(existing, source, dest._project_follow_pending),
            };
          } else {
            result = {
              ok: true,
              already_following: false,
              stale: true,
              replayed: true,
              follow: existing ? publicFollowSummary(existing, source, dest._project_follow_pending) : null,
            };
          }
          return;
        }

        const check = await eligibility(hub, dest, source, { requireSource: true });
        if (!check.eligible) {
          if (check.reason === 'outside_project') throw appError(403, 'that thread is in another project; ask your assistant');
          throw appError(409, `cannot follow thread (${check.reason})`);
        }

        dest._project_follows ||= {};
        dest._project_follow_pending ||= {};
        const existing = dest._project_follows[sourceId];
        if (expGen != null && (existing?.generation || 0) !== expGen) {
          if (opId) {
            recordOp(dest, opId, { action: 'follow', source_id: sourceId, generation: existing?.generation || 0, stale: true, at: nowIso });
            await hub.save(dest);
          }
          result = {
            ok: true,
            already_following: false,
            stale: true,
            follow: existing ? publicFollowSummary(existing, source, dest._project_follow_pending) : null,
          };
          return;
        }
        if (existing && ['active', 'paused'].includes(existing.status)) {
          if (opId) {
            recordOp(dest, opId, { action: 'follow', source_id: sourceId, generation: existing.generation, at: nowIso });
            await hub.save(dest);
          }
          result = {
            ok: true,
            already_following: true,
            follow: publicFollowSummary(existing, source, dest._project_follow_pending),
          };
          return;
        }

        const generation = (existing?.generation || 0) + 1;
        const baselineSeq = source._project_follow_journal?.seq || 0;
        const baselineFacts = collectOpenBaselineFacts(source, now);
        const entry = {
          thread_id: sourceId,
          generation,
          status: 'active',
          followed_at: nowIso,
          updated_at: nowIso,
          baseline_seq: baselineSeq,
          observed_through_seq: baselineSeq,
          recent_facts: [],
          truncated: false,
        };
        dest._project_follows[sourceId] = entry;

        for (const fact of baselineFacts) {
          const pKey = pendingKey(sourceId, generation, fact.fact_id);
          dest._project_follow_pending[pKey] = {
            key: pKey,
            source_thread_id: sourceId,
            generation,
            fact_id: fact.fact_id,
            seq: fact.seq,
            category: fact.category,
            at: fact.at,
            label: fact.label,
            ...(fact.card_id ? { card_id: fact.card_id } : {}),
            ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
            ...(fact.reason ? { reason: fact.reason } : {}),
            ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
            ...(fact.session ? { session: fact.session } : {}),
            ...(fact.milestone ? { milestone: fact.milestone } : {}),
            baseline: true,
            status: 'pending',
            retry_count: 0,
          };
        }

        if (opId) {
          recordOp(dest, opId, { action: 'follow', source_id: sourceId, generation, at: nowIso });
        }
        dest[ALLOW_FOLLOW_WRITE] = true;
        await hub.save(dest);
        result = {
          ok: true,
          already_following: false,
          follow: publicFollowSummary(entry, source, dest._project_follow_pending),
        };
      });
    });
  });

  scheduleReconcile(hub, sourceId);
  if (result?.follow?.pending_count > 0 && !result?.replayed && !result?.stale) {
    scheduleDelivery(hub, destinationId);
  }
  if (result) {
    const destSnap = await hub.threadSnapshot(destinationId).catch(() => null);
    const pause = await getDeliveryPauseStatus(hub, destSnap);
    if (pause) Object.assign(result, pause);
  }
  return result;
}

/**
 * Stop following a source thread, cancelling unreserved updates for the current generation.
 */
async function unfollow(hub, destinationId, sourceId, options = {}) {
  const opId = validateOperationId(options.operation_id);
  const expGen = validateExpectedGeneration(options.expected_generation);
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  let result;
  let sourceSnapshot = null;
  try { sourceSnapshot = await hub.threadSnapshot(sourceId); } catch {}
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    const check = await eligibility(hub, dest);
    if (!check.eligible) throw appError(409, `cannot unfollow (${check.reason})`);
    dest._project_follows ||= {};
    dest._project_follow_pending ||= {};

    const priorOp = getRecordedOp(dest, opId);
    if (priorOp) {
      if (priorOp.action !== 'unfollow' || priorOp.source_id !== sourceId) {
        throw appError(409, 'operation_id conflict');
      }
      const existing = dest._project_follows[sourceId];
      result = {
        ok: true,
        already_unfollowed: true,
        stale: true,
        replayed: true,
        follow: existing ? publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending) : null,
      };
      return;
    }

    const existing = dest._project_follows[sourceId];
    if (!existing || !['active', 'paused'].includes(existing.status)) {
      const mark = require('./project-schedule.js').markStoppedInPlace(dest, sourceId, nowIso);
      if (opId) recordOp(dest, opId, { action: 'unfollow', source_id: sourceId, generation: existing?.generation || 0, at: nowIso });
      if (opId || mark) { authorizeFollowWrite(dest); await hub.save(dest); }
      result = {
        ok: true,
        already_unfollowed: true,
        follow: existing ? publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending) : null,
      };
      return;
    }
    if (expGen != null && existing.generation !== expGen) {
      if (opId) {
        recordOp(dest, opId, { action: 'unfollow', source_id: sourceId, generation: existing.generation, stale: true, at: nowIso });
        await hub.save(dest);
      }
      result = {
        ok: true,
        stale: true,
        follow: publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending),
      };
      return;
    }
    require('./project-schedule.js').markStoppedInPlace(dest, sourceId, nowIso);
    existing.status = 'unfollowed';
    existing.retire_reason = 'unfollow';
    existing.unfollowed_at = nowIso;
    existing.updated_at = nowIso;
    delete existing.pause_reason;
    cancelUnreserved(dest, sourceId, existing.generation, 'unfollow', now);
    require('./project-delegation.js').onFollowRetired(dest, sourceId, 'unfollow', nowIso);
    if (opId) {
      recordOp(dest, opId, { action: 'unfollow', source_id: sourceId, generation: existing.generation, at: nowIso });
    }
    dest[ALLOW_FOLLOW_WRITE] = true;
    await hub.save(dest);
    result = {
      ok: true,
      already_unfollowed: false,
      follow: publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending),
    };
  });
  scheduleDelivery(hub, destinationId);
  return result;
}

/**
 * Read-only scoped follow list and pending records for browser GET and queue reservation.
 */
async function list(hub, destinationOrId) {
  const dest = typeof destinationOrId === 'string'
    ? await hub.threadSnapshot(destinationOrId).catch(() => null)
    : destinationOrId;
  if (!dest) return { eligible: false, reason: 'destination_not_found', follows: [], pending: [] };
  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const destCheck = await eligibility(hub, dest, null, { settingsValue, registry });
  if (!destCheck.eligible) {
    return { eligible: false, reason: destCheck.reason, follows: [], pending: [] };
  }

  const followsMap = dest._project_follows || {};
  const pendingMap = dest._project_follow_pending || {};
  const follows = [];
  for (const followEntry of Object.values(followsMap)) {
    if (!['active', 'paused'].includes(followEntry.status)) continue;
    const source = await hub.threadSnapshot(followEntry.thread_id).catch(() => null);
    if (!source) continue;
    if (source.archived || source.handed_off || special(source) || isUnopenedStub(hub, source)) continue;
    const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
    if (sourceKey !== destCheck.destination_key) continue;
    follows.push(publicFollowSummary(followEntry, source, pendingMap));
  }
  follows.sort((a, b) => a.followed_at.localeCompare(b.followed_at) || a.thread_id.localeCompare(b.thread_id));

  const pending = Object.values(pendingMap)
    .filter(Boolean)
    .sort((a, b) => (a.seq - b.seq) || a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  const pause = await getDeliveryPauseStatus(hub, dest);
  return { eligible: true, follows, pending, ...(pause || {}) };
}

/**
 * Read-only recent qualifying facts for the current follow generation (up to 50 delivered + all pending).
 */
async function followHistory(hub, destinationOrId, { thread: filterThreadId } = {}) {
  const dest = typeof destinationOrId === 'string'
    ? await hub.threadSnapshot(destinationOrId).catch(() => null)
    : destinationOrId;
  if (!dest) throw appError(404, 'destination thread not found');
  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const destCheck = await eligibility(hub, dest, null, { settingsValue, registry });
  if (!destCheck.eligible) throw appError(409, `cannot read follow history (${destCheck.reason})`);

  const followsMap = dest._project_follows || {};
  const pendingMap = dest._project_follow_pending || {};
  const targetIds = filterThreadId ? [filterThreadId] : Object.keys(followsMap);
  const results = [];

  for (const sourceId of targetIds) {
    const followEntry = followsMap[sourceId];
    if (!followEntry || !['active', 'paused'].includes(followEntry.status)) continue;
    const source = await hub.threadSnapshot(sourceId).catch(() => null);
    const sourceCheck = await eligibility(hub, dest, source, { settingsValue, registry, requireSource: true });
    if (!sourceCheck.eligible) continue;

    const now = hub.now();
    const activePending = Object.values(pendingMap).filter(
      (p) => p && p.source_thread_id === sourceId && p.generation === followEntry.generation,
    );
    const byFactId = new Map();
    for (const f of (followEntry.recent_facts || []).slice(-HISTORY_LIMIT)) {
      byFactId.set(f.fact_id, {
        fact_id: f.fact_id,
        seq: f.seq,
        category: f.category,
        at: f.at,
        label: f.label,
        ...(f.card_id ? { card_id: f.card_id } : {}),
        ...(f.card_kind ? { card_kind: f.card_kind } : {}),
        ...(f.reason ? { reason: f.reason } : {}),
        ...(f.blocker_type ? { blocker_type: f.blocker_type } : {}),
        ...(f.session ? { session: f.session } : {}),
        ...(f.milestone ? { milestone: f.milestone } : {}),
        delivered: true,
        delivered_at: f.delivered_at || null,
        open: computeFactOpenState(f, source, now),
      });
    }
    for (const p of activePending) {
      if (byFactId.has(p.fact_id)) continue;
      byFactId.set(p.fact_id, {
        fact_id: p.fact_id,
        seq: p.seq,
        category: p.category,
        at: p.at,
        label: p.label,
        ...(p.card_id ? { card_id: p.card_id } : {}),
        ...(p.card_kind ? { card_kind: p.card_kind } : {}),
        ...(p.reason ? { reason: p.reason } : {}),
        ...(p.blocker_type ? { blocker_type: p.blocker_type } : {}),
        ...(p.session ? { session: p.session } : {}),
        ...(p.milestone ? { milestone: p.milestone } : {}),
        delivered: false,
        delivered_at: null,
        status: p.status,
        open: computeFactOpenState(p, source, now),
      });
    }
    const facts = [...byFactId.values()].sort((a, b) => (a.seq - b.seq) || a.at.localeCompare(b.at) || a.fact_id.localeCompare(b.fact_id));
    results.push({
      thread_id: sourceId,
      title: source?.title || 'Untitled thread',
      generation: followEntry.generation,
      status: followEntry.status,
      truncated: Boolean(followEntry.truncated),
      facts,
    });
  }

  results.sort((a, b) => a.thread_id.localeCompare(b.thread_id));
  return { ok: true, follows: results };
}

async function getDeliveryPauseStatus(hub, dest) {
  if (!dest) return null;
  if (dest._project_follow_paused && typeof dest._project_follow_paused === 'object') {
    const reason = dest._project_follow_paused.reason || dest._project_follow_paused.paused_reason || null;
    if (reason) return { delivery_paused: true, paused_reason: reason };
  }
  let hasDeliveryStatus = false;
  try {
    const delivery = require('./project-follow-delivery.js');
    if (typeof delivery?.status === 'function') {
      hasDeliveryStatus = true;
      const status = await delivery.status(hub, dest);
      const fu = status?.follow_update;
      const pausedReason = status?.paused_reason
        || status?.reason
        || fu?.paused_reason
        || fu?.reason
        || null;
      const isPaused = Boolean(
        status?.paused
        || status?.delivery_paused
        || pausedReason
        || fu?.paused
        || ['paused', 'uncertain'].includes(status?.state)
        || ['paused', 'uncertain'].includes(fu?.state),
      );
      if (isPaused) {
        return {
          delivery_paused: true,
          paused_reason: pausedReason || status?.state || fu?.state || 'paused',
        };
      }
    }
    const compatibility = await delivery?.deliveryStatus?.(hub, dest);
    if (compatibility?.delivery_paused) {
      return { delivery_paused: true, paused_reason: compatibility.paused_reason };
    }
  } catch (error) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
  if (!hasDeliveryStatus) {
    const hasUncertain = Object.values(dest._project_follow_pending || {}).some(
      (entry) => entry && entry.status === 'uncertain',
    );
    if (hasUncertain) {
      return { delivery_paused: true, paused_reason: 'uncertain_delivery' };
    }
  }
  return null;
}

function isBoundUpdateSession(dest, targetSession) {
  const sessionName = typeof targetSession === 'string' ? targetSession : targetSession?.name;
  if (!dest || typeof sessionName !== 'string' || !sessionName) return false;
  const pending = dest._project_follow_pending || {};
  for (const entry of Object.values(pending)) {
    if (entry && entry.session_name === sessionName && ['reserved', 'uncertain'].includes(entry.status)) {
      return true;
    }
  }
  try {
    const delivery = require('./project-follow-delivery.js');
    if (typeof delivery?.followTurnScope === 'function') {
      if (delivery.followTurnScope(dest, sessionName).fenced) {
        return true;
      }
    } else if (typeof delivery?.deniesAuthority === 'function') {
      const resolvedSession = typeof targetSession === 'object' && targetSession
        ? targetSession
        : (dest.sessions || []).find((s) => s.name === sessionName) || sessionName;
      if (delivery.deniesAuthority(dest, resolvedSession)) {
        return true;
      }
    }
  } catch (error) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
  return false;
}

function isLiveLeadSession(dest, sessionName) {
  if (typeof sessionName !== 'string' || !sessionName) return false;
  const sess = (dest?.sessions || []).find((s) => s.name === sessionName);
  return Boolean(sess && sess.role === 'lead' && sess.live === true && !['ended', 'failed', 'stopped'].includes(sess.status));
}

function compareEntriesSameSource(a, b) {
  return (a.seq - b.seq) || String(a.at || '').localeCompare(String(b.at || '')) || String(a.fact_id || '').localeCompare(String(b.fact_id || '')) || String(a.key || '').localeCompare(String(b.key || ''));
}

function orderedHeadCandidates(dest, now) {
  const pendingMap = dest?._project_follow_pending || {};
  const bySource = new Map();
  for (const entry of Object.values(pendingMap)) {
    if (!entry) continue;
    const followEntry = dest._project_follows?.[entry.source_thread_id];
    if (!followEntry || followEntry.generation !== entry.generation || followEntry.status !== 'active') continue;
    if (!['pending', 'reserved'].includes(entry.status)) continue;
    let list = bySource.get(entry.source_thread_id);
    if (!list) {
      list = [];
      bySource.set(entry.source_thread_id, list);
    }
    list.push(entry);
  }
  const heads = [];
  for (const entries of bySource.values()) {
    entries.sort(compareEntriesSameSource);
    const head = entries[0];
    if (!head || head.status !== 'pending') continue;
    if (head.next_retry_at && Date.parse(head.next_retry_at) > now) continue;
    heads.push(head);
  }
  heads.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.source_thread_id || '').localeCompare(String(b.source_thread_id || '')) || compareEntriesSameSource(a, b));
  return heads;
}

/**
 * Lock-held helper: compute current open/cleared state and eligibility for a fact/pending entry.
 * Safe to invoke while holding the destination lock (reads source snapshot without locking source).
 */
async function projectOpenState(hub, dest, fact, { source: providedSource = null, settingsValue, registry, now = hub.now() } = {}) {
  if (!fact?.source_thread_id) {
    return { eligible: false, reason: 'invalid_fact', open: false, source: null };
  }
  const source = providedSource || await hub.threadSnapshot(fact.source_thread_id).catch(() => null);
  const check = await eligibility(hub, dest, source, { settingsValue, registry, requireSource: true });
  if (!check.eligible) {
    return { eligible: false, reason: check.reason, open: false, source };
  }
  return {
    eligible: true,
    reason: null,
    open: computeFactOpenState(fact, source, now),
    source,
  };
}

/**
 * Lock-held single-fact reservation in source order without acquiring locks or saving.
 */
async function reserveNextPendingInPlace(hub, dest, { attempt_id, session_name, now = hub.now(), settingsValue, registry, allowDelegated = true } = {}) {
  const skipped = [];
  if (!isLiveLeadSession(dest, session_name)) {
    return { reserved: false, entry: null, reason: 'invalid_session', skipped, delegated_waiting: false };
  }
  const [resolvedSettings, resolvedRegistry] = await Promise.all([
    settingsValue || require('./settings.js').load(hub),
    registry || hub.machines(),
  ]);
  const destCheck = await eligibility(hub, dest, null, { settingsValue: resolvedSettings, registry: resolvedRegistry });
  if (!destCheck.eligible) {
    return { reserved: false, entry: null, reason: destCheck.reason, skipped, delegated_waiting: false };
  }
  dest._project_follow_pending ||= {};
  const projectDelegation = require('./project-delegation.js');
  for (const [key, entry] of Object.entries(dest._project_follow_pending)) {
    if (!entry || !entry.delegation_only || entry.status !== 'pending') continue;
    const active = Boolean(projectDelegation.activeDelegationFor(dest, entry.source_thread_id, entry.delegation_id));
    if (!active) {
      delete dest._project_follow_pending[key];
      dest[ALLOW_FOLLOW_WRITE] = true;
    }
  }
  const candidates = orderedHeadCandidates(dest, now);
  if (!candidates.length) {
    return { reserved: false, entry: null, reason: 'none_eligible', skipped, delegated_waiting: false };
  }
  const nowIso = new Date(now).toISOString();
  let delegated_waiting = false;
  for (const entry of candidates) {
    const isDelegatedCandidate = Boolean(entry.delegation_id || projectDelegation.isActive(dest, entry.source_thread_id));
    if (!allowDelegated && isDelegatedCandidate) {
      delegated_waiting = true;
      skipped.push({ key: entry.key, reason: 'upgrade_required' });
      continue;
    }
    const source = await hub.threadSnapshot(entry.source_thread_id).catch(() => null);
    const srcCheck = await eligibility(hub, dest, source, {
      settingsValue: resolvedSettings,
      registry: resolvedRegistry,
      requireSource: true,
    });
    if (!srcCheck.eligible) {
      skipped.push({ key: entry.key, reason: srcCheck.reason });
      continue;
    }
    entry.status = 'reserved';
    entry.attempt_id = attempt_id;
    entry.session_name = session_name;
    entry.reserved_at = nowIso;
    dest[ALLOW_FOLLOW_WRITE] = true;
    return {
      reserved: true,
      entry: structuredClone(entry),
      source,
      open: computeFactOpenState(entry, source, now),
      skipped,
      delegated_waiting,
    };
  }
  return { reserved: false, entry: null, reason: skipped[0]?.reason || 'none_eligible', skipped, delegated_waiting };
}

/**
 * Lock-held uncertainty transition without acquiring locks or saving.
 */
function markUncertainInPlace(dest, attemptId, { now = Date.now() } = {}) {
  if (!dest || !attemptId) return 0;
  dest._project_follow_pending ||= {};
  let updated = 0;
  const nowIso = new Date(now).toISOString();
  for (const entry of Object.values(dest._project_follow_pending)) {
    if (entry && entry.attempt_id === attemptId && entry.status === 'reserved') {
      entry.status = 'uncertain';
      entry.uncertain_at = nowIso;
      updated += 1;
    }
  }
  if (updated > 0) dest[ALLOW_FOLLOW_WRITE] = true;
  return updated;
}

/**
 * Lock-held settlement transition without acquiring locks or saving.
 */
function settleAttemptInPlace(dest, attemptId, { outcome, now = Date.now() } = {}) {
  if (!dest || !attemptId) return { settled: 0, needsDelivery: false };
  dest._project_follows ||= {};
  dest._project_follow_pending ||= {};
  const nowIso = new Date(now).toISOString();
  let settled = 0;
  let needsDelivery = false;
  for (const [key, entry] of Object.entries(dest._project_follow_pending)) {
    if (!entry || entry.attempt_id !== attemptId) continue;
    if (!['reserved', 'uncertain'].includes(entry.status)) continue;
    settled += 1;
    const followEntry = dest._project_follows[entry.source_thread_id];
    if (outcome === 'delivered') {
      if (followEntry && followEntry.generation === entry.generation) {
        appendRecentFact(followEntry, entry, nowIso);
      }
      delete dest._project_follow_pending[key];
    } else if (outcome === 'unsent') {
      if (entry.cancelled_by_stop) {
        delete dest._project_follow_pending[key];
      } else if (followEntry && followEntry.generation === entry.generation && ['active', 'paused'].includes(followEntry.status)) {
        entry.status = 'pending';
        delete entry.attempt_id;
        delete entry.session_name;
        delete entry.reserved_at;
        delete entry.uncertain_at;
        entry.retry_count = (entry.retry_count || 0) + 1;
        const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * (2 ** Math.min(entry.retry_count - 1, 4)));
        entry.next_retry_at = new Date(now + backoff).toISOString();
        needsDelivery = true;
      } else {
        delete dest._project_follow_pending[key];
      }
    }
  }
  if (settled > 0) dest[ALLOW_FOLLOW_WRITE] = true;
  return { settled, needsDelivery };
}

/**
 * Reserve pending records under the destination thread lock before calling the machine.
 */
async function reservePending(hub, destinationId, keys, { attempt_id, session_name, now = hub.now() } = {}) {
  const keySet = new Set(keys || []);
  const reserved = [];
  const skipped = [];
  const nowIso = new Date(now).toISOString();
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    const check = await eligibility(hub, dest);
    if (!check.eligible) {
      for (const key of keySet) skipped.push({ key, reason: check.reason });
      return;
    }
    if (session_name != null && !isLiveLeadSession(dest, session_name)) {
      for (const key of keySet) skipped.push({ key, reason: 'invalid_session' });
      return;
    }
    dest._project_follow_pending ||= {};
    let changed = false;
    for (const key of keySet) {
      const entry = dest._project_follow_pending[key];
      if (!entry || entry.status !== 'pending') {
        skipped.push({ key, reason: entry ? `status_${entry.status}` : 'missing' });
        continue;
      }
      const followEntry = dest._project_follows?.[entry.source_thread_id];
      if (!followEntry || followEntry.generation !== entry.generation || followEntry.status !== 'active') {
        skipped.push({ key, reason: 'inactive_generation' });
        continue;
      }
      const source = await hub.threadSnapshot(entry.source_thread_id).catch(() => null);
      const srcCheck = await eligibility(hub, dest, source, { requireSource: true });
      if (!srcCheck.eligible) {
        skipped.push({ key, reason: srcCheck.reason });
        continue;
      }
      entry.status = 'reserved';
      entry.attempt_id = attempt_id;
      entry.session_name = session_name;
      entry.reserved_at = nowIso;
      reserved.push(structuredClone(entry));
      changed = true;
    }
    if (changed) {
      dest[ALLOW_FOLLOW_WRITE] = true;
      await hub.save(dest);
    }
  });
  return { reserved, skipped };
}

/**
 * Mark a reserved attempt as uncertain (pinned to originating session).
 */
async function markUncertain(hub, destinationId, attemptId, { now = hub.now() } = {}) {
  let updated = 0;
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    updated = markUncertainInPlace(dest, attemptId, { now });
    if (updated > 0) await hub.save(dest);
  });
  return updated;
}

/**
 * Settle a reserved or uncertain attempt atomically as 'delivered' or 'unsent'.
 */
async function settleAttempt(hub, destinationId, attemptId, { outcome, now = hub.now() } = {}) {
  let result = { settled: 0, needsDelivery: false };
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    result = settleAttemptInPlace(dest, attemptId, { outcome, now });
    if (result.settled > 0) await hub.save(dest);
  });
  if (result.needsDelivery) scheduleDelivery(hub, destinationId);
  return result;
}

/**
 * Reconcile a single source thread's journal and lifecycle state into all destinations following it.
 */
async function reconcileSource(hub, sourceId, { allThreadsSnapshot } = {}) {
  if (!hub || hub.closed || !sourceId) return;
  const threads = allThreadsSnapshot || await require('./thread-work.js').snapshotsFor(hub, 'project_follow_reconcile');
  const destinations = threads.filter(
    (t) => t.project_lead && !t.archived && !t.handed_off
      && ['active', 'paused'].includes(t._project_follows?.[sourceId]?.status),
  );
  if (!destinations.length) return;
  const source = await hub.threadSnapshot(sourceId).catch(() => null);

  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  const toScheduleDelivery = [];

  for (const destSnap of destinations) {
    let shouldSchedule = false;
    await hub.withThread(destSnap.id, async () => {
      const dest = await hub.thread(destSnap.id).catch(() => null);
      if (!dest) return;
      const followEntry = dest._project_follows?.[sourceId];
      if (!followEntry || !['active', 'paused'].includes(followEntry.status)) return;

      dest._project_follow_pending ||= {};
      let changed = false;

      if (!source) {
        followEntry.status = 'retired';
        followEntry.retire_reason = 'deleted';
        followEntry.unfollowed_at = nowIso;
        followEntry.updated_at = nowIso;
        delete followEntry.pause_reason;
        cancelUnreserved(dest, sourceId, followEntry.generation, 'deleted', now);
        require('./project-delegation.js').onFollowRetired(dest, sourceId, 'deleted', nowIso);
        changed = true;
      } else {
        const check = await eligibility(hub, dest, source, { settingsValue, registry, requireSource: true });
        if (!check.eligible && !check.runtime_hold) {
          if (check.reason === 'handoff_in_flight') {
            if (followEntry.status !== 'paused' || followEntry.pause_reason !== check.reason) {
              followEntry.status = 'paused';
              followEntry.pause_reason = check.reason;
              followEntry.updated_at = nowIso;
              changed = true;
            }
          } else {
            followEntry.status = 'retired';
            followEntry.retire_reason = ['archived', 'handed_off'].includes(check.reason) ? check.reason : 'project_changed';
            followEntry.unfollowed_at = nowIso;
            followEntry.updated_at = nowIso;
            delete followEntry.pause_reason;
            cancelUnreserved(dest, sourceId, followEntry.generation, followEntry.retire_reason, now);
            require('./project-delegation.js').onFollowRetired(dest, sourceId, followEntry.retire_reason, nowIso);
            changed = true;
          }
        } else {
          const nextStatus = check.runtime_hold ? 'paused' : 'active';
          const nextReason = check.runtime_hold ? check.reason : undefined;
          if (followEntry.status !== nextStatus || followEntry.pause_reason !== nextReason) {
            followEntry.status = nextStatus;
            if (nextReason) followEntry.pause_reason = nextReason;
            else delete followEntry.pause_reason;
            followEntry.updated_at = nowIso;
            changed = true;
            if (!check.runtime_hold) shouldSchedule = true;
          }
          const facts = source._project_follow_journal?.facts || [];
          const observedSeq = followEntry.observed_through_seq || 0;
          const fresh = facts
            .filter((f) => f.seq > observedSeq)
            .sort((a, b) => a.seq - b.seq);
          const activeDel = require('./project-delegation.js').activeDelegation(dest, sourceId);
          const isDelegationActive = Boolean(activeDel);
          for (const fact of fresh) {
            if (fact.delegation_only && !isDelegationActive) {
              if (fact.seq > followEntry.observed_through_seq) {
                followEntry.observed_through_seq = fact.seq;
              }
              followEntry.updated_at = nowIso;
              changed = true;
              continue;
            }
            const pKey = pendingKey(sourceId, followEntry.generation, fact.fact_id);
            const alreadyRecent = (followEntry.recent_facts || []).some((r) => r.fact_id === fact.fact_id);
            if (!dest._project_follow_pending[pKey] && !alreadyRecent) {
              const matchingDel = Object.entries(dest._project_follow_pending).filter(
                ([k, e]) => k !== pKey && e && e.source_thread_id === sourceId && e.generation === followEntry.generation && e.fact_id === fact.fact_id,
              );
              const blockedByDel = matchingDel.some(
                ([, e]) => fact.delegation_only || e.status === 'reserved' || e.status === 'uncertain',
              );
              if (!blockedByDel) {
                for (const [k, e] of matchingDel) {
                  if (e.status === 'pending') delete dest._project_follow_pending[k];
                }
                dest._project_follow_pending[pKey] = {
                  key: pKey,
                  source_thread_id: sourceId,
                  generation: followEntry.generation,
                  fact_id: fact.fact_id,
                  seq: fact.seq,
                  category: fact.category,
                  at: fact.at,
                  label: fact.label,
                  ...(fact.card_id ? { card_id: fact.card_id } : {}),
                  ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
                  ...(fact.reason ? { reason: fact.reason } : {}),
                  ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
                  ...(fact.session ? { session: fact.session } : {}),
                  ...(fact.milestone ? { milestone: fact.milestone } : {}),
                  ...(fact.kind ? { kind: fact.kind } : {}),
                  ...(fact.delegation_only ? { delegation_only: true, delegation_id: activeDel.delegation_id } : {}),
                  status: 'pending',
                  retry_count: 0,
                };
                if (!check.runtime_hold) shouldSchedule = true;
              }
            }
            if (fact.seq > followEntry.observed_through_seq) {
              followEntry.observed_through_seq = fact.seq;
            }
            followEntry.updated_at = nowIso;
            changed = true;
          }
        }
      }

      if (changed) {
        dest[ALLOW_FOLLOW_WRITE] = true;
        await hub.save(dest);
      }
    });
    if (shouldSchedule) toScheduleDelivery.push(destSnap.id);
  }

  for (const destId of toScheduleDelivery) {
    scheduleDelivery(hub, destId);
  }
}

/**
 * Compact source facts ONLY when serialized with follow membership/baseline capture
 * and proven outside every active/paused destination's intake range.
 */
async function compactSourceFacts(hub, sourceId) {
  if (!hub || hub.closed || !sourceId) return false;
  return withSourceGate(hub, sourceId, async () => {
    if (hub.closed) return false;
    let threads;
    try {
      threads = await require('./thread-work.js').snapshotsFor(hub, 'project_follow_reconcile');
    } catch {
      return false;
    }
    const activeFollows = [];
    for (const t of threads) {
      if (!t.project_lead || t.archived || t.handed_off) continue;
      const f = t._project_follows?.[sourceId];
      if (f && ['active', 'paused'].includes(f.status)) activeFollows.push(f);
    }

    let compacted = false;
    await hub.withThread(sourceId, async () => {
      const source = await hub.thread(sourceId).catch(() => null);
      const journal = source?._project_follow_journal;
      if (!journal || !Array.isArray(journal.facts) || !journal.facts.length) return;

      const journalSeq = Number.isInteger(journal.seq) && journal.seq >= 0 ? journal.seq : 0;
      const rawMinObserved = activeFollows.length
        ? Math.min(...activeFollows.map((f) => (Number.isInteger(f.observed_through_seq) && f.observed_through_seq >= 0 ? f.observed_through_seq : 0)))
        : journalSeq;
      const minObserved = Math.min(rawMinObserved, journalSeq);
      if (minObserved <= (journal.compacted_before_seq || 0)) return;

      const kept = journal.facts.filter((f) => f.seq > minObserved);
      if (kept.length === journal.facts.length) return;
      journal.facts = kept;
      journal.compacted_before_seq = minObserved;
      source[ALLOW_FOLLOW_WRITE] = true;
      await hub.save(source);
      compacted = true;
    });
    return compacted;
  });
}

/**
 * Reconcile all followed sources from disk (used at hub startup and background retry).
 */
async function reconcileAll(hub, { startup = false } = {}) {
  if (!hub || hub.closed) return;
  const threads = await require('./thread-work.js').snapshotsFor(hub, 'project_follow_reconcile');
  const followedSourceIds = new Set();
  const deliveryTargets = new Set();

  for (const t of threads) {
    if (!t.project_lead || t.archived || t.handed_off) continue;
    for (const [sourceId, followEntry] of Object.entries(t._project_follows || {})) {
      if (['active', 'paused'].includes(followEntry.status)) followedSourceIds.add(sourceId);
    }
    if (needsFollowDelivery(t) && (await eligibility(hub, t)).eligible) {
      deliveryTargets.add(t.id);
    }
  }

  for (const sourceId of followedSourceIds) {
    if (hub.closed) return;
    await reconcileSource(hub, sourceId, { allThreadsSnapshot: threads });
  }
  for (const destId of deliveryTargets) {
    if (hub.closed) return;
    scheduleDelivery(hub, destId);
  }
  if (!startup) {
    for (const sourceId of followedSourceIds) {
      if (hub.closed) return;
      const src = await hub.threadSnapshot(sourceId).catch(() => null);
      if ((src?._project_follow_journal?.facts?.length || 0) > COMPACT_THRESHOLD) {
        await compactSourceFacts(hub, sourceId).catch(() => {});
      }
    }
  }
}

function scheduleReconcile(hub, sourceId) {
  // Startup reconciles persisted source facts after the work index is seeded.
  if (!hub || hub.closed || hub.initialized === false || !sourceId) return;
  hub._projectFollowOps ||= new Set();
  hub._projectFollowScheduled ||= new Set();
  if (hub._projectFollowScheduled.has(sourceId)) return;
  hub._projectFollowScheduled.add(sourceId);
  const timer = setImmediate(() => {
    hub._projectFollowScheduled.delete(sourceId);
    if (hub.closed) return;
    const work = reconcileSource(hub, sourceId)
      .catch(() => {})
      .finally(() => hub._projectFollowOps?.delete(work));
    hub._projectFollowOps.add(work);
  });
  if (typeof timer.unref === 'function') timer.unref();
}

function needsFollowDelivery(thread) {
  return Boolean(thread._project_follow_recovery
    || Object.keys(thread._project_follow_pending || {}).length
    || thread.sessions?.some((session) =>
      session._follow_update_turn?.state === 'active' || session._follow_update_detached?.length));
}

function needsFollowReconcile(thread) {
  return Boolean(thread.project_lead && !thread.archived && !thread.handed_off
    && (needsFollowDelivery(thread) || Object.values(thread._project_follows || {}).some(
      (follow) => ['active', 'paused'].includes(follow.status),
    )));
}

function afterThreadWrite(hub, thread, meta = {}) {
  if (!hub || hub.closed || !thread?.id) return;
  if (thread.project_lead) {
    if (needsFollowDelivery(thread)) {
      const timer = setImmediate(() => {
        if (!hub.closed) scheduleDelivery(hub, thread.id);
      });
      if (typeof timer.unref === 'function') timer.unref();
    }
    return;
  }
  if (!thread.assistant) {
    scheduleReconcile(hub, thread.id);
  }
}

function onThreadDelete(hub, id) {
  if (!hub || hub.closed || !id) return;
  scheduleReconcile(hub, id);
}

async function whenIdle(hub) {
  const ops = [
    ...(hub?._projectFollowOps ? [...hub._projectFollowOps] : []),
    ...(hub?._projectFollowSourceGates ? [...hub._projectFollowSourceGates.values()] : []),
  ];
  if (!ops.length) return;
  await Promise.allSettled(ops);
}

module.exports = {
  PRIVATE_KEYS,
  HISTORY_LIMIT,
  authorizeFollowWrite,
  withFollowAndSourceLock,
  ensureFollowActiveInPlace,
  collectOpenBaselineFacts,
  makeFactId,
  publicFollowSummary,
  needsFollowReconcile,
  isStartBuildingApprovalCard,
  deriveSourceFacts,
  eligibility,
  computeFactOpenState,
  projectOpenState,
  getDeliveryPauseStatus,
  isBoundUpdateSession,
  follow,
  unfollow,
  list,
  followHistory,
  reserveNextPendingInPlace,
  markUncertainInPlace,
  settleAttemptInPlace,
  reservePending,
  markUncertain,
  settleAttempt,
  cancelUnreserved,
  reconcileSource,
  reconcileAll,
  compactSourceFacts,
  scheduleReconcile,
  afterThreadWrite,
  onThreadDelete,
  whenIdle,
};

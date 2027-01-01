'use strict';

// Compact per-work-kind thread ID index for frequent scheduled hub ticks.
// Maintained from persisted writes/deletions and seeded once from persisted state.
// Delegates eligibility policy to each subsystem's canonical predicate.

const asides = require('./asides.js');
const privateSecrets = require('./private-secrets.js');
const quiet = require('./quiet.js');
const liveRestart = require('./live-restart.js');
const sessions = require('./sessions.js');
const followThrough = require('./follow-through.js');

const needsAsidePump = asides.needsPump;
const needsAsideCancel = asides.needsCancel;
const needsPrivateSecret = privateSecrets.needsReconcile;
const needsQueueRetry = sessions.needsQueueRetry;
const needsQuietCheck = quiet.needsCheck;
const needsFollowThrough = followThrough.needsCheck;
const needsLiveRestart = liveRestart.isPending;
const needsPostVerifyCancel = sessions.needsPostVerifyCancel;
const isNonArchived = (thread) => Boolean(thread && !thread.archived);
// A confirmed Archive whose machine cleanup is not complete (lazy: archive-confirmed requires state).
const needsArchiveOperation = (thread) => require('./archive-confirmed.js').unfinished(thread);

// Bucket predicates for the 60 s jobs and per-event retries. Each copies the filter its job
// applied to a full scan; the job still re-checks under the lock. Lazy requires keep this module
// free of load-order cycles.
const sessionsOf = (thread) => thread.sessions || [];
const isWaitingOnParent = (t) => Boolean(t.depends_on_parent && !t.ready && !t.archived && sessionsOf(t).length === 0 && t.parent);
const isLimitedLive = (t) => sessionsOf(t).some((s) => s.live && (s.limited_until
  || (s.transport === 'native' && s.native_limit?.key && !s.native_limit.authentication && !s.native_limit.context)));
const hasWaitingCommand = (t) => Boolean(!t.archived && (t.cards || []).some((c) => c.kind === 'command' && c.state === 'waiting' && !c.replaced && !c.retracted_at));
function needsMergeWatch(t) {
  const { special } = require('./assistant.js');
  const completion = require('./completion-merges.js');
  if (special(t) || (t.archived && !t.package_of)) return false;
  const selected = completion.watchers(t)[0];
  return Boolean((selected && !completion.sameSnapshot(t._completion_sweeps?.[selected.identity]?.snapshot, selected)) || completion.pending(t).length);
}
function needsPackageMergeWatch(t) {
  const { special } = require('./assistant.js');
  const { ownedHere } = require('./packages.js');
  return Boolean(ownedHere(t) && !t.archived && !special(t) && t.package?.repository && (t.package.items || []).some((i) => i.thread && !i.merged_url));
}
function needsPackageReconcile(t) {
  const { special } = require('./assistant.js');
  const { ownedHere } = require('./packages.js');
  const rec = t._package_reconcile;
  return Boolean((t.package && ownedHere(t) && !t.archived && !special(t) && (rec?.pending || t.package.finished_at))
    || (rec?.pending && (t.package_of || rec.coordinator)));
}
const hasPendingPackageMark = (t) => Boolean(t._package_reconcile?.pending);
function needsRetryWaiting(t) {
  const succession = require('./succession.js');
  const { currentLiveLead } = require('./lead-recipient.js');
  const all = sessionsOf(t);
  if (all.some((s) => s.live && s.status === 'waiting')) return true; // (a)
  if (succession.needsReconcile(t)) return true; // (b)
  const gate = all.find((s) => s.name === t.active_lead)?.init_gate;
  if (succession.gatedPending(t) || (!t.archived && gate && gate.state !== 'open' && !gate.freeze_retired_at)) return true; // (c)
  if (!t.archived && currentLiveLead(t)?.queue?.length) return true; // (d)
  if (!t.archived && all.some((s) => s.live && s.recovery)) return true; // (e)
  return Boolean(!t.archived && all.some(sessions.awaitingWaitingReceipt)); // lost reply of a start from waiting
}
const isMaybeActive = (t) => Boolean(!t.archived && (sessionsOf(t).some((s) => s.live === true) || (t.asides || []).some((a) => a.turn || a.status === 'open')));
const isProjectLeadStop = (t) => Boolean(t.project_lead && t.stop_pending);
const hasPendingQuota = (t) => Boolean(t.pending_quota?.length);
const hasLiveSession = (t) => sessionsOf(t).some((s) => s.live);
const isPendingLinearCreate = (c) => Boolean(c && c.kind === 'linear_create' && c.approved && !c.finished_at && !c.retracted_at && !c.replaced);
const hasPendingLinearCreate = (t) => Boolean(t.project_lead && !t.archived && !t.handed_off && (t.cards || []).some(isPendingLinearCreate));

const WORK_PREDICATES = {
  aside_pump: needsAsidePump,
  aside_cancel: needsAsideCancel,
  private_secret: needsPrivateSecret,
  queue_retry: needsQueueRetry,
  quiet_check: needsQuietCheck,
  follow_through: needsFollowThrough,
  project_schedule: (t) => Boolean(t.project_lead && (Object.values(t._project_schedules || {}).some(s => s.status !== 'active' || s.next_at) || Object.values(t._project_schedule_runs || {}).some(r => r.state !== 'settled'))),
  project_follow_reconcile: (thread) => require('./project-follow.js').needsFollowReconcile(thread),
  live_restart: needsLiveRestart,
  post_verify_cancel: needsPostVerifyCancel,
  non_archived: isNonArchived,
  waiting_on_parent: isWaitingOnParent,
  limited_live: isLimitedLive,
  waiting_command: hasWaitingCommand,
  merge_watch: needsMergeWatch,
  package_merge_watch: needsPackageMergeWatch,
  package_reconcile: needsPackageReconcile,
  package_reconcile_pending: hasPendingPackageMark,
  retry_waiting: needsRetryWaiting,
  maybe_active: isMaybeActive,
  project_lead_stop: isProjectLeadStop,
  has_live_session: hasLiveSession,
  archive_operation: needsArchiveOperation,
  pending_quota: hasPendingQuota,
  next_round: (t) => require('./round-start.js').due(t),
  round_start: (thread) => require('./round-start.js').pending(thread),
  linear_create: hasPendingLinearCreate,
};

// A predicate that throws counts the thread in: a bucket may only be too wide.
function holds(kind, thread) {
  try { return Boolean(WORK_PREDICATES[kind](thread)); } catch { return true; }
}

class ThreadWork {
  constructor() {
    this.buckets = new Map(Object.keys(WORK_PREDICATES).map((kind) => [kind, new Set()]));
    this.seeded = false;
    this.seeding = false;
    this.touchedDuringSeed = new Set();
    this._seedPromise = null;
    this._probes = new Map();
  }

  _applyRaw(thread) {
    if (!thread || typeof thread.id !== 'string' || !thread.id) return;
    for (const kind of Object.keys(WORK_PREDICATES)) {
      const set = this.buckets.get(kind);
      if (holds(kind, thread)) set.add(thread.id);
      else set.delete(thread.id);
    }
  }

  apply(thread) {
    if (!thread || typeof thread.id !== 'string' || !thread.id) return;
    if (this.seeding) this.touchedDuringSeed.add(thread.id);
    const probes = this._probes.get(thread.id);
    if (probes) {
      for (const probe of probes) probe.touched = true;
    }
    this._applyRaw(thread);
  }

  remove(id) {
    if (typeof id !== 'string' || !id) return;
    if (this.seeding) this.touchedDuringSeed.add(id);
    for (const set of this.buckets.values()) set.delete(id);
  }

  beginProbe(id) {
    if (typeof id !== 'string' || !id) return null;
    const token = { touched: false };
    let probes = this._probes.get(id);
    if (!probes) {
      probes = new Set();
      this._probes.set(id, probes);
    }
    probes.add(token);
    return token;
  }

  removeIfUntouched(id, token) {
    if (token?.touched) return false;
    this.remove(id);
    return true;
  }

  endProbe(id, token) {
    const probes = this._probes.get(id);
    if (!probes) return;
    probes.delete(token);
    if (probes.size === 0) this._probes.delete(id);
  }

  beginSeed() {
    if (this.seeding) return;
    this.seeding = true;
    this.touchedDuringSeed.clear();
  }

  finishSeed(threads) {
    for (const thread of threads || []) {
      if (!thread || typeof thread.id !== 'string' || !thread.id) continue;
      if (this.touchedDuringSeed.has(thread.id)) continue;
      this._applyRaw(thread);
    }
    this.seeded = true;
    this.seeding = false;
    this.touchedDuringSeed.clear();
  }

  async seed(loader) {
    if (this.seeded) return;
    if (this._seedPromise) {
      await this._seedPromise;
      return;
    }
    this._seedPromise = (async () => {
      this.beginSeed();
      try {
        const threads = await loader();
        this.finishSeed(threads);
      } catch (error) {
        this.seeding = false;
        this.touchedDuringSeed.clear();
        throw error;
      } finally {
        this._seedPromise = null;
      }
    })();
    await this._seedPromise;
  }

  ids(kind) {
    const set = this.buckets.get(kind);
    return set ? [...set] : [];
  }

  async candidateIds(hub, kind) {
    if (!this.seeded) {
      await this.seed(() => hub.allThreads());
    }
    return this.ids(kind);
  }

  has(kind, id) {
    return Boolean(this.buckets.get(kind)?.has(id));
  }

  counts() {
    return Object.fromEntries([...this.buckets.entries()].map(([kind, set]) => [kind, set.size]));
  }
}

// Whether a hub's index is usable: before the startup seed finishes, jobs keep their scan.
function indexReady(hub) {
  return Boolean(hub.threadWork && hub.initialized !== false);
}

async function readSnapshot(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return hub.threadSnapshot ? await hub.threadSnapshot(id) : await hub.thread(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      return null;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

// The persisted records in one bucket whose predicate still holds. 404s are dropped; the order
// carries no meaning, so callers sort or act on each thread separately. Before the index is
// seeded, it filters a full scan instead.
async function snapshotsFor(hub, kind) {
  if (!Object.hasOwn(WORK_PREDICATES, kind)) throw new Error(`unknown work kind: ${kind}`);
  if (!indexReady(hub)) return (await hub.allThreads()).filter((thread) => holds(kind, thread));
  const ids = await hub.threadWork.candidateIds(hub, kind);
  const records = await Promise.all(ids.map((id) => readSnapshot(hub, id)));
  return records.filter((thread) => thread && holds(kind, thread));
}

module.exports = {
  ThreadWork,
  snapshotsFor,
  indexReady,
  holds,
  WORK_PREDICATES,
  needsAsidePump,
  needsAsideCancel,
  needsPrivateSecret,
  needsQueueRetry,
  needsQuietCheck,
  needsFollowThrough,
  needsLiveRestart,
  needsPostVerifyCancel,
  isNonArchived,
  isPendingLinearCreate,
  hasPendingLinearCreate,
};

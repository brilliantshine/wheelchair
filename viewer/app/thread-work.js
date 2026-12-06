'use strict';

// Compact per-work-kind thread ID index for frequent scheduled hub ticks.
// Maintained from persisted writes/deletions and seeded once from persisted state.

const PRIVATE_ACTIVE_STATES = new Set(['pre_dispatch', 'registering', 'waiting', 'cancelling']);
const PRIVATE_MAX_RECHECKS = 20;
const QUIET_ROLES = new Set(['worker', 'mapper', 'designer', 'sub-lead', 'reviewer', 'verifier', 'researcher']);
const QUIET_REPORT_ROLES = new Set(['reviewer', 'verifier', 'researcher']);

function needsAsidePump(thread) {
  return Boolean(
    thread
    && !thread.archived
    && (thread.asides || []).some(
      (aside) => Boolean(aside.turn) || (aside.status === 'open' && Boolean(aside.pending?.length) && aside.failed == null),
    ),
  );
}

function needsAsideCancel(thread) {
  return Boolean(thread?.pending_cancels?.length);
}

function needsPrivateSecret(thread) {
  if (!thread || thread.archived || !thread.private_secret_admissions) return false;
  return Object.values(thread.private_secret_admissions).some((adm) => {
    if (!adm || typeof adm !== 'object') return false;
    if (PRIVATE_ACTIVE_STATES.has(adm.state)) return true;
    return adm.state === 'unconfirmed'
      && Boolean(adm.dispatch?.instance)
      && !adm.restarted_confirmed
      && (adm.recheck_count || 0) < PRIVATE_MAX_RECHECKS;
  });
}

function needsQueueRetry(thread) {
  if (!thread || thread.archived || !Array.isArray(thread.sessions)) return false;
  return thread.sessions.some((target) => {
    if (!target || target.restart_hold) return false;
    if (target.live && (target.recovery || target.pending_submit_reconcile)) return true;
    if (target.managed_turn_guard) return true;
    return Boolean(target.live && target.queue?.length);
  });
}

function quietWatched(session) {
  return Boolean(
    session.live
    && session.started_by
    && QUIET_ROLES.has(session.role)
    && !(QUIET_REPORT_ROLES.has(session.role) && session.finished),
  );
}

function needsQuietCheck(thread) {
  if (!thread || thread.archived || !Array.isArray(thread.sessions)) return false;
  return thread.sessions.some((session) => {
    if (!session || session.switching) return false;
    if (session.quiet_check_at) return true;
    return (session.quiet_stage || 0) === 2
      && (Boolean(session.quiet_starter_at) || (quietWatched(session) && Boolean(session.owes_reply)));
  });
}

function needsLiveRestart(thread) {
  return Boolean(thread?._live_restart && thread._live_restart.state === 'pending');
}

const WORK_PREDICATES = {
  aside_pump: needsAsidePump,
  aside_cancel: needsAsideCancel,
  private_secret: needsPrivateSecret,
  queue_retry: needsQueueRetry,
  quiet_check: needsQuietCheck,
  live_restart: needsLiveRestart,
};

class ThreadWork {
  constructor() {
    this.buckets = new Map(Object.keys(WORK_PREDICATES).map((kind) => [kind, new Set()]));
    this.seeded = false;
    this.seeding = false;
    this.touchedDuringSeed = new Set();
    this._seedPromise = null;
  }

  _applyRaw(thread) {
    if (!thread || typeof thread.id !== 'string' || !thread.id) return;
    for (const [kind, predicate] of Object.entries(WORK_PREDICATES)) {
      const set = this.buckets.get(kind);
      if (predicate(thread)) set.add(thread.id);
      else set.delete(thread.id);
    }
  }

  apply(thread) {
    if (!thread || typeof thread.id !== 'string' || !thread.id) return;
    if (this.seeding) this.touchedDuringSeed.add(thread.id);
    this._applyRaw(thread);
  }

  remove(id) {
    if (typeof id !== 'string' || !id) return;
    if (this.seeding) this.touchedDuringSeed.add(id);
    for (const set of this.buckets.values()) set.delete(id);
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

module.exports = {
  ThreadWork,
  WORK_PREDICATES,
  needsAsidePump,
  needsAsideCancel,
  needsPrivateSecret,
  needsQueueRetry,
  needsQuietCheck,
  needsLiveRestart,
};

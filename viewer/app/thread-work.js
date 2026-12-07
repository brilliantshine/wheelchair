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

const WORK_PREDICATES = {
  aside_pump: needsAsidePump,
  aside_cancel: needsAsideCancel,
  private_secret: needsPrivateSecret,
  queue_retry: needsQueueRetry,
  quiet_check: needsQuietCheck,
  follow_through: needsFollowThrough,
  live_restart: needsLiveRestart,
  post_verify_cancel: needsPostVerifyCancel,
  non_archived: isNonArchived,
};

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
    for (const [kind, predicate] of Object.entries(WORK_PREDICATES)) {
      const set = this.buckets.get(kind);
      if (predicate(thread)) set.add(thread.id);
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

module.exports = {
  ThreadWork,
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
};

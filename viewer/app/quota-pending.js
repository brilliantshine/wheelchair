'use strict';

// Pending third-party quota attribution. A limit event for a split-quota pool is saved on its
// thread with the original delivery identity and fences launches for the exact scope (canonical
// machine, account, pool, sign-in generation) until a background drain attributes it against the
// fresh source machine. Nothing here probes an inventory during event intake.
const { poolForModel } = require('../../connectors').antigravitySelection;

const THIRD_PARTY = 'third-party';
const HOUR = 3600000;
const MAX_CONCURRENT = 4;
const BACKOFF = [2000, 5000, 15000, 30000, 60000];

const valid = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));

// The pool a limit event charges, from the bound identity alone. Only an unambiguous third-party
// pool with a generation needs the deferred path; anything else keeps the inline recording.
function classify({ quota_pool, model, actual_model, sign_in_generation }) {
  const pools = [quota_pool, model && poolForModel(model), actual_model && poolForModel(actual_model)].filter(Boolean);
  if (new Set(pools).size !== 1 || pools[0] !== THIRD_PARTY || !sign_in_generation) return null;
  return THIRD_PARTY;
}

// The exact tuple saved with the event. The deadline is the event's own limit, or one hour
// after its observation when it names none.
function build(thread, target, { deliveryId, payload, observedAt, limit, trustedModel, canonicalMachine }) {
  const pool = classify({ quota_pool: target.quota_pool, model: target.model, actual_model: trustedModel, sign_in_generation: target.sign_in_generation });
  if (!pool || !target.account || !valid(observedAt)) return null;
  const hasLimit = valid(limit);
  return {
    id: deliveryId || `${target.name}:${observedAt}`,
    machine: thread.machine, canonical_machine: canonicalMachine || thread.machine,
    account: target.account, quota_pool: pool, sign_in_generation: target.sign_in_generation,
    model: target.model || null, ...(trustedModel ? { actual_model: trustedModel } : {}),
    at: observedAt, limited_until: hasLimit ? limit : new Date(Date.parse(observedAt) + HOUR).toISOString(), retry_hold: !hasLimit,
    source_session: target.name, pane_generation: payload.pane_generation ?? target.pane_generation ?? null,
    attempts: 0,
  };
}

// Saved on the thread in the same write as the original delivery id. A duplicate id is not added twice.
function save(thread, entry) {
  const list = (thread.pending_quota ||= []);
  if (list.some((e) => e.id === entry.id)) return false;
  list.push(entry);
  return true;
}

// ---- the in-memory scope index: threadId -> entries, rebuilt from saved threads ----
const indexOf = (hub) => (hub.quotaPendingIndex ||= new Map());
function publish(hub, thread) {
  const index = indexOf(hub);
  if (thread?.pending_quota?.length) index.set(thread.id, thread.pending_quota.map((e) => ({ ...e })));
  else if (thread?.id) index.delete(thread.id);
}
function unpublish(hub, id) { indexOf(hub).delete(id); }
// After a restart: only the bounded set of threads that hold pending work.
async function restore(hub) {
  const { snapshotsFor } = require('./thread-work.js');
  for (const thread of await snapshotsFor(hub, 'pending_quota')) publish(hub, thread);
}
// The absolute launch fence for one exact scope. An unrelated scope is not touched.
function fence(hub, { machine, account, quota_pool, sign_in_generation }) {
  let hit = null;
  for (const entries of indexOf(hub).values()) {
    for (const e of entries) {
      if (e.canonical_machine === machine && e.account === account && e.quota_pool === quota_pool && e.sign_in_generation === sign_in_generation) {
        if (!hit || Date.parse(e.limited_until) > Date.parse(hit.limited_until)) hit = e;
      }
    }
  }
  if (!hit) return null;
  return { held: true, reason: 'third-party quota attribution is pending', retry_at: hit.limited_until, entry: hit };
}

// ---- background drain ----
const runs = (hub) => (hub.quotaPendingRuns ||= new Map());

async function settle(hub, threadId, id, apply) {
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const entry = (thread.pending_quota || []).find((e) => e.id === id);
    if (!entry) return;
    apply(thread, entry);
    await hub.save(thread);
  });
}
const drop = (thread, entry) => {
  thread.pending_quota = thread.pending_quota.filter((e) => e !== entry);
  if (!thread.pending_quota.length) delete thread.pending_quota;
};

async function processEntry(hub, usage, threadId, entry, states) {
  const state = states[entry.canonical_machine];
  const backoff = () => settle(hub, threadId, entry.id, (thread, e) => {
    e.attempts = (e.attempts || 0) + 1;
    e.next_at = new Date((hub.now?.() ?? Date.now()) + BACKOFF[Math.min(e.attempts - 1, BACKOFF.length - 1)]).toISOString();
  });
  if (!state?.reachable || state.status?.split_quotas !== 1
      || typeof state.status.sign_in_generation !== 'string' || !state.status.sign_in_generation) return backoff();
  // Fresh exact source evidence: another generation means this reading no longer applies to the scope.
  if (state.status.sign_in_generation !== entry.sign_in_generation) {
    return settle(hub, threadId, entry.id, drop);
  }
  let result;
  try {
    result = await usage.recordPoolEvent(hub, {
      account: entry.account, machine: entry.machine, quota_pool: entry.quota_pool, model: entry.model || undefined,
      ...(entry.actual_model ? { actual_model: entry.actual_model } : {}), sign_in_generation: entry.sign_in_generation,
      at: entry.at, ...(entry.retry_hold ? { retry_hold: true } : { limited_until: entry.limited_until }),
    }, { machines: states });
  } catch {
    // Past its own deadline, only current authoritative evidence for the scope may release it.
    if ((hub.now?.() ?? Date.now()) >= Date.parse(entry.limited_until)) {
      const now = await usage.thirdPartyEligibility(hub, { account: entry.account, machine: entry.canonical_machine, sign_in_generation: entry.sign_in_generation, machines: states, ignorePending: true, now: hub.now?.() ?? Date.now() }).catch(() => null);
      if (now?.eligible === true) return settle(hub, threadId, entry.id, drop);
    }
    return backoff();
  }
  if (!result.recorded && !result.conflict && /generation/.test(result.reason || '')) return backoff();
  // Recorded, a stale or duplicate reading already attributed (never charged twice), or a conflict.
  return settle(hub, threadId, entry.id, (thread, e) => {
    if (result.conflict) {
      const source = thread.sessions.find((s) => s.name === e.source_session);
      if (source) source.quota_attribution_error = `Hit the usage limit; ${result.reason || 'model evidence conflicts with quota pool'}, so quota was not attributed`;
    } else {
      const source = thread.sessions.find((s) => s.name === e.source_session);
      if (source && result.recorded) delete source.quota_attribution_error;
    }
    drop(thread, e);
  });
}

// One thread's due entries; keyed so a second wake while one is running shares it.
function drain(hub, threadId) {
  const running = runs(hub);
  if (running.has(threadId)) return running.get(threadId);
  if (running.size >= MAX_CONCURRENT || hub.closed) return Promise.resolve();
  const promise = (async () => {
    const usage = require('./usage.js');
    const thread = await hub.thread(threadId).catch(() => null);
    const now = hub.now?.() ?? Date.now();
    const due = (thread?.pending_quota || []).filter((e) => !e.next_at || Date.parse(e.next_at) <= now);
    if (!due.length) return;
    const sourceStates = new Map();
    for (const entry of due) {
      if (!sourceStates.has(entry.canonical_machine)) {
        sourceStates.set(entry.canonical_machine, await usage.machineAccounts(hub, { fresh: true, onlyMachine: entry.canonical_machine }));
      }
      await processEntry(hub, usage, threadId, entry, sourceStates.get(entry.canonical_machine)).catch(() => {});
    }
  })().finally(() => running.delete(threadId));
  running.set(threadId, promise);
  return promise;
}

// The timer pass and the post-event wake: bounded concurrency over the indexed threads only.
async function tick(hub) {
  const ids = [...indexOf(hub).keys()];
  let next = 0;
  const worker = async () => { while (next < ids.length && !hub.closed) await drain(hub, ids[next++]).catch(() => {}); };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT, ids.length) }, worker));
}
function wake(hub, threadId) { setImmediate(() => { if (!hub.closed) drain(hub, threadId).catch(() => {}); }); }

module.exports = { build, save, publish, unpublish, restore, fence, drain, tick, wake };

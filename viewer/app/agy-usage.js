'use strict';

// A third-party observation belongs to one physical account, machine and login.
const INTERVAL = 9 * 60_000;
const DAY = 24 * 3600_000;
const MAX_HISTORY_RUNS = 512;
const MAX_ARCHIVE_ENTRIES = 100;

const key = (account, machine) => JSON.stringify([account, machine]);
const validTime = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));

function windowValue(value) {
  if (!value || typeof value !== 'object') return null;
  const used = value.used;
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) return null;
  return { used, resets_at: validTime(value.resets_at) ? value.resets_at : null };
}

function archiveEntry(data, entry) {
  if (!entry) return;
  const archive = (data.agy_third_party_history ||= []);
  archive.push(entry);
  if (archive.length > MAX_ARCHIVE_ENTRIES) archive.splice(0, archive.length - MAX_ARCHIVE_ENTRIES);
}

function apply(data, { account, machine, generation, at, pool }) {
  if (!account || !machine || !generation || !validTime(at) || !pool || !['present', 'absent', 'invalid'].includes(pool.state)) return false;
  const entries = (data.agy_third_party ||= {});
  const id = key(account, machine);
  const old = entries[id];
  const atMs = Date.parse(at);
  if (old && Date.parse(old.observed_at || old.at) >= atMs) return false;
  const same = old?.sign_in_generation === generation;
  if (old && !same) archiveEntry(data, old);
  const entry = {
    account,
    machine,
    sign_in_generation: generation,
    at: pool.state === 'invalid' && same ? old.at : at,
    observed_at: at,
    state: pool.state,
    windows: same ? { ...old.windows } : {},
    holds: same ? { ...old.holds } : {},
    history: same ? [...(old.history || [])] : [],
  };
  if (pool.state === 'present') {
    let count = 0;
    for (const name of ['five_hour', 'week']) {
      const value = windowValue(pool[name]);
      if (!value) continue;
      count++;
      if (!(Date.parse(entry.windows[name]?.at) >= atMs)) entry.windows[name] = { at, value };
    }
    entry.valid_windows = count;
    if (count && entry.holds.generic && Date.parse(entry.holds.generic.at) < atMs &&
        Object.values(entry.windows).every((w) => w.value.used < 100 || (w.value.resets_at && Date.parse(w.value.resets_at) <= atMs))) {
      delete entry.holds.generic;
    }
    const week = windowValue(pool.week);
    if (week) {
      entry.history.push({ at, week });
      if (entry.history.length > MAX_HISTORY_RUNS) {
        const cutoff = atMs - DAY;
        const recent = entry.history.filter((p) => Date.parse(p.at) >= cutoff);
        entry.history = (recent.length >= 2 ? recent : entry.history).slice(-MAX_HISTORY_RUNS);
      }
    }
  }
  entries[id] = entry;
  return true;
}

function limit(data, { account, machine, sign_in_generation, at, limited_until, retry_hold = false }) {
  if (!account || !machine || !sign_in_generation || !validTime(at) || !validTime(limited_until)) return false;
  const entries = (data.agy_third_party ||= {});
  const id = key(account, machine);
  let entry = entries[id];
  const atMs = Date.parse(at);
  if (!entry || entry.sign_in_generation !== sign_in_generation) {
    if (entry) archiveEntry(data, entry);
    entry = entries[id] = { account, machine, sign_in_generation, at, state: 'invalid', windows: {}, holds: {}, history: [] };
  }
  if (entry.state !== 'invalid' && Date.parse(entry.at) > atMs) return false;
  const old = entry.holds?.generic;
  if (old && Date.parse(old.observed_at || old.at) >= atMs) return false;
  (entry.holds ||= {}).generic = { at, limited_until, retry_hold: Boolean(retry_hold) };
  return true;
}

function eligibility(entry, { generation, leave = 10, now = Date.now() }) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const hold = entry?.holds?.generic;
  const held = Boolean(hold && Date.parse(hold.limited_until) > nowMs);
  const retryAt = held && hold.retry_hold ? hold.limited_until : null;
  const fail = (reason, allowRetry = false) => ({
    eligible: false,
    reason,
    reading: null,
    blocked_until: null,
    ...(allowRetry && retryAt ? { retry_at: retryAt } : {}),
  });
  if (!generation || entry?.sign_in_generation !== generation) return fail('sign-in generation needs a fresh usage probe');
  if (entry.state !== 'present') return fail(`third-party quota ${entry.state}`, true);
  if (!(entry.valid_windows > 0)) return fail('third-party quota has no usable windows', true);
  if (nowMs - Date.parse(entry.at) > 2 * INTERVAL) return fail('third-party quota is stale', true);
  const reading = { account: entry.account, machine: entry.machine, at: entry.at };
  for (const name of ['five_hour', 'week']) {
    const value = entry.windows?.[name]?.value;
    if (value && entry.windows[name].at === entry.at) {
      reading[name] = value.resets_at && Date.parse(value.resets_at) <= nowMs ? { used: 0, resets_at: null } : value;
    }
  }
  const blockers = ['five_hour', 'week']
    .map((name) => entry.windows?.[name]?.value)
    .filter((value) => value && !(value.resets_at && Date.parse(value.resets_at) <= nowMs) && value.used >= 100 - leave);
  if (held) {
    reading.limited_until = hold.limited_until;
    if (hold.retry_hold) reading.retry_hold = true;
  }
  if (held || blockers.length) {
    const unknown = blockers.some((value) => !value.resets_at);
    const times = blockers.map((value) => value.resets_at).filter(Boolean);
    if (held && !hold.retry_hold) times.push(hold.limited_until);
    const blocked_until = !unknown && times.length ? times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] : null;
    return {
      eligible: false,
      reason: blockers.length ? 'third-party quota has insufficient room' : hold.retry_hold ? 'third-party quota retry hold' : 'third-party quota limit',
      reading,
      blocked_until,
      ...(held && hold.retry_hold ? { retry_at: hold.limited_until } : {}),
    };
  }
  return { eligible: true, reason: 'has room', reading, blocked_until: null };
}

function weeklySeries(entry) {
  const runs = [];
  let reset = null;
  for (const point of entry?.history || []) {
    const atMs = Date.parse(point?.at);
    const resetMs = Date.parse(point?.week?.resets_at);
    if (!Number.isFinite(atMs) || !Number.isFinite(resetMs) || resetMs <= atMs) continue;
    const last = runs[runs.length - 1];
    if (point.week.resets_at !== reset || (last && point.week.used < last.used)) {
      reset = point.week.resets_at;
      runs.length = 0;
    }
    const tail = runs[runs.length - 1];
    if (tail && tail.used === point.week.used) tail.last_at = point.at;
    else runs.push({ used: point.week.used, first_at: point.at, last_at: point.at });
  }
  return { resets_at: reset, runs };
}

module.exports = { INTERVAL, key, windowValue, apply, limit, eligibility, weeklySeries };

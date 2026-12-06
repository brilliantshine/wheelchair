'use strict';

const path = require('node:path');
const connectors = require('../../connectors');
const { atomicWrite, readJson } = require('./state.js');
const { PROVIDERS } = require('./providers.js');
const settingsModule = require('./settings.js');
const HOUR = 3600000;
const DAY = 24 * HOUR;
const MAX_HISTORY_RUNS = 512;
const RESET_TOLERANCE_MS = 60000;
const CAP_EPSILON = 1e-12;
const FORECAST_CTX = Symbol('usage.forecastContext');
const cache = new WeakMap();
function millis(now) { return new Date(now ?? Date.now()).getTime(); }
function isValidWeek(week) {
  return Boolean(
    week && typeof week === 'object'
    && typeof week.used === 'number' && Number.isFinite(week.used) && week.used >= 0 && week.used <= 100
    && (week.resets_at == null || (typeof week.resets_at === 'string' && Number.isFinite(Date.parse(week.resets_at))))
  );
}
function normalizeWeek(week) {
  return { used: week.used, resets_at: week.resets_at ?? null };
}
function sameSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameSnapshot(v, b[i]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameSnapshot(a[k], b[k]));
}
function effective(reading, now = Date.now()) {
  if (!reading) return null;
  const out = { ...reading };
  for (const key of ['five_hour', 'week']) if (reading[key]) {
    out[key] = { ...reading[key] };
    if (reading[key].resets_at && Date.parse(reading[key].resets_at) <= millis(now)) out[key] = { used: 0, resets_at: null };
  }
  return out;
}
function hasRoom(account, reading, { loggedIn, leave = 10, now = Date.now() }) {
  if (connectors.byProvider(account.provider)?.capabilities.spend) return !account.paused && loggedIn === true;
  const r = effective(reading, now);
  return !account.paused && loggedIn === true && !(r?.limited_until && Date.parse(r.limited_until) > millis(now)) && ['five_hour', 'week'].every((key) => !r?.[key] || r[key].used < 100 - leave);
}
function currentWeeklyFor(data, id) {
  const map = data?.current_weekly;
  if (map && Object.prototype.hasOwnProperty.call(map, id)) {
    const entry = map[id];
    if (entry && Number.isFinite(Date.parse(entry.at)) && isValidWeek(entry.week)) return entry;
    return null;
  }
  const raw = data?.readings?.[id];
  if (raw && Number.isFinite(Date.parse(raw.at)) && isValidWeek(raw.week)) {
    return { at: raw.at, week: normalizeWeek(raw.week) };
  }
  return null;
}
function chooseWeekly(data, id) {
  const cur = currentWeeklyFor(data, id);
  const probeRaw = data?.weekly_probes?.[id];
  const probe = probeRaw && Number.isFinite(Date.parse(probeRaw.at)) && isValidWeek(probeRaw.week) ? probeRaw : null;
  if (cur && probe) {
    return Date.parse(probe.at) > Date.parse(cur.at) ? normalizeWeek(probe.week) : normalizeWeek(cur.week);
  }
  if (cur) return normalizeWeek(cur.week);
  if (probe) return normalizeWeek(probe.week);
  return null;
}
function laterIso(a, b) {
  const aMs = a ? Date.parse(a) : NaN;
  const bMs = b ? Date.parse(b) : NaN;
  if (Number.isFinite(aMs) && Number.isFinite(bMs)) return bMs > aMs ? b : a;
  if (Number.isFinite(aMs)) return a;
  if (Number.isFinite(bMs)) return b;
  return null;
}
function buildPlacementReadings(data) {
  const out = {};
  const ids = new Set([
    ...Object.keys(data.readings || {}),
    ...Object.keys(data.current_weekly || {}),
    ...Object.keys(data.weekly_probes || {}),
    ...Object.keys(data.probe_limits || {}),
    ...Object.keys(data.recovery_limits || {}),
  ]);
  for (const id of ids) {
    const base = data.readings?.[id];
    const chosenWeek = chooseWeekly(data, id);
    const probeHold = data.probe_limits?.[id];
    const regularLimit = laterIso(base?.limited_until, probeHold && typeof probeHold === 'object' ? probeHold.limited_until : null);
    const limit = laterIso(regularLimit, data.recovery_limits?.[id]?.limited_until);
    if (!base && !chosenWeek && !limit) continue;
    const entry = base ? { ...base } : { account: id };
    if (chosenWeek) entry.week = chosenWeek;
    else delete entry.week;
    if (limit) entry.limited_until = limit;
    out[id] = entry;
  }
  Object.defineProperty(out, FORECAST_CTX, {
    value: {
      weekly_history: data.weekly_history || {},
      current_weekly: data.current_weekly || {},
      weekly_probes: data.weekly_probes || {},
      readings: data.readings || {},
    },
    enumerable: false,
  });
  return out;
}
function extractIncreases(active, ctx, nowMs) {
  const dayStart = nowMs - DAY;
  const increases = [];
  const timingBounds = [];
  for (const a of active) {
    const series = ctx.weekly_history?.[a.id];
    if (!series || !Array.isArray(series.runs) || series.runs.length < 2) continue;
    const seriesResetMs = Date.parse(series.resets_at);
    if (!Number.isFinite(seriesResetMs)) continue;
    const latestProbeMs = Date.parse(series.runs[series.runs.length - 1].last_at);
    if (!Number.isFinite(latestProbeMs)) continue;
    const cur = currentWeeklyFor(ctx, a.id);
    if (cur) {
      const curMs = Date.parse(cur.at);
      const curResetMs = cur.week.resets_at ? Date.parse(cur.week.resets_at) : NaN;
      if (curMs > latestProbeMs && Number.isFinite(curResetMs) && curResetMs > curMs && Math.abs(curResetMs - seriesResetMs) >= RESET_TOLERANCE_MS) {
        continue;
      }
    }
    for (let i = 0; i < series.runs.length - 1; i++) {
      const r0 = series.runs[i];
      const r1 = series.runs[i + 1];
      if (!(r1.used > r0.used)) continue;
      const lo = Date.parse(r0.last_at);
      const hi = Date.parse(r1.first_at);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) continue;
      if (hi > nowMs || hi >= seriesResetMs || hi - lo > DAY) continue;
      if (seriesResetMs <= nowMs || lo < dayStart) timingBounds.push(hi);
      else increases.push({ lo, hi, deltaPts: a.weight * (r1.used - r0.used) });
    }
  }
  return { increases, timingBounds };
}
function threeHourCap(increases, capacity, anchor) {
  const mid = anchor - 3 * HOUR;
  const start = anchor - 6 * HOUR;
  const inR1 = [];
  const inR2 = [];
  for (const x of increases) {
    if (x.lo >= start && x.hi <= mid) inR1.push(x);
    else if (x.lo >= mid && x.hi <= anchor) inR2.push(x);
  }
  if (!inR1.length || !inR2.length) return 0;
  let minHiR1 = Infinity;
  for (const x of inR1) if (x.hi < minHiR1) minHiR1 = x.hi;
  let maxLoR2 = -Infinity;
  for (const y of inR2) if (y.lo > maxLoR2) maxLoR2 = y.lo;
  let sum1Pts = 0;
  for (const x of inR1) if (maxLoR2 - x.hi >= 30 * 60000) sum1Pts += x.deltaPts;
  let sum2Pts = 0;
  for (const y of inR2) if (y.lo - minHiR1 >= 30 * 60000) sum2Pts += y.deltaPts;
  const frac1 = sum1Pts / (100 * capacity);
  const frac2 = sum2Pts / (100 * capacity);
  if (frac1 < 0.02 - CAP_EPSILON || frac2 < 0.02 - CAP_EPSILON) return 0;
  return Math.min(frac1 / 3, frac2 / 3);
}
function cappedRate({ increases, timingBounds }, capacity, nowMs) {
  if (!increases.length || !(capacity > 0)) return 0;
  let anchor = -Infinity;
  for (const x of increases) if (x.hi > anchor) anchor = x.hi;
  if (nowMs - anchor > 3 * HOUR) return 0;
  let capRate = threeHourCap(increases, capacity, anchor);
  for (const bound of timingBounds) {
    if (bound > anchor) capRate = Math.min(capRate, threeHourCap(increases, capacity, bound));
  }
  const sixHoursAgo = nowMs - 6 * HOUR;
  const recent = increases.filter((x) => x.lo >= sixHoursAgo && x.hi <= nowMs);
  if (!recent.length) return 0;
  let maxPairRate = 0;
  const byLoDesc = increases.slice().sort((a, b) => b.lo - a.lo);
  for (const l of recent) {
    let runningPts = 0;
    let i = 0;
    while (i < byLoDesc.length) {
      const groupLo = byLoDesc[i].lo;
      let j = i;
      while (j < byLoDesc.length && byLoDesc[j].lo === groupLo) {
        if (byLoDesc[j].hi <= l.hi) runningPts += byLoDesc[j].deltaPts;
        j++;
      }
      for (let k = i; k < j; k++) {
        const e = byLoDesc[k];
        if (e.hi <= l.hi && l.lo - e.hi > 5 * HOUR) {
          const rate = runningPts / (100 * capacity * ((l.hi - e.lo) / HOUR));
          if (rate > maxPairRate) maxPairRate = rate;
        }
      }
      i = j;
    }
  }
  return maxPairRate > 0 ? Math.min(maxPairRate, capRate) : 0;
}
function forecast(accounts, readingsById, now = Date.now()) {
  const nowMs = millis(now);
  const active = accounts.filter((a) => !a.paused && !connectors.byProvider(a.provider)?.capabilities.spend);
  const capacity = active.reduce((n, a) => n + a.weight, 0);
  const withReadings = active.filter((a) => readingsById[a.id]?.week);
  const used = capacity ? active.reduce((n, a) => n + a.weight * (effective(readingsById[a.id], nowMs)?.week?.used || 0) / 100, 0) / capacity : 0;
  const resets = active.map((a) => effective(readingsById[a.id], nowMs)?.week?.resets_at).filter((r) => r && Date.parse(r) > nowMs).sort();
  const first = resets[0] || null;
  const left = withReadings.length && capacity ? 1 - used : null;
  const ctx = readingsById?.[FORECAST_CTX];
  const pace = ctx && capacity ? cappedRate(extractIncreases(active, ctx, nowMs), capacity, nowMs) : 0;
  const outAt = pace > 0 && left !== null ? new Date(nowMs + left / pace * HOUR).toISOString() : null;
  return { left, used, pace, runs_out_at: outAt, first_refill: first, amber: Boolean(first && outAt && Date.parse(outAt) < Date.parse(first)), all_paused: !capacity };
}
function belowMargin(f, margin, now = Date.now()) {
  return Boolean(f.first_refill && f.left !== null && f.left - f.pace * (Date.parse(f.first_refill) - millis(now)) / HOUR < margin / 100);
}
async function store(hub) { return readJson(path.join(hub.state.dir, 'usage.json'), { readings: {}, seen: {} }); }
async function change(hub, fn) {
  const file = path.join(hub.state.dir, 'usage.json');
  return hub.state.queued(file, async () => { const data = await store(hub); data.readings ||= {}; data.seen ||= {}; const result = await fn(data); await atomicWrite(file, `${JSON.stringify(data, null, 2)}\n`); return result; });
}
function migrateLegacyCurrentWeekly(data, id) {
  data.current_weekly ||= {};
  if (Object.prototype.hasOwnProperty.call(data.current_weekly, id)) return;
  const old = data.readings?.[id];
  if (old && Number.isFinite(Date.parse(old.at)) && isValidWeek(old.week)) {
    data.current_weekly[id] = { at: old.at, week: normalizeWeek(old.week) };
  }
}
// Recovery uses independently classified evidence, including probes that cannot replace
// a live account's displayed reading and history. Null usage permission is informative.
function recordOrdinary(data, reading, { probe = false } = {}) {
  const at = Date.parse(reading.at);
  const classified = reading.quota_bucket === 'ordinary';
  const allowed = reading.ordinary_allowed;
  // The probe's account-level denial or null applies even if it returned no
  // ordinary bucket. Reserve and unknown buckets can provide no positive proof.
  const hasPermission = (classified && allowed === true) || ((classified || probe) && (allowed === false || allowed === null));
  if ((!classified && !hasPermission) || !Number.isFinite(at)) return false;
  const ordinary = (data.ordinary_usage ||= {});
  const previous = ordinary[reading.account];
  const latest = Date.parse(previous?.reading?.at);
  const decision = previous?.decision;
  const permission = previous?.permission;
  const updatesReading = classified && !(latest >= at);
  const updatesPermission = hasPermission && !(Date.parse(permission?.at) >= at);
  const updatesDecision = hasPermission && typeof allowed === 'boolean' && !(Date.parse(decision?.at) >= at);
  const windows = { ...previous?.windows };
  let updatesWindows = false;
  for (const key of ['five_hour', 'week']) {
    if (classified && isValidWeek(reading[key]) && !(Date.parse(windows[key]?.at) >= at)) {
      windows[key] = { at: reading.at, value: normalizeWeek(reading[key]) };
      updatesWindows = true;
    }
  }
  if (!updatesReading && !updatesPermission && !updatesDecision && !updatesWindows) return false;
  ordinary[reading.account] = {
    reading: updatesReading ? reading : previous?.reading,
    probed: updatesReading ? probe : previous?.probed,
    permission: updatesPermission ? { at: reading.at, allowed } : permission,
    decision: updatesDecision ? { at: reading.at, allowed } : decision,
    windows,
  };
  return true;
}
function ordinaryReading(entry) {
  if (!entry?.reading) return null;
  const reading = { ...entry.reading };
  reading.five_hour = entry.windows?.five_hour?.value ?? null;
  reading.week = entry.windows?.week?.value ?? null;
  if (entry.decision?.allowed === false) reading.ordinary_allowed = false;
  else if (Date.parse(entry.permission?.at) >= Date.parse(reading.at)) reading.ordinary_allowed = entry.permission.allowed;
  return reading;
}
async function recoveryReading(hub, account) {
  return ordinaryReading((await store(hub)).ordinary_usage?.[account]);
}
async function recordRecoveryLimit(hub, reading) {
  const { account, at, limited_until, quota_bucket } = reading;
  if (!account || !Number.isFinite(Date.parse(at)) || !Number.isFinite(Date.parse(limited_until))) return;
  await change(hub, (data) => {
    const limits = (data.recovery_limits ||= {});
    if (!(Date.parse(limits[account]?.at) > Date.parse(at))) {
      limits[account] = { at, limited_until, quota_bucket: quota_bucket === 'ordinary' ? 'ordinary' : 'unknown' };
    }
  });
}
function positiveOrdinary(entry, since, now) {
  const reading = entry?.reading;
  if (!reading || !(Date.parse(reading.at) > since) || entry.decision?.allowed === false) return false;
  const permissionAt = Date.parse(entry.permission?.at);
  if (entry.permission?.allowed === true && permissionAt > since) return true;
  if (permissionAt >= Date.parse(reading.at)) return false;
  if (Object.hasOwn(reading, 'ordinary_allowed')) return reading.ordinary_allowed === true;
  if (!entry.probed) return false;
  const keys = ['five_hour', 'week'];
  if (keys.some(key => entry.windows?.[key]?.value.used >= 100 && !reading[key])) return false;
  return keys.some(key => {
    const window = reading[key];
    return isValidWeek(window) && window.used < 100 && (!window.resets_at || Date.parse(window.resets_at) > now);
  });
}
async function recoveryPlacement(hub, accounts, { source, since, leave = 10, now = Date.now() }) {
  const data = await store(hub);
  const general = buildPlacementReadings(data);
  const readings = {};
  const eligible = accounts.filter(({ id }) => {
    const entry = data.ordinary_usage?.[id];
    const reading = readings[id] = ordinaryReading(entry) || general[id];
    if (entry?.decision?.allowed === false || reading?.ordinary_allowed === false) return false;
    const previousDowngrade = data.recovery_limits?.[id]?.at;
    const needsProofAfter = laterIso(id === source ? since : null, previousDowngrade);
    if ((id === source || previousDowngrade) && !positiveOrdinary(entry, Date.parse(needsProofAfter), now)) return false;
    const legacy = data.readings?.[id]?.quota_bucket !== 'ordinary';
    const old = general[id];
    const oldCap = old?.limited_until || ['five_hour', 'week'].some(key => old?.[key]?.used >= 100 - leave);
    const legacyAt = laterIso(old?.at, laterIso(data.probe_limits?.[id]?.at, data.recovery_limits?.[id]?.at));
    if (id !== source && legacy && oldCap && !positiveOrdinary(entry, Date.parse(legacyAt), now)) return false;
    return true;
  });
  return { accounts: eligible, readings };
}
async function record(hub, reading, options = {}) {
  if (reading.quota_bucket === 'reserve') return;
  const receivedAt = options?.receivedAt && Number.isFinite(Date.parse(options.receivedAt)) ? options.receivedAt : new Date().toISOString();
  const limitOnly = Boolean(options?.limitOnly);
  const newest = await change(hub, (data) => {
    const id = reading.account;
    if (!limitOnly) recordOrdinary(data, reading);
    migrateLegacyCurrentWeekly(data, id);
    const old = data.readings[id];
    if (!old || Date.parse(reading.at) > Date.parse(old.at)) {
      data.readings[id] = { ...reading, ...(!reading.limited_until && Date.parse(old?.limited_until) > Date.now() ? { limited_until: old.limited_until } : {}) };
      const prior = data.current_weekly[id];
      if (!limitOnly && isValidWeek(reading.week) && !(prior && Date.parse(prior.at) > Date.parse(receivedAt))) {
        data.current_weekly[id] = { at: receivedAt, week: normalizeWeek(reading.week) };
      }
      return true;
    }
    return false;
  });
  if (newest) await adoptReportedPlan(hub, reading);
}
async function probeState(hub) {
  const data = await store(hub);
  const latestWeeklyProbeAt = {};
  for (const [id, entry] of Object.entries(data.weekly_probes || {})) {
    if (entry?.at && isValidWeek(entry.week)) latestWeeklyProbeAt[id] = entry.at;
  }
  return { readings: data.readings || {}, latestWeeklyProbeAt };
}
async function placementReadings(hub) {
  const data = await store(hub);
  return buildPlacementReadings(data);
}
async function recordProbe(hub, reading, { publishCurrent = false, snapshotAtLaunch, recoveryOnly = false } = {}) {
  if (!reading?.account) return false;
  const id = reading.account;
  const probeMs = Date.parse(reading.at);
  if (!Number.isFinite(probeMs)) return false;
  let publishedSnapshot = false;
  const recorded = await change(hub, (data) => {
    let any = recordOrdinary(data, reading, { probe: true });
    if (recoveryOnly || reading.quota_bucket === 'reserve') return any;
    migrateLegacyCurrentWeekly(data, id);
    const old = data.readings[id];
    if (publishCurrent && sameSnapshot(old, snapshotAtLaunch) && (!old || probeMs > Date.parse(old.at))) {
      data.readings[id] = { ...reading, ...(!reading.limited_until && Date.parse(old?.limited_until) > Date.now() ? { limited_until: old.limited_until } : {}) };
      publishedSnapshot = true;
      any = true;
    }
    if (!publishedSnapshot && reading.limited_until) {
      const limitMs = Date.parse(reading.limited_until);
      if (Number.isFinite(limitMs) && limitMs > probeMs) {
        data.probe_limits ||= {};
        const prev = data.probe_limits[id];
        const prevAt = prev && typeof prev === 'object' ? Date.parse(prev.at) : NaN;
        if (!(prevAt >= probeMs)) {
          data.probe_limits[id] = { at: reading.at, limited_until: reading.limited_until };
          any = true;
        }
      }
    }
    if (isValidWeek(reading.week)) {
      const week = normalizeWeek(reading.week);
      data.weekly_probes ||= {};
      const prevProbe = data.weekly_probes[id];
      const prevProbeMs = prevProbe ? Date.parse(prevProbe.at) : NaN;
      if (!(prevProbeMs >= probeMs)) {
        data.weekly_probes[id] = { at: reading.at, week };
        any = true;
        data.weekly_history ||= {};
        const series = data.weekly_history[id];
        const resetMs = week.resets_at ? Date.parse(week.resets_at) : NaN;
        const timed = Number.isFinite(resetMs) && resetMs > probeMs;
        const lastRun = series?.runs?.[series.runs.length - 1];
        const lastMs = lastRun ? Date.parse(lastRun.last_at) : NaN;
        const decreased = prevProbe && isValidWeek(prevProbe.week) && week.used < prevProbe.week.used;
        if (!timed && (decreased || (Number.isFinite(resetMs) && series && Date.parse(series.resets_at) !== resetMs))) delete data.weekly_history[id];
        if (timed && !(probeMs <= lastMs)) {
          const continues = series && lastRun && !decreased && Date.parse(series.resets_at) === resetMs && week.used >= lastRun.used;
          if (!continues) data.weekly_history[id] = { resets_at: week.resets_at, runs: [{ used: week.used, first_at: reading.at, last_at: reading.at }] };
          else if (week.used === lastRun.used) lastRun.last_at = reading.at;
          else series.runs.push({ used: week.used, first_at: reading.at, last_at: reading.at });
        }
        const kept = data.weekly_history[id];
        if (kept?.runs) {
          const cutoff = probeMs - DAY;
          kept.runs = kept.runs.filter((r) => Date.parse(r.last_at) >= cutoff);
          if (kept.runs.length > MAX_HISTORY_RUNS) kept.runs = kept.runs.slice(-MAX_HISTORY_RUNS);
        }
      }
    }
    return any;
  });
  if (publishedSnapshot) await adoptReportedPlan(hub, reading);
  return recorded;
}
// A CLI that reports its plan (Codex does) sets the account's plan and weight, unless the user typed a weight.
async function adoptReportedPlan(hub, reading) {
  if (!reading?.plan_type || !reading.account) return;
  try {
    const account = (await settingsModule.load(hub)).accounts.find((a) => a.id === reading.account);
    if (!account || !settingsModule.reportedPlan(account, reading.plan_type)) return;
    await settingsModule.update(hub, (value) => {
      const current = value.accounts.find((a) => a.id === reading.account);
      const next = current && settingsModule.reportedPlan(current, reading.plan_type);
      if (next) Object.assign(current, next);
    });
  } catch { /* the reading still records; the plan is picked up from the next one */ }
}
async function readings(hub) { return (await store(hub)).readings || {}; }
async function lastChosen(hub) { return (await store(hub)).last_chosen || {}; }
async function recordChosen(hub, provider, id) { return change(hub, (data) => { (data.last_chosen ||= {})[provider] = id; }); }
async function machineAccounts(hub, { fresh = false } = {}) {
  const previous = cache.get(hub);
  if (!fresh && previous && Date.now() - previous.at < 15000) return previous.promise;
  const promise = (async () => {
    const machines = await hub.machines();
    const entries = await Promise.all(Object.keys(machines).map(async (name) => {
      try {
        const status = await Promise.race([hub.call(name, '/v1/status', 'GET', undefined, 15000), new Promise((_, reject) => { const t = setTimeout(() => reject(new Error('timeout')), 15000); t.unref(); })]);
        const accounts = {};
        const logins = {};
        const problems = {};
        const loginObservations = {};
        const cliProblem = (cli) => (typeof status[cli]?.problem === 'string' && status[cli].problem ? status[cli].problem : null);
        if (Array.isArray(status.accounts)) {
          const seenIds = new Set();
          for (const row of status.accounts) {
            if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id) continue;
            logins[row.id] = Boolean(row.logged_in);
            accounts[row.id] = Boolean(logins[row.id] && status[row.cli]?.installed);
            const text = cliProblem(row.cli) && connectors.manifest(row.cli)?.capabilities.versionCheck ? cliProblem(row.cli) : (!row.logged_in && typeof row.problem === 'string' && row.problem ? row.problem : null);
            if (text) problems[row.id] = text;
            if (seenIds.has(row.id)) {
              delete loginObservations[row.id];
              continue;
            }
            seenIds.add(row.id);
            const manifest = typeof row.cli === 'string' ? connectors.manifest(row.cli) : null;
            const validProvider = row.provider === undefined || row.provider === manifest?.provider;
            if (manifest && validProvider && (row.login_observation === 'signed_in' || row.login_observation === 'signed_out')) {
              loginObservations[row.id] = { state: row.login_observation, cli: row.cli, provider: manifest.provider };
            }
          }
        } else for (const [provider, info] of Object.entries(PROVIDERS)) {
          logins[`default-${provider}`] = Boolean(status[info.cli]?.logged_in);
          accounts[`default-${provider}`] = Boolean(logins[`default-${provider}`] && status[info.cli]?.installed);
          if (connectors.manifest(info.cli)?.capabilities.versionCheck && connectors.manifest(info.cli)?.usage?.defaultProblem && cliProblem(info.cli)) problems[`default-${provider}`] = cliProblem(info.cli);
        }
        const toolObservations = Object.fromEntries(connectors.list().map((m) => {
          const obs = status[m.cli]?.tool_observation;
          return [m.cli, obs === 'ready' || obs === 'missing' || obs === 'outdated' ? obs : 'unknown'];
        }));
        const rawInv = status.account_inventory;
        const accountInventory = rawInv && typeof rawInv === 'object' && !Array.isArray(rawInv) && rawInv.complete === true && Array.isArray(rawInv.slots) && rawInv.slots.every((s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(s))
          ? { complete: true, slots: [...rawInv.slots] }
          : { complete: false, slots: [] };
        const checked = connectors.list().filter(m => m.capabilities.versionCheck);
        const cliProblems = Object.fromEntries(checked.filter(m => cliProblem(m.cli)).map(m => [m.cli, cliProblem(m.cli)]));
        const cliWarnings = Object.fromEntries(checked.filter(m => m.usage?.showWarning && status[m.cli]?.warning).map(m => [m.cli, status[m.cli].warning]));
        const harnesses = Object.fromEntries(Object.entries(PROVIDERS).map(([p, info]) => [p, { installed: Boolean(status[info.cli]?.installed), version: status[info.cli]?.version || null, recipe: status.recipes ? Boolean(status.recipes[p]) : null }]));
        return [name, { reachable: true, accounts, logins, problems, cliProblems, cliWarnings, harnesses, loginObservations, toolObservations, accountInventory, status }];
      } catch { return [name, { reachable: false, accounts: {}, problems: {}, cliProblems: {}, loginObservations: {}, toolObservations: {}, accountInventory: { complete: false, slots: [] } }]; }
    }));
    return Object.fromEntries(entries);
  })();
  cache.set(hub, { at: Date.now(), promise });
  return promise;
}
// OpenRouter spend: asked of every known machine on each call and summed; nothing is kept.
async function spend(hub) {
  const machines = await hub.machines();
  const total = { today: 0, last_7_days: 0, last_30_days: 0, incomplete: false };
  await Promise.all(Object.keys(machines).map(async (name) => {
    try {
      const body = await Promise.race([hub.call(name, '/v1/spend', 'GET', undefined, 3000), new Promise((_, reject) => { const t = setTimeout(() => reject(new Error('timeout')), 3000); t.unref(); })]);
      if (!body || !Array.isArray(body.accounts)) throw new Error('bad spend answer');
      const rows = body.accounts.map((a) => [a?.today, a?.last_7_days, a?.last_30_days]);
      if (rows.some((r) => r.some((n) => typeof n !== 'number' || !Number.isFinite(n)))) throw new Error('bad spend answer');
      for (const [d, w, m] of rows) { total.today += d; total.last_7_days += w; total.last_30_days += m; }
    } catch { total.incomplete = true; }
  }));
  return total;
}
function rank(accounts, readingsById, machineState, settings, machine, now = Date.now(), lastChosen = {}) {
  const state = machineState?.[machine] || machineState || {};
  const ranked = accounts.map((account) => {
    const reading = effective(readingsById[account.id], now);
    const loggedIn = state.reachable === false ? undefined : state.accounts?.[account.id];
    let reason = 'has room';
    if (settings.harnesses?.[account.provider] === false) reason = 'skipped: left out in Settings';
    else if (account.paused) reason = 'skipped: paused';
    else if (loggedIn !== true) reason = `skipped: signed out on ${machine}`;
    else if (reading?.limited_until && Date.parse(reading.limited_until) > millis(now)) reason = `skipped: limit until ${new Date(reading.limited_until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    else if (!hasRoom(account, reading, { loggedIn, leave: settings.leave, now })) reason = `skipped: under the ${settings.leave}% left for you`;
    return { ...account, next: false, reason };
  });
  const eligible = ranked.filter((a) => a.reason === 'has room');
  const room = (a) => a.weight * (1 - (effective(readingsById[a.id], now)?.week?.used || 0) / 100);
  const reset = (a) => Date.parse(effective(readingsById[a.id], now)?.week?.resets_at) || Infinity;
  eligible.sort((a, b) => settings.within === 'spread' ? room(b) - room(a) || (a.live_sessions || 0) - (b.live_sessions || 0) : reset(a) - reset(b) || room(b) - room(a));
  const lastId = typeof lastChosen === 'string' ? lastChosen : lastChosen?.[accounts[0]?.provider];
  const selected = settings.within === 'one' ? eligible.find((a) => a.id === lastId) || eligible[0] : eligible[0];
  if (selected) { selected.next = true; selected.reason = { soonest: 'next: refills soonest', spread: 'next: most room left', one: 'next: current account' }[settings.within]; }
  return ranked;
}
async function summary(hub, includeMachines = true, now = Date.now()) {
  const [settings, data, machines, threads] = await Promise.all([settingsModule.load(hub), store(hub), includeMachines ? machineAccounts(hub) : {}, includeMachines ? hub.allThreads() : []]);
  const providers = {};
  const placement = buildPlacementReadings(data);
  const nowMs = millis(now);
  const knownMachines = includeMachines ? await hub.machines() : {};
  const local = includeMachines ? await hub.state.resolveMachine(knownMachines, 'hub') : null;
  const localName = Object.entries(knownMachines).find(([, m]) => local && (m.name === local.name || (m.address === local.address && m.port === local.port)))?.[0] || 'hub';
  for (const [provider, info] of Object.entries(PROVIDERS)) {
    const accounts = settings.accounts.filter((a) => a.provider === provider).map((a) => ({ ...a, live_sessions: threads.reduce((n, t) => n + t.sessions.filter((s) => s.live && s.account === a.id).length, 0) }));
    const f = forecast(accounts, placement, now);
    const below_notify = f.left !== null && f.left < settings.notify_below / 100;
    const ranked = rank(accounts, placement, machines, settings, localName, now, data.last_chosen);
    const manifest = connectors.byProvider(provider), cli = manifest.cli;
    providers[provider] = { ...(manifest.capabilities.spend && includeMachines ? { spend: await spend(hub) } : {}), label: info.label, left: f.left, amber: f.amber, runs_out_at: f.runs_out_at, first_refill: f.first_refill, below_notify, all_paused: manifest.capabilities.spend ? accounts.every((a) => a.paused) : f.all_paused, accounts: ranked.map((a) => { const chosen = chooseWeekly(data, a.id); const weekly = chosen ? (chosen.resets_at && Date.parse(chosen.resets_at) <= nowMs ? { used: 0, resets_at: null } : chosen) : null; return { ...a, machines: Object.fromEntries(Object.entries(machines).map(([name, m]) => [name, !m.reachable ? 'unknown' : m.cliProblems?.[cli] ? { state: 'problem', text: m.cliProblems[cli] } : m.accounts[a.id] ? (m.cliWarnings?.[cli] ? { state: 'signed_in', warning: m.cliWarnings[cli] } : 'signed_in') : m.problems?.[a.id] ? { state: 'problem', text: m.problems[a.id] } : m.cliWarnings?.[cli] ? { state: 'signed_out', warning: m.cliWarnings[cli] } : 'signed_out'])), reading: data.readings?.[a.id] || null, weekly }; }) };
  }
  return { providers, seen: data.seen || {} };
}
function weekKey(now) {
  const local = new Date(now);
  const date = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const week = Math.ceil(((date - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}
async function alert(hub, now = Date.now()) { const { providers, seen } = await summary(hub, false, now); return { dot: Object.entries(providers).some(([p, f]) => (f.amber || f.below_notify) && seen[p] !== weekKey(now)) }; }
async function seen(hub, now = Date.now()) { const { providers } = await summary(hub, false, now); await change(hub, (data) => { for (const [p, f] of Object.entries(providers)) if (f.amber || f.below_notify) data.seen[p] = weekKey(now); }); return { ok: true }; }
function clearCache(hub) { cache.delete(hub); }
module.exports = { clearCache, effective, hasRoom, forecast, belowMargin, record, recordProbe, recordRecoveryLimit, recoveryReading, recoveryPlacement, probeState, placementReadings, readings, lastChosen, recordChosen, machineAccounts, spend, rank, summary, alert, seen };

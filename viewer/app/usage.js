'use strict';

const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const connectors = require('../../connectors');
const { atomicWrite, readJson } = require('./state.js');
const { PROVIDERS } = require('./providers.js');
const settingsModule = require('./settings.js');
const agyUsage = require('./agy-usage.js');
const { PHYSICAL_PROVIDER, PHYSICAL_ACCOUNT, poolForModel, selectionKeyForPool } = connectors.antigravitySelection;
const THIRD_PARTY_POOL = connectors.byProvider(PHYSICAL_PROVIDER)?.usage?.pools?.find((p) => p !== PHYSICAL_PROVIDER) || 'third-party';
const THIRD_PARTY_KEY = selectionKeyForPool(THIRD_PARTY_POOL);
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
function chooseFiveHour(data, id) {
  const raw = data?.readings?.[id];
  const cur = raw && Number.isFinite(Date.parse(raw.at)) && isValidWeek(raw.five_hour)
    ? { at: raw.at, five_hour: normalizeWeek(raw.five_hour) }
    : null;
  const probeRaw = data?.five_hour_probes?.[id];
  const probe = probeRaw && Number.isFinite(Date.parse(probeRaw.at)) && isValidWeek(probeRaw.five_hour) ? probeRaw : null;
  if (cur && probe) {
    return Date.parse(probe.at) > Date.parse(cur.at) ? normalizeWeek(probe.five_hour) : normalizeWeek(cur.five_hour);
  }
  if (cur) return normalizeWeek(cur.five_hour);
  if (probe) return normalizeWeek(probe.five_hour);
  return null;
}
function displayWeekly(data, id) {
  const raw = data?.readings?.[id];
  const chosen = chooseWeekly(data, id);
  if (!raw?.split || isValidWeek(raw.week)) return chosen;
  const rawAt = Date.parse(raw.at);
  if (!Number.isFinite(rawAt)) return chosen;
  const cur = currentWeeklyFor(data, id);
  const probeRaw = data?.weekly_probes?.[id];
  const probe = probeRaw && Number.isFinite(Date.parse(probeRaw.at)) && isValidWeek(probeRaw.week) ? probeRaw : null;
  return (cur && Date.parse(cur.at) > rawAt) || (probe && Date.parse(probe.at) > rawAt) ? chosen : null;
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
    ...Object.keys(data.five_hour_probes || {}),
    ...Object.keys(data.probe_limits || {}),
    ...Object.keys(data.recovery_limits || {}),
  ]);
  for (const id of ids) {
    const base = data.readings?.[id];
    const chosenWeek = chooseWeekly(data, id);
    const chosenFiveHour = id === PHYSICAL_ACCOUNT ? chooseFiveHour(data, id) : null;
    const probeHold = data.probe_limits?.[id];
    const regularLimit = laterIso(base?.limited_until, probeHold && typeof probeHold === 'object' ? probeHold.limited_until : null);
    const limit = laterIso(regularLimit, data.recovery_limits?.[id]?.limited_until);
    if (!base && !chosenWeek && !chosenFiveHour && !limit) continue;
    const entry = base ? { ...base } : { account: id };
    if (id === PHYSICAL_ACCOUNT) {
      if (chosenFiveHour) entry.five_hour = chosenFiveHour;
      else delete entry.five_hour;
    }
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
function belowCurrentThreshold(forecast, threshold) {
  return forecast.left !== null && forecast.left < threshold / 100;
}
function reserveHold(forecast, settings, now) {
  if (!forecast.first_refill) return null;
  if (belowCurrentThreshold(forecast, settings.margin)) return 'current';
  return belowCurrentThreshold(forecast, settings.notify_below) && belowMargin(forecast, settings.margin, now) ? 'forecast' : null;
}
const placementSnapshot = new AsyncLocalStorage();
function previewData(hub) {
  const snapshot = placementSnapshot.getStore();
  return snapshot?.hub === hub ? snapshot.data : undefined;
}
async function store(hub) {
  return previewData(hub) || readJson(path.join(hub.state.dir, 'usage.json'), { readings: {}, seen: {} });
}
async function withPlacementSnapshot(hub, choose) {
  const data = await store(hub);
  return placementSnapshot.run({ hub, data }, async () => {
    await reconcileAgyLegacy(hub);
    return choose();
  });
}
async function change(hub, fn) {
  if (previewData(hub)) throw new Error('Cannot write usage during placement preview');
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
  return { readings: data.readings || {}, latestWeeklyProbeAt, agyThirdParty: data.agy_third_party || {} };
}
async function placementReadings(hub) {
  await reconcileAgyLegacy(hub);
  const data = await store(hub);
  return buildPlacementReadings(data);
}
async function recordProbe(hub, reading, { publishCurrent = false, snapshotAtLaunch, recoveryOnly = false } = {}) {
  if (!reading?.account) return false;
  const id = reading.account;
  const probeMs = Date.parse(reading.at);
  if (!Number.isFinite(probeMs)) return false;
  const publishedSnapshot = { value: false };
  const hasSnapshot = arguments.length >= 3 && Object.prototype.hasOwnProperty.call(arguments[2], 'snapshotAtLaunch');
  const recorded = await change(hub, (data) => applyProbe(data, reading, { publishCurrent, snapshotAtLaunch, hasSnapshot, recoveryOnly }, publishedSnapshot));
  if (publishedSnapshot.value) await adoptReportedPlan(hub, reading);
  return recorded;
}
function applyProbe(data, reading, { publishCurrent = false, snapshotAtLaunch, hasSnapshot = true, recoveryOnly = false, weeklyObserved = true, clearLimit = false } = {}, publishedSnapshot = { value: false }) {
  const id = reading.account;
  const probeMs = Date.parse(reading.at);
  let any = recordOrdinary(data, reading, { probe: true });
  if (recoveryOnly || reading.quota_bucket === 'reserve') return any;
  migrateLegacyCurrentWeekly(data, id);
  const old = data.readings[id];
  if (publishCurrent && (!hasSnapshot || sameSnapshot(old, snapshotAtLaunch)) && (!old || probeMs > Date.parse(old.at))) {
    data.readings[id] = { ...reading, ...(!clearLimit && !reading.limited_until && Date.parse(old?.limited_until) > Date.now() ? { limited_until: old.limited_until } : {}) };
    publishedSnapshot.value = true;
    any = true;
  }
  if (!publishedSnapshot.value && reading.limited_until) {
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
  // The first partial split probe can replace a legacy reading that held the only
  // five-hour observation. Retain that window for placement before hiding it.
  const fiveHourSource = reading.split && (isValidWeek(reading.five_hour) ? reading : publishedSnapshot.value && old);
  if (isValidWeek(fiveHourSource?.five_hour) && Number.isFinite(Date.parse(fiveHourSource.at))) {
    data.five_hour_probes ||= {};
    const prevFiveHour = data.five_hour_probes[id];
    const prevFiveHourMs = prevFiveHour ? Date.parse(prevFiveHour.at) : NaN;
    if (!(prevFiveHourMs >= Date.parse(fiveHourSource.at))) {
      data.five_hour_probes[id] = { at: fiveHourSource.at, five_hour: normalizeWeek(fiveHourSource.five_hour) };
      any = true;
    }
  }
  if (weeklyObserved && isValidWeek(reading.week)) {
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
}
function clearUsageAttempts(hub, account) {
  if (!hub?.usageAttempts || !account) return;
  hub.usageAttempts.delete(account);
  for (const key of [...hub.usageAttempts.keys()]) {
    if (typeof key === 'string' && key.startsWith(`${account}\0`)) hub.usageAttempts.delete(key);
  }
}
async function canonicalAgyMachine(hub, machine, machines) {
  if (!machine || typeof hub.machines !== 'function' || typeof hub.state.resolveMachine !== 'function') return machine;
  const known = machines || await hub.machines();
  const resolved = await hub.state.resolveMachine(known, machine);
  if (!resolved) return machine;
  return Object.entries(known).find(([, entry]) => entry === resolved || (entry.address === resolved.address && entry.port === resolved.port && entry.name === resolved.name))?.[0] || machine;
}
function classifyAgySourcePool(rawPool, model) {
  const inferred = model ? poolForModel(model) : null;
  if (rawPool && inferred && rawPool !== inferred) return null;
  const pool = rawPool || inferred;
  return pool === PHYSICAL_PROVIDER || pool === THIRD_PARTY_POOL ? pool : null;
}
function collectAgyLegacyObservations(threads, expiry, readingAtMs, canonical) {
  const observations = [];
  for (const thread of threads) {
    for (const session of thread.sessions || []) {
      if (session.account !== PHYSICAL_ACCOUNT || session.limited_until !== expiry) continue;
      const obsMs = Date.parse(session.limit_observed_at);
      if (!Number.isFinite(obsMs) || (Number.isFinite(readingAtMs) && obsMs > readingAtMs)) continue;
      const model = session.model || session.model_id || '';
      const rawMachine = session.machine || thread.machine;
      observations.push({
        pool: classifyAgySourcePool(session.quota_pool, model),
        machine: canonical.get(rawMachine) || rawMachine,
        generation: session.sign_in_generation || null,
        at: session.limit_observed_at,
      });
    }
    for (const aside of thread.asides || []) {
      const asideAccount = aside.account || (aside.provider === PHYSICAL_PROVIDER ? PHYSICAL_ACCOUNT : null);
      if (asideAccount !== PHYSICAL_ACCOUNT) continue;
      const records = [];
      if (aside.limited_until === expiry) records.push({ rec: aside, at: aside.limit_observed_at });
      if (aside.turn?.limited_until === expiry) records.push({ rec: aside.turn, at: aside.turn.limit_observed_at || aside.turn.at });
      for (const h of aside.history || []) {
        if (h?.limited_until === expiry) records.push({ rec: h, at: h.limit_observed_at || h.at });
      }
      for (const { rec, at } of records) {
        const obsMs = Date.parse(at);
        if (!Number.isFinite(obsMs) || (Number.isFinite(readingAtMs) && obsMs > readingAtMs)) continue;
        const rawMachine = rec.machine || aside.machine || thread.machine;
        observations.push({
          pool: classifyAgySourcePool(rec.quota_pool, rec.model),
          machine: canonical.get(rawMachine) || rawMachine,
          generation: rec.sign_in_generation ?? null,
          at,
        });
      }
    }
  }
  return observations;
}
function isMeasuredGeminiBlocker(data, reading, expiry, leave) {
  const readingAtMs = Date.parse(reading?.at);
  if (['five_hour', 'week'].some((k) => reading[k]?.used >= 100 - leave && reading[k]?.resets_at === expiry)) return true;
  const chosenWeek = chooseWeekly(data, PHYSICAL_ACCOUNT);
  if (chosenWeek && chosenWeek.used >= 100 - leave && chosenWeek.resets_at === expiry) return true;
  if (data.probe_limits?.[PHYSICAL_ACCOUNT]?.limited_until === expiry) return true;
  if (Number.isFinite(readingAtMs) && Date.parse(expiry) === readingAtMs + HOUR &&
      ['five_hour', 'week'].some((k) => reading[k]?.used >= 100 && !reading[k]?.resets_at)) return true;
  return false;
}
// Reconcile the old account-wide generic hold once, while holding the usage queue.
async function reconcileAgyLegacy(hub) {
  const preview = previewData(hub);
  const prior = await store(hub);
  if (prior.agy_split_migrated) return;
  const reconcile = update => preview ? update(preview) : change(hub, update);
  if (!prior.readings?.[PHYSICAL_ACCOUNT]?.limited_until) {
    await reconcile((data) => {
      if (!data.agy_split_migrated && !data.readings?.[PHYSICAL_ACCOUNT]?.limited_until) data.agy_split_migrated = 1;
    });
    if ((await store(hub)).agy_split_migrated) return;
  }
  const [threads, knownMachines, states, settings] = await Promise.all([
    typeof hub.allThreads === 'function' ? hub.allThreads() : [],
    typeof hub.machines === 'function' ? hub.machines() : {},
    typeof hub.machines === 'function' ? machineAccounts(hub) : {},
    settingsModule.load(hub),
  ]);
  const rawMachines = new Set();
  for (const thread of threads) {
    if (thread.machine) rawMachines.add(thread.machine);
    for (const session of thread.sessions || []) if (session.machine) rawMachines.add(session.machine);
    for (const aside of thread.asides || []) {
      if (aside.machine) rawMachines.add(aside.machine);
      if (aside.turn?.machine) rawMachines.add(aside.turn.machine);
      for (const h of aside.history || []) if (h?.machine) rawMachines.add(h.machine);
    }
  }
  const canonical = new Map(await Promise.all([...rawMachines].map(async (name) => [name, await canonicalAgyMachine(hub, name, knownMachines)])));
  await reconcile((data) => {
    if (data.agy_split_migrated) return;
    const reading = data.readings?.[PHYSICAL_ACCOUNT];
    const expiry = reading?.limited_until;
    if (expiry && Number.isFinite(Date.parse(expiry))) {
      const readingAtMs = Date.parse(reading.at);
      const observations = collectAgyLegacyObservations(threads, expiry, readingAtMs, canonical);
      const allProven = observations.length > 0 && observations.every((o) => Boolean(o.pool));
      const distinct = new Set(observations.map((o) => JSON.stringify([o.pool, o.pool === THIRD_PARTY_POOL ? o.machine : null, o.pool === THIRD_PARTY_POOL ? o.generation : null])));
      const source = allProven && distinct.size === 1
        ? observations.reduce((best, cur) => (Date.parse(cur.at) > Date.parse(best.at) ? cur : best))
        : null;
      const measured = isMeasuredGeminiBlocker(data, reading, expiry, settings.leave);
      (data.agy_legacy_holds ||= []).push({ ...reading, source: source || null });
      if (!measured && source?.pool !== PHYSICAL_PROVIDER) {
        delete reading.limited_until;
        delete reading.retry_hold;
      }
      if (source?.pool === THIRD_PARTY_POOL && source.machine) {
        const generation = states[source.machine]?.status?.sign_in_generation;
        if (source.generation && source.generation === generation) {
          const entries = (data.agy_third_party ||= {});
          const id = agyUsage.key(PHYSICAL_ACCOUNT, source.machine);
          entries[id] ||= { account: PHYSICAL_ACCOUNT, machine: source.machine, sign_in_generation: generation, at: source.at, state: 'invalid', windows: {}, holds: {}, history: [] };
          agyUsage.limit(data, { account: PHYSICAL_ACCOUNT, machine: source.machine, sign_in_generation: generation, at: source.at, limited_until: expiry });
        }
      }
      if (!preview && ((!measured && !source) || source?.pool === THIRD_PARTY_POOL)) {
        clearUsageAttempts(hub, PHYSICAL_ACCOUNT);
        (hub.usageRefresh ||= new Set()).add(PHYSICAL_ACCOUNT);
      }
    }
    data.agy_split_migrated = 1;
  });
}
// Both pool observations from one execution enter the same serialized update.
async function recordSplitProbe(hub, { account, machine, generation, at, pools }, options = {}) {
  if (!account || !machine || !generation || !Number.isFinite(Date.parse(at))) return false;
  await reconcileAgyLegacy(hub);
  machine = await canonicalAgyMachine(hub, machine);
  const published = { value: false };
  const hasSnapshot = Object.prototype.hasOwnProperty.call(options, 'snapshotAtLaunch');
  const recorded = await change(hub, (data) => {
    let any = false;
    const gemini = pools?.[PHYSICAL_PROVIDER];
    if (options.geminiEnabled !== false && gemini?.state === 'present') {
      const old = data.readings[account] || {};
      const reading = { ...old, account, machine, at, split: true };
      delete reading.five_hour;
      delete reading.week;
      let valid = 0;
      const windows = {};
      for (const name of ['five_hour', 'week']) {
        const value = agyUsage.windowValue(gemini[name]);
        if (value) {
          reading[name] = value;
          windows[name] = value;
          valid++;
        }
      }
      const atMs = Date.parse(at);
      const knownFiveHour = windows.five_hour || chooseFiveHour(data, account);
      const knownWeek = windows.week || chooseWeekly(data, account);
      const clearLimit = valid > 0 && Number.isFinite(Date.parse(old.at)) && Date.parse(old.at) < atMs && [knownFiveHour, knownWeek].every((w) => {
        return !w || w.used < 100 || (w.resets_at && Date.parse(w.resets_at) <= atMs);
      });
      if (clearLimit) {
        delete reading.limited_until;
        delete reading.retry_hold;
        if (data.probe_limits?.[account] && Date.parse(data.probe_limits[account].at) < atMs) delete data.probe_limits[account];
      }
      if (valid) any = applyProbe(data, reading, { ...options, hasSnapshot, clearLimit, weeklyObserved: Boolean(windows.week) }, published) || any;
    }
    return agyUsage.apply(data, { account, machine, generation, at, pool: pools?.[THIRD_PARTY_POOL] }) || any;
  });
  return recorded;
}
async function thirdPartyEligibility(hub, { account = PHYSICAL_ACCOUNT, machine, sign_in_generation, leave = 10, now = Date.now(), machines, ignorePending = false } = {}) {
  await reconcileAgyLegacy(hub);
  machine = await canonicalAgyMachine(hub, machine);
  // A saved event whose attribution is pending fences its exact scope, whatever older readings say.
  const pending = !ignorePending && require('./quota-pending.js').fence(hub, { machine, account, quota_pool: THIRD_PARTY_POOL, sign_in_generation });
  if (pending) return { eligible: false, reason: pending.reason, reading: null, blocked_until: null, retry_at: pending.retry_at };
  const states = machines || (typeof hub.machines === 'function' ? await machineAccounts(hub, { fresh: true }) : null);
  if (states) {
    if (!states[machine]?.accounts?.[account] || states[machine]?.status?.split_quotas !== 1 || states[machine]?.status?.sign_in_generation !== sign_in_generation) {
      return { eligible: false, reason: 'machine needs a current split sign-in', reading: null };
    }
  }
  const data = await store(hub);
  return agyUsage.eligibility(data.agy_third_party?.[agyUsage.key(account, machine)], { generation: sign_in_generation, leave, now: millis(now) });
}
function resolvePoolFromRequest({ selection_key, quota_pool } = {}) {
  if (quota_pool === PHYSICAL_PROVIDER || quota_pool === THIRD_PARTY_POOL) return quota_pool;
  if (selection_key === THIRD_PARTY_KEY) return THIRD_PARTY_POOL;
  if (selection_key === PHYSICAL_PROVIDER) return PHYSICAL_PROVIDER;
  return null;
}
function thirdPartyEntryForecast(entry, physicalAccount, result, nowMs) {
  if (!entry || !result?.reading) return { left: null, used: 0, pace: 0, runs_out_at: null, first_refill: null, amber: false, all_paused: Boolean(physicalAccount?.paused) };
  const series = agyUsage.weeklySeries(entry);
  const values = { [physicalAccount.id]: result.reading };
  Object.defineProperty(values, FORECAST_CTX, { value: { weekly_history: { [physicalAccount.id]: series }, current_weekly: {}, weekly_probes: {}, readings: values } });
  return forecast([physicalAccount], values, nowMs);
}
async function poolPlacement(hub, { selection_key, quota_pool, account = PHYSICAL_ACCOUNT, machine, sign_in_generation, leave = 10, now = Date.now(), machines } = {}) {
  await reconcileAgyLegacy(hub);
  const pool = resolvePoolFromRequest({ selection_key, quota_pool });
  const nowMs = millis(now);
  const canonicalMachine = await canonicalAgyMachine(hub, machine);
  if (!pool) return { eligible: false, reason: 'Antigravity quota pool is unknown', quota_pool: null, selection_key: null, account, machine: canonicalMachine, reading: null, blocked_until: null };
  if (pool === THIRD_PARTY_POOL) {
    const res = await thirdPartyEligibility(hub, { account, machine: canonicalMachine, sign_in_generation, leave, now: nowMs, machines });
    return { ...res, quota_pool: pool, selection_key: THIRD_PARTY_KEY, account, machine: canonicalMachine, sign_in_generation: sign_in_generation || null, blocked_until: res.blocked_until ?? null };
  }
  const [settings, data, states] = await Promise.all([
    settingsModule.load(hub),
    store(hub),
    machines || (typeof hub.machines === 'function' ? machineAccounts(hub) : {}),
  ]);
  const acct = settings.accounts.find((a) => a.id === account) || { id: account, provider: PHYSICAL_PROVIDER, paused: false };
  const placement = buildPlacementReadings(data);
  const reading = effective(placement[account], nowMs);
  const loggedIn = states?.[canonicalMachine]?.reachable === false ? false : Boolean(states?.[canonicalMachine]?.accounts?.[account]);
  const effLeave = leave ?? settings.leave;
  const eligible = hasRoom(acct, placement[account], { loggedIn, leave: effLeave, now: nowMs });
  let reason = 'has room';
  let blockedUntil = null;
  if (!eligible) {
    if (acct.paused) reason = 'skipped: paused';
    else if (!loggedIn) reason = `skipped: signed out on ${canonicalMachine}`;
    else {
      const hardLimit = Date.parse(reading?.limited_until);
      const blockers = ['five_hour', 'week'].map((k) => reading?.[k]).filter((w) => w && w.used >= 100 - effLeave);
      const times = [];
      if (hardLimit > nowMs && !reading.retry_hold) times.push(reading.limited_until);
      const unknown = blockers.some((w) => !w.resets_at || Date.parse(w.resets_at) <= nowMs);
      for (const w of blockers) if (w.resets_at && Date.parse(w.resets_at) > nowMs) times.push(w.resets_at);
      blockedUntil = !unknown && times.length ? times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] : null;
      reason = hardLimit > nowMs && !blockers.length ? (reading.retry_hold ? 'Gemini quota retry hold' : 'Gemini quota limit') : `skipped: under the ${effLeave}% left for you`;
    }
  }
  return { eligible, reason, quota_pool: PHYSICAL_PROVIDER, selection_key: PHYSICAL_PROVIDER, account, machine: canonicalMachine, reading: placement[account] || null, blocked_until: blockedUntil, ...(reading?.retry_hold && Date.parse(reading.limited_until) > nowMs ? { retry_at: reading.limited_until } : {}) };
}
async function poolForecast(hub, { selection_key, quota_pool, account = PHYSICAL_ACCOUNT, machine, sign_in_generation, now = Date.now(), machines } = {}) {
  await reconcileAgyLegacy(hub);
  const pool = resolvePoolFromRequest({ selection_key, quota_pool });
  const nowMs = millis(now);
  const [settings, data] = await Promise.all([settingsModule.load(hub), store(hub)]);
  const acct = settings.accounts.find((a) => a.id === account) || { id: account, provider: PHYSICAL_PROVIDER, weight: 1, paused: false };
  if (pool === PHYSICAL_PROVIDER) return forecast([acct], buildPlacementReadings(data), nowMs);
  if (pool === THIRD_PARTY_POOL) {
    const canonicalMachine = await canonicalAgyMachine(hub, machine);
    const states = machines || (typeof hub.machines === 'function' ? await machineAccounts(hub) : null);
    const currentGen = sign_in_generation ?? states?.[canonicalMachine]?.status?.sign_in_generation;
    const entry = data.agy_third_party?.[agyUsage.key(account, canonicalMachine)];
    const res = agyUsage.eligibility(entry, { generation: currentGen, leave: settings.leave, now: nowMs });
    const active = Boolean(currentGen && entry?.sign_in_generation === currentGen && entry?.state === 'present' && nowMs - Date.parse(entry.at) <= 2 * agyUsage.INTERVAL);
    return active ? thirdPartyEntryForecast(entry, acct, res, nowMs) : { left: null, used: 0, pace: 0, runs_out_at: null, first_refill: null, amber: false, all_paused: Boolean(acct.paused) };
  }
  return { left: null, used: 0, pace: 0, runs_out_at: null, first_refill: null, amber: false, all_paused: Boolean(acct.paused) };
}
async function leadReserveEligibility(hub, { selection_key, quota_pool, account = PHYSICAL_ACCOUNT, machine, sign_in_generation, role, margin, held_back, leave, now = Date.now(), machines } = {}) {
  const nowMs = millis(now);
  const settings = await settingsModule.load(hub);
  const states = machines || (typeof hub.machines === 'function' ? await machineAccounts(hub) : {});
  const canonicalMachine = await canonicalAgyMachine(hub, machine);
  const placement = await poolPlacement(hub, { selection_key, quota_pool, account, machine: canonicalMachine, sign_in_generation: sign_in_generation ?? states?.[canonicalMachine]?.status?.sign_in_generation, leave: leave ?? settings.leave, now: nowMs, machines: states });
  const pool = resolvePoolFromRequest({ selection_key, quota_pool });
  const poolF = await poolForecast(hub, { selection_key, quota_pool, account, machine: canonicalMachine, sign_in_generation: sign_in_generation ?? states?.[canonicalMachine]?.status?.sign_in_generation, now: nowMs, machines: states });
  const effMargin = margin ?? settings.margin;
  const effHeldBack = held_back ?? settings.held_back;
  const hold = reserveHold(poolF, { margin: effMargin, notify_below: settings.notify_below }, nowMs);
  const below = hold !== null;
  const held = Boolean(pool && role && !['lead', 'sub-lead'].includes(role) && effHeldBack?.[role] === true && below);
  const reason = held && placement.eligible ? (hold === 'forecast' ? 'held back for leads by the weekly forecast' : 'held back for leads') : placement.reason;
  return { available: placement.eligible, eligible: placement.eligible && !held, held_back: held, below_margin: below, forecast: poolF, reason };
}
async function recordPoolEvent(hub, reading, { machines } = {}) {
  if (!reading?.account || !Number.isFinite(Date.parse(reading.at))) {
    return { recorded: false, pool: null, conflict: false, refresh_requested: false, reason: 'invalid pool event' };
  }
  const explicitPool = reading.quota_pool ?? null;
  const modelPool = reading.model ? poolForModel(reading.model) : null;
  const actualPool = reading.actual_model ? poolForModel(reading.actual_model) : null;
  const machine = await canonicalAgyMachine(hub, reading.machine);
  if (machine) (hub.agyUsageRefresh ||= new Set()).add(agyUsage.key(reading.account, machine));
  else (hub.usageRefresh ||= new Set()).add(reading.account);
  if ((explicitPool && actualPool && explicitPool !== actualPool) || (explicitPool && modelPool && explicitPool !== modelPool) || (modelPool && actualPool && modelPool !== actualPool)) {
    return { recorded: false, pool: null, conflict: true, refresh_requested: true, reason: 'model evidence conflicts with quota pool' };
  }
  const pool = explicitPool || actualPool || modelPool;
  if (pool !== PHYSICAL_PROVIDER && pool !== THIRD_PARTY_POOL) {
    return { recorded: false, pool: null, conflict: false, refresh_requested: true, reason: 'quota pool is unknown' };
  }
  await reconcileAgyLegacy(hub);
  const hasLimit = Number.isFinite(Date.parse(reading.limited_until));
  const limited_until = hasLimit ? reading.limited_until : new Date(Date.parse(reading.at) + HOUR).toISOString();
  const retry_hold = hasLimit ? Boolean(reading.retry_hold) : true;
  if (pool === THIRD_PARTY_POOL) {
    if (!reading.sign_in_generation) return { recorded: false, pool, conflict: false, refresh_requested: true, reason: 'sign-in generation mismatch or unknown' };
    const states = machines || (typeof hub.machines === 'function' ? await machineAccounts(hub, { fresh: true }) : null);
    if (!states || states[machine]?.status?.split_quotas !== 1 || states[machine]?.status?.sign_in_generation !== reading.sign_in_generation) {
      return { recorded: false, pool, conflict: false, refresh_requested: true, reason: 'sign-in generation mismatch or unknown' };
    }
    const recorded = await change(hub, (data) => agyUsage.limit(data, { account: reading.account, machine, sign_in_generation: reading.sign_in_generation, at: reading.at, limited_until, retry_hold }));
    return { recorded, pool, conflict: false, refresh_requested: true, reason: recorded ? 'recorded' : 'stale event ignored' };
  }
  const recorded = await change(hub, (data) => {
    const old = data.readings[reading.account];
    if (old && Date.parse(old.at) > Date.parse(reading.at)) return false;
    const next = { ...old, account: reading.account, at: reading.at, limited_until, ...(old?.machine ? {} : { machine }) };
    if (retry_hold) next.retry_hold = true;
    else delete next.retry_hold;
    data.readings[reading.account] = next;
    return true;
  });
  return { recorded, pool, conflict: false, refresh_requested: true, reason: recorded ? 'recorded' : 'stale event ignored' };
}
async function recordPoolLimit(hub, reading) {
  return (await recordPoolEvent(hub, reading)).recorded;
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
async function machineAccounts(hub, { fresh = false, onlyMachine = null } = {}) {
  const previous = cache.get(hub);
  if (!onlyMachine && !fresh && previous && Date.now() - previous.at < 15000) return previous.promise;
  const promise = (async () => {
    const names = onlyMachine ? [onlyMachine] : Object.keys(await hub.machines());
    const entries = await Promise.all(names.map(async (name) => {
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
        const harnesses = Object.fromEntries(Object.entries(PROVIDERS).map(([p, info]) => [p, { installed: Boolean(status[info.cli]?.installed), version: status[info.cli]?.version || null, recipe: status.recipes ? Boolean(status.recipes[p]) : null, managed: typeof status[info.cli]?.managed === 'boolean' ? status[info.cli].managed : null }]));
        return [name, { reachable: true, accounts, logins, problems, cliProblems, cliWarnings, harnesses, loginObservations, toolObservations, accountInventory, status }];
      } catch { return [name, { reachable: false, accounts: {}, problems: {}, cliProblems: {}, loginObservations: {}, toolObservations: {}, accountInventory: { complete: false, slots: [] } }]; }
    }));
    return Object.fromEntries(entries);
  })();
  if (!onlyMachine) cache.set(hub, { at: Date.now(), promise });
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
function machinePresence(m, accountId, cli) {
  if (!m || !m.reachable) return 'unknown';
  if (m.cliProblems?.[cli]) return { state: 'problem', text: m.cliProblems[cli] };
  if (m.accounts?.[accountId]) return m.cliWarnings?.[cli] ? { state: 'signed_in', warning: m.cliWarnings[cli] } : 'signed_in';
  if (m.problems?.[accountId]) return { state: 'problem', text: m.problems[accountId] };
  if (m.cliWarnings?.[cli]) return { state: 'signed_out', warning: m.cliWarnings[cli] };
  return 'signed_out';
}
async function summary(hub, includeMachines = true, now = Date.now()) {
  await reconcileAgyLegacy(hub);
  const [settings, data, machines, threads] = await Promise.all([settingsModule.load(hub), store(hub), includeMachines ? machineAccounts(hub) : {}, includeMachines ? require('./thread-work.js').snapshotsFor(hub, 'has_live_session') : []]);
  const providers = {};
  const placement = buildPlacementReadings(data);
  const nowMs = millis(now);
  const knownMachines = includeMachines ? await hub.machines() : {};
  const local = includeMachines ? await hub.state.resolveMachine(knownMachines, 'hub') : null;
  const localName = Object.entries(knownMachines).find(([, m]) => local && (m.name === local.name || (m.address === local.address && m.port === local.port)))?.[0] || 'hub';
  for (const [provider, info] of Object.entries(PROVIDERS)) {
    const accounts = settings.accounts.filter((a) => a.provider === provider).map((a) => ({ ...a, live_sessions: threads.reduce((n, t) => n + t.sessions.filter((s) => s.live && s.account === a.id).length, 0) }));
    const f = forecast(accounts, placement, now);
    const below_notify = belowCurrentThreshold(f, settings.notify_below);
    const ranked = rank(accounts, placement, machines, settings, localName, now, data.last_chosen);
    const manifest = connectors.byProvider(provider), cli = manifest.cli;
    providers[provider] = { ...(manifest.capabilities.spend && includeMachines ? { spend: await spend(hub) } : {}), label: manifest.usage?.splitQuotas ? 'Antigravity (Gemini)' : info.label, left: f.left, amber: f.amber, runs_out_at: f.runs_out_at, first_refill: f.first_refill, below_notify, all_paused: manifest.capabilities.spend ? accounts.every((a) => a.paused) : f.all_paused, accounts: ranked.map((a) => { const chosen = displayWeekly(data, a.id); const weekly = chosen ? (chosen.resets_at && Date.parse(chosen.resets_at) <= nowMs ? { used: 0, resets_at: null } : chosen) : null; return { ...a, machines: Object.fromEntries(Object.entries(machines).map(([name, m]) => [name, machinePresence(m, a.id, cli)])), reading: data.readings?.[a.id] || null, weekly }; }) };
  }
  const physical = settings.accounts.find((a) => a.provider === PHYSICAL_PROVIDER);
  const splitManifest = connectors.byProvider(PHYSICAL_PROVIDER);
  if (physical && splitManifest?.usage?.splitQuotas && THIRD_PARTY_KEY) {
    const storedEntries = Object.values(data.agy_third_party || {}).filter((e) => e.account === physical.id && (!includeMachines || Object.hasOwn(machines, e.machine)));
    const entries = [...storedEntries];
    for (const name of Object.keys(machines)) if (!entries.some((e) => e.machine === name)) entries.push({ account: physical.id, machine: name, state: 'unknown', at: null, windows: {}, history: [] });
    const machineCanonical = new Map(await Promise.all(threads.flatMap((t) => [t.machine, ...(t.sessions || []).map((s) => s.machine)]).filter(Boolean).map(async (name) => [name, await canonicalAgyMachine(hub, name, knownMachines)])));
    const accounts = entries.map((entry) => {
      const mState = machines[entry.machine];
      const current = mState?.status?.sign_in_generation;
      const splitSupported = Boolean(mState?.reachable && mState?.status?.split_quotas === 1 && typeof current === 'string' && current.length > 0);
      const stale = Boolean(entry.at && nowMs - Date.parse(entry.at) > 2 * agyUsage.INTERVAL);
      const state = !splitSupported || entry.sign_in_generation !== current
        ? 'unknown'
        : entry.state === 'invalid'
          ? 'invalid'
          : stale
            ? 'stale'
            : entry.state;
      const result = agyUsage.eligibility(entry, { generation: splitSupported ? current : null, leave: settings.leave, now: nowMs });
      const active = state === 'present';
      const prediction = active ? thirdPartyEntryForecast(entry, physical, result, nowMs) : { left: null, used: 0, pace: 0, runs_out_at: null, first_refill: null, amber: false, all_paused: Boolean(physical.paused) };
      const live_sessions = threads.reduce((n, t) => n + (t.sessions || []).filter((s) => {
        if (!s.live || s.account !== physical.id) return false;
        const pool = s.quota_pool || (s.model ? poolForModel(s.model) : null);
        const sessMachine = machineCanonical.get(s.machine || t.machine) || s.machine || t.machine;
        return pool === THIRD_PARTY_POOL && sessMachine === entry.machine;
      }).length, 0);
      return {
        ...physical,
        machine: entry.machine,
        state,
        reading: active ? result.reading : null,
        weekly: active ? result.reading?.week || null : null,
        forecast: prediction,
        below_notify: belowCurrentThreshold(prediction, settings.notify_below),
        eligible: result.eligible,
        reason: result.reason,
        blocked_until: result.blocked_until ?? null,
        ...(result.retry_at ? { retry_at: result.retry_at } : {}),
        live_sessions,
        machines: { [entry.machine]: machinePresence(mState, physical.id, splitManifest.cli) },
      };
    });
    providers[THIRD_PARTY_KEY] = { label: 'Antigravity (third party)', left: null, amber: false, runs_out_at: null, first_refill: null, below_notify: false, all_paused: physical.paused, accounts };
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
module.exports = { withPlacementSnapshot, canonicalAgyMachine, recordSplitProbe, thirdPartyEligibility, poolPlacement, poolForecast, leadReserveEligibility, recordPoolEvent, recordPoolLimit, reconcileAgyLegacy, clearCache, effective, hasRoom, forecast, belowMargin, reserveHold, record, recordProbe, recordRecoveryLimit, recoveryReading, recoveryPlacement, probeState, placementReadings, readings, lastChosen, recordChosen, machineAccounts, spend, rank, summary, alert, seen };

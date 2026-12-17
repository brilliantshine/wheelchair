'use strict';

const { randomUUID } = require('node:crypto');
const { appError } = require('./state.js');
const follow = require('./project-follow.js');
const delegation = require('./project-delegation.js');
const { containsCredential } = require('../pages/credential-guard.js');
const { special } = require('./assistant.js');
const projectLead = require('./project-lead.js');

const DAY = 86400000;
const fields = new Set(['title', 'instruction', 'days', 'date', 'time', 'zone', 'threads']);
const formatters = new Map();
function formatter(zone) {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  return formatters.get(zone);
}
function parts(ms, zone) {
  return Object.fromEntries(formatter(zone).formatToParts(new Date(ms)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
}
function localDate(ms, zone) { const p = parts(ms, zone); return `${p.year}-${p.month}-${p.day}`; }
function hubZone() { return Intl.DateTimeFormat().resolvedOptions().timeZone; }
function localLabel(iso, zone) {
  if (!iso) return null;
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\u202f/g, ' ');
}
// Resolve a wall minute by testing offsets around the date. For a gap, advance to the
// first representable wall minute; sorting candidates chooses the first repeated instant.
function instantFor(date, time, zone) {
  const base = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set();
  for (let h = -36; h <= 36; h += 6) {
    const sample = base + h * 3600000;
    const p = parts(sample, zone);
    offsets.add(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - sample);
  }
  for (let minute = 0; minute <= 180; minute++) {
    const wall = base + minute * 60000;
    const expected = new Date(wall).toISOString().slice(0, 16);
    const found = [...offsets].map(offset => wall - offset).filter(ms => {
      const p = parts(ms, zone);
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === expected;
    }).sort((a, b) => a - b);
    if (found.length) return found[0];
  }
  return null;
}
function nextAt(schedule, afterMs) {
  const start = Date.parse(`${schedule.date}T00:00:00Z`);
  if (!Number.isFinite(start)) return null;
  const today = Date.parse(`${localDate(afterMs, schedule.zone)}T00:00:00Z`);
  let day = schedule.days === null ? start : Math.max(start, today - DAY);
  for (let i = 0; i < (schedule.days === null ? 1 : 370); i++, day += DAY) {
    if (schedule.days && !schedule.days.includes(new Date(day).getUTCDay())) continue;
    const ms = instantFor(new Date(day).toISOString().slice(0, 10), schedule.time, schedule.zone);
    if (ms !== null && ms > afterMs) return new Date(ms).toISOString();
  }
  return null;
}
function getSchedule(dest, id) { return dest?._project_schedules?.[id] || null; }
function getRun(dest, id) { return dest?._project_schedule_runs?.[id] || null; }
function unsettledRun(dest) { return Object.values(dest?._project_schedule_runs || {}).find(r => r.state !== 'settled') || null; }
function dueSchedules(dest, nowMs) { return Object.values(dest?._project_schedules || {}).filter(s => s.status === 'active' && s.next_at && Date.parse(s.next_at) <= nowMs).sort((a, b) => a.next_at.localeCompare(b.next_at)); }
function hasDueWork(dest, nowMs) { return !unsettledRun(dest) && dueSchedules(dest, nowMs).length > 0; }
function reserveInPlace(dest, { submitId, session, nowMs }) {
  if (!hasDueWork(dest, nowMs)) return null;
  const schedule = dueSchedules(dest, nowMs)[0];
  let missed = 0, cursor = schedule.next_at;
  while (schedule.days && cursor) {
    const next = nextAt(schedule, Date.parse(cursor));
    if (!next || Date.parse(next) > nowMs) break;
    missed++; cursor = next;
  }
  const run = { run_id: randomUUID(), schedule_id: schedule.schedule_id, due_at: schedule.next_at,
    submit_id: submitId, session, state: 'sending', reserved_at: new Date(nowMs).toISOString(),
    sent_at: null, late: nowMs - Date.parse(schedule.next_at) >= 300000, missed,
    quiet: false, must_report: false, cancelled_at: null, title: schedule.title, zone: schedule.zone,
    instruction: schedule.instruction, threads: structuredClone(schedule.threads || []), outcome: null, settled_at: null };
  dest._project_schedule_runs ||= {}; dest._project_schedule_runs[run.run_id] = run;
  return run;
}
function moveOn(dest, run, nowIso) {
  const schedule = getSchedule(dest, run.schedule_id);
  if (schedule?.next_at === run.due_at) schedule.next_at = schedule.days ? nextAt(schedule, Date.parse(nowIso)) : null;
}
function acceptedInPlace(dest, runId, nowIso) {
  const run = getRun(dest, runId);
  if (!run || run.state !== 'sending') return false;
  run.state = 'running'; run.sent_at = nowIso;
  const schedule = getSchedule(dest, run.schedule_id);
  if (schedule) delete schedule._start_retry;
  moveOn(dest, run, nowIso); return true;
}
function unsentInPlace(dest, runId) {
  const run = getRun(dest, runId);
  if (!run || run.state !== 'sending') return false;
  delete dest._project_schedule_runs[runId]; return true;
}
function settleInPlace(dest, runId, outcome, nowIso) {
  const run = getRun(dest, runId);
  if (!run || run.state === 'settled') return false;
  if (outcome === 'unconfirmed') moveOn(dest, run, nowIso);
  run.state = 'settled'; run.outcome = run.cancelled_at && outcome !== 'unconfirmed' ? 'cancelled' : outcome; run.settled_at = nowIso;
  if (!run.quiet) require('./follow-through-publication.js').publishRunReplies(dest, run);
  const schedule = getSchedule(dest, run.schedule_id);
  if (schedule?.status === 'active' && schedule.next_at === null) {
    schedule.status = 'finished'; schedule.updated_at = nowIso;
  }
  pruneInPlace(dest, Date.parse(nowIso)); return true;
}
function runLines(dest, nowMs) {
  const lines = [];
  for (const run of Object.values(dest?._project_schedule_runs || {})) {
    const zone = run.zone || getSchedule(dest, run.schedule_id)?.zone || hubZone();
    const clock = iso => new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\u202f/g, ' ');
    const when = iso => localDate(Date.parse(iso), zone) === localDate(nowMs, zone)
      ? `Today at ${clock(iso)}` : localLabel(iso, zone);
    const base = { type: 'notice', kind: 'scheduled_run', schedule_id: run.schedule_id, title: run.title };
    if (run.outcome === 'unconfirmed') {
      lines.push({ ...base, id: `${run.run_id}:unconfirmed`, at: run.settled_at, detail: "couldn't confirm it ran; not repeated", alert: true });
      continue;
    }
    if (run.sent_at) {
      let detail = when(run.sent_at);
      if (run.late) detail += `, late (due ${localDate(Date.parse(run.due_at), zone) === localDate(Date.parse(run.sent_at), zone) ? clock(run.due_at) : localLabel(run.due_at, zone)})`;
      if (run.missed > 0) detail += `, ${run.missed} ${run.missed === 1 ? 'repeat' : 'repeats'} missed`;
      if (run.state === 'settled' && run.outcome === 'cancelled') detail += ', cancelled';
      else if (run.state === 'settled' && run.quiet) detail += ', nothing new';
      lines.push({ ...base, id: `${run.run_id}:sent`, at: run.sent_at, detail, zone, settled: run.state === 'settled' });
    }
    if (run.outcome === 'interrupted') lines.push({ ...base, id: `${run.run_id}:stopped`, at: run.settled_at, detail: 'stopped before it finished', alert: true });
  }
  return lines;
}
async function tick(hub) {
  const delivery = require('./project-follow-delivery.js');
  for (const thread of await require('./thread-work.js').snapshotsFor(hub, 'project_schedule')) {
    if (hasDueWork(thread, hub.now()) || unsettledRun(thread)) delivery.schedule(hub, thread.id);
    // Ended schedules go after 30 days even when nothing else in the project writes this record.
    if (Object.values(thread._project_schedules || {}).some(s => expired(s, hub.now()))) await hub.withThread(thread.id, async () => {
      const dest = await hub.thread(thread.id);
      if (pruneInPlace(dest, hub.now())) { follow.authorizeFollowWrite(dest); await hub.save(dest); }
    }).catch(error => console.error('project-schedule:', error.message));
  }
  await delivery.whenIdle(hub);
}
// A Stop is also kept on a run in progress, so removing the thread from the schedule cannot lift it.
const stopRows = (dest, threadId) => [...Object.values(dest?._project_schedules || {}).filter(s => s.status === 'active'), ...Object.values(dest?._project_schedule_runs || {}).filter(r => r.state !== 'settled')].flatMap(x => x.threads || []).filter(t => t.thread_id === threadId);
function markStoppedInPlace(dest, threadId, nowIso) {
  let changed = false;
  for (const t of stopRows(dest, threadId)) if (!t.stopped_at) { t.stopped_at = nowIso; changed = true; }
  return changed;
}
function clearStoppedInPlace(dest, threadId) {
  let changed = false;
  for (const t of stopRows(dest, threadId)) if (t.stopped_at) { t.stopped_at = null; changed = true; }
  for (const s of Object.values(dest?._project_schedules || {})) if (s.removed_stops?.[threadId]) { delete s.removed_stops[threadId]; changed = true; }
  return changed;
}
function cancelAllInPlace(dest, reason, nowIso) {
  let changed = false;
  for (const s of Object.values(dest?._project_schedules || {})) if (s.status === 'active') { s.status = 'cancelled'; s.end_reason = reason; s.next_at = null; s.updated_at = nowIso; s.revision = randomUUID(); changed = true; }
  return changed;
}
const expired = (s, nowMs) => s.status !== 'active' && Date.parse(s.updated_at) < nowMs - 30 * DAY;
function pruneInPlace(dest, nowMs) {
  let changed = false;
  const runs = dest._project_schedule_runs || {};
  const settled = Object.values(runs).filter(r => r.state === 'settled').sort((a, b) => String(b.settled_at || '').localeCompare(String(a.settled_at || '')));
  for (const r of settled.slice(100)) { delete runs[r.run_id]; changed = true; }
  for (const [id, s] of Object.entries(dest._project_schedules || {})) if (expired(s, nowMs)) { delete dest._project_schedules[id]; changed = true; }
  return changed;
}
async function handoffs(hub, dest, id) {
  return Promise.all(Object.values(dest._project_delegations || {}).filter(d => d.status === 'active' && d.schedule_id === id).map(async d => ({ delegation_id: d.delegation_id, thread_id: d.thread_id, title: (await hub.threadSnapshot(d.thread_id).catch(() => null))?.title || 'Untitled thread' })));
}
async function rowState(hub, dest, schedule) {
  const lead = [...(dest.sessions || [])].reverse().find(s => s.role === 'lead' && s.live);
  const startError = lead ? null : schedule._start_retry?.message || null;
  if (Object.values(dest._project_schedule_runs || {}).some(r => r.schedule_id === schedule.schedule_id && r.state !== 'settled')) return { state: 'running', waiting: null, start_error: startError };
  if (!schedule.next_at || Date.parse(schedule.next_at) > hub.now()) return { state: 'scheduled', waiting: null, start_error: null };
  let waiting;
  if (!await projectLead.isOn(hub)) waiting = 'Project leads are off.';
  else if (await projectLead.guard(hub, dest, { save: false }).then(() => false, () => true)) waiting = 'This project lead is no longer available.';
  else if (dest.stop_pending) waiting = 'Waiting for the project lead to stop.';
  else if (require('./project-follow-recovery.js').hasActiveRecovery(hub, dest)) waiting = 'Waiting for project lead recovery.';
  else if (require('./project-follow-recovery.js').hasUncertainFollowUpdate(dest)) waiting = 'Waiting for an unclear update to be resolved.';
  else {
    if (!lead || ['pending', 'starting', 'waiting'].includes(lead.status)) waiting = startError ? 'Waiting to retry starting the project lead.' : 'Waiting for the project lead to start.';
    else if (!(Number(lead.follow_update_protocol) >= 2)) waiting = 'Restart the project lead to run scheduled work.';
    else if (dest._follow_update_delivery?.paused?.reason === 'incompatible_machine' || (dest._follow_update_delivery?.machine_protocol != null && Number(dest._follow_update_delivery.machine_protocol) < 2)) waiting = 'Update the machine to run scheduled work.';
    else if ((lead.queue || dest.queues?.[lead.name] || []).length) waiting = 'Waiting for queued messages.';
    else if (lead.limited_until && Date.parse(lead.limited_until) > hub.now()) waiting = 'Waiting for the usage limit to lift.';
    else if (lead.prompt_hold || lead.permission_open || lead.needs_open) waiting = 'Waiting for the open prompt.';
    else if (!lead.turn_ended || lead._follow_update_turn?.state === 'active') waiting = 'Waiting for the project lead to finish.';
    else waiting = 'Waiting to run.';
  }
  return { state: 'waiting', waiting, start_error: startError };
}

async function row(hub, dest, s) {
  const out = {};
  for (const k of ['schedule_id', 'revision', 'status', 'title', 'instruction', 'days', 'date', 'time', 'zone', 'next_at', 'created_at', 'updated_at']) out[k] = s[k];
  out.next_local = localLabel(s.next_at, s.zone);
  out.threads = await Promise.all((s.threads || []).map(async t => ({ ...t, title: (await hub.threadSnapshot(t.thread_id).catch(() => null))?.title || 'Untitled thread' })));
  out.handoffs = await handoffs(hub, dest, s.schedule_id);
  return Object.assign(out, await rowState(hub, dest, s));
}
async function list(hub, destId) {
  const dest = await hub.thread(destId);
  return { zone: hubZone(), schedules: await Promise.all(Object.values(dest._project_schedules || {}).filter(s => s.status === 'active').map(s => row(hub, dest, s))) };
}
function dateValid(date) { return typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date; }
async function validate(hub, dest, values, old, checkThreads = true) {
  if (typeof values.title !== 'string' || !values.title.trim() || values.title.length > 80 || /[\r\n]/.test(values.title)) throw appError(400, 'invalid title');
  if (typeof values.instruction !== 'string' || !values.instruction.trim() || values.instruction.length > 2000) throw appError(400, 'invalid instruction');
  if (containsCredential(JSON.stringify(values))) throw appError(400, 'credential text is not allowed');
  if (values.days !== null && (!Array.isArray(values.days) || !values.days.length || values.days.some(d => !Number.isInteger(d) || d < 0 || d > 6) || new Set(values.days).size !== values.days.length)) throw appError(400, 'invalid days');
  if (!dateValid(values.date) || typeof values.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.time)) throw appError(400, 'invalid date or time');
  try { formatter(values.zone); } catch { throw appError(400, 'invalid time zone'); }
  if (!Array.isArray(values.threads) || values.threads.length > 5) throw appError(400, 'invalid threads');
  if (values.days) values.days = [...values.days].sort((a, b) => a - b);
  if (!checkThreads) return;
  const seen = new Set();
  const registry = await hub.machines();
  const key = await projectLead.identity(hub, registry, dest.machine, dest.project);
  values.threads = await Promise.all(values.threads.map(async t => {
    if (!t || typeof t !== 'object' || Object.keys(t).some(k => !['thread_id', 'target_finish', 'target_finish_label', 'boundary_note'].includes(k)) || typeof t.thread_id !== 'string' || seen.has(t.thread_id)) throw appError(400, 'invalid thread');
    seen.add(t.thread_id);
    const source = await hub.thread(t.thread_id).catch(() => null);
    if (!source || special(source) || source.archived || source.handed_off || !key || await projectLead.identity(hub, registry, source.machine, source.project) !== key) throw appError(400, 'invalid thread');
    return { thread_id: t.thread_id, ...delegation.normalizeTarget(t), stopped_at: old?.threads?.find(x => x.thread_id === t.thread_id)?.stopped_at || old?.removed_stops?.[t.thread_id] || null };
  }));
}
function checkKeys(input, allowed) { if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !allowed.has(k))) throw appError(400, 'unknown input field'); }
async function create(hub, destId, input, { authorize } = {}) {
  checkKeys(input, fields);
  let result;
  await hub.withThread(destId, async () => {
    const dest = await hub.thread(destId); await authorize?.(dest);
    if (Object.values(dest._project_schedules || {}).filter(s => s.status === 'active').length >= 20) throw appError(400, 'too many active schedules');
    const now = hub.now(), zone = input.zone ?? hubZone();
    let date; try { date = input.date ?? localDate(now, zone); } catch { throw appError(400, 'invalid time zone'); }
    const values = { title: input.title, instruction: input.instruction, days: input.days ?? null, date, time: input.time, zone, threads: input.threads ?? [] };
    await validate(hub, dest, values, null);
    const next = nextAt(values, now); if (!next) throw appError(400, 'time must be in the future');
    const iso = new Date(now).toISOString(), id = randomUUID();
    const s = { schedule_id: id, revision: randomUUID(), status: 'active', end_reason: null, ...values, next_at: next, created_at: iso, updated_at: iso };
    dest._project_schedules ||= {}; dest._project_schedules[id] = s; pruneInPlace(dest, now); follow.authorizeFollowWrite(dest); await hub.save(dest);
    result = { ok: true, schedule: await row(hub, dest, s) };
  }); return result;
}
async function change(hub, destId, id, input, { authorize } = {}) {
  checkKeys(input, new Set([...fields, 'revision', 'resume']));
  let result;
  await hub.withThread(destId, async () => {
    const dest = await hub.thread(destId); await authorize?.(dest); const s = getSchedule(dest, id);
    if (!s || s.status !== 'active') throw appError(404, 'schedule not found');
    if (!input.revision || input.revision !== s.revision) throw Object.assign(appError(409, 'schedule changed'), { schedule: await row(hub, dest, s) });
    if (input.resume !== undefined && (!Array.isArray(input.resume) || input.resume.some(x => typeof x !== 'string'))) throw appError(400, 'invalid resume');
    const values = Object.fromEntries([...fields].map(k => [k, input[k] === undefined ? s[k] : input[k]]));
    if (input.days === null && s.days !== null && input.date === undefined && s.next_at) values.date = localDate(Date.parse(s.next_at), s.zone);
    if (!Array.isArray(values.threads)) throw appError(400, 'invalid threads');
    if (input.threads === undefined) values.threads = values.threads.map(t => ({ ...t }));
    await validate(hub, dest, values, s, input.threads !== undefined);
    const run = unsettledRun(dest);
    for (const t of [...values.threads, ...(run?.schedule_id === id ? run.threads || [] : [])]) if (input.resume?.includes(t.thread_id)) t.stopped_at = null;
    const timeChanged = ['days', 'date', 'time', 'zone'].some(k => JSON.stringify(values[k]) !== JSON.stringify(k === 'days' && s[k] ? [...s[k]].sort((a, b) => a - b) : s[k]));
    const now = hub.now(), next = timeChanged ? nextAt(values, now) : s.next_at;
    if (timeChanged && !next) throw appError(400, 'time must be in the future');
    const oldHandoffs = await handoffs(hub, dest, id);
    const changedHandoffs = oldHandoffs.filter(h => {
      const d = Object.values(dest._project_delegations || {}).find(x => x.delegation_id === h.delegation_id);
      const t = values.threads.find(x => x.thread_id === h.thread_id);
      return !t || ['target_finish', 'target_finish_label', 'boundary_note'].some(k => (d[k] ?? null) !== (t[k] ?? null));
    });
    // A stopped thread taken out keeps its Stop here, in case it is put back without Collin's agreement.
    const removed = { ...s.removed_stops };
    for (const t of s.threads || []) if (t.stopped_at) removed[t.thread_id] = t.stopped_at;
    for (const key of [...values.threads.map(t => t.thread_id), ...(input.resume || [])]) delete removed[key];
    Object.assign(s, values, { removed_stops: removed, next_at: next, revision: randomUUID(), updated_at: new Date(now).toISOString() });
    follow.authorizeFollowWrite(dest); await hub.save(dest); result = { ok: true, schedule: await row(hub, dest, s), handoffs: changedHandoffs };
  }); return result;
}
async function cancel(hub, destId, id, { handoffs: ids = [], authorize } = {}) {
  let result;
  await hub.withThread(destId, async () => {
    const dest = await hub.thread(destId); await authorize?.(dest); const s = getSchedule(dest, id);
    if (!s) throw appError(404, 'schedule not found');
    if (s.status === 'cancelled') { result = { ok: true, already_cancelled: true, stopped_handoffs: [] }; return; }
    const active = await handoffs(hub, dest, id);
    if (!Array.isArray(ids) || active.some(d => !ids.includes(d.delegation_id))) throw Object.assign(appError(409, 'handoffs changed'), { handoffs: active });
    const now = new Date(hub.now()).toISOString();
    for (const d of Object.values(dest._project_delegations || {})) if (d.schedule_id === id) delegation.stopScheduleInPlace(dest, d, now);
    for (const run of Object.values(dest._project_schedule_runs || {})) if (run.schedule_id === id && run.state !== 'settled') run.cancelled_at = now;
    Object.assign(s, { status: 'cancelled', end_reason: 'user_cancelled', next_at: null, updated_at: now, revision: randomUUID() });
    follow.authorizeFollowWrite(dest); await hub.save(dest); result = { ok: true, already_cancelled: false, stopped_handoffs: active };
  }); return result;
}
module.exports = { hubZone, nextAt, localLabel, create, change, cancel, list, rowState, markStoppedInPlace, clearStoppedInPlace, cancelAllInPlace, pruneInPlace, getSchedule, getRun, unsettledRun, dueSchedules, hasDueWork, reserveInPlace, acceptedInPlace, unsentInPlace, settleInPlace, runLines, tick };

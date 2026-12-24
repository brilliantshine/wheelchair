'use strict';

const settings = require('./settings.js');

function sessionBusy(s) {
  const held = Boolean(s.switching || s.permission_open || s.needs_open || (s.limited_until && Date.parse(s.limited_until) > Date.now()));
  return Boolean(s.live === true && s.status !== 'waiting' && (!s.ready || s.status === 'starting' || !s.turn_ended || (Array.isArray(s.queue) && s.queue.length && !held) || (Array.isArray(s.steps) && s.steps.some(step => !step.ended_at)) || (Array.isArray(s.turns) && s.turns.some(turn => !turn.ended_at))));
}
function asideBusy(aside) { return Boolean(aside.turn || (aside.status === 'open' && Array.isArray(aside.pending) && aside.pending.length && !aside.failed)); }

async function activeTurns(hub) {
  let count = 0;
  const threads = [];
  // Only threads that might hold a turn; listed newest-updated first, as the full scan was.
  const candidates = (await require('./thread-work.js').snapshotsFor(hub, 'maybe_active'))
    .sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)));
  for (const thread of candidates) {
    if (thread.archived) continue;
    let active = 0;
    for (const s of thread.sessions || []) if (sessionBusy(s)) active++;
    for (const aside of thread.asides || []) if (asideBusy(aside)) active++;
    if (active) { count += active; threads.push({ id: thread.id, title: thread.title }); }
  }
  return { busy: count > 0, count, threads };
}

const bump = hub => hub.bumpSettingsRevision('updates');
function pending(hub, value, reason = null) {
  if (Boolean(hub.pending_auto_update) !== value || (hub.deferred_reason || null) !== reason) {
    hub.pending_auto_update = value; hub.deferred_reason = reason; bump(hub);
  }
}
const machine = (hub, suffix, method, body, timeout) => hub.client.passThrough('hub', `/v1/update/${suffix}`, method, body, timeout);
const checkMachine = (hub, channel) => machine(hub, 'check', 'POST', { channel, hub_boot_sha: hub.codeVersion }, 60_000);
const applyMachine = (hub, channel, check) => machine(hub, 'apply', 'POST', { channel, expected_target: check.target_sha, target_label: check.target_label, target_tag: check.target_tag || null }, 15_000);

async function status(hub) {
  const pref = (await settings.load(hub)).auto_update;
  const busy = await activeTurns(hub);
  let data;
  try {
    const result = await machine(hub, 'status', 'GET', undefined, 10_000);
    if (result.status < 200 || result.status >= 300 || !result.body || typeof result.body !== 'object') throw new Error('status failed');
    data = result.body;
    const stamp = [data.updated_at, data.failed_at, data.last_checked_at].join('|');
    if (hub.updateStateTimestamp !== undefined && hub.updateStateTimestamp !== stamp) bump(hub);
    hub.updateStateTimestamp = stamp;
  } catch {
    data = { state: 'error', error_phase: 'status', machine_unreachable: true, error: 'Hub machine service is unreachable' };
  }
  const result = {
    enabled: pref.enabled, channel: pref.channel, serving: data.serving ?? null,
    current_sha: hub.codeVersion, current_label: data.current_label ?? null,
    state: data.state || 'idle', error_phase: data.error_phase ?? null, machine_unreachable: Boolean(data.machine_unreachable),
    update_available: Boolean(data.update_available), ahead_of_release: Boolean(data.ahead_of_release),
    target_sha: data.target_sha ?? null, target_label: data.target_label ?? null,
    last_failed_sha: data.last_failed_sha ?? null, last_failed_error: data.last_failed_error ?? null,
    last_attempted_sha: data.last_attempted_sha ?? null, last_checked_at: data.last_checked_at ?? null,
    updated_at: data.updated_at ?? null, pending_auto_update: Boolean(hub.pending_auto_update), deferred_reason: hub.deferred_reason || null,
    note: data.note ?? null, error: data.error ?? null, busy, updates_revision: hub.settingsRevisions().updates,
  };
  if (data.state === 'succeeded' && data.to_sha) {
    if (data.to_sha === hub.codeVersion && data.to_sha === data.boot_sha) result.state = 'up_to_date';
    else { result.state = 'error'; result.error_phase = 'run'; result.error = 'Update installed files, but wheelchair did not restart onto the new version. Restart wheelchair manually or check auto-update.log.'; result.update_available = true; }
  }
  if (data.channel && data.channel !== pref.channel && (['up_to_date', 'update_available', 'ahead_of_release'].includes(data.state) || (data.state === 'error' && data.error_phase === 'check'))) {
    Object.assign(result, { state: 'idle', update_available: false, ahead_of_release: false, target_sha: null, target_label: null, note: null });
    if (data.error_phase !== 'run') { result.error = null; result.error_phase = null; }
  }
  return result;
}

async function check(hub) {
  const pref = (await settings.load(hub)).auto_update;
  try {
    const result = await checkMachine(hub, pref.channel); bump(hub);
    if (result.status === 409) return result;
    if (result.status < 200 || result.status >= 300) return result;
    return { status: 200, body: await status(hub) };
  } catch { bump(hub); return { status: 200, body: await status(hub) }; }
}
async function run(hub, force = false) {
  const before = (await settings.load(hub)).auto_update;
  let checked;
  try { checked = await checkMachine(hub, before.channel); } catch { bump(hub); return { status: 200, body: await status(hub) }; }
  bump(hub);
  if (checked.status === 409 || checked.status < 200 || checked.status >= 300) return checked;
  const data = checked.body;
  if ((data.state === 'error' && data.error_phase === 'check') || !data.update_available) return { status: 200, body: await status(hub) };
  const after = (await settings.load(hub)).auto_update;
  if (after.channel !== before.channel) return { status: 409, body: { error: 'channel_changed', message: 'Update channel changed while checking. Press Update now again.' } };
  const busy = await activeTurns(hub);
  if (busy.busy && !force) return { status: 409, body: { error: 'active_turns', message: 'An agent is currently mid-turn. Confirm to update anyway.', count: busy.count, threads: busy.threads } };
  let applied;
  try { applied = await applyMachine(hub, after.channel, data); } catch { bump(hub); return { status: 200, body: await status(hub) }; }
  bump(hub);
  if (applied.status !== 202) return applied;
  pending(hub, false);
  return { status: 202, body: await status(hub) };
}
async function periodicTick(hub) {
  const before = (await settings.load(hub)).auto_update;
  if (!before.enabled) { pending(hub, false); return; }
  let result;
  try { result = await checkMachine(hub, before.channel); } catch { bump(hub); return; }
  bump(hub);
  if (result.status < 200 || result.status >= 300) return;
  const after = (await settings.load(hub)).auto_update;
  if (!after.enabled || after.channel !== before.channel) { pending(hub, false); return; }
  const data = result.body;
  if (!data.update_available || !data.serving || (data.target_sha && data.last_attempted_sha === data.target_sha)) { pending(hub, false); return; }
  if ((await activeTurns(hub)).busy) { pending(hub, true, 'Waiting for active turns to finish'); return; }
  pending(hub, false);
  try { await applyMachine(hub, after.channel, data); } catch { /* The next check reports machine status. */ }
  bump(hub);
}
async function flushPending(hub) { if (hub.pending_auto_update && !(await activeTurns(hub)).busy) await periodicTick(hub); }
module.exports = { sessionBusy, asideBusy, activeTurns, status, check, run, periodicTick, flushPending, pending };

'use strict';
// Internal agents: provider-native children (Claude/Codex/Kimi subagents) observed under a
// managed session. They are visible-only: no terminal, no managed session, no actions.
// Stored on the owning session as `internal_agents` (stripped by publicSession), projected
// into the Agents tree as opaque `kind: 'internal'` nodes.
const crypto = require('node:crypto');

const WORKING_LIMIT = 50;
const IDLE_LIMIT = 30; // finished and unknown entries share this bound
const STATES = ['working', 'finished', 'unknown'];

function text(value, max) {
  return typeof value === 'string' && value.length && value.length <= max && !/[\u0000-\u001f]/.test(value) ? value : null;
}
function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
function label(value) {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60);
  return clean || null;
}

// Returns the cleaned payload, or null when it must be ignored.
function validate(payload) {
  const state = payload?.payload;
  if (!state || typeof state !== 'object') return null;
  const at = isoTime(state.at);
  if (!at) return null;
  if (state.state === 'untracked') {
    if (state.child_id !== undefined && state.child_id !== null && !text(state.child_id, 200)) return null;
    return { state: 'untracked', at, child_id: state.child_id ?? null };
  }
  if (!STATES.includes(state.state)) return null;
  const id = text(state.child_id, 200);
  if (!id) return null;
  if (state.run_id !== undefined && state.run_id !== null && !text(state.run_id, 200)) return null;
  return { state: state.state, at, child_id: id, run_id: state.run_id ?? null, label: label(state.label) };
}

function keyFor(session, id) {
  return 'ia_' + crypto.createHash('sha256').update(`${session.name}\u0000${id}`).digest('hex').slice(0, 20);
}

function trim(session, list) {
  const newest = (a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key);
  const working = entry => statusOf(session, entry) === 'working';
  const keep = [...list.filter(working).sort(newest).slice(0, WORKING_LIMIT), ...list.filter(e => !working(e)).sort(newest).slice(0, IDLE_LIMIT)];
  const kept = new Set(keep);
  return list.filter(e => kept.has(e));
}

// Apply one validated event. Returns true when the record changed.
function apply(session, event, { confirmedLoss = false } = {}) {
  const list = session.internal_agents ||= [];
  if (event.state === 'untracked') {
    let changed = false;
    for (const entry of list) {
      if (event.child_id && entry.id !== event.child_id) continue;
      if (entry.state !== 'working' || entry.untracked_at || (!confirmedLoss && event.at < entry.at)) continue;
      entry.untracked_at = event.at; changed = true;
    }
    if (changed || (confirmedLoss && session.live === false && list.length > IDLE_LIMIT)) {
      session.internal_agents = trim(session, list);
      return true;
    }
    return changed;
  }
  const entry = list.find(e => e.id === event.child_id);
  if (!entry && event.state === 'finished' && !event.run_id) {
    const pending = session.internal_agent_pending ||= [];
    const prior = pending.find(e => e.child_id === event.child_id);
    if (!prior || event.at > prior.at) {
      session.internal_agent_pending = [...pending.filter(e => e.child_id !== event.child_id), event].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
      return true;
    }
    return false;
  }
  if (!entry) {
    let latest = event;
    if (event.state === 'working' && !event.run_id) {
      const pending = session.internal_agent_pending || [];
      const stop = pending.find(item => item.child_id === event.child_id);
      if (stop) {
        session.internal_agent_pending = pending.filter(item => item !== stop);
        if (stop.at >= event.at) latest = stop;
      }
    }
    const label = latest.label || event.label;
    list.push({
      id: event.child_id, key: keyFor(session, event.child_id), started_at: event.at,
      at: latest.at, state: latest.state, ...(label ? { label } : {}),
      ...(event.run_id ? { run_id: event.run_id } : {}),
    });
    session.internal_agents = trim(session, list);
    return true;
  }
  const differentRun = Boolean(event.run_id && entry.run_id && event.run_id !== entry.run_id);
  const originalAt = entry.at;
  // Existence evidence can refresh an unknown child without overwriting a tracked run.
  if (event.state === 'unknown') {
    if (entry.state !== 'unknown' || event.at < entry.at) return false;
    if (event.at === entry.at && (!event.label || event.label === entry.label)) return false;
    entry.at = event.at;
    if (event.label) entry.label = event.label;
    if (event.run_id) entry.run_id = event.run_id;
    session.internal_agents = trim(session, list);
    return true;
  }
  let changed = false;
  const settle = () => {
    entry.state = event.state; entry.at = event.at;
    if (event.run_id) entry.run_id = event.run_id;
    delete entry.untracked_at;
  };
  if (differentRun) {
    // A later run replaces the record; an older run's evidence is stale.
    if (event.at > entry.at) { settle(); changed = true; }
  } else if (entry.state === 'unknown') {
    settle();
    if (originalAt > entry.at) entry.at = originalAt;
    changed = true;
  }
  else if (event.state === 'finished') {
    if (entry.state === 'working') {
      // Same run: a terminal beats a start at the same time. Without a run id, an earlier
      // terminal belongs to an earlier run and cannot end this one.
      if (event.run_id && entry.run_id ? true : event.at >= entry.at) { const latest = entry.at; settle(); if (latest > entry.at) entry.at = latest; changed = true; }
    } else if (event.at > entry.at) { entry.at = event.at; changed = true; }
  } else if (entry.state === 'finished') {
    // A start is a new run only when it is later than the recorded terminal.
    if (event.at > entry.at && !(event.run_id && entry.run_id && event.run_id === entry.run_id)) { settle(); changed = true; }
  } else if (event.at > entry.at) { entry.at = event.at; if (event.run_id) entry.run_id = event.run_id; changed = true; }
  if (changed && event.at >= originalAt && event.label && entry.label !== event.label) entry.label = event.label;
  if (changed) session.internal_agents = trim(session, list);
  return changed;
}

// Machine event entry point. Invalid payloads are a successful no-op.
function ingest(session, payload) {
  const event = validate(payload);
  if (!event) return false;
  return apply(session, event);
}

// A tokenless session recovered from tmux cannot be followed: its working children lose tracking.
function markRecovered(session, now = new Date().toISOString()) {
  return apply(session, { state: 'untracked', at: now, child_id: null }, { confirmedLoss: true });
}

function statusOf(session, entry) {
  if (entry.state === 'working' && (entry.untracked_at || !session.live)) return 'unknown';
  return entry.state;
}

function nodes(session) {
  return (session.internal_agents || []).map(entry => ({ kind: 'internal', key: entry.key, title: entry.label || 'Subagent', status: statusOf(session, entry), started_at: entry.started_at, children: [] }));
}

module.exports = { ingest, apply, validate, markRecovered, nodes, statusOf, WORKING_LIMIT, IDLE_LIMIT };

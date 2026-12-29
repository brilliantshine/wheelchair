'use strict';
// Begin and end a turn, and record its steps and thinking
module.exports = { beginTurn, endTurn, noteVisibility, activityEvent };
const leadInput = require('../lead-input.js');

const KINDS = ['files', 'shell', 'helpers', 'web', 'starter', 'thinking'];
function counts(s) { s.step_counts ||= {}; for (const k of KINDS) s.step_counts[k] ||= 0; }
function running(s) { return (s.steps || []).filter(step => !step.ended_at); }
function trimSteps(s) {
  s.steps.sort((a, b) => a.started_at.localeCompare(b.started_at));
  // Hidden steps have their own allowance, so they never push public ones out.
  const finished = s.steps.filter(step => step.ended_at);
  const drop = new Set([false, true].flatMap(hidden => finished.filter(step => Boolean(step.internal) === hidden).slice(0, -30)));
  s.steps = s.steps.filter(step => !drop.has(step));
}
function thinkingSince(s) {
  const start = s.turn_started_at;
  if (!start) return null;
  return (s.steps || []).filter(step => step.ended_at && step.ended_at >= start).map(step => step.ended_at).sort().pop() || start;
}
function countThinking(s, at) {
  if (s.live && s.turn_started_at && !s.turn_ended && !running(s).length && Date.parse(at) - Date.parse(thinkingSince(s)) >= 5000) { counts(s); s.step_counts.thinking++; }
}
function beginTurn(s, at) {
  s.turns ||= [];
  if (!s.turns.some(t => t.started_at === at)) {
    const last = s.turns.at(-1);
    if (last && !last.ended_at && last.started_at < at) last.ended_at = at;
    s.turns.push({ started_at: at, ended_at: null });
  }
  s.turns = s.turns.slice(-20);
}
function closeSteps(s, at) {
  for (const step of running(s)) if (step.started_at <= at) Object.assign(step, { ended_at: at, failed: null, clean: false });
  if (s.steps) trimSteps(s);
}
// When a lead's turn was private, so a step relayed after it is still attributed to it.
function closePrivateSpan(s, at) {
  const span = s.private_spans?.at(-1);
  if (span && !span.to) span.to = at;
}
function noteVisibility(s, submittedAt) {
  if (s.turn_visibility !== 'private') return closePrivateSpan(s, submittedAt);
  const span = s.private_spans?.at(-1);
  if (!span || span.to) s.private_spans = [...(s.private_spans || []), { from: submittedAt }].slice(-20);
  if (s.turn_ended) closePrivateSpan(s, new Date().toISOString());
}
function privateStep(s, step) {
  if (s.role !== 'lead') return false;
  if (s.turn_visibility === 'private' && !s.turn_ended) return true;
  if (s._follow_update_turn?.state === 'active') return true;
  // Private submissions can produce activity before their receipt makes it back.
  if (s.queue?.some((entry) => {
    const receipt = entry._lead_input;
    const isPrivateSource = entry.source === 'follow_update' || ['input', 'private'].includes(receipt?.follow_show);
    return isPrivateSource && receipt?.state !== 'no_effect'
      && leadInput.hasUnresolvedEntryReceipt(entry) && (!receipt.dispatched_at || step.started_at >= receipt.dispatched_at);
  })) return true;
  return Boolean(s.private_spans?.some(span => step.started_at >= span.from && (!span.to || step.started_at <= span.to)));
}
function endTurn(s, at) {
  delete s._working_after_finish;
  closePrivateSpan(s, at);
  countThinking(s, at);
  if (s.turn_started_at) {
    beginTurn(s, s.turn_started_at);
    const turn = s.turns.find(t => t.started_at === s.turn_started_at);
    if (turn && !turn.ended_at) turn.ended_at = at;
  }
  closeSteps(s, at);
}
async function activityEvent(hub, thread, s, payload) {
  if (s.live !== false && !require('../live-restart.js').isEndedRestartIdentity(thread, s.name)) {
    s.launch_confirmed = true;
  }
  if (payload.type === 'context') {
    if (payload.context && (!s.context || Date.parse(payload.context.at) > Date.parse(s.context.at))) s.context = payload.context;
    return;
  }
  const now = new Date().toISOString();
  s.steps ||= []; s.pending_ends ||= {};
  for (const [id, end] of Object.entries(s.pending_ends)) if (Date.now() - Date.parse(end.received_at) >= 600000) delete s.pending_ends[id];
  const incoming = payload.step;
  if (!incoming?.id) return;
  let step = s.steps.find(x => x.id === incoming.id);
  if (payload.phase === 'start' && !step) {
    countThinking(s, incoming.started_at);
    step = { ...incoming, ...(incoming.internal || privateStep(s, incoming) || require('../follow-through-publication.js').privateResultStep(thread, incoming) ? { internal: true } : {}) };
    counts(s); if (!step.internal && KINDS.includes(step.kind) && step.kind !== 'thinking') s.step_counts[step.kind]++;
    const pending = s.pending_ends[step.id];
    if (pending) { Object.assign(step, pending.step); delete s.pending_ends[step.id]; }
    else {
      const turns = s.turns || [];
      const turn = turns.find(t => t.started_at <= step.started_at && (!t.ended_at || step.started_at <= t.ended_at));
      let end = turn?.ended_at;
      if (turns.length && step.started_at < turns[0].started_at) end = step.started_at;
      if ((!s.live || s.ended_at) && s.ended_at && (!end || s.ended_at < end)) end = s.ended_at;
      if ((!s.live || s.ended_at) && !end) end = s.ended_at || now;
      if (end) Object.assign(step, { ended_at: end, failed: null, clean: false });
    }
    s.steps.push(step);
    const active = running(s).sort((a, b) => a.started_at.localeCompare(b.started_at));
    for (const excess of active.slice(0, Math.max(0, active.length - 50))) Object.assign(excess, { ended_at: now, failed: null, clean: false });
    trimSteps(s);
  } else if (payload.phase === 'end') {
    if (!step) {
      if (!s.pending_ends[incoming.id]) s.pending_ends[incoming.id] = { step: incoming, received_at: now };
      const ids = Object.keys(s.pending_ends).sort((a, b) => s.pending_ends[a].received_at.localeCompare(s.pending_ends[b].received_at));
      for (const id of ids.slice(0, Math.max(0, ids.length - 50))) delete s.pending_ends[id];
    } else if (!step.ended_at || (step.clean === false && incoming.clean === true)) {
      Object.assign(step, incoming);
      trimSteps(s);
    }
  }
}

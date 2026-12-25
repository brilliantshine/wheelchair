'use strict';
const workRounds = require('./rounds.js');

// All inputs are trusted hub/adapter data. Call under the thread lock and save the
// thread before provisioning or acknowledging a mutation.
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { isAuthenticatedOmission, eligibleRoundSlots } = require('./comparison-fallback');

function refuse(message) { const error = new Error(message); error.status = 409; throw error; }
function required(value, label) { if (typeof value !== 'string' || !value) refuse(`${label} is required`); return value; }
function revision(value) {
  const sha = v => typeof v === 'string' && /^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(v);
  if (sha(value)) return value;
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length && Object.entries(value).every(([k, v]) => k && sha(v))) return structuredClone(value);
  refuse('trusted full revision is required');
}
function build(value) {
  if (!value || value.mode !== 'comparison') refuse('comparison build required');
  return { run_id: required(value.run_id, 'build run'), approval_id: required(value.approval_id, 'approval'), mode: value.mode };
}
function authorize(thread, caller) {
  if (!workRounds.currentSessions(thread).includes(caller) || caller.role !== 'sub-lead' || !caller.live || caller.planning || caller.post_verify_card || thread.archived || thread.frozen) refuse('active build sub-lead required');
  const identity = build(thread.comparison_build);
  if (!thread.local_run_id || caller.local_run_id !== thread.local_run_id || identity.run_id !== thread.local_run_id || !isDeepStrictEqual(build(caller.comparison_build), identity)) refuse('stale build binding');
  return identity;
}
function lookup(thread, caller, id) {
  const identity = authorize(thread, caller);
  const round = (thread.comparison_rounds || []).find(r => r.id === id);
  if (!round || round.starter !== caller.name || round.starter_attempt !== caller.attempt_id || round.local_run_id !== thread.local_run_id || !isDeepStrictEqual(round.build, identity)) refuse('round is not authorized');
  return round;
}
function open(thread, caller, input) {
  const identity = authorize(thread, caller);
  const attempt = required(input.attempt, 'open attempt');
  if (!Number.isSafeInteger(input.pass) || input.pass < 1 || !Number.isSafeInteger(input.slots) || input.slots < 1) refuse('positive pass and slots required');
  const checked = revision(input.revision);
  const rounds = thread.comparison_rounds || [];
  const existing = rounds.find(r => r.starter === caller.name && r.open_attempt === attempt);
  const binding = { build: identity, local_run_id: thread.local_run_id, pass: input.pass, revision: checked, slot_count: input.slots };
  if (existing) {
    if (!isDeepStrictEqual(binding, { build: existing.build, local_run_id: existing.local_run_id, pass: existing.pass, revision: existing.revision, slot_count: existing.slots.length })) refuse('open attempt conflicts');
    return structuredClone(existing);
  }
  const round = { id: crypto.randomUUID(), open_attempt: attempt, starter: caller.name, starter_attempt: required(caller.attempt_id, 'starter attempt'), ...binding, slots: Array.from({ length: input.slots }, (_, i) => ({ slot: i + 1, children: [] })), sealed: false };
  delete round.slot_count;
  (thread.comparison_rounds ||= []).push(round);
  return structuredClone(round);
}
function bind(thread, caller, input) {
  const round = lookup(thread, caller, input.round_id);
  const slot = round.slots.find(s => s.slot === input.slot);
  if (!slot) refuse('unknown slot');
  if (slot.omission) refuse('slot is omitted');
  const child = { name: required(input.name, 'session name'), attempt_id: required(input.attempt_id, 'attempt'), started_by: caller.name, machine: required(input.machine, 'machine'), revision: revision(input.revision) };
  if (!isDeepStrictEqual(child.revision, round.revision)) refuse('revision differs from round');
  if (input.replaces !== undefined) child.replaces = required(input.replaces, 'replacement target');
  const all = (thread.comparison_rounds || []).flatMap(r => r.slots.flatMap(s => s.children));
  const priorAttempt = all.find(c => c.attempt_id === child.attempt_id || c.name === child.name);
  if (priorAttempt) {
    if (slot.children.includes(priorAttempt) && isDeepStrictEqual(priorAttempt, child)) return structuredClone(priorAttempt);
    refuse('child identity conflicts');
  }
  if (round.sealed) refuse('round is sealed');
  const current = slot.children.at(-1);
  if (current) {
    // The adapter supplies the authoritative outcome of the exact previous session.
    if (child.replaces !== current.name || input.replaced_outcome !== 'blocked') refuse('explicit blocked replacement required');
  } else if (child.replaces) refuse('replacement target does not exist');
  slot.children.push(child);
  return structuredClone(child);
}
function roster(thread, caller, id, seal = false) {
  const round = lookup(thread, caller, id);
  if (seal && round.slots.some(s => s.omission && !isAuthenticatedOmission(thread, round, s))) refuse('slot omission is not settled');
  const eligible = eligibleRoundSlots(thread, round);
  if (seal && !round.sealed) {
    if (eligible.some(s => !s.children.length)) refuse('round has unbound slots');
    round.sealed = true;
  }
  return { round_id: round.id, pass: round.pass, revision: structuredClone(round.revision), sealed: round.sealed, children: eligible.filter(s => s.children.length && !s.omission).map(s => ({ slot: s.slot, ...structuredClone(s.children.at(-1)) })) };
}
function verifierReport(thread, caller, id, slot) {
  const round = lookup(thread, caller, id);
  const slotEntry = round.slots.find(s => s.slot === slot);
  if (slotEntry?.omission) refuse('slot is omitted');
  const child = slotEntry?.children.at(-1);
  if (!child) refuse('slot is unbound');
  return { round_id: id, slot, pass: round.pass, revision: structuredClone(round.revision), ...(child.replaces ? { replaces: child.replaces } : {}) };
}
function workerReport(input) { return { task: required(input.task, 'task'), acceptance_id: required(input.acceptance_id, 'acceptance'), revision: revision(input.revision) }; }
module.exports = { authorize, open, bind, roster, verifierReport, workerReport };

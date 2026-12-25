'use strict';
const workRounds = require('./rounds.js');

// Private mutations: the adapter authenticates machine evidence, holds the thread
// lock, and saves the thread before dispatching or acknowledging an event.
const { isDeepStrictEqual: equal } = require('node:util');
const results = require('./comparison-results');
const { requestDigest, BUDGET_MS } = require('./launch-admission');
const clone = value => structuredClone(value);
const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };
const text = x => typeof x === 'string' && x.length > 0;

function context(thread, caller, binding, allowSettled = false) {
  const round = thread.comparison_rounds?.find(r => r.id === binding?.round_id);
  const slot = round?.slots?.find(s => s.slot === binding.slot);
  const predecessor = workRounds.currentSessions(thread).find(s => s.name === binding?.reporter && s.attempt_id === binding.attempt_id);
  if (!caller || !workRounds.currentSessions(thread).includes(caller) || caller.role !== 'sub-lead' || !caller.live || caller.planning || caller.post_verify_card || thread.archived || thread.frozen || !round || thread.comparison_rounds.at(-1) !== round || round.sealed || !slot || slot.omission || round.starter !== caller.name || round.starter_attempt !== caller.attempt_id || !equal(round.build, thread.comparison_build) || caller.local_run_id !== thread.local_run_id || !equal(caller.comparison_build, thread.comparison_build) || !predecessor || !equal(results.binding(thread, predecessor), binding) || binding.started_by !== caller.name || round.local_run_id !== binding.run_id || round.pass !== binding.pass || !equal(round.revision, binding.revision) || (!allowSettled && (slot.children.at(-1)?.name !== predecessor.name || slot.children.at(-1)?.attempt_id !== predecessor.attempt_id || slot.children.at(-1)?.machine !== thread.machine))) fail('invalid recovery predecessor');
  return { round, slot, predecessor };
}
function selected(thread, binding) {
  return (thread._comparison_results || []).some(x => equal(x.binding, binding));
}
function reserve(thread, caller, { binding, child, request, custody, stop, now = Date.now() }) {
  const { slot } = context(thread, caller, binding);
  if (!child || !text(child.name) || !text(child.attempt_id) || child.started_by !== caller.name || child.machine !== thread.machine || child.replaces !== binding.reporter || !equal(child.revision, binding.revision) || !request || request.attempt_id !== child.attempt_id || !custody || custody.state !== 'preserved' || !equal(custody.binding, binding) || custody.thread_id !== thread.id || (custody.stop_required && (!stop || stop.state !== 'stopped' || stop.thread_id !== thread.id || !equal(stop.binding, binding)))) fail('recovery proof mismatch');
  const digest = requestDigest(request);
  const candidate = { binding: clone(binding), child: clone(child), digest };
  const old = slot._recovery;
  if (old?.state === 'pending') {
    if (!equal({ binding: old.binding, child: old.child, digest: old.digest }, candidate)) fail('recovery reservation conflicts');
    return clone(old);
  }
  if (selected(thread, binding)) fail('original report already selected');
  if ((slot._recovery_history || []).some(r => r.child.name === child.name || r.child.attempt_id === child.attempt_id)) fail('recovery child already used');
  const entry = { ...candidate, state: 'pending', reserved_at: now, completion: null, unresolved: null };
  (slot._recovery_history ||= []).push(entry);
  slot._recovery = entry;
  return clone(entry);
}
function pending(slot) { return slot?._recovery?.state === 'pending' ? slot._recovery : null; }
function guardSelection(thread, binding) {
  const slot = thread.comparison_rounds?.find(r => r.id === binding?.round_id)?.slots?.find(s => s.slot === binding.slot);
  const reservation = pending(slot);
  if (reservation && (equal(reservation.binding, binding) || (reservation.child.name === binding.reporter && reservation.child.attempt_id === binding.attempt_id))) fail('recovery launch pending');
  if ((slot?._recovery_history || []).some(r => r.state === 'started' && equal(r.binding, binding))) fail('recovery predecessor retired from selection');
}
function guardLaunch(thread, roundId, slotNumber) {
  const slot = thread.comparison_rounds?.find(r => r.id === roundId)?.slots?.find(s => s.slot === slotNumber);
  if (pending(slot)) fail('recovery launch pending');
}
function stage(thread, { binding, machine, kind, event }) {
  const slot = thread.comparison_rounds?.find(r => r.id === binding?.round_id)?.slots?.find(s => s.slot === binding.slot);
  const reservation = pending(slot), child = reservation?.child;
  const session = workRounds.currentSessions(thread).find(s => s.name === child?.name && s.attempt_id === child.attempt_id);
  if (!reservation || machine !== thread.machine || !session || !equal(results.binding(thread, session), binding) || binding.reporter !== child.name || binding.attempt_id !== child.attempt_id || !['completion', 'unresolved'].includes(kind) || !event || !text(event.delivery_id)) fail('invalid staged recovery event');
  const old = reservation[kind];
  if (old && !equal(old, event)) fail('staged recovery event conflicts');
  if (!old) reservation[kind] = clone(event);
  const index = slot._recovery_history.findIndex(r => r.child.attempt_id === child.attempt_id);
  if (index >= 0) slot._recovery_history[index] = clone(reservation);
  return clone(reservation);
}
function settle(thread, caller, { binding, child, receipt, now = Date.now() }) {
  const slot = thread.comparison_rounds?.find(r => r.id === binding?.round_id)?.slots?.find(s => s.slot === binding.slot);
  const entry = slot?._recovery;
  if (entry?.state === 'pending') context(thread, caller, binding);
  if (!entry || !equal(entry.binding, binding) || !equal(entry.child, child) || !receipt || receipt.thread_id !== thread.id || receipt.role !== 'verifier' || receipt.name !== child.name || receipt.attempt_id !== child.attempt_id || !['started', 'refused', 'retired'].includes(receipt.state)) fail('recovery receipt mismatch');
  if (entry.state !== 'pending') {
    if (!equal(entry.receipt, receipt)) fail('recovery receipt conflicts');
    return clone(entry);
  }
  if (receipt.state === 'retired' && now < entry.reserved_at + BUDGET_MS) fail('launch budget not exhausted');
  if (receipt.state === 'started') {
    if (selected(thread, binding)) fail('original report already selected');
    slot.children.push(clone(child));
  }
  entry.state = receipt.state;
  entry.receipt = clone(receipt);
  const history = slot._recovery_history.findIndex(r => r.child.attempt_id === child.attempt_id);
  if (history >= 0) slot._recovery_history[history] = clone(entry);
  return clone(entry);
}
module.exports = { context, reserve, guardSelection, guardLaunch, stage, settle, pending };

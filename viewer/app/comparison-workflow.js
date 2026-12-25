'use strict';
const workRounds = require('./rounds.js');

// Private adapter: call mutations under the thread lock and save before dispatch.
// Machine responses, selected provider events and predecessor proofs are trusted
// adapter data, never fields copied from an agent request.
const rounds = require('./comparison-rounds');
const results = require('./comparison-results');
const { isDeepStrictEqual: equal } = require('node:util');
const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };
const text = x => typeof x === 'string' && x.length > 0;
const copy = x => structuredClone(x);

async function open(thread, caller, input, { resolveRevision, slotLimit }) {
  if (!Number.isSafeInteger(slotLimit) || slotLimit < 1 || slotLimit > 2 || !Number.isSafeInteger(input.slots) || input.slots < 1 || input.slots > slotLimit) fail('invalid verifier slot count');
  // Authorize before making the machine request, without changing live state.
  const trial = copy(thread), trialCaller = trial.sessions[thread.sessions.indexOf(caller)];
  trial.comparison_rounds = [];
  rounds.open(trial, trialCaller, { attempt: input.attempt, pass: input.pass, slots: input.slots, revision: 'a'.repeat(40) });
  const existing = thread.comparison_rounds?.find(round => round.starter === caller.name && round.starter_attempt === caller.attempt_id && round.open_attempt === input.attempt);
  const revision = existing?.revision ?? await resolveRevision({ thread_id: thread.id, session: caller.name, attempt_id: caller.attempt_id, local_run_id: thread.local_run_id });
  const round = rounds.open(thread, caller, { attempt: input.attempt, pass: input.pass, slots: input.slots, revision });
  return { round_id: round.id, slots: round.slots.map(s => s.slot) };
}

function bind(thread, caller, session, body, input, { activeTask } = {}) {
  // Existing standalone and pre-upgrade sessions are never enrolled.
  if (!caller.comparison_build || caller.comparison_build.mode === 'standalone') return null;
  if (!workRounds.currentSessions(thread).includes(caller) || !workRounds.currentSessions(thread).includes(session) || session === caller || session.started_by !== caller.name || session.local_run_id !== thread.local_run_id || body.thread_id !== thread.id || body.name !== session.name || body.attempt_id !== session.attempt_id || body.started_by !== caller.name || body.role !== session.role || !text(session.name) || !text(session.attempt_id) || !text(caller.attempt_id) || (session.machine && session.machine !== thread.machine) || !text(thread.machine) || !equal(caller.comparison_build, thread.comparison_build) || thread.comparison_build?.mode !== 'comparison' || thread.comparison_build.run_id !== thread.local_run_id || caller.role !== 'sub-lead' || !caller.live || caller.planning || caller.post_verify_card || thread.archived || thread.frozen) fail('invalid comparison launch');
  let report, bindInput;
  if (session.role === 'verifier') {
    const round = thread.comparison_rounds?.find(r => r.id === input.round_id);
    const slot = round?.slots.find(s => s.slot === input.slot);
    if (!slot || slot.omission) fail('invalid verifier slot');
    const prior = slot.children.at(-1);
    const previous = prior && workRounds.currentSessions(thread).find(s => s.name === prior.name && s.attempt_id === prior.attempt_id && s.role === 'verifier' && s.started_by === caller.name && s.local_run_id === thread.local_run_id && equal(s.comparison_build, thread.comparison_build));
    bindInput = { round_id: input.round_id, slot: input.slot, name: session.name, attempt_id: session.attempt_id, machine: thread.machine, revision: round.revision, ...(input.replaces !== undefined ? { replaces: input.replaces } : {}), ...(previous && (previous.status === 'blocked' || previous.outcome === 'blocked') ? { replaced_outcome: 'blocked' } : {}) };
    report = { round_id: round.id, slot: input.slot, pass: round.pass, revision: copy(round.revision), slot_count: round.slots.length, ...(input.replaces !== undefined ? { replaces: input.replaces } : {}) };
  } else if (session.role === 'worker') {
    const task = activeTask?.eligible ? { id: input.task } : thread.pinned?.progress?.tasks?.find(t => t.id === input.task && ['pending', 'in_progress'].includes(t.status));
    if (!task || !activeTask || input.task !== activeTask.task || !text(activeTask.acceptance_id) || activeTask.started_by !== caller.name || activeTask.local_run_id !== thread.local_run_id) fail('worker task is not active');
    report = { task: task.id, acceptance_id: activeTask.acceptance_id };
  } else fail('invalid comparison role');
  if ((session.comparison_report && !equal(session.comparison_report, report)) || (body.comparison_report && !equal(body.comparison_report, report)) || (session.comparison_build && !equal(session.comparison_build, caller.comparison_build)) || (body.comparison_build && !equal(body.comparison_build, caller.comparison_build))) fail('comparison launch conflicts');
  if (bindInput) rounds.bind(thread, caller, bindInput);
  session.comparison_build = copy(caller.comparison_build);
  session.comparison_report = copy(report);
  body.comparison_build = copy(caller.comparison_build);
  body.comparison_report = copy(report);
  return copy(report);
}

// proof is an exact machine-authenticated saved launch, including legacy launches.
// It is not inferred from the predecessor name or supplied by the agent.
function captureGrant(thread, replacement, predecessor, proof) {
  const build = replacement.comparison_build;
  const sameRun = session => session.local_run_id === thread.local_run_id && (!session.machine || session.machine === thread.machine);
  const sameBuild = session => equal(session.comparison_build, build) || (!session.comparison_build && build?.mode === 'standalone');
  if (!workRounds.currentSessions(thread).includes(replacement) || !workRounds.currentSessions(thread).includes(predecessor) || replacement === predecessor || replacement.role !== 'sub-lead' || predecessor.role !== 'sub-lead' || predecessor.live || predecessor.planning || predecessor.post_verify_card || replacement.planning || replacement.post_verify_card || !text(thread.machine) || !text(thread.id) || !text(thread.local_run_id) || !text(predecessor.name) || !text(replacement.name) || !text(replacement.attempt_id) || !sameRun(replacement) || !sameRun(predecessor) || !['comparison', 'standalone'].includes(build?.mode) || build.run_id !== thread.local_run_id || !equal(build, thread.comparison_build) || (predecessor.comparison_build && !sameBuild(predecessor)) || !proof || proof.thread_id !== thread.id || proof.machine !== thread.machine || proof.local_run_id !== thread.local_run_id || proof.name !== predecessor.name || proof.attempt_id !== predecessor.attempt_id || proof.replacement_name !== replacement.name || proof.replacement_attempt_id !== replacement.attempt_id || !equal(proof.build, build)) fail('invalid predecessor');
  const identity = s => ({ name: s.name, ...(s.attempt_id ? { attempt_id: s.attempt_id } : {}) });
  const reportFrom = (s, starter) => s.started_by === starter.name && ['worker', 'verifier'].includes(s.role) && !s.live && sameRun(s) && sameBuild(s) && text(s.name) && (text(s.attempt_id) || build.mode === 'standalone');
  const reporters = workRounds.currentSessions(thread).filter(s => reportFrom(s, predecessor)).map(identity);
  const old = predecessor.comparison_capture_grant;
  if (old && (old.thread_id !== thread.id || old.local_run_id !== thread.local_run_id || !Array.isArray(old.predecessors))) fail('invalid predecessor grant');
  const predecessors = old ? old.predecessors.flatMap(p => {
    const saved = workRounds.currentSessions(thread).find(s => s.name === p.name && s.attempt_id === p.attempt_id && s.role === 'sub-lead' && s.local_run_id === thread.local_run_id && (!s.machine || s.machine === thread.machine) && (!s.comparison_build || equal(s.comparison_build, build)));
    if (!saved || !Array.isArray(p.reporters)) return [];
    const retained = p.reporters.filter(r => workRounds.currentSessions(thread).some(s => s.name === r.name && s.attempt_id === r.attempt_id && reportFrom(s, saved)));
    return [{ ...identity(saved), reporters: copy(retained) }];
  }) : [];
  if (predecessors.some(p => p.name === predecessor.name)) fail('duplicate predecessor');
  predecessors.push({ ...identity(predecessor), reporters });
  return { thread_id: thread.id, local_run_id: thread.local_run_id, predecessors };
}

// The round's exact starter, not a delivery queue, determines historical routing.
function historical(thread, round) {
  const starter = workRounds.currentSessions(thread).find(s => s.name === round.starter && s.attempt_id === round.starter_attempt);
  const owner = workRounds.currentSessions(thread).findLast(s => s.role === 'sub-lead' && s.live && !s.planning && !s.post_verify_card && s.local_run_id === thread.local_run_id && equal(s.comparison_build, thread.comparison_build));
  return !starter || starter !== owner || !equal(round.build, thread.comparison_build);
}
function classifyRegistration(thread, roundId, resultId) {
  const round = thread.comparison_rounds?.find(r => r.id === roundId);
  const item = round?._registrations?.find(p => p.result_id === resultId);
  if (!item) fail('registration not found');
  if (historical(thread, round)) {
    item.historical = true;
    if (item.state === 'pending') item.payload.history_only = true;
  }
  return copy(item);
}

// Selection and ordinary result notice must be saved independently of transport.
function selectVerifier(thread, session, machine, selected) {
  if (!session.comparison_build || session.comparison_build.mode === 'standalone') return null;
  if (!workRounds.currentSessions(thread).includes(session) || typeof selected?.report_text !== 'string') fail('invalid selected verifier report');
  const entry = results.reserveVerifier(thread, session, machine, { event_id: selected.event_id });
  const round = thread.comparison_rounds.find(r => r.id === entry.binding.round_id);
  const payload = { thread_id: thread.id, local_run_id: entry.binding.run_id, session: session.name, attempt_id: session.attempt_id, result_id: entry.id, report_text: selected.report_text };
  const pending = round._registrations ||= [];
  const old = pending.find(p => p.result_id === entry.id);
  if (old) { const { history_only, ...original } = old.payload; if (old.machine !== machine || !equal(original, payload)) fail('registration conflicts'); }
  else pending.push({ result_id: entry.id, machine, payload, state: 'pending' });
  classifyRegistration(thread, round.id, entry.id);
  return entry;
}
function registration(thread, roundId, resultId) {
  const found = thread.comparison_rounds?.find(r => r.id === roundId)?._registrations?.find(p => p.result_id === resultId);
  if (!found) fail('registration not found');
  return copy(found);
}
function reconcile(thread, roundId, resultId, receipt) {
  const item = thread.comparison_rounds?.find(r => r.id === roundId)?._registrations?.find(p => p.result_id === resultId);
  if (!item || !receipt || receipt.accepted !== true || receipt.result_id !== resultId) fail('registration receipt mismatch');
  classifyRegistration(thread, roundId, resultId);
  item.state = 'accepted';
  item.receipt = copy(receipt);
  return copy(item);
}
// T22 invokes this only for the specific abandoned child; the callback handles
// machine transport and must itself preserve already-checkpointed reports.
async function closeAttempt(thread, roundId, session, abandon) {
  const round = thread.comparison_rounds?.find(r => r.id === roundId);
  const child = round?.slots.flatMap(s => s.children).find(c => c.name === session.name && c.attempt_id === session.attempt_id);
  if (!workRounds.currentSessions(thread).includes(session) || !child || session.role !== 'verifier' || session.local_run_id !== round.local_run_id || !equal(session.comparison_build, round.build)) fail('attempt not found');
  return abandon({ thread_id: thread.id, local_run_id: round.local_run_id, session: child.name, attempt_id: child.attempt_id, round_id: round.id });
}
module.exports = { open, bind, captureGrant, historical, classifyRegistration, selectVerifier, registration, reconcile, closeAttempt };

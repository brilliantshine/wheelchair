'use strict';
const workRounds = require('./rounds.js');

// Explicit two-provider verification fallback disposition. Pure policy derived from
// trusted hub round state, placement note/provider and stopped slot 2 records.
const { isDeepStrictEqual: equal } = require('node:util');
const { PROVIDERS } = require('./providers.js');

const clone = value => structuredClone(value);
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
const exactKeys = (value, expected) => Boolean(
  value && typeof value === 'object' && !Array.isArray(value)
  && expected.length === Object.keys(value).length
  && expected.every(key => Object.hasOwn(value, key)),
);
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

function parseFallbackNote(note) {
  if (typeof note !== 'string') return null;
  const match = /^Could not use ([a-z0-9_-]+); using ([a-z0-9_-]+)\.$/.exec(note);
  if (!match) return null;
  const [, requested, actual] = match;
  if (!Object.hasOwn(PROVIDERS, requested) || !Object.hasOwn(PROVIDERS, actual) || requested === actual) return null;
  return { requested, actual };
}

function slot2RoundSessions(thread, roundId, localRunId) {
  return workRounds.currentSessions(thread).filter(s => s && s.role === 'verifier' && s.local_run_id === localRunId
    && ((s.comparison_report?.round_id === roundId && s.comparison_report?.slot === 2)
      || (s._comparison_plan?.round_id === roundId && s._comparison_plan?.slot === 2)));
}

function validAnchorSession(thread, round, child) {
  if (!child || !text(child.name) || !text(child.attempt_id) || !text(child.machine)) return null;
  const session = workRounds.currentSessions(thread).find(s => s.name === child.name && s.attempt_id === child.attempt_id);
  if (!session || session.role !== 'verifier' || session.started_by !== round.starter
    || session.local_run_id !== round.local_run_id || !equal(session.comparison_build, round.build)
    || session.status === 'waiting' || session.unanswered_start || session.launch_confirmed === false
    || !text(session.provider) || !Object.hasOwn(PROVIDERS, session.provider)) return null;
  return session;
}

function authorizeOmission(thread, caller, input) {
  if (!thread || !caller || !workRounds.currentSessions(thread).includes(caller) || caller.role !== 'sub-lead' || !caller.live
    || caller.planning || caller.purpose === 'planning' || caller.post_verify_card || thread.archived || thread.frozen) {
    fail('active build sub-lead required');
  }
  const build = thread.comparison_build;
  if (!build || build.mode !== 'comparison' || !text(build.run_id) || !text(build.approval_id)
    || !text(thread.id) || !text(thread.machine) || !text(thread.local_run_id)
    || caller.local_run_id !== thread.local_run_id || build.run_id !== thread.local_run_id
    || !equal(caller.comparison_build, build) || !text(caller.attempt_id)) {
    fail('stale build binding');
  }
  if (!text(input?.verification_round) || input?.verification_slot !== 2) fail('only verification slot 2 may be omitted');
  const round = (thread.comparison_rounds || []).find(r => r.id === input.verification_round);
  if (!round || round.starter !== caller.name || round.starter_attempt !== caller.attempt_id
    || round.local_run_id !== thread.local_run_id || !equal(round.build, build)) {
    fail('round is not authorized');
  }
  if (!Array.isArray(round.slots) || round.slots.length !== 2 || round.slots[0]?.slot !== 1 || round.slots[1]?.slot !== 2) {
    fail('two-slot round required for omission');
  }
  const [slot1, slot2] = round.slots;
  if (slot1.omission) fail('slot 1 cannot be omitted');

  if (slot2.omission?.state === 'accepted') {
    if (!isAuthenticatedOmission(thread, round, slot2)) fail('omission state conflicts');
    return { replay: true, machine: thread.machine, roundId: round.id, slot: 2, omission: clone(slot2.omission), reply: clone(slot2.omission.receipt), slot2Sessions: [] };
  }
  if (round.sealed) fail('round is sealed');

  const trackedSlot2 = slot2RoundSessions(thread, round.id, round.local_run_id);
  if (trackedSlot2.some(s => !slot2.children.some(c => c.name === s.name && c.attempt_id === s.attempt_id))) {
    fail('slot 2 has unrecorded verification session');
  }

  const pendingAnchor = slot2.omission?.state === 'pending'
    ? slot1.children.find(c => c.name === slot2.omission.anchor?.session && c.attempt_id === slot2.omission.anchor?.attempt_id)
    : null;
  if (slot2.omission && slot2.omission.state !== 'pending') fail('omission state conflicts');
  const slot1Child = slot2.omission?.state === 'pending' ? pendingAnchor : slot1.children.at(-1);
  if (!slot1Child) fail('slot 1 verifier is unbound');
  const s1 = validAnchorSession(thread, round, slot1Child);
  if (!s1) fail('slot 1 verifier is not eligible');

  let reason, anchor, replacedChild, slot2Sessions = [];
  if (!slot2.children.length) {
    if (trackedSlot2.length) fail('slot 2 already has a session');
    const note1 = parseFallbackNote(s1.note);
    if (!note1 || note1.actual !== s1.provider) fail('first verifier did not fall back from requested provider');
    reason = 'first_fallback';
    anchor = { session: s1.name, attempt_id: s1.attempt_id, provider: s1.provider, requested_provider: note1.requested };
  } else {
    for (const child of slot2.children) {
      const s = workRounds.currentSessions(thread).find(item => item.name === child.name && item.attempt_id === child.attempt_id);
      if (!s || s.role !== 'verifier' || s.started_by !== caller.name || s.local_run_id !== round.local_run_id
        || !equal(s.comparison_build, build) || s.status === 'waiting' || s.unanswered_start || s.launch_confirmed === false) {
        fail('slot 2 verifier is not settled');
      }
      if (s.live || s.status !== 'stopped') fail('slot 2 verifier must be stopped before omission');
      slot2Sessions.push(s);
    }
    const s2 = slot2Sessions.at(-1);
    const note2 = parseFallbackNote(s2.note);
    if (!text(s2.provider) || !Object.hasOwn(PROVIDERS, s2.provider) || s2.provider !== s1.provider || !note2 || note2.actual !== s2.provider) {
      fail('second verifier did not land on slot 1 provider via fallback');
    }
    reason = 'second_same_provider';
    anchor = { session: s1.name, attempt_id: s1.attempt_id, provider: s1.provider, requested_provider: null };
    replacedChild = { session: s2.name, attempt_id: s2.attempt_id, provider: s2.provider, requested_provider: note2.requested };
  }

  const request = {
    thread_id: thread.id,
    local_run_id: round.local_run_id,
    session: s1.name,
    attempt_id: s1.attempt_id,
    round_id: round.id,
    slot: 2,
  };
  const omission = {
    state: 'pending',
    slot: 2,
    round_id: round.id,
    reason,
    anchor,
    ...(replacedChild ? { replaced_slot_child: replacedChild, abandoned_children: slot2Sessions.map(s => ({ name: s.name, attempt_id: s.attempt_id })) } : {}),
    request,
    receipt: null,
  };
  if (slot2.omission?.state === 'pending') {
    if (!equal(slot2.omission, omission)) fail('omission request conflicts');
  }
  return { replay: false, pending: slot2.omission?.state === 'pending', machine: thread.machine, roundId: round.id, slot: 2, reason, request, omission, slot2Sessions };
}

function verifyOmitReply(request, reply) {
  if (!exactKeys(reply, ['omitted', 'thread_id', 'local_run_id', 'round_id', 'slot', 'session', 'attempt_id'])
    || reply.omitted !== true
    || reply.thread_id !== request.thread_id
    || reply.local_run_id !== request.local_run_id
    || reply.round_id !== request.round_id
    || reply.slot !== 2
    || reply.session !== request.session
    || reply.attempt_id !== request.attempt_id) {
    fail('invalid omission receipt');
  }
  return clone(reply);
}

function isAuthenticatedOmission(thread, round, slotEntry) {
  if (!thread || !round || !slotEntry || slotEntry.slot !== 2) return false;
  if (!Array.isArray(round.slots) || round.slots.length !== 2 || round.slots[0]?.slot !== 1 || round.slots[1] !== slotEntry) return false;
  if (!text(thread.id) || !text(thread.machine) || !text(thread.local_run_id)
    || round.local_run_id !== thread.local_run_id || !equal(round.build, thread.comparison_build)) return false;

  const om = slotEntry.omission;
  if (!om || typeof om !== 'object' || Array.isArray(om) || om.state !== 'accepted' || om.slot !== 2 || om.round_id !== round.id) return false;
  if (!exactKeys(om.anchor, ['session', 'attempt_id', 'provider', 'requested_provider'])) return false;

  const expectedRequest = {
    thread_id: thread.id,
    local_run_id: round.local_run_id,
    session: om.anchor.session,
    attempt_id: om.anchor.attempt_id,
    round_id: round.id,
    slot: 2,
  };
  if (!exactKeys(om.request, ['thread_id', 'local_run_id', 'session', 'attempt_id', 'round_id', 'slot']) || !equal(om.request, expectedRequest)) return false;

  const expectedReceipt = {
    omitted: true,
    thread_id: thread.id,
    local_run_id: round.local_run_id,
    round_id: round.id,
    slot: 2,
    session: om.anchor.session,
    attempt_id: om.anchor.attempt_id,
  };
  if (!exactKeys(om.receipt, ['omitted', 'thread_id', 'local_run_id', 'round_id', 'slot', 'session', 'attempt_id']) || !equal(om.receipt, expectedReceipt)) return false;

  const anchorChild = round.slots[0].children?.find(c => c.name === om.anchor.session && c.attempt_id === om.anchor.attempt_id);
  if (!anchorChild || anchorChild.machine !== thread.machine || !equal(anchorChild.revision, round.revision)) return false;
  const s1 = validAnchorSession(thread, round, anchorChild);
  if (!s1 || s1.provider !== om.anchor.provider) return false;

  const trackedSlot2 = slot2RoundSessions(thread, round.id, round.local_run_id);
  if (om.reason === 'first_fallback') {
    if (!exactKeys(om, ['state', 'slot', 'round_id', 'reason', 'anchor', 'request', 'receipt'])) return false;
    if (!Array.isArray(slotEntry.children) || slotEntry.children.length !== 0 || trackedSlot2.length !== 0) return false;
    const note1 = parseFallbackNote(s1.note);
    if (!note1 || note1.actual !== s1.provider || note1.requested !== om.anchor.requested_provider) return false;
    return true;
  }

  if (om.reason === 'second_same_provider') {
    if (!exactKeys(om, ['state', 'slot', 'round_id', 'reason', 'anchor', 'replaced_slot_child', 'abandoned_children', 'request', 'receipt'])) return false;
    if (om.anchor.requested_provider !== null) return false;
    if (!Array.isArray(slotEntry.children) || !slotEntry.children.length) return false;
    if (trackedSlot2.some(s => !slotEntry.children.some(c => c.name === s.name && c.attempt_id === s.attempt_id))) return false;
    if (!exactKeys(om.replaced_slot_child, ['session', 'attempt_id', 'provider', 'requested_provider'])) return false;

    const expectedAbandoned = slotEntry.children.map(c => ({ name: c.name, attempt_id: c.attempt_id }));
    if (!Array.isArray(om.abandoned_children) || !equal(om.abandoned_children, expectedAbandoned)) return false;

    let lastSession = null;
    for (const child of slotEntry.children) {
      const s = workRounds.currentSessions(thread).find(item => item.name === child.name && item.attempt_id === child.attempt_id);
      if (!s || s.role !== 'verifier' || s.live || s.status !== 'stopped' || s.unanswered_start || s.launch_confirmed === false
        || s.started_by !== round.starter || s.local_run_id !== round.local_run_id || !equal(s.comparison_build, round.build)) return false;
      if (!Array.isArray(round._closed_children) || !round._closed_children.includes(child.name)) return false;
      if ((round._registrations || []).some(reg => reg.payload?.session === child.name && reg.payload?.attempt_id === child.attempt_id && reg.state !== 'abandoned')) return false;
      lastSession = s;
    }
    const note2 = parseFallbackNote(lastSession?.note);
    if (!lastSession || om.replaced_slot_child.session !== lastSession.name || om.replaced_slot_child.attempt_id !== lastSession.attempt_id
      || lastSession.provider !== s1.provider || lastSession.provider !== om.replaced_slot_child.provider
      || !note2 || note2.actual !== lastSession.provider || note2.requested !== om.replaced_slot_child.requested_provider) {
      return false;
    }
    return true;
  }

  return false;
}

function eligibleRoundSlots(thread, round) {
  if (!round || !Array.isArray(round.slots)) return [];
  return round.slots.filter(slotEntry => !isAuthenticatedOmission(thread, round, slotEntry));
}

function orderedEligibleCohort(thread, round) {
  return eligibleRoundSlots(thread, round).map(slotEntry => ({ slot: slotEntry.slot, ...slotEntry.children.at(-1) }));
}

module.exports = {
  parseFallbackNote,
  authorizeOmission,
  verifyOmitReply,
  isAuthenticatedOmission,
  eligibleRoundSlots,
  orderedEligibleCohort,
};

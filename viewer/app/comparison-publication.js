'use strict';

const rounds = require('./rounds.js');
const workRounds = rounds;
const { isDeepStrictEqual: equal } = require('node:util');
const { appError } = require('./state');
const { primaryRepo } = require('./multi-repo');
const delivery = require('./comparison-delivery');
const results = require('./comparison-results');
const media = require('./comparison-media');
const { eligibleRoundSlots } = require('./comparison-fallback');

function refuse() {
  throw appError(403, 'comparison authority conflict');
}

function checkedProof(proof, payload) {
  if (!proof || ['thread_id', 'local_run_id', 'checkpoint_id', 'result_id', 'sharing_session'].some(key => proof[key] !== payload[key])
    || !Array.isArray(proof.report_ids) || !proof.report_ids.includes(payload.result_id)
    || new Set(proof.report_ids).size !== proof.report_ids.length || typeof proof.sealed !== 'string') refuse();
  let sealed;
  try {
    sealed = JSON.parse(proof.sealed);
  } catch {
    refuse();
  }
  if (!equal(sealed, payload)) refuse();
  return proof;
}

function resultAuthority(thread, machine, proof) {
  const sharing = workRounds.currentSessions(thread).find(session => session.name === proof.sharing_session);
  const result = (thread._comparison_results || []).find(result => result.id === proof.result_id);
  const build = thread.comparison_build;
  const scope = proof.scope;
  if (!sharing || !result || !build || build.mode !== 'comparison' || !scope
    || scope.thread_id !== thread.id || scope.local_run_id !== thread.local_run_id || !equal(scope.build, build)) refuse();
  const binding = result.binding;
  const reporter = workRounds.currentSessions(thread).find(session => session.name === binding.reporter && session.attempt_id === binding.attempt_id);
  if (!reporter || scope.reporter !== binding.reporter || scope.attempt !== binding.attempt_id
    || scope.started_by !== binding.started_by || scope.started_by !== sharing.name
    || !equal(scope.revision, binding.revision)) refuse();
  const checkpoint = { machine, sharing_session: sharing.name, run_id: build.run_id, result_ids: proof.report_ids };
  let validationThread = thread;
  let roundId;
  if (binding.role === 'worker') {
    if (proof.cohort_id !== binding.acceptance_id || scope.task !== binding.task || scope.acceptance_id !== binding.acceptance_id
      || !equal(proof.report_ids, [result.id])) refuse();
  } else if (binding.role === 'verifier') {
    if (proof.cohort_id !== binding.round_id || scope.round_id !== binding.round_id || scope.slot !== binding.slot
      || scope.pass !== binding.pass || scope.replaces !== reporter.comparison_report?.replaces) refuse();
    const round = thread.comparison_rounds?.find(round => round.id === binding.round_id);
    if (!round || round.starter !== sharing.name || round.starter_attempt !== sharing.attempt_id) refuse();
    const slots = eligibleRoundSlots(thread, round);
    if (slots.length !== proof.report_ids.length) refuse();
    const cohort = slots.map((slot, index) => {
      const eligible = thread._comparison_results.find(result => result.id === proof.report_ids[index]);
      const child = slot.children.at(-1);
      if (!eligible || !child || eligible.machine !== machine || eligible.binding.role !== 'verifier'
        || eligible.binding.round_id !== round.id || eligible.binding.slot !== slot.slot
        || eligible.binding.reporter !== child.name || eligible.binding.attempt_id !== child.attempt_id
        || eligible.binding.run_id !== round.local_run_id || !equal(eligible.binding.revision, round.revision)) refuse();
      return { slot: slot.slot, ...child };
    });
    checkpoint.cohort = cohort;
    roundId = round.id;
    if (!round.sealed) {
      validationThread = { ...thread, comparison_rounds: thread.comparison_rounds.map(item => item === round ? { ...round, sealed: true } : item) };
    }
  } else {
    refuse();
  }
  const trusted = results.resolve(validationThread, machine, proof.result_id, sharing, checkpoint);
  const byline = binding.role === 'worker' ? 'Build · ' + binding.task : `Verifier · attempt ${binding.pass} · verifier ${binding.slot}`;
  return { trusted, byline, roundId };
}

// Resolve a rendered filename only within the approved snapshots of this plan.
// Multiple matches require the coordinator to choose a specific member.
function agreedMember(thread, hint) {
  if (typeof hint !== 'string' || !hint || !thread.slug) return;
  const approved = new Set();
  for (const agreement of Object.values(thread.gallery?.agreements || {})) {
    const question = rounds.currentCards(thread).find(c => c.kind === 'question' && c.id === agreement.question_id);
    const set = question?.mockups;
    if (!set || !set.version_id || set.version_id !== agreement.version_id || set.group_id !== agreement.group_id) continue;
    for (const member of set.members || []) approved.add(member.id);
  }
  const matches = (thread.cards || []).filter(c => approved.has(c.id) && c.plan === thread.slug
    && c.format === 'mockup' && !c.retracted_at && !c.replaced && (c.artifact || c.graph) === hint);
  return matches.length === 1 ? matches[0].id : undefined;
}

async function checkPairs(hub, request, input) {
  const machine = await hub.client.authenticatedMachine(request);
  if (!machine || !input || !['thread_id', 'local_run_id', 'sharing_session', 'result_id'].every(key => typeof input[key] === 'string')
    || !Array.isArray(input.entries) || input.entries.length > 100) refuse();
  const thread = await hub.thread(input.thread_id);
  const sharer = thread?.sessions.find(session => session.name === input.sharing_session);
  const result = thread?._comparison_results?.find(result => result.id === input.result_id);
  if (!sharer || !result || thread.machine !== machine || result.machine !== machine || thread.local_run_id !== input.local_run_id
    || !sharer.live || sharer.role !== 'sub-lead' || sharer.local_run_id !== thread.local_run_id || !equal(sharer.comparison_build, thread.comparison_build)
    || result.binding.started_by !== sharer.name || result.binding.run_id !== input.local_run_id || result.binding.approval_id !== thread.comparison_build?.approval_id) refuse();
  const { alias } = primaryRepo(thread);
  const revision = result.binding.revision;
  const primaryCommit = typeof revision === 'string' ? revision : revision[alias];
  const entries = await Promise.all(input.entries.map(async entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(entry.id) || !Object.hasOwn(entry, 'mockup')) refuse();
    if (entry.mockup === null) return { id: entry.id, state: 'withdrawn' };
    const member = entry.hint && entry.mockup?.unavailable === 'invalid mockup reference'
      ? agreedMember(thread, entry.hint) : undefined;
    const ref = member ? { id: member } : entry.mockup?.member_id && Object.keys(entry.mockup).length === 1 ? { id: entry.mockup.member_id } : entry.mockup;
    try {
      const checked = await media.prepare(hub, thread, ref, { primaryAlias: alias, primaryCommit });
      return { id: entry.id, state: checked.availability, ...(member && checked.availability === 'available' ? { member_id: member } : {}) };
    } catch (error) {
      if (error.status !== 422) throw error;
      return { id: entry.id, state: 'refused' };
    }
  }));
  return { entries };
}

async function publish(hub, request, payload) {
  return delivery.publish(hub, request, payload, {
    authenticate: request => hub.client.authenticatedMachine(request),
    resolve: async (machine, message) => {
      const { thread_id, local_run_id, checkpoint_id, result_id, sharing_session } = message;
      const proof = checkedProof(await hub.call(machine, '/v1/comparisons/checkpoint', 'POST', { thread_id, local_run_id, checkpoint_id, result_id }), message);
      const thread = await hub.thread(thread_id);
      const { trusted, byline, roundId } = resultAuthority(thread, machine, proof);
      const { alias } = primaryRepo(thread);
      const revision = trusted.binding.revision;
      const primaryCommit = typeof revision === 'string' ? revision : revision[alias];
      const bindings = Object.fromEntries(await Promise.all(message.entries.filter(entry => entry.mockup !== undefined).map(async entry => {
        const ref = entry.mockup?.member_id && Object.keys(entry.mockup).length === 1 ? { id: entry.mockup.member_id } : entry.mockup;
        try {
          return [entry.id, await media.prepare(hub, thread, ref, { primaryAlias: alias, primaryCommit })];
        } catch (error) {
          if (error.status !== 422) throw error;
          return [entry.id, null];
        }
      })));
      return { machine, thread_id, local_run_id, checkpoint_id, result_id, sharing_session, trusted, byline, roundId, proof, bindings };
    },
    verifyAuthority: (thread, authority, message) => {
      try {
        const { trusted, byline, roundId } = resultAuthority(thread, authority.machine, checkedProof(authority.proof, message));
        return byline === authority.byline && roundId === authority.roundId && equal(trusted, authority.trusted);
      } catch {
        return false;
      }
    },
    verifyBinding: (thread, _authority, _entry, binding) => binding && media.verifyPrepared(thread, binding),
  });
}

module.exports = { publish, checkPairs };

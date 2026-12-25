'use strict';

const rounds = require('./rounds.js');
const { savedBranch } = require('./branch-name.js');
const { roundName } = require('../../machine/lib/thread-branch.js');
const { appError } = require('./state.js');
const { addCard, retractCard, resolveCard } = require('./cards.js');
const flights = new WeakMap();
const pending = thread => Boolean(thread._round_start);

// Threads that never have a second round.
function ineligible(thread) {
  if (thread.package) return 'a package cannot start a new round';
  if (thread.package_of) return 'a package member cannot start a new round';
  if (require('./assistant.js').special(thread)) return thread.project_lead ? 'a project lead cannot start a new round' : 'the assistant cannot start a new round';
  return null;
}

async function allowed(hub, thread) {
  const refuse = reason => ({ ok: false, reason, facts: null });
  const cannot = ineligible(thread);
  if (cannot) return refuse(cannot);
  const completion = require('./completion-merges.js').canonical(thread);
  if (!completion?.usable) return refuse('a completion with a pull request is required');
  const prs = [], heads = {};
  for (const pr of completion.prs) {
    let view;
    try { view = await require('./pr-gate.js').readPrView(pr.pr_url, 'state,headRefOid'); }
    catch { return refuse("couldn't reach GitHub to check the pull request; try again in a minute"); }
    if (view.state !== 'MERGED') return refuse('every pull request must be merged');
    if (!view.headRefOid) return refuse('the merged pull request has no head');
    prs.push({ ...(pr.repo ? { repo: pr.repo } : {}), pr_url: pr.pr_url, head: view.headRefOid });
    heads[pr.repo || 'primary'] = view.headRefOid;
  }
  return { ok: true, reason: null, facts: { done_card: completion.identity.startsWith('done:') ? completion.identity.slice(5) : null, prs, heads } };
}

function refusal(hub, thread) {
  const sessions = thread.sessions || [];
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  const cards = rounds.currentCards(thread).filter(c => !c.replaced && !c.retracted_at);
  const succession = require('./succession.js');
  if (thread.archived) return 'this thread is archived';
  if (thread.handed_off || require('./handoff.js').frozen(hub, thread)) return 'this thread is handed off';
  if (pending(thread)) return 'a new round is starting';
  if (require('./live-restart.js').isPending(thread)) return 'a lead restart is in progress';
  if (succession.pending(thread) || succession.needsReconcile(thread) || succession.gatedPending(thread)) return 'a lead replacement is in progress';
  if (require('./branch-name.js').waiting(thread) || thread.branch_unsure) return 'branch naming is pending';
  if (sessions.some(s => s !== lead && (s.live || ['waiting', 'starting', 'pending'].includes(s.status) || s.unanswered_start))) return 'an agent is still working or starting';
  if (lead?.unanswered_start) return 'the lead is still starting';
  if (sessions.some(require('./planning.js').unsettled)) return 'a planning assignment is unsettled';
  if (cards.some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered)) return 'post-verification is still running';
  if (cards.some(c => ['command', 'sudo'].includes(c.kind) && ['waiting', 'starting', 'running'].includes(c.state))) return 'a command is still running or waiting';
  if (!lead) return 'restart the lead to begin';
  // A native lead started before rounds existed cannot write a new round's plan.
  if (lead.transport === 'native' && !lead.round_capable) return 'restart the lead first';
  return null;
}

// Everything that must hold before a start is saved: this thread, GitHub, then the machine.
async function check(hub, thread) {
  const reason = refusal(hub, thread);
  if (reason) return { ok: false, reason, facts: null };
  const answer = await allowed(hub, thread);
  if (!answer.ok) return answer;
  let status;
  try { status = await hub.call(thread.machine, '/v1/status', 'GET', undefined, 5000); }
  catch { return { ok: false, reason: `can't reach ${thread.machine}`, facts: null }; }
  return status?.thread_rounds === 1 ? answer : { ok: false, reason: 'this machine needs updating', facts: null };
}

// What the pages may know without asking GitHub or the machine: whether to show a button.
function publicState(hub, thread) {
  const cannot = ineligible(thread);
  if (cannot) return { allowed: false, reason: cannot };
  if (!require('./completion-merges.js').isMerged(thread)) return { allowed: false, reason: 'every pull request must be merged' };
  const reason = refusal(hub, thread);
  return { allowed: !reason, reason };
}

async function begin(hub, thread, { id, title, work, list, next }) {
  if (pending(thread)) {
    if (thread._round_start.id === id) return thread._round_start;
    throw appError(409, 'a new round is starting');
  }
  const { ok, reason, facts } = await check(hub, thread);
  if (!ok) throw appError(422, reason);
  const n = rounds.number(thread) + 1;
  thread._round_start = { id, n, from: savedBranch(thread), to: roundName(title, n, thread.id), title, work,
    slug: thread.slug || null, facts, ...(list ? { list } : {}), ...(next ? { next } : {}), at: new Date().toISOString() };
  await hub.save(thread);
  return thread._round_start;
}

async function finish(hub, thread, start, receipt) {
  const tips = Object.fromEntries(receipt.members.map(m => [m.alias, m.tip]));
  const entry = rounds.freeze(thread, { title: thread.round?.title || thread.title, done_card: start.facts.done_card,
    prs: start.facts.prs, tips, ended_at: new Date().toISOString() });
  if (thread.round?.work) entry.work = thread.round.work;
  if (thread.round?.decision) entry.decision = thread.round.decision;
  if (thread.round?.receipt) entry.receipt = thread.round.receipt;
  (thread.rounds ||= []).push(entry);
  for (const card of rounds.currentCards(thread)) {
    if (card.answered || card.replaced || card.retracted_at) continue;
    if (card.kind === 'merged') resolveCard(card, 'round', 'A new round started');
    else if (['question', 'approval', 'offer', 'needs', 'permit', 'reach'].includes(card.kind)
      || (card.kind === 'deferred' && !card.locked)
      || (card.kind === 'check' && !card.steps?.some(step => step.agent === 'broken'))) retractCard(card, 'round', 'A new round started');
  }
  thread.pinned = {};
  thread.slug = null; thread.target_pr = null; thread.last_status = null;
  for (const key of ['local_run_id', 'comparison_build', 'checkout_sha', 'pr_states', 'pr_states_head', 'branch_unnamed', 'branch_wanted', 'branch_unsure']) delete thread[key];
  if (thread.gallery) thread.gallery.current = null;
  const card = addCard(thread, { kind: 'round', n: start.n, title: start.title, work: start.work }, { system: true });
  thread.round = { n: start.n, card: card.id, started_at: card.at, decision: start.id, title: start.title, work: start.work, receipt };
  thread.branch = start.to;
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || !session.live) continue;
    if (session.branch === start.from) session.branch = start.to;
    for (const repo of Object.values(session.repos || {})) if (repo.branch === start.from) repo.branch = start.to;
  }
  if (start.list) { const list = thread.cards.find(c => c.id === start.list); if (list) list.saved = 'started'; }
  if (start.next && thread.next_round?.card === start.next) delete thread.next_round;
  delete thread._round_start;
  await hub.save(thread);
}

function result(thread, id) {
  const round = thread.round?.decision === id ? thread.round : (thread.rounds || []).find(r => r.decision === id);
  if (!round) return null;
  const notes = [];
  if (round.work === 'plan') notes.push('A new plan needs a new slug.');
  for (const member of round.receipt.members) {
    if (!member.left_over?.length) continue;
    const saved = member.saved && member.left_over.includes(member.saved) ? `, including the Saved before round ${round.n} commit` : '';
    notes.push(`${member.alias}: ${member.left_over.length} commit(s) stayed on ${round.receipt.from}${saved}.`);
  }
  return { ok: true, n: round.n, title: round.title, branch: round.receipt.to, members: round.receipt.members, notes };
}

async function start(hub, threadId, sessionName, input) {
  const existing = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const session = require('./lead-recipient.js').currentLiveLead(thread);
    if (!session || session.name !== sessionName) throw appError(403, 'only a thread lead may do that');
    const { record, scope } = require('./follow-through-consent.js').roundDecision(thread, session, input);
    const answer = result(thread, record.id);
    if (answer) return answer;
    await begin(hub, thread, { id: record.id, title: scope.title, work: scope.work, list: scope.list,
      next: scope.source === 'next_round' ? scope.card : undefined });
    return null;
  });
  if (existing) return existing;
  const settled = await settle(hub, threadId);
  if (settled?.outcome === 'refused') throw appError(422, settled.reason);
  if (settled?.outcome === 'incomplete') throw appError(409, `${settled.reason}; the start is saved, run the same command again`);
  const answer = result(await hub.thread(threadId), input.record);
  if (!answer) throw appError(409, 'round start has no saved result');
  return answer;
}

async function settleOnce(hub, threadId) {
  const snapshot = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (!pending(thread)) return null;
    return { start: thread._round_start, machine: thread.machine, project: thread.project, multi_repo: thread.multi_repo };
  });
  if (!snapshot) return null;
  const { start } = snapshot;
  const body = { operation: start.id, thread_id: threadId, project: snapshot.project, n: start.n, from: start.from, to: start.to, slug: start.slug, heads: start.facts.heads };
  if (snapshot.multi_repo) body.multi_repo = { id: snapshot.multi_repo.id, primary: snapshot.multi_repo.primary, repos: snapshot.multi_repo.repos.map(({ alias, path }) => ({ alias, path })) };
  let reply;
  try { reply = await hub.call(snapshot.machine, '/v1/thread-round', 'POST', body, 120000); }
  catch (error) { reply = error.status === 404 && error.message === 'not found' ? { outcome: 'refused', reason: 'this machine needs updating' } : { outcome: 'incomplete', reason: error.message }; }
  // A closed hub writes nothing more; the saved start is finished by the next one.
  if (hub.closed) return { outcome: 'incomplete', reason: 'the app is restarting' };
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (thread._round_start?.id !== start.id) return { outcome: 'incomplete', reason: 'round start changed' };
    if (reply?.outcome === 'refused') { delete thread._round_start; await hub.save(thread); return reply; }
    const receipt = reply?.receipt;
    if (reply?.outcome === 'finished' && receipt && receipt.operation === start.id && receipt.n === start.n && receipt.from === start.from && receipt.to === start.to && Array.isArray(receipt.members)) {
      await finish(hub, thread, start, receipt); return { outcome: 'finished', receipt };
    }
    return { outcome: 'incomplete', reason: reply?.reason || 'invalid round receipt' };
  });
}
function settle(hub, threadId) {
  let map = flights.get(hub);
  if (!map) { map = new Map(); flights.set(hub, map); }
  if (map.has(threadId)) return map.get(threadId);
  const promise = settleOnce(hub, threadId).finally(() => map.delete(threadId));
  map.set(threadId, promise);
  return promise;
}

// Archive waits for the answer to a pending start and goes on unless that answer is unknown.
// Called without the thread lock: the machine may take a while.
async function settleForArchive(hub, threadId) {
  if (!pending(await hub.thread(threadId))) return;
  const answer = await settle(hub, threadId);
  if (answer?.outcome === 'incomplete') throw appError(409, `A new round is still starting (${answer.reason}). Try archiving again in a minute.`);
}

// Finishes every start a restart or an unreachable machine left behind; no lead is needed.
async function sweep(hub) {
  const ids = await hub.threadWork.candidateIds(hub, 'round_start');
  await Promise.allSettled(ids.map(id => settle(hub, id)));
}
module.exports = { start, settleForArchive, sweep, allowed, refusal, check, publicState, begin, settle, finish, result, pending };

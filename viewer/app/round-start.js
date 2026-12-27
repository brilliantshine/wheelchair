'use strict';

const crypto = require('node:crypto');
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

// Checked before a question offers a round. One saved for after the merge waits for it by itself.
async function assertOffer(hub, thread, when) {
  if (when === 'after-merge') {
    const cannot = ineligible(thread);
    if (cannot) throw appError(422, cannot);
    return;
  }
  const answer = await allowed(hub, thread);
  if (!answer.ok) throw appError(422, answer.unmerged ? `${answer.reason} before a round can start now; offer it for after the merge instead` : answer.reason);
}

async function allowed(hub, thread) {
  const refuse = (reason, unmerged = false, closed = false) => ({ ok: false, reason, facts: null, ...(unmerged ? { unmerged } : {}), ...(closed ? { closed } : {}) });
  const cannot = ineligible(thread);
  if (cannot) return refuse(cannot);
  const completion = require('./completion-merges.js').canonical(thread);
  if (!completion?.usable) return refuse('a completion with a pull request is required', true);
  const prs = [], heads = {}, unmerged = [];
  for (const pr of completion.prs) {
    let view;
    try { view = await require('./pr-gate.js').readPrView(pr.pr_url, 'state,headRefOid'); }
    catch { return refuse("couldn't reach GitHub to check the pull request; try again in a minute"); }
    if (view.state !== 'MERGED') { unmerged.push(view.state); continue; }
    if (!view.headRefOid) return refuse('the merged pull request has no head');
    prs.push({ ...(pr.repo ? { repo: pr.repo } : {}), pr_url: pr.pr_url, head: view.headRefOid });
    heads[pr.repo || 'primary'] = view.headRefOid;
  }
  // One closed pull request holds the round back whatever the others say, so all are read first.
  if (unmerged.length) return refuse('every pull request must be merged', true, unmerged.includes('CLOSED'));
  return { ok: true, reason: null, facts: { done_card: completion.identity.startsWith('done:') ? completion.identity.slice(5) : null, prs, heads } };
}

function refusal(hub, thread, { switching = true } = {}) {
  const sessions = thread.sessions || [];
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  const cards = rounds.currentCards(thread).filter(c => !c.replaced && !c.retracted_at);
  const succession = require('./succession.js');
  if (thread.archived) return 'this thread is archived';
  if (thread.handed_off || require('./handoff.js').frozen(hub, thread)) return 'this thread is handed off';
  if (pending(thread)) return 'a new round is starting';
  const held = switching && require('./base-switch.js').refusal(thread);
  if (held) return held;
  if (require('./live-restart.js').isPending(thread)) return 'a lead restart is in progress';
  if (succession.pending(thread) || succession.needsReconcile(thread) || succession.gatedPending(thread)) return 'a lead replacement is in progress';
  if (require('./branch-name.js').waiting(thread) || thread.branch_unsure) return 'branch naming is pending';
  if (sessions.some(s => s !== lead && (s.live || ['waiting', 'starting', 'pending'].includes(s.status) || s.unanswered_start))) return 'an agent is still working or starting';
  if (lead?.unanswered_start) return 'the lead is still starting';
  if (sessions.some(require('./planning.js').unsettled)) return 'a planning assignment is unsettled';
  if (cards.some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered)) return 'post-verification is still running';
  if (cards.some(c => ['command', 'sudo'].includes(c.kind) && ['waiting', 'starting', 'running'].includes(c.state))) return 'a command is still running or waiting';
  if (require('./private-secrets.js').hasUnresolvedRequest(thread)) return 'a private credential request is still open';
  return leadProblem(thread);
}

function leadProblem(thread) {
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  if (!lead) return 'restart the lead to begin';
  // A native lead started before rounds existed cannot write a new round's plan.
  return lead.transport === 'native' && !lead.round_capable ? 'restart the lead first' : null;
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
  // An older machine would ignore the bases and cut from the repository default.
  const current = status?.thread_rounds === 1 && !(await require('./ready.js').outOfDate(hub, status));
  return current ? answer : { ok: false, reason: 'this machine needs updating', facts: null };
}

// What the pages and presses may know without asking GitHub or the machine: whether the choice to
// start a round is open, and whether the lead must be restarted before it can be sent. Work that is
// only passing (a helper finishing, a command running) refuses the start itself, not the choice.
function publicState(hub, thread) {
  const no = reason => ({ allowed: false, reason });
  const cannot = ineligible(thread);
  if (cannot) return no(cannot);
  if (thread.archived) return no('this thread is archived');
  if (thread.handed_off || require('./handoff.js').frozen(hub, thread)) return no('this thread is handed off');
  if (!require('./completion-merges.js').landed(thread)) return no('every pull request must be merged');
  if (pending(thread)) return { ...no('a new round is starting'), busy: true };
  const restart = leadProblem(thread);
  return { allowed: true, reason: null, ...(restart ? { restart } : {}) };
}

async function begin(hub, thread, { id, title, work, list, next, named }) {
  if (pending(thread)) {
    if (thread._round_start.id === id) return thread._round_start;
    throw appError(409, 'a new round is starting');
  }
  const { ok, reason, facts } = await check(hub, thread);
  if (!ok) {
    await noteRefusal(hub, thread, next, reason);
    throw appError(422, reason);
  }
  assertList(thread, list);
  const n = rounds.number(thread) + 1;
  // Saved with the start: each member's effective base, or the one named for it.
  const bases = { ...rounds.basesOf(thread), ...named };
  thread._round_start = { id, n, from: savedBranch(thread), to: roundName(title, n, thread.id), title, work,
    slug: thread.slug || null, facts, ...(Object.keys(bases).length ? { bases } : {}),
    ...(named && Object.keys(named).length ? { named } : {}), ...(list ? { list } : {}), ...(next ? { next } : {}), at: new Date().toISOString() };
  if (next && thread.next_round?.card === next) delete thread.next_round.waiting;
  syncChoices(thread);
  await hub.save(thread);
  return thread._round_start;
}

async function finish(hub, thread, start, receipt) {
  // Before the thread's base changes: rounds finished without one keep the old base.
  rounds.keepBases(thread);
  const tips = Object.fromEntries(receipt.members.map(m => [m.alias, m.tip]));
  const entry = rounds.freeze(thread, { title: thread.round?.title || thread.title, done_card: start.facts.done_card,
    prs: start.facts.prs, tips, ended_at: new Date().toISOString() });
  if (thread.round?.work) entry.work = thread.round.work;
  if (thread.round?.decision) entry.decision = thread.round.decision;
  if (thread.round?.receipt) entry.receipt = thread.round.receipt;
  if (thread.round?.start_bases) entry.start_bases = thread.round.start_bases;
  const members = thread.multi_repo?.repos || [thread];
  for (const member of members) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const base = start.bases?.[alias];
    if (!base) continue;
    member.default_branch = base;
    if (start.named?.[alias]) member.base_branch = base;
  }
  if (thread.multi_repo) {
    const primary = members.find(repo => repo.alias === thread.multi_repo.primary);
    if (primary?.default_branch) thread.default_branch = primary.default_branch;
  }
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
  // A round is a new run, and the live lead below carries on in it.
  thread.local_run_id = crypto.randomUUID();
  for (const key of ['comparison_build', 'checkout_sha', 'pr_states', 'pr_states_head', 'branch_unnamed', 'branch_wanted', 'branch_unsure']) delete thread[key];
  if (thread.gallery) thread.gallery.current = null;
  const card = addCard(thread, { kind: 'round', n: start.n, title: start.title, work: start.work }, { system: true });
  thread.round = { n: start.n, card: card.id, started_at: card.at, decision: start.id, title: start.title, work: start.work, receipt,
    ...(start.bases ? { start_bases: start.bases } : {}) };
  thread.branch = start.to;
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || !session.live) continue;
    session.local_run_id = thread.local_run_id;
    if (session.branch === start.from) session.branch = start.to;
    for (const repo of Object.values(session.repos || {})) if (repo.branch === start.from) repo.branch = start.to;
    if (!thread.multi_repo && start.bases?.primary && session.default_branch) session.default_branch = start.bases.primary;
    for (const [alias, repo] of Object.entries(session.repos || {})) if (start.bases?.[alias] && repo.default_branch) repo.default_branch = start.bases[alias];
  }
  if (start.list) { const list = thread.cards.find(c => c.id === start.list); if (list) list.saved = 'started'; }
  const next = thread.next_round && thread.cards.find(c => c.id === thread.next_round.card);
  if (start.next && next?.id === start.next) {
    resolveCard(next, 'round', 'A new round started');
    delete thread.next_round;
  } else if (next) thread.pinned.next_round = next;
  delete thread._round_start;
  delete thread._round_choice;
  syncChoices(thread);
  await hub.save(thread);
}

function result(thread, id) {
  const round = rounds.begunBy(thread, id);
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
    await begin(hub, thread, { id: record.id, title: scope.title, work: scope.work, list: scope.list, named: scope.named,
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
  if (start.bases) body.bases = start.bases;
  if (snapshot.multi_repo) body.multi_repo = { id: snapshot.multi_repo.id, primary: snapshot.multi_repo.primary, repos: snapshot.multi_repo.repos.map(({ alias, path }) => ({ alias, path })) };
  let reply;
  try { reply = await hub.call(snapshot.machine, '/v1/thread-round', 'POST', body, 120000); }
  catch (error) { reply = error.status === 404 && error.message === 'not found' ? { outcome: 'refused', reason: 'this machine needs updating' } : { outcome: 'incomplete', reason: error.message }; }
  // A closed hub writes nothing more; the saved start is finished by the next one.
  if (hub.closed) return { outcome: 'incomplete', reason: 'the app is restarting' };
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (thread._round_start?.id !== start.id) return { outcome: 'incomplete', reason: 'round start changed' };
    if (reply?.outcome === 'refused') {
      // A base reported missing may be replaced when this decision is tried again.
      const record = reply.missing?.length && findRecord(thread, start.id);
      if (record) record.round_missing = [...new Set([...(record.round_missing || []), ...reply.missing])];
      delete thread._round_start;
      syncChoices(thread);
      await noteRefusal(hub, thread, start.next, reply.reason, { save: false });
      await hub.save(thread);
      return reply;
    }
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

// Finishes every start a restart or an unreachable machine left behind, which needs no lead, and
// starts every saved next round that may now begin.
async function sweep(hub) {
  const [starts, saved] = await Promise.all(['round_start', 'next_round'].map(kind => hub.threadWork.candidateIds(hub, kind)));
  await Promise.allSettled([...starts.map(id => settle(hub, id)), ...saved.map(id => activate(hub, id))]);
}

// ---- A two-part plan's saved lists (Spec S5c) ----------------------------------------------------

// A saved list whose round has not begun, and that was not moved or left.
const listWaits = card => card.kind === 'deferred' && ['open', 'next', 'starting'].includes(card.saved);
const savedList = (thread, id) => (thread.cards || []).find(c => c.id === id && c.kind === 'deferred' && c.saved);

const findRecord = (thread, id) => (thread.follow_through || []).find(record => record.id === id);

// ---- Which round choice counts ---------------------------------------------------------------------
//
// The newest one, until a round begins. `thread._round_choice = {input, at, list?, next?}` is the only
// place that says so: `input` is the message that carries the choice to the lead, `at` when it was made
// (an answer in words is often accepted later than that), `next` the saved round's card when the app
// made the choice itself. A new choice takes the slot, and a round that starts empties it.
// Whether the lead is still acting on a choice is never asked, so none can block another.
// `thread._round_newest = {now?, 'after-merge'?}` keeps when the user made the newest choice of each kind.
// It outlives that choice: stopping or removing it does not bring back the one it replaced.

const choiceRecord = thread => thread._round_choice && (thread.follow_through || []).find(record => record.input_id === thread._round_choice.input);
// Stopped, or its turns are used up: it still counts, but nothing says it is starting.
const over = record => Boolean(record && (record.state === 'settled' || record.ended_at && !record.budget));

// Takes the slot in the save that accepts the choice.
function choose(thread, { id: input, at }, { list, next } = {}) {
  const old = choiceRecord(thread);
  if (old && old.input_id !== input && old.state !== 'settled') require('./follow-through.js').settle(old, 'superseded');
  if (!next) hold(thread, 'passed');
  thread._round_choice = { input, at, ...(list ? { list } : {}), ...(next ? { next } : {}) };
  if (!next) (thread._round_newest ||= {}).now = at;
  syncChoices(thread);
}

// The saved list a choice names, if any, was not used, moved or left.
function assertList(thread, list) {
  if (!list) return;
  const saved = savedList(thread, list);
  if (!saved || !listWaits(saved)) throw appError(422, saved ? `that saved list was already ${saved.saved}` : 'no such saved list');
}

// Before a choice is accepted, however it was made: the round has not begun, the card it answers is
// about the current one, and its saved list is still there.
function assertOpen(thread, card, list) {
  if (pending(thread)) throw appError(409, 'the round has already started, so this changes nothing');
  const n = card && rounds.forCard(thread, card);
  if (n && n < rounds.number(thread)) throw appError(409, `that was about round ${n}, which has ended, so this changes nothing`);
  assertList(thread, list);
}

const chosen = (thread, record) => Boolean(thread._round_choice) && thread._round_choice.input === record.input_id;

// Before an answer in words is accepted: nothing the user chose after sending it has taken its place.
function assertNewest(thread, { when }, at) {
  if (thread._round_newest?.[when] > at) throw appError(409, 'a newer choice replaced that answer, so it changes nothing');
}

// Before a decision starts a round for the first time.
function assertChosen(thread, record) {
  if (record.state === 'settled' && record.outcome !== 'superseded') throw appError(409, `that request is already ${record.outcome}; it cannot start a round`);
  // Which choice counts comes first: a replaced one is told so, also while the newer one is starting.
  if (chosen(thread, record)) return assertOpen(thread);
  throw appError(409, record.at < thread.round?.started_at ? 'the round that choice was made in has ended, so it starts nothing' : 'that choice was replaced by a newer one, so it starts nothing');
}

// The saved next round goes back to waiting, for the merge after this round's.
function hold(thread, why) {
  if (!thread.next_round) return;
  withdraw(thread, why === 'stopped' ? 'stopped' : 'superseded');
  delete thread.next_round.waiting;
  thread.next_round.held = { round: rounds.number(thread), why };
}
const held = thread => thread.next_round?.held?.round === rounds.number(thread);

// Where every unfinished list and the saved round stand, from the facts that hold them. Called in each
// save that makes, stops or uses a choice; `started`, `moved` and `left` are final.
function syncChoices(thread) {
  const record = choiceRecord(thread);
  const next = thread.next_round?.record && findRecord(thread, thread.next_round.record);
  if (next && !pending(thread) && (next.state === 'settled' || next.interrupted === 'stopped')) hold(thread, 'stopped');
  if (record?.state === 'settled') delete thread._round_choice;
  const starting = over(record) ? null : thread._round_choice?.list;
  for (const card of thread.cards || []) {
    if (!listWaits(card)) continue;
    card.saved = thread._round_start?.list === card.id || starting === card.id ? 'starting'
      : thread.next_round?.list === card.id ? 'next' : 'open';
  }
}

// A list can be chosen until its round begins, also while an earlier choice of it is with the lead.
const listFree = (thread, id) => ['open', 'starting'].includes(savedList(thread, id)?.saved) && thread._round_start?.list !== id && thread.next_round?.list !== id;

const LIST_WORDS = { next: 'in the next round', starting: 'starting', started: 'started', moved: 'moved to a new thread', left: 'left' };
const firstLine = text => String(text).split(/\r?\n/)[0].trim();
const short = (text, max) => { const chars = [...firstLine(text)]; return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join(''); };

// What today's two-part follow-up says, for the round the list came from.
function listFollowUp(thread, card) {
  const n = rounds.forCard(thread, card);
  const round = rounds.ofCard(thread, card);
  const done = rounds.cardsOf(thread, n).findLast(c => c.kind === 'done' && !c.retracted_at && !c.replaced);
  const slug = round.slug;
  const branch = round.ended_at ? round.branch : savedBranch(thread);
  const title = round.title || thread.title;
  const prs = (done?.prs || [{ pr_url: done?.pr_url }]).map(pr => pr.pr_url).filter(Boolean);
  return { title: `Make ${title} solid`, depends_on_parent: true, commits: [], parent_round: n, summary: [
    `Two-part follow-up for plan ${slug}.`,
    `Built: ${[done?.title, ...(done?.can_do || [])].filter(Boolean).join('; ') || title}.${prs.length ? ` Pull request: ${prs.join(', ')}.` : ''}`,
    `The plan is docs/plans/${slug}/PLAN.md on ${branch}; its Deferred rows carry the notes for each item.`,
    'Saved for later:', ...card.bullets.map(bullet => `- ${bullet.text}`),
    'Plan this from step 1 and suggest a mode (a small fix takes the usual verified small-fix path).',
  ].join('\n') };
}

// The three presses on a saved list. The caller holds the thread lock, so only one takes effect.
async function pressList(hub, thread, card, action, { prefix = '', attribute = () => {} } = {}) {
  // A repeat after a lost reply returns the thread the first one made.
  if (action === 'move-saved' && card.saved === 'moved') return { queued: false, thread: card.moved_to };
  syncChoices(thread);
  if (!listFree(thread, card.id)) throw appError(409, `this list is already ${LIST_WORDS[card.saved]}`);
  const drop = () => {
    if (thread._round_choice?.list !== card.id) return;
    const record = choiceRecord(thread);
    if (record) require('./follow-through.js').settle(record, 'superseded');
    delete thread._round_choice;
  };
  if (action === 'leave-saved') {
    drop(); card.saved = 'left'; attribute();
    await hub.save(thread);
    return { queued: false };
  }
  if (action === 'move-saved') {
    const children = require('./follow-up-children.js');
    const proposal = `list:${card.id}`;
    // Keyed by the list: a repeat after a crash returns to the same reserved thread.
    const reservation = await children.reserve(hub, thread, proposal, null, null, card.id);
    const child = await children.firstEffect(hub, thread, listFollowUp(thread, card), proposal, reservation);
    drop(); card.saved = 'moved'; card.moved_to = child.id; attribute();
    await hub.save(thread);
    return { queued: false, thread: child.id };
  }
  const state = publicState(hub, thread);
  if (!state.allowed || state.restart) throw appError(422, state.reason || state.restart);
  const items = card.bullets.map(bullet => bullet.text);
  const round = { source: 'saved', card: card.id, title: short(`Saved for later: ${firstLine(items[0])}`, 80), work: 'plan', summary: items.join('\n'), list: card.id };
  await hub.enqueue(thread, require('./lead-recipient.js').currentLiveLead(thread).name, `${prefix}[card ${card.id}] start saved`, 'card', false,
    { followThrough: { card_id: card.id, choice: 'round', round }, onEnqueued: message => { choose(thread, message, { list: card.id }); attribute(); } });
  return { queued: true, text: 'start saved' };
}

// ---- The merged card's own request (Spec S5) -----------------------------------------------------

async function pressNext(hub, thread, card, value, { prefix = '', attribute = () => {} } = {}) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw appError(400, 'say what you want next');
  if (card.answered) throw appError(422, 'card is already answered');
  if (rounds.forCard(thread, card) !== rounds.number(thread)) throw appError(422, 'that pull request belongs to an earlier round');
  const state = publicState(hub, thread);
  if (!state.allowed) throw appError(409, state.reason);
  if (state.restart) {
    // Kept on the card, so nothing typed is lost while the user restarts the lead.
    card.next_text = text;
    await hub.save(thread);
    throw appError(409, state.restart);
  }
  await hub.enqueue(thread, require('./lead-recipient.js').currentLiveLead(thread).name, `${prefix}[card ${card.id}] next round: ${text}`, 'card', false,
    { followThrough: { card_id: card.id, choice: 'round', round: { source: 'merged', card: card.id, summary: text } },
      onEnqueued: message => { choose(thread, message); delete card.next_text; resolveCard(card, 'user', 'Keep going here'); attribute(); } });
  return { queued: true, text: `next round: ${text}` };
}

// ---- The saved next round (Spec S5b) -------------------------------------------------------------

// Takes back the decision that would have started the saved next round, in the caller's save.
function withdraw(thread, outcome) {
  const next = thread.next_round;
  const record = next.record && findRecord(thread, next.record);
  if (record && record.state !== 'settled') require('./follow-through.js').settle(record, outcome);
  // Not yet given to the lead: it never needs to hear of it.
  else if (next.record && !record) for (const session of thread.sessions || []) {
    if (!session.queue?.some(entry => entry.follow_id === next.record)) continue;
    session.queue = session.queue.filter(entry => entry.follow_id !== next.record);
    (thread.queues ||= {})[session.name] = session.queue;
  }
  if (thread._round_choice?.next === next.card) delete thread._round_choice;
  delete next.record;
}

function dropNext(thread) {
  const next = thread.next_round;
  if (!next) return;
  withdraw(thread, 'stopped');
  delete thread.next_round;
  if (thread.pinned?.next_round?.id === next.card) delete thread.pinned.next_round;
}

// Saves an accepted after-merge choice as the one next round. The caller saves the thread.
function saveNext(thread, { title, work, summary, list, base }, at = new Date().toISOString()) {
  assertOpen(thread, null, list);
  const old = thread.next_round && thread.cards.find(c => c.id === thread.next_round.card);
  dropNext(thread);
  if (old) old.replaced = true;
  const scope = { title, work, summary, ...(list ? { list } : {}), ...(base ? { base } : {}) };
  const card = addCard(thread, { kind: 'next_round', ...scope }, { system: true });
  (thread._round_newest ||= {})['after-merge'] = at;
  thread.next_round = { card: card.id, ...scope };
  thread.pinned.next_round = card;
  // It never replaces a choice the user made.
  if (thread._round_choice) hold(thread, 'passed');
  syncChoices(thread);
  return card;
}

async function removeNext(hub, thread, card, { prefix = '', attribute = () => {} } = {}) {
  if (pending(thread)) throw appError(409, 'the next round is already starting');
  if (card.answered || thread.next_round?.card !== card.id) throw appError(422, 'card is already answered');
  dropNext(thread);
  resolveCard(card, 'user', 'Removed'); attribute();
  syncChoices(thread);
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  if (lead) await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] removed: next round`, 'card');
  else await hub.save(thread);
  return { queued: Boolean(lead), text: 'removed: next round' };
}

// Why the last try did not begin, kept only when it changed so an idle sweep writes nothing.
async function noteRefusal(hub, thread, card, reason, { save = true } = {}) {
  if (!card || thread.next_round?.card !== card || (thread.next_round.waiting ?? null) === (reason ?? null)) return;
  if (reason) thread.next_round.waiting = reason; else delete thread.next_round.waiting;
  if (save) await hub.save(thread);
}

// Its decision went to a lead that is gone, and no queue will carry it on: the record still names that
// lead, or names the new one without having reached it. The app made that decision,
// so it makes it again for the lead that is there now; the old one no longer counts.
function orphaned(thread) {
  const record = findRecord(thread, thread.next_round.record), sessions = thread.sessions || [];
  const gone = record && (!sessions.some(s => s.name === record.lead && s.live) || record.awaiting_recovery && !require('./follow-through.js').withLead(record));
  return Boolean(gone && record.state !== 'settled'
    && !sessions.some(s => s.queue?.some(entry => entry.follow_id === record.id)));
}
const due = thread => Boolean(thread?.next_round && (!thread.next_round.record || orphaned(thread)) && !held(thread) && !thread.archived);

// The round's pull request was closed without merging. The saved round stays; the lead is told once,
// so it can ask the user what to do with it.
async function noteClosed(hub, thread) {
  const next = thread.next_round;
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  if (!lead) return;
  await hub.enqueue(thread, lead.name, `[wc:from app] This round's pull request was closed without merging. The next round "${next.title}" stays saved and starts only after a merge. Ask the user what to do with it.`, 'app', false,
    { onEnqueued: () => { next.closed = true; } });
}

// The one check that starts a saved next round: once everything allows it, the live lead gets the
// decision as if the user had pressed then. GitHub and the machine are asked without the lock.
async function activate(hub, threadId) {
  const before = await hub.thread(threadId);
  if (!due(before)) return;
  const answer = await check(hub, before);
  if (hub.closed) return;
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (!due(thread) || thread.next_round.card !== before.next_round.card) return;
    const next = thread.next_round;
    if (answer.closed && !next.closed) return noteClosed(hub, thread);
    // Open again, or merged after all. An answer that never reached GitHub says neither.
    if (next.closed && !answer.closed && (answer.ok || answer.unmerged)) { delete next.closed; await hub.save(thread); }
    const reason = !answer.ok ? answer.reason : refusal(hub, thread);
    if (reason) return noteRefusal(hub, thread, next.card, answer.unmerged ? null : reason);
    const { card, title, work, summary, list, base } = next;
    const token = require('./follow-through-publication.js').newToken();
    await hub.enqueue(thread, require('./lead-recipient.js').currentLiveLead(thread).name, `[card ${card}] next round: ${title}`, 'card', false,
      { followThrough: { card_id: card, choice: 'round', round: { source: 'next_round', card, title, work, summary, ...(list ? { list } : {}), ...(base ? { base } : {}) } },
        onEnqueued: message => { message.follow_id = token; next.record = token; delete next.waiting; choose(thread, message, { list, next: card }); } });
  });
}

// Tries again soon after something that may let it begin; the sweep covers everything else.
function wake(hub, threadId) {
  if (hub.threadWork?.has('next_round', threadId)) hub.trackDelivery(() => activate(hub, threadId));
}

// Where the saved round stands, for its card and the merged card, from saved facts only. It is
// starting once the lead has the decision, and can be removed until the start itself is pending.
function nextState(hub, thread) {
  const next = thread.next_round;
  if (!next) return null;
  const say = (state, reason = null) => ({ card: next.card, title: next.title, work: next.work, ...(next.list ? { list: next.list } : {}), ...(next.base ? { base: next.base } : {}), state, reason, removable: !pending(thread) });
  if (pending(thread) && thread._round_start.next === next.card) return say('starting');
  const record = next.record && findRecord(thread, next.record);
  if (held(thread)) return say('waiting', `${next.held.why === 'stopped' ? 'it was stopped' : 'another round was chosen first'}; it starts after the next merge`);
  const fresh = !next.record || orphaned(thread);
  if (!fresh && record && !next.waiting) {
    if (over(record)) return say('blocked', 'the lead stopped before starting it');
    if (require('./follow-through.js').withLead(record)) return say('starting');
  }
  if (fresh && !require('./completion-merges.js').landed(thread)) return say('waiting', next.closed ? 'the pull request was closed without merging' : null);
  if (!require('./lead-recipient.js').currentLiveLead(thread)) return say('restart', 'restart the lead to begin');
  const reason = next.waiting || refusal(hub, thread);
  return reason ? say('blocked', reason) : say('waiting', fresh ? null : 'the lead gets it next');
}
module.exports = { assertOffer, assertOpen, assertList, assertChosen, assertNewest, choose, chosen, wake, pressList, pressNext, saveNext, removeNext, due, activate, nextState, syncChoices, savedList, listWaits, start, settleForArchive, sweep, allowed, refusal, check, publicState, begin, settle, finish, result, pending };

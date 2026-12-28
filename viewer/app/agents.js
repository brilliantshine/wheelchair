'use strict';

const { RETIRED_CARD_REASONS } = require('./stall-reasons.js');
const path = require('node:path');
const { currentStatus } = require('./views.js');
const { collectNeeds, resolveThreadStatus } = require('./status.js');
const { publicSession, exactStopped } = require('./sessions.js');
const { publicSteps } = require('./follow-through-publication.js');
const internalAgents = require('./internal-agents.js');
const { hasInheritedPermissionHold } = require('./lead-input.js');
const { briefFallbackTitle, isValidBriefRef } = require('./session-briefs.js');
const liveRestart = require('./live-restart.js');
const { special: specialThread } = require('./assistant.js');
const { POLLING_FACTS } = require('./polling.js');
const { waiting: waitingOnChildren, waitingOnUser } = require('./quiet.js');
const { workingAfterFinish } = require('./native-activity.js');

function displayTitle(session, thread) {
  if (session.role === 'lead') return thread.title;
  if (session.title) return session.title;
  if (session.brief_title) return session.brief_title;
  return briefFallbackTitle(session.brief) || session.role;
}

function activity(session) {
  const steps = publicSteps(session.steps || []);
  const counts = Object.fromEntries(['files', 'shell', 'helpers', 'web', 'starter', 'thinking'].map(k => [k, session.step_counts?.[k] || 0]));
  const trail = [];
  for (const step of steps.slice(-5)) if (trail[trail.length - 1] !== step.kind) trail.push(step.kind);
  const latest = steps.slice(-4).reverse().map(step => ({ label: (step.failed === true ? 'Failed: ' : '') + step.label, at: step.started_at, state: !step.ended_at ? 'running' : step.failed === true ? 'failed' : 'done' }));
  let current = null;
  if (session.live && !session.ended_at) {
    const active = steps.filter(step => !step.ended_at).at(-1);
    if (active) current = { kind: active.kind, label: active.label, since: active.started_at, id: active.id };
    else if (session.turn_started_at && session.turn_started_at > (session.turn_ended_at || '') && !session.turn_ended) {
      const since = steps.filter(step => step.ended_at && step.ended_at >= session.turn_started_at).map(step => step.ended_at).sort().pop() || session.turn_started_at;
      current = { kind: 'thinking', label: 'Thinking', since };
    }
  }
  return { counts, trail, current, latest };
}

// Follow stored links, stopping before a repeated card or sender.
function questionChain(card, cards) {
  const chain = [], seen = new Set();
  let current = card;
  while (current && !seen.has(current.id)) {
    seen.add(current.id); chain.unshift(current);
    current = current.passes_on && cards.find(c => c.id === current.passes_on && c.kind === 'message' && c.asks === true);
  }
  const names = new Set(), unique = [];
  for (const item of chain) { if (names.has(item.session)) break; names.add(item.session); unique.push(item); }
  return unique;
}
function questionFor(session, cards, sessions) {
  const index = cards.findLastIndex(c => c.kind === 'message' && c.asks === true && c.session === session.name && sessions.some(s => s.name === c.to));
  if (index < 0) return null;
  const asked = cards[index];
  if (cards.slice(index + 1).some(c => c.session === asked.to && ((c.kind === 'message' && c.to === session.name) || (c.kind === 'result' && sessions.find(s => s.name === c.session)?.started_by === session.name)))) return null;
  const forwarded = cards.slice(index + 1).filter(c => (c.kind === 'message' && c.passes_on || c.kind === 'question') && questionChain(c, cards).some(h => h.id === asked.id));
  if (forwarded.some(c => c.kind === 'question' && (c.answered || c.retracted_at))) return null;
  const last = forwarded.at(-1) || asked;
  const chain = questionChain(last, cards);
  const start = chain.findIndex(c => c.id === asked.id);
  const trail = chain.slice(start < 0 ? 0 : start).map(c => {
    const line = String(c.kind === 'question' ? c.question : c.text || '').split(/\r?\n/)[0];
    return { who: c.session, at: c.at || c.created_at, text: line.length > 80 ? line.slice(0, 79) + '…' : line };
  });
  const open = forwarded.findLast(c => c.kind === 'question' && !c.answered && !c.retracted_at);
  return { asked_at: asked.at || asked.created_at, to: asked.to, trail, card_id: open?.id || null };
}

const REMOVED_ACCOUNT = 'a removed account';
function accountLabel(accounts, id) {
  const account = accounts.find(a => a.id === id);
  if (!account?.name) return REMOVED_ACCOUNT;
  if (!account.provider || !accounts.some(a => a.name === account.name && a.provider !== account.provider)) return account.name;
  return account.name + ' (' + account.provider + ')';
}
function accountLabels(session, accounts) {
  const name = (id) => accountLabel(accounts, id);
  const last = Array.isArray(session.switches) ? session.switches.at(-1) : null;
  return { account_name: session.account ? name(session.account) : null, moved_from: last && last.from ? name(last.from) : null };
}

function showActivity(hub, thread, node) {
  const current = require('./native-activity').current(hub, thread, node);
  if (current && node.activity) node.activity.current = current;
}

function buildAgents(threads, stages = {}, accounts = [], { hub } = {}) {
  const byId = new Map(threads.map(t => [t.id, t]));
  return threads.filter((thread) => !thread.archived || thread.package).sort((a, b) => String(b.user_at || b.created_at || '').localeCompare(String(a.user_at || a.created_at || ''))).flatMap((thread) => {
    const facts = thread[POLLING_FACTS];
    if (facts) {
      const row = facts.agent && structuredClone(facts.agent);
      if (!row) return [];
      row.stage = stages[thread.id] ?? null;
      row.restart_eligible = Boolean(facts.restartLead?.eligible && !(facts.handoff_op && !hub?.runningHandoffOps?.has(thread.id)));
      const update = node => {
        showActivity(hub, thread, node);
        const ids = facts.accounts[node.name] || {};
        const label = id => accountLabel(accounts, id);
        node.account_name = ids.account ? label(ids.account) : null;
        node.moved_from = ids.moved_from ? label(ids.moved_from) : null;
        for (const child of node.children || []) if (facts.accounts[child.name]) update(child);
      };
      update(row.session);
      for (const [i, position] of (row.succession || []).entries()) { if (position.session.name !== row.session.name) update(position.session); position.account_name = row.succession[i + 1]?.edge_from_previous?.from_account_name || position.session.account_name; }
      row.children = row.session.children;
      if (thread.package) row.package_items = require('./packages.js').itemStates(thread, byId).map(item => { const member = byId.get(item.thread_id); return { item_id: item.item_id, title: item.title, state: item.state, waiting_on: item.waiting_on, thread_id: item.thread_id, lead_name: member?.lead_name || null, stage: item.stage ?? stages[item.thread_id] ?? null, archived: !!member?.archived }; });
      return [row];
    }
    const sessions = thread.sessions || [];
    const leads = sessions.filter(s => s.role === 'lead' && !s.succession_candidate && !s.succession_failed).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    if (!leads.length) return [];
    const edges = thread.lead_succession || [], positions = [], positionByName = new Map();
    for (const session of leads) {
      const edge = edges.find(e => e.to === session.name);
      if (!positions.length || edge) positions.push({ session, edge });
      else positions.at(-1).session = session;
      positionByName.set(session.name, positions.length - 1);
    }
    // The current lead is the newest non-candidate lead (today's root rule), shown in the last position.
    const lead = positions.at(-1).session;
    const leadNames = new Set(leads.map(s => s.name));
    const visible = sessions.filter(s => s.role !== 'lead' || positions.some(p => p.session === s));
    const workRounds = require('./rounds.js'), workRound = workRounds.number(thread);
    const cards = workRounds.currentCards(thread);
    // Review passes start again at 1 in each round of work.
    const passes = list => {
      const review = {};
      for (const card of list) {
        if (card.kind === 'progress' && card.stage === 'review' && ['fixing', 'clean'].includes(card.phase)) {
          review[card.pass] = { found: card.found ?? 0, ...(card.phase === 'clean' ? { clean: true } : {}) };
        }
      }
      return review;
    };
    const review = passes(cards);
    const earlier = Object.fromEntries(workRounds.earlier(thread).map(r => [r.n, passes(workRounds.cardsOf(thread, r.n))]));
    const currentHelpers = new Set(workRounds.currentSessions(thread));
    const needs = collectNeeds({ ...thread, cards });
    const nodes = new Map(visible.map((s) => [s.name, { ...publicSession(s), ...accountLabels(s, accounts), context: s.context || null, activity: activity(s), children: [], has_brief: (typeof s.brief === 'string' && !!s.brief) || isValidBriefRef(s.brief_ref) }]));
    const sessionByName = new Map(visible.map((s) => [s.name, s]));
    const root = nodes.get(lead.name);
    const question_paths = cards.filter(c => c.kind === 'question' && c.passes_on && !c.answered && !c.retracted_at).map(c => questionChain(c, cards).map(h => h.session));
    for (const s of visible) {
      const node = nodes.get(s.name);
      node.question = questionFor(s, cards, sessions);
      delete node.switches; delete node.steps; delete node.pending_ends; delete node.turns; delete node.step_counts;
    }
    for (const s of visible.filter((item) => item.role !== 'lead')) {
      let parent = leadNames.has(s.started_by) ? nodes.get(positions[positionByName.get(s.started_by)].session.name) : nodes.get(s.started_by);
      // A parent chain that loops cannot be attached safely; put its node under the lead.
      const seen = new Set([s.name]); let cursor = s;
      while (cursor && cursor !== lead && !leadNames.has(cursor.started_by)) {
        if (seen.has(cursor.started_by)) { parent = root; break; }
        seen.add(cursor.started_by); cursor = sessions.find((item) => item.name === cursor.started_by);
      }
      (parent && parent !== nodes.get(s.name) ? parent : root).children.push(nodes.get(s.name));
    }
    const counts = { total: 0, working: 0, waiting: 0, not_started: 0, finished: 0, idle: 0 };
    // Internal children hang under the managed session that observed them; they are visible only.
    for (const s of visible) {
      const internal = internalAgents.nodes(s);
      for (const child of internal) { counts.total++; if (child.status === 'working') counts.working++; else if (child.status === 'finished') counts.finished++; else counts.unknown = (counts.unknown || 0) + 1; }
      nodes.get(s.name).children.push(...internal);
    }
    for (const s of visible) {
      const node = nodes.get(s.name);
      if (s.turn_ended !== true && !node.turn_started_at && s.created_at) node.turn_started_at = s.created_at;
      node.children.sort((a, b) => String(a.created_at || a.started_at || '').localeCompare(String(b.created_at || b.started_at || '')));
      const waitingForRestartSlot = s === lead && s.status === 'waiting'
        && thread._live_restart?.phase === 'waiting_slot' && thread._live_restart.replacement_name === s.name;
      let waiting = null;
      if (waitingForRestartSlot) {
        waiting = { label: 'Waiting for account slot' };
      } else if (s.turn_ended === true) {
        const starter = leadNames.has(s.started_by) ? lead : sessions.find((item) => item.name === s.started_by);
        const lastIndex = cards.findLastIndex ? cards.findLastIndex((card) => card.session === s.name) : (() => { for (let i = cards.length - 1; i >= 0; i--) if (cards[i].session === s.name) return i; return -1; })();
        const last = cards[lastIndex];
        if (starter && last?.kind === 'message' && last.asks === true && (last.to === s.started_by || last.to === starter.name) && !cards.slice(lastIndex + 1).some((card) => card.kind === 'message' && (card.session === starter.name || (starter === lead && leadNames.has(card.session))) && card.to === s.name)) {
          waiting = { name: starter.name, label: `Waiting on the ${starter.role}` };
        } else {
          const children = node.children.filter((child) => child.live === true && (child.finished !== true || workingAfterFinish(thread, sessionByName.get(child.name) || child)));
          if (children.length) waiting = { names: children.map((child) => child.name), label: children.length === 1 ? `Waiting on the ${children[0].role}` : `Waiting on ${children.length} agents` };
        }
      }
      node.waiting_on = waiting;
      const activeAfterFinish = workingAfterFinish(thread, s);
      node.state = s.role === 'lead' && s !== lead ? 'superseded' : !s.live || (s.finished === true && !activeAfterFinish) ? 'finished' : waitingForRestartSlot ? 'waiting' : s.status === 'starting' || s.status === 'waiting' ? 'not-started' : s === lead && needs.length ? 'needs-you' : waiting ? 'waiting' : s.turn_ended !== true ? 'working' : 'idle';
      showActivity(hub, thread, node);
      const past = s.role !== 'lead' && !currentHelpers.has(s);
      if (past) node.work_round = workRounds.at(thread, s.created_at)?.n ?? workRound;
      const result = [...(past ? thread.cards || [] : cards)].reverse().find((card) => card.kind === 'result' && card.session === s.name && card.summary);
      node.display_title = displayTitle(s, thread);
      if (s.role !== 'lead' && result) node.result_summary = result.summary;
      if (s.role === 'reviewer' && result) {
        const lines = result.summary.split(/\r?\n/).filter(line => /^(?:RE-RAISE: )?SEVERITY:/.test(line));
        const fields = lines[0]?.replace(/^RE-RAISE: /, '').split(' — ');
        node.report = { findings: lines.length, first: fields ? (fields.length >= 4 ? fields.slice(2, -1) : fields.slice(1)).join(' — ').trim() || null : null };
      }
      if (node.state === 'finished') node.finished_at = s.ended_at || result?.created_at || s.created_at;
      if (node.state === 'finished' && s.role !== 'lead') {
        const recovery = require('./helper-recovery.js').recoveryStatus(thread, s);
        if (recovery) node.helper_recovery = { pending: recovery.pending, state: recovery.state };
      }
      counts.total++; if (node.state === 'superseded') { counts.finished++; counts.superseded = (counts.superseded || 0) + 1; } else counts[node.state === 'needs-you' ? 'waiting' : node.state.replace('-', '_')]++;
    }
    const finished = !sessions.some((s) => s.live === true);
    const finishedAt = sessions.map((s) => s.ended_at).filter(Boolean).sort().pop();
    const restartEligible = !specialThread(thread) && liveRestart.isEligibleLead(thread, lead, { hub });
    const restart = liveRestart.latestOutcome(thread);
    const restartHistory = liveRestart.publicHistory(thread);
    const succession = positions.length > 1 ? positions.map((p, i) => ({ session: nodes.get(p.session.name), superseded_at: i < positions.length - 1 ? (p.session.superseded_at || positions[i + 1].edge?.at || null) : null, account_name: positions[i + 1]?.edge?.from_account?.name || nodes.get(p.session.name).account_name, edge_from_previous: p.edge ? { from_account_name: p.edge.from_account?.name || null, to_account_name: p.edge.to_account?.name || null, at: p.edge.at } : null })) : [];
    return [{ ...(succession.length ? { succession } : {}), ...(thread.package ? { package_items: require('./packages.js').itemStates(thread, byId).map(item => { const member = byId.get(item.thread_id); return { item_id: item.item_id, title: item.title, state: item.state, waiting_on: item.waiting_on, thread_id: item.thread_id, lead_name: member?.lead_name || null, stage: item.stage ?? stages[item.thread_id] ?? null, archived: !!member?.archived }; }) } : {}), ...(thread.archived ? { archived: true, archived_at: thread.archived_at || null, updated_at: thread.updated_at || null } : {}), thread_id: thread.id, thread_title: thread.title, ...require('./rounds.js').labels(thread), lead_name: thread.lead_name, machine: thread.machine, project: thread.multi_repo?.name || path.basename(thread.project || ''), stage: stages[thread.id] ?? null, finished, ...(finished && finishedAt ? { finished_at: finishedAt } : {}), restart_eligible: restartEligible, restart, restart_start_wait: require('./succession.js').gatedStartWait(thread), restart_history: restartHistory, question_paths, rounds: { review, ...(workRound > 1 ? { earlier } : {}) }, asides: (thread.asides || []).filter((a) => a.status === 'open').map((a) => ({ kind: 'aside', id: a.id, number: a.number, display_title: `Side conversation ${a.number}`, state: a.turn || a.pending?.length ? 'working' : 'idle' })), counts, session: root, children: root.children }];
  });
}

async function agents(hub) {
  const allThreads = await hub.pollingThreads();
  const threads = await require('./assistant.js').visible(hub, allThreads);
  const settings = typeof hub.state?.settings === 'function' ? await require('./settings.js').load(hub) : {};
  const stages = Object.fromEntries(await Promise.all(threads.map(async (thread) => [thread.id, resolveThreadStatus(thread, thread.slug ? await currentStatus(hub, thread, { list: true }) : null).key])));
  const leads = buildAgents(threads, stages, settings.accounts || [], { hub });
  const specialThreads = new Map(threads.filter(specialThread).map(thread => [thread.id, thread]));
  await Promise.all(leads.map(async row => {
    const summary = specialThreads.get(row.thread_id);
    if (!summary) return;
    const thread = summary[POLLING_FACTS] ? await hub.threadSnapshot(summary.id).catch(() => null) : summary;
    Object.assign(row, await liveRestart.publicRestartState(hub, thread));
  }));
  const registry = await hub.machines();
  const hubEntry = await hub.state.resolveMachine(registry, 'hub');
  const listings = new Map();
  const machines = await Promise.all(Object.entries(registry).map(async ([machine, entry]) => {
    let reachable = true;
    try { listings.set(entry, await hub.call(machine, '/v1/sessions', 'GET')); } catch { reachable = false; }
    return { machine, reachable, last_seen: hub.machineSeen(machine), hub: !!hubEntry && entry === hubEntry };
  }));
  const stopChecks = await Promise.all(allThreads.map(async (summary) => {
    let thread = summary;
    if (thread.archived || !(thread.assistant && settings.assistant === 'off'
      || thread.project_lead && settings.project_leads === 'off')) return null;
    if (summary[require('./polling.js').POLLING_FACTS]) {
      if (!summary[require('./polling.js').POLLING_FACTS].leadStopCheck) return null;
      thread = await hub.threadSnapshot(summary.id).catch(() => null);
      if (!thread || thread.archived) return null;
    }
    const leadSessions = (thread.sessions || []).filter((session) => session.role === 'lead');
    const lead = leadSessions.at(-1);
    if (!lead) return null;
    const affected = leadSessions.filter((session) => session === lead || session.live || hasInheritedPermissionHold(thread, session));
    const hasRecovery = affected.some((session) =>
      session.queue?.length || thread.queues?.[session.name]?.length
      || (session._permission_stop_requested && hasInheritedPermissionHold(thread, session)));
    if (!hasRecovery) return null;
    const entry = await hub.state.resolveMachine(registry, thread.machine);
    return {
      name: thread.assistant ? 'Personal assistant' : `Project lead for ${path.basename(thread.project || '')}`,
      machine: thread.machine,
      confirmed: affected.every((session) => session.live === false && exactStopped(listings.get(entry), session.name)),
    };
  }));
  const stop_checks = stopChecks.filter(Boolean);
  return { leads, machines, ...(stop_checks.length ? { stop_checks } : {}) };
}

// The thread page's helper strip: the managed, non-lead sessions that are busy or stuck. Read-only.
function helpers(thread, now = Date.now(), hub) {
  // Checked on the record itself: buildAgents keeps archived package coordinators.
  if (!thread || thread.archived) return { helpers: [] };
  const row = buildAgents([thread], {}, [], { hub })[0];
  if (!row) return { helpers: [] };
  const nodes = [], seen = new Set();
  const walk = (node) => {
    if (!node || node.kind === 'internal' || !node.name || seen.has(node.name)) return;
    seen.add(node.name);
    if (node.role !== 'lead') nodes.push(node);
    for (const child of node.children || []) walk(child);
  };
  // Helpers a retired lead started hang under that lead's node, not the current lead's.
  for (const position of row.succession || []) for (const child of position.session.children || []) walk(child);
  for (const child of row.session.children || []) walk(child);
  const cards = (thread.cards || []).filter((c) => c.kind === 'needs' && c.system === true && !c.answered && !c.retracted_at && !c.replaced);
  const out = [];
  for (const node of nodes) {
    const onChildren = Boolean(node.waiting_on?.names);
    if (node.state === 'waiting' && !onChildren) continue;
    const held = node.state === 'not-started' && node.status === 'waiting';
    const confirming = held && !node.waiting_provider && thread.sessions.find(s => s.name === node.name)?.unanswered_start;
    const problem = held && !confirming && node.waiting_kind === 'start_problem' && node.waiting_reason;
    const waitLabel = confirming ? 'Waiting for launch confirmation' : problem || 'Waiting for an account';
    const quietNow = (node.quiet_stage || 0) >= 1 && node.turn_ended === true && !waitingOnChildren(thread, node)
      && !waitingOnUser(thread, node, hub?.quietEscalateMs, now);
    let stuck = null;
    if (!held) {
      const open = cards.find((card) => card.session === node.name && !RETIRED_CARD_REASONS.has(card.reason));
      if (open) stuck = { reason: open.title };
      else if (quietNow) {
        const ended = Date.parse(node.turn_ended_at || node.created_at);
        stuck = { reason: `Quiet ${Number.isFinite(ended) ? Math.max(0, Math.floor((now - ended) / 60000)) : 0}m` };
      }
    }
    if (!(['working', 'not-started', 'waiting'].includes(node.state) || (node.state === 'idle' && stuck))) continue;
    out.push({
      name: node.name, title: node.display_title, role: node.role, state: node.state,
      step: held ? waitLabel : node.activity?.current?.label || node.waiting_on?.label || null,
      since: node.turn_started_at || node.created_at || null, stuck,
      ...(problem ? { waiting_kind: 'start_problem' } : {}),
    });
  }
  out.sort((a, b) => String(a.since || '').localeCompare(String(b.since || '')) || a.name.localeCompare(b.name));
  const lead = require('./native-activity').current(hub, thread, row.session, now);
  return { helpers: out, ...(lead ? { lead_step: { name: row.session.name, label: lead.label } } : {}) };
}

module.exports = { activity, buildAgents, agents, displayTitle, helpers, questionChain };

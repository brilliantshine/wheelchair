'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const {
  DESIGNER_FEEDBACK_MARKER,
  currentLiveLead,
  resolveLeadRecipient,
  isEligibleDesignerFeedback,
} = require('../app/lead-recipient.js');

async function fixture() {
  const dir = await makeDir('restart-routing-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { address: 'local', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: 'local', port: 7374 }));
  const deliveredTargets = [];
  hub.deliver = async (_thread, targetName) => { deliveredTargets.push(targetName); };
  const thread = {
    id: 't'.repeat(12),
    title: 'routing test',
    machine: 'hub',
    project: '/one',
    cli: 'codex',
    sessions: [
      { name: 'lead-1', role: 'lead', live: false, queue: [] },
      { name: 'lead-2', role: 'lead', live: true, queue: [] },
      { name: 'worker-1', role: 'worker', live: true, started_by: 'lead-1', queue: [] },
    ],
    cards: [],
    pinned: {},
    queues: {},
  };
  await hub.state.save(thread);
  return { hub, thread, deliveredTargets };
}

test('same-thread message to stopped lead routes to current live lead and preserves card.to', async () => {
  const { hub, thread, deliveredTargets } = await fixture();
  const card = await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-1',
    kind: 'message',
    to: 'lead-1',
    text: 'need guidance',
    asks: true,
  });
  assert.equal(card.to, 'lead-1');
  const saved = await hub.state.thread(thread.id);
  const oldLead = saved.sessions.find((s) => s.name === 'lead-1');
  const liveLead = saved.sessions.find((s) => s.name === 'lead-2');
  assert.equal(oldLead.queue.length, 0);
  assert.equal(liveLead.queue.length, 1);
  assert.equal(liveLead.queue[0].text, `[wc:from worker-1] [question ${card.id}] need guidance`);
  assert.deepEqual(saved.queues['lead-2'], liveLead.queue);
  assert.deepEqual(deliveredTargets, ['lead-2']);
});

test('same-thread result from retained designer routes to live lead, preserves started_by and queue', async () => {
  const { hub, thread, deliveredTargets } = await fixture();
  const existingItem = { text: 'prior feedback', source: 'session', at: new Date().toISOString() };
  thread.sessions.push({
    name: 'designer-1',
    role: 'designer',
    live: true,
    started_by: 'lead-1',
    queue: [existingItem],
  });
  thread.queues['designer-1'] = [existingItem];
  await hub.state.save(thread);

  await hub.acceptCard({
    thread_id: thread.id,
    session: 'designer-1',
    kind: 'result',
    task: 'mockups',
    outcome: 'done',
    summary: 'updated mockup v2',
  });

  const saved = await hub.state.thread(thread.id);
  const designer = saved.sessions.find((s) => s.name === 'designer-1');
  const oldLead = saved.sessions.find((s) => s.name === 'lead-1');
  const liveLead = saved.sessions.find((s) => s.name === 'lead-2');
  const resultCard = saved.cards.find((card) => card.kind === 'result' && card.session === 'designer-1');
  assert.equal(designer.started_by, 'lead-1');
  assert.equal(designer.finished, true);
  assert.equal(designer.live, true);
  assert.deepEqual(designer.queue, [existingItem]);
  assert.equal(oldLead.queue.length, 0);
  assert.equal(liveLead.queue.length, 1);
  assert.equal(liveLead.queue[0].text, `[wc:from designer-1] result [result-card ${resultCard.id}]: updated mockup v2`);
  assert.deepEqual(saved.queues['lead-2'], liveLead.queue);
  assert.deepEqual(deliveredTargets, ['lead-2']);
});

test('when no live lead exists, message and result stay queued at addressed ended lead', async () => {
  const { hub, thread, deliveredTargets } = await fixture();
  thread.sessions = [
    { name: 'lead-1', role: 'lead', live: false, queue: [] },
    { name: 'worker-1', role: 'worker', live: true, started_by: 'lead-1', queue: [] },
  ];
  await hub.state.save(thread);

  await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-1',
    kind: 'message',
    to: 'lead-1',
    text: 'waiting for restart',
  });
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-1',
    kind: 'result',
    task: 'T1',
    outcome: 'done',
    summary: 'finished while lead down',
  });

  const saved = await hub.state.thread(thread.id);
  const oldLead = saved.sessions.find((s) => s.name === 'lead-1');
  assert.equal(oldLead.queue.length, 2);
  assert.equal(oldLead.queue[0].text, '[wc:from worker-1] waiting for restart');
  assert.equal(oldLead.queue[1].text, '[wc:from worker-1] result: finished while lead down');
  assert.deepEqual(saved.queues['lead-1'], oldLead.queue);
  assert.deepEqual(deliveredTargets, ['lead-1', 'lead-1']);
});

test('non-lead recipient and cross-thread recipient remain unchanged', async () => {
  const { hub, thread, deliveredTargets } = await fixture();
  thread.sessions.push(
    { name: 'sub-lead-1', role: 'sub-lead', live: false, queue: [] },
    { name: 'sub-lead-2', role: 'sub-lead', live: true, queue: [] },
    { name: 'worker-2', role: 'worker', live: true, started_by: 'sub-lead-1', queue: [] },
  );
  const other = {
    id: 'o'.repeat(12),
    title: 'other',
    machine: 'hub',
    project: '/one',
    cli: 'codex',
    sessions: [
      { name: 'other-lead-1', role: 'lead', live: false, queue: [] },
      { name: 'other-lead-2', role: 'lead', live: true, queue: [] },
    ],
    cards: [],
    pinned: {},
    queues: {},
  };
  await hub.state.save(thread);
  await hub.state.save(other);

  await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-2',
    kind: 'message',
    to: 'sub-lead-1',
    text: 'for sub-lead-1',
  });
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-2',
    kind: 'result',
    task: 'T2',
    outcome: 'done',
    summary: 'sub-lead task done',
  });

  const saved = await hub.state.thread(thread.id);
  assert.equal(saved.sessions.find((s) => s.name === 'sub-lead-1').queue.length, 2);
  assert.equal(saved.sessions.find((s) => s.name === 'sub-lead-2').queue.length, 0);
  assert.equal(saved.sessions.find((s) => s.name === 'lead-2').queue.length, 0);
  assert.deepEqual(deliveredTargets, ['sub-lead-1', 'sub-lead-1']);

  const peer = await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-2',
    kind: 'message',
    to: 'other-lead-1',
    text: 'cross thread ping',
  });
  assert.equal(peer.to, 'other-lead-1');
  const savedOther = await hub.state.thread(other.id);
  assert.equal(savedOther.sessions.find((s) => s.name === 'other-lead-2').queue.length, 1);
  assert.equal(savedOther.sessions.find((s) => s.name === 'other-lead-2').queue[0].text, `[wc:from lead-2] [thread ${thread.id}: routing test] cross thread ping`);
});

test('designer feedback marker is recorded at enqueue time only for eligible current lead to live designer', async () => {
  const { hub, thread } = await fixture();
  thread.sessions.push(
    { name: 'designer-live', role: 'designer', live: true, finished: true, started_by: 'lead-1', queue: [] },
    { name: 'designer-dead', role: 'designer', live: false, finished: true, started_by: 'lead-1', queue: [] },
  );
  thread.sessions.find((s) => s.name === 'worker-1').finished = true;
  await hub.state.save(thread);

  // Eligible: current live lead (lead-2) -> live designer (designer-live)
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-2',
    kind: 'message',
    to: 'designer-live',
    text: 'adjust header spacing',
  });
  // Ineligible: ended lead (lead-1) -> live designer
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-1',
    kind: 'message',
    to: 'designer-live',
    text: 'stale lead message',
  });
  // Ineligible: worker -> live designer
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'worker-1',
    kind: 'message',
    to: 'designer-live',
    text: 'worker note',
  });
  // Ineligible: current live lead -> worker (not designer)
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-2',
    kind: 'message',
    to: 'worker-1',
    text: 'worker feedback',
  });
  // Ineligible: current live lead -> stopped designer
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-2',
    kind: 'message',
    to: 'designer-dead',
    text: 'too late',
  });

  const saved = await hub.state.thread(thread.id);
  const designerLive = saved.sessions.find((s) => s.name === 'designer-live');
  assert.equal(designerLive.finished, true);
  assert.equal(designerLive.queue.length, 3);
  assert.equal(designerLive.queue[0][DESIGNER_FEEDBACK_MARKER], true);
  assert.equal(designerLive.queue[1][DESIGNER_FEEDBACK_MARKER], false);
  assert.equal(designerLive.queue[2][DESIGNER_FEEDBACK_MARKER], false);
  assert.equal(Object.hasOwn(saved.sessions.find((s) => s.name === 'worker-1').queue[0], DESIGNER_FEEDBACK_MARKER), false);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-dead').queue[0][DESIGNER_FEEDBACK_MARKER], false);
});

test('lead-recipient helper contract handles superseded live leads and missing sessions', () => {
  const thread = {
    sessions: [
      { name: 'lead-1', role: 'lead', live: true },
      { name: 'lead-2', role: 'lead', live: true },
      { name: 'lead-0', role: 'lead', live: false },
      { name: 'designer-1', role: 'designer', live: true },
      { name: 'sub-1', role: 'sub-lead', live: false },
    ],
  };
  assert.equal(currentLiveLead(thread)?.name, 'lead-2');
  assert.equal(resolveLeadRecipient(thread, 'lead-0'), 'lead-2');
  assert.equal(resolveLeadRecipient(thread, 'lead-1'), 'lead-1');
  assert.equal(resolveLeadRecipient(thread, 'sub-1'), 'sub-1');
  assert.equal(resolveLeadRecipient(thread, 'missing'), 'missing');
  assert.equal(isEligibleDesignerFeedback(thread, thread.sessions[1], thread.sessions[3]), true);
  assert.equal(isEligibleDesignerFeedback(thread, thread.sessions[0], thread.sessions[3]), false);
});

test('delivered eligible designer feedback reopens across sender restart while late historical message does not', async () => {
  const { hub, thread } = await fixture();
  const submitCalls = [];
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    submitCalls.push({ route, body });
    return { ok: true };
  };
  thread.sessions.push({
    name: 'designer-1',
    role: 'designer',
    live: true,
    ready: true,
    turn_ended: true,
    finished: true,
    started_by: 'lead-1',
    queue: [],
  });
  await hub.state.save(thread);

  // Eligible feedback from current live lead (lead-2)
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-2',
    kind: 'message',
    to: 'designer-1',
    text: 'revise layout',
  });
  // Late message from stopped historical starter (lead-1) -> marked reopen_designer: false
  await hub.acceptCard({
    thread_id: thread.id,
    session: 'lead-1',
    kind: 'message',
    to: 'designer-1',
    text: 'stale lead-1 feedback',
  });

  // Sender lead-2 restarts into lead-3 before delivery
  let saved = await hub.state.thread(thread.id);
  saved.sessions.find((s) => s.name === 'lead-2').live = false;
  saved.sessions.push({ name: 'lead-3', role: 'lead', live: true, queue: [] });
  // Deliver stale lead-1 message first -> must deliver but NOT reopen designer
  const d1 = saved.sessions.find((s) => s.name === 'designer-1');
  const [eligibleMsg, staleMsg] = d1.queue;
  d1.queue = [staleMsg];
  saved.queues['designer-1'] = d1.queue;
  await hub.state.save(saved);

  const sessions = require('../app/sessions.js');
  {
    const t = await hub.thread(thread.id);
    await sessions.deliver(hub, t, t.sessions.find((s) => s.name === 'designer-1'));
  }
  saved = await hub.state.thread(thread.id);
  assert.equal(submitCalls.length, 1);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-1').finished, true);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-1').started_by, 'lead-1');

  // Now deliver eligibleMsg (marked reopen_designer: true) -> must reopen even though lead-2 is dead and started_by is lead-1
  const d2 = saved.sessions.find((s) => s.name === 'designer-1');
  d2.turn_ended = true;
  d2.queue = [eligibleMsg];
  saved.queues['designer-1'] = d2.queue;
  await hub.state.save(saved);

  {
    const t = await hub.thread(thread.id);
    await sessions.deliver(hub, t, t.sessions.find((s) => s.name === 'designer-1'));
  }
  saved = await hub.state.thread(thread.id);
  assert.equal(submitCalls.length, 2);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-1').finished, false);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-1').started_by, 'lead-1');

  // Legacy entry without reopen_designer marker falls back to started_by prefix
  const d3 = saved.sessions.find((s) => s.name === 'designer-1');
  d3.finished = true;
  d3.turn_ended = true;
  d3.queue = [{ text: '[wc:from lead-1] legacy feedback', source: 'session', at: new Date().toISOString() }];
  saved.queues['designer-1'] = d3.queue;
  await hub.state.save(saved);

  {
    const t = await hub.thread(thread.id);
    await sessions.deliver(hub, t, t.sessions.find((s) => s.name === 'designer-1'));
  }
  saved = await hub.state.thread(thread.id);
  assert.equal(saved.sessions.find((s) => s.name === 'designer-1').finished, false);
});

test('child report, turn-failed, and session-ended notices route via resolveLeadRecipient without mutating started_by', async () => {
  const { hub, thread, deliveredTargets } = await fixture();
  thread.sessions.push(
    { name: 'verifier-1', role: 'verifier', live: true, started_by: 'lead-1', queue: [] },
    { name: 'worker-child', role: 'worker', live: true, started_by: 'lead-1', queue: [] },
    { name: 'sub-1', role: 'sub-lead', live: false, queue: [] },
    { name: 'sub-2', role: 'sub-lead', live: true, queue: [] },
    { name: 'researcher-1', role: 'researcher', live: true, started_by: 'sub-1', queue: [] },
  );
  await hub.state.save(thread);

  // Verifier report routes to live lead-2, preserving started_by
  await hub.event({
    thread_id: thread.id,
    session: 'verifier-1',
    type: 'turn-ended',
    'last-assistant-message': 'VERDICT: CLEAN',
    delivery_id: 'ver-rep-1',
  });
  let saved = await hub.state.thread(thread.id);
  assert.equal(saved.sessions.find((s) => s.name === 'verifier-1').started_by, 'lead-1');
  assert.ok(saved.sessions.find((s) => s.name === 'lead-2').queue.some((m) => m.text.includes('VERDICT: CLEAN')));

  // Child turn-failed routes to live lead-2
  await hub.event({
    thread_id: thread.id,
    session: 'worker-child',
    type: 'turn-failed',
    error: 'boom',
    delivery_id: 'w-fail-1',
  });
  saved = await hub.state.thread(thread.id);
  assert.equal(saved.sessions.find((s) => s.name === 'worker-child').started_by, 'lead-1');
  assert.ok(saved.sessions.find((s) => s.name === 'lead-2').queue.some((m) => m.text.includes("worker-child's turn failed: boom")));

  // Researcher started by stopped sub-1 still routes to live sub-2 (preserves researcher->sub-lead routing)
  await hub.event({
    thread_id: thread.id,
    session: 'researcher-1',
    type: 'turn-ended',
    'last-assistant-message': 'Research notes',
    delivery_id: 'res-rep-1',
  });
  saved = await hub.state.thread(thread.id);
  assert.ok(saved.sessions.find((s) => s.name === 'sub-2').queue.some((m) => m.text.includes('Research notes')));

  // Child session-ended notice via pollDead routes to live lead-2
  hub.call = async (_machine, route) => {
    if (route === '/v1/sessions') {
      return [
        { name: 'lead-2', managed: true, running: true },
        { name: 'worker-1', managed: true, running: true },
        { name: 'sub-2', managed: true, running: true },
        { name: 'worker-child', managed: true, status: 'stopped', running: false, end_reason: 'crashed' },
      ];
    }
    return {};
  };
  const { waitForHubEffect } = require('./helpers/app.js');
  saved = await waitForHubEffect(async () => {
    await require('../app/sessions.js').pollDead(hub);
    const current = await hub.state.thread(thread.id);
    return !current.sessions.find(s => s.name === 'worker-child').live && current;
  }, 'the stopped child to be recorded');
  assert.equal(saved.sessions.find((s) => s.name === 'worker-child').started_by, 'lead-1');
  assert.ok(saved.sessions.find((s) => s.name === 'lead-2').queue.some((m) => m.text.includes('worker-child ended: crashed')));
});

// --- Planning drafts across lead replacement (responsive-lead-planning S3) -------------

const planning = require('../app/planning.js');
const threads = require('../app/threads.js');

function drafting({ inherited = [], result = true } = {}) {
  const notice = { id: 'n1', source: 'result', text: '[wc:from sub-1] [planning-notice] planning result r1 (done).', at: '2026-01-01T00:00:00Z', planning: { kind: 'result', session: 'sub-1', result: 'r1' } };
  const lead = { name: 'lead-2', role: 'lead', live: true, ready: true, turn_ended: true, queue: [] };
  const old = { name: 'lead-1', role: 'lead', live: false, queue: [...inherited, notice] };
  const sub = { name: 'sub-1', role: 'sub-lead', purpose: 'planning', live: false, started_by: 'lead-1', attempt_id: 'a1', queue: [],
    planning: { launch: 'launched', input_commit: 'c'.repeat(40), noticed: 'lead-1', ...(result ? { result: { id: 'r1', outcome: 'done', summary: 'SUMMARY-ZEBRA', report: 'DRAFT-PLATYPUS', at: '2026-01-01T00:00:00Z' } } : {}) } };
  const thread = { id: 't'.repeat(12), project: '/one', machine: 'hub', cards: [], pinned: {}, sessions: [old, lead, sub], queues: { 'lead-1': old.queue, 'lead-2': lead.queue } };
  return { thread, lead, old, sub, hub: { root: '/root' } };
}
const adoptions = (lead) => lead.queue.filter((entry) => entry.planning?.kind === 'adopt');

test('an inherited correction is handled before a replacement lead is asked to adopt a draft', () => {
  const correction = { id: 'u1', source: 'user', text: 'keep the old name', at: '2026-01-01T00:00:01Z' };
  const { thread, lead, hub } = drafting({ inherited: [correction] });
  threads.migrateEndedLeadQueues(hub, thread, lead);
  assert.deepEqual(lead.queue.map((entry) => entry.source), ['context', 'user'], 'the early notice does not jump the correction');
  assert.match(lead.queue[0].text, /"planning_assignments":\[\{"session":"sub-1"/);
  assert.doesNotMatch(lead.queue[0].text, /DRAFT-PLATYPUS|SUMMARY-ZEBRA/);
  assert.equal(planning.adopt(hub, thread), false, 'context still queued');
  lead.queue.shift();
  lead.turn_ended = false;
  assert.equal(planning.adopt(hub, thread), false, 'context turn running');
  lead.turn_ended = true;
  assert.equal(planning.adopt(hub, thread), false, 'correction still queued');
  lead.queue.shift();
  lead.turn_ended = false;
  assert.equal(planning.adopt(hub, thread), false, 'correction turn running');
  lead.turn_ended = true;
  assert.equal(planning.needsWork(thread), true);
  assert.equal(planning.adopt(hub, thread), true);
  assert.equal(adoptions(lead).length, 1);
  lead.queue.length = 0;
  assert.equal(planning.adopt(hub, thread), false, 'once per replacement lead');
  assert.equal(planning.needsWork(thread), false);
});

test('an unresolved planning notice stays for its receipt and holds back adoption', () => {
  const { thread, lead, old, hub } = drafting();
  Object.assign(old.queue[0], { submit_id: 's1', _lead_input: { protocol: 'enrolled', state: 'unknown', session: 'lead-1' } });
  thread.lead_succession = [{ from: 'lead-1', to: 'lead-2' }];
  threads.migrateEndedLeadQueues(hub, thread, lead);
  assert.equal(old.queue.length, 1);
  lead.queue.length = 0;
  assert.equal(planning.adopt(hub, thread), false);
  old.queue.length = 0;
  assert.equal(planning.adopt(hub, thread), true);
});

test('a closed or missing draft is never offered to a replacement lead', () => {
  const closed = drafting();
  closed.sub.planning.closed = { as: 'set-aside' };
  assert.equal(planning.adopt(closed.hub, closed.thread), false);
  const lost = drafting({ result: false });
  assert.equal(planning.adopt(lost.hub, lost.thread), false);
  assert.equal(planning.metadata(lost.sub).state, 'lost');
});

test('a result that lands while a replacement lead is still on inherited input waits', () => {
  const { thread, lead, sub, hub } = drafting({ result: false });
  Object.assign(sub, { live: true });
  delete sub.planning.noticed;
  thread.sessions[0].queue = [{ id: 'u1', source: 'user', text: 'keep the old name', at: '2026-01-01T00:00:01Z' }];
  threads.migrateEndedLeadQueues(hub, thread, lead);
  lead.queue.shift();
  const accepted = planning.acceptResult(hub, thread, sub, { task: 'planning', outcome: 'done', summary: 'Ready.', report: 'Text.' }, 'r2');
  assert.equal(accepted.targetName, null);
  assert.deepEqual(lead.queue.map((entry) => entry.source), ['user']);
  lead.queue.shift();
  assert.equal(planning.adopt(hub, thread), true);
  assert.equal(adoptions(lead).length, 1);
});

test('only the current live lead reads, closes or supersedes a draft after succession', async () => {
  const { thread, old, lead, hub } = drafting();
  old.live = true;
  thread.active_lead = 'lead-2';
  assert.equal(planning.lookup(thread, lead, 'r1').report, 'DRAFT-PLATYPUS');
  assert.throws(() => planning.lookup(thread, old, 'r1'), /only the current lead/);
  await assert.rejects(planning.closeRequest(hub, thread, old, 'r1', 'adopted'), /only the current lead/);
  await assert.rejects(planning.supersede(hub, thread, old, 'sub-1'), /only the current lead/);
});

const draft = { task: 'planning', outcome: 'done', summary: 'Ready.', report: 'Text.' };
const sources = (lead) => lead.queue.map((entry) => entry.source);

test('new messages on a replacement lead never hold back a later result', () => {
  const { thread, lead, sub, hub } = drafting({ result: false });
  Object.assign(sub, { live: true });
  delete sub.planning.noticed;
  thread.sessions[0].queue = [];
  threads.migrateEndedLeadQueues(hub, thread, lead);
  lead.queue.shift();
  assert.equal(planning.adopt(hub, thread), true, 'inheritance ends with no draft waiting');
  lead.turn_ended = false;
  lead.queue.push({ id: 'new', source: 'user', text: 'a new question', at: '2026-01-01T00:00:02Z' });
  assert.equal(planning.acceptResult(hub, thread, sub, draft, 'r2').targetName, 'lead-2');
  assert.deepEqual(sources(lead), ['user', 'result']);
});

test('a gated restart still counts its predecessor messages and held context as inherited', () => {
  const { thread, lead, hub } = drafting({ inherited: [{ id: 'u1', source: 'card', text: '[card c1] picked: A', at: '2026-01-01T00:00:01Z' }] });
  threads.migrateEndedLeadQueues(hub, thread, lead, null, { contextEntry: false });
  lead.init_gate = { submit_id: 'init', state: 'pending', restart_entry: { id: 'ctx', source: 'context', restart_context: true, text: 'context' } };
  assert.equal(planning.adopt(hub, thread), false, 'initializing');
  require('../app/succession.js').applyInitializationEvent(thread, lead, { type: 'turn-ended' }, { appliedTurnEnd: true, receiptSubmitId: 'init' });
  assert.deepEqual(sources(lead), ['context', 'card']);
  assert.equal(planning.adopt(hub, thread), false, 'context and card answer still queued');
  lead.queue.shift();
  assert.equal(planning.adopt(hub, thread), false, 'card answer still queued');
  lead.queue.shift();
  assert.equal(planning.adopt(hub, thread), true);
  assert.equal(adoptions(lead).length, 1);
});

test('input a predecessor releases late is inherited, and adoption waits for it to move', () => {
  const { thread, lead, old, hub } = drafting();
  old.queue.length = 0;
  threads.migrateEndedLeadQueues(hub, thread, lead);
  lead.queue.length = 0;
  // Its receipt settled as unsent, and the sweep has not moved it yet.
  old.queue = [{ id: 'late', source: 'user', text: 'late', at: '2026-01-01T00:00:01Z' }];
  assert.equal(planning.adopt(hub, thread), false);
  require('../app/sessions.js').migrateSettledEndedLeadQueues(hub, thread);
  assert.deepEqual(lead.queue.map((entry) => entry.id), ['late']);
  assert.equal(planning.adopt(hub, thread), false, 'the released message is still queued');
  lead.queue.shift();
  assert.equal(planning.adopt(hub, thread), true);
});

test('the first newer delivery ends the inheritance even when no turn end announced it', async () => {
  const { thread, lead, sub } = drafting({ result: false });
  const { hub } = await fixture();
  Object.assign(thread, { sent: [], delivered_ids: [], asides: [] });
  Object.assign(lead, { inheriting: true, queue: [{ id: 'new', source: 'user', text: 'a new question', at: '2026-01-01T00:00:02Z' }] });
  thread.queues = { 'lead-2': lead.queue };
  thread.sessions[0].queue = [];
  hub.call = async () => ({ ok: true });
  assert.equal(await require('../app/sessions.js').deliver(hub, thread, lead), true);
  assert.equal(lead.inheriting, undefined);
  Object.assign(sub, { live: true });
  delete sub.planning.noticed;
  assert.equal(planning.acceptResult(hub, thread, sub, draft, 'r2').targetName, 'lead-2');
});

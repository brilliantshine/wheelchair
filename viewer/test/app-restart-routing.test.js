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
  const childIdentity = { name: 'worker-child', session_instance: 'child-instance', pane_generation: 1 };
  thread.sessions.push(
    { name: 'verifier-1', role: 'verifier', live: true, started_by: 'lead-1', queue: [] },
    { ...childIdentity, role: 'worker', live: true, started_by: 'lead-1', queue: [] },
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

  // A child's first failed turn is its own to carry on; the second is told to live lead-2
  const fail = (delivery_id) => hub.event({ thread_id: thread.id, session: 'worker-child', type: 'turn-failed', error: 'boom', delivery_id });
  const told = (t) => t.sessions.find((s) => s.name === 'lead-2').queue.filter((m) => m.text.includes('worker-child is stuck: its turn failed')).length;
  await fail('w-fail-1');
  saved = await hub.state.thread(thread.id);
  assert.equal(told(saved), 0);
  assert.equal(saved.sessions.find((s) => s.name === 'worker-child').queue.length, 1);
  await fail('w-fail-2');
  saved = await hub.state.thread(thread.id);
  assert.equal(saved.sessions.find((s) => s.name === 'worker-child').started_by, 'lead-1');
  assert.equal(told(saved), 1);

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
        { ...childIdentity, thread_id: thread.id, managed: true, status: 'stopped', running: false, end_reason: 'crashed' },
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
  const child = saved.sessions.find(s => s.name === childIdentity.name);
  assert.equal(child.status, 'ended');
  assert.equal(child._helper_recovery.owner.name, 'lead-2');
  assert.deepEqual(child._helper_recovery.items.filter(item => item.type === 'exit').map(({ type, reason }) => ({ type, reason })),
    [{ type: 'exit', reason: 'crashed' }]);
  assert.ok(saved.sessions.find(s => s.name === 'lead-2').queue.some(
    m => m.source === 'helper_recovery_notice' && m.about === child.name && m.private === true));
});

test('a good turn end renews the one carry-on, and a failure a new turn cannot fix goes straight to the starter', async () => {
  for (const [label, extra, stalled] of [['plain', {}, false], ['sign-in', { native_auth_failed: true }, true],
    ['context', { native_context_failed: true }, true]]) {
    const { hub, thread } = await fixture();
    thread.sessions.push({ name: 'child', role: 'worker', live: true, started_by: 'lead-1', queue: [] });
    await hub.state.save(thread);
    let n = 0;
    const send = (type, more = {}) => hub.event({ thread_id: thread.id, session: 'child', type, delivery_id: `${label}-${n++}`, ...more });
    const read = async () => { const t = await hub.state.thread(thread.id); return { child: t.sessions.find(s => s.name === 'child'), lead: t.sessions.find(s => s.name === 'lead-2') }; };
    await send('turn-failed', { error: 'boom', ...extra });
    let { child, lead } = await read();
    const carried = () => child.queue.filter(q => q.text.includes('Carry on from where you stopped')).length;
    assert.equal(carried(), label === 'plain' ? 1 : 0, label);
    assert.equal(lead.queue.some(q => q.text.includes("child's turn failed: boom")), label !== 'plain', label);
    assert.equal(child._stall?.reason, stalled ? 'turn_failed' : undefined, label);
    if (label !== 'plain') continue;
    await send('turn-ended');
    ({ child } = await read()); assert.equal(child._carry_on_at, undefined);
    await send('turn-failed', { error: 'boom' });
    ({ child } = await read()); assert.equal(carried(), 2); assert.equal(child._stall, undefined);
    await send('turn-failed', { error: 'boom' });
    ({ child, lead } = await read()); assert.equal(carried(), 2); assert.equal(child._stall.reason, 'turn_failed');
    assert.equal(lead.queue.filter(q => q.text.includes('child is stuck: its turn failed (boom)')).length, 1);
  }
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

test('pending restart guards project lead background starts and queue consolidation', async () => {
  const { hub, thread } = await fixture();
  const projectLead = require('../app/project-lead.js');
  thread.project_lead = true;
  thread.sessions[0].queue = [{ id: 'pending', source: 'user', text: 'wait' }];
  thread.sessions[1].live = false;
  thread._queued_start = { name: 'lead-2', first: false };
  thread._live_restart = { state: 'pending', expected_lead: 'lead-1' };
  await hub.save(thread);
  const before = structuredClone(thread);
  await projectLead.startQueued(hub, thread);
  assert.deepEqual(await projectLead.recover(hub, thread.id), { started: false, reason: 'not-eligible' });
  assert.equal(await projectLead.startLead(hub, thread), undefined);
  assert.equal(projectLead.consolidateQueues(thread), false);
  assert.deepEqual(thread, before);
  assert.deepEqual((await hub.thread(thread.id)).sessions, before.sessions);
});

test('special live migration preserves open cards and annotates queued answers', async () => {
  for (const kind of ['assistant', 'project_lead']) {
    const { hub, thread } = await fixture();
    thread[kind] = true;
    thread.cards = [{ id: 'answered', kind: 'question', question: 'Choose one', answered_action: 'answer', answered_value: 'yes' }, { id: 'open', kind: 'needs', body: 'Need a choice' }];
    const old = thread.sessions[0];
    const replacement = thread.sessions[1];
    old.queue = [{ id: 'answer', source: 'card', text: '[card answered] yes', at: new Date().toISOString() }];
    thread.queues[old.name] = old.queue;
    require('../app/threads.js').migrateEndedLeadQueues(hub, thread, replacement);
    const answer = replacement.queue.find(item => item.id === 'answer');
    assert.ok(answer);
    assert.match(answer.text, /decision:.*Choose one/);
    assert.equal(thread.cards.find(card => card.id === 'open').answered, undefined);
  }
});

test('pending restart skips auto-group and holds direct project lead messages', async () => {
  const { hub, thread } = await fixture();
  const settings = require('../app/settings.js');
  const projectLead = require('../app/project-lead.js');
  const { emptyThread } = require('../app/threads.js');
  await settings.update(hub, value => { value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  thread.project_lead = true;
  thread._live_restart = { state: 'pending', expected_lead: 'lead-1' };
  await hub.save(thread);
  await hub.save(emptyThread({ machine: 'hub', project: '/one' }));
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project: '/one', name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project: '/one' }), stub: true };
  await hub.save(stub);
  assert.deepEqual(await projectLead.requestAutoGroup(hub, stub), { requested: false, reason: 'not-eligible' });
  let remembered;
  const result = await projectLead.message(hub, thread, 'held direct', [], { remember: item => { remembered = item.id; } });
  assert.equal(result.id, remembered);
  assert.equal((await hub.thread(thread.id)).sessions[0].queue[0].id, remembered);
});

// Small live-restart machine double: stop is held until the message is saved,
// then the public restart route and normal receipt inspection perform adoption.
async function specialRestartFixture(kind) {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const dir = await makeTemp('special-restart-routing-');
  const hub = new Hub({ stateDir: path.join(dir, 'state'), root: path.resolve(__dirname, '../..'), codeVersion: 'commit-1' });
  await hub.state.init();
  await fs.writeFile(path.join(hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: 7374, secret: 'sec' } }));
  await require('../app/settings.js').update(hub, value => { value.assistant = 'on'; value.project_leads = 'on'; });
  const machine = { sessions: new Map(), calls: [], stopCount: 0 };
  hub.client.call = async (machineName, route, method, body) => {
    machine.calls.push({ machine: machineName, route, method, body: body && structuredClone(body) });
    if (route === '/v1/status' && method === 'GET') return {
      version: 'commit-1', live_restart: 1,
      claude: { installed: true, logged_in: true }, codex: { installed: true, logged_in: true },
      accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }, { id: 'default-gpt', cli: 'codex', logged_in: true }],
      sessions: [...machine.sessions.values()].map(entry => ({ ...entry, managed: true, running: true })),
    };
    if (route === '/v1/sessions' && method === 'GET') return [...machine.sessions.values()].map(entry => ({ ...entry, managed: true, running: true }));
    if (route === '/v1/sessions' && method === 'POST') {
      const entry = { name: body.name, role: body.role, thread_id: body.thread_id, restart_attempt: body.restart_attempt,
        cli: body.cli, account: body.account?.id || 'default-claude', model: body.model ?? null, status: 'ready', worktree: body.worktree || '/tmp/wt' };
      machine.sessions.set(entry.name, entry);
      return entry;
    }
    if (route.endsWith('/restart') && method === 'POST') {
      const name = decodeURIComponent(route.split('/')[3]);
      if (body.action === 'stop') return { state: ++machine.stopCount === 1 ? 'running' : 'stopped' };
      if (body.action === 'inspect') {
        const entry = machine.sessions.get(name);
        return entry ? { state: 'running', session: structuredClone(entry) } : { state: 'absent' };
      }
      if (body.action === 'retire') { machine.sessions.delete(name); return { state: 'retired' }; }
    }
    if (route.startsWith('/v1/lead-input/')) throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    if (route.endsWith('/submit') && method === 'POST') return { ok: true };
    return {};
  };
  hub.client.prepareCall = async (machine, route, method, body) => async () => {
    const result = await hub.client.call(machine, route, method, body);
    await hub.markMachineSeen(machine);
    return result;
  };
  const now = new Date().toISOString();
  const old = { name: 'wc-t1-lead', role: 'lead', token: 'old-token', cli: 'claude', provider: 'claude', account: 'default-claude',
    status: 'ready', live: true, ready: true, launch_confirmed: true, turn_ended: true, created_at: now,
    queue: [{ id: 'answered-entry', source: 'card', text: '[card answered] yes', at: now }] };
  const thread = { id: 't1', title: 'Special restart', machine: 'hub', project: kind === 'assistant' ? null : '/tmp/proj', worktree: null,
    provider: 'claude', cli: 'claude', created_at: now, user_at: now, [kind]: true, project_lead_generation: 0,
    cards: [{ id: 'answered', kind: 'question', question: 'Choose one', answered: true, answered_action: 'answer', answered_value: 'yes' },
      { id: 'open', kind: 'needs', body: 'Still open' }], pinned: {}, sent: [], queues: { [old.name]: old.queue }, sessions: [old] };
  await hub.save(thread);
  return { hub, machine, thread };
}

async function specialRestartApi(hub, urlPath, body) {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/hub.js');
  const url = new URL(`http://localhost/wheelchair/api${urlPath}`);
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
  let status, result;
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(data) { result = JSON.parse(data); } };
  try { await handle(hub, request, response, url); }
  catch (error) { status = error.status || 500; result = { error: error.message }; }
  return { status, body: result };
}

async function waitForRestartEffect(check) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for replacement delivery');
}

for (const kind of ['assistant', 'project_lead']) {
  test(`${kind} holds a receipt through live replacement and retains open and answered cards`, { timeout: 20000 }, async () => {
    const { hub, machine, thread } = await specialRestartFixture(kind);
    const old = thread.sessions[0].name;
    const restart = await specialRestartApi(hub, '/threads/t1/restart', { expected_lead: old, attempt_id: `held-${kind}` });
    assert.equal(restart.status, 200, JSON.stringify(restart.body));
    assert.equal(restart.body.state, 'pending');
    const message = await specialRestartApi(hub, '/threads/t1/messages', { text: 'hold through swap', client_id: 'held-through-swap' });
    assert.equal(message.status, 202, JSON.stringify(message.body));
    assert.deepEqual(await specialRestartApi(hub, '/threads/t1/messages', { text: 'hold through swap', client_id: 'held-through-swap' }), message);
    const held = await hub.thread(thread.id);
    assert.equal(held.sessions[0].queue.filter(item => item.id === message.body.id).length, 1);
    assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 0);
    assert.equal(machine.calls.filter(call => call.route.endsWith('/submit')).length, 0);

    await require('../app/live-restart.js').reconcileThread(hub, thread.id);
    let saved = await hub.thread(thread.id);
    assert.equal(saved._live_restart.state, 'succeeded');
    const replacement = saved.sessions.find(session => session.name === saved._live_restart.replacement);
    assert.ok(replacement?.live);
    assert.equal(saved.sessions.find(session => session.name === old).live, false);
    assert.equal(replacement.queue.filter(item => item.id === message.body.id).length, 1);
    const answer = replacement.queue.find(item => item.id === 'answered-entry');
    assert.ok(answer);
    assert.match(answer.text, /decision:.*Choose one/);
    assert.equal(saved.cards.find(card => card.id === 'open').answered, undefined);
    assert.equal(saved.cards.find(card => card.id === 'open').retracted_at, undefined);

    // End the initial replacement turn and then the card-answer turn, allowing
    // the ordinary delivery pump to submit the same queued message.
    for (let i = 0; i < 3; i++) {
      await hub.event({ thread_id: thread.id, session: replacement.name, type: 'turn-ended', delivery_id: `replacement-end-${i}` });
      await require('../app/sessions.js').retryQueues(hub);
      if (machine.calls.some(call => call.route.endsWith('/submit') && call.body?.text?.includes('hold through swap'))) break;
    }
    await waitForRestartEffect(() => machine.calls.some(call => call.route.endsWith('/submit') && call.body?.text?.includes('hold through swap')));
    const deliveries = machine.calls.filter(call => call.route.endsWith('/submit') && call.body?.text?.includes('hold through swap'));
    assert.equal(deliveries.length, 1);
    assert.match(deliveries[0].route, new RegExp(`/sessions/${replacement.name}/submit$`));
    saved = await hub.thread(thread.id);
    assert.equal(saved.sessions.find(session => session.name === old).queue.some(item => item.id === message.body.id), false);
    assert.deepEqual(await specialRestartApi(hub, '/threads/t1/messages', { text: 'hold through swap', client_id: 'held-through-swap' }), message);
  });
}

test('roster reconciliation retains first messages and settles an interrupted lead start', async () => {
  const { waitForHubEffect } = require('./helpers/app.js');
  const sessions = require('../app/sessions.js');
  for (const listed of [true, false]) {
    const { hub, thread } = await fixture();
    thread.sessions = [];
    thread.cli = thread.provider = 'claude';
    await hub.save(thread);
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.allThreads = async () => [];
    let entered, release;
    const started = new Promise(resolve => { entered = resolve; });
    const response = new Promise(resolve => { release = resolve; });
    let name;
    hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return { version: hub.codeVersion, claude: { installed: true }, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }] };
      if (route === '/v1/sessions' && method === 'POST') {
        name = body.name;
        entered();
        await response;
        return { name, status: 'ready' };
      }
      return {};
    };
    const message = { id: 'first', text: 'hello', source: 'user', at: new Date().toISOString() };
    const launch = sessions.startSession(hub, thread, { role: 'lead', _first_message: message });
    await Promise.race([started, launch.then(() => { throw Error('start completed before reaching machine'); })]);
    const restarted = new Hub({ stateDir: hub.state.dir });
    await restarted.state.init();
    const submissions = [];
    restarted.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return { version: restarted.codeVersion, claude: { installed: true }, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }] };
      if (route.startsWith('/v1/lead-input/')) throw Object.assign(new Error('not found'), { status: 404 });
      if (route === '/v1/sessions' && method === 'GET') return listed ? [{ name, managed: true, running: true }] : [];
      if (route === '/v1/sessions' && method === 'POST') return { name: body.name, status: 'ready' };
      if (route.endsWith('/submit')) { submissions.push(body.text); return { ok: true, turn_start_seq: 0 }; }
      return {};
    };
    restarted.client.call = async (...args) => args[1].endsWith('/settle-start') ? { state: 'absent' } : restarted.call(...args);
    restarted.client.prepareCall = async (...args) => () => restarted.call(...args);
    try {
      const saved = await waitForHubEffect(async () => {
        await sessions.pollDead(restarted);
        const current = await restarted.state.thread(thread.id);
        const lead = current.sessions[0];
        return (listed ? lead.launch_confirmed : !lead.live) && current;
      }, 'interrupted lead roster reconciliation', 1000);
      const lead = saved.sessions[0];
      assert.equal(lead.live, listed);
      assert.equal(lead.start_unconfirmed, listed ? undefined : true);
      assert.deepEqual(lead.queue, [message]);
      if (!listed) {
        assert.equal(lead.launch_confirmed, false);
        const later = await specialRestartApi(restarted, `/threads/${thread.id}/messages`, { text: 'later' });
        assert.equal(later.status, 202, JSON.stringify(later.body));
        const replacement = await specialRestartApi(restarted, `/threads/${thread.id}/restart`, {});
        assert.equal(replacement.status, 201, JSON.stringify(replacement.body));
        const userSubmissions = () => submissions.map(text => text.split('\n\n[wc:follow-through]')[0])
          .filter(text => !text.startsWith('[wc:context restart]'));
        for (let i = 0; i < 5 && userSubmissions().length < 2; i++) {
          await restarted.event({ thread_id: thread.id, session: replacement.body.name, type: 'turn-ended', delivery_id: `reopened-${i}` });
          await sessions.retryQueues(restarted);
        }
        assert.deepEqual(userSubmissions(), ['hello', 'later']);
      }
    } finally { release(); await launch.catch(() => {}); await hub.close(); await restarted.close(); }
  }
});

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
  assert.equal(designer.started_by, 'lead-1');
  assert.equal(designer.finished, true);
  assert.equal(designer.live, true);
  assert.deepEqual(designer.queue, [existingItem]);
  assert.equal(oldLead.queue.length, 0);
  assert.equal(liveLead.queue.length, 1);
  assert.equal(liveLead.queue[0].text, '[wc:from designer-1] result: updated mockup v2');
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
  assert.equal(Object.hasOwn(designerLive.queue[1], DESIGNER_FEEDBACK_MARKER), false);
  assert.equal(Object.hasOwn(designerLive.queue[2], DESIGNER_FEEDBACK_MARKER), false);
  assert.equal(Object.hasOwn(saved.sessions.find((s) => s.name === 'worker-1').queue[0], DESIGNER_FEEDBACK_MARKER), false);
  assert.equal(Object.hasOwn(saved.sessions.find((s) => s.name === 'designer-dead').queue[0], DESIGNER_FEEDBACK_MARKER), false);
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

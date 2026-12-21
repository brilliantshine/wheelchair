'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sessions = require('../app/sessions.js');
const leadInput = require('../app/lead-input.js');
const succession = require('../app/succession.js');

test('restart and import handoff selection is UTF-8 sized, context-only, and excludes native transport', () => {
  const text = (kind, body) => `[wc:context ${kind}] Thread state:\n${body}`;
  const target = { transport: 'enrolled' };
  assert.equal(sessions.usesHandoff(target, { source: 'context', text: text('restart', 'é'.repeat(8193)) }), true);
  assert.equal(sessions.usesHandoff(target, { source: 'context', text: text('import', 'x'.repeat(16 * 1024 + 1)) }), true);
  const exactly16kPrefix = text('restart', '');
  const exactly16k = exactly16kPrefix + 'x'.repeat(16 * 1024 - Buffer.byteLength(exactly16kPrefix));
  assert.equal(sessions.usesHandoff(target, { source: 'context', text: exactly16k }), false);
  assert.equal(sessions.usesHandoff(target, { source: 'context', text: text('other', 'x'.repeat(20 * 1024)) }), false);
  assert.equal(sessions.usesHandoff(target, { source: 'user', text: text('restart', 'x'.repeat(20 * 1024)) }), false);
  assert.equal(sessions.usesHandoff({ transport: 'native' }, { source: 'context', text: text('import', 'x'.repeat(20 * 1024)) }), false);
});

test('handoff hold blocks later delivery and Send now head but exempts its own submit id', () => {
  const target = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [], handoff_hold: 'held-submit' };
  const thread = { sessions: [target], queues: { lead: target.queue } };
  const later = { id: 'later', source: 'user', text: 'later', submit_id: 'later-submit' };
  target.queue = [later];
  assert.equal(sessions.deliveryBlockReason({}, thread, target), 'handoff_hold');
  const retry = { id: 'retry', source: 'context', text: '[wc:context restart] state', submit_id: 'held-submit' };
  target.queue = [retry];
  assert.equal(sessions.deliveryBlockReason({}, thread, target), null);
  assert.equal(sessions.deliveryBlockReason({}, thread, target, true), null);
});

test('oversized restart and import reservations save their hold before submit and resend with the handoff flag', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-reservation-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  for (const { kind, large, flag } of [
    { kind: 'restart', large: true, flag: true },
    { kind: 'import', large: true, flag: true },
    { kind: 'restart', large: false, flag: false },
  ]) {
    const id = `reservation-${kind}`;
    let dispatchResolve;
    let request;
    hub.call = async (_machine, route, method, body) => {
      request = { route, method, body };
      return new Promise((resolve) => { dispatchResolve = resolve; });
    };
    const text = `[wc:context ${kind}] Thread state:\n${JSON.stringify({ import: kind === 'import' ? { package: 'package-context' } : undefined })}${'x'.repeat(large ? 17 * 1024 : 10)}`;
    const entry = { id: `entry-${kind}`, source: 'context', text, restart_context: true, at: new Date().toISOString() };
    const target = { name: 'lead', role: 'lead', cli: 'codex', provider: 'codex', transport: 'enrolled',
      live: true, ready: true, turn_ended: true, queue: [entry], _lead_input_enrollment: { state: 'committed', id: 'enrollment' } };
    const thread = { id, title: id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'lead',
      sessions: [target], queues: { lead: target.queue }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
    await hub.save(thread);
    const dispatch = sessions.deliverEnrolled(hub, thread, target, entry, { admissionStatus: {
      protocol: 1, enrolled: true, enrollment_id: 'enrollment', ...(flag ? { handoff: 1 } : {}),
    } });
    while (!request) await new Promise((resolve) => setImmediate(resolve));
    const saved = await hub.thread(id);
    assert.equal(saved.sessions[0].handoff_hold, flag ? entry.submit_id : undefined);
    assert.equal(saved.sessions[0].queue[0]._lead_input.handoff, flag ? 1 : undefined);
    assert.equal(request.body.handoff, flag ? 1 : undefined);
    assert.equal(request.body.id, entry.submit_id);
    dispatchResolve({ id: entry.submit_id, disposition: 'queued' });
    await dispatch;
  }
});

test('clearing a reservation clears only its matching hold and refusal converts the matching hold', () => {
  const lead = { name: 'lead', role: 'lead', handoff_hold: 'old-submit' };
  const old = { submit_id: 'old-submit', _lead_input: { id: 'old-submit' } };
  leadInput.clearEntryReservation(old, { lead });
  assert.equal(lead.handoff_hold, undefined);
  assert.equal(old.submit_id, undefined);
  lead.handoff_hold = 'new-submit';
  assert.equal(succession.recoverHandoffHold(lead, 'old-submit', 'handoff_missing'), false);
  assert.equal(lead.handoff_hold, 'new-submit');
  assert.equal(succession.recoverHandoffHold(lead, 'new-submit', 'handoff_missing'), true);
  assert.equal(lead.handoff_hold, undefined);
  assert.deepEqual(lead.init_gate, { submit_id: 'new-submit', state: 'recovering', failure: 'handoff_missing' });
  const thread = { active_lead: 'lead', sessions: [lead], cards: [] };
  succession.syncRecoveryNotice(thread);
  assert.match(thread.cards[0].body, /handoff file was missing/i);
});

test('turn events settle only the exact handoff id: absent is inert, read releases, and unread recovers', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-hold-event-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = {
    id: 'handoff-event', title: 'Handoff event', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, turn_ended: false,
      queue: [], handoff_hold: 'submit-1', pane_generation: 1, status: 'running', account: 'default-codex' }],
    queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [],
  };
  await hub.save(thread);
  const send = async (handoff, type = 'turn-failed') => sessions.event(hub, {
    thread_id: thread.id, session: 'lead', type, error: 'test interruption', interrupted: true,
    pane_generation: 1, submission: { id: 'submit-1', state: 'aborted' }, ...(handoff ? { handoff } : {}),
    ...(type === 'limit-hit' ? { limited_until: new Date(Date.now() - 1000).toISOString() } : {}),
  }, new Date().toISOString(), { thread: await hub.thread(thread.id), deliver: false });
  await send(null);
  assert.equal((await hub.thread(thread.id)).sessions[0].handoff_hold, 'submit-1');
  await send({ id: 'stale-submit', state: 'unread' });
  assert.equal((await hub.thread(thread.id)).sessions[0].handoff_hold, 'submit-1');
  for (const state of ['unread', 'missing', 'unreadable', 'changed']) {
    const current = await hub.thread(thread.id);
    current.sessions[0].handoff_hold = 'submit-1';
    delete current.sessions[0].init_gate;
    await hub.save(current);
    await send({ id: 'submit-1', state });
    const recovering = (await hub.thread(thread.id)).sessions[0];
    assert.equal(recovering.handoff_hold, undefined);
    assert.equal(recovering.init_gate.submit_id, 'submit-1');
    assert.equal(recovering.init_gate.state, 'recovering');
    assert.equal(recovering.init_gate.failure, state);
  }
  const current = await hub.thread(thread.id);
  delete current.sessions[0].init_gate;
  current.sessions[0].handoff_hold = 'submit-1';
  current.sessions[0].turn_ended = false;
  await hub.save(current);
  await send({ id: 'submit-1', state: 'read' });
  const read = (await hub.thread(thread.id)).sessions[0];
  assert.equal(read.handoff_hold, undefined);
  assert.equal(read.init_gate, undefined);
  const limited = await hub.thread(thread.id);
  limited.sessions[0].handoff_hold = 'submit-1';
  limited.sessions[0].turn_ended = false;
  await hub.save(limited);
  await send({ id: 'submit-1', state: 'unread' }, 'limit-hit');
  const limitedRecovery = (await hub.thread(thread.id)).sessions[0];
  assert.equal(limitedRecovery.init_gate?.state, 'recovering');
  assert.equal(limitedRecovery.queue.some((entry) => entry.text === 'Continue.'), false);
});

const appQueued = (lead) => lead.queue.filter((entry) => entry.source === 'app');

async function c3Switch(t, { id, state, protectedSwitch = false }) {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-account-switch-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, status: 'running',
    account: 'next-account', session_instance: 'instance', pane_generation: 2, handoff_hold: 'submit-2',
    switching: { id: 'switch-1', from: 'old-account', to: 'next-account', ...(protectedSwitch ? { protected: true } : {}) }, queue: [],
    ...(protectedSwitch ? { provider: 'gpt', model: 'gpt-5.5', effort: 'high' } : {}) };
  const thread = { id, title: 'Switch handoff', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [lead], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async () => ({ disposition: 'accepted', handoff: { id: 'submit-2', state } });
  await sessions.event(hub, { thread_id: thread.id, session: lead.name, type: 'ready', switch_id: 'switch-1',
    account: 'next-account', session_instance: 'instance', pane_generation: 2, model: lead.model, effort: lead.effort }, new Date().toISOString(), { thread: await hub.thread(thread.id), deliver: false });
  return hub.thread(thread.id);
}

for (const protectedSwitch of [false, true]) {
  test(`C3: unread account switch receipt recovers and queues no resume (${protectedSwitch ? 'protected' : 'ordinary'})`, async (t) => {
    const saved = await c3Switch(t, { id: `switch-handoff-${protectedSwitch}`, state: 'unread', protectedSwitch });
    const lead = saved.sessions[0];
    assert.equal(lead.init_gate?.state, 'recovering');
    assert.equal(lead.init_gate?.submit_id, 'submit-2');
    assert.ok(saved.cards.some((card) => card.reason === 'initialization_recovery'));
    assert.deepEqual(appQueued(lead), []);
  });
}

test('C3: a read handoff still queues the resume after an account switch', async (t) => {
  const saved = await c3Switch(t, { id: 'switch-handoff-read', state: 'read' });
  assert.equal(saved.sessions[0].init_gate, undefined);
  assert.equal(appQueued(saved.sessions[0]).length, 1);
});

test('C3: needs_carry_on is dropped, not queued, while the gate is closed', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeDir('handoff-carry-on-') });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, status: 'running', provider: 'gpt', model: 'gpt-5.5', effort: 'high',
    account: 'next-account', session_instance: 'instance', pane_generation: 2, queue: [],
    init_gate: { state: 'recovering', submit_id: 'submit-2' },
    recovery: { reassess_destination: true, effort: 'high' }, last_switch: { id: 'switch-1', needs_carry_on: true } };
  const thread = { id: 'carry-on-gated', title: 'Carry on', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [lead], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  await sessions.event(hub, { thread_id: thread.id, session: lead.name, type: 'turn-ended', account: 'next-account', pane_generation: 2,
    model_evidence: { account: 'next-account', generation: 2, model: 'gpt-5.5', effort: 'high' } }, new Date().toISOString(), { thread: await hub.thread(thread.id), deliver: false });
  const saved = (await hub.thread(thread.id)).sessions[0];
  assert.equal(saved.last_switch?.needs_carry_on, undefined);
  assert.deepEqual(appQueued(saved), []);
});

test('C4: project lead with unread handoff and waiting messages does not auto-restart after pane loss', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const threads = require('../app/threads.js');
  const projectLead = require('../app/project-lead.js');
  const settings = require('../app/settings.js');
  const dir = await makeDir('handoff-project-recovery-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = { id: 'project-handoff', title: 'Project handoff', machine: 'hub', project: '/tmp/project', project_lead: true,
    cli: 'codex', provider: 'codex', active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true,
      status: 'running', pane_generation: 1, turn_ended: true, handoff_hold: 'submit-3', queue: [{ id: 'waiting', source: 'user', text: 'waiting message' }] }],
    queues: { lead: [{ id: 'waiting', source: 'user', text: 'waiting message' }] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async (_machine, route, method) => {
    if (route === '/v1/sessions' && method === 'GET') return [];
    assert.match(route, /receipts\/submit-3$/); assert.equal(method, 'GET');
    return { disposition: 'accepted', handoff: { id: 'submit-3', state: 'unread' } };
  };
  const originalRestart = threads.restartLead;
  let restartCalls = 0;
  threads.restartLead = async () => { restartCalls++; return { name: 'replacement', status: 'ready' }; };
  t.after(() => { threads.restartLead = originalRestart; });

  await sessions.pollDead(hub);
  await projectLead.whenIdle(hub);
  const ended = await hub.thread(thread.id);
  assert.equal(ended.sessions[0].status, 'ended');
  assert.equal(ended.sessions[0].handoff_hold, 'submit-3');
  assert.equal(restartCalls, 0, 'pane-loss recovery waits for receipt reconciliation');

  await sessions.retryQueues(hub);
  await projectLead.whenIdle(hub);
  const saved = await hub.thread(thread.id);
  assert.equal(saved.project_lead, true);
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].queue[0].text, 'waiting message');
  assert.equal(saved.sessions[0].init_gate.state, 'recovering');
  assert.ok(saved.cards.some((card) => card.reason === 'initialization_recovery' && card.init_submit_id === 'submit-3'));
  assert.equal(restartCalls, 0, 'the unread handoff leaves the decision to its recovery card');
  assert.equal(saved.lead_start_error, undefined);
});

test('a lost project-lead pane resumes automatic recovery only after the sweep confirms read', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const threads = require('../app/threads.js');
  const projectLead = require('../app/project-lead.js');
  const settings = require('../app/settings.js');
  const dir = await makeDir('handoff-project-read-recovery-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  await hub.save({ id: 'project-read', title: 'Project read', machine: 'hub', project: '/tmp/project', project_lead: true,
    cli: 'codex', provider: 'codex', active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true,
      status: 'running', pane_generation: 1, turn_ended: true, handoff_hold: 'submit-read',
      queue: [{ id: 'waiting-read', source: 'user', text: 'waiting after read' }] }],
    queues: { lead: [{ id: 'waiting-read', source: 'user', text: 'waiting after read' }] }, cards: [], pinned: {}, sent: [], delivered_ids: [] });
  hub.call = async (_machine, route, method) => {
    if (route === '/v1/sessions' && method === 'GET') return [];
    if (route.endsWith('/receipts/submit-read') && method === 'GET') return { disposition: 'accepted', handoff: { id: 'submit-read', state: 'read' } };
    return {};
  };
  const originalRestart = threads.restartLead;
  let restartCalls = 0;
  threads.restartLead = async () => { restartCalls++; return { name: 'replacement', status: 'ready' }; };
  t.after(() => { threads.restartLead = originalRestart; });

  await sessions.pollDead(hub);
  await projectLead.whenIdle(hub);
  assert.equal(restartCalls, 0, 'the first recovery waits while the receipt is unresolved');
  await sessions.retryQueues(hub);
  await projectLead.whenIdle(hub);
  const saved = await hub.thread('project-read');
  assert.equal(saved.sessions[0].handoff_hold, undefined);
  assert.equal(saved.sessions[0].init_gate?.state, undefined);
  assert.equal(restartCalls, 1, 'a read receipt restores the ordinary automatic recovery');
});

test('handoff holds keep the periodic queue sweep scheduled for dead, switching and ended turns', () => {
  for (const target of [
    { role: 'lead', live: false, status: 'ended', handoff_hold: 'submit' },
    { role: 'lead', live: true, status: 'running', switching: { id: 'switch' }, handoff_hold: 'submit' },
    { role: 'lead', live: true, status: 'running', turn_ended: true, handoff_hold: 'submit' },
  ]) {
    assert.equal(sessions.needsQueueRetry({ sessions: [target], cards: [] }), true, JSON.stringify(target));
  }
});

test('idle end without handoff is reconciled by the queue sweep from the held receipt', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-idle-receipt-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });

  for (const state of ['read', 'unread']) {
    const id = `idle-${state}`;
    const heldId = `held-${state}`;
    const waiting = { id: `waiting-${state}`, source: 'user', text: `queued ${state}`, at: new Date().toISOString() };
    await hub.save({
      id, title: id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'lead',
      sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, status: 'running', account: 'default-codex',
        session_instance: 'instance', pane_generation: 1, turn_ended: false, active_submit_id: heldId, handoff_hold: heldId,
        queue: [waiting], _lead_input_enrollment: { state: 'committed', id: 'enroll' } }],
      queues: { lead: [waiting] }, cards: [], pinned: {}, sent: [], delivered_ids: [],
    });
    const submitCalls = [];
    hub.call = async (_machine, route, method, body) => {
      if (route.endsWith(`/receipts/${heldId}`) && method === 'GET') return {
        disposition: 'accepted', handoff: { id: heldId, state }, completion: {
          type: 'turn-ended', thread_id: id, session: 'lead', pane_generation: 1,
          receipt_turn_id: `turn-${state}`, submission: { id: heldId, state: 'done' },
          handoff: { id: heldId, state }, delivery_id: `idle-end-${state}`,
        },
      };
      if (route === '/v1/lead-input/lead' && method === 'GET') return {
        protocol: 1, enrolled: true, enrollment_id: 'enroll', handoff: 1,
        session_instance: 'instance', pane_generation: 1, idle_boundary: 'idle', account: 'default-codex', turn_id: null,
      };
      if (route.endsWith('/submit') && method === 'POST') {
        submitCalls.push(structuredClone(body));
        return { disposition: 'accepted', id: body.id, turn_id: `next-${state}`, turn_state: 'running' };
      }
      return {};
    };
    const current = await hub.thread(id);
    await sessions.event(hub, { type: 'idle', thread_id: id, session: 'lead', pane_generation: 1,
      sampled_at: new Date().toISOString(), delivery_id: `idle-report-${state}`, submission: { id: heldId, state: 'done' } },
    new Date().toISOString(), { thread: current, deliver: false });
    let saved = await hub.thread(id);
    assert.equal(saved.sessions[0].turn_ended, true, 'the idle report ends the turn without a handoff marker');
    assert.equal(saved.sessions[0].handoff_hold, heldId);

    await sessions.event(hub, { type: 'turn-ended', thread_id: id, session: 'lead', pane_generation: 1,
      receipt_turn_id: `turn-${state}`, submission: { id: heldId, state: 'done' },
      handoff: { id: heldId, state }, delivery_id: `idle-report-${state}` },
    new Date().toISOString(), { thread: await hub.thread(id), deliver: false });
    assert.equal((await hub.thread(id)).sessions[0].handoff_hold, heldId, 'the duplicate completion cannot settle the hold');

    await sessions.retryQueues(hub);
    saved = await hub.thread(id);
    if (state === 'read') {
      assert.equal(saved.sessions[0].handoff_hold, undefined);
      assert.deepEqual(submitCalls.map(call => call.text.split('\n\n[wc:follow-through]\n')[0]), [`queued ${state}`]);
      await sessions.retryQueues(hub);
      assert.equal(submitCalls.length, 1, 'the released queue entry is submitted once');
    } else {
      assert.equal(saved.sessions[0].init_gate?.state, 'recovering');
      assert.equal(submitCalls.length, 0, 'an unread receipt converts the hold before queued work can submit');
      assert.match(saved.cards.find(card => card.reason === 'initialization_recovery')?.body || '', /did not read the handoff file/i);
    }
  }
});

test('live ended holds retry incomplete and failed receipt lookups without conversion', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-live-receipt-retry-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });

  for (const outcome of ['incomplete-unread', 'failed-lookup']) {
    const id = `live-retry-${outcome}`;
    const heldId = `held-${outcome}`;
    const waiting = { id: `waiting-${outcome}`, source: 'user', text: `queued ${outcome}` };
    await hub.save({ id, title: id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'lead',
      sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, status: 'running', turn_ended: true,
        handoff_hold: heldId, pane_generation: 1, session_instance: 'instance', _lead_input_enrollment: { state: 'committed', id: 'enroll' }, queue: [waiting] }],
      queues: { lead: [waiting] }, cards: [], pinned: {}, sent: [], delivered_ids: [] });
    let receiptCalls = 0;
    hub.call = async (_machine, route, method) => {
      if (route.endsWith(`/receipts/${heldId}`) && method === 'GET') {
        receiptCalls++;
        if (outcome === 'failed-lookup') throw Object.assign(new Error('temporary receipt lookup failure'), { status: 503 });
        return { id: heldId, disposition: 'accepted', handoff: { id: heldId, state: 'unread' } };
      }
      return {};
    };
    await sessions.retryQueues(hub);
    await sessions.retryQueues(hub);
    const saved = await hub.thread(id);
    assert.equal(receiptCalls, 2, `${outcome} is asked again by the next queue sweep`);
    assert.equal(saved.sessions[0].handoff_hold, heldId);
    assert.equal(saved.sessions[0].init_gate, undefined);
    assert.deepEqual(saved.sessions[0].queue, [waiting]);
  }
});

test('a live held turn whose receipt says it ended recovers or releases without a saved completion', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeDir('handoff-ended-no-completion-') });
  await hub.state.init();
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });

  // Every non-read end state, plus read, with the receipt ended and carrying no completion.
  for (const state of ['read', 'unread', 'missing', 'unreadable', 'changed']) {
    const id = `ended-${state}`, heldId = `held-${state}`;
    const waiting = { id: `waiting-${state}`, source: 'user', text: `queued ${state}` };
    await hub.save({ id, title: id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'lead',
      sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, status: 'running', turn_ended: true, handoff_hold: heldId,
        pane_generation: 1, session_instance: 'instance', _lead_input_enrollment: { state: 'committed', id: 'enroll' }, queue: [waiting] }],
      queues: { lead: [waiting] }, cards: [], pinned: {}, sent: [], delivered_ids: [] });
    const submits = [];
    hub.call = async (_machine, route, method, body) => {
      if (route.endsWith(`/receipts/${heldId}`) && method === 'GET') return { id: heldId, disposition: 'accepted', turn_state: 'ended', handoff: { id: heldId, state } };
      if (route === '/v1/lead-input/lead' && method === 'GET') return { protocol: 1, enrolled: true, enrollment_id: 'enroll', handoff: 1,
        session_instance: 'instance', pane_generation: 1, idle_boundary: 'idle', account: 'default-codex', turn_id: null };
      if (route.endsWith('/submit') && method === 'POST') { submits.push(body); return { disposition: 'accepted', id: body.id, turn_id: 'next', turn_state: 'running' }; }
      return {};
    };
    await sessions.retryQueues(hub);
    const saved = await hub.thread(id);
    if (state === 'read') {
      assert.equal(saved.sessions[0].handoff_hold, undefined, 'read clears the hold');
    } else {
      assert.equal(saved.sessions[0].init_gate?.state, 'recovering', `${state} converts the hold`);
      assert.equal(submits.length, 0, `${state} sends nothing`);
      assert.ok(saved.cards.find(card => card.reason === 'initialization_recovery'), `${state} shows the recovery card`);
    }
  }
});

test('a dead pane receipt reporting read clears the hold and applies its saved completion', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-read-receipt-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = { id: 'read-receipt', title: 'Read receipt', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: false, ready: false, status: 'ended', handoff_hold: 'submit-4',
      pane_generation: 1, queue: [] }], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  let appliedCompletion;
  hub.call = async () => ({ disposition: 'accepted', handoff: { id: 'submit-4', state: 'read' }, completion: { type: 'turn-ended', handoff: { id: 'submit-4', state: 'read' } } });
  const current = await hub.thread(thread.id);
  const result = await leadInput.reconcileSessionReceipts(hub, current, current.sessions[0], {
    applyCompletion: async (_hub, _thread, _lead, completion, submitId) => { appliedCompletion = { completion, submitId }; },
  });
  assert.equal(current.sessions[0].handoff_hold, undefined);
  assert.equal(result.changed, true);
  assert.equal(appliedCompletion.submitId, 'submit-4');
  assert.deepEqual(appliedCompletion.completion.handoff, { id: 'submit-4', state: 'read' });
});

test('recovery retry uses a fresh working entry and preserves the import package line', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-retry-context-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const refused = { id: 'old-context', source: 'context', text: '[wc:context import] refused', submit_id: 'old-submit',
    _lead_input: { id: 'old-submit', permanent_refusal: true, reason: 'handoff_missing' } };
  const lead = { name: 'lead', role: 'lead', live: false, ready: false, status: 'ended', queue: [refused],
    init_gate: { submit_id: 'old-submit', state: 'recovering', failure: 'handoff_missing' } };
  const thread = { id: 'handoff-retry', title: 'Imported thread', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', imported: { at: '2026-01-01T00:00:00.000Z', history: [] }, package_of: 'package',
    package_of_info: { title: 'Package title', item_title: 'Member', scope: 'Member scope' },
    sessions: [lead], queues: { lead: lead.queue }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  const current = await hub.thread(thread.id);
  const result = await succession.requestGatedRestart(hub, current, current.sessions[0], { recovery: true, by: 'user' });
  const saved = await hub.thread(thread.id);
  assert.equal(result.restart_entry.id === 'old-context', false);
  assert.match(result.restart_entry.text, /^\[wc:context import\]/);
  assert.match(result.restart_entry.text, /Part of package Package title; your part: Member — Member scope/);
  assert.equal(saved.queues.lead.some((entry) => entry.id === 'old-context'), false);
});

test('Keep going preserves account-succession restart ownership and gated restart ownership', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-recovery-gate-kind-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });

  const make = async (id, restartEntry) => {
    const lead = { name: 'lead', role: 'lead', live: false, ready: false, status: 'ended', queue: [],
      init_gate: { submit_id: `init-${id}`, state: 'recovering', failure: 'unread', handoff: true,
        ...(restartEntry ? { restart_entry: restartEntry } : {}) } };
    const thread = { id, title: id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'lead',
      sessions: [lead], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
    await hub.save(thread);
    return hub.thread(id);
  };

  const successionThread = await make('succession-retry');
  const successionLead = successionThread.sessions[0];
  const successionRequest = await succession.requestGatedRestart(hub, successionThread, successionLead, { recovery: true, by: 'user' });
  assert.equal(successionRequest.restart_entry, undefined, 'unread account succession does not add a restart message');

  const ownedEntry = { id: 'owned-restart', source: 'context', restart_context: true, text: '[wc:context restart] exact prior request', at: new Date().toISOString() };
  const gatedThread = await make('gated-retry', ownedEntry);
  const gatedLead = gatedThread.sessions[0];
  const gatedRequest = await succession.requestGatedRestart(hub, gatedThread, gatedLead, { recovery: true, by: 'user' });
  assert.deepEqual(gatedRequest.restart_entry, ownedEntry, 'unread gated restart keeps its own restart_entry');
});

test('stale completion ids and pane generations leave a newer handoff hold and gate unchanged through event()', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-stale-completion-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const baseLead = { name: 'lead', role: 'lead', live: true, ready: true, status: 'running', turn_ended: false,
    pane_generation: 2, handoff_hold: 'new-submit', queue: [],
    init_gate: { submit_id: 'new-submit', state: 'pending', handoff: true, turn_id: 'new-turn' } };
  await hub.save({ id: 'stale-handoff', title: 'Stale handoff', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [baseLead], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] });

  await sessions.event(hub, { type: 'turn-ended', thread_id: 'stale-handoff', session: 'lead', pane_generation: 2,
    submission: { id: 'old-submit', state: 'done' }, handoff: { id: 'old-submit', state: 'unread' }, delivery_id: 'old-submit-event' },
  new Date().toISOString(), { deliver: false });
  let saved = (await hub.thread('stale-handoff')).sessions[0];
  assert.equal(saved.handoff_hold, 'new-submit');
  assert.deepEqual(saved.init_gate, baseLead.init_gate);

  await sessions.event(hub, { type: 'turn-ended', thread_id: 'stale-handoff', session: 'lead', pane_generation: 1,
    submission: { id: 'new-submit', state: 'done' }, handoff: { id: 'new-submit', state: 'unread' }, delivery_id: 'old-pane-event' },
  new Date().toISOString(), { deliver: false });
  saved = (await hub.thread('stale-handoff')).sessions[0];
  assert.equal(saved.handoff_hold, 'new-submit');
  assert.deepEqual(saved.init_gate, baseLead.init_gate);
});

test('stopping a lead clears its handoff hold through the session API', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-stop-hold-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = { id: 'handoff-stop', title: 'Stop hold', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex', active_lead: 'held-lead',
    sessions: [
      { name: 'starter', role: 'lead', live: true, ready: true, status: 'running', session_instance: 'starter-instance', queue: [] },
      { name: 'held-lead', role: 'lead', live: true, ready: true, status: 'running', started_by: 'starter', handoff_hold: 'held-submit', queue: [] },
    ], queues: { starter: [], 'held-lead': [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async (_machine, route, method) => {
    assert.equal(route, '/v1/sessions/held-lead');
    assert.equal(method, 'DELETE');
    return { ok: true };
  };

  await hub.sessionRequest({ calling_session: 'starter', action: 'stop', name: 'held-lead' });
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions.find(session => session.name === 'held-lead').status, 'stopped');
  assert.equal(saved.sessions.find(session => session.name === 'held-lead').handoff_hold, undefined);
});

test('a read handoff followed by pane loss keeps the ordinary ended-lead card', async t => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const sessionsThreads = require('../app/threads.js');
  const projectLead = require('../app/project-lead.js');
  const settings = require('../app/settings.js');
  const dir = await makeDir('handoff-read-then-crash-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  t.after(() => { hub.closed = true; for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = { id: 'read-then-crash', title: 'Read then crash', machine: 'hub', project: '/tmp/project', project_lead: true,
    cli: 'codex', provider: 'codex', active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true,
      status: 'running', pane_generation: 1, turn_ended: false, handoff_hold: 'read-before-crash',
      queue: [{ id: 'crash-waiter', source: 'user', text: 'waiting for recovery' }] }],
    queues: { lead: [{ id: 'crash-waiter', source: 'user', text: 'waiting for recovery' }] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async (_machine, route, method) => {
    if (route === '/v1/sessions' && method === 'GET') return [];
    return {};
  };
  const originalRestart = sessionsThreads.restartLead;
  sessionsThreads.restartLead = async () => ({ name: 'replacement', status: 'ready' });
  t.after(() => { sessionsThreads.restartLead = originalRestart; });

  await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: 'lead', pane_generation: 1,
    submission: { id: 'read-before-crash', state: 'done' }, handoff: { id: 'read-before-crash', state: 'read' },
    delivery_id: 'read-before-crash-event' }, new Date().toISOString(), { deliver: false });
  assert.equal((await hub.thread(thread.id)).sessions[0].handoff_hold, undefined);
  await sessions.pollDead(hub);
  await projectLead.whenIdle(hub);
  const saved = await hub.thread(thread.id);
  assert.ok(saved.cards.some(card => card.reason === 'sessions_ended' && card.title === 'Sessions ended'));
  assert.equal(saved.cards.some(card => card.reason === 'initialization_recovery'), false);
});

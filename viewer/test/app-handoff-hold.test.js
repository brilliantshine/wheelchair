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

test('C3: unread account switch receipt recovers before the new pane ready event can resume', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const dir = await makeDir('handoff-account-switch-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, status: 'running',
    account: 'next-account', session_instance: 'instance', pane_generation: 2, handoff_hold: 'submit-2',
    switching: { id: 'switch-1', from: 'old-account', to: 'next-account' }, queue: [] };
  const thread = { id: 'switch-handoff', title: 'Switch handoff', machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'codex',
    active_lead: 'lead', sessions: [lead], queues: { lead: [] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async (_machine, route, method) => {
    assert.match(route, /receipts\/submit-2$/); assert.equal(method, 'GET');
    return { disposition: 'accepted', handoff: { id: 'submit-2', state: 'unread' } };
  };
  await sessions.event(hub, { thread_id: thread.id, session: lead.name, type: 'ready', switch_id: 'switch-1',
    account: 'next-account', session_instance: 'instance', pane_generation: 2 }, new Date().toISOString(), { thread: await hub.thread(thread.id), deliver: false });
  const saved = (await hub.thread(thread.id)).sessions[0];
  assert.equal(saved.init_gate?.state, 'recovering');
  assert.equal(saved.init_gate?.submit_id, 'submit-2');
  assert.equal(saved.queue.some((entry) => entry.text === 'Continue.'), false);
});

test('C4: project lead with unread handoff and waiting messages does not auto-restart after pane loss', async (t) => {
  const { makeDir } = require('./helpers/server.js');
  const { Hub } = require('../app/hub.js');
  const projectLead = require('../app/project-lead.js');
  const leadInput = require('../app/lead-input.js');
  const succession = require('../app/succession.js');
  const dir = await makeDir('handoff-project-recovery-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = { id: 'project-handoff', title: 'Project handoff', machine: 'hub', project: '/tmp/project', project_lead: true,
    cli: 'codex', provider: 'codex', active_lead: 'lead', sessions: [{ name: 'lead', role: 'lead', live: false, ready: false,
      status: 'ended', handoff_hold: 'submit-3', queue: [{ id: 'waiting', source: 'user', text: 'waiting message' }] }],
    queues: { lead: [{ id: 'waiting', source: 'user', text: 'waiting message' }] }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  hub.call = async (_machine, route, method) => {
    assert.match(route, /receipts\/submit-3$/); assert.equal(method, 'GET');
    return { disposition: 'accepted', handoff: { id: 'submit-3', state: 'unread' } };
  };
  const current = await hub.thread(thread.id);
  const lead = current.sessions[0];
  await leadInput.reconcileSessionReceipts(hub, current, lead);
  succession.syncRecoveryNotice(current);
  await hub.save(current);
  const held = await hub.thread(thread.id);
  assert.equal(held.project_lead, true);
  assert.equal(held.sessions[0].status, 'ended');
  assert.equal(held.sessions[0].init_gate.state, 'recovering');
  const result = await projectLead.recover(hub, thread.id);
  const saved = await hub.thread(thread.id);
  assert.equal(result.started, false);
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].queue[0].text, 'waiting message');
  assert.equal(saved.sessions[0].init_gate.state, 'recovering');
  assert.ok(saved.cards.some((card) => card.reason === 'initialization_recovery' && card.init_submit_id === 'submit-3'));
  assert.equal(saved.lead_start_error, undefined);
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

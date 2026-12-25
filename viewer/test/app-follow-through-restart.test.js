'use strict';

// Lead follow-through across a lead restart: what the replacement is told, what it may not yet do,
// and what is never sent twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const follow = require('../app/follow-through.js');
const threads = require('../app/threads.js');
const { appendTrailer } = require('../app/follow-through-publication.js');
const { makeDir } = require('./helpers/server.js');
const { api, card: postCard, close, event, setup, thread: makeThread } = require('./helpers/app.js');

const GRACE = 3000;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  assert.fail('timed out waiting for condition');
}

// One Claude transcript turn.
const turn = (input, reply) => [
  { type: 'user', origin: { kind: 'human' }, timestamp: new Date().toISOString(), message: { role: 'user', content: input } },
  ...(reply ? [{ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }] : []),
].map((line) => `${JSON.stringify(line)}\n`).join('');
const stateOf = (context) => JSON.parse(context.slice(context.indexOf('\n') + 1, context.lastIndexOf('}') + 1));

// A real hub server. The fake machine answers a submit with bare success: no delivery evidence.
async function live(body) {
  const context = await setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: String(GRACE), WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: context.state });
  const f = { context, hub };
  f.machine = (name) => context.machine.sessions.get(name);
  f.submits = (name) => f.machine(name)?.raw_submits || [];
  f.end = (name) => event(context, f.id, name, 'turn-ended');
  f.read = () => hub.thread(f.id);
  f.record = async (id) => follow.find(await f.read(), id);
  f.post = (name, value) => postCard(context, f.id, name, value);
  f.say = (text) => api(context, `/threads/${f.id}/messages`, { method: 'POST', body: { text } });
  f.receipt = (text) => ({ id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] });
  f.deliver = async (name, marker) => {
    for (let i = 0; i < 4 && !f.submits(name).some((item) => item.includes(marker)); i++) {
      await f.end(name);
      await delay(50);
    }
    return until(() => f.submits(name).find((item) => item.includes(marker)));
  };
  f.start = async () => {
    const made = await makeThread(context, { cli: 'claude' });
    f.id = made.id;
    return made.sessions[0].name;
  };
  f.openIdea = async (before) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
    const stub = (await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'claude', message: 'Build the idea', stub: true } })).body;
    f.id = stub.id;
    before?.();
    return (await api(context, `/threads/${stub.id}/open`, { method: 'POST', body: {} })).body.sessions[0].name;
  };
  f.restart = async (old) => {
    f.machine(old).running = false;
    // Not `hub.init()`: a second set of timers would deliver alongside the server under test.
    // Repeated: the server's own queue retry may save over the first sweep from its older read.
    const next = await until(async () => {
      await hub.pollDead();
      const started = await api(context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
      return started.status === 201 && started.body.name;
    });
    const text = await until(() => f.submits(next)[0]);
    return { next, state: stateOf(text), text };
  };
  f.continuations = (name) => f.submits(name).filter((item) => item.startsWith(follow.CONTEXT));
  try { await body(f); } finally { await close(context); }
}

test('a restart before the quiet grace settles an answer the old transcript shows and retries one it does not', () => live(async (f) => {
  const lead = await f.start();
  await f.say('Why is it slow?');
  const first = await f.deliver(lead, 'Why is it slow?');
  const answered = f.receipt(first);
  assert.equal((await f.post(lead, { kind: 'disposition', ...answered, outcome: 'answered', reply: 'The index is missing.' })).status, 202);
  await f.say('And is it safe?');
  const second = await f.deliver(lead, 'And is it safe?');
  const unshown = f.receipt(second);
  assert.equal((await f.post(lead, { kind: 'disposition', ...unshown, outcome: 'answered', reply: 'Yes, it is safe.' })).status, 202);
  f.machine(lead).transcript = turn(first, 'The index is missing.') + turn(second, 'Let me look.');
  await f.end(lead);
  assert.equal((await f.record(answered.id)).state, 'confirmed', 'restart must happen before the grace check');
  const { next, state } = await f.restart(lead);
  assert.deepEqual(state.follow_through.history.map((item) => [item.id, item.outcome]), [[answered.id, 'answered']]);
  assert.deepEqual(state.follow_through.unfinished.map((item) => item.id), [unshown.id]);
  await f.end(next);
  const resumed = await until(() => f.continuations(next)[0]);
  assert.ok(resumed.includes('And is it safe?') && !resumed.includes('Why is it slow?'), resumed);
}));

test('a first message that may have reached the old lead stays as information and the user can continue', () => live(async (f) => {
  const lead = await f.openIdea();
  await f.deliver(lead, 'Build the idea');
  const { next, state, text } = await f.restart(lead);
  assert.equal(state.stub_summary, undefined);
  assert.equal(state.stub_history, undefined);
  assert.equal(state.uncertain_first_message.request, 'Build the idea');
  assert.match(state.uncertain_first_message.note, /Information only.*question card.*Never repeat/);
  assert.ok(!text.includes('proof: wcft-'));
  await f.say('Yes, carry on with it');
  const said = await f.deliver(next, 'Yes, carry on with it');
  assert.equal((await f.post(next, { kind: 'disposition', ...f.receipt(said), outcome: 'working', action: 'plan' })).status, 422);
  await f.end(next);
  await delay(GRACE + 500);
  assert.ok(!f.submits(next).slice(1).some((item) => item.includes('Build the idea')), 'the idea is never sent again');
}));

test('a first submit with no answer from the machine stays pinned and blocks replacement context', () => live(async (f) => {
  const lead = await f.openIdea(() => { f.context.machine.submitOk = false; });
  await until(async () => (await f.read()).sessions[0].delivery_error);
  f.context.machine.submitOk = true;
  // Keep the failed entry from being retried to the lead that is about to die.
  f.machine(lead).submitFail = true;
  f.machine(lead).running = false;
  const next = await until(async () => {
    await f.hub.pollDead();
    const started = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
    return started.status === 201 && started.body.name;
  });
  await delay(300);
  const saved = await f.read();
  const original = saved.sessions.find((item) => item.name === lead);
  const replacement = saved.sessions.find((item) => item.name === next);
  assert.ok(original.queue.some((item) => item._lead_input?.protocol === 'legacy'));
  assert.equal(stateOf(replacement.queue[0].text).uncertain_first_message.request, 'Build the idea');
  assert.equal(f.submits(next).length, 0);
}));

test('a first message the old transcript shows is unfinished work with one continuation', () => live(async (f) => {
  const lead = await f.openIdea();
  const sent = await f.deliver(lead, 'Build the idea');
  f.machine(lead).transcript = turn(sent, 'Starting on it.');
  const { next, state } = await f.restart(lead);
  assert.equal(state.stub_history, 'Build the idea');
  assert.equal(state.uncertain_first_message, undefined);
  assert.deepEqual(state.follow_through.unfinished.map((item) => [item.id, item.automatic_attempts_left]), [[f.receipt(sent).id, 1]]);
  await f.end(next);
  assert.ok((await until(() => f.continuations(next)[0])).includes('Build the idea'));
}));

test('a handed-over request takes no effect until its continuation brings a new receipt, and a correction wins', () => live(async (f) => {
  const lead = await f.start();
  const ids = [];
  for (const words of ['Rename the page', 'List the open items']) {
    await f.say(words);
    const receipt = f.receipt(await f.deliver(lead, words));
    assert.equal((await f.post(lead, { kind: 'disposition', ...receipt, outcome: 'working' })).status, 202);
    ids.push(receipt);
  }
  const { next } = await f.restart(lead);
  const allowed = async (id, proof) => {
    const thread = await f.read();
    follow.assertCurrentReceipt(thread, next, follow.find(thread, id), proof);
  };
  await assert.rejects(allowed(ids[1].id, undefined), { status: 409 });
  await assert.rejects(allowed(ids[1].id, ids[1].proof), { status: 409 });
  await f.say('Stop, leave the page name');
  await f.deliver(next, 'Stop, leave the page name');
  assert.equal(f.continuations(next).length, 0);
  assert.equal((await f.post(next, { kind: 'disposition', id: ids[0].id, outcome: 'stopped' })).status, 202);
  await f.end(next);
  const resumed = await until(() => f.continuations(next)[0]);
  assert.ok(resumed.includes('List the open items') && !resumed.includes('Rename the page'), resumed);
  const fresh = f.receipt(resumed);
  assert.equal(fresh.id, ids[1].id);
  assert.notEqual(fresh.proof, ids[1].proof);
  await allowed(fresh.id, fresh.proof);
  await assert.rejects(allowed(fresh.id, ids[1].proof), { status: 409 });
  assert.equal((await f.post(next, { kind: 'disposition', ...fresh, outcome: 'working', action: 'plan' })).status, 422);
  assert.equal((await f.record(fresh.id)).workflow, undefined);
  assert.equal((await f.post(next, { kind: 'disposition', ...fresh, outcome: 'working' })).status, 202);
}));

// The synchronous queue move used by a live restart, and the checks it leaves for later.
const lead = (name, alive) => ({ name, role: 'lead', cli: 'claude', live: alive, ready: true, status: alive ? 'ready' : 'ended', turn_ended: true, queue: [] });
const base = (records) => ({
  id: 'abc123abc123', machine: 'hub', project: '/tmp/project', stub: true, context: 'Build the idea', cards: [], pinned: {}, queues: {}, sent: [],
  sessions: [lead('old', false), lead('next', true)], follow_through: records,
});
const record = (id, extra = {}) => ({ id, kind: 'chat', lead: 'old', state: 'confirmed', text: `request ${id}`, proof: `wcft-${id}`, receipts: [`wcft-${id}`], budget: 1, waits: [], ended_at: '2026-01-01T00:00:00.000Z', ...extra });

test('a first message that was never sent follows everything else the user queued', () => {
  const thread = base([record('r1', { kind: 'first', state: 'pending', text: 'Build the idea', ended_at: undefined })]);
  const [old, next] = thread.sessions;
  old.queue = [
    { id: 'first', text: '[wc:context stub] Build the idea', source: 'context', follow: { kind: 'first' }, follow_id: 'r1', at: '2026-01-01T00:00:00Z' },
    { id: 'fix', text: 'not that one', source: 'user', at: '2026-01-01T00:00:01Z' },
  ];
  // A live restart moves the queue twice.
  threads.migrateEndedLeadQueues({}, thread, next);
  threads.migrateEndedLeadQueues({}, thread, next);
  assert.deepEqual(next.queue.slice(1).map((item) => item.id), ['fix', 'first']);
  const state = stateOf(next.queue[0].text);
  assert.equal(state.first_message_unsent, true);
  assert.equal(state.stub_summary, undefined);
  assert.equal(state.uncertain_first_message, undefined);
  // The context turn ends after the user wrote again while the replacement was starting.
  next.queue = [...next.queue.slice(2), { id: 'later', text: 'and stop', source: 'user', at: '2026-01-02T00:00:00Z' }];
  follow.boundary({ quietGraceMs: 1 }, thread, next);
  assert.deepEqual(next.queue.map((item) => item.id), ['later', 'first']);
});

test('with no tracked first message the saved idea is still the request', () => {
  const thread = base([]);
  threads.migrateEndedLeadQueues({}, thread, thread.sessions[1]);
  assert.match(stateOf(thread.sessions[1].queue[0].text).stub_summary, /Build the idea/);
});

test('an initial queue entry survives restart before its first reservation', () => {
  const thread = base(undefined);
  const [old, next] = thread.sessions;
  old.queue = [{ id: 'first', text: '[wc:context stub] Build the idea', source: 'context', follow: { kind: 'first' } }];
  threads.migrateEndedLeadQueues({}, thread, next);
  const state = stateOf(next.queue[0].text);
  assert.equal(state.first_message_unsent, true);
  assert.equal(state.stub_summary, undefined);
  next.queue.shift();
  next.queue.push({ id: 'correction', text: 'Start with the other page', source: 'user' });
  follow.boundary({ quietGraceMs: 1 }, thread, next);
  assert.deepEqual(next.queue.map((entry) => entry.id), ['correction', 'first']);
});

// An input with the app's own trailer, its visibility recorded on `thread` as a real submit does.
const trailed = (thread, id) => appendTrailer(thread, 'Why?', { show: 'chat', ref: `s-${id}`, body: `id: ${id}\nproof: wcft-${id}` });

async function stored(records, transcripts, extra = {}) {
  const hub = new Hub({ stateDir: await makeDir('app-follow-restart-') });
  await hub.state.init();
  hub.quietGraceMs = 1;
  const f = { hub, submits: [] };
  hub.call = async (machine, route, method, body) => {
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    if (/\/submit$/.test(route)) f.submits.push(body.text);
    return { ok: true };
  };
  hub.client.passThrough = async (machine, route) => ({ status: 200, body: { data: transcripts[route.split('/')[3]] || '' } });
  const thread = { ...base(records), ...extra };
  await hub.save(thread);
  return { ...f, read: () => hub.thread(thread.id) };
}

test('an answer carried over by a live restart is judged only by the lead that gave it', async () => {
  const publication = {};
  for (const [transcripts, expected] of [
    [{ old: turn(trailed(publication, 'r1'), 'Because of the index.') }, { state: 'settled', outcome: 'answered', budget: 1 }],
    [{}, { state: 'confirmed', outcome: undefined, budget: 0 }],
  ]) {
    const f = await stored([record('r1', { claim: { reply: 'Because of the index.' } })], transcripts, publication);
    const thread = structuredClone(await f.read());
    follow.transfer(thread, 'next');
    thread.sessions[1].follow_check_at = new Date(0).toISOString();
    await f.hub.save(thread);
    await follow.check(f.hub);
    const saved = (await f.read()).follow_through[0];
    assert.deepEqual({ state: saved.state, outcome: saved.outcome, budget: saved.budget }, expected);
    assert.equal(f.submits.length, 0);
  }
});

test('an unacknowledged message the old transcript shows is not queued for the replacement', async () => {
  const publication = {};
  const input = trailed(publication, 'r1');
  const f = await stored([record('r1', { state: 'pending', ended_at: undefined }), record('r2', { state: 'pending', ended_at: undefined })], { old: turn(input) }, publication);
  const thread = structuredClone(await f.read());
  thread.sessions[0].queue = ['r1', 'r2'].map((id) => ({ id: `q-${id}`, text: `message ${id}`, source: 'user', follow_id: id, submit_id: `s-${id}`, at: '2026-01-01T00:00:00Z' }));
  thread.queues.old = thread.sessions[0].queue;
  await follow.settleOutgoing(f.hub, thread);
  assert.deepEqual(thread.sessions[0].queue.map((item) => item.id), ['q-r2']);
  assert.deepEqual(thread.sent.map((item) => item.text), ['message r1']);
  assert.deepEqual(thread.follow_through.map((item) => item.state), ['confirmed', 'pending']);
});

test('restart retains an unresolved enrolled submission and its original proof with its owner', () => {
  const pending = record('r1', { state: 'pending', kind: 'first' });
  const thread = base([pending]);
  const [old, next] = thread.sessions;
  const entry = { id: 'first', submit_id: 'submit-1', text: 'Build the idea', source: 'user', follow_id: 'r1', _lead_input: { protocol: 'enrolled', state: 'possible_dispatch', text: 'private reservation' } };
  old.queue = [entry];
  threads.migrateEndedLeadQueues({}, thread, next);
  assert.deepEqual(old.queue, [entry]);
  assert.equal(next.queue.some((item) => item.id === 'first'), false);
  assert.equal(pending.lead, 'old');
  assert.equal(pending.proof, 'wcft-r1');
  assert.equal(stateOf(next.queue[0].text).uncertain_first_message.request, 'request r1');
});

test('late old-lead acceptance settles its answer before refreshing replacement context', async () => {
  const publication = {};
  const input = trailed(publication, 'r1');
  const f = await stored([record('r1', { submit_id: 's-r1', claim: { reply: 'Because of the index.' }, ended_at: undefined })], { old: turn(input, 'Because of the index.') }, publication);
  const thread = await f.read();
  thread.delivered_ids = [];
  thread.sessions[0].queue = [{ id: 'q1', submit_id: 's-r1', text: 'Why?', source: 'user', follow_id: 'r1', _lead_input: { protocol: 'enrolled', state: 'possible_dispatch', session: 'old', text: input } }];
  thread.queues.old = thread.sessions[0].queue;
  const next = thread.sessions[1];
  next.queue = [{ id: 'context', source: 'context', restart_context: true, text: threads.buildRestartContext(thread, null, []) }, { id: 'correction', source: 'user', text: 'Actually, stop' }];
  thread.queues.next = next.queue;
  await f.hub.save(thread);
  f.hub.call = async (machine, route) => {
    assert.match(route, /\/lead-input\/old\/receipts\/s-r1$/);
    return { disposition: 'accepted', turn_id: 'old-turn', turn_state: 'ended', transcript_record: { uuid: 'old-coordinate' }, completion: { session: 'old', type: 'turn-ended', receipt_turn_id: 'old-turn', delivery_id: 'old-end' } };
  };
  await f.hub.withThread(thread.id, async () => require('../app/sessions.js').reconcileLeadThread(f.hub, await f.read()));
  const saved = await f.read();
  assert.equal(saved.follow_through[0].state, 'settled');
  assert.equal(saved.follow_through[0].outcome, 'answered');
  assert.equal(saved.sent.filter((item) => item.submit_id === 's-r1').length, 1);
  assert.deepEqual(saved._receipt_transcript_records['s-r1'], { uuid: 'old-coordinate' });
  assert.deepEqual(saved.sessions[1].queue.map((item) => item.id), ['context', 'correction']);
  const state = stateOf(saved.sessions[1].queue[0].text);
  assert.equal(state.follow_through.history[0].outcome, 'answered');
  assert.equal(state.follow_through.unfinished.length, 0);
  await f.hub.withThread(thread.id, async () => require('../app/sessions.js').reconcileLeadThread(f.hub, await f.read()));
  assert.equal((await f.read()).sent.filter((item) => item.submit_id === 's-r1').length, 1);
});

test('a started round decision transfers and remains available for continuation', async () => {
  const f = await stored([record('decision', { kind: 'card', round: { source: 'merged', card: 'merged' } })], {});
  const thread = structuredClone(await f.read());
  thread.round = { n: 2, title: 'Repair', work: 'fix', decision: 'decision' };
  follow.transfer(thread, 'next');
  assert.equal(thread.follow_through[0].lead, 'next');
  const brief = follow.restartContext(thread).unfinished[0];
  assert.deepEqual(brief.round, { n: 2, title: 'Repair', work: 'fix', started: true });
  assert.equal(JSON.stringify(brief).includes('wcft-decision'), false);
  thread.sessions[1].follow_check_at = new Date(0).toISOString();
  await f.hub.save(thread);
  await follow.check(f.hub);
  assert.ok(f.submits.some(text => text.includes('request decision') && text.includes('id: decision')));
});

test('restart context includes frozen or offered round scope before start', () => {
  const source = record('source', { offers: { q: { round: { option: 'go', when: 'now', title: 'Offered', work: 'plan' } } } });
  const thread = base([source, record('direct', { round: { source: 'next_round', title: 'Saved', work: 'fix' } }), record('offered', { card_id: 'q' })]);
  const unfinished = follow.restartContext(thread).unfinished;
  assert.deepEqual(unfinished[1].round, { source: 'next_round', title: 'Saved', work: 'fix', started: false });
  assert.deepEqual(unfinished[2].round, { option: 'go', when: 'now', title: 'Offered', work: 'plan', started: false });
});

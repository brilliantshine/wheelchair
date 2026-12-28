'use strict';

// Core follow-through lifecycle, against an in-process hub with a scripted machine.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
const handoff = require('../app/handoff.js');
const follow = require('../app/follow-through.js');

const ID = 'abc123abc123';
const LEAD = `wc-${ID}-lead`;

async function fixture(extra = {}, { enrolled = false } = {}) {
  const hub = new Hub({ stateDir: await makeDir('app-follow-') });
  await hub.state.init();
  hub.quietGraceMs = 1;
  const f = { hub, submits: [], evidence: true, fail: false, transcript: '', result: {} };
  const status = { protocol: 1, enrolled: true, enrollment_id: 'fixture', session_instance: 'pane-1', pane_generation: 1, turn_id: null, idle_boundary: 'idle-0' };
  const receipts = new Map();
  hub.call = async (machine, route, method, body) => {
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(route)) {
      if (enrolled) return { ...status };
      throw Object.assign(new Error('not found'), { status: 404 });
    }
    if (enrolled && route.includes('/lead-input/') && route.endsWith('/submit')) {
      if (f.fail) throw Object.assign(new Error('unavailable'), { status: 503 });
      if (receipts.has(body.id)) return receipts.get(body.id);
      f.submits.push(body.text);
      const turn = body.intent === 'send_now' && body.turn_id ? body.turn_id : `turn-${body.id}`;
      const result = { id: body.id, disposition: 'accepted', turn_id: turn, turn_state: 'active', transcript_record: { uuid: `input-${f.submits.length}` } };
      receipts.set(body.id, result);
      status.turn_id = turn;
      status.idle_boundary = null;
      return result;
    }
    if (!/\/submit$/.test(route)) return {};
    if (f.fail) throw Object.assign(new Error('unavailable'), { status: 503 });
    f.submits.push(body.text);
    return { ok: true, ...(f.evidence ? { submit_evidence: { id: body.submit_id, kind: 'transcript' } } : {}), ...f.result };
  };
  hub.client.passThrough = async () => ({ status: 200, body: { data: f.transcript } });
  await hub.save({
    id: ID, machine: 'hub', project: '/tmp/project', cli: 'claude', provider: 'claude', title: 'Follow', cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [],
    sessions: [{ name: LEAD, role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] }], ...extra,
  });
  f.read = () => hub.thread(ID);
  f.lead = async () => (await f.read()).sessions.find((item) => item.name === LEAD);
  f.records = async () => (await f.read()).follow_through || [];
  f.change = (operation) => hub.withThread(ID, async () => {
    const thread = await hub.thread(ID);
    const result = await operation(thread, thread.sessions.find((item) => item.name === LEAD));
    await hub.save(thread);
    return result;
  });
  f.say = (text, options) => hub.withThread(ID, async () => sessions.enqueue(hub, await hub.thread(ID), LEAD, text, 'user', false, options));
  f.event = (type, payload = {}) => hub.withThread(ID, () => sessions.event(hub, { thread_id: ID, session: LEAD, type, ...payload }));
  f.end = (payload = {}) => {
    if (!enrolled) return f.event('turn-ended', payload);
    const turn = status.turn_id;
    status.turn_id = null;
    status.idle_boundary = `idle-${f.submits.length}`;
    return f.event('turn-ended', { receipt_turn_id: turn, delivery_id: `end-${turn}`, ...payload });
  };
  f.tick = async () => { await new Promise((resolve) => setTimeout(resolve, 10)); await follow.check(hub); };
  f.recoveries = () => f.submits.filter((text) => text.startsWith(follow.CONTEXT));
  f.exportReason = async () => handoff.exportReason(hub, await f.read());
  return f;
}
const receipt = (text) => ({ id: text.match(/\nid: (\S+)/)[1], proof: text.match(/\nproof: (\S+)/)[1] });
const answer = (text, input = 'Why?') => `${JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: new Date().toISOString(), message: { role: 'user', content: input } })}\n${JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } })}\n`;

test('history trimming preserves unfinished work and saved consent outcomes', async () => {
  const f = await fixture({ follow_through: [
    { id: 'spent', state: 'confirmed', budget: 0, lead: LEAD, waits: [{ card_id: 'choose' }] },
    { id: 'decision', state: 'settled', budget: 0, offers: { leave: { outcome: { action: 'none' } } } },
    ...Array.from({ length: 198 }, (_, i) => ({ id: `old-${i}`, state: 'settled', budget: 0 })),
  ] });
  await f.say('Check the status');
  const saved = await f.records();
  assert.equal(saved.length, 200);
  assert.deepEqual(saved.slice(0, 2).map((record) => record.id), ['spent', 'decision']);
  assert.ok(!saved.some((record) => record.id === 'old-0'));
});

test('a confirmed request ended after an interim reply gets exactly one continuation', async () => {
  const f = await fixture();
  await f.say('Fix the header');
  assert.match(f.submits[0], /^Fix the header\n\n\[wc:follow-through\]\nref: [\w-]+\nid: wcft-/);
  assert.equal((await f.read()).sent[0].text, 'Fix the header');
  assert.equal((await f.records())[0].state, 'confirmed');
  assert.match(f.submits[0], /\nDisposition card: /);
  f.transcript = answer('Looking now.');
  await f.end();
  assert.equal(await f.exportReason(), 'The lead is busy');
  await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /Saved request:\nFix the header\n\n\[wc:follow-through\]/);
  assert.equal((await f.records())[0].budget, 0);
  assert.equal((await f.read()).sent.length, 1);
  assert.deepEqual(Object.values((await f.read()).follow_publication), ['chat', 'replies']);
  await f.end(); await f.tick(); await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.notEqual(await f.exportReason(), 'The lead is busy');
});

test('an unconfirmed submit stays out of recovery until the lead proves receipt', async () => {
  const f = await fixture();
  f.evidence = false;
  // A bare success with turn bookkeeping, or another submission's evidence, proves nothing.
  f.result = { turn_end_seq: 4, submit_evidence: { id: 'another', kind: 'transcript' } };
  await f.say('Rename it');
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 0);
  assert.equal((await f.records())[0].state, 'pending');
  assert.notEqual(await f.exportReason(), 'The lead is busy');
  const proof = receipt(f.submits[0]);
  await f.change((thread) => {
    assert.equal(follow.verifyReceipt(thread, LEAD, { ...proof, proof: 'f'.repeat(32) }), null);
    assert.equal(follow.verifyReceipt(thread, `${LEAD}-2`, proof), null);
    const record = follow.verifyReceipt(thread, LEAD, proof);
    assert.equal(record.state, 'pending', 'verifying alone does not activate');
    follow.confirm(f.hub, thread, record);
  });
  await f.tick();
  assert.equal(f.recoveries().length, 1);
});

test('an input the machine could not prove is confirmed from its own transcript turn at the boundary', async () => {
  for (const [name, input, recoveries] of [['own receipt', (f) => f.submits[0], 1], ['same words, no receipt', () => 'Rename it', 0]]) {
    const f = await fixture();
    f.evidence = false;
    await f.say('Rename it');
    f.transcript = answer('On it.', input(f));
    await f.end();
    assert.equal((await f.records())[0].state, 'pending', name);
    assert.equal(await f.exportReason(), 'The lead is busy', name);
    await f.tick();
    assert.equal((await f.records())[0].confirmed_by, recoveries ? 'transcript' : undefined, name);
    assert.equal(f.recoveries().length, recoveries, name);
  }
});

test('a Codex bare success is confirmed only by the recorded input in its own transcript', async () => {
  const rows = (input) => [
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: input }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Looking now.' }] } },
  ].map((row) => JSON.stringify(row)).join('\n');
  for (const [name, input, recoveries] of [
    ['exact input', (sent) => sent, 1],
    ['no trailer', () => 'Fix the footer', 0],
    ['another proof', (sent) => sent.replace(/\nproof: \S+/, `\nproof: wcft-${'0'.repeat(32)}`), 0],
    ['a trailer that was never recorded', (sent) => `${sent}\nand more`, 0],
  ]) {
    const f = await fixture({ cli: 'codex', provider: 'gpt', sessions: [{ name: LEAD, role: 'lead', cli: 'codex', provider: 'gpt', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] }] });
    f.evidence = false;
    await f.say('Fix the footer');
    f.transcript = rows(input(f.submits[0]));
    await f.end(); await f.tick();
    assert.equal(f.recoveries().length, recoveries, name);
    assert.equal((await f.records())[0].state, recoveries ? 'confirmed' : 'pending', name);
  }
});

test('a shared turn cannot answer; the separate turn can', async () => {
  const f = await fixture({}, { enrolled: true });
  const claim = (index) => f.change((thread) => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[index])), { outcome: 'answered', reply: 'It is blue.' }));
  await f.say('Why blue?');
  await f.say('And when?');
  const at = (await f.lead()).queue[0].at;
  await f.hub.withThread(ID, async () => sessions.sendNow(f.hub, await f.read(), at));
  await claim(0);
  f.transcript = answer('It is blue.', f.submits[0]);
  await f.end(); await f.tick();
  assert.equal((await f.records())[0].state, 'confirmed');
  assert.match(f.recoveries()[0], /Why blue\?/);
  await claim(2);
  f.transcript = answer('It is blue.', f.submits[2]);
  await f.end(); await f.tick();
  assert.equal((await f.records())[0].state, 'settled');
});

test('an answered claim settles only when the reply is in the lead output', async () => {
  for (const [said, own, recoveries, state] of [['It is blue because of the theme.', true, 0, 'settled'], ['Let me check.', true, 1, 'confirmed'], ['It is blue because of the theme.', false, 1, 'confirmed']]) {
    const f = await fixture();
    await f.say('Why is it blue?');
    await f.change((thread) => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[0])), { outcome: 'answered', reply: 'blue because of the theme' }));
    // The same words under another input's turn answer nothing here.
    f.transcript = answer(said, own ? f.submits[0] : 'Another input');
    await f.end(); await f.tick();
    assert.equal(f.recoveries().length, recoveries, said);
    assert.equal((await f.records())[0].state, state, said);
  }
});

test('queued user input preempts an undelivered continuation and keeps its attempt', async () => {
  const f = await fixture();
  await f.say('Add the button');
  await f.end();
  f.fail = true;
  await f.tick();
  assert.equal((await f.lead()).queue[0].source, follow.SOURCE);
  const queueId = (await f.lead()).queue[0].id;
  assert.equal((await f.records())[0].recovery_id, queueId);
  assert.deepEqual(sessions.publicSession(await f.lead()).queue, []);
  // Never attempted: stands for a continuation the machine definitely refused.
  await f.change((thread, lead) => { delete lead.queue[0].submit_id; delete lead.queue[0]._lead_input; });
  f.fail = false;
  await f.say('Stop, do not add it');
  assert.equal(f.submits.length, 2);
  assert.match(f.submits[1], /^Stop, do not add it/);
  assert.deepEqual((await f.lead()).queue, []);
  assert.equal((await f.records())[0].budget, 1);
  await f.change((thread) => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[1])), { outcome: 'done' }));
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /Add the button/);
  assert.equal((await f.records())[0].budget, 0);
});

test('the check waits behind queued input and session holds', async () => {
  const f = await fixture();
  await f.say('First');
  await f.end();
  await f.event('prompt', { notification_type: 'permission_prompt' });
  await f.tick();
  assert.equal(f.recoveries().length, 0);
  assert.ok((await f.lead()).follow_check_at);
  await f.event('prompt-cleared');
  await f.change((thread, lead) => { lead.queue.push({ id: 'q', text: 'Second', source: 'user', at: new Date().toISOString() }); });
  await f.tick();
  assert.equal(f.recoveries().length, 0);
  assert.equal((await f.lead()).queue.length, 1);
});

test('a linked wait holds only its own request', async () => {
  const f = await fixture();
  await f.say('Offer a fix');
  await f.change((thread) => {
    thread.cards.push({ id: 'card-1', kind: 'question', question: 'Fix it?' });
    follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[0])), { outcome: 'waiting', wait: { card_id: 'card-1' } });
  });
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 0);
  assert.notEqual(await f.exportReason(), 'The lead is busy');
  await f.say('Unrelated request');
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /Unrelated request/);
  await f.end(); await f.tick();
  await f.change((thread) => { thread.cards[0].retracted_at = new Date().toISOString(); follow.wake(f.hub, thread); });
  await f.tick();
  assert.equal(f.recoveries().length, 2);
  assert.match(f.recoveries()[1], /Offer a fix/);
});

test('stops and failures are not normal ends and are never retried', async () => {
  for (const [type, payload] of [['turn-ended', { interrupted: true }], ['turn-failed', { error: 'boom' }], ['limit-hit', { limited_until: new Date(Date.now() - 1000).toISOString() }]]) {
    const f = await fixture();
    await f.say('Do the thing');
    await f.event(type, payload);
    await f.change((thread, lead) => { lead.turn_ended = true; });
    await f.end(); await f.tick(); await f.end(); await f.tick();
    assert.equal(f.recoveries().length, 0, type);
    assert.equal((await f.records())[0].budget, 0, type);
  }
});

test('both limit continuations carry the interrupted visibility and spend no second attempt', async () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const refill = await fixture();
  await refill.say('Visible work');
  assert.equal((await refill.records())[0].budget, 1);
  await refill.end({ reading: { limited_until: past } });
  assert.match(refill.submits[1], /^Continue\.\n\n\[wc:follow-through\]\nref: [\w-]+$/);
  assert.deepEqual(Object.values((await refill.read()).follow_publication), ['chat', 'replies']);
  assert.equal((await refill.read()).sent[1].private, false);
  await refill.end(); await refill.tick();
  assert.equal(refill.recoveries().length, 0);

  const switched = await fixture();
  await switched.hub.withThread(ID, async () => sessions.enqueue(switched.hub, await switched.read(), LEAD, '[wc:from wc-x-worker] result: private', 'result'));
  await switched.change((thread, lead) => { lead.switching = { id: 's1', to: 'default-claude', from: 'default-claude' }; });
  await switched.event('ready', { switch_id: 's1' });
  await switched.end();
  const carried = (await switched.read()).sent.find((item) => item.text.startsWith('[wc:context switch]'));
  assert.equal(carried.private, true);
  assert.deepEqual(Object.values((await switched.read()).follow_publication), ['private']);
});

test('overlapping Send now inputs keep separate records and reconcile read-only', async () => {
  const f = await fixture({}, { enrolled: true });
  await f.say('Change A');
  await f.say('Change B');
  assert.equal(f.submits.length, 1);
  const at = (await f.lead()).queue[0].at;
  await f.hub.withThread(ID, async () => sessions.sendNow(f.hub, await f.read(), at));
  let records = await f.records();
  assert.deepEqual(records.map((item) => [item.text, item.shared]), [['Change A', true], ['Change B', true]]);
  await f.change((thread) => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[1])), { outcome: 'done' }));
  await f.end(); await f.tick();
  records = await f.records();
  assert.deepEqual(records.map((item) => item.state), ['confirmed', 'settled']);
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /inspect read-only first[\s\S]*Change A/);
});

test('an operation claim needs proof only while pending and never activates by itself', async () => {
  const f = await fixture();
  f.evidence = false;
  await f.say('Check the log');
  const proof = receipt(f.submits[0]);
  const saved = structuredClone(await f.read());
  await assert.rejects(f.hub.acceptCard({ thread_id: ID, session: LEAD, kind: 'disposition', id: proof.id, outcome: 'working' }), error => error.agent_reason === true && /not confirmed/.test(error.message));
  assert.deepEqual(await f.read(), saved);
  await f.change((thread) => {
    const before = structuredClone(thread);
    assert.throws(() => follow.claim(thread, LEAD, { id: proof.id }), error => error.agent_reason === true && /not confirmed/.test(error.message));
    assert.deepEqual(thread, before);
    assert.throws(() => follow.claim(thread, `${LEAD}-2`, proof), /does not hold/);
    const record = follow.claim(thread, LEAD, proof);
    assert.equal(record.state, 'pending');
    follow.confirm(f.hub, thread, record);
    assert.equal(follow.claim(thread, LEAD, { id: proof.id }), record);
  });
});

test('transfer withdraws the old lead\'s unattempted continuation and keeps its attempt', async () => {
  const f = await fixture();
  await f.say('Tidy the list');
  await f.end();
  f.fail = true;
  await f.tick();
  await f.change((thread, lead) => {
    delete lead.queue[0].submit_id;
    lead.live = false;
    follow.transfer(thread, `${LEAD}-2`);
    assert.deepEqual(lead.queue, []);
    assert.deepEqual([follow.records(thread)[0].budget, follow.records(thread)[0].recovery_id], [1, undefined]);
  });
});

test('a Send now into a private turn keeps the output after it private', async () => {
  const { transcriptItems } = require('../app/chat.js');
  for (const [first, source] of [['[wc:from w] result: secret', 'result'], ['Hi', 'user']]) {
    const f = await fixture({}, { enrolled: true });
    await f.hub.withThread(ID, async () => sessions.enqueue(f.hub, await f.hub.thread(ID), LEAD, first, source));
    await f.change(async (thread, lead) => {
      lead.queue.push({ id: 'q2', text: 'Status?', source: 'user', at: new Date().toISOString() });
      thread.queues[LEAD] = lead.queue;
      await sessions.deliver(f.hub, thread, lead, { midTurn: true });
    });
    const row = (value) => JSON.stringify(value);
    const raw = [
      row({ type: 'user', origin: { kind: 'human' }, message: { content: f.submits[0] } }),
      row({ type: 'user', origin: { kind: 'human' }, message: { content: f.submits[1] } }),
      row({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Output after' }] } }),
    ].join('\n');
    const shown = transcriptItems('claude', raw, await f.read()).map((item) => item.text);
    assert.deepEqual(shown, source === 'result' ? ['Status?'] : ['Hi', 'Status?', 'Output after']);
    assert.equal(require('../app/follow-through-publication.js').publicEntries([(await f.read()).sent.at(-1)], await f.read())[0].text, 'Status?');
  }
});

test('a replacement lead resumes with the same budget and a stale lead is refused', async () => {
  const f = await fixture();
  await f.say('Finish the guide');
  await f.end();
  const old = receipt(f.submits[0]);
  const next = `${LEAD}-2`;
  await f.change((thread, lead) => {
    lead.live = false;
    thread.sessions.push({ name: next, role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] });
    follow.transfer(thread, next);
    assert.equal(follow.verifyReceipt(thread, LEAD, old), null);
    assert.equal(follow.verifyReceipt(thread, next, old), null);
    assert.deepEqual(follow.restartContext(thread).unfinished.map((item) => [item.request, item.automatic_attempts_left]), [['Finish the guide', 1]]);
    assert.doesNotMatch(JSON.stringify(follow.restartContext(thread)), new RegExp(old.proof));
  });
  await f.hub.withThread(ID, () => sessions.event(f.hub, { thread_id: ID, session: next, type: 'turn-ended' }));
  await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.equal((await f.records())[0].lead, next);
});

test('prepared card decisions are tracked and passive or ineligible input is not', async () => {
  const f = await fixture();
  const enqueue = (text, source, options) => f.hub.withThread(ID, async () => sessions.enqueue(f.hub, await f.read(), LEAD, text, source, false, options));
  await enqueue('[wc:from app] notice', 'app');
  assert.equal((await f.records()).length, 0);
  await f.end();
  await enqueue('[card c1] picked: Fix it', 'card', { onEnqueued: (entry) => follow.prepare(entry, { card_id: 'c1', choice: 'Fix it' }) });
  assert.deepEqual((await f.records()).map((item) => [item.kind, item.card_id, item.choice]), [['card', 'c1', 'Fix it']]);

  await f.end();
  await enqueue('[wc:context stub] Saved idea', 'context', { followThrough: { first: true } });
  assert.equal(follow.firstRecord(await f.read()).text, '[wc:context stub] Saved idea');

  const special = await fixture({ package: { items: [] } });
  await special.say('Coordinate');
  assert.equal(special.submits[0], 'Coordinate');
});

test('an ambiguously attempted legacy continuation stays pinned ahead of a correction', async () => {
  const f = await fixture();
  await f.say('Update the copy');
  await f.end();
  f.fail = true;
  await f.tick();
  assert.ok((await f.lead()).queue[0].submit_id);
  assert.equal((await f.records())[0].budget, 1);
  f.fail = false;
  await f.say('Never mind');
  assert.deepEqual((await f.lead()).queue.map((entry) => entry.source), [follow.SOURCE, 'user']);
  assert.equal(f.submits.length, 1);
  assert.equal((await f.records())[0].budget, 1);
  assert.equal(f.recoveries().filter((text) => text.includes('Update the copy')).length, 0);
});

test('a continuation reconciled out of the queue is not sent twice', async () => {
  const f = await fixture();
  await f.say('Ship the note');
  await f.end();
  f.fail = true;
  await f.tick();
  await f.change((thread, lead) => { lead.queue = []; thread.queues[LEAD] = []; });
  f.fail = false;
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 0);
  assert.equal((await f.records())[0].budget, 0);
});

test('a switch continuation after an interrupted turn is the work\'s only retry', async () => {
  const f = await fixture();
  await f.say('Long job');
  await f.end({ interrupted: true });
  await f.change((thread, lead) => { lead.switching = { id: 's1', to: 'default-claude', from: 'default-claude' }; lead.turn_ended = true; });
  assert.equal((await f.records())[0].budget, 0);
  await f.event('ready', { switch_id: 's1' });
  assert.match(f.submits[1], /^\[wc:context switch\]/);
  assert.equal((await f.read()).sent[1].private, false);
  await f.end(); await f.tick();
  assert.equal(f.recoveries().length, 0);
});

test('a held transcript read leaves the thread writable and a later message invalidates its result', async () => {
  const f = await fixture();
  await f.say('First thought');
  await f.change(thread => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[0])), { outcome: 'answered', reply: 'Done.' }));
  await f.end();
  const started = Promise.withResolvers(), held = Promise.withResolvers();
  let reads = 0;
  f.hub.client.passThrough = async () => {
    reads++;
    started.resolve();
    await held.promise;
    return { status: 200, body: { data: answer('Done.', f.submits[0]) } };
  };
  const tick = f.tick();
  try {
    await Promise.race([started.promise, tick.then(() => assert.fail('missing transcript request'))]);
    assert.equal(f.hub.isThreadLocked(ID), false);
    await follow.check(f.hub);
    assert.equal(reads, 1);
    await f.say('Second thought');
    assert.equal(f.submits.length, 2);
  } finally {
    held.resolve();
    await tick;
  }
  assert.equal((await f.records())[0].state, 'confirmed');
  assert.equal(f.recoveries().length, 0);
  assert.match(f.submits[1], /Second thought/);
});

test('agy refusal recovery defers follow-through, preserves reply visibility, and closes cleanly on exhaustion', async () => {
  const f = await fixture({
    cli: 'agy', provider: 'gemini',
    sessions: [{
      name: LEAD, role: 'lead', cli: 'agy', provider: 'gemini', account: 'default-gemini',
      transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt'], versionString: '1.6.2' },
      live: true, ready: true, status: 'ready', turn_ended: true, queue: [],
      session_instance: 'pane-1', pane_generation: 1,
      _lead_input_enrollment: { session: LEAD, session_instance: 'pane-1', pane_generation: 1, state: 'committed', id: 'pane-1', protocol: 1, account: 'default-gemini' },
    }],
  }, { enrolled: true });

  await f.say('Check the logs');
  assert.equal(f.submits.length, 1);
  assert.equal((await f.lead()).turn_visibility, 'public');

  // Recoverable refusal defers follow-through (no ended_at, no follow-through recovery prompt) and sends refusal follow-up preserving public reply visibility
  const turn1 = (await f.lead()).active_completion_hold.turn_id;
  await f.event('turn-ended', {
    delivery_id: 'ft-ref-1', session_instance: 'pane-1', pane_generation: 1, account: 'default-gemini',
    native_outcome: 'completed', receipt_turn_id: turn1,
    native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_shell'] },
  });
  assert.equal(f.submits.length, 2);
  assert.match(f.submits[1], /^\[wc:from app\] run_command is not available/);
  assert.equal((await f.lead()).turn_visibility, 'public');
  assert.equal((await f.records())[0].ended_at, undefined);
  assert.equal((await f.records())[0].budget, 1);
  await f.tick();
  assert.equal(f.recoveries().length, 0);

  // Clean end after refusal recovery evaluates follow-through normally
  const turn2 = (await f.lead()).active_completion_hold.turn_id;
  await f.event('turn-ended', {
    delivery_id: 'ft-clean-1', session_instance: 'pane-1', pane_generation: 1, account: 'default-gemini',
    native_outcome: 'completed', receipt_turn_id: turn2,
  });
  assert.ok((await f.records())[0].ended_at);
  await f.tick();
  assert.equal(f.recoveries().length, 1);

  // Exhaustion failure interrupts live follow-through so timer cannot send a 4th automatic prompt
  const turn3 = (await f.lead()).active_completion_hold.turn_id;
  await f.event('turn-ended', {
    delivery_id: 'ft-clean-2', session_instance: 'pane-1', pane_generation: 1, account: 'default-gemini',
    native_outcome: 'completed', receipt_turn_id: turn3,
  });
  await f.say('Second request');
  const turn4 = (await f.lead()).active_completion_hold.turn_id;
  await f.event('turn-failed', {
    delivery_id: 'ft-fail-1', session_instance: 'pane-1', pane_generation: 1, account: 'default-gemini',
    native_outcome: 'failed', receipt_turn_id: turn4,
    error: 'Antigravity ended the turn after refusing run_command. The automatic retry limit was reached',
    native_refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
  });
  const secondRecord = (await f.records()).at(-1);
  assert.equal(secondRecord.interrupted, 'failed');
  assert.equal(secondRecord.budget, 0);
  const countBefore = f.submits.length;
  await f.tick();
  assert.equal(f.submits.length, countBefore);
});

test('a condensed Claude reply settles its answer, and private reasoning does not', async () => {
  for (const [marked, state] of [[true, 'settled'], [false, 'open']]) {
    const f = await fixture({}, { enrolled: true });
    await f.say('Is it done?');
    await f.change(thread => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[0])), { outcome: 'answered', reply: 'It is done and pushed.' }));
    f.transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: f.submits[0] } },
      { type: 'assistant', ...(marked ? { staysIfReplyIsCut: true } : {}), message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'The work is finished.' }] } },
    ].map(row => JSON.stringify(row)).join('\n');
    await f.end(); await f.tick();
    assert.equal((await f.records())[0].state === 'settled', state === 'settled');
    assert.equal(f.recoveries().length, marked ? 0 : 1);
  }
});

test('native Claude steers settle their own replies while opening input stays shared', async () => {
  const f = await fixture({}, { enrolled: true });
  await f.change((thread, lead) => { lead.transport = 'native'; lead.cli_session_id = 'native-session'; });
  await f.say('Opening');
  for (const text of ['First steer', 'Second steer']) {
    await f.say(text);
    const at = (await f.lead()).queue[0].at;
    await f.hub.withThread(ID, async () => sessions.sendNow(f.hub, await f.read(), at));
  }
  const records = await f.records();
  assert.equal(records[0].shared, true);
  assert.deepEqual(records.slice(1).map(r => [r.steered, r.shared]), [[true, undefined], [true, undefined]]);
  for (const [index, reply] of [[1, 'First answer.'], [2, 'Second answer.']]) {
    await f.change(thread => follow.dispose(f.hub, thread, follow.verifyReceipt(thread, LEAD, receipt(f.submits[index])), { outcome: 'answered', reply }));
  }
  const rows = [{ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: f.submits[0] } }];
  for (const [index, reply] of [[1, 'First answer.'], [2, 'Second answer.']]) {
    rows.push({ type: 'attachment', entrypoint: 'sdk-cli', sessionId: 'native-session', isSidechain: false, attachment: { type: 'queued_command', commandMode: 'prompt', hostsOwnTurn: true, delivery_id: `delivery-${index}`, prompt: f.submits[index] } });
    rows.push({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } });
  }
  f.transcript = rows.map(JSON.stringify).join('\n');
  await f.end(); await f.tick();
  assert.deepEqual((await f.records()).slice(1).map(r => r.state), ['settled', 'settled']);
  assert.equal(f.recoveries().length, 1); // opening input remains shared
});

test('Codex native mid-turn input retains the shared continuation rule', () => {
  const thread = {};
  const target = { name: LEAD, role: 'lead', cli: 'codex', transport: 'native' };
  const entry = { id: 'entry', submit_id: 'submit', source: 'user', text: 'Status?' };
  const record = follow.reserve(thread, target, entry, { midTurn: true });
  assert.equal(record.shared, true);
  assert.equal(record.steered, undefined);
});

test('hub HTTP preserves only marked client refusals through both error handlers', async () => {
  const { setup, close, thread, machinePost } = require('./helpers/app.js');
  const { refusal } = require('../app/state.js');
  const { errorBody } = require('../app/routes.js');
  const c = await setup();
  try {
    const made = await thread(c, { cli: 'claude' });
    const lead = made.sessions[0].name;
    const outer = await machinePost(c, '/machine/session', { action: 'start', calling_session: lead, role: 'worker', round: 0 });
    assert.equal(outer.status, 400);
    assert.equal(outer.body.agent_reason, true);
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const file = path.join(c.state, 'threads', `${made.id}.json`);
    const before = await fs.readFile(file, 'utf8');
    const denied = await machinePost(c, '/machine/session', { action: 'start', calling_session: lead, role: 'worker' });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.agent_reason, true);
    assert.equal(await fs.readFile(file, 'utf8'), before);
    const local = await machinePost(c, '/machine/round', { action: 'start', calling_session: lead, record: 'missing', title: 'Next', work: 'plan' });
    assert.equal(local.status, 409);
    assert.equal(local.body.agent_reason, true);
    const unmarked = await machinePost(c, '/machine/round', { action: 'invalid', calling_session: lead });
    assert.equal(unmarked.status, 400);
    assert.equal(unmarked.body.agent_reason, undefined);
    c.machine.startFailure = () => ({ status: 500, body: { error: 'failed', agent_reason: true } });
    const serverError = await machinePost(c, '/machine/session', { action: 'start', calling_session: lead, role: 'mapper', attempt_id: 'marked-server-error' });
    assert.equal(serverError.status, 503);
    assert.equal(serverError.body.agent_reason, undefined);
    assert.equal(errorBody(refusal(500, 'failed')).agent_reason, undefined);
  } finally { await close(c); }
});

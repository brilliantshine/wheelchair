'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const checks = require('../app/delivery-checks.js');
const { resolveCard } = require('../app/cards.js');
function fixture() {
  const target = { name: 'worker', role: 'worker', live: true, ready: true, turn_ended: false, pane_generation: 2, queue: [] };
  const thread = { id: 't', sessions: [target], cards: [], pinned: {}, delivered_ids: [] };
  let saves = 0, ends = 0;
  const hub = { save: async () => { saves++; } };
  const send = (type, extra = {}) => checks.verdict(hub, thread, target, { type, session: target.name, pane_generation: 2, idle_since: new Date().toISOString(), delivery_id: randomUUID(), ...extra }, { held: s => Boolean(s.permission_open), end: async () => { ends++; target.turn_ended = true; return { ok: true }; } });
  return { target, thread, send, get saves() { return saves; }, get ends() { return ends; } };
}
test('idle clears prompt hold and ends only an unheld turn', async () => {
  const f = fixture(); f.target.queue = Array.from({ length: 163 }, (_, i) => ({ text: String(i) }));
  await f.send('idle-blocked', { reason: 'prompt' }); assert.equal(f.thread.cards.length, 1); assert.ok(f.target.prompt_hold);
  await f.send('idle-blocked', { reason: 'prompt' }); assert.equal(f.thread.cards.length, 1);
  await f.send('idle', { pane_generation: 1 }); assert.ok(f.target.prompt_hold);
  f.target.permission_open = true; await f.send('idle'); assert.equal(f.target.prompt_hold, undefined); assert.equal(f.ends, 0); assert.equal(f.thread.cards[0].resolved_note, 'Cleared');
  f.target.permission_open = false; await f.send('idle'); assert.equal(f.ends, 1); assert.equal(f.target.queue.length, 163);
});
test('blocked requires queue; dismissal retains hold and a later verdict reposts; idle clears on ended turn', async () => {
  const f = fixture(); await f.send('idle-blocked'); assert.equal(f.thread.cards.length, 0);
  f.target.queue.push({ text: 'hello' }); await f.send('idle-blocked', { reason: 'draft' });
  resolveCard(f.thread.cards[0], 'user', 'Dismissed'); assert.ok(f.target.prompt_hold); assert.equal(f.target.queue.length, 1);
  await f.send('idle-blocked', { reason: 'draft' }); assert.equal(f.thread.cards.length, 2);
  resolveCard(f.thread.cards[1], 'user', 'Dismissed'); f.target.turn_ended = true; await f.send('idle');
  assert.equal(f.target.prompt_hold, undefined); assert.equal(f.ends, 0); assert.ok(f.saves >= 4);
});

test('idle event drains only the head of a 163-message queue and duplicate is ignored', async () => {
  const { setup, close, thread: createThread, machinePost, event } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const c = await setup({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '600000', WHEELCHAIR_QUIET_GRACE_MS: '600000' } });
  try {
    const t = await createThread(c); const lead = t.sessions[0];
    const sub = await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'idle-sub', brief: 'work' });
    assert.equal(sub.status, 200);
    const started = await machinePost(c, '/machine/session', { calling_session: sub.body.session.name, action: 'start', role: 'worker', attempt_id: 'idle-test', brief: 'work' });
    assert.equal(started.status, 200); const name = started.body.session.name;
    const hub = new Hub({ stateDir: c.state }); const state = await hub.thread(t.id); const worker = state.sessions.find(s => s.name === name);
    worker.turn_ended = false; worker.queue = Array.from({ length: 163 }, (_, i) => ({ id: randomUUID(), text: `message ${i}`, source: 'session' })); state.queues[name] = worker.queue; await hub.save(state);
    const delivery_id = randomUUID(); const extra = { delivery_id, idle_since: new Date(Date.now() + 1000).toISOString() };
    assert.deepEqual(await hub.event({ thread_id: t.id, session: name, type: 'idle', ...extra }), { ok: true });
    let saved = await hub.thread(t.id); assert.equal(saved.sessions.find(s => s.name === name).queue.length, 162);
    assert.equal(c.machine.sessions.get(name).submits.length, 1);
    assert.deepEqual(await hub.event({ thread_id: t.id, session: name, type: 'idle', ...extra }), { ok: true, duplicate: true });
    saved = await hub.thread(t.id); assert.equal(saved.sessions.find(s => s.name === name).queue.length, 162); assert.equal(c.machine.sessions.get(name).submits.length, 1);
  } finally { await close(c); }
});

test('enrolled receipt and unsettled completion preserve the lead turn and approved card wording', async () => {
  const f = fixture(); f.target.role = 'lead';
  f.target.queue = [{ text: 'pending', submit_id: randomUUID(), _lead_input: { protocol: 'enrolled', state: 'pending' } }];
  await f.send('idle'); assert.equal(f.ends, 0); assert.equal(f.thread.cards.length, 0);
  await f.send('idle-blocked', { reason: 'prompt' }); assert.equal(f.thread.cards.length, 1);
  assert.match(f.thread.cards[0].body, /answer it\. A message to it may not have gone through; if its messages don't resume, restart the lead\./);
  f.target.queue = []; f.target.active_completion_hold = { turn_id: 'x' }; await f.send('idle');
  assert.equal(f.ends, 0); assert.equal(f.target.prompt_hold, undefined);
});

test('prompt hold blocks ordinary delivery while Send now priority and mid-turn bypass it', () => {
  const { canDeliver } = require('../app/sessions.js');
  const f = fixture(); f.target.turn_ended = true; f.target.prompt_hold = { card: 'card' }; f.target.queue = [{ text: 'hello' }];
  assert.equal(canDeliver({}, f.thread, f.target), false);
  f.target.queue[0].send_now_priority = true; assert.equal(canDeliver({}, f.thread, f.target), true);
  delete f.target.queue[0].send_now_priority; assert.equal(canDeliver({}, f.thread, f.target, true), true);
});

async function inProcess(role = 'reviewer') {
  const { Hub } = require('../app/hub.js'); const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('idle-hub-') }); await hub.state.init(); hub.quietGraceMs = 600000;
  const f = { hub, transcript: '', submits: [] };
  hub.call = async (_machine, route, _method, body) => {
    if (route.endsWith('/submit')) { f.submits.push(body.text); return { ok: true }; }
    return {};
  };
  hub.client.passThrough = async () => ({ status: 200, body: { data: f.transcript } });
  hub.reportSleep = async () => {};
  f.id = 'abc123abc123'; f.lead = 'wc-abc123abc123-lead'; f.agent = 'wc-abc123abc123-reviewer';
  const lead = { name: f.lead, role: 'lead', cli: 'codex', provider: 'gpt', live: true, ready: true, turn_ended: true, queue: [] };
  const agent = { name: f.agent, started_by: f.lead, role, cli: 'codex', provider: 'gpt', live: true, ready: true, turn_ended: false, owes_reply: true, turn_started_at: '2020-01-01T00:00:00.000Z', queue: [] };
  await hub.save({ id: f.id, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'gpt', title: 'Idle', cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [], sessions: [lead, agent] });
  f.read = () => hub.thread(f.id);
  f.send = (name, type, extra = {}) => hub.event({ thread_id: f.id, session: name, type, delivery_id: randomUUID(), idle_since: new Date().toISOString(), ...extra });
  f.change = fn => hub.withThread(f.id, async () => { const t = await f.read(); fn(t); await hub.save(t); });
  return f;
}
const reportTranscript = text => JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } });

test('idle reads a reviewer transcript and late end cannot repeat report or deliver to target', async () => {
  const f = await inProcess(); f.transcript = reportTranscript('VERDICT: PASS');
  await f.send(f.agent, 'idle'); let t = await f.read();
  assert.equal(t.cards.filter(c => c.kind === 'result').length, 1); assert.match(f.submits[0], /VERDICT: PASS/);
  const endedAt = t.sessions[1].turn_ended_at; const submissions = f.submits.length;
  await f.change(t => { t.sessions[1].queue.push({ id: randomUUID(), text: 'must stay queued', source: 'session' }); });
  await f.send(f.agent, 'turn-ended', { 'last-assistant-message': 'SECOND REPORT' }); t = await f.read();
  assert.equal(t.cards.filter(c => c.kind === 'result').length, 1); assert.equal(t.sessions[1].turn_ended_at, endedAt);
  assert.equal(t.sessions[1].queue.length, 1); assert.equal(f.submits.length, submissions);
});

test('late end delivers a newly available report and records quota without changing idle timestamp', async () => {
  const f = await inProcess(); await f.send(f.agent, 'idle'); let t = await f.read();
  const endedAt = t.sessions[1].turn_ended_at; assert.equal(t.cards.length, 0);
  const limited = new Date(Date.now() + 3600000).toISOString();
  await f.send(f.agent, 'turn-ended', { 'last-assistant-message': 'LATE REPORT', reading: { limited_until: limited } });
  t = await f.read(); assert.equal(t.sessions[1].turn_ended_at, endedAt); assert.equal(t.sessions[1].limited_until, limited);
  assert.equal(t.cards.filter(c => c.kind === 'result').length, 1); assert.match(f.submits.join('\n'), /LATE REPORT/);
});

test('idle arms quiet and marks follow-through boundary once', async () => {
  const f = await inProcess('worker');
  await f.change(t => { const lead = t.sessions[0]; lead.turn_ended = false; lead.turn_started_at = '2020-01-01T00:00:00.000Z'; t.follow_through = [{ id: 'request', lead: lead.name, state: 'confirmed', budget: 1, delivered_at: '2020-01-01T00:00:00.000Z' }]; });
  await f.send(f.agent, 'idle'); let t = await f.read(); assert.ok(t.sessions[1].quiet_check_at);
  await f.send(f.lead, 'idle'); t = await f.read(); assert.ok(t.follow_through[0].ended_at); const ended = t.follow_through[0].ended_at;
  await f.send(f.lead, 'turn-ended'); t = await f.read(); assert.equal(t.follow_through[0].ended_at, ended);
});

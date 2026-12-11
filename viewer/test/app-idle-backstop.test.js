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
    const started = await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'worker', attempt_id: 'idle-test', brief: 'work' });
    assert.equal(started.status, 200); const name = started.body.session.name;
    const hub = new Hub({ stateDir: c.state }); const state = await hub.thread(t.id); const worker = state.sessions.find(s => s.name === name);
    worker.turn_ended = false; worker.queue = Array.from({ length: 163 }, (_, i) => ({ id: randomUUID(), text: `message ${i}`, source: 'session' })); state.queues[name] = worker.queue; await hub.save(state);
    const delivery_id = randomUUID(); const extra = { delivery_id, idle_since: new Date(Date.now() + 1000).toISOString() };
    assert.equal((await event(c, t.id, name, 'idle', extra)).status, 200);
    let saved = await hub.thread(t.id); assert.equal(saved.sessions.find(s => s.name === name).queue.length, 162);
    assert.equal(c.machine.sessions.get(name).submits.length, 1);
    assert.equal((await event(c, t.id, name, 'idle', extra)).status, 200);
    saved = await hub.thread(t.id); assert.equal(saved.sessions.find(s => s.name === name).queue.length, 162); assert.equal(c.machine.sessions.get(name).submits.length, 1);
  } finally { await close(c); }
});

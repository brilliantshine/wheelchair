'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { makeTemp } = require('../../test-support/run-dir.js');
const { ActivityTracker } = require('../../machine/lib/activity.js');
const { MachineService } = require('../../machine/service.js');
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

const { sharedSetup, thread: createThread, machinePost, event, card, api } = require('./helpers/app.js');
const { Hub } = require('../app/hub.js');
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 8000) { const end = Date.now() + timeout; while (Date.now() < end) { const v = await fn(); if (v) return v; await delay(20); } assert.fail('timed out waiting for condition'); }
const shared = sharedSetup({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '600000', WHEELCHAIR_QUIET_GRACE_MS: '600000' } });
// The app fixture: a real isolated server and fake machine; events go through POST /machine/events.
async function app(work) {
  const c = await shared.setup();
  const t = await createThread(c); const lead = t.sessions[0]; const hub = new Hub({ stateDir: c.state });
  const f = { c, t, lead, hub };
  f.start = async (starter, role, id) => { const r = await machinePost(c, '/machine/session', { calling_session: starter.name, action: 'start', role, ...(role === 'reviewer' ? { provider: 'gpt' } : {}), attempt_id: id, brief: 'work' }); assert.equal(r.status, 200); return r.body.session; };
  f.read = () => hub.thread(t.id); f.sess = async s => (await f.read()).sessions.find(x => x.name === (s.name || s));
  f.change = async fn => { const state = await f.read(); fn(state); await hub.save(state); };
  f.submits = s => c.machine.sessions.get(s.name || s).submits || [];
  f.idle = (s, type = 'idle', extra = {}) => event(c, t.id, s.name, type, { delivery_id: randomUUID(), idle_since: new Date(Date.now() + 1000).toISOString(), ...extra });
  f.end = (s, extra) => event(c, t.id, s.name, 'turn-ended', extra);
  f.results = async () => (await f.read()).cards.filter(x => x.kind === 'result');
  f.prompts = async () => (await f.read()).cards.filter(x => x.reason === 'prompt_stuck');
  await work(f);
}
const entries = (n, source = 'session') => Array.from({ length: n }, (_, i) => ({ id: randomUUID(), text: `message ${i}`, source, at: new Date(Date.now() + i).toISOString() }));
const reportTranscript = text => JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } });
const asWorker = async f => { const sub = await f.start(f.lead, 'sub-lead', 'idle-sub'); return { sub, worker: await f.start(sub, 'worker', 'idle-worker') }; };

async function waitForIdleAfterSubmit(f, observation) {
  const { sub, worker } = await asWorker(f);
  await f.end(worker);
  await until(async () => (await f.sess(worker)).turn_ended);

  const tracker = new ActivityTracker();
  const adapter = { observeTerminalState: () => observation };
  const pane = 'unchanged pane';
  await tracker.sample(worker, adapter, pane, Date.now() - 20000);

  // The fake machine records a submit before sending its HTTP reply to the hub.
  const submits = [];
  let inputAt;
  submits.push = function (...messages) {
    if (inputAt === undefined) {
      inputAt = Date.now() - 1;
      tracker.input(worker.name, inputAt);
    }
    return Array.prototype.push.apply(this, messages);
  };
  f.c.machine.sessions.get(worker.name).submits = submits;
  const send = text => card(f.c, f.t.id, sub.name, { kind: 'message', to: worker.name, text });
  assert.equal((await send('first message')).status, 202);
  const started = await until(async () => {
    const session = await f.sess(worker);
    return !session.turn_ended && session.turn_started_at;
  });
  assert.ok(inputAt < Date.parse(started));
  assert.equal((await send('next message')).status, 202);
  await until(async () => (await f.sess(worker)).queue.length === 1);
  assert.equal(submits.length, 1);

  const sampleAt = inputAt + 300000;
  await tracker.sample(worker, adapter, pane, sampleAt - tracker.sampleMs);
  const sample = await tracker.sample(worker, adapter, pane, sampleAt);
  assert.equal(sample.idleSince, inputAt);
  const stamp = { idle_since: new Date(sample.idleSince).toISOString(), sampled_at: new Date(sample.now).toISOString() };
  return { worker, started, sample, stamp, submits };
}

async function applyVerdict(f, worker, type, extra) {
  const delivery_id = randomUUID();
  assert.equal((await f.idle(worker, type, { ...extra, delivery_id })).status, 202);
  await until(async () => (await f.read()).delivered_ids.includes(delivery_id));
}

test('a sample taken after the submit reply ends an unchanged quiet turn and releases the next message', () => app(async f => {
  const { worker, sample, stamp, submits } = await waitForIdleAfterSubmit(f, { focus: 'composer', composer: { found: true, focused: true, empty: true } });
  assert.equal(sample.reason, null);
  await applyVerdict(f, worker, 'idle', stamp);
  assert.equal((await f.sess(worker)).turn_end_reason, 'idle');
  await until(() => submits.length === 2);
  assert.match(submits[1], /next message$/);
}));

test('a fresh sample alerts on an unchanged prompt and an earlier sample cannot clear the hold', () => app(async f => {
  const { worker, started, sample, stamp, submits } = await waitForIdleAfterSubmit(f, { focus: 'modal' });
  assert.equal(sample.reason, 'prompt');
  await applyVerdict(f, worker, 'idle-blocked', { ...stamp, reason: sample.reason });
  const held = await f.sess(worker);
  assert.equal((await f.prompts()).length, 1);
  assert.equal(held.prompt_hold.reason, 'prompt');
  assert.equal(held.queue.length, 1);
  assert.equal(submits.length, 1);

  await applyVerdict(f, worker, 'idle', { ...stamp, sampled_at: new Date(Date.parse(started) - 1).toISOString() });
  assert.deepEqual((await f.sess(worker)).prompt_hold, held.prompt_hold);
  assert.equal(submits.length, 1);
}));

test('idle event drains only the head of a 163-message queue and a duplicate delivery id does nothing', () => app(async f => {
  const { worker } = await asWorker(f);
  await f.change(t => { const w = t.sessions.find(s => s.name === worker.name); w.turn_ended = false; w.queue = entries(163); t.queues[worker.name] = w.queue; });
  const delivery_id = randomUUID(); const extra = { delivery_id, idle_since: new Date(Date.now() + 1000).toISOString() };
  const first = await event(f.c, f.t.id, worker.name, 'idle', extra);
  assert.equal(first.status, 202);
  await until(async () => f.submits(worker).length === 1 && (await f.sess(worker)).queue.length === 162);
  assert.equal((await f.sess(worker)).queue.length, 162); assert.equal((await f.sess(worker)).turn_end_reason, 'idle');
  const again = await event(f.c, f.t.id, worker.name, 'idle', extra);
  assert.equal(again.status, 200); assert.equal(again.body.duplicate, true);
  await delay(200); assert.equal(f.submits(worker).length, 1); assert.equal((await f.sess(worker)).queue.length, 162);
}));

test('idle reads a reviewer transcript, the lead receives the report, and a late end repeats nothing', () => app(async f => {
  await f.end(f.lead);
  const reviewer = await f.start(f.lead, 'reviewer', 'idle-rev');
  f.c.machine.sessions.get(reviewer.name).transcript = reportTranscript('VERDICT: PASS');
  assert.equal((await f.idle(reviewer)).status, 202);
  await until(async () => {
    const pasted = f.submits(f.lead).some(x => x.includes(`[wc:from ${reviewer.name}] result: VERDICT: PASS`));
    return pasted && (await f.sess(f.lead)).queue.length === 0;
  });
  let state = await f.sess(reviewer); const endedAt = state.turn_ended_at; assert.equal(state.finished, true); assert.equal(state.turn_ended, true);
  assert.equal((await f.results()).length, 1);
  await f.change(t => { const r = t.sessions.find(s => s.name === reviewer.name); r.queue = entries(1); t.queues[reviewer.name] = r.queue; });
  const leadSubmits = f.submits(f.lead).length;
  assert.equal((await f.end(reviewer, { 'last-assistant-message': 'SECOND REPORT' })).status, 202);
  await delay(300); state = await f.sess(reviewer);
  assert.equal((await f.results()).length, 1); assert.equal(state.turn_ended_at, endedAt);
  assert.equal(state.queue.length, 1); assert.equal(f.submits(reviewer).length, 0); assert.equal(f.submits(f.lead).length, leadSubmits);
}));

test('a late end reports when the idle end produced none, and applies the quota hold from its reading', () => app(async f => {
  await f.end(f.lead);
  const reviewer = await f.start(f.lead, 'reviewer', 'idle-late');
  assert.equal((await f.idle(reviewer)).status, 202);
  let state = await f.sess(reviewer); const endedAt = state.turn_ended_at; assert.ok(endedAt); assert.equal((await f.results()).length, 0);
  assert.equal(state.turn_end_reason, 'idle'); assert.equal(state.finished, undefined);
  const limited = new Date(Date.now() + 3600000).toISOString();
  assert.equal((await f.end(reviewer, { 'last-assistant-message': 'LATE REPORT', reading: { account: state.account, limited_until: limited } })).status, 202);
  await until(() => f.submits(f.lead).some(x => x.includes('LATE REPORT')));
  state = await f.sess(reviewer);
  assert.equal(state.turn_ended_at, endedAt); assert.equal((await f.results()).length, 1); assert.equal(state.turn_end_reason, undefined);
  assert.equal(state.limited_until, limited);
}));

test('idle arms the quiet watcher on a worker and marks the lead follow-through boundary once', () => app(async f => {
  const { worker } = await asWorker(f);
  await f.change(t => { const lead = t.sessions[0]; lead.turn_ended = false; lead.turn_started_at = '2020-01-01T00:00:00.000Z'; t.follow_through = [{ id: 'request', lead: lead.name, state: 'confirmed', budget: 1, delivered_at: '2020-01-01T00:00:00.000Z' }]; t.sessions.find(s => s.name === worker.name).turn_ended = false; });
  assert.equal((await f.idle(worker)).status, 202);
  assert.ok((await f.sess(worker)).quiet_check_at); assert.equal((await f.sess(worker)).turn_ended, true);
  assert.equal((await f.idle(f.lead)).status, 202);
  let state = await f.read(); const ended = state.follow_through[0].ended_at; assert.ok(ended);
  await f.end(f.lead); state = await f.read(); assert.equal(state.follow_through[0].ended_at, ended);
}));

test('a stale-generation idle does not clear the hold; a valid idle on an ended turn does', () => app(async f => {
  const { worker } = await asWorker(f);
  await f.change(t => { const w = t.sessions.find(s => s.name === worker.name); w.turn_ended = false; w.pane_generation = 4; w.queue = entries(2); t.queues[worker.name] = w.queue; });
  await f.idle(worker, 'idle-blocked', { reason: 'prompt', pane_generation: 4 });
  const [stuck] = await f.prompts(); assert.ok(stuck); let w = await f.sess(worker); assert.ok(w.prompt_hold);
  await f.idle(worker, 'idle', { pane_generation: 3 });
  assert.ok((await f.sess(worker)).prompt_hold); assert.equal(f.submits(worker).length, 0);
  await f.change(t => { t.sessions.find(s => s.name === worker.name).turn_ended = true; });
  assert.equal((await f.idle(worker, 'idle', { pane_generation: 4 })).status, 202);
  w = await f.sess(worker); assert.equal(w.prompt_hold, undefined);
  assert.equal((await f.prompts())[0].answered, true);
}));

test('blocked without a queue does nothing; with a queue it posts one card, holds, types nothing, and dismissal keeps the hold', () => app(async f => {
  const { worker } = await asWorker(f);
  await f.change(t => { const w = t.sessions.find(s => s.name === worker.name); w.turn_ended = true; w.queue = []; });
  await f.idle(worker, 'idle-blocked', { reason: 'draft' });
  assert.equal((await f.prompts()).length, 0); assert.equal((await f.sess(worker)).prompt_hold, undefined);
  await f.change(t => { const w = t.sessions.find(s => s.name === worker.name); w.queue = entries(2); t.queues[worker.name] = w.queue; });
  await f.idle(worker, 'idle-blocked', { reason: 'draft' });
  await f.idle(worker, 'idle-blocked', { reason: 'draft' });
  let cards = await f.prompts(); assert.equal(cards.length, 1); assert.match(cards[0].body, /unfinished text in its message box/);
  assert.ok((await f.sess(worker)).prompt_hold); assert.equal((await f.sess(worker)).queue.length, 2);
  const dismissed = await api(f.c, `/threads/${f.t.id}/cards/${cards[0].id}/dismiss`, { method: 'POST', body: {} });
  assert.equal(dismissed.status, 200);
  await f.change(() => {}); // keep the on-disk copy fresh
  await f.sess(worker); assert.ok((await f.sess(worker)).prompt_hold); assert.equal(f.submits(worker).length, 0);
  await f.idle(worker, 'idle-blocked', { reason: 'draft' });
  cards = await f.prompts(); assert.equal(cards.length, 2); assert.equal(f.submits(worker).length, 0); assert.equal((await f.sess(worker)).queue.length, 2);
  await f.change(t => { t.sessions.find(s => s.name === worker.name).turn_ended = false; });
  await f.idle(worker, 'idle');
  await until(async () => f.submits(worker).length === 1 && (await f.sess(worker)).queue.length === 1);
  assert.equal((await f.sess(worker)).prompt_hold, undefined); assert.equal((await f.sess(worker)).queue.length, 1);
}));

test('Send now passes the prompt hold while ordinary delivery stays blocked', () => app(async f => {
  await f.end(f.lead);
  await f.change(t => { t.sessions[0].prompt_hold = { card: 'held', reason: 'prompt' }; });
  const queued = await api(f.c, `/threads/${f.t.id}/messages`, { method: 'POST', body: { text: 'ordinary message' } });
  assert.equal(queued.status, 202); await delay(300);
  assert.equal(f.submits(f.lead).length, 0); assert.equal((await f.sess(f.lead)).queue.length, 1);
  const sent = await api(f.c, `/threads/${f.t.id}/send-now`, { method: 'POST', body: { at: (await f.sess(f.lead)).queue[0].at } });
  assert.equal(sent.status, 202); await until(() => f.submits(f.lead).includes('ordinary message'));
  assert.equal((await f.sess(f.lead)).queue.length, 0);
}));

test('a finished designer reopens and receives feedback only when it carries reopen_designer true', () => app(async f => {
  await f.end(f.lead);
  const designer = await f.start(f.lead, 'designer', 'idle-design');
  await f.change(t => { const d = t.sessions.find(s => s.name === designer.name); d.finished = true; d.turn_ended = false; d.queue = [{ id: randomUUID(), text: `[wc:from ${f.lead.name}] change the header`, source: 'session', reopen_designer: true, at: new Date().toISOString() }]; t.queues[designer.name] = d.queue; });
  assert.equal((await f.idle(designer)).status, 202);
  await until(async () => f.submits(designer).some(x => x.includes('change the header')) && !(await f.sess(designer)).queue.length);
  assert.equal((await f.sess(designer)).finished, false);
  await f.change(t => { const d = t.sessions.find(s => s.name === designer.name); d.finished = true; d.turn_ended = false; d.queue = [{ id: randomUUID(), text: `[wc:from ${f.lead.name}] stale note`, source: 'session', reopen_designer: false, at: new Date().toISOString() }]; t.queues[designer.name] = d.queue; });
  assert.equal((await f.idle(designer)).status, 202);
  await until(async () => f.submits(designer).some(x => x.includes('stale note')) && !(await f.sess(designer)).queue.length);
  assert.equal((await f.sess(designer)).finished, true);
}));

test('enrolled receipt and unsettled completion preserve the lead turn and approved card wording', async () => {
  const f = fixture(); f.target.role = 'lead';
  f.target.queue = [{ text: 'pending', submit_id: randomUUID(), _lead_input: { protocol: 'enrolled', state: 'pending' } }];
  await f.send('idle'); assert.equal(f.ends, 0); assert.equal(f.thread.cards.length, 0);
  await f.send('idle-blocked', { reason: 'prompt' }); assert.equal(f.thread.cards.length, 1);
  assert.match(f.thread.cards[0].body, /answer it\. Wheelchair is still checking whether the lead received an earlier message, so messages stay held until that settles\./);
  assert.doesNotMatch(f.thread.cards[0].body, /restart/);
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


test('a current turn-failed clears the idle marker; a stale-pane one leaves it', () => app(async f => {
  const { worker } = await asWorker(f);
  await f.change(t => { const w = t.sessions.find(s => s.name === worker.name); w.turn_ended = false; w.pane_generation = 5; });
  assert.equal((await f.idle(worker, 'idle', { pane_generation: 5 })).status, 202);
  assert.equal((await f.sess(worker)).turn_end_reason, 'idle');
  await event(f.c, f.t.id, worker.name, 'turn-failed', { delivery_id: randomUUID(), pane_generation: 4 });
  assert.equal((await f.sess(worker)).turn_end_reason, 'idle');
  await event(f.c, f.t.id, worker.name, 'turn-failed', { delivery_id: randomUUID(), pane_generation: 5 });
  assert.equal((await f.sess(worker)).turn_end_reason, undefined);
}));

test('picker verdict names Back and never opens a permission hold', async () => {
  const f = fixture(); f.target.queue.push({ text: 'hello' });
  await f.send('idle-blocked', { reason: 'model_picker' });
  assert.equal(f.target.prompt_hold.reason, 'model_picker'); assert.match(f.thread.cards[0].body, /model picker.*Back/);
  assert.notEqual(f.target.permission_open, true);
  const leadInput = require('../app/lead-input.js');
  for (const type of ['prompt', 'prompt-cleared']) {
    const out = leadInput.applyPromptEvent({}, f.thread, f.target, { type, notification_type: 'permission_prompt', scope: 'model_picker', prompt_id: 'p', epoch: 1 }, { addCard() { throw new Error('card'); } });
    assert.equal(out.ignored, true); assert.equal(out.scope, 'model_picker');
  }
  assert.equal(f.thread.cards.length, 1);
  assert.match(f.thread.cards[0].body, /resume within about 5 minutes/);
});

test('picker waiting notice names Back and the receipt check when an enrolled receipt is unresolved', async () => {
  const f = fixture(); f.target.role = 'lead';
  f.target.queue.push({ text: 'x', submit_id: 's', _lead_input: { protocol: 'enrolled', state: 'submitted' } });
  await f.send('idle-blocked', { reason: 'model_picker' });
  const body = f.thread.cards[0].body;
  assert.match(body, /model picker.*choose Back/); assert.match(body, /still checking whether the lead received/);
  assert.doesNotMatch(body, /restart|resume within about 5 minutes|permission/i);
});

test('unresolved enrolled receipt: draft card inspects only, ordinary draft keeps clear-or-send advice', async () => {
  const f = fixture(); f.target.role = 'lead';
  f.target.queue.push({ text: 'x', submit_id: 's', _lead_input: { protocol: 'enrolled', state: 'submitted' } });
  await f.send('idle-blocked', { reason: 'draft' });
  const body = f.thread.cards[0].body;
  assert.match(body, /still checking whether the lead received/); assert.match(body, /inspect/);
  assert.doesNotMatch(body, /clear or send/); assert.doesNotMatch(body, /restart the lead/);
  const g = fixture(); g.target.role = 'lead'; g.target.queue.push({ text: 'y' });
  await g.send('idle-blocked', { reason: 'draft' });
  assert.match(g.thread.cards[0].body, /clear or send it/); assert.match(g.thread.cards[0].body, /resume within about 5 minutes/);
  const cardId = g.thread.cards[0].id;
  Object.assign(g.target.queue[0], { submit_id: 's', _lead_input: { protocol: 'enrolled', state: 'submitted' } });
  await g.send('idle-blocked', { reason: 'draft' });
  assert.equal(g.thread.cards.length, 1);
  assert.equal(g.thread.cards[0].id, cardId);
  assert.equal(g.target.prompt_hold.card, cardId);
  assert.match(g.thread.cards[0].body, /inspect.*still checking whether the lead received/);
  assert.doesNotMatch(g.thread.cards[0].body, /clear or send|restart the lead/);
});

async function sampleWithClock(service, session, at) {
  const real = Date.now;
  Date.now = () => at;
  try { await service.sampleActivity(session); } finally { Date.now = real; }
}

async function readSpooledEvents(root) {
  const dir = path.join(root, 'spool', 'events');
  let names = [];
  try { names = await fs.readdir(dir); } catch {}
  const rows = await Promise.all(names.map(async f => JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))));
  return rows.sort((a, b) => Date.parse(a.sampled_at || 0) - Date.parse(b.sampled_at || 0));
}

test('machine sampler blocked-to-ready transition clears dismissed prompt_hold on idle lead and delivers queued reviewer result once', () => app(async f => {
  await f.end(f.lead);
  const reviewer = await f.start(f.lead, 'reviewer', 's1-rev');
  f.c.machine.sessions.get(reviewer.name).transcript = reportTranscript('VERDICT: PASS');

  // Seed a prompt_hold so the completed reviewer result queues behind it on the idle lead.
  await f.change(t => { t.sessions[0].prompt_hold = { card: 'seed-hold', reason: 'prompt' }; });
  assert.equal((await f.idle(reviewer)).status, 202);
  await until(async () => (await f.sess(f.lead)).queue.length === 1);
  assert.equal(f.submits(f.lead).length, 0);

  // Set up real MachineService sampler for the idle Codex lead.
  const root = await makeTemp('s1-lead-sampler-');
  const service = new MachineService({ stateDir: root });
  service.persistSessions = async () => {};
  service.log = () => {};
  const leadState = await f.sess(f.lead);
  let currentPane = 'Do you trust the contents of this directory?';
  service.pane = () => currentPane;
  service.tmux = () => ({ ok: true, status: 0, stdout: '', stderr: '' });
  const machineLead = {
    name: f.lead.name,
    cli: 'codex',
    role: 'lead',
    status: 'ready',
    thread_id: f.t.id,
    pane_generation: leadState.pane_generation || 1,
    turn_active: false,
  };
  service.sessions[machineLead.name] = machineLead;

  const t0 = Date.now() + 1000;
  const FIVE = 300000;
  await sampleWithClock(service, machineLead, t0);
  await sampleWithClock(service, machineLead, t0 + FIVE);
  let spooled = await readSpooledEvents(root);
  assert.equal(spooled.length, 1);
  assert.equal(spooled[0].type, 'idle-blocked');
  assert.equal(spooled[0].reason, 'prompt');

  // Feed idle-blocked to hub, then dismiss the prompt_stuck card.
  const blockedRes = await machinePost(f.c, '/machine/events', spooled[0]);
  assert.equal(blockedRes.status, 202);
  await until(async () => (await f.read()).delivered_ids.includes(spooled[0].delivery_id));
  const cards = await f.prompts();
  assert.equal(cards.length, 1);
  const dismissed = await api(f.c, `/threads/${f.t.id}/cards/${cards[0].id}/dismiss`, { method: 'POST', body: {} });
  assert.equal(dismissed.status, 200);
  assert.equal((await f.prompts())[0].answered, true);
  assert.equal((await f.sess(f.lead)).prompt_hold.reason, 'prompt');
  assert.equal((await f.sess(f.lead)).queue.length, 1);
  assert.equal(f.submits(f.lead).length, 0);

  // Another idle-blocked while still blocked keeps prompt_hold and blocks delivery.
  await sampleWithClock(service, machineLead, t0 + 2 * FIVE);
  spooled = await readSpooledEvents(root);
  assert.equal(spooled.length, 2);
  assert.equal(spooled[1].type, 'idle-blocked');
  assert.equal((await machinePost(f.c, '/machine/events', spooled[1])).status, 202);
  await until(async () => (await f.read()).delivered_ids.includes(spooled[1].delivery_id));
  assert.ok((await f.sess(f.lead)).prompt_hold);
  assert.equal((await f.sess(f.lead)).queue.length, 1);
  assert.equal(f.submits(f.lead).length, 0);

  // Transition screen to clear ready composer and wait out quiet window.
  currentPane = '› Ask Codex to do anything\n';
  await sampleWithClock(service, machineLead, t0 + 2 * FIVE + 10000);
  await sampleWithClock(service, machineLead, t0 + 3 * FIVE + 10000);
  spooled = await readSpooledEvents(root);
  assert.equal(spooled.length, 3);
  const readyIdle = spooled[2];
  assert.equal(readyIdle.type, 'idle');
  assert.equal(readyIdle.reason, undefined);

  assert.equal((await machinePost(f.c, '/machine/events', readyIdle)).status, 202);
  await until(async () => f.submits(f.lead).length === 1 && (await f.sess(f.lead)).queue.length === 0);
  assert.equal((await f.sess(f.lead)).prompt_hold, undefined);
  assert.match(f.submits(f.lead)[0], /VERDICT: PASS/);

  // Duplicate delivery_id and a subsequent repeated fresh idle verdict must not redeliver.
  const dup = await machinePost(f.c, '/machine/events', readyIdle);
  assert.equal(dup.status, 200);
  assert.equal(dup.body.duplicate, true);
  await sampleWithClock(service, machineLead, t0 + 4 * FIVE + 10000);
  spooled = await readSpooledEvents(root);
  assert.equal(spooled.length, 4);
  assert.equal(spooled[3].type, 'idle');
  assert.equal((await machinePost(f.c, '/machine/events', spooled[3])).status, 202);
  await until(async () => (await f.read()).delivered_ids.includes(spooled[3].delivery_id));
  await delay(100);
  assert.equal(f.submits(f.lead).length, 1);
}));

test('negative controls: real prompt or unknown idle-blocked keeps prompt_hold; independent holds still block delivery when prompt_hold clears', async () => {
  // 1. Real prompt and unreadable screen keep prompt_hold and block delivery (0 deliveries).
  for (const reason of ['prompt', 'unknown']) {
    let delivers = 0;
    const f = fixture();
    f.target.role = 'lead';
    f.target.turn_ended = true;
    f.target.queue = [{ text: 'queued reviewer result' }];
    await checks.verdict(
      { save: async () => {} },
      f.thread,
      f.target,
      { type: 'idle-blocked', reason, session: f.target.name, pane_generation: 2, idle_since: new Date().toISOString(), delivery_id: randomUUID() },
      { held: s => Boolean(s.permission_open), end: async () => ({ ok: true }), deliver: async () => { delivers++; } },
    );
    assert.equal(f.target.prompt_hold?.reason, reason);
    assert.equal(delivers, 0);
    assert.equal(f.target.queue.length, 1);
  }

  // 2. Independent holds still block delivery even when prompt_hold clears on a fresh idle verdict.
  const holdCases = [
    ['unresolved enrolled receipt', (t, s) => { s.queue = [{ text: 'result', submit_id: randomUUID(), _lead_input: { protocol: 'enrolled', state: 'submitted' } }]; }],
    ['completion hold', (t, s) => { s.active_completion_hold = { turn_id: 'turn-1' }; }],
    ['archive input hold', (t) => { t._archive_input_hold = true; }],
    ['frozen handoff', (t) => { t.handed_off = true; }],
  ];
  for (const [label, applyHold] of holdCases) {
    let delivers = 0;
    const f = fixture();
    f.target.role = 'lead';
    f.target.turn_ended = true;
    f.target.queue = [{ text: 'queued reviewer result' }];
    f.target.prompt_hold = { card: 'c1', reason: 'prompt' };
    f.thread.cards.push({ id: 'c1', kind: 'needs', reason: 'prompt_stuck', session: f.target.name, answered: true });
    applyHold(f.thread, f.target);
    await checks.verdict(
      { save: async () => {} },
      f.thread,
      f.target,
      { type: 'idle', session: f.target.name, pane_generation: 2, idle_since: new Date().toISOString(), delivery_id: randomUUID() },
      { held: s => Boolean(s.permission_open), end: async () => ({ ok: true }), deliver: async () => { delivers++; } },
    );
    assert.equal(f.target.prompt_hold, undefined, label);
    assert.equal(delivers, 0, label);
    assert.equal(f.target.queue.length, 1, label);
  }
});


test('idle backstop preserves queue and draft clocks through the stop deadline, but clears progress', () => app(async f => {
  const sub = await f.start(f.lead, 'sub-lead', 'idle-sub');
  const now = Date.now(), since = new Date(now - 300_000).toISOString();
  f.hub.now = () => now; f.hub.initialized = false;
  const activity = require('../app/native-activity.js');
  const quiet = require('../app/quiet.js');
  const call = f.hub.call;
  for (const reason of ['queue', 'draft', 'progress']) {
    f.hub.call = call; // the next helper starts on the real fixture machine
    const worker = await f.start(sub, 'worker', 'idle-worker-' + reason);
    await f.change(thread => {
      const target = thread.sessions.find(s => s.name === worker.name);
      Object.assign(target, { live: true, status: 'ready', session_instance: 'instance', pane_generation: 1,
        turn_ended: false, turn_started_at: new Date(now - 60_000).toISOString(),
        _stall: { id: 'open', reason, since, told_at: since, step: 1 } });
      delete target.turn_end_reason; delete target.idle_ended_at;
    });
    await applyVerdict(f, worker, 'idle', { pane_generation: 1 });
    const current = await f.read(), target = current.sessions.find(s => s.name === worker.name);
    assert.equal(target.turn_end_reason, 'idle', reason);
    if (reason === 'progress') { assert.equal(target._stall, undefined); continue; }
    assert.equal(target._stall.id, 'open'); assert.equal(target._stall.since, since);
    const row = { name: worker.name, thread_id: f.t.id, session_instance: 'instance', pane_generation: 1,
      managed: true, running: true, activity_at: now - 300_000 };
    let deletes = 0;
    f.hub.call = async (_machine, route, method) => {
      if (route === '/v1/sessions') return [row];
      if (route.endsWith('/pane')) return { pane: 'draft', typing: { state: 'idle', session_instance: 'instance', pane_generation: 1 } };
      if (method === 'DELETE') { deletes++; row.running = false; return { ok: true }; }
      throw new Error('unexpected machine call');
    };
    activity.remember(f.hub, current, target, row, now);
    await quiet.checkQuiet(f.hub); await quiet.checkQuiet(f.hub);
    assert.equal(deletes, 1, reason);
  }
}));

test('idle progress clear respects the launch identity carried by the machine', () => app(async f => {
  const { worker } = await asWorker(f);
  for (const [instance, clears] of [['old-instance', false], [undefined, true], ['current-instance', true]]) {
    await f.change(thread => {
      const target = thread.sessions.find(s => s.name === worker.name);
      Object.assign(target, { live: true, ready: true, status: 'ready', session_instance: 'current-instance', pane_generation: 1,
        turn_ended: false, turn_started_at: new Date(Date.now() - 60_000).toISOString(),
        _stall: { id: 'open', reason: 'progress', since: new Date(Date.now() - 600_000).toISOString(), step: 1 } });
      delete target.turn_end_reason; delete target.idle_ended_at;
    });
    await applyVerdict(f, worker, 'idle', { pane_generation: 1, ...(instance ? { session_instance: instance } : {}) });
    const target = await f.sess(worker);
    assert.equal(target.turn_end_reason, 'idle');
    assert.equal(target._stall?.id, clears ? undefined : 'open', String(instance));
  }
}));

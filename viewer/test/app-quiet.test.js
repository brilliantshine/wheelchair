'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sharedSetup, thread, machinePost, event, card } = require('./helpers/app.js');
const { Hub } = require('../app/hub.js');
const env = { WHEELCHAIR_QUIET_GRACE_MS: '50', WHEELCHAIR_QUIET_ESCALATE_MS: '400', WHEELCHAIR_QUEUE_RETRY_MS: '20' };
const longGrace = { WHEELCHAIR_QUIET_GRACE_MS: '250' };
const sharedShort = sharedSetup({ env });
const sharedLong = sharedSetup({ env: { ...env, ...longGrace } });
const delay = ms => new Promise(r => setTimeout(r, ms));
test('stall step log retains fifty metadata-only entries and logs each step', () => {
  const { logStep } = require('../app/quiet.js');
  const thread = { id: 'thread', _stall_log: [{ at: 'old', session: 'old', reason: 'old', step: 0, outcome: 'old' }] };
  const lines = []; const original = console.info; console.info = (...args) => lines.push(args);
  try { for (let i = 0; i < 51; i++) logStep({ now: () => i }, thread, { name: 'helper' }, 'queue', 1, 'told'); }
  finally { console.info = original; }
  assert.equal(thread._stall_log.length, 50);
  assert.deepEqual(thread._stall_log[0], { at: new Date(1).toISOString(), session: 'helper', reason: 'queue', step: 1, outcome: 'told' });
  assert.equal(lines.length, 51);
});
test('repeat stall reports keep their identity and clock; clear retains an ended lead', async () => {
  const quiet = require('../app/quiet.js');
  const helper = { name: 'helper', role: 'worker' }, thread = { id: 'thread', sessions: [helper], cards: [] };
  const original = console.info; console.info = () => {};
  try {
    const first = await quiet.report({ now: () => 1000 }, thread, helper, 'queue', { status: 'unsent' });
    const id = first.id;
    await quiet.report({ now: () => 2000 }, thread, helper, 'draft', { status: 'uncertain' });
    assert.deepEqual(helper._stall, { id, reason: 'draft', detail: { status: 'uncertain' }, since: new Date(1000).toISOString(), told_at: new Date(1000).toISOString(), step: 1 });
    for (const cause of ['started', 'turn', 'head', 'result', 'progress', 'ended']) {
      helper._stall = { id };
      assert.equal(quiet.clear(thread, helper, cause), true);
      assert.equal(helper._stall, undefined);
    }
    const lead = { role: 'lead', _stall: { id } };
    assert.equal(quiet.clear(thread, lead, 'ended'), false);
    assert.equal(lead._stall.id, id);
  } finally { console.info = original; }
});
test('stall notice reaches starter and lead once, deduplicating a shared recipient', async () => {
  const quiet = require('../app/quiet.js');
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const starter = { name: 'starter', role: 'sub-lead', live: true, queue: [] };
  const worker = { name: 'worker', role: 'worker', started_by: 'starter', live: true, queue: [] };
  const thread = { id: 'thread', active_lead: 'lead', sessions: [lead, starter, worker], cards: [], queues: {} };
  const hub = { now: () => 1000 };
  const original = console.info; console.info = () => {};
  try {
    await quiet.report(hub, thread, worker, 'queue', { delivery: 'not_sent' });
    await quiet.report(hub, thread, worker, 'queue', { delivery: 'not_sent' });
    const expected = '[wc:from app] worker is stuck: a queued message has not started. Its message was not sent. Wheelchair will stop it in 5 minutes unless it moves. To act sooner, stop it now. Do not resend its message.';
    assert.deepEqual(starter.queue.map(q => q.text), [expected]);
    assert.deepEqual(lead.queue.map(q => q.text), [expected]);
    const other = { name: 'other', role: 'worker', started_by: 'lead', live: true, queue: [] }; thread.sessions.push(other);
    await quiet.report(hub, thread, other, 'draft', {});
    assert.equal(lead.queue.length, 2);
    assert.match(lead.queue[1].text, /Its message may have been received/);
    await quiet.report(hub, thread, lead, 'queue', {});
    assert.equal(lead.queue.length, 2);
  } finally { console.info = original; }
});
test('an open lead stall invokes the card seam without restarting the lead', async () => {
  const quiet = require('../app/quiet.js');
  const lead = { name: 'lead', role: 'lead', live: true, turn_ended: true, _stall: { id: 'stall' } };
  const thread = { id: 'thread', sessions: [lead], cards: [] };
  let calls = 0; const original = quiet.leadStall;
  quiet.leadStall = async (hub, actual, session) => { calls++; assert.equal(actual, thread); assert.equal(session, lead); };
  const hub = { allThreads: async () => [thread], withThread: async (_, fn) => fn(), thread: async () => thread,
    save: async () => assert.fail('nothing is due'), restartLead: () => assert.fail('lead restarted'), liveRestartLead: () => assert.fail('lead restarted') };
  try { await quiet.checkQuiet(hub); assert.equal(calls, 1); }
  finally { quiet.leadStall = original; }
});
test('archived and frozen threads skip the pass, and saved stalls do not repeat notices', async () => {
  const quiet = require('../app/quiet.js');
  const lead = { name: 'lead', role: 'lead', live: true, turn_ended: true, queue: [] };
  const worker = { name: 'worker', role: 'worker', live: true, started_by: 'lead', queue: [] };
  const original = console.info; console.info = () => {};
  try {
    const thread = { id: 'thread', sessions: [lead, worker], cards: [], queues: {} };
    await quiet.report({ now: () => 1000 }, thread, worker, 'queue', {});
    const restored = structuredClone(thread);
    await quiet.report({ now: () => 2000 }, restored, restored.sessions[1], 'queue', {});
    assert.equal(restored.sessions[0].queue.length, 1);
    const seam = quiet.leadStall; let calls = 0;
    quiet.leadStall = () => { calls++; };
    try {
      restored.sessions[0]._stall = { id: 'lead-stall' };
      for (const disabled of [{ archived: true }, { handed_off: {} }]) {
        const current = { ...restored, ...disabled };
        const hub = { initialized: true, threadWork: { candidateIds: async () => [current.id] }, withThread: async (_, fn) => fn(), thread: async () => current,
          save: () => assert.fail('disabled thread saved'), call: () => assert.fail('machine called') };
        await quiet.checkQuiet(hub);
      }
      assert.equal(calls, 0);
    } finally { quiet.leadStall = seam; }
  } finally { console.info = original; }
});
test('stall and idle state stay private in session, polling and chat projections', () => {
  const session = { name: 'lead', role: 'lead', live: true, turn_ended: true, _stall: { detail: 'private' }, _idle_check_at: 'private', _idle_nudged: 'private' };
  const thread = { id: 'thread', sessions: [session], cards: [], _stall_log: [{ outcome: 'private' }] };
  const outputs = [require('../app/sessions.js').publicSession(session), require('../app/polling.js').projectThread(thread),
    JSON.parse(require('../app/chat-cache.js').serializeChatJson(thread))];
  for (const output of outputs) assert.doesNotMatch(JSON.stringify(output), /_stall|_idle_check_at|_idle_nudged|private/);
});
test('missing activity reminds supervisors once per thirty minutes and progress or helper end clears a stall', async () => {
  const quiet = require('../app/quiet.js'), activity = require('../app/native-activity.js');
  let now = 1000000, saves = 0;
  const lead = { name: 'lead', role: 'lead', live: true, turn_ended: true, queue: [] };
  const worker = { name: 'worker', role: 'worker', live: true, turn_ended: true, started_by: 'lead', queue: [], transport: 'native', session_instance: 'instance', pane_generation: 1 };
  const thread = { id: 'thread', machine: 'machine', sessions: [lead, worker], cards: [], queues: {} };
  const hub = { now: () => now, allThreads: async () => [thread], withThread: async (_, fn) => fn(), thread: async () => thread, save: async () => { saves++; } };
  const original = console.info; console.info = () => {};
  try {
    await quiet.report(hub, thread, worker, 'queue', {});
    now += 1799999; await quiet.checkQuiet(hub); assert.equal(lead.queue.length, 1); assert.equal(saves, 0);
    now++; await quiet.checkQuiet(hub); await quiet.checkQuiet(hub);
    assert.equal(lead.queue.length, 2); assert.equal(saves, 1);
    quiet.clear(thread, worker, 'started'); await quiet.report(hub, thread, worker, 'progress', {});
    activity.remember(hub, thread, worker, { name: worker.name, thread_id: thread.id, session_instance: 'instance', pane_generation: 1, running: true, progress_at: now + 1 }, now + 1);
    now++; await quiet.checkQuiet(hub); assert.equal(worker._stall, undefined);
    await quiet.report(hub, thread, worker, 'queue', {}); worker.live = false;
    await quiet.checkQuiet(hub); assert.equal(worker._stall, undefined);
  } finally { console.info = original; }
});
async function until(fn, timeout = 8000) { const end = Date.now() + timeout; while (Date.now() < end) { const v = await fn(); if (v) return v; await delay(20); } assert.fail('timed out waiting for condition'); }
async function fixture(extraEnv = {}) {
  const c = await (extraEnv === longGrace ? sharedLong : sharedShort).setup(); const t = await thread(c); const lead = t.sessions[0];
  async function start(starter, role, id = role) { const r = await machinePost(c, '/machine/session', { calling_session: starter.name, action: 'start', role, attempt_id: id, brief: 'work' }); assert.equal(r.status, 200); return r.body.session; }
  const sub = await start(lead, 'sub-lead'); const worker = await start(sub, 'worker');
  const hub = new Hub({ stateDir: c.state });
  const read = () => hub.thread(t.id); const session = async s => (await read()).sessions.find(x => x.name === s.name);
  const stop = async (starter, agent) => {
    const saved = await read();
    const launch = { session_instance: `quiet-${agent.name}`, pane_generation: 1 };
    Object.assign(saved.sessions.find(item => item.name === agent.name), launch);
    Object.assign(c.machine.sessions.get(agent.name), launch, { managed: true });
    await hub.save(saved);
    return machinePost(c, '/machine/session', { calling_session: starter.name, action: 'stop', name: agent.name });
  };
  const submits = s => c.machine.sessions.get(s.name).submits || [];
  const end = (s, extra) => event(c, t.id, s.name, 'turn-ended', extra);
  const result = s => card(c, t.id, s.name, { kind: 'result', task: 'T1', outcome: 'done', summary: 'done' });
  const message = (s, to) => card(c, t.id, s.name, { kind: 'message', to: to.name, text: 'question', asks: true });
  const quietCard = async () => (await read()).cards.find(x => x.title === 'An agent stopped without reporting');
  const stage1 = async () => { await end(worker); await until(() => submits(worker).some(x => x.includes('[wc:from app]'))); };
  const stage2 = async () => { await stage1(); await end(sub); await end(worker); await until(() => submits(sub).some(x => x.includes('ended two turns'))); };
  return { c, t, lead, sub, worker, hub, read, session, submits, end, result, message, quietCard, stage1, stage2, start, stop };
}
// Ends s's turns until a message from `from` has been delivered to it and its queue is empty, so
// s is mid-turn on that work and owes a reply; its next turn end is then the one under test.
async function feed(f, s, from) {
  const done = async () => { const x = await f.session(s); return f.submits(s).some(t => t.includes(`[wc:from ${from.name}]`)) && x.owes_reply && !x.turn_ended && !x.queue?.length; };
  const deliveries = async () => (await f.read()).sent.filter(item => item.to === s.name).length;
  for (let i = 0; i < 5 && !(await done()); i++) {
    const before = await deliveries();
    await f.end(s);
    await until(async () => (await deliveries()) > before || await done());
  }
  await until(done);
}
async function run(fn, extraEnv) { const f = await fixture(extraEnv); await fn(f); }

test('1 first quiet turn nudges worker', () => run(async f => { await f.stage1(); assert.match(f.submits(f.worker)[0], /Your turn ended without a result or a question/); assert.equal(f.submits(f.sub).length, 0); }));
test('2 second quiet turn nudges starter', () => run(async f => { await f.stage2(); assert.match(f.submits(f.sub).join(' '), /ended two turns/); }));
test('3 third quiet turn creates and result closes card', () => run(async f => { await f.stage2(); await f.end(f.worker); const a = await until(f.quietCard); assert.equal(a.system, true); assert.equal((await f.result(f.worker)).status, 202); assert.equal((await f.quietCard()).answered, true); assert.equal((await f.session(f.worker)).quiet_stage, 0); }));
test('4 timer escalates after starter told', () => run(async f => { await f.stage2(); const a = await until(f.quietCard); assert.match(a.body, /hasn't reported back/); }));
test('5 late result within grace prevents nudge', () => run(async f => { await f.end(f.worker); await delay(100); assert.equal((await f.session(f.worker)).turn_ended, true); assert.equal(f.submits(f.worker).length, 0); assert.equal((await f.result(f.worker)).status, 202); await delay(350); assert.equal((await f.session(f.worker)).owes_reply, false); assert.equal(f.submits(f.worker).length, 0); }, longGrace));
test('6b status message without a question does not clear debt', () => run(async f => { await f.end(f.worker); assert.equal((await card(f.c, f.t.id, f.worker.name, { kind: 'message', to: f.sub.name, text: 'status' })).status, 202); await until(() => f.submits(f.worker).some(x => x.includes('Your turn ended without a result or a question'))); }));
test('6c finished agent answering a follow-up with a plain message is not nudged', () => run(async f => { await f.result(f.worker); await f.end(f.worker); await f.message(f.sub, f.worker); await until(async () => (await f.session(f.worker)).owes_reply); assert.equal((await card(f.c, f.t.id, f.worker.name, { kind: 'message', to: f.sub.name, text: 'Re: it is in T1' })).status, 202); await f.end(f.worker); await delay(350); assert.equal(f.submits(f.worker).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.worker)).owes_reply, false); }, longGrace));
test('6d worker question to the lead protects its waiting sub-lead', () => run(async f => { assert.equal((await f.message(f.lead, f.sub)).status, 202); await feed(f, f.sub, f.lead); assert.equal((await f.message(f.worker, f.lead)).status, 202); await f.end(f.worker); await card(f.c, f.t.id, f.sub.name, { kind: 'message', to: f.lead.name, text: 'status' }); await f.end(f.sub); await delay(350); assert.equal(f.submits(f.sub).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.worker)).awaiting_answer, true); }, longGrace));
test('6 message clears debt', () => run(async f => { await f.end(f.worker); assert.equal((await f.message(f.worker, f.sub)).status, 202); await delay(350); assert.equal(f.submits(f.worker).length, 0); }, longGrace));
test('7 child owing reply or waiting protects sub-lead', () => run(async f => {
  await f.end(f.sub); await delay(350); assert.equal(f.submits(f.sub).length, 0);
  assert.equal((await f.session(f.worker)).live, true); await f.result(f.worker); await f.end(f.sub);
  await until(async () => { const sub = await f.session(f.sub); return f.submits(f.sub).some(x => x.includes('Your turn ended')) && !sub.queue?.length && !sub.turn_ended; });
  // The hub creates a waiting child only under provider limits, so write this one directly.
  async function addWaitingChild() {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const state = await f.read();
      if (!state.sessions.some(s => s.name === 'waiting-child')) {
        state.sessions.push({ name: 'waiting-child', started_by: f.sub.name, role: 'worker', live: true, status: 'waiting', queue: [] });
        await f.hub.save(state);
      } else {
        await delay(60);
        if ((await f.read()).sessions.some(s => s.name === 'waiting-child')) return;
      }
    }
    assert.fail('waiting child did not stick');
  }
  await addWaitingChild();
  // Fresh work for the sub-lead: it is still in its reminder turn, so the message waits in its
  // queue until that turn ends. Take the baseline only once the message has been delivered.
  assert.equal((await f.message(f.lead, f.sub)).status, 202);
  await f.end(f.sub);
  await until(async () => { const sub = await f.session(f.sub); return f.submits(f.sub).some(x => x.includes('[wc:from ' + f.lead.name + ']')) && sub.owes_reply && !sub.turn_ended && !sub.queue?.length; });
  const before = f.submits(f.sub).length;
  const stage = (await f.session(f.sub)).quiet_stage;
  assert.equal(stage, 1);
  await f.end(f.sub); await delay(350);
  assert.ok((await f.read()).sessions.some(s => s.name === 'waiting-child'));
  // Already reminded once, a quiet sub-lead's next reminder would go to the lead, so check both.
  assert.equal(f.submits(f.sub).length, before);
  assert.equal((await f.session(f.sub)).quiet_stage, stage);
  assert.equal(f.submits(f.lead).filter(x => x.includes('ended two turns')).length, 0);
}, longGrace));
test('8 reviewer empty report nudges, text reports', () => run(async f => { const a = await f.start(f.lead, 'reviewer', 'review-a'); const b = await f.start(f.lead, 'reviewer', 'review-b'); await f.end(a); await f.end(b, { 'last-assistant-message': 'A report' }); await until(() => f.submits(a).length); await delay(220); assert.match(f.submits(a)[0], /Your turn ended with no report/); assert.equal(f.submits(b).length, 0); assert.equal((await f.session(b)).finished, true); }));
test('researcher empty report is nudged', () => run(async f => { const a = await f.start(f.lead, 'researcher'); await f.end(a); await until(() => f.submits(a).length); assert.match(f.submits(a)[0], /Your turn ended with no report/); }));
test('9 lead is never watched', () => run(async f => { await f.end(f.lead); await delay(220); assert.equal((await f.session(f.lead)).turn_ended, true); assert.equal(f.submits(f.lead).length, 0); assert.equal(await f.quietCard(), undefined); }));
test('10 stopping answers card', () => run(async f => { await f.stage2(); await f.end(f.worker); await until(f.quietCard); assert.equal((await f.stop(f.sub, f.worker)).status, 200); assert.equal((await f.quietCard()).answered, true); }));
test('11 failed nudge is removed by result', () => run(async f => { f.c.machine.sessions.get(f.worker.name).submitFail = true; await f.end(f.worker); await until(async () => (await f.session(f.worker)).queue.some(q => q.quiet === 'agent')); assert.equal((await f.result(f.worker)).status, 202); f.c.machine.sessions.get(f.worker.name).submitFail = false; await delay(220); assert.equal((await f.session(f.worker)).queue.length, 0); assert.equal(f.submits(f.worker).length, 0); }));
test('12 timer starts on delivery to held starter', () => run(async f => { await f.stage1(); await f.end(f.sub); await event(f.c, f.t.id, f.sub.name, 'prompt', { notification_type: 'permission_prompt' }); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); await delay(500); assert.equal(await f.quietCard(), undefined); await event(f.c, f.t.id, f.sub.name, 'prompt-cleared'); await until(() => f.submits(f.sub).some(x => x.includes('ended two turns'))); assert.equal(await f.quietCard(), undefined); await until(f.quietCard); }));
test('13 re-messaged finished child protects sub-lead', () => run(async f => { await f.result(f.worker); await f.end(f.worker); await f.message(f.sub, f.worker); await until(async () => (await f.session(f.worker)).owes_reply); assert.equal((await f.message(f.lead, f.sub)).status, 202); await feed(f, f.sub, f.lead); await f.end(f.sub); await delay(300); assert.ok((await f.session(f.worker)).owes_reply); assert.equal(f.submits(f.sub).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.sub)).quiet_stage || 0, 0); }));
test('14 due check survives needs hold', () => run(async f => { await event(f.c, f.t.id, f.worker.name, 'stuck'); await f.end(f.worker); await delay(220); assert.equal(f.submits(f.worker).length, 0); const held = await f.session(f.worker); assert.ok(held.needs_open); assert.ok(held.quiet_check_at); assert.equal(held.quiet_stage || 0, 0); assert.ok(!held.queue?.some(q => q.quiet === 'agent')); await event(f.c, f.t.id, f.worker.name, 'prompt-cleared'); await until(() => f.submits(f.worker).length); }));
test('15 child question does not protect starter', () => run(async f => { assert.equal((await f.message(f.worker, f.sub)).status, 202); await f.end(f.sub); await until(() => f.submits(f.sub).some(x => x.includes('question'))); await f.end(f.sub); await until(() => f.submits(f.sub).some(x => x.includes('Your turn ended'))); assert.equal((await f.session(f.worker)).live, true); }));
test('16 quiet turn waits for queued starter reminder', () => run(async f => { await f.stage1(); await f.end(f.sub); await f.message(f.lead, f.sub); await until(async () => !(await f.session(f.sub)).turn_ended); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); await f.message(f.sub, f.worker); await f.end(f.worker); await delay(220); assert.equal(await f.quietCard(), undefined); await f.end(f.sub); await until(f.quietCard); }));
test('17 dead starter escalates queued reminder', () => run(async f => { await f.stage1(); await f.end(f.sub); await f.message(f.lead, f.sub); await until(async () => !(await f.session(f.sub)).turn_ended); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); const stopped = await f.stop(f.lead, f.sub); assert.equal(stopped.status, 200); const a = await until(f.quietCard); assert.match(a.body, /no longer running/); }));
test('18 queued child answer protects starter', () => run(async f => { await f.message(f.worker, f.sub); await event(f.c, f.t.id, f.worker.name, 'stuck'); await f.end(f.worker); await f.message(f.sub, f.worker); await f.end(f.sub); assert.equal((await f.message(f.lead, f.sub)).status, 202); await feed(f, f.sub, f.lead); await f.end(f.sub); await delay(300); assert.ok((await f.session(f.worker)).queue.length); assert.equal(f.submits(f.sub).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.sub)).quiet_stage || 0, 0); }));

async function seedQuiet(f, who, dismissed = false) {
  const t = await f.read(); const s = t.sessions.find(x => x.name === who.name);
  const c = require('../app/cards.js').addCard(t, { kind: 'needs', title: 'An agent stopped without reporting', body: 'quiet' }, { system: true, session: who.name });
  s.quiet_card = c.id; s.quiet_stage = 3; s.turn_ended = false;
  if (dismissed) require('../app/cards.js').resolveCard(c, 'user', 'Dismissed');
  await f.hub.save(t); return c.id;
}
test('starter message resets open or dismissed quiet card on acceptance and stays queued', () => run(async f => {
  for (const dismissed of [false, true]) {
    const id = await seedQuiet(f, f.worker, dismissed);
    assert.equal((await f.message(f.sub, f.worker)).status, 202);
    const t = await f.read(); const s = t.sessions.find(x => x.name === f.worker.name);
    assert.equal(s.quiet_stage, 0); assert.equal(s.quiet_card, undefined);
    assert.equal(t.cards.find(x => x.id === id).answered, true);
    assert.ok(s.queue.some(x => x.text.includes(`[wc:from ${f.sub.name}]`)));
  }
}));
test('child starts reset quiet card on new and duplicate starts, but not refusal', () => run(async f => {
  let id = await seedQuiet(f, f.sub);
  const bad = await machinePost(f.c, '/machine/session', { calling_session: f.sub.name, action: 'start', role: 'lead', attempt_id: 'bad', brief: 'work' });
  assert.equal(bad.status, 403); assert.equal((await f.session(f.sub)).quiet_card, id);
  await f.start(f.sub, 'worker', 'new-child');
  assert.equal((await f.session(f.sub)).quiet_stage, 0); assert.equal((await f.read()).cards.find(c => c.id === id).answered, true);
  id = await seedQuiet(f, f.sub);
  const dup = await machinePost(f.c, '/machine/session', { calling_session: f.sub.name, action: 'start', role: 'worker', attempt_id: 'new-child', brief: 'work' });
  assert.equal(dup.status, 200); assert.equal(dup.body.duplicate, true);
  const fresh = await f.read(); const sub = fresh.sessions.find(x => x.name === f.sub.name);
  assert.equal(sub.quiet_card, undefined); assert.equal(sub.quiet_stage, 0); assert.equal(fresh.cards.find(c => c.id === id).answered, true);
}));
test('starter message before warning leaves quiet stage unchanged', () => run(async f => {
  const t = await f.read(); const s = t.sessions.find(x => x.name === f.worker.name); s.quiet_stage = 1; s.turn_ended = false; await f.hub.save(t);
  await f.message(f.sub, f.worker); assert.equal((await f.session(f.worker)).quiet_stage, 1);
}));
test('retry of unanswered child start resets its starter after success', () => run(async f => {
  const id = await seedQuiet(f, f.sub);
  const t = await f.read(); const child = t.sessions.find(x => x.name === f.worker.name);
  const request = f.c.machine.calls.find(call => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === child.name);
  assert.ok(request);
  child.live = false; child.unanswered_start = { body: request.body, first_message: false };
  await f.hub.save(t);
  await f.start(f.sub, 'worker', 'worker');
  const fresh = await f.read(); assert.equal(fresh.sessions.find(x => x.name === f.sub.name).quiet_card, undefined);
  assert.equal(fresh.sessions.find(x => x.name === f.sub.name).quiet_stage, 0); assert.equal(fresh.cards.find(x => x.id === id).answered, true);
}));
test('app queue messages do not close a quiet card', () => run(async f => {
  const id = await seedQuiet(f, f.worker);
  await f.hub.withThread(f.t.id, async () => { const t = await f.read(); await require('../app/sessions.js').enqueue(f.hub, t, f.worker.name, '[wc:from app] reminder', 'app'); });
  assert.equal((await f.session(f.worker)).quiet_card, id); assert.equal((await f.read()).cards.find(x => x.id === id).answered, false);
}));

test('dismissed quiet episode rearms the ladder after starter message or child start', async () => {
  async function ladder(f, who, starter, dismissed) {
    assert.equal((await f.session(who)).quiet_stage, 0);
    await f.end(who);
    await until(() => f.submits(who).some(x => x.includes('Your turn ended')));
    await f.end(starter); await f.end(who);
    await until(() => f.submits(starter).some(x => x.includes('ended two turns')));
    await f.end(who);
    const fresh = await until(async () => (await f.read()).cards.find(c =>
      c.title === 'An agent stopped without reporting' && c.id !== dismissed && !c.answered));
    assert.notEqual(fresh.id, dismissed);
  }
  await run(async f => {
    const dismissed = await seedQuiet(f, f.worker, true);
    await f.message(f.sub, f.worker); await feed(f, f.worker, f.sub);
    await ladder(f, f.worker, f.sub, dismissed);
  });
  await run(async f => {
    await f.result(f.worker);
    const dismissed = await seedQuiet(f, f.sub, true);
    const child = await f.start(f.sub, 'worker', 'rearm-child');
    await f.result(child);
    await feed(f, f.sub, f.worker); await feed(f, f.sub, child);
    await ladder(f, f.sub, f.lead, dismissed);
  });
});

// The lead passed the worker's question to the user, then told the worker to hold, so it owes a reply again.
function heldThread(question = {}) {
  const at = agoIso(3600000);
  const session = (name, role, started_by) => ({ name, role, started_by, live: true, ready: true, turn_ended: true, owes_reply: role !== 'lead', quiet_check_at: role === 'lead' ? undefined : at, queue: [] });
  const sessions = [session('lead', 'lead'), session('sub', 'sub-lead', 'lead'), session('other', 'sub-lead', 'lead')];
  const cards = [
    { id: 'm1', kind: 'message', session: 'sub', to: 'lead', asks: true, text: 'Which one?' },
    { id: 'q1', kind: 'question', session: 'lead', passes_on: 'm1', question: 'Which one?', ...question },
    { id: 'm2', kind: 'message', session: 'lead', to: 'sub', asks: false, text: 'I have asked. Hold.' },
  ];
  const thread = { id: 'held', sessions, cards, queues: {} };
  const hub = { allThreads: async () => [thread], withThread: async (_, fn) => fn(), thread: async () => thread, save: async () => {}, quietGraceMs: 30000, quietEscalateMs: 600000 };
  return { thread, hub, sub: sessions[1], other: sessions[2] };
}
const { checkQuiet } = require('../app/quiet.js');
const agoIso = ms => new Date(Date.now() - ms).toISOString();

test('an open question passed on to the user pauses the quiet ladder at every stage, only for the agent that asked', async () => {
  for (const stage of [0, 1, 2]) {
    const { thread, hub, sub, other } = heldThread();
    for (const s of [sub, other]) Object.assign(s, { quiet_stage: stage, ...(stage === 2 ? { quiet_starter_at: agoIso(3600000) } : {}) });
    await checkQuiet(hub);
    assert.equal(sub.quiet_stage, stage);
    assert.equal(other.quiet_stage, stage + 1);
    assert.equal(thread.cards.some(c => c.reason === 'quiet_agent' && c.body.startsWith('sub ')), false);
    // The timer path has no due check of its own.
    if (stage === 2) { delete sub.quiet_check_at; await checkQuiet(hub); assert.equal(sub.quiet_stage, 2); }
  }
});

test('quiet checks resume one escalation interval after the passed-on question closes', async () => {
  for (const closed of [ms => ({ answered: true, answered_at: agoIso(ms) }), ms => ({ answered: true, answered_at: agoIso(ms), retracted_at: agoIso(ms) })]) {
    const recent = heldThread(closed(60000)); await checkQuiet(recent.hub);
    assert.equal(recent.sub.quiet_stage, undefined);
    const old = heldThread(closed(601000)); await checkQuiet(old.hub);
    assert.equal(old.sub.quiet_stage, 1);
  }
});

test('passing a question to the user drops the queued starter reminder and rearms the check for when it closes', () => run(async f => {
  const asked = await f.message(f.worker, f.sub); assert.equal(asked.status, 202);
  const relay = await card(f.c, f.t.id, f.sub.name, { kind: 'message', to: f.lead.name, text: 'question', asks: true, passes_on: asked.body.id }); assert.equal(relay.status, 202);
  // The worker was told to hold, went quiet twice, and the reminder for its busy starter is still queued.
  const popup = await seedQuiet(f, f.worker);
  await f.hub.withThread(f.t.id, async () => {
    const t = await f.read(); const at = name => t.sessions.find(x => x.name === name);
    Object.assign(at(f.worker.name), { quiet_stage: 2, owes_reply: true, turn_ended: true });
    at(f.sub.name).turn_ended = false; at(f.sub.name).queue = [{ text: 'ended two turns', source: 'app', quiet: 'starter', about: f.worker.name }];
    t.queues[f.sub.name] = at(f.sub.name).queue;
    await f.hub.save(t);
  });
  const question = await card(f.c, f.t.id, f.lead.name, { kind: 'question', fits: 'Fits.', question: 'Which?', leaning: 'a', why: 'Why.', passes_on: relay.body.id, options: [{ id: 'a', label: 'A', consequence: 'A.' }, { id: 'b', label: 'B', consequence: 'B.' }] });
  assert.equal(question.status, 202, JSON.stringify(question.body));
  const worker = await f.session(f.worker);
  assert.equal((await f.session(f.sub)).queue.some(q => q.quiet === 'starter'), false);
  assert.equal(worker.quiet_stage, 0); assert.ok(worker.quiet_check_at);
  assert.equal((await f.read()).cards.find(c => c.id === popup).answered, true);
}));

test('a failed turn is a real stop: a passed-on question keeps its notice and does not hold back the popup', async () => {
  const quiet = require('../app/quiet.js');
  const { thread, hub, sub } = heldThread();
  const notice = { text: "your session sub's turn failed", source: 'app', quiet: 'starter', about: 'sub' };
  Object.assign(sub, { quiet_stage: 2, quiet_failed: true, quiet_check_at: undefined });
  thread.sessions[0].queue = [notice];
  quiet.passedToUser(hub, thread, thread.cards[1]);
  assert.deepEqual(thread.sessions[0].queue, [notice]); assert.equal(sub.quiet_stage, 2);
  sub.quiet_starter_at = agoIso(3600000);
  await checkQuiet(hub);
  assert.equal(thread.cards.filter(c => c.reason === 'quiet_agent').length, 1);
  quiet.arm(hub, sub);
  assert.equal(sub.quiet_failed, undefined, 'a later turn that ends normally clears the failure');
});

test('a failed native turn is marked while the question is open, and still alerts', () => run(async f => {
  const asked = await f.message(f.worker, f.lead); assert.equal(asked.status, 202);
  const question = await card(f.c, f.t.id, f.lead.name, { kind: 'question', fits: 'Fits.', question: 'Which?', leaning: 'a', why: 'Why.', passes_on: asked.body.id, options: [{ id: 'a', label: 'A', consequence: 'A.' }, { id: 'b', label: 'B', consequence: 'B.' }] });
  assert.equal(question.status, 202);
  await f.message(f.sub, f.worker); await feed(f, f.worker, f.sub);
  assert.equal((await event(f.c, f.t.id, f.worker.name, 'turn-failed', { error: 'boom', native_refusal: true })).status, 202);
  assert.equal((await f.session(f.worker)).quiet_failed, true);
  await f.end(f.sub);
  assert.match((await until(f.quietCard)).body, /hasn't reported back/);
}));

test('a question that passes on nothing, or a question still with the lead, does not pause the quiet ladder', async () => {
  const unlinked = heldThread({ passes_on: undefined }); await checkQuiet(unlinked.hub);
  assert.equal(unlinked.sub.quiet_stage, 1);
  const unasked = heldThread(); unasked.thread.cards.splice(1, 1); await checkQuiet(unasked.hub);
  assert.equal(unasked.sub.quiet_stage, 1);
});

test('a question relayed through a sub-lead pauses both the worker and the sub-lead', async () => {
  const { thread, hub, sub, other } = heldThread({ passes_on: 'm3' });
  other.role = 'worker'; other.started_by = 'sub';
  thread.cards.unshift({ id: 'w1', kind: 'message', session: 'other', to: 'sub', asks: true, text: 'Which?' });
  thread.cards.push({ id: 'm3', kind: 'message', session: 'sub', to: 'lead', asks: true, passes_on: 'w1', text: 'Which?' });
  await checkQuiet(hub);
  assert.equal(sub.quiet_stage, undefined); assert.equal(other.quiet_stage, undefined);
});

test('compaction suppresses quiet nudges and escalation', async () => {
  const quiet = require('../app/quiet.js');
  const worker = { name: 'worker', role: 'worker', started_by: 'starter', live: true, ready: true, turn_ended: true, owes_reply: true, compacting: true, compacting_since: new Date().toISOString(), quiet_check_at: new Date(0).toISOString(), queue: [] };
  const thread = { id: 'quiet', sessions: [worker, { name: 'starter', live: false, queue: [] }], cards: [], queues: {} };
  const hub = { allThreads: async () => [thread], withThread: async (_, fn) => fn(), thread: async () => thread, save: async () => {}, quietEscalateMs: 1 };
  await quiet.checkQuiet(hub);
  assert.equal(worker.quiet_stage, undefined); assert.deepEqual(worker.queue, []); assert.deepEqual(thread.cards, []);
  worker.quiet_stage = 2; worker.quiet_starter_at = new Date(0).toISOString();
  await quiet.checkQuiet(hub);
  assert.equal(worker.quiet_stage, 2); assert.deepEqual(thread.cards, []);
});

test('agy recoverable refusal suppresses quiet checks and refusal exhaustion escalates through the quiet ladder', async () => {
  const { makeDir } = require('./helpers/server.js');
  const sessions = require('../app/sessions.js');
  const quiet = require('../app/quiet.js');
  const hub = new Hub({ stateDir: await makeDir('app-quiet-agy-') });
  await hub.state.init();
  hub.quietGraceMs = 10;
  hub.quietEscalateMs = 30;
  const submits = [];
  hub.call = async (_m, route, method, body) => {
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(route)) {
      const name = decodeURIComponent(route.split('/').pop());
      const t = await hub.thread('q1');
      const s = t.sessions.find(x => x.name === name);
      return { protocol: 1, enrolled: true, enrollment_id: s.session_instance, session_instance: s.session_instance, pane_generation: 1, account: s.account, turn_id: s.turn_ended ? null : 'active', idle_boundary: s.turn_ended ? 'idle' : null, native_work: s.turn_ended ? 'settled' : 'active' };
    }
    if (method === 'POST' && route.endsWith('/submit')) {
      const name = decodeURIComponent(route.split('/')[3]);
      submits.push({ name, text: body.text });
      return { id: body.id, disposition: 'accepted', turn_id: 'turn-' + submits.length, turn_state: 'active', session_instance: body.session_instance, pane_generation: 1, account: body.account };
    }
    return { ok: true };
  };
  const mk = (name, role, extra = {}) => ({
    name, role, cli: 'agy', provider: 'gemini', account: 'default-gemini',
    transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt'], versionString: '1.6.2' },
    live: true, ready: true, status: 'ready', turn_ended: true, queue: [],
    session_instance: 'i-' + name, pane_generation: 1,
    _lead_input_enrollment: { session: name, session_instance: 'i-' + name, pane_generation: 1, state: 'committed', id: 'i-' + name, protocol: 1, account: 'default-gemini' },
    ...extra,
  });
  const lead = mk('wc-q1-lead', 'lead');
  const child = mk('wc-q1-sub', 'sub-lead', { started_by: lead.name, owes_reply: true, turn_ended: false, quiet_check_at: new Date(0).toISOString() });
  await hub.save({ id: 'q1', machine: 'hub', project: '/tmp/p', cli: 'agy', provider: 'gemini', title: 'Q', cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [], active_lead: lead.name, sessions: [lead, child] });

  // Recoverable refusal clears quiet_check_at and sends only refusal recovery, not a quiet nudge
  await hub.withThread('q1', () => sessions.event(hub, {
    thread_id: 'q1', session: child.name, type: 'turn-ended', delivery_id: 'q-rec-1',
    session_instance: child.session_instance, pane_generation: 1, account: 'default-gemini',
    native_outcome: 'completed', receipt_turn_id: 'qt-1',
    native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_snapshot'] },
  }));
  await quiet.checkQuiet(hub);
  assert.equal(submits.filter(s => s.name === child.name).length, 1);
  assert.match(submits[0].text, /run_command is not available/);
  assert.equal((await hub.thread('q1')).sessions[1].quiet_stage || 0, 0);

  // Clean end without report resumes normal quiet arming
  const followTurnId = (await hub.thread('q1')).sessions[1].active_completion_hold?.turn_id || 'turn-1';
  await hub.withThread('q1', () => sessions.event(hub, {
    thread_id: 'q1', session: child.name, type: 'turn-ended', delivery_id: 'q-clean-1',
    session_instance: child.session_instance, pane_generation: 1, account: 'default-gemini',
    native_outcome: 'completed', receipt_turn_id: followTurnId,
  }));
  assert.ok((await hub.thread('q1')).sessions[1].quiet_check_at);

  // Refusal exhaustion on owing child sends one starter failure notice and starts quiet escalation timer
  await hub.withThread('q1', () => sessions.event(hub, {
    thread_id: 'q1', session: child.name, type: 'turn-failed', delivery_id: 'q-fail-1',
    session_instance: child.session_instance, pane_generation: 1, account: 'default-gemini',
    native_outcome: 'failed', receipt_turn_id: 'qt-3',
    error: 'Antigravity ended the turn after refusing run_command. The automatic retry limit was reached',
    native_refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
  }));
  const starterNotices = submits.filter(s => s.name === lead.name);
  assert.equal(starterNotices.length, 1);
  assert.match(starterNotices[0].text, /after refusing run_command\. The automatic retry limit was reached/);
  const mid = (await hub.thread('q1')).sessions[1];
  assert.equal(mid.quiet_stage, 2);
  assert.ok(mid.quiet_starter_at);
  await delay(50);
  await quiet.checkQuiet(hub);
  const after = await hub.thread('q1');
  const qCard = after.cards.find(c => c.reason === 'quiet_agent');
  assert.ok(qCard);
  assert.equal(after.sessions[1].quiet_stage, 3);

  // Valid result closes the quiet card and resets stage
  await hub.withThread('q1', async () => {
    const t = await hub.thread('q1');
    quiet.reset(t, t.sessions[1]);
    await hub.save(t);
  });
  const resetThread = await hub.thread('q1');
  assert.equal(resetThread.cards.find(c => c.id === qCard.id).answered, true);
  assert.equal(resetThread.sessions[1].quiet_stage, 0);

  // Non-refusal native missingReport turn-failed on an owing verifier also escalates through quiet
  const ver = {
    name: 'wc-q1-ver', role: 'verifier', cli: 'codex', provider: 'gpt', account: 'work1',
    transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'steer', 'interrupt'], versionString: '0.178.0' },
    live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
    started_by: lead.name, owes_reply: true, session_instance: 'i-ver', pane_generation: 1,
    _lead_input_enrollment: { session: 'wc-q1-ver', session_instance: 'i-ver', pane_generation: 1, state: 'committed', id: 'i-ver', protocol: 1, account: 'work1' },
  };
  await hub.withThread('q1', async () => {
    const t = await hub.thread('q1');
    t.sessions[0].turn_ended = true;
    delete t.sessions[0].active_completion_hold;
    delete t.sessions[0].active_turns;
    t.sessions.push(ver);
    await hub.save(t);
  });
  await hub.withThread('q1', () => sessions.event(hub, {
    thread_id: 'q1', session: ver.name, type: 'turn-failed', delivery_id: 'q-miss-1',
    session_instance: ver.session_instance, pane_generation: 1, account: 'work1',
    native_outcome: 'failed', native_missing_report: true, receipt_turn_id: 'vt-1',
    error: 'No verified final answer for this assignment',
  }));
  const midVer = (await hub.thread('q1')).sessions.find(s => s.name === ver.name);
  assert.equal(midVer.quiet_stage, 2);
  assert.ok(midVer.quiet_starter_at);
  await delay(50);
  await quiet.checkQuiet(hub);
  const afterVer = await hub.thread('q1');
  assert.equal(afterVer.sessions.find(s => s.name === ver.name).quiet_stage, 3);
  assert.ok(afterVer.cards.some(c => c.reason === 'quiet_agent' && c.session === ver.name));
});

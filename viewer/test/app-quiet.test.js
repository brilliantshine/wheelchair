'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { sharedSetup, thread, machinePost, event, card } = require('./helpers/app.js');
const { Hub } = require('../app/hub.js');
const env = { WHEELCHAIR_QUIET_GRACE_MS: '50', WHEELCHAIR_QUIET_ESCALATE_MS: '400', WHEELCHAIR_QUEUE_RETRY_MS: '20' };
const longGrace = { WHEELCHAIR_QUIET_GRACE_MS: '250' };
const sharedShort = sharedSetup({ env });
const sharedLong = sharedSetup({ env: { ...env, ...longGrace } });
const delay = ms => new Promise(r => setTimeout(r, ms));

test('app card creation does not use a retired stall reason', () => {
  const { RETIRED_CARD_REASONS } = require('../app/stall-reasons.js');
  const retired = RETIRED_CARD_REASONS;
  const directory = path.join(__dirname, '../app');
  const creators = [];
  for (const filename of readdirSync(directory).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(path.join(directory, filename), 'utf8');
    const constants = new Map(Array.from(source.matchAll(/\bconst\s+(\w+)\s*=\s*(['"`])(\w+)\2/g),
      ([, name, , value]) => [name, value]));
    for (const [, , literal, identifier] of source.matchAll(/\breason\s*:\s*(?:(['"`])(\w+)\1|(\w+))/g)) {
      const reason = literal ?? constants.get(identifier);
      if (retired.has(reason)) creators.push(`${filename} (${reason})`);
    }
  }
  assert.deepEqual(creators, []);
});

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
test('general stall reports preserve specific reasons and queue takes precedence over progress', async () => {
  const quiet = require('../app/quiet.js');
  const helper = { name: 'helper', role: 'worker' }, thread = { id: 'thread', sessions: [helper], cards: [] };
  for (const reason of ['draft', 'prompt', 'startup', 'turn_failed', 'limit']) {
    delete helper._stall;
    const first = await quiet.report({ now: () => 1000 }, thread, helper, reason, { original: true });
    const before = structuredClone(first);
    for (const general of ['queue', 'progress']) {
      await quiet.report({ now: () => 2000 }, thread, helper, general, { other: true });
      assert.deepEqual(helper._stall, before);
    }
  }
  delete helper._stall;
  const first = await quiet.report({ now: () => 1000 }, thread, helper, 'progress');
  const id = first.id, since = first.since;
  await quiet.report({ now: () => 2000 }, thread, helper, 'queue', { delivery: 'not_sent' });
  assert.equal(helper._stall.reason, 'queue');
  await quiet.report({ now: () => 3000 }, thread, helper, 'draft', {});
  assert.equal(helper._stall.reason, 'draft');
  assert.equal(helper._stall.id, id); assert.equal(helper._stall.since, since);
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
  const quietStall = async () => { const stall = (await session(worker))._stall; return stall?.reason === 'quiet' ? stall : undefined; };
  const stage1 = async () => { await end(worker); await until(() => submits(worker).some(x => x.includes('[wc:from app]'))); };
  const stage2 = async () => { await stage1(); await end(sub); await end(worker); await until(() => submits(sub).some(x => x.includes('ended two turns'))); };
  return { c, t, lead, sub, worker, hub, read, session, submits, end, result, message, quietStall, stage1, stage2, start, stop };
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
test('3 third quiet turn reports a stall without a card and a result clears it', () => run(async f => { await f.stage2(); await f.end(f.worker); await until(f.quietStall); const t = await f.read(); assert.equal(t.cards.some(c => c.kind === 'needs'), false); const told = s => [...f.submits(s), ...t.sessions.find(x => x.name === s.name).queue.map(q => q.text)].filter(x => x.includes(`${f.worker.name} is stuck: it stopped without reporting back`)).length; assert.equal(told(f.sub), 1); assert.equal(told(f.lead), 1); assert.equal((await f.result(f.worker)).status, 202); assert.equal(await f.quietStall(), undefined); assert.equal((await f.session(f.worker)).quiet_stage, 0); }));
test('4 timer escalates after starter told', () => run(async f => { await f.stage2(); assert.ok(await until(f.quietStall)); }));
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
test('9 lead is never watched', () => run(async f => { await f.end(f.lead); await delay(220); assert.equal((await f.session(f.lead)).turn_ended, true); assert.equal(f.submits(f.lead).length, 0); assert.equal(await f.quietStall(), undefined); }));
test('10 stopping clears the stall', () => run(async f => { await f.stage2(); await f.end(f.worker); await until(f.quietStall); assert.equal((await f.stop(f.sub, f.worker)).status, 200); await until(async () => !(await f.quietStall())); }));
test('11 failed nudge is removed by result', () => run(async f => { f.c.machine.sessions.get(f.worker.name).submitFail = true; await f.end(f.worker); await until(async () => (await f.session(f.worker)).queue.some(q => q.quiet === 'agent')); assert.equal((await f.result(f.worker)).status, 202); f.c.machine.sessions.get(f.worker.name).submitFail = false; await delay(220); assert.equal((await f.session(f.worker)).queue.length, 0); assert.equal(f.submits(f.worker).length, 0); }));
test('12 timer starts on delivery to held starter', () => run(async f => { await f.stage1(); await f.end(f.sub); await event(f.c, f.t.id, f.sub.name, 'prompt', { notification_type: 'permission_prompt' }); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); await delay(500); assert.equal(await f.quietStall(), undefined); await event(f.c, f.t.id, f.sub.name, 'prompt-cleared'); await until(() => f.submits(f.sub).some(x => x.includes('ended two turns'))); assert.equal(await f.quietStall(), undefined); await until(f.quietStall); }));
test('13 re-messaged finished child protects sub-lead', () => run(async f => { await f.result(f.worker); await f.end(f.worker); await f.message(f.sub, f.worker); await until(async () => (await f.session(f.worker)).owes_reply); assert.equal((await f.message(f.lead, f.sub)).status, 202); await feed(f, f.sub, f.lead); await f.end(f.sub); await delay(300); assert.ok((await f.session(f.worker)).owes_reply); assert.equal(f.submits(f.sub).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.sub)).quiet_stage || 0, 0); }));
test('14 due check survives needs hold', () => run(async f => { await event(f.c, f.t.id, f.worker.name, 'stuck'); await f.end(f.worker); await delay(220); assert.equal(f.submits(f.worker).length, 0); const held = await f.session(f.worker); assert.ok(held.needs_open); assert.ok(held.quiet_check_at); assert.equal(held.quiet_stage || 0, 0); assert.ok(!held.queue?.some(q => q.quiet === 'agent')); await event(f.c, f.t.id, f.worker.name, 'prompt-cleared'); await until(() => f.submits(f.worker).length); }));
test('15 child question does not protect starter', () => run(async f => { assert.equal((await f.message(f.worker, f.sub)).status, 202); await f.end(f.sub); await until(() => f.submits(f.sub).some(x => x.includes('question'))); await f.end(f.sub); await until(() => f.submits(f.sub).some(x => x.includes('Your turn ended'))); assert.equal((await f.session(f.worker)).live, true); }));
test('16 quiet turn waits for queued starter reminder', () => run(async f => { await f.stage1(); await f.end(f.sub); await f.message(f.lead, f.sub); await until(async () => !(await f.session(f.sub)).turn_ended); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); await f.message(f.sub, f.worker); await f.end(f.worker); await delay(220); assert.equal(await f.quietStall(), undefined); await f.end(f.sub); await until(f.quietStall); }));
test('17 dead starter escalates queued reminder', () => run(async f => { await f.stage1(); await f.end(f.sub); await f.message(f.lead, f.sub); await until(async () => !(await f.session(f.sub)).turn_ended); await f.end(f.worker); await until(async () => (await f.session(f.sub)).queue.some(q => q.quiet === 'starter')); const stopped = await f.stop(f.lead, f.sub); assert.equal(stopped.status, 200); assert.ok(await until(f.quietStall)); }));
test('18 queued child answer protects starter', () => run(async f => { await f.message(f.worker, f.sub); await event(f.c, f.t.id, f.worker.name, 'stuck'); await f.end(f.worker); await f.message(f.sub, f.worker); await f.end(f.sub); assert.equal((await f.message(f.lead, f.sub)).status, 202); await feed(f, f.sub, f.lead); await f.end(f.sub); await delay(300); assert.ok((await f.session(f.worker)).queue.length); assert.equal(f.submits(f.sub).filter(x => x.includes('Your turn ended')).length, 0); assert.equal((await f.session(f.sub)).quiet_stage || 0, 0); }));

// The server is a separate process that saves the same file without sharing this hub's lock,
// so a direct write counts only once it has outlived the server's own passes.
async function seed(f, change, kept) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const t = await f.read(); change(t); await f.hub.save(t);
    await delay(60);
    if (kept(await f.read())) return;
  }
  assert.fail('seeded state did not stick');
}
async function seedQuiet(f, who) {
  const id = require('node:crypto').randomUUID(); const now = new Date().toISOString();
  await seed(f, t => {
    Object.assign(t.sessions.find(x => x.name === who.name), { quiet_stage: 3, turn_ended: false,
      _stall: { id, reason: 'quiet', since: now, told_at: now, step: 1 } });
  }, t => t.sessions.find(x => x.name === who.name)._stall?.id === id);
  return id;
}
test('a successor sub-lead starts the stopped worker replacement on its checkout', () => run(async f => {
  await seed(f, t => {
    const sub = t.sessions.find(s => s.name === f.sub.name);
    const worker = t.sessions.find(s => s.name === f.worker.name);
    Object.assign(sub, { live: false, status: 'stopped' });
    Object.assign(worker, { live: false, status: 'stopped', worktree: '/tmp/replacement-checkout', branch: 'wc/replacement-branch' });
  }, t => !t.sessions.find(s => s.name === f.sub.name).live && !t.sessions.find(s => s.name === f.worker.name).live
    && t.sessions.find(s => s.name === f.worker.name).worktree === '/tmp/replacement-checkout');
  f.c.machine.sessions.get(f.worker.name).running = false;
  f.c.machine.sessions.get(f.sub.name).running = false;
  const successor = await f.start(f.lead, 'sub-lead', 'successor');
  const replacement = await machinePost(f.c, '/machine/session', { calling_session: successor.name,
    action: 'start', role: 'worker', attempt_id: 'replacement', replaces: f.worker.name, brief: 'Continue the task' });
  assert.equal(replacement.status, 200, JSON.stringify(replacement.body));
  const request = f.c.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').at(-1).body;
  assert.equal(request.worktree, '/tmp/replacement-checkout');
  assert.equal(request.branch, 'wc/replacement-branch');
}));
test('starter message resets a reported silent agent on acceptance and stays queued', () => run(async f => {
  await seedQuiet(f, f.worker);
  assert.equal((await f.message(f.sub, f.worker)).status, 202);
  const s = await f.session(f.worker);
  assert.equal(s.quiet_stage, 0); assert.equal(s._stall, undefined);
  assert.ok(s.queue.some(x => x.text.includes(`[wc:from ${f.sub.name}]`)));
}));
test('child starts reset a reported silent agent on new and duplicate starts, but not refusal', () => run(async f => {
  const id = await seedQuiet(f, f.sub);
  const bad = await machinePost(f.c, '/machine/session', { calling_session: f.sub.name, action: 'start', role: 'lead', attempt_id: 'bad', brief: 'work' });
  assert.equal(bad.status, 403); assert.equal((await f.session(f.sub))._stall.id, id);
  await f.start(f.sub, 'worker', 'new-child');
  let sub = await f.session(f.sub);
  assert.equal(sub.quiet_stage, 0); assert.equal(sub._stall, undefined);
  await seedQuiet(f, f.sub);
  const dup = await machinePost(f.c, '/machine/session', { calling_session: f.sub.name, action: 'start', role: 'worker', attempt_id: 'new-child', brief: 'work' });
  assert.equal(dup.status, 200); assert.equal(dup.body.duplicate, true);
  sub = await f.session(f.sub);
  assert.equal(sub.quiet_stage, 0); assert.equal(sub._stall, undefined);
}));
test('starter message before warning leaves quiet stage unchanged', () => run(async f => {
  await seedQuiet(f, f.worker);
  await seed(f, t => { t.sessions.find(x => x.name === f.worker.name).quiet_stage = 1; }, t => t.sessions.find(x => x.name === f.worker.name).quiet_stage === 1);
  await f.message(f.sub, f.worker); const s = await f.session(f.worker); assert.equal(s.quiet_stage, 1); assert.equal(s._stall.reason, 'quiet');
}));
test('retry of unanswered child start resets its starter after success', () => run(async f => {
  await seedQuiet(f, f.sub);
  const t = await f.read(); const child = t.sessions.find(x => x.name === f.worker.name);
  const request = f.c.machine.calls.find(call => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === child.name);
  assert.ok(request);
  child.live = false; child.unanswered_start = { body: request.body, first_message: false };
  await f.hub.save(t);
  await f.start(f.sub, 'worker', 'worker');
  const sub = await f.session(f.sub); assert.equal(sub.quiet_stage, 0); assert.equal(sub._stall, undefined);
}));
test('app queue messages do not reset a reported silent agent', () => run(async f => {
  const id = await seedQuiet(f, f.worker);
  await f.hub.withThread(f.t.id, async () => { const t = await f.read(); await require('../app/sessions.js').enqueue(f.hub, t, f.worker.name, '[wc:from app] reminder', 'app'); });
  const s = await f.session(f.worker); assert.equal(s.quiet_stage, 3); assert.equal(s._stall.id, id);
}));

test('a reported silent agent rearms the ladder after starter message or child start', async () => {
  async function ladder(f, who, starter, before) {
    assert.equal((await f.session(who)).quiet_stage, 0);
    await f.end(who);
    await until(() => f.submits(who).some(x => x.includes('Your turn ended')));
    await f.end(starter); await f.end(who);
    await until(() => f.submits(starter).some(x => x.includes('ended two turns')));
    await f.end(who);
    await until(async () => { const stall = (await f.session(who))._stall; return stall?.reason === 'quiet' && stall.id !== before; });
  }
  await run(async f => {
    const before = await seedQuiet(f, f.worker);
    await f.message(f.sub, f.worker); await feed(f, f.worker, f.sub);
    await ladder(f, f.worker, f.sub, before);
  });
  await run(async f => {
    await f.result(f.worker);
    const before = await seedQuiet(f, f.sub);
    const child = await f.start(f.sub, 'worker', 'rearm-child');
    await f.result(child);
    await feed(f, f.sub, f.worker); await feed(f, f.sub, child);
    await ladder(f, f.sub, f.lead, before);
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
    assert.equal(sub._stall, undefined); assert.equal(other._stall?.reason, stage === 2 ? 'quiet' : undefined);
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
  await seedQuiet(f, f.worker);
  const at = (t, name) => t.sessions.find(x => x.name === name);
  await seed(f, t => {
    Object.assign(at(t, f.worker.name), { quiet_stage: 2, owes_reply: true, turn_ended: true });
    const sub = at(t, f.sub.name);
    sub.turn_ended = false; sub.queue = [{ text: 'ended two turns', source: 'app', quiet: 'starter', about: f.worker.name }];
    t.queues[f.sub.name] = sub.queue;
  }, t => at(t, f.worker.name).quiet_stage === 2 && at(t, f.sub.name).queue.some(q => q.quiet === 'starter'));
  const question = await card(f.c, f.t.id, f.lead.name, { kind: 'question', fits: 'Fits.', question: 'Which?', leaning: 'a', why: 'Why.', passes_on: relay.body.id, options: [{ id: 'a', label: 'A', consequence: 'A.' }, { id: 'b', label: 'B', consequence: 'B.' }] });
  assert.equal(question.status, 202, JSON.stringify(question.body));
  const worker = await f.session(f.worker);
  assert.equal((await f.session(f.sub)).queue.some(q => q.quiet === 'starter'), false);
  assert.equal(worker.quiet_stage, 0); assert.ok(worker.quiet_check_at);
}));

test('a failed turn is a real stop: a passed-on question does not hold it back', async () => {
  const quiet = require('../app/quiet.js');
  const { thread, hub, sub } = heldThread();
  sub.quiet_stage = 2;
  assert.equal(quiet.waitingOnUser(thread, sub), true);
  sub._stall = { id: 'failed', reason: 'turn_failed', since: new Date().toISOString(), told_at: new Date().toISOString(), step: 1 };
  assert.equal(quiet.waitingOnUser(thread, sub), false);
  quiet.passedToUser(hub, thread, thread.cards[1]);
  assert.equal(sub.quiet_stage, 2);
});

test('a failed native turn gets one carry-on while a question is open, and a second failure is reported', () => run(async f => {
  const asked = await f.message(f.worker, f.lead); assert.equal(asked.status, 202);
  const question = await card(f.c, f.t.id, f.lead.name, { kind: 'question', fits: 'Fits.', question: 'Which?', leaning: 'a', why: 'Why.', passes_on: asked.body.id, options: [{ id: 'a', label: 'A', consequence: 'A.' }, { id: 'b', label: 'B', consequence: 'B.' }] });
  assert.equal(question.status, 202);
  await f.message(f.sub, f.worker); await feed(f, f.worker, f.sub);
  const carried = () => f.submits(f.worker).filter(x => x.includes('Carry on from where you stopped')).length;
  assert.equal((await event(f.c, f.t.id, f.worker.name, 'turn-failed', { error: 'boom', native_refusal: true })).status, 202);
  await until(async () => carried() === 1 && !(await f.session(f.worker)).turn_ended);
  assert.equal((await f.session(f.worker))._stall, undefined);
  assert.equal((await event(f.c, f.t.id, f.worker.name, 'turn-failed', { error: 'boom', native_refusal: true })).status, 202);
  await until(async () => (await f.session(f.worker))._stall?.reason === 'turn_failed');
  assert.equal(carried(), 1); assert.equal((await f.read()).cards.some(c => c.kind === 'needs'), false);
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

  // Refusal exhaustion: one carry-on for the child and nothing for its starter; again: a stall.
  const fail = id => hub.withThread('q1', () => sessions.event(hub, {
    thread_id: 'q1', session: child.name, type: 'turn-failed', delivery_id: id,
    session_instance: child.session_instance, pane_generation: 1, account: 'default-gemini',
    native_outcome: 'failed', receipt_turn_id: `${id}-turn`,
    error: 'Antigravity ended the turn after refusing run_command. The automatic retry limit was reached',
    native_refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
  }));
  await fail('q-fail-1');
  const carried = name => submits.filter(s => s.name === name && /Carry on from where you stopped/.test(s.text)).length;
  assert.equal(carried(child.name), 1); assert.equal(submits.filter(s => s.name === lead.name).length, 0);
  assert.equal((await hub.thread('q1')).sessions[1]._stall, undefined);
  await fail('q-fail-2');
  assert.equal(carried(child.name), 1);
  assert.equal((await hub.thread('q1')).sessions[1]._stall.reason, 'turn_failed');

  // A native verifier turn that failed for a missing report gets the same one carry-on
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
  assert.equal(carried(ver.name), 1);
  const after = await hub.thread('q1');
  assert.equal(after.sessions.find(s => s.name === ver.name)._stall, undefined); assert.equal(after.cards.length, 0);
});
const ladder = require('../app/quiet.js');
const rosterActivity = require('../app/native-activity.js');
const managed = require('../app/sessions.js');

test('idle lead reminder uses the indexed pass and respects work, cards, limits and plan status', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { makeDir } = require('./helpers/server.js');
  const root = await makeDir('idle-lead-');
  const plan = path.join(root, 'docs', 'plans', 'task', 'PLAN.md');
  await fs.mkdir(path.dirname(plan), { recursive: true });
  await fs.writeFile(plan, 'status: implementing\n');
  let now = 1_700_000_000_000;
  const hub = new Hub({ stateDir: path.join(root, 'state'), now: () => now });
  await hub.state.init();
  hub.initialized = true;
  const lead = { name: 'wc-idle-lead', role: 'lead', cli: 'codex', live: true, ready: true,
    status: 'ready', turn_ended: false, turn_started_at: new Date(now).toISOString(), queue: [] };
  await hub.save({ id: 'idle', machine: 'hub', worktree: root, slug: 'task', last_status: 'implementing',
    sessions: [lead], active_lead: lead.name, cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [] });
  const read = () => hub.thread('idle');
  const edit = fn => hub.withThread('idle', async () => { const t = await read(); fn(t, t.sessions[0]); await hub.save(t); });
  await hub.event({ thread_id: 'idle', session: lead.name, type: 'turn-ended', delivery_id: 'idle-end' });
  assert.equal((await read()).sessions[0]._idle_check_at, new Date(now + 180_000).toISOString());
  now += 179_999;
  await ladder.checkQuiet(hub);
  assert.equal((await read()).sessions[0].queue.length, 0);
  now++;
  const holds = [
    t => t.sessions.push({ name: 'helper', role: 'worker', live: true, ready: true, turn_ended: false, queue: [] }),
    t => t.sessions.push({ name: 'helper', role: 'worker', live: true, status: 'waiting', queue: [] }),
    t => t.cards.push({ kind: 'question', id: 'question' }),
    t => t.cards.push({ kind: 'post_verify', state: 'running', id: 'verify' }),
    (_t, s) => { s.native_limit = true; },
  ];
  for (const hold of holds) {
    await edit(hold);
    await ladder.checkQuiet(hub);
    assert.equal((await read()).sessions[0].queue.length, 0);
    await edit((t, s) => { t.sessions = [s]; t.cards = []; delete s.native_limit; });
  }
  await fs.writeFile(plan, 'status: done\n');
  await ladder.checkQuiet(hub);
  assert.equal((await read()).sessions[0].queue.length, 0);
  await edit(t => { t.pinned.progress = { kind: 'progress', phase: 'clean' }; });
  await ladder.checkQuiet(hub);
  assert.equal((await read()).sessions[0].queue.length, 0);
  assert.equal((await read()).sessions[0]._idle_check_at, undefined);
  await edit((t, s) => { t.pinned.progress.phase = 'building'; s._idle_check_at = new Date(now).toISOString(); });
  // Keep delivery queued so this test can inspect the exact hidden entry.
  hub.call = async () => { throw Object.assign(new Error('fixture offline'), { status: 503 }); };
  await ladder.checkQuiet(hub);
  let saved = await read();
  assert.equal(saved.sessions[0].queue.length, 1);
  assert.equal(saved.sessions[0].queue[0].text, '[wc:from app] Nothing is running in this thread and no card is waiting on the user. If you meant to start something, start it now. If you need the user, post a card. If the work is waiting on something else, or you were only answering a question, end your turn.');
  assert.equal(saved.sessions[0].queue[0]._idle_lead_reminder, true);
  // Only the reminder is hidden. Any other private entry shows as it did before.
  const other = { id: 'other', source: 'app', text: 'another private entry', private: true };
  const shown = { ...saved.sessions[0], queue: [...saved.sessions[0].queue, other] };
  assert.deepEqual(managed.publicSession(shown).queue.map(entry => entry.text), ['another private entry']);
  assert.doesNotMatch(JSON.stringify(managed.publicSession(shown)), /idle_lead_reminder|Nothing is running/);
  assert.deepEqual(managed.publicQueues({ lead: shown.queue }).lead.map(entry => entry.text), ['another private entry']);
  await ladder.checkQuiet(hub);
  assert.equal((await read()).sessions[0].queue.length, 1);
});

test('old idle leads and failed turns do not arm the idle check', async () => {
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('idle-old-'), now: () => 1_700_000_000_000 });
  await hub.state.init(); hub.initialized = true;
  const lead = { name: 'wc-old-lead', role: 'lead', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] };
  await hub.save({ id: 'old', machine: 'hub', sessions: [lead], active_lead: lead.name, cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [] });
  await ladder.checkQuiet(hub);
  assert.equal((await hub.thread('old')).sessions[0]._idle_check_at, undefined);
  await hub.event({ thread_id: 'old', session: lead.name, type: 'turn-failed', delivery_id: 'failed', error: 'fixture failure' });
  assert.equal((await hub.thread('old')).sessions[0]._idle_check_at, undefined);
  await hub.event({ thread_id: 'old', session: lead.name, type: 'turn-ended', delivery_id: 'idle-end', end_reason: 'idle' });
  assert.equal((await hub.thread('old')).sessions[0]._idle_check_at, new Date(1_700_000_180_000).toISOString());
});

test('the reminder turn cannot rearm itself but a later user turn can', async () => {
  const { makeDir } = require('./helpers/server.js');
  let now = 1_700_000_000_000;
  const hub = new Hub({ stateDir: await makeDir('idle-turns-'), now: () => now });
  await hub.state.init(); hub.initialized = true;
  const name = 'wc-idle-native-lead';
  const lead = { name, role: 'lead', cli: 'agy', provider: 'gemini', account: 'test-account',
    transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt'], versionString: '1.6.2' },
    live: true, ready: true, status: 'ready', turn_ended: false, turn_started_at: new Date(now).toISOString(), queue: [],
    session_instance: 'lead-instance', pane_generation: 1,
    _lead_input_enrollment: { session: name, session_instance: 'lead-instance', pane_generation: 1, state: 'committed', id: 'lead-instance', protocol: 1, account: 'test-account' } };
  await hub.save({ id: 'idle-turns', machine: 'hub', last_status: 'implementing', sessions: [lead], active_lead: name,
    cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [] });
  const submits = [];
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route === `/v1/lead-input/${name}`) return { protocol: 1, enrolled: true, enrollment_id: 'lead-instance', session_instance: 'lead-instance', pane_generation: 1, account: 'test-account', turn_id: null, idle_boundary: 'idle', native_work: 'settled' };
    if (method === 'POST' && route.endsWith('/submit')) {
      submits.push(body.text);
      return { id: body.id, disposition: 'accepted', turn_id: `turn-${submits.length}`, turn_state: 'active', session_instance: 'lead-instance', pane_generation: 1, account: 'test-account' };
    }
    return { ok: true };
  };
  const end = id => hub.event({ thread_id: 'idle-turns', session: name, type: 'turn-ended', delivery_id: id });
  const readLead = async () => (await hub.thread('idle-turns')).sessions[0];
  await end('first'); now += 180_000;
  await ladder.checkQuiet(hub);
  assert.equal(submits.length, 1);
  assert.equal((await readLead())._idle_nudged.reminder, true);
  assert.doesNotMatch(JSON.stringify(managed.publicSession(await readLead())), /_idle_nudged/);
  const delivered = await hub.thread('idle-turns');
  assert.equal(delivered.sent.filter(entry => entry.submit_id && entry.text.includes('Nothing is running')).length, 1);
  delivered.sent.push({ to: name, text: 'a visible message', submit_id: 'visible', source: 'user', at: new Date(now).toISOString(), queue_id: 'visible' });
  const chat = await require('../app/chat-sent.js').mergeDurableSentItems(null, delivered, []);
  assert.match(JSON.stringify(chat), /a visible message/);
  assert.doesNotMatch(JSON.stringify(chat), /Nothing is running/);
  await end('reminder');
  assert.equal((await readLead())._idle_check_at, undefined);
  now += 180_000; await ladder.checkQuiet(hub);
  assert.equal(submits.length, 1);
  await hub.withThread('idle-turns', async () => {
    const t = await hub.thread('idle-turns');
    await managed.enqueue(hub, t, name, 'Please continue', 'user', false);
  });
  assert.equal(submits.length, 2);
  assert.equal((await readLead())._idle_nudged.reminder, false);
  await end('user-turn');
  assert.equal((await readLead())._idle_check_at, new Date(now + 180_000).toISOString());
  now += 180_000; await ladder.checkQuiet(hub);
  assert.equal(submits.length, 3);
});

test('a reminder sent on the older send path cannot rearm itself', () => {
  // This path has no receipt, and the turn starts after the message was queued.
  const lead = { role: 'lead', turn_ended: false, turn_started_at: new Date(2_000).toISOString(), _idle_nudged: true };
  ladder.idleStart(lead, { id: 'reminder', at: new Date(1_000).toISOString(), _idle_lead_reminder: true });
  ladder.idleEnd({ now: () => 3_000 }, lead);
  assert.equal(lead._idle_check_at, undefined);
  lead.turn_started_at = new Date(4_000).toISOString();
  ladder.idleStart(lead, { id: 'user', at: new Date(1_500).toISOString() });
  ladder.idleEnd({ now: () => 5_000 }, lead);
  assert.equal(lead._idle_check_at, new Date(185_000).toISOString());
});

for (const scenario of ['reminder with completion', 'running reminder', 'user message', 'duplicate reminder', 'older reminder']) {
  test(`receipt reconciliation preserves idle turn attribution: ${scenario}`, async () => {
    const { makeDir } = require('./helpers/server.js');
    const leadInput = require('../app/lead-input.js');
    let now = Date.now();
    const hub = new Hub({ stateDir: await makeDir('idle-receipt-'), now: () => now });
    await hub.state.init(); hub.initialized = true;
    const name = 'wc-receipt-lead';
    const reminder = scenario !== 'user message';
    const entry = { id: 'entry', submit_id: 'submit', source: reminder ? 'app' : 'user', text: 'input',
      at: new Date(now - 1000).toISOString(), ...(reminder ? { _idle_lead_reminder: true, private: true } : {}),
      _lead_input: { protocol: 'enrolled', state: 'dispatched', dispatched_at: new Date(now - 1000).toISOString(), text: 'input' } };
    const lead = { name, role: 'lead', cli: 'agy', provider: 'gemini', transport: 'native', account: 'test-account',
      live: true, ready: true, status: 'ready', turn_ended: true, queue: [entry], _idle_nudged: true,
      session_instance: 'lead-instance', pane_generation: 1,
      _lead_input_enrollment: { session: name, session_instance: 'lead-instance', pane_generation: 1, state: 'committed', id: 'lead-instance', protocol: 1, account: 'test-account' } };
    const thread = { id: 'idle-receipt', machine: 'hub', last_status: 'implementing', active_lead: name,
      sessions: [lead], cards: [], pinned: {}, queues: { [name]: lead.queue }, sent: [], delivered_ids: [], asides: [] };
    const attached = scenario === 'reminder with completion';
    hub.call = async (_machine, route) => {
      assert.equal(route, `/v1/lead-input/${name}/receipts/submit`);
      return { id: 'submit', disposition: 'accepted', turn_id: 'receipt-turn', turn_state: attached ? 'ended' : 'active',
        ...(attached ? { completion: { type: 'turn-ended', session: name, delivery_id: 'receipt-end', receipt_turn_id: 'receipt-turn' } } : {}) };
    };
    if (scenario === 'duplicate reminder') ladder.idleStart(lead, entry);
    if (scenario === 'older reminder') {
      const later = { id: 'later', submit_id: 'later-submit', at: new Date(now).toISOString(), source: 'user' };
      ladder.idleStart(lead, later);
      lead.turn_ended = false;
      lead.turn_started_at = new Date(now).toISOString();
      lead.active_completion_hold = { submit_id: later.submit_id, turn_id: 'later-turn' };
    }
    await hub.save(thread);
    await hub.withThread(thread.id, async () => {
      const saved = await hub.thread(thread.id);
      const target = saved.sessions[0];
      const result = await leadInput.reconcileSessionReceipts(hub, saved, target, {
        applyCompletion: (h, t, _s, completion, _receipt, receiptSubmitId, settlingEntryId, settlingEntrySource) =>
          managed.event(h, { ...completion, thread_id: t.id }, new Date().toISOString(),
            { thread: t, deliver: false, skipDefer: true, receiptResult: true, receiptSubmitId, settlingEntryId, settlingEntrySource }),
      });
      assert.equal(result.changed, true);
      assert.equal(target.queue.length, 0);
      await hub.save(saved);
    });
    let saved = await hub.thread(thread.id);
    assert.equal(saved.sessions[0]._idle_nudged.reminder, scenario === 'older reminder' ? false : reminder);
    if (!attached) {
      await hub.event({ thread_id: thread.id, session: name, type: 'turn-ended', delivery_id: 'later-end' });
      saved = await hub.thread(thread.id);
    }
    if (scenario === 'user message' || scenario === 'older reminder') {
      assert.equal(saved.sessions[0]._idle_check_at, new Date(now + 180_000).toISOString());
    } else {
      assert.equal(saved.sessions[0]._idle_check_at, undefined);
      now += 180_000;
      await ladder.checkQuiet(hub);
      assert.equal((await hub.thread(thread.id)).sessions[0].queue.length, 0);
    }
  });
}
const minute = 60_000;

async function stallFixture({ transport = 'tmux', reason = 'queue', reported = true } = {}) {
  const { makeDir } = require('./helpers/server.js');
  const stateDir = await makeDir('app-quiet-stall-');
  const start = 20 * minute;
  const id = 'stall';
  const lead = { name: 'wc-stall-lead', role: 'lead', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] };
  const starter = { ...lead, name: 'wc-stall-sub', role: 'sub-lead', started_by: lead.name, queue: [] };
  const worker = { ...lead, name: 'wc-stall-worker', role: 'worker', transport, started_by: starter.name,
    session_instance: 'worker-instance', pane_generation: 1, worktree: '/tmp/worker-checkout', branch: 'worker-branch',
    queue: [{ id: 'waiting-message', source: 'app', text: 'queued instruction' }] };
  const thread = { id, machine: 'hub', provider: 'gpt', cli: 'codex', active_lead: lead.name, sessions: [lead, starter, worker],
    cards: [], sent: [], pinned: {}, queues: { [worker.name]: worker.queue }, asides: [] };
  const row = { name: worker.name, thread_id: id, session_instance: worker.session_instance, pane_generation: worker.pane_generation,
    transport, managed: true, running: true, status: 'ready', activity_at: start };
  const machine = { row, pane: { pane: 'screen', typing: { state: 'idle', session_instance: row.session_instance, pane_generation: row.pane_generation } },
    calls: [], pending: false, refusal: false, paneFails: false, rosterFails: false };
  const route = '/v1/sessions/' + worker.name;
  let now = start, hub, saves = 0;
  async function restart() {
    hub = new Hub({ stateDir, now: () => now });
    await hub.state.init();
    hub.initialized = true;
    // Keep the roster sweep's detached queue wake from racing the next explicit pass.
    hub.retryQueues = async () => {};
    const save = hub.save.bind(hub);
    hub.save = (...args) => { saves++; return save(...args); };
    hub.call = async (_machine, path, method) => {
      machine.calls.push(method + ' ' + path);
      if (method === 'GET' && path === '/v1/sessions') {
        if (machine.rosterFails) throw new Error('roster unavailable');
        return [{ ...machine.row }, ...[lead, starter].map(s => ({ name: s.name, running: true }))];
      }
      if (method === 'GET' && path === route + '/pane') {
        if (machine.paneFails) throw new Error('pane unavailable');
        return machine.pane;
      }
      if (method === 'DELETE' && path.startsWith(route + '?')) {
        if (!machine.pending) machine.row.running = false;
        return machine.pending ? { pending: true } : { ok: true, state: 'retired' };
      }
      if (method === 'DELETE' && path === route) {
        if (machine.refusal) throw Object.assign(new Error('stop refused'), { status: 409 });
        if (!machine.pending) machine.row.running = false;
        return machine.pending ? { pending: true } : { ok: true };
      }
      throw new Error('unexpected machine call');
    };
  }
  await restart();
  await hub.save(thread);
  const read = () => hub.thread(id);
  const findWorker = t => t.sessions.find(session => session.name === worker.name);
  const edit = fn => hub.withThread(id, async () => {
    const t = await read();
    await fn(t, findWorker(t));
    await hub.save(t);
  });
  if (reported) await edit((t, s) => ladder.report(hub, t, s, reason, { delivery: 'not_sent' }));
  const pass = async (elapsed, observed = machine.row) => {
    now = start + elapsed;
    const t = await read();
    rosterActivity.remember(hub, t, findWorker(t), observed, now);
    await ladder.checkQuiet(hub);
  };
  return {
    machine, worker, starter, lead, start, route, pass, edit, read, restart,
    setTime: elapsed => { now = start + elapsed; },
    hub: () => hub,
    session: async () => findWorker(await read()),
    notices: async () => (await read()).sessions.find(s => s.name === starter.name).queue.map(q => q.text),
    deletes: () => machine.calls.filter(call => call === 'DELETE ' + route).length,
    saves: () => saves,
    recover: (caller = starter) => hub.sessionRequest({ action: 'recovery-read', calling_session: caller.name, name: worker.name }, async () => 'hub'),
    sweep: () => managed.pollDead(hub),
    sweepPass: async () => { await managed.pollDead(hub); now = Date.now(); await ladder.checkQuiet(hub); },
    stopNow: () => hub.withThread(id, async () => {
      const t = await read();
      const s = findWorker(t);
      rosterActivity.remember(hub, t, s, machine.row, now);
      const outcome = await ladder.stopStalled(hub, t, s, { wait: false });
      if (outcome) await hub.save(t);
      return outcome;
    }),
  };
}

for (const transport of ['tmux', 'native']) {
  test(`stall stop confirms a ${transport} helper and gives its starter private recovery`, async () => {
    const f = await stallFixture({ transport });
    assert.equal((await f.session()).live, true);
    await f.pass(5 * minute);
    const stopped = await f.session();
    assert.equal(stopped.live, false);
    assert.equal(stopped.worktree, f.worker.worktree);
    assert.equal(stopped.branch, f.worker.branch);
    assert.deepEqual(stopped.queue, []);
    const recovery = await f.recover();
    assert.deepEqual(recovery.items.map(({ id, text, delivery }) => ({ id, text, delivery })),
      [{ id: 'waiting-message', text: 'queued instruction', delivery: 'undelivered' }]);
    await assert.rejects(f.recover(f.lead), { status: 403 });
    assert.ok((await f.notices()).some(text => text.includes(f.worker.name) && text.includes('recovery')));
    assert.ok((await f.read())._stall_log.some(entry => entry.step === 2 && entry.outcome === 'stopped'));
    await f.pass(6 * minute);
    assert.equal(f.deletes(), 1);
    if (transport === 'native') assert.ok(!f.machine.calls.some(call => call.endsWith('/pane')));
  });
}

test('stall pass at 4:59 makes no machine calls', async () => {
  const f = await stallFixture();
  f.machine.row.activity_at -= minute;
  await f.pass(5 * minute - 1000);
  assert.deepEqual(f.machine.calls, []);
  assert.equal((await f.session()).live, true);
});

test('stall with no activity reminds at 30 and 60 minutes without making machine calls', async () => {
  const f = await stallFixture();
  delete f.machine.row.activity_at;
  const reminder = `[wc:from app] ${f.worker.name} is still stuck: a queued message has not started. Its message was not sent. Wheelchair cannot tell whether it is working, so it will not stop it. If you agree it is stuck, stop it now. Do not resend its message.`;
  for (const [elapsed, count] of [[5, 1], [29, 1], [30, 2], [30, 2], [59, 2], [60, 3], [60, 3]]) {
    await f.pass(elapsed * minute);
    const notices = await f.notices();
    assert.equal(notices.length, count);
    assert.deepEqual(notices.slice(1), Array(count - 1).fill(reminder));
  }
  assert.deepEqual(f.machine.calls, []);
});

test('stall activity after report delays the stop by five minutes', async () => {
  const f = await stallFixture();
  f.machine.row.activity_at += minute;
  const first = (await f.session())._stall.id;
  await f.pass(5 * minute);
  assert.deepEqual(f.machine.calls, []);
  assert.equal((await f.session())._stall.id, first);
  await f.pass(6 * minute);
  assert.equal(f.deletes(), 1);
});

test('stall stop defers when the fresh roster shows activity or lacks evidence', async () => {
  const f = await stallFixture();
  const cached = { ...f.machine.row };
  f.machine.row.activity_at += minute;
  await f.pass(5 * minute, cached);
  delete f.machine.row.activity_at;
  await f.pass(6 * minute, cached);
  f.machine.row.activity_at = cached.activity_at;
  f.machine.rosterFails = true;
  await f.pass(7 * minute, cached);
  assert.deepEqual(f.machine.calls, Array(3).fill('GET /v1/sessions'));
  assert.equal((await f.session()).live, true);
});

test('stall stop requires an idle typing lease and calls DELETE immediately after the pane read', async () => {
  const f = await stallFixture();
  const idle = f.machine.pane.typing;
  f.machine.pane.typing = { ...idle, state: 'busy' };
  await f.pass(5 * minute);
  assert.equal(f.deletes(), 0);
  f.machine.paneFails = true;
  await f.pass(6 * minute);
  assert.equal(f.deletes(), 0);
  f.machine.paneFails = false;
  delete f.machine.pane.typing;
  await f.pass(7 * minute);
  assert.equal(f.deletes(), 0);
  f.machine.pane.typing = { ...idle, pane_generation: idle.pane_generation + 1 };
  await f.pass(8 * minute);
  assert.equal(f.deletes(), 0);
  f.machine.pane.typing = idle;
  const before = f.machine.calls.length;
  await f.pass(9 * minute);
  assert.deepEqual(f.machine.calls.slice(before), [
    'GET /v1/sessions', 'GET ' + f.route + '/pane', 'DELETE ' + f.route, 'GET /v1/sessions',
  ]);
  assert.equal((await f.session()).live, false);
});

for (const transport of ['tmux', 'native']) {
  test(`stall with a running ${transport} step reminds the starter without stopping`, async () => {
    const f = await stallFixture({ transport });
    await f.edit((_t, s) => {
      s.turn_ended = false;
      if (transport === 'tmux') s.steps = [{ started_at: new Date(f.start).toISOString() }];
    });
    if (transport === 'native') f.machine.row.native_activity = { kind: 'tool' };
    await f.pass(5 * minute);
    await f.pass(30 * minute);
    assert.deepEqual(f.machine.calls, []);
    assert.equal((await f.session()).live, true);
    assert.match((await f.notices()).at(-1), /is still stuck.*it will not stop it/);
  });
}

for (const hold of ['child', 'user', 'permission']) {
  test(`stall stop leaves a helper waiting on ${hold} alone`, async () => {
    const f = await stallFixture();
    await f.edit((t, s) => {
      if (hold === 'child') t.sessions.push({ name: 'wc-stall-child', role: 'worker', started_by: s.name, live: true, owes_reply: true });
      if (hold === 'user') t.cards.push(
        { id: 'ask', kind: 'message', asks: true, session: s.name },
        { id: 'question', kind: 'question', passes_on: 'ask', session: f.lead.name },
      );
      if (hold === 'permission') t.cards.push({ id: 'permission', kind: 'needs', reason: 'permission_prompt', session: s.name });
    });
    await f.pass(5 * minute);
    assert.deepEqual(f.machine.calls, []);
    assert.equal((await f.session()).live, true);
  });
}

test('stall stop rejects roster evidence for another launch', async () => {
  const f = await stallFixture();
  const cached = { ...f.machine.row };
  f.machine.row.session_instance = 'replacement';
  await f.pass(5 * minute, cached);
  assert.deepEqual(f.machine.calls, ['GET /v1/sessions']);
  assert.equal((await f.session()).live, true);
});

test('stall remains open through a pending stop and the roster confirms it without another DELETE', async () => {
  const f = await stallFixture();
  f.machine.pending = true;
  await f.pass(5 * minute);
  assert.equal((await f.session())._helper_stop_pending, true);
  assert.equal((await f.session())._stall.step, 2);
  const calls = f.machine.calls.slice();
  await f.pass(6 * minute);
  assert.deepEqual(f.machine.calls, calls);
  assert.ok((await f.read())._stall_log.some(e => e.step === 2 && e.outcome === 'pending'));
  await f.sweep();
  assert.equal((await f.session())._helper_stop_pending, undefined);
  await f.pass(7 * minute);
  assert.equal(f.deletes(), 1);
  f.machine.row.running = false;
  await f.sweep();
  await f.pass(8 * minute);
  assert.equal(f.deletes(), 1);
  assert.equal((await f.session())._stall, undefined);
  assert.equal((await f.recover()).items[0].text, 'queued instruction');
});

test('stall survives a hub restart without repeating its first notice or stop', async () => {
  const f = await stallFixture({ transport: 'native' });
  const before = await f.notices();
  assert.equal(before.length, 1);
  await f.restart();
  await f.pass(5 * minute);
  await f.pass(6 * minute);
  assert.equal(f.deletes(), 1);
  assert.deepEqual((await f.notices()).filter(text => text.includes(' is stuck:')), before);
});

test('stall retries a stop refusal at most once a minute', async () => {
  const f = await stallFixture();
  f.machine.refusal = true;
  await f.pass(5 * minute);
  assert.equal(f.deletes(), 1);
  assert.equal((await f.read())._stall_log.at(-1).outcome, 'refused');
  await f.pass(6 * minute - 1);
  assert.equal(f.deletes(), 1);
  f.machine.refusal = false;
  await f.pass(6 * minute);
  assert.equal(f.deletes(), 2);
  assert.equal((await f.session()).live, false);
});

test('stall draft survives pending confirmation and is visible only in private recovery', async () => {
  const f = await stallFixture({ reason: 'draft' });
  f.machine.pending = true;
  const draft = 'UNIQUE-DRAFT-TEXT';
  const lines = Array.from({ length: 63 }, (_, i) => 'draft row ' + i);
  f.machine.pane.pane = [...lines, '\x1b[32m' + draft + '\x1b[0m'].join('\n');
  const log = [], original = console.info;
  console.info = (...args) => log.push(args);
  const browser = t => [
    ...t.sessions.map(managed.publicSession), require('../app/polling.js').projectThread(t),
    require('../app/chat-comparisons.js').publicRecord(t.sessions),
    JSON.parse(require('../app/chat-cache.js').serializeChatJson(t)),
  ];
  try {
    await f.pass(5 * minute);
    const pending = await f.read();
    assert.equal((await f.session())._helper_stop_pending, true);
    await assert.rejects(f.recover(), { status: 404 });
    assert.ok(!JSON.stringify(browser(pending)).includes(draft));
    await f.restart();
    f.machine.row.running = false;
    await f.sweep();
    await f.pass(6 * minute);
    const result = await f.recover();
    assert.deepEqual(result.items.filter(item => item.type === 'draft').map(item => item.text),
      [[...lines, draft].slice(-60).join('\n')]);
    const t = await f.read();
    assert.ok(!JSON.stringify([t._stall_log, await f.notices(), t.sessions[0].queue, log, browser(t)]).includes(draft));
  } finally { console.info = original; }
});

test('stall progress report and newer progress leave an open queue reason alone', async () => {
  const f = await stallFixture();
  await f.edit((t, s) => ladder.report({ now: () => f.start + minute }, t, s, 'progress', { delivery: 'uncertain' }));
  f.machine.row.progress_at = f.start + minute;
  await f.pass(minute);
  const stall = (await f.session())._stall;
  assert.equal(stall.reason, 'queue');
  assert.equal(stall.detail.delivery, 'not_sent');
  const other = await stallFixture({ reason: 'progress' });
  await other.edit((t, s) => ladder.report({ now: () => other.start + minute }, t, s, 'queue', {}));
  assert.equal((await other.session())._stall.reason, 'queue');
});

test('stall pass neither saves nor calls the machine when nothing is due', async () => {
  const f = await stallFixture({ reported: false });
  // Open turns are indexed, so this checks the work of the pass as well as its admission.
  await f.edit((_t, s) => { s.turn_ended = false; });
  const saved = f.saves();
  await f.pass(60 * minute);
  assert.equal(f.saves(), saved);
  assert.deepEqual(f.machine.calls, []);
});

test('stall clear records its cause once in state and in the hub log', async () => {
  const f = await stallFixture();
  const lines = [], original = console.info;
  console.info = (...args) => lines.push(args);
  try {
    await f.edit((t, s) => {
      assert.equal(ladder.clear(t, s, 'result'), true);
      assert.equal(ladder.clear(t, s, 'result'), false);
    });
  } finally { console.info = original; }
  const t = await f.read();
  const cleared = t._stall_log.filter(entry => entry.outcome === 'cleared');
  assert.equal(cleared.length, 1);
  assert.equal(cleared[0].cause, 'result');
  assert.deepEqual(lines, [['stall', JSON.stringify({ thread: t.id, ...cleared[0] })]]);
});

test('stall wait override still needs fresh evidence and an idle lease', async () => {
  const f = await stallFixture({ reason: 'limit' });
  f.machine.pane.typing.state = 'busy';
  assert.equal(await f.stopNow(), null);
  assert.equal(f.deletes(), 0);
  f.machine.pane.typing.state = 'idle';
  delete f.machine.row.activity_at;
  assert.equal(await f.stopNow(), null);
  assert.equal(f.deletes(), 0);
  f.machine.row.activity_at = f.start;
  assert.equal(await f.stopNow(), 'stopped');
  assert.equal(f.deletes(), 1);
});

test('machine turn ends clear current or unstamped launches, never explicit mismatches', () => run(async f => {
  const seed = async () => {
    const thread = await f.read();
    const worker = thread.sessions.find(s => s.name === f.worker.name);
    Object.assign(worker, { session_instance: 'current-instance', pane_generation: 1, turn_ended: false,
      _stall: { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 } });
    await f.hub.save(thread);
  };
  for (const [extra, clears] of [
    [{ session_instance: 'current-instance', pane_generation: 1 }, true],
    [{ pane_generation: 1 }, true], [{}, true],
    [{ session_instance: 'old-instance', pane_generation: 1 }, false],
    [{ session_instance: 'current-instance', pane_generation: 2 }, false],
  ]) {
    await seed();
    assert.equal((await f.end(f.worker, extra)).status, 202);
    assert.equal((await f.session(f.worker))._stall?.id, clears ? undefined : 'open', JSON.stringify(extra));
  }
}));

test('managed completion event without instance clears a queue stall', () => run(async f => {
  const thread = await f.read();
  Object.assign(thread.sessions.find(s => s.name === f.worker.name), { session_instance: 'current-instance', pane_generation: 1, turn_ended: false,
    _stall: { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 } });
  await f.hub.save(thread);
  const completion = { type: 'turn-ended', session: f.worker.name, thread_id: f.t.id,
    generation: 1, delivery_id: require('node:crypto').randomUUID(), turn_end_seq: 1, pane_generation: 1 };
  assert.equal((await machinePost(f.c, '/machine/events', completion)).status, 202);
  assert.equal((await f.session(f.worker))._stall, undefined);
}));

test('failed, interrupted and limit-ended machine turns keep a stall', () => run(async f => {
  for (const [type, extra] of [['turn-failed', { error: 'failed' }], ['turn-ended', { interrupted: true }],
    ['turn-ended', { reading: { account: f.worker.account, limited_until: new Date(Date.now() + 3600000).toISOString() } }]]) {
    // The app's carry-on stays queued, so only the turn's end itself could clear the stall.
    await seed(f, thread => Object.assign(thread.sessions.find(s => s.name === f.worker.name), { session_instance: 'current-instance', pane_generation: 1,
      turn_ended: false, retain_queue: true, _stall: { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 } }),
    thread => { const s = thread.sessions.find(x => x.name === f.worker.name); return s._stall?.id === 'open' && s.retain_queue && !s.turn_ended; });
    assert.equal((await event(f.c, f.t.id, f.worker.name, type, { session_instance: 'current-instance', pane_generation: 1, ...extra })).status, 202);
    assert.equal((await f.session(f.worker))._stall?.id, 'open', type + JSON.stringify(extra));
  }
}));




test('a real result card clears the posting helper stall', () => run(async f => {
  const thread = await f.read();
  thread.sessions.find(s => s.name === f.worker.name)._stall = { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 };
  await f.hub.save(thread);
  assert.equal((await f.result(f.worker)).status, 202);
  assert.equal((await f.session(f.worker))._stall, undefined);
  const before = (await f.session(f.sub)).queue.length;
  f.hub.initialized = false; f.hub.call = () => assert.fail('cleared helper must not be stopped');
  await ladder.checkQuiet(f.hub);
  assert.equal((await f.session(f.sub)).queue.length, before);
}));

test('replayed result delivery leaves a later stall untouched', () => run(async f => {
  const delivery_id = require('node:crypto').randomUUID();
  const result = { kind: 'result', task: 'T1', outcome: 'done', summary: 'done', delivery_id };
  await f.hub.withThread(f.t.id, async () => {
    const thread = await f.read();
    thread.sessions.find(s => s.name === f.worker.name)._stall = { id: 'old', reason: 'queue', since: '2000-01-01T00:00:00.000Z', step: 1 };
    await f.hub.save(thread);
  });
  assert.equal((await card(f.c, f.t.id, f.worker.name, result)).status, 202);
  assert.equal((await f.session(f.worker))._stall, undefined);
  const since = '2001-01-01T00:00:00.000Z';
  await f.hub.withThread(f.t.id, async () => {
    const thread = await f.read();
    thread.sessions.find(s => s.name === f.worker.name)._stall = { id: 'new', reason: 'queue', since, step: 1 };
    await f.hub.save(thread);
  });
  assert.equal((await card(f.c, f.t.id, f.worker.name, result)).status, 200);
  const stall = (await f.session(f.worker))._stall;
  assert.equal(stall?.id, 'new');
  assert.equal(stall?.since, since);
}));

test('a planning result accepted through the card route clears the stall', () => run(async f => {
  const thread = await f.read();
  const worker = thread.sessions.find(s => s.name === f.worker.name);
  worker.role = 'sub-lead'; worker.purpose = 'planning'; worker.planning = { launch: 'launched' };
  worker._stall = { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 };
  await f.hub.save(thread);
  const result = await card(f.c, f.t.id, f.worker.name, { kind: 'result', task: 'planning', outcome: 'done', summary: 'ready', report: 'draft' });
  assert.equal(result.status, 202);
  assert.equal((await f.session(f.worker))._stall, undefined);
  const before = (await f.session(f.sub)).queue.length;
  f.hub.initialized = false; f.hub.call = () => assert.fail('cleared helper must not be stopped');
  await ladder.checkQuiet(f.hub);
  assert.equal((await f.session(f.sub)).queue.length, before);
  let retirements = 0;
  f.hub.call = async () => { retirements++; return { ok: true, state: 'retired' }; };
  await f.hub.withThread(f.t.id, async () => {
    const current = await f.read();
    await require('../app/planning.js').stop(f.hub, current, current.sessions.find(s => s.name === f.worker.name));
  });
  assert.equal(retirements, 1);
  assert.ok(!(await f.session(f.sub)).queue.some(q => q.planning?.kind === 'failure'));
}));

test('a stalled planning helper retires its exact attempt and tells its starter', async () => {
  const f = await stallFixture();
  await f.edit((_t, s) => { s.purpose = 'planning'; s.attempt_id = 'planning-attempt'; s.planning = { launch: 'launched' }; });
  await f.pass(5 * minute);
  const worker = await f.session();
  assert.equal(worker.live, false);
  assert.equal(worker.planning.closed.as, 'cancelled');
  const calls = f.machine.calls.filter(call => call.startsWith('DELETE ' + f.route + '?'));
  assert.equal(calls.length, 1);
  assert.match(calls[0], /attempt_id=planning-attempt/);
  assert.match((await f.notices()).join(' '), /ended without a result/);
  await f.pass(6 * minute);
  assert.equal(f.machine.calls.filter(call => call.startsWith('DELETE ' + f.route + '?')).length, 1);
});

test('planning retirement waits for confirmation before telling its starter once', async () => {
  const f = await stallFixture();
  await f.edit((_t, s) => { s.purpose = 'planning'; s.attempt_id = 'planning-attempt'; s.planning = { launch: 'launched' }; });
  f.machine.pending = true;
  await f.pass(5 * minute);
  assert.equal((await f.session()).live, true);
  assert.equal((await f.notices()).filter(text => text.includes('ended without a result')).length, 0);
  f.machine.pending = false;
  const planning = require('../app/planning.js');
  planning.reconcile(f.hub(), await f.read());
  await until(async () => !(await f.session()).live);
  assert.equal((await f.notices()).filter(text => text.includes('ended without a result')).length, 1);
  planning.reconcile(f.hub(), await f.read());
  assert.equal((await f.notices()).filter(text => text.includes('ended without a result')).length, 1);
});

test('ordinary accepted delivery clears the helper stall', () => run(async f => {
  await f.end(f.worker);
  const thread = await f.read();
  const worker = thread.sessions.find(s => s.name === f.worker.name);
  worker._stall = { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 };
  await f.hub.save(thread);
  assert.equal((await card(f.c, f.t.id, f.sub.name, { kind: 'message', to: f.worker.name, text: 'next work' })).status, 202);
  await until(async () => (await f.read()).sent.some(item => item.to === f.worker.name && item.text.includes('next work')));
  assert.equal((await f.session(f.worker))._stall, undefined);
}));

test('a report after an accepted result opens a clean new stall', () => run(async f => {
  const seeded = Date.now() - 600_000;
  await f.hub.withThread(f.t.id, async () => {
    const thread = await f.read();
    const worker = thread.sessions.find(s => s.name === f.worker.name);
    Object.assign(worker, { retain_queue: true, turn_ended: true,
      queue: [{ id: 'stuck', source: 'app', text: 'still waiting', at: new Date(seeded).toISOString() }],
      _stall: { id: 'old', reason: 'draft', since: new Date(seeded).toISOString(), told_at: new Date().toISOString(),
        refused_at: new Date(seeded).toISOString(), step: 2 } });
    thread.queues[worker.name] = worker.queue;
    await f.hub.save(thread);
  });
  assert.equal((await f.result(f.worker)).status, 202);
  assert.equal((await f.session(f.worker))._stall, undefined);
  await f.hub.withThread(f.t.id, async () => {
    const thread = await f.read(), worker = thread.sessions.find(s => s.name === f.worker.name);
    assert.equal(worker.queue[0].id, 'stuck');
    const from = Date.now();
    const stall = await ladder.report(f.hub, thread, worker, 'queue', { delivery: 'not_sent' });
    assert.notEqual(stall.id, 'old');
    assert.ok(Date.parse(stall.since) >= from);
    assert.equal(stall.step, 1); assert.equal(stall.refused_at, undefined);
    const told = thread.sessions.find(s => s.name === worker.started_by).queue.filter(q => q.text.includes(`${worker.name} is stuck`));
    assert.equal(told.length, 1);
  });
}));


test('accepted result is followed by a new watchdog stall and a fresh five-minute stop window', async () => {
  const f = await stallFixture();
  await f.edit((thread, worker) => {
    worker.retain_queue = true;
    worker._watchdog_stalled = { case: 'idle', head_id: 'waiting-message', since: f.start - 3 * minute };
    for (const supervisor of thread.sessions.filter(s => s.name !== worker.name)) supervisor.retain_queue = true;
  });
  const old = (await f.session())._stall;
  await f.hub().acceptCard({ thread_id: 'stall', session: f.worker.name, kind: 'result', task: 'T1', outcome: 'done', summary: 'done', delivery_id: 'result-one' });
  assert.equal((await f.session())._stall, undefined);
  f.setTime(minute);
  await managed.retryQueues(f.hub());
  const after = await f.read(), worker = after.sessions.find(s => s.name === f.worker.name);
  assert.equal(worker.queue[0].id, 'waiting-message');
  assert.notEqual(worker._stall.id, old.id);
  assert.equal(worker._stall.since, new Date(f.start + minute).toISOString());
  for (const name of [f.starter.name, f.lead.name]) {
    assert.equal(after.sessions.find(s => s.name === name).queue.filter(q => q.text.includes(`${f.worker.name} is stuck`)).length, 2);
  }
  await f.pass(6 * minute - 1); assert.equal(f.deletes(), 0);
  await f.pass(6 * minute); assert.equal(f.deletes(), 1);
  await f.pass(7 * minute); assert.equal(f.deletes(), 1);
});

test('an open turn with an empty queue reports at thirty minutes and clears on progress', async () => {
  const f = await stallFixture({ reported: false });
  await f.edit((t, s) => { s.queue = []; t.queues[s.name] = s.queue; s.turn_ended = false; s.turn_started_at = new Date(f.start).toISOString(); });
  f.machine.row.progress_at = f.start;
  await f.pass(30 * minute - 1);
  assert.equal((await f.session())._stall, undefined);
  await f.pass(30 * minute);
  assert.equal((await f.session())._stall?.reason, 'progress');
  assert.equal((await f.notices()).length, 1);
  f.machine.row.progress_at = f.start + 31 * minute;
  await f.pass(31 * minute);
  assert.equal((await f.session())._stall, undefined);
  assert.equal(f.deletes(), 0);
  assert.equal((await f.notices()).length, 1);
});

test('unknown progress and legitimate waits do not report a hung turn', async () => {
  for (const hold of ['unknown', 'permission', 'child', 'user', 'limit', 'compaction', 'switch']) {
    const f = await stallFixture({ reported: false });
    await f.edit((t, s) => {
      s.queue = []; t.queues[s.name] = s.queue; s.turn_ended = false; s.turn_started_at = new Date(f.start).toISOString();
      if (hold === 'permission') s.permission_open = true;
      if (hold === 'child') t.sessions.push({ name: 'child', started_by: s.name, live: true, owes_reply: true });
      if (hold === 'user') { t.cards.push({ id: 'ask', kind: 'message', session: s.name, asks: true }, { kind: 'question', passes_on: 'ask' }); }
      if (hold === 'limit') s.native_limit = { at: 'now' };
      if (hold === 'compaction') { s.compacting = true; s.compacting_since = new Date().toISOString(); }
      if (hold === 'switch') s.switching = { id: 'switch' };
    });
    if (hold !== 'unknown') f.machine.row.progress_at = f.start;
    await f.pass(30 * minute);
    assert.equal((await f.session())._stall, undefined, hold);
    assert.equal((await f.notices()).length, 0, hold);
  }
});





test('the roster sweep clears a progress stall only for the matching launch', async () => {
  const f = await stallFixture({ reason: 'progress' });
  const now = Date.now();
  await f.edit((_t, s) => { s._stall.since = new Date(now - 600_000).toISOString(); s._stall.told_at = new Date(now - 600_000).toISOString(); });
  f.machine.row.activity_at = now;
  f.machine.row.progress_at = now - minute;
  f.machine.row.session_instance = 'other-launch';
  await f.sweepPass();
  assert.equal((await f.session())._stall?.reason, 'progress');
  f.machine.row.session_instance = 'worker-instance';
  await f.sweepPass();
  assert.equal((await f.session())._stall, undefined);
  assert.equal(f.deletes(), 0);
  assert.equal((await f.notices()).length, 1);
});

test('confirmed helper exit in the roster sweep clears its stall', async () => {
  const f = await stallFixture();
  f.machine.row.session_instance = 'other-launch';
  f.machine.row.running = false;
  await f.sweep();
  assert.equal((await f.session())._stall?.reason, 'queue');
  f.machine.row.session_instance = 'worker-instance';
  await f.sweep();
  assert.equal((await f.session())._stall, undefined);
  assert.equal((await f.session()).live, false);
  assert.equal(f.deletes(), 0);
  assert.equal((await f.notices()).filter(text => text.includes('is stuck')).length, 1);
});

test('a reviewer report through the machine event clears the reporter stall', () => run(async f => {
  const reviewer = await f.start(f.lead, 'reviewer', 'report-stall');
  const thread = await f.read();
  const target = thread.sessions.find(s => s.name === reviewer.name);
  target.turn_ended = false; target.session_instance = 'report-instance'; target.pane_generation = 1;
  target._stall = { id: 'open', reason: 'progress', since: new Date(Date.now() - 600_000).toISOString(), step: 1 };
  await f.hub.save(thread);
  await f.end(reviewer, { session_instance: 'report-instance', pane_generation: 1, 'last-assistant-message': 'A completed report' });
  const saved = await f.read();
  assert.equal(saved.sessions.find(s => s.name === reviewer.name)._stall, undefined);
  assert.ok(saved.cards.some(c => c.kind === 'result' && c.session === reviewer.name));
}));

test('a stale reviewer report does not clear the current launch stall', () => run(async f => {
  const reviewer = await f.start(f.lead, 'reviewer', 'stale-report');
  const thread = await f.read();
  const target = thread.sessions.find(s => s.name === reviewer.name);
  Object.assign(target, { session_instance: 'current', pane_generation: 1, turn_ended: false,
    _stall: { id: 'open', reason: 'progress', since: new Date(Date.now() - 600_000).toISOString(), step: 1 } });
  await f.hub.save(thread);
  await f.end(reviewer, { session_instance: 'older', pane_generation: 1, 'last-assistant-message': 'A late report' });
  assert.equal((await f.session(reviewer))._stall?.id, 'open');
}));

async function leadStallFixture({ reason, detail, since = 0, live = true, open = false, step = false, queued = true } = {}) {
  const f = await stallFixture({ reported: false });
  await f.edit(async thread => {
    const lead = thread.sessions[0];
    Object.assign(lead, {
      live, ready: live, turn_ended: !open, session_instance: 'lead-instance', pane_generation: 1,
      ...(open && { turn_started_at: new Date(f.start).toISOString() }),
      ...(step && { steps: [{ started_at: new Date(f.start).toISOString() }] }),
    });
    // A saved idea can be restarted before any user message has run.
    thread.stub = true;
    if (queued) lead.queue = thread.queues[lead.name] = [{ id: 'lead-message', source: 'user', text: 'Keep working' }];
    if (reason) await ladder.report({ now: () => f.start + since }, thread, lead, reason, detail);
  });
  return {
    ...f,
    async tick(elapsed, observation = {}) {
      f.setTime(elapsed);
      const thread = await f.read();
      const lead = thread.sessions[0];
      rosterActivity.remember(f.hub(), thread, lead, {
        name: lead.name, thread_id: thread.id, session_instance: lead.session_instance,
        pane_generation: lead.pane_generation, running: true, ...observation,
      }, f.start + elapsed);
      await ladder.checkQuiet(f.hub());
      return this.card();
    },
    async card() { return (await f.read()).cards.find(card => card.reason === 'lead_restart' && !card.answered); },
  };
}

const carryOnText = '[wc:from app] Your turn failed before it finished. Carry on from where you stopped.';

async function leadTurnFixture({ transport = 'native', firstStart = false } = {}) {
  const f = await stallFixture({ reported: false });
  await f.edit(thread => {
    const lead = thread.sessions[0];
    // A lead can complete a startup turn before the ready event allows delivery.
    Object.assign(lead, { transport, cli: 'codex', provider: 'gpt', account: 'default-gpt',
      ready: false, status: 'starting', turn_ended: false, session_instance: 'lead-instance', pane_generation: 1 });
    if (!firstStart) thread.sent = [{ to: lead.name, source: 'user', text: 'Keep working' }];
  });
  let sequence = 0;
  return {
    ...f,
    async send(type, extra = {}) {
      const payload = {
        thread_id: 'stall', session: f.lead.name, type, delivery_id: `lead-event-${++sequence}`,
        session_instance: 'lead-instance', pane_generation: 1, account: 'default-gpt',
        ...(transport === 'native' && { native_outcome: type === 'turn-failed' ? 'failed' : 'completed', receipt_turn_id: `turn-${sequence}` }),
        ...extra,
      };
      const request = Object.assign([Buffer.from(JSON.stringify(payload))], { method: 'POST' });
      let status;
      const response = { writeHead: code => { status = code; }, end() {} };
      await require('../app/routes.js').handle(f.hub(), request, response, new URL('http://localhost/wheelchair/api/machine/events'), true);
      assert.equal(status, 202);
      const thread = await f.read();
      assert.ok(thread.delivered_ids.includes(payload.delivery_id));
      return thread.sessions[0];
    },
    async needs() {
      await ladder.checkQuiet(f.hub());
      const { cards } = await f.read();
      assert.equal(cards.some(card => card.reason === 'lead_turn_failure'), false);
      return cards.filter(card => card.kind === 'needs' && !card.answered);
    },
  };
}

for (const transport of ['native', 'tmux']) {
  test(`a ${transport} lead gets one carry-on before a failed turn needs Restart lead`, async () => {
    const f = await leadTurnFixture({ transport });
    let lead = await f.send('turn-failed', { error: 'first failure' });
    assert.equal(lead.turn_ended, true);
    assert.deepEqual(lead.queue.map(({ text, source }) => [text, source]), [[carryOnText, 'app']]);
    assert.equal(lead._carry_on_at, new Date(f.start).toISOString());
    assert.equal(lead._stall, undefined);
    assert.deepEqual(await f.needs(), []);

    await f.edit(thread => { thread.sessions[0].turn_ended = false; });
    lead = await f.send('turn-failed', { error: 'second failure' });
    assert.equal(lead.turn_ended, true);
    assert.deepEqual(lead.queue.map(entry => entry.text), [carryOnText]);
    assert.equal(lead._stall?.reason, 'turn_failed');
    assert.deepEqual(lead._stall.detail, { delivery: 'may_have_been_received', error: 'second failure' });
    const needs = await f.needs();
    assert.deepEqual(needs.map(card => [card.reason, card.session]), [['lead_restart', lead.name]]);
    assert.equal((await f.needs())[0]?.id, needs[0].id);
  });
}

test('a good lead turn renews the one carry-on for later failures', async () => {
  const f = await leadTurnFixture();
  const first = await f.send('turn-failed', { error: 'first failure' });
  assert.equal(first.queue[0]?.text, carryOnText);
  assert.deepEqual(await f.needs(), []);
  await f.edit(thread => {
    // The queued carry-on has started its turn.
    const lead = thread.sessions[0];
    thread.queues[lead.name] = lead.queue = [];
    lead.turn_ended = false;
  });
  const done = await f.send('turn-ended');
  assert.equal(done.turn_ended, true);
  assert.equal(done._carry_on_at, undefined);
  assert.equal(done._stall, undefined);
  assert.deepEqual(await f.needs(), []);
  f.setTime(1000);
  const failed = await f.send('turn-failed', { error: 'later failure' });
  assert.deepEqual(failed.queue.map(entry => entry.text), [carryOnText]);
  assert.equal(failed._carry_on_at, new Date(f.start + 1000).toISOString());
  assert.equal(failed._stall, undefined);
  assert.deepEqual(await f.needs(), []);
});

test('native lead context, sign-in and usage failures keep their distinct holds', async t => {
  for (const [kind, flag] of [['context', 'native_context_failed'], ['sign-in', 'native_auth_failed'], ['usage', 'native_limit']]) {
    await t.test(kind, async () => {
      const f = await leadTurnFixture();
      let signIn;
      await f.edit(thread => {
        const lead = thread.sessions[0];
        lead.active_completion_hold = { turn_id: 'turn-1', session_instance: lead.session_instance, pane_generation: lead.pane_generation };
        if (kind === 'sign-in') signIn = require('../app/cards.js').addCard(thread,
          { kind: 'needs', title: 'Sign in', blocker_type: 'sign_in', waiting_session: lead.name },
          { system: true });
      });
      const lead = await f.send('turn-failed', { error: `${kind} failed`, [flag]: true });
      assert.equal(lead.turn_ended, true);
      assert.equal(lead.active_completion_hold, undefined);
      assert.deepEqual(lead.queue, []);
      assert.equal(lead._carry_on_at, undefined);
      const needs = await f.needs();
      if (kind === 'context') {
        assert.equal(lead.native_limit?.context, true);
        assert.equal(lead._stall?.reason, 'turn_failed');
        assert.deepEqual(lead._stall.detail, { delivery: 'may_have_been_received', error: 'context failed' });
        assert.deepEqual(needs.map(card => card.reason), ['lead_restart']);
      } else {
        assert.equal(lead._stall, undefined);
        assert.ok(lead.native_limit?.key);
        if (kind === 'sign-in') {
          assert.equal(lead.native_limit.authentication, true);
          assert.deepEqual(needs.map(card => card.id), [signIn.id]);
        } else {
          assert.ok(lead.limited_until);
          assert.deepEqual(needs, []);
        }
      }
    });
  }
});

test('failed turns add no carry-on or stall behind a closed gate or after a restart', async t => {
  for (const state of ['closed gate', 'replaced identity']) await t.test(state, async () => {
    const f = await leadTurnFixture();
    await f.edit(thread => {
      const lead = thread.sessions[0];
      if (state === 'closed gate') {
        lead.init_gate = { state: 'pending', turn_id: 'initializing-turn' };
      } else {
        const successor = { ...lead, name: 'wc-stall-lead-2', status: 'ready', ready: true, turn_ended: true };
        thread.sessions.push(successor);
        thread.active_lead = successor.name;
        thread._ended_restart_identities = [lead.name];
        lead.live = false;
        lead.status = 'ended';
      }
    });
    const lead = await f.send('turn-failed', { error: 'ignored for recovery' });
    assert.equal(lead.turn_ended, true);
    assert.deepEqual(lead.queue, []);
    assert.equal(lead._carry_on_at, undefined);
    assert.equal(lead._stall, undefined);
    assert.deepEqual(await f.needs(), []);
  });
});

test('a failed carry-on at first start waits for the first user message before offering Restart lead', async () => {
  const f = await leadTurnFixture({ firstStart: true });
  const first = await f.send('turn-failed', { error: 'first failure' });
  assert.equal(first.queue[0]?.text, carryOnText);
  assert.deepEqual(await f.needs(), []);
  const second = await f.send('turn-failed', { error: 'second failure' });
  assert.equal(second._stall?.reason, 'turn_failed');
  assert.deepEqual(await f.needs(), []);
  await f.edit(thread => { thread.sent = [{ to: f.lead.name, source: 'user', text: 'First request' }]; });
  assert.deepEqual((await f.needs()).map(card => card.reason), ['lead_restart']);
});

test('busy queue redraws preserve a lead stall until progress resumes', async () => {
  const f = await leadStallFixture({ open: true });
  const watchdog = require('../app/delivery-checks.js').checkQueueWatchdog;
  let id;
  for (let elapsed = 0; elapsed <= 123 * minute; elapsed += minute) {
    f.setTime(elapsed);
    const thread = await f.read();
    const lead = thread.sessions[0];
    rosterActivity.remember(f.hub(), thread, lead, {
      name: lead.name, thread_id: thread.id, session_instance: lead.session_instance,
      pane_generation: lead.pane_generation, running: true,
      activity_at: f.start + elapsed, progress_at: f.start,
    }, f.start + elapsed);
    await watchdog(f.hub(), thread, lead);
    await f.hub().save(thread);
    await ladder.checkQuiet(f.hub());
    const saved = await f.read();
    if (elapsed < 30 * minute) assert.equal(saved.sessions[0]._stall, undefined);
    else {
      id ||= saved.sessions[0]._stall?.id;
      assert.ok(id);
      assert.equal(saved.sessions[0]._stall?.id, id);
      assert.equal(saved.sessions[0]._stall.reason, 'queue');
    }
    const cards = saved.cards.filter(c => c.reason === 'lead_restart' && !c.answered);
    assert.equal(cards.length, elapsed >= 120 * minute ? 1 : 0);
    if (cards.length) assert.equal(cards[0].title, 'Restart lead');
  }
  let saved = await f.read();
  assert.equal(saved._stall_log.filter(entry => entry.outcome === 'reported').length, 1);
  assert.equal(saved._stall_log.filter(entry => entry.outcome === 'cleared').length, 0);
  f.setTime(124 * minute);
  const lead = saved.sessions[0];
  rosterActivity.remember(f.hub(), saved, lead, {
    name: lead.name, thread_id: saved.id, session_instance: lead.session_instance,
    pane_generation: lead.pane_generation, running: true,
    activity_at: f.start + 124 * minute, progress_at: f.start + 124 * minute,
  }, f.start + 124 * minute);
  await watchdog(f.hub(), saved, lead);
  await f.hub().save(saved);
  await ladder.checkQuiet(f.hub());
  saved = await f.read();
  assert.equal(saved.sessions[0]._stall, undefined);
  assert.equal(saved.cards.filter(c => c.reason === 'lead_restart' && !c.answered).length, 0);
});

test('busy queue card arrives five minutes after redraws stop', async () => {
  const f = await leadStallFixture({ open: true });
  const watchdog = require('../app/delivery-checks.js').checkQueueWatchdog;
  for (let elapsed = 0; elapsed <= 45 * minute; elapsed += minute) {
    f.setTime(elapsed);
    const thread = await f.read();
    const lead = thread.sessions[0];
    rosterActivity.remember(f.hub(), thread, lead, {
      name: lead.name, thread_id: thread.id, session_instance: lead.session_instance,
      pane_generation: lead.pane_generation, running: true,
      activity_at: f.start + Math.min(elapsed, 40 * minute), progress_at: f.start,
    }, f.start + elapsed);
    await watchdog(f.hub(), thread, lead);
    await f.hub().save(thread);
    await ladder.checkQuiet(f.hub());
    const saved = await f.read();
    if (elapsed >= 30 * minute) assert.equal(saved.sessions[0]._stall?.reason, 'queue');
    const cards = saved.cards.filter(c => c.reason === 'lead_restart' && !c.answered);
    assert.equal(cards.length, elapsed === 45 * minute ? 1 : 0);
  }
});

test('Restart lead 1: each stall reaches its card at the specified time', async t => {
  for (const [name, options, due, evidence] of [
    ['ended', { reason: 'ended', live: false, since: minute }, minute],
    ['startup', { reason: 'startup', live: false, since: minute }, minute],
    ['failed turn', { reason: 'turn_failed', since: minute }, minute],
    ['limit', { reason: 'limit', since: minute }, minute],
    ['idle queue', { reason: 'queue', detail: { case: 'idle' } }, 5 * minute],
    ['draft', { reason: 'draft' }, 5 * minute],
    ['prompt', { reason: 'prompt' }, 5 * minute],
    ['recovery', { reason: 'queue', detail: { case: 'recovery' } }, 5 * minute],
    ['queue with no named case', { reason: 'queue' }, 5 * minute],
    ['mid-turn', { reason: 'progress', open: true, queued: false, since: 30 * minute }, 35 * minute],
    ['open step', { reason: 'progress', open: true, step: true, queued: false, since: 30 * minute }, 120 * minute],
    ['spinner', { reason: 'progress', open: true, since: 30 * minute }, 120 * minute, elapsed => ({ activity_at: elapsed })],
    ['queued behind open step', { open: true, step: true }, 120 * minute],
  ]) await t.test(name, async () => {
    const f = await leadStallFixture(options);
    if (!options.reason) {
      await f.tick(30 * minute, { progress_at: f.start });
      assert.equal((await f.read()).sessions[0]._stall?.reason, 'progress');
    }
    const tick = elapsed => f.tick(elapsed, { progress_at: f.start, ...evidence?.(f.start + elapsed) });
    assert.equal(await tick(due - 1000), undefined);
    const card = await tick(due);
    assert.equal(card?.title, 'Restart lead');
    assert.equal(card.kind, 'needs');
    assert.equal(card.system, true);
    assert.equal(card.session, f.lead.name);
    assert.equal(card.blocker_type, undefined);
    assert.equal((await f.read()).sessions[0]._stall.card, card.id);
    assert.equal((await tick(due + 1000)).id, card.id);
    if (name === 'limit') assert.match(card.body, /usage limit/);
  });
});

test('Restart lead names the lead a restart would replace', async t => {
  const extra = (lead, over) => ({ ...lead, name: `${lead.name}-2`, queue: [], _stall: undefined, ...over });
  const cards = async f => (await f.read()).cards.filter(card => card.reason === 'lead_restart' && !card.answered);
  await t.test('no active lead saved and the last lead ended', async () => {
    const f = await leadStallFixture({ reason: 'ended', live: false });
    await f.edit(thread => { delete thread.active_lead; });
    assert.equal((await f.tick(minute))?.session, f.lead.name);
  });
  await t.test('an older ended lead beside a newer live one', async () => {
    const f = await leadStallFixture({ reason: 'ended', live: false });
    await f.edit(thread => {
      delete thread.active_lead;
      thread.sessions.push(extra(thread.sessions[0], { live: true, ready: true, created_at: new Date(f.start + 1000).toISOString() }));
    });
    await f.tick(minute);
    assert.deepEqual(await cards(f), []);
  });
  for (const mark of ['succession_failed', 'succession_candidate', 'retired_unadmitted']) await t.test(`a ${mark} replacement is never chosen`, async () => {
    const f = await leadStallFixture({ reason: 'ended', live: false });
    await f.edit(thread => {
      delete thread.active_lead;
      thread.sessions.push(extra(thread.sessions[0], { [mark]: true, created_at: new Date(f.start + 1000).toISOString() }));
    });
    assert.equal((await f.tick(minute))?.session, f.lead.name);
  });
});

test('Restart lead 2: idle waits five minutes from activity, and needs no roster evidence', async () => {
  const options = { reason: 'queue', detail: { case: 'idle' } };
  const active = await leadStallFixture(options);
  const activity_at = active.start + minute;
  assert.equal(await active.tick(5 * minute, { activity_at }), undefined);
  assert.equal(await active.tick(6 * minute - 1000, { activity_at }), undefined);
  assert.ok(await active.tick(6 * minute, { activity_at }));
  const unknown = await leadStallFixture(options);
  assert.ok(await unknown.tick(5 * minute));
});

test('Restart lead 3: each active hold defers the card until it ends', async t => {
  for (const [name, hold, release] of [
    ['permission', thread => thread.cards.push({ kind: 'needs', reason: 'permission_prompt', session: thread.active_lead }),
      thread => { thread.cards[0].answered = true; }],
    ['typing', (thread, _lead, f) => { f.release = require('../app/typing-transfers.js').begin(f.hub(), thread.id, thread.active_lead); },
      (_thread, _lead, f) => f.release()],
    ['switch', (_thread, lead) => { lead.switching = true; }, (_thread, lead) => { delete lead.switching; }],
    ['compaction', (_thread, lead) => { lead.compacting = true; lead.compacting_since = new Date().toISOString(); },
      (_thread, lead) => { delete lead.compacting; }],
    ['slot', (_thread, lead) => { lead.status = 'waiting'; }, (_thread, lead) => { lead.status = 'ready'; }],
    ['usage limit', (_thread, lead, f) => { lead.limited_until = new Date(f.start + 6 * minute).toISOString(); },
      () => {}],
    ['model recovery', (_thread, lead) => { lead.recovery = { attempt: {} }; }, (_thread, lead) => { delete lead.recovery.attempt; }],
    ['succession', thread => { thread._succession = { state: 'pending' }; }, thread => { thread._succession.state = 'aborted'; }],
    ['gated restart', thread => { thread._gated_restart = { phase: 'stopping' }; }, thread => { thread._gated_restart.phase = 'failed'; }],
    ['live restart', thread => { thread._live_restart = { state: 'pending' }; }, thread => { thread._live_restart.state = 'failed'; }],
    ['promoted recovery', thread => { thread._succession = { candidate: thread.active_lead, recovery_required: true }; },
      thread => { delete thread._succession.recovery_required; }],
    ['project recovery', (thread, _lead, f) => { f.hub()._recoveries = new Map([[thread.id, {}]]); },
      (thread, _lead, f) => { f.hub()._recoveries.delete(thread.id); }],
  ]) await t.test(name, async () => {
    const f = await leadStallFixture({ reason: 'queue', detail: { case: 'idle' } });
    await f.edit(thread => hold(thread, thread.sessions[0], f));
    assert.equal(await f.tick(5 * minute), undefined);
    await f.edit(thread => release(thread, thread.sessions[0], f));
    assert.ok(await f.tick(6 * minute));
  });
});

test('Restart lead 5: first start keeps the failure notice and later starts get the card', async t => {
  for (const name of ['first start', 'second start', 'saved idea', 'imported thread']) await t.test(name, async () => {
    const f = await leadStallFixture({ reason: 'startup', live: false, queued: false });
    await f.edit(thread => {
      const lead = thread.sessions[0];
      lead.status = 'failed';
      thread.stub = name === 'saved idea';
      thread.imported = name === 'imported thread';
      if (name === 'second start') thread.sessions.unshift({ name: 'old-lead', role: 'lead', live: false });
      require('../app/assistant-notices.js').derive({}, thread, true, f.start);
      assert.equal(thread._assistant_notices.some(notice => JSON.stringify(notice).includes("Lead couldn't start")), name === 'first start');
    });
    assert.equal(Boolean(await f.tick(0)), name !== 'first start');
  });
});

test('Restart lead 6: an answered Sessions ended card suppresses only the same exit', async t => {
  for (const [name, named, older, suppress] of [
    ['named lead', true, false, true], ['legacy card', false, false, true], ['earlier exit', false, true, false],
  ]) await t.test(name, async () => {
    const f = await leadStallFixture({ reason: 'ended', live: false });
    await f.edit(thread => {
      thread.sessions[0].ended_at = new Date(f.start).toISOString();
      thread.cards.push({
        kind: 'needs', reason: 'sessions_ended', title: 'Sessions ended',
        session: named ? thread.active_lead : null, answered: true,
        created_at: new Date(f.start + (older ? -minute : 1)).toISOString(),
      });
    });
    assert.equal(Boolean(await f.tick(0)), !suppress);
    assert.equal((await f.read()).sessions[0]._stall.reason, 'ended');
  });
});

test('Restart lead 7: progress, a moved queue and turn completion close their cards', async () => {
  const f = await leadStallFixture({ reason: 'queue', detail: { case: 'busy' }, open: true });
  const first = await f.tick(5 * minute);
  assert.ok(first);
  assert.equal(await f.tick(6 * minute, { progress_at: f.start + 6 * minute }), undefined);
  assert.equal((await f.read()).cards.find(card => card.id === first.id).resolved_by, 'app');
  assert.equal((await f.read()).sessions[0].turn_ended, false);

  const report = reason => f.edit(thread => ladder.report(f.hub(), thread, thread.sessions[0], reason, { case: 'idle' }));
  await report('queue');
  const second = await f.tick(11 * minute);
  assert.ok(second);
  assert.notEqual(second.id, first.id);
  assert.equal((await f.hub().takeBack('stall', { id: 'lead-message' })).taken_back, true);
  assert.equal(await f.card(), undefined);

  for (const identity of [{ session_instance: 'older' }, {}, { session_instance: 'lead-instance', pane_generation: 1 }]) {
    await f.edit(thread => {
      thread.sessions[0].turn_ended = false;
      thread.sessions[0].turn_started_at = new Date(f.start).toISOString();
    });
    await report('turn_failed');
    const card = await f.tick(11 * minute);
    assert.ok(card);
    assert.notEqual(card.id, second.id);
    await f.hub().event({ thread_id: 'stall', session: f.lead.name, type: 'turn-ended', ...identity });
    if (identity.session_instance === 'older') assert.equal((await f.card())?.id, card.id);
    else {
      assert.equal(await f.card(), undefined);
      assert.equal((await f.read()).cards.find(item => item.id === card.id).resolved_by, 'app');
    }
  }
});

test('Restart lead card closes if its stall is gone or a replacement becomes lead', async t => {
  for (const gone of ['stall', 'lead']) await t.test(gone, async () => {
    const f = await leadStallFixture({ reason: 'ended', live: false });
    const card = await f.tick(0);
    assert.ok(card);
    await f.edit(thread => {
      if (gone === 'stall') delete thread.sessions[0]._stall;
      else {
        thread.active_lead = 'new-lead';
        thread.sessions.push({ role: 'lead', name: 'new-lead', live: true, turn_ended: true });
      }
    });
    assert.equal(await f.tick(minute), undefined);
    assert.equal((await f.read()).cards.find(item => item.id === card.id).resolved_by, 'app');
    assert.equal((await f.read()).sessions[0]._stall, undefined);
  });
});

test('Restart lead 13: the project follow journal can report the card', async () => {
  const f = await leadStallFixture({ reason: 'limit' });
  const card = await f.tick(0);
  assert.ok(card);
  const source = await f.read();
  const journal = source._project_follow_journal;
  const fact = journal.facts.find(item => item.card_id === card.id);
  assert.equal(fact?.label, 'Restart lead');
  assert.equal(require('../app/project-follow.js').mayReportFact(fact, source), true);
});

test('Restart lead C5: Pi ignores Enter and its real failed submit leaves the message queued for the card', async () => {
  const f = await leadStallFixture();
  const { MachineService } = require('../../machine/service.js');
  const { makeTemp } = require('../../test-support/run-dir.js');
  const stateDir = await makeTemp('pi-ignored-enter-');
  const machine = new MachineService({
    stateDir, pasteSettleMs: 0, submitVerifyTimeoutMs: 0, submitMaxRetries: 0,
    win: { procRoot: stateDir, etcRoot: stateDir, runRoot: stateDir },
  });
  let draft = '', buffer = '', enters = 0;
  machine.tmux = (args, options) => {
    if (args[0] === 'load-buffer') buffer = options.input;
    if (args[0] === 'paste-buffer') draft = buffer;
    if (args[0] === 'send-keys' && args.at(-1) === 'Enter') enters++;
    const stdout = args[0] === 'display-message' ? `${f.lead.name}\t123\t@1\t%1\t0\n`
      : args[0] === 'capture-pane' ? `────────────\n${draft}\n────────────\n` : '';
    return { ok: true, stdout };
  };
  machine.persistSessions = async () => {};
  await f.edit(thread => {
    const lead = thread.sessions[0];
    Object.assign(lead, { cli: 'pi', provider: 'openrouter', account: 'openrouter-fixture', transport: 'tmux' });
    Object.assign(thread, { cli: 'pi', provider: 'openrouter' });
    thread.sessions = [lead];
    thread.queues = { [lead.name]: lead.queue };
    machine.sessions[lead.name] = { ...lead, thread_id: thread.id };
  });
  const hub = f.hub();
  hub.call = async (_host, route, method, body) => {
    if (method === 'POST' && route === `/v1/sessions/${f.lead.name}/submit`) {
      return machine.submit(f.lead.name, body.text, { submitId: body.submit_id });
    }
    if (method === 'GET' && route === '/v1/status') return {};
    throw new Error(`Unexpected call ${method} ${route}`);
  };
  const tick = async elapsed => {
    f.setTime(elapsed);
    await managed.retryQueues(hub);
    await ladder.checkQuiet(hub);
  };
  await tick(0);
  const original = (await f.read()).sessions[0];
  assert.equal(original.delivery_error?.text, 'session did not accept submitted message');
  assert.equal(enters, 1);
  assert.equal(original.queue[0].id, 'lead-message');
  assert.equal(await f.card(), undefined);

  await tick(3 * minute);
  assert.equal((await f.read()).sessions[0]._stall?.detail.case, 'idle');
  await tick(8 * minute - 1000);
  assert.equal(await f.card(), undefined);
  await tick(8 * minute);
  assert.ok(await f.card());
  assert.deepEqual((await f.read()).sessions[0].queue.map(entry => entry.id), ['lead-message']);
});

test('Restart lead can only be dismissed when the lead ended', async () => {
  const ended = await leadStallFixture({ reason: 'ended', live: false });
  const card = await ended.tick(0);
  const thread = await ended.read();
  assert.equal(ladder.dismissibleRestartCardLead(thread, card)?.name, ended.lead.name);
  assert.equal(ladder.dismissibleRestartCardLead(thread, { ...card, id: 'older-card' }), null);
  assert.deepEqual(await ended.hub().dismiss('stall', card.id), { ok: true });
  assert.equal((await ended.read()).sessions[0]._stall, undefined);
  assert.equal(await ended.tick(minute), undefined);

  const failed = await leadStallFixture({ reason: 'turn_failed' });
  const open = await failed.tick(0);
  await assert.rejects(failed.hub().dismiss('stall', open.id), { status: 422, message: 'This closes itself when the lead moves again' });
  assert.equal((await failed.card()).id, open.id);
});

// Saved shapes from 7b19fb0ff~40: delivery-checks.js blocked() and sessions.js stuck.
test('old retired cards are resolved through the real index without new needs or notices', async () => {
  const f = await stallFixture({ reported: false });
  const { RETIRED_CARD_REASONS } = require('../app/stall-reasons.js');
  await f.edit((thread, worker) => {
    worker.queue = thread.queues[worker.name] = [];
    thread.cards = [...RETIRED_CARD_REASONS].map((reason, i) => ({ id: `old-${i}`, kind: 'needs', reason,
      title: reason, system: true, session: worker.name, created_at: '2000-01-01T00:00:00.000Z' }));
  });
  const before = await f.read();
  assert.equal(require('../app/quiet.js').needsCheck(before), true);
  assert.equal(f.hub().threadWork.has('quiet_check', before.id), true);
  await f.restart(); // Seed from disk, just as a newly started hub does.
  await ladder.checkQuiet(f.hub());
  const after = await f.read();
  assert.equal(after.cards.length, RETIRED_CARD_REASONS.size);
  for (const card of after.cards) {
    assert.equal(card.answered, true, card.reason);
    assert.equal(card.resolved_by, 'app'); assert.equal(card.resolved_note, 'Handled by Wheelchair');
  }
  assert.equal(after.sessions.some(s => s._stall), false);
  assert.deepEqual(require('../app/status.js').collectNeeds(after), []);
  const noticeView = structuredClone(after);
  require('../app/assistant-notices.js').derive(before, noticeView, true, f.start);
  assert.deepEqual(noticeView._assistant_notices, []);
  const saved = structuredClone(after);
  await ladder.checkQuiet(f.hub()); await f.restart(); await ladder.checkQuiet(f.hub());
  assert.deepEqual(await f.read(), saved);
});

test('old held helpers start a fresh stall and get the full five minutes', async t => {
  for (const [name, hold, reason] of [
    ['draft', { prompt_hold: { card: 'old', reason: 'draft' } }, 'draft'],
    ['prompt', { prompt_hold: { card: 'old', reason: 'prompt' } }, 'prompt'],
    ['new prompt shape', { prompt_hold: { reason: 'unknown' } }, 'prompt'],
    ['startup', { needs_open: true, needs_card: 'old' }, 'startup'],
  ]) await t.test(name, async () => {
    const f = await stallFixture({ reported: false });
    await f.edit((thread, worker) => {
      Object.assign(worker, hold);
      thread.cards.push({ id: 'old', kind: 'needs', reason: reason === 'startup' ? 'startup_stuck' : 'prompt_stuck',
        session: worker.name, system: true, created_at: '2000-01-01T00:00:00.000Z' });
    });
    await f.pass(0);
    let thread = await f.read();
    assert.equal(thread.cards[0].resolved_note, 'Handled by Wheelchair');
    assert.equal(thread.sessions.filter(s => s._stall).length, 1);
    assert.equal(thread.sessions[2]._stall.reason, reason);
    assert.equal(thread.sessions[2]._stall.since, new Date(f.start).toISOString());
    for (const supervisor of [f.starter, f.lead]) {
      assert.equal(thread.sessions.find(s => s.name === supervisor.name).queue.filter(q => q.text.includes(`${f.worker.name} is stuck:`)).length, 1);
    }
    await f.pass(5 * minute - 1); assert.equal(f.deletes(), 0);
    await f.pass(5 * minute); assert.equal(f.deletes(), 1);
    thread = await f.read();
    assert.equal(thread.sessions.find(s => s.name === f.starter.name).queue.filter(q => q.text.includes(`${f.worker.name} is stuck:`)).length, 1);
  });
});

test('old ended lead card reports only a queued lead outside restart hold', async t => {
  for (const [name, restartHold, queued] of [['waiting', false, true], ['restart hold', true, true], ['no message', false, false]]) await t.test(name, async () => {
    const f = await stallFixture({ reported: false });
    await f.edit(thread => {
      const lead = thread.sessions[0];
      lead.live = false; lead.ready = false; lead.restart_hold = restartHold;
      lead.queue = thread.queues[lead.name] = queued ? [{ id: 'lead-message', source: 'user', text: 'Continue' }] : [];
      thread.stub = true;
      thread.cards.push({ id: 'old', kind: 'needs', reason: 'sessions_ended', session: lead.name,
        system: true, created_at: '2000-01-01T00:00:00.000Z' });
    });
    await ladder.checkQuiet(f.hub());
    const thread = await f.read();
    assert.equal(thread.cards[0].resolved_note, 'Handled by Wheelchair');
    assert.equal(thread.sessions[0]._stall?.reason, !restartHold && queued ? 'ended' : undefined);
    if (!restartHold && queued) assert.equal(thread.sessions[0]._stall.since, new Date(f.start).toISOString());
  });
});

test('old recovered and limited agents and current cards keep their state', async () => {
  const f = await stallFixture({ reported: false });
  await f.edit((thread, worker) => {
    worker.queue = thread.queues[worker.name] = [];
    worker.native_limit = { key: 'limit', at: '2000-01-01T00:00:00.000Z' };
    thread.cards = [
      { id: 'old', kind: 'needs', reason: 'prompt_stuck', session: worker.name },
      ...['permission_prompt', 'signin', 'other'].map(reason => ({ id: reason, kind: 'needs', reason, session: worker.name })),
    ];
  });
  const before = await f.read(); await ladder.checkQuiet(f.hub()); const after = await f.read();
  assert.equal(after.cards[0].resolved_note, 'Handled by Wheelchair');
  assert.deepEqual(after.cards.slice(1), before.cards.slice(1));
  assert.deepEqual(after.sessions[2].native_limit, before.sessions[2].native_limit);
  assert.equal(after.sessions[2]._stall, undefined);
});

test('old cards in archived or handed-off threads wait until reopened', async t => {
  for (const flag of ['archived', 'handed_off']) await t.test(flag, async () => {
    const f = await stallFixture({ reported: false });
    await f.edit((thread, worker) => {
      worker.queue = thread.queues[worker.name] = [];
      thread[flag] = flag === 'archived' ? true : { at: '2000-01-01T00:00:00.000Z' };
      thread.cards.push({ id: 'old', kind: 'needs', reason: 'prompt_stuck', session: worker.name });
    });
    const before = await f.read(); await ladder.checkQuiet(f.hub()); assert.deepEqual(await f.read(), before);
    await f.edit(thread => { delete thread[flag]; });
    await ladder.checkQuiet(f.hub()); assert.equal((await f.read()).cards[0].resolved_note, 'Handled by Wheelchair');
  });
});

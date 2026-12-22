'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { api, card, close, event, setup, thread, waitForHubEffect } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const { emptyThread } = require('../app/threads.js');
const { project, projectStatus, preferences, post, create, refused, seed, edit, enableAndCreate, savedLead, sendMessage, starts, finishQueuedProjectLeadTurns, actionFixture } = require('./helpers/project-lead.js');

test('auto-group guards decisions and sends only the stub identifier to a live lead', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js');
  const boards = require('../app/boards.js');
  await boards.createGroup(hub, { machine: 'hub', project, name: 'Secret group' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, context: 'Secret idea' };
  await hub.save(stub);
  source.cards = [{ kind: 'question' }]; await hub.save(source);
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'pending-user-decision');
  source.cards = [{ kind: 'needs', system: true }]; await hub.save(source);
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'live' });
  const saved = await hub.thread(source.id);
  const message = saved.sessions[0].queue[0];
  assert.equal(message.auto_group, true); assert.equal(message.source, 'app');
  assert.match(message.text, new RegExp(stub.id));
  assert.doesNotMatch(message.text, /Secret idea|Secret group/);
  assert.match(message.text, /only paths listed in `attachments` read-only/);
});

test('delivery drops blocked auto-group work and keeps the following user message', async () => {
  const hub = new Hub({ stateDir: await makeDir('auto-group-deliver-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [{ text: 'auto', source: 'app', auto_group: true }, { text: 'hello', source: 'user' }] };
  const record = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [lead], queues: { lead: lead.queue }, cards: [{ kind: 'question' }] };
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  await sessions.deliver(hub, record, lead);
  assert.deepEqual(submitted, ['hello']);
  assert.deepEqual(lead.queue, []);
});

test('send now submits a queued restart divider before the resumed user message', async () => {
  const hub = new Hub({ stateDir: await makeDir('auto-group-send-now-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, queue: [{ text: '[wc:context restart] state', source: 'context' }, { text: 'hello', source: 'user', at: 'now' }] };
  const record = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [lead], queues: { lead: lead.queue } };
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  assert.equal(await sessions.sendNow(hub, record, 'now'), true);
  assert.deepEqual(submitted, ['[wc:context restart] state', 'hello']);
});

test('auto-group eligibility and pending decision cover stopped and live leads', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js'); const boards = require('../app/boards.js');
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, context: 'idea' }; await hub.save(stub);
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'no-groups');
  await boards.createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  for (const live of [true, false]) for (const decision of [{ cards: [{ kind: 'needs' }], queues: {} }, { cards: [], queues: { lead: [{ source: 'card' }] } }]) {
    source.sessions[0].live = live; source.cards = decision.cards; source.queues = decision.queues; await hub.save(source);
    assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'pending-user-decision');
  }
  assert.equal(pl.hasPendingUserDecision({ cards: [{ kind: 'needs', system: true }], queues: {} }), false);
  await boards.setThreadBoard(hub, stub, { lane: 'backlog', group: null, group_explicit: true });
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'already-set');
  await settings.update(hub, (value) => { value.project_leads = 'off'; });
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'project-leads-off');
});

test('background auto-group tracking waits for the request to finish', async () => {
  const { hub } = await actionFixture();
  const pl = require('../app/project-lead.js');
  let release; const held = new Promise((resolve) => { release = resolve; });
  const original = hub.machines.bind(hub); hub.machines = async () => { await held; return original(); };
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  pl.scheduleAutoGroup(hub, stub);
  let idle = false; const waiting = pl.whenIdle(hub).then(() => { idle = true; });
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(idle, false);
  release(); await waiting; assert.equal(hub._pendingAutoGroups.size, 0);
});

test('silent restart transfers user messages once and preserves non-system questions', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await edit(c, id, record => {
    const lead = { name: `wc-${id}-lead`, role: 'lead', live: false, queue: [{ source: 'user', text: 'waiting' }, { source: 'app', text: 'stale', auto_group: true }] };
    record.sessions.push(lead); record.queues[lead.name] = lead.queue;
    record.cards.push({ kind: 'needs', title: 'Sessions ended', system: true }, { kind: 'question', id: 'keep' });
  });
  const hub = new Hub({ stateDir: c.state });
  await require('../app/threads.js').restartLead(hub, id, undefined, { silent: true });
  const saved = await hub.thread(id); const lead = saved.sessions.at(-1);
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.equal(saved.cards.find(card => card.title === 'Sessions ended').answered, true);
  assert.equal(saved.cards.find(card => card.id === 'keep').retracted_at, undefined);
  assert.equal(saved.sent.at(-1).source, 'context');
  assert.deepEqual(lead.queue.map(item => item.source), ['user']);
  assert.equal(lead.queue.filter(item => item.text === 'waiting').length, 1);
  await event(c, id, lead.name, 'turn-ended');
  await waitForHubEffect(() => c.machine.sessions.get(lead.name).submits?.length >= 2, 'message after silent restart');
  const submits = c.machine.sessions.get(lead.name).submits;
  assert.equal(submits.filter(text => text === 'waiting').length, 1);
  assert.match(submits[0], /^\[wc:context restart\]/);
  assert.equal(submits[1], 'waiting');
});

test('silent restart defers the divider until the next user message', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await edit(c, id, record => { record.sessions.push({ name: `wc-${id}-lead`, role: 'lead', live: false, queue: [] }); });
  const hub = new Hub({ stateDir: c.state });
  await require('../app/threads.js').restartLead(hub, id, undefined, { silent: true });
  let saved = await hub.thread(id); assert.equal(saved.sessions.at(-1).silent_wake, true);
  assert.equal(saved.sessions.at(-1).queue.length, 0);
  assert.equal((await sendMessage(c, id, 'resume')).status, 202);
  saved = await hub.thread(id); const lead = saved.sessions.at(-1);
  assert.equal(lead.silent_wake, undefined);
  assert.equal(saved.sent.at(-1).source, 'context');
  assert.deepEqual(lead.queue.map(item => item.source), ['user']);
  const restart = saved.sent.at(-1).text;
  c.machine.sessions.get(lead.name).transcript = [
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: restart } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I restarted' }] } },
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'resume' } },
  ].map(JSON.stringify).join('\n');
  const chat = await api(c, `/threads/${id}/chat`);
  const texts = chat.body.items.map(item => item.text);
  assert.ok(texts.indexOf('Project lead restarted · starting fresh') >= 0);
  assert.ok(texts.indexOf('Project lead restarted · starting fresh') < texts.indexOf('resume'));
});

test('S3-10. auto-group starts and silently restarts through startLead and cleans up on failure', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c); await enableAndCreate(c);
  const hub = new Hub({ stateDir: c.state }); const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'private saved text' });
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'started' });
  const leadId = (await projectStatus(c, stub.id)).body.thread;
  let saved = await hub.thread(leadId); let first = saved.sessions.at(-1);
  assert.ok(first.queue.some(item => item.auto_group && item.text.includes(stub.id)) || saved.sent.some(item => item.text.includes(stub.id)));
  await hub.withThread(leadId, async () => {
    const current = await hub.thread(leadId); const lead = current.sessions.at(-1);
    lead.live = false; lead.queue = []; current.queues[lead.name] = [];
    current.cards.push({ kind: 'needs', title: 'Sessions ended', system: true }); await hub.save(current);
  });
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'restarted' });
  saved = await hub.thread(leadId); first = saved.sessions.at(-1);
  assert.equal(first.silent_wake, true);
  assert.equal(saved.cards.find(item => item.title === 'Sessions ended').answered, true);
  assert.ok(!first.queue.some(item => item.source === 'context'));
  await hub.withThread(leadId, async () => {
    const current = await hub.thread(leadId), lead = current.sessions.at(-1);
    lead.live = false; lead.queue = [{ source: 'user', text: 'keep' }, { source: 'app', text: 'discard', auto_group: true }];
    current.queues[lead.name] = lead.queue; await hub.save(current);
  });
  t.mock.method(require('../app/threads.js'), 'restartLead', async () => { throw new Error('start failed'); });
  const failed = await pl.requestAutoGroup(hub, stub);
  assert.equal(failed.reason, 'start-failed');
  assert.deepEqual((await hub.thread(leadId)).sessions.at(-1).queue.map(item => item.text), ['keep']);
});

test('idle auto-group submits the hidden prompt immediately without saved content', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Secret group' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, title: 'Secret title', context: 'Secret context' };
  await hub.save(stub);
  Object.assign(source.sessions[0], { ready: true, turn_ended: true, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  const enqueue = hub.enqueue.bind(hub); const enqueued = [];
  hub.enqueue = async (...args) => { enqueued.push(args); return enqueue(...args); };
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'live' });
  assert.equal(submitted.length, 1);
  assert.match(submitted[0], /^\[wc:from app\]/);
  assert.ok(submitted[0].includes('node <root>/viewer/app/wc.js project-lead thread ' + stub.id));
  assert.doesNotMatch(submitted[0], /Secret title|Secret context|Secret group/);
  assert.equal(enqueued[0][3], 'app'); assert.equal(enqueued[0][5].autoGroup, true);
});

test('a stopped project lead with an unanswered question is not restarted', async () => {
  const { hub, source } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  source.sessions[0].live = false; source.cards = [{ kind: 'question', id: 'q' }]; await hub.save(source);
  let starts = 0; hub.call = async () => { starts++; throw new Error('unexpected start'); };
  assert.deepEqual(await require('../app/project-lead.js').requestAutoGroup(hub, stub), { requested: false, reason: 'pending-user-decision' });
  assert.equal(starts, 0); assert.equal((await hub.thread(source.id)).sessions.length, 1);
});

test('busy lead drops auto-group work when a question opens before turn end', async () => {
  const { hub, source } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  Object.assign(source.sessions[0], { ready: true, turn_ended: false, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  await require('../app/project-lead.js').requestAutoGroup(hub, stub);
  let saved = await hub.thread(source.id);
  await hub.enqueue(saved, saved.sessions[0].name, 'user follow-up', 'user');
  saved = await hub.thread(source.id); assert.deepEqual(saved.sessions[0].queue.map(x => x.source), ['app', 'user']);
  saved.cards.push({ kind: 'question', id: 'q' }); await hub.save(saved);
  await hub.event({ thread_id: source.id, session: saved.sessions[0].name, type: 'turn-ended' });
  await waitForHubEffect(async () => !(await hub.thread(source.id)).sessions[0].queue.length, 'replacement after obsolete auto-group work');
  assert.deepEqual(submitted, ['user follow-up']);
  assert.deepEqual((await hub.thread(source.id)).sessions[0].queue, []);
});

test('save-idea does not feed auto-group back to the live project lead', async () => {
  const { hub, source, call } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  Object.assign(source.sessions[0], { ready: true, turn_ended: true, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { if (route.startsWith('/v1/projects?')) return { checked: { ok: true, path: project } }; submitted.push(body?.text); return {}; };
  const saved = await call('save-idea', { message: 'saved privately' }); assert.ok(saved.thread);
  await require('../app/project-lead.js').whenIdle(hub);
  assert.deepEqual(submitted, []);
  assert.equal((await hub.thread(source.id)).sessions[0].queue.some(x => x.auto_group), false);
});

test('auto-group handles a stub deleted after initial eligibility', async () => {
  const { hub } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  const snapshot = hub.threadSnapshot.bind(hub);
  hub.threadSnapshot = async id => { if (id === stub.id) throw Object.assign(new Error('gone'), { status: 404 }); return snapshot(id); };
  assert.deepEqual(await require('../app/project-lead.js').requestAutoGroup(hub, stub), { requested: false, reason: 'not-eligible' });
});

test('failed restart removes auto-group entries and preserves other queued messages', async () => {
  const { hub, source } = await actionFixture();
  const threads = require('../app/threads.js'); const original = threads.restartLead;
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  const queue = [{ source: 'user', text: 'user' }, { source: 'app', text: 'other' }, { source: 'app', text: 'stale', auto_group: true }];
  source.sessions[0].live = false; source.sessions[0].queue = queue; source.queues[source.sessions[0].name] = queue; await hub.save(source);
  threads.restartLead = async () => { throw new Error('start failed'); };
  try {
    const result = await require('../app/project-lead.js').requestAutoGroup(hub, stub);
    assert.equal(result.requested, false); assert.equal(result.reason, 'start-failed');
    assert.deepEqual((await hub.thread(source.id)).sessions[0].queue.map(item => item.text), ['user', 'other']);
  } finally { threads.restartLead = original; }
});

test('ordinary restart drops a failed waiting auto-group entry and carries other messages', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  const queue = [{ source: 'app', auto_group: true, text: 'stale auto' }, { source: 'user', text: 'waiting user' }, { source: 'app', text: 'other app' }];
  await edit(c, id, record => {
    const lead = { name: `wc-${id}-lead`, role: 'lead', live: false, status: 'ended', queue };
    record.sessions.push(lead); record.queues[lead.name] = queue;
  });
  const hub = new Hub({ stateDir: c.state });
  const lead = await require('../app/threads.js').restartLead(hub, id);
  const saved = await hub.thread(id);
  assert.deepEqual(saved.sessions.at(-1).queue.filter(item => item.source !== 'context').map(item => item.text), ['waiting user', 'other app']);
  assert.equal(saved.sessions.at(-1).name, lead.name);
  assert.deepEqual(saved.sessions[0].queue, []);
});

test('real auto-group lifecycle hides queued and transcript turns in all wake modes', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  await preferences(c, { project_leads: 'on' });
  const hub = new Hub({ stateDir: c.state });
  const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'saved idea' });
  const checkChat = async id => {
    const response = await api(c, `/threads/${id}/chat`);
    assert.equal(response.status, 200); assert.equal(response.body.queued, 0);
    assert.doesNotMatch(JSON.stringify(response.body.items), /Project lead restarted|I restarted|\[wc:from app\]|auto-group reply/);
  };
  const addTranscript = lead => {
    const machine = c.machine.sessions.get(lead.name);
    const prompt = machine.submits.find(text => text.startsWith('[wc:from app]'));
    assert.ok(prompt && prompt.includes(stub.id));
    machine.transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: prompt } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'auto-group reply' }] } },
    ].map(JSON.stringify).join('\n');
  };
  // First start delivers synchronously.
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'started');
  const id = (await projectStatus(c, stub.id)).body.thread;
  let saved = await hub.thread(id); let lead = saved.sessions.at(-1);
  await checkChat(id); addTranscript(lead); await checkChat(id);
  // A live, busy lead retains the prompt until its turn ends.
  await hub.withThread(id, async () => {
    const record = await hub.thread(id); const active = record.sessions.at(-1);
    active.turn_active = true; active.turn_ended = false; await hub.save(record);
  });
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'live');
  saved = await hub.thread(id); lead = saved.sessions.at(-1);
  assert.ok(lead.queue.some(item => item.source === 'app' && item.auto_group));
  await checkChat(id);
  c.machine.sessions.get(lead.name).submits = [];
  await event(c, id, lead.name, 'turn-ended');
  await waitForHubEffect(async () => c.machine.sessions.get(lead.name).submits?.length
    && !(await hub.thread(id)).sessions.at(-1).queue.length, 'queued auto-group work to settle');
  addTranscript(lead); await checkChat(id);
  // End the lead without a user decision; the silent wake has no divider.
  await hub.withThread(id, async () => {
    const record = await hub.thread(id); const ended = record.sessions.at(-1);
    assert.deepEqual(await sessions.stopManagedSession(hub, record, ended), { ok: true });
    assert.ok(c.machine.calls.some(call => call.method === 'DELETE' && call.path === `/v1/sessions/${encodeURIComponent(ended.name)}`));
    assert.equal(c.machine.sessions.get(ended.name).running, false);
    const persisted = (await hub.thread(id)).sessions.at(-1);
    assert.equal(persisted.status, 'stopped'); assert.equal(persisted.live, false); assert.ok(persisted.ended_at);
  });
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'restarted');
  saved = await hub.thread(id); lead = saved.sessions.at(-1);
  await checkChat(id); addTranscript(lead); await checkChat(id);
});

// ---- Recovery of queued user messages after a confirmed unexpected exit (S2) ----
const projectLead = require('../app/project-lead.js');
const until = async (check, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await check()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };

// A hub of its own over the fixture's state, as the session poll tests use. Its locks and
// recovery chains are the ones under test; `fail` makes the next starts throw this message.
function recoveryHub(c) {
  const hub = new Hub({ stateDir: c.state });
  hub.failStarts = null; hub.holdStart = null; hub.startAttempts = 0;
  const call = hub.call.bind(hub);
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'POST') {
      hub.startAttempts++;
      if (hub.failStarts) return Promise.reject(Object.assign(new Error(hub.failStarts), { status: 500 }));
      // A start for this thread stays open until the test opens the gate.
      if (hub.holdStart && rest[0]?.thread_id === hub.holdStart.thread) { hub.holdStart.reached = true; return hub.holdStart.gate.then(() => call(machine, route, method, ...rest)); }
    }
    return call(machine, route, method, ...rest);
  };
  return hub;
}
// The first send starts the lead and is delivered at once; the later ones wait in its queue.
async function leadWithQueue(c, id, texts = ['queued']) {
  for (const text of ['delivered', ...texts]) assert.equal((await sendMessage(c, id, text)).status, 202);
  const lead = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(lead.live, true);
  return lead;
}
const kill = (c, name) => { c.machine.sessions.get(name).running = false; };
const userTexts = (lead) => (lead.queue || []).filter((m) => m.source === 'user').map((m) => m.text);
async function settle(hub) { await hub.pollDead(); await projectLead.whenIdle(hub); }
async function fixture(t) {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  return { c, id, hub: recoveryHub(c) };
}

test('recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['one', 'two']);
  assert.equal(starts(c, id).length, 1);
  kill(c, first.name);
  await settle(hub);
  assert.equal(starts(c, id).length, 2);
  const record = await savedLead(c, id);
  const [old, replacement] = record.sessions.filter((s) => s.role === 'lead');
  assert.equal(old.live, false); assert.equal(old.status, 'ended'); assert.deepEqual(old.queue, []);
  assert.equal(replacement.live, true);
  assert.deepEqual(userTexts(replacement), ['one', 'two']);
  assert.ok(replacement.queue.filter((m) => m.source === 'user').every((m) => m.recovery_attempted === true));
  assert.equal(record.lead_start_error, undefined);
  await finishQueuedProjectLeadTurns(c, id, replacement.name, ['[wc:context restart]', 'one', 'two']);
  const submitted = c.machine.sessions.get(replacement.name).submits || [];
  assert.ok(submitted.indexOf('one') >= 0 && submitted.indexOf('two') > submitted.indexOf('one'), JSON.stringify(submitted));
});

test('recovery: failed successor recovery leaves an inherited permission queue on its live original', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['Queued on the original']);
  await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    const original = thread.sessions[0];
    Object.assign(original, {
      live: false, status: 'stopped', ended_at: new Date().toISOString(),
      permission_open: true, needs_open: true, needs_card: 'inherited',
    });
    thread.cards.push({
      id: 'inherited', kind: 'needs', reason: 'permission_prompt',
      system: true, session: original.name, answered: false,
    });
    thread.sessions.push({
      ...original, name: `${original.name}-2`, status: 'ended',
      permission_open: false, needs_open: false, queue: [],
    });
    await hub.save(thread);
  });

  assert.equal(c.machine.sessions.get(first.name).running, true);
  const outcome = await projectLead.recover(hub, id);
  assert.equal(outcome.started, false);
  assert.match(outcome.error, /cannot confirm .* stopped/);
  assert.equal(starts(c, id).length, 1);
  const thread = await hub.thread(id);
  assert.deepEqual(thread.sessions.map(userTexts), [['Queued on the original'], []]);
  assert.equal(thread.cards.find((card) => card.id === 'inherited').answered, false);

  kill(c, first.name);
  c.machine.startOk = false;
  const failedStart = await hub.withThread(id, async () => projectLead.message(hub, await hub.thread(id), 'Queued on the successor'));
  assert.match(failedStart.start_error, /start refused/);
  const afterFailure = await hub.thread(id);
  assert.deepEqual(userTexts(afterFailure.sessions[0]), ['Queued on the original']);
  assert.equal(afterFailure.cards.find((card) => card.id === 'inherited').answered, false);
  assert.equal(afterFailure.sessions[0].permission_open, true);
  assert.equal(afterFailure.sessions.at(-1).status, 'failed');

  c.machine.startOk = true;
  await hub.restartLead(id);
  const afterReplacement = await hub.thread(id);
  assert.deepEqual(afterReplacement.sessions[0].queue, []);
  assert.equal(afterReplacement.cards.find((card) => card.id === 'inherited').answered, true);
  assert.deepEqual(userTexts(afterReplacement.sessions.at(-1)), ['Queued on the original', 'Queued on the successor']);
});

test('recovery: an outage, an intentional stop, the switch, auto-group alone and no user text are not eligible', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  // Unconfirmed: the first listing says gone, the confirming one fails or shows it running.
  const real = hub.call;
  let listings = 0;
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'GET') { listings++; if (listings === 1) return Promise.resolve([{ name: lead.name, running: false }]); return Promise.reject(new Error('machine unreachable')); }
    return real(machine, route, method, ...rest);
  };
  await settle(hub);
  assert.equal((await savedLead(c, id)).sessions.at(-1).live, true);
  listings = 0;
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'GET') { listings++; return Promise.resolve([{ name: lead.name, running: listings > 1 }]); }
    return real(machine, route, method, ...rest);
  };
  await settle(hub);
  assert.equal((await savedLead(c, id)).sessions.at(-1).live, true);
  hub.call = real;
  assert.equal(starts(c, id).length, 1);
  // Intentional stop: recorded stopped, never "ended".
  await hub.withThread(id, async () => { await projectLead.stop(hub, await hub.thread(id)); });
  assert.equal((await savedLead(c, id)).sessions.at(-1).status, 'stopped');
  assert.equal((await projectLead.recover(hub, id)).started, false);
  await settle(hub);
  assert.equal(starts(c, id).length, 1);
  // Seeded ended leads: each case differs in exactly one thing from the eligible state.
  const ended = (queue) => edit(c, id, (record) => {
    record.stop_pending = undefined;
    for (const earlier of record.sessions) earlier.queue = [];
    record.sessions.push({ name: `wc-${id}-lead-9`, role: 'lead', live: false, status: 'ended', queue });
  });
  const user = { id: 'u1', text: 'typed', source: 'user', at: new Date().toISOString() };
  await ended([{ id: 'a1', text: 'wake', source: 'app', auto_group: true, at: user.at }]);
  assert.equal((await projectLead.recover(hub, id)).reason, 'no-new-user-message');
  await edit(c, id, (record) => { record.sessions.at(-1).queue = [{ id: 'c1', text: 'ctx', source: 'context', at: user.at }, { id: 'k1', text: 'card', source: 'card', at: user.at }]; });
  assert.equal((await projectLead.recover(hub, id)).reason, 'no-new-user-message');
  await edit(c, id, (record) => { record.sessions.at(-1).queue = [user]; });
  assert.equal((await preferences(c, { project_leads: 'off' })).status, 200);
  assert.equal((await projectLead.recover(hub, id)).reason, 'not-eligible');
  assert.equal(starts(c, id).length, 1);
  assert.equal((await savedLead(c, id)).sessions.at(-1).queue[0].recovery_attempted, undefined);
  // The same record is eligible once the switch is back on: the fixture itself is sound.
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  assert.equal((await projectLead.recover(hub, id)).started, true);
  assert.equal(starts(c, id).length, 2);
});

test('recovery: an overlapping normal start wins, and a slot-waiting lead is pending, not dead', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  kill(c, lead.name);
  await hub.withThread(id, async () => {
    // The poll's confirmed exit and a user send both want this thread; the send holds the lock.
    await hub.call('hub', '/v1/sessions', 'GET');
    await edit(c, id, (record) => { const s = record.sessions.at(-1); s.live = false; s.status = 'ended'; });
    projectLead.scheduleRecovery(hub, id);
    const sent = await projectLead.message(hub, await hub.thread(id), 'during');
    assert.equal(sent.queued, true); assert.equal(sent.start_error, undefined);
  });
  await projectLead.whenIdle(hub);
  assert.equal(starts(c, id).length, 2);
  const record = await savedLead(c, id);
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['queued', 'during']);
  // A lead waiting for a slot: live, status waiting, nothing started.
  await edit(c, id, (r) => { const s = r.sessions.at(-1); s.live = true; s.status = 'waiting'; });
  assert.equal((await projectLead.recover(hub, id)).reason, 'not-eligible');
  assert.equal(starts(c, id).length, 2);
});

test('recovery: a failed automatic start keeps the queue and a repeat poll does not retry it', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  kill(c, lead.name); c.machine.startOk = false;
  await settle(hub);
  const attempts = starts(c, id).length;
  assert.equal(attempts, 2);
  let record = await savedLead(c, id);
  assert.match(record.lead_start_error.message, /start refused|machine/i);
  const latest = record.sessions.filter((s) => s.role === 'lead').at(-1);
  assert.equal(latest.live, false);
  assert.deepEqual(userTexts(latest), ['queued']);
  assert.equal(latest.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(record.sessions.filter((s) => s.role === 'lead' && (s.queue || []).length).length, 1);
  await settle(hub); await settle(hub);
  assert.equal(starts(c, id).length, attempts);
  assert.equal((await projectLead.recover(hub, id)).started, false);
  // The queue is still there for Restart, which works.
  c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  assert.deepEqual(userTexts((await savedLead(c, id)).sessions.at(-1)), ['queued']);
});

test('auto-group restart clears a published recovery error before a later exit', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['queued']);
  kill(c, first.name); hub.failStarts = 'recovery failed';
  await settle(hub);
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'recovery failed');
  hub.failStarts = null;
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'A saved idea' });
  assert.deepEqual(await projectLead.requestAutoGroup(hub, stub), { requested: true, mode: 'restarted' });
  const replacement = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(replacement.live, true);
  assert.equal((await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error, undefined);
  kill(c, replacement.name); await settle(hub);
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread;
  assert.equal(shown.sessions.at(-1).status, 'ended');
  assert.equal(shown.lead_start_error, undefined);
});

test('recovery: a replacement that dies with only attempted entries starts nothing; a later fresh message qualifies', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['queued']);
  kill(c, first.name); await settle(hub);
  assert.equal(starts(c, id).length, 2);
  const replacement = (await savedLead(c, id)).sessions.at(-1);
  kill(c, replacement.name); await settle(hub);
  assert.equal(starts(c, id).length, 2);
  let record = await savedLead(c, id);
  assert.equal(record.sessions.at(-1).status, 'ended');
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['queued']);
  assert.equal(record.lead_start_error, undefined);
  // Restart by hand; the carried entry keeps its attempted mark.
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  const third = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(third.queue.find((m) => m.text === 'queued').recovery_attempted, true);
  assert.equal((await sendMessage(c, id, 'later')).status, 202);
  assert.equal(starts(c, id).length, 3);
  kill(c, third.name); await settle(hub);
  assert.equal(starts(c, id).length, 4);
  const fourth = (await savedLead(c, id)).sessions.at(-1);
  assert.deepEqual(userTexts(fourth), ['queued', 'later']);
  assert.ok(fourth.queue.every((m) => m.source !== 'user' || m.recovery_attempted === true));
});

test('recovery: the latest start error is persisted, replaced by a later failure and cleared by a start', async (t) => {
  const { c, id, hub } = await fixture(t);
  // An ordinary failed send publishes nothing by itself.
  c.machine.startOk = false;
  const first = await sendMessage(c, id, 'plain');
  assert.equal(first.status, 202); assert.match(first.body.start_error, /\S/);
  assert.equal((await savedLead(c, id)).lead_start_error, undefined);
  c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  const lead = (await savedLead(c, id)).sessions.at(-1);
  await hub.withThread(id, async () => { await hub.enqueue(await hub.thread(id), lead.name, 'waiting', 'user', false, { deliver: false }); });
  kill(c, lead.name);
  hub.failStarts = 'first recovery failure';
  await settle(hub);
  let record = await savedLead(c, id);
  assert.equal(record.lead_start_error.message, 'first recovery failure');
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread;
  assert.equal(shown.lead_start_error.message, 'first recovery failure');
  // A later message whose start fails replaces it with the latest error.
  c.machine.startOk = false;
  assert.equal((await sendMessage(c, id, 'again')).status, 202);
  record = await savedLead(c, id);
  assert.match(record.lead_start_error.message, /start refused|machine/i);
  assert.notEqual(record.lead_start_error.message, 'first recovery failure');
  // A manual Restart that fails does the same through the hub.
  hub.failStarts = 'manual failure';
  await assert.rejects(() => hub.restartLead(id), /manual failure/);
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'manual failure');
  assert.ok((await savedLead(c, id)).lead_start_error.at);
  // Every queued message is still on the latest lead, and a successful start clears the error.
  hub.failStarts = null; c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['plain', 'waiting', 'again']);
});

// ---- Gaps found in review: poll independence, waiting starts, which error the pages show ----
const pauseAccounts = (hub, paused) => settings.update(hub, (value) => { value.lead_order = ['gpt', 'any']; value.accounts.forEach((account) => { account.paused = paused; }); });
const leadsOf = (record) => record.sessions.filter((item) => item.role === 'lead');
const stamp = '2026-01-01T00:00:00.000Z';

test('recovery: a held recovery start does not hold up the next poll sweep for another project', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await seed(c); const other = await seed(c, { project: '/another/project' });
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  const a = (await create(c)).body.thread; const b = (await create(c, 'hub', other.project)).body.thread;
  const leadA = await leadWithQueue(c, a, ['queued']);
  const leadB = await leadWithQueue(c, b, []);
  const hub = recoveryHub(c);
  let open; hub.holdStart = { thread: a, reached: false, gate: new Promise((resolve) => { open = resolve; }) };
  try {
    kill(c, leadA.name);
    await sessions.pollDead(hub); // sweep 1: A's exit is confirmed and its recovery starts detached
    assert.equal(await until(() => hub.holdStart.reached), true, 'the recovery start never reached the machine');
    assert.equal(hub._recoveries.has(a), true);
    kill(c, leadB.name);
    // Sweep 2 must finish while A's start is still open; a deadline fails it instead of hanging.
    const sweep = sessions.pollDead(hub);
    const outcome = await Promise.race([sweep.then(() => 'done'), new Promise((resolve) => setTimeout(() => resolve('blocked'), 3000))]);
    assert.equal(outcome, 'done', 'the sweep waited for the thread whose start is in flight');
    const ended = leadsOf(await savedLead(c, b)).at(-1);
    assert.equal(ended.live, false); assert.equal(ended.status, 'ended');
    assert.equal(hub._recoveries.has(a), true);
    assert.equal(leadsOf(await savedLead(c, a)).length, 2);
  } finally { open(); await projectLead.whenIdle(hub); }
  // Once A's start settles, its replacement is live with the queue.
  assert.equal(leadsOf(await savedLead(c, a)).at(-1).live, true);
  assert.deepEqual(userTexts(leadsOf(await savedLead(c, a)).at(-1)), ['queued']);
});

test('recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  assert.equal(starts(c, id).length, 1);
  let record = await savedLead(c, id);
  let waiting = leadsOf(record).at(-1);
  assert.equal(waiting.live, true); assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.recovery_start, true);
  assert.deepEqual(userTexts(waiting), ['queued']);
  assert.equal(waiting.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(record.lead_start_error, undefined);
  // Waiting is pending: nothing is published, and a second poll starts nothing.
  await settle(hub);
  assert.equal(leadsOf(await savedLead(c, id)).length, 2);
  // The slot opens, the machine refuses: the failure is published and the attempt is spent.
  await pauseAccounts(hub, false);
  hub.failStarts = 'slot start failed';
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  assert.equal(hub.startAttempts, before + 1);
  record = await savedLead(c, id);
  waiting = leadsOf(record).at(-1);
  assert.equal(record.lead_start_error.message, 'slot start failed');
  assert.equal(waiting.live, false); assert.equal(waiting.status, 'failed');
  assert.equal(waiting.recovery_start, undefined); assert.equal(waiting.pending_start, undefined);
  assert.deepEqual(userTexts(waiting), ['queued']);
  assert.equal(waiting.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(leadsOf(record).filter((item) => (item.queue || []).length).length, 1);
  // Neither the retry sweep nor the poll tries the same attempt again.
  await sessions.retryWaiting(hub); await settle(hub); await settle(hub);
  assert.equal(hub.startAttempts, before + 1);
  assert.equal(leadsOf(await savedLead(c, id)).length, 2);
  // Restart still works and clears the error once it really starts.
  hub.failStarts = null;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(leadsOf(record).at(-1)), ['queued']);
});

test('recovery: a waiting start that finally succeeds clears the error a failed start published earlier', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { record.lead_start_error = { message: 'earlier failure', at: stamp }; });
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  let record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting');
  assert.equal(record.lead_start_error.message, 'earlier failure');
  // A user send while it waits is queued on the waiting lead (the route's path for any live lead);
  // it neither clears the error nor starts a second lead, and a manual Restart is refused.
  await hub.withThread(id, async () => { const thread = await hub.thread(id); await hub.enqueue(thread, leadsOf(thread).at(-1).name, 'during', 'user', false, { deliver: false }); });
  await assert.rejects(() => hub.restartLead(id), /still live/);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error.message, 'earlier failure');
  assert.equal(leadsOf(record).length, 2);
  assert.equal(starts(c, id).length, 1);
  // Still no slot: the retry leaves the lead waiting and the error where it was.
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting'); assert.equal(record.lead_start_error.message, 'earlier failure');
  // A slot opens and the start works: now the error is cleared and the intent is gone.
  await pauseAccounts(hub, false);
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  const started = leadsOf(record).at(-1);
  assert.equal(started.live, true); assert.notEqual(started.status, 'waiting');
  assert.equal(started.recovery_start, undefined);
  assert.equal(record.lead_start_error, undefined);
  assert.equal(starts(c, id).length, 2);
  assert.deepEqual(userTexts(started), ['queued', 'during']);
});

test('recovery: a manual restart or a send that only waits for a slot keeps the published error', async (t) => {
  const { c, id, hub } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; record.lead_start_error = { message: 'earlier failure', at: stamp }; });
  await pauseAccounts(hub, true);
  assert.equal((await hub.restartLead(id)).status, 'waiting');
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'earlier failure');
  // The waiting lead ends without starting (stopped by hand); a send then waits for a slot too.
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; delete last.pending_start; });
  await hub.withThread(id, async () => { assert.equal((await projectLead.message(hub, await hub.thread(id), 'sent')).start_error, undefined); });
  const record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting');
  assert.equal(record.lead_start_error.message, 'earlier failure');
  assert.equal(starts(c, id).length, 1);
  // Once a start really works, the next successful restart path clears it.
  await pauseAccounts(hub, false);
  await sessions.retryWaiting(hub);
  assert.equal((await savedLead(c, id)).lead_start_error, undefined);
});

test('recovery: an ordinary waiting start that fails publishes nothing new', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; });
  await pauseAccounts(hub, true);
  await hub.withThread(id, async () => { assert.equal((await projectLead.message(hub, await hub.thread(id), 'plain')).queued, true); });
  let record = await savedLead(c, id);
  const waiting = leadsOf(record).at(-1);
  assert.equal(waiting.status, 'waiting'); assert.equal(waiting.recovery_start, undefined);
  await pauseAccounts(hub, false);
  hub.failStarts = 'ordinary failure';
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'failed');
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(leadsOf(record).at(-1)), ['queued', 'plain']);
  assert.ok(lead.name);
});

test('recovery: an ordinary waiting start survives a transient admission failure and retries its queue', async (t) => {
  const { c, id, hub } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; });
  await pauseAccounts(hub, true);
  await hub.withThread(id, async () => { await projectLead.message(hub, await hub.thread(id), 'plain'); });
  const initial = leadsOf(await savedLead(c, id)).at(-1);
  assert.equal(initial.status, 'waiting'); assert.equal(initial.recovery_start, undefined);
  const pending = structuredClone(initial.pending_start);
  const key = settings.projectKey(await settings.canonicalMachine(hub, 'hub'), project);
  hub.removingProjects = new Set([key]);
  await pauseAccounts(hub, false);
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  let record = await savedLead(c, id);
  let waiting = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before);
  assert.equal(waiting.live, true); assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.pending_start, pending);
  assert.deepEqual(userTexts(waiting), ['queued', 'plain']);
  assert.equal(record.lead_start_error, undefined);
  hub.removingProjects.clear();
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  waiting = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before + 1);
  assert.equal(waiting.name, initial.name); assert.equal(waiting.live, true);
  assert.notEqual(waiting.status, 'waiting');
  assert.deepEqual(userTexts(waiting), ['queued', 'plain']);
});

test('recovery: an automatic waiting start refused at admission ends once and publishes the error', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  const initial = leadsOf(await savedLead(c, id)).at(-1);
  assert.equal(initial.status, 'waiting'); assert.equal(initial.recovery_start, true);
  const key = settings.projectKey(await settings.canonicalMachine(hub, 'hub'), project);
  hub.removingProjects = new Set([key]);
  await pauseAccounts(hub, false);
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  let record = await savedLead(c, id);
  const failed = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before);
  assert.equal(failed.live, false); assert.equal(failed.status, 'failed');
  assert.equal(failed.pending_start, undefined); assert.equal(failed.recovery_start, undefined);
  assert.deepEqual(userTexts(failed), ['queued']);
  assert.match(record.lead_start_error.message, /project is being removed/i);
  hub.removingProjects.clear();
  await sessions.retryWaiting(hub); await settle(hub);
  record = await savedLead(c, id);
  assert.equal(hub.startAttempts, before);
  assert.equal(leadsOf(record).length, 2);
});

test('recovery: the thread page data carries the latest published error over an older failed restart', async (t) => {
  const { c, id } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { record.lead_start_error = { message: 'first published', at: stamp }; });
  assert.equal((await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error.message, 'first published');
  await edit(c, id, (record) => { record.lead_start_error = { message: 'second published', at: '2026-01-01T00:00:05.000Z' }; });
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error;
  assert.equal(shown.message, 'second published');
  assert.equal(shown.at, '2026-01-01T00:00:05.000Z');
});

test('sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices', async (t) => {
  const { c, id, hub } = await fixture(t);
  const balancer = require('../app/balancer.js');
  const settings = require('../app/settings.js');
  const machines = await hub.machines();
  const machineKey = Object.keys(machines)[0];
  await settings.update(hub, s => { s.assistant = 'on'; });
  await edit(c, id, (record) => {
    for (const s of record.sessions) { s.live = false; s.status = 'stopped'; }
    record.cards.push({ id: 'old-pl-need', kind: 'needs', title: 'Old PL need', answered: false });
  });
  t.mock.method(balancer, 'choose', async () => ({
    wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
    signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
  }));
  await hub.restartLead(id);
  const stored = await savedLead(c, id);
  assert.equal(stored.cards.find(x => x.id === 'old-pl-need').retracted_at, undefined);
  const req = stored.sessions.at(-1).sign_in_request;
  assert.ok(req?.card_id);
  const newCard = stored.cards.find(x => x.id === req.card_id);
  assert.equal(newCard.retracted_at, undefined);
  assert.equal(newCard.answered, false);
  assert.equal((stored._assistant_notices || []).length, 0);
});

test('protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid', async (t) => {
  const { c, id, hub } = await fixture(t);
  const projectDelegation = require('../app/project-delegation.js');
  const followDelivery = require('../app/project-follow-delivery.js');
  const src = await seed(c, { title: 'Delegated target' });
  await projectDelegation.delegate(hub, id, src.id, { target_finish: 'pr_built' });
  await hub.withThread(id, async () => {
    const doc = await hub.thread(id);
    doc._project_follow_pending[`${src.id}:1:f1`] = {
      key: `${src.id}:1:f1`,
      source_thread_id: src.id,
      generation: 1,
      fact_id: 'f1',
      seq: 1,
      category: 'decision',
      at: new Date().toISOString(),
      label: 'Decision',
      delegation_only: true,
      delegation_id: doc._project_delegations[src.id].delegation_id,
      status: 'pending',
      retry_count: 0,
    };
    require('../app/project-follow.js').authorizeFollowWrite(doc);
    await hub.save(doc);
  });

  assert.equal((await savedLead(c, id))._project_follow_pending[`${src.id}:1:f1`].status, 'pending');

  let startProto = 2;
  const origCall = hub.call.bind(hub);
  hub.call = async (machine, route, method, body) => {
    const out = await origCall(machine, route, method, body);
    if (route === '/v1/status') return { ...out, follow_update_protocol: 2 };
    if (route === '/v1/sessions' && method === 'POST' && out) {
      const next = { ...out };
      if (startProto === undefined) delete next.follow_update_protocol;
      else next.follow_update_protocol = startProto;
      return next;
    }
    return out;
  };

  // 1. Real normal start path with follow_update_protocol: 2
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start v2');
  });
  let saved = await savedLead(c, id);
  let lead = leadsOf(saved).at(-1);
  assert.equal(lead.follow_update_protocol, 2);
  assert.equal(await followDelivery.deliveryStatus(hub, saved), null);
  // The rest checks only what each start records; with no update waiting, nothing else writes this thread.
  await projectDelegation.stopFromUi(hub, id, src.id);
  assert.deepEqual(Object.values((await savedLead(c, id))._project_follow_pending || {}).filter((e) => e.status === 'pending'), []);

  // 2. Real normal start path with follow_update_protocol: 1
  kill(c, lead.name);
  await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'ended'; });
  startProto = 1;
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start v1');
  });
  saved = await savedLead(c, id);
  lead = leadsOf(saved).at(-1);
  assert.equal(lead.follow_update_protocol, 1);

  // 3. Real normal start path with no follow_update_protocol
  kill(c, lead.name);
  await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'ended'; });
  startProto = undefined;
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start none');
  });
  saved = await savedLead(c, id);
  lead = leadsOf(saved).at(-1);
  assert.equal(Object.hasOwn(lead, 'follow_update_protocol'), false);

  // 4. Real pending/waiting start path (adoptUnanswered via retryWaiting) with 2, 1, and none (even when record had one)
  for (const [proto, expected] of [[2, 2], [1, 1], [undefined, undefined]]) {
    kill(c, leadsOf(await savedLead(c, id)).at(-1).name);
    await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'stopped'; });
    await pauseAccounts(hub, true);
    await hub.withThread(id, async () => {
      await projectLead.message(hub, await hub.thread(id), `Wait ${String(proto)}`);
    });
    if (proto === undefined) {
      await edit(c, id, (r) => { leadsOf(r).at(-1).follow_update_protocol = 2; });
    }
    startProto = proto;
    await pauseAccounts(hub, false);
    await sessions.retryWaiting(hub);
    const afterWait = await savedLead(c, id);
    const adopted = leadsOf(afterWait).at(-1);
    assert.notEqual(adopted.status, 'waiting');
    if (expected === undefined) {
      assert.equal(Object.hasOwn(adopted, 'follow_update_protocol'), false);
    } else {
      assert.equal(adopted.follow_update_protocol, expected);
    }
    if (expected === 2) {
      assert.equal(await followDelivery.deliveryStatus(hub, afterWait), null);
    }
  }
});

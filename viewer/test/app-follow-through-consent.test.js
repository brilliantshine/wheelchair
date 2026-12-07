'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const consent = require('../app/follow-through-consent.js');
const followThrough = require('../app/follow-through.js');
const { validate } = require('../app/card.js');
const { api, card: postCard, close, event, setup, thread: makeThread } = require('./helpers/app.js');

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const PR = 'https://github.com/o/r/pull/1';
const OPTIONS = [{ id: 'fix', label: 'Fix it', consequence: 'Changes the code' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
const question = (record, extra = {}, actions = { fix: 'fix', leave: 'none' }, options = OPTIONS) => ({
  kind: 'question', fits: 'The report', question: 'Fix it?', options, leaning: options[0].id, why: 'Small',
  consent: { record, actions, ...extra },
});

const record = (id, extra = {}) => ({ id, kind: 'chat', lead: 'lead', state: 'confirmed', proof: `proof-${id}`, text: `request ${id}`, input_id: `n-${id}`, at: '2026-01-02T00:00:00.000Z', budget: 1, waits: [], ...extra });

async function fixture(records, { cards = [] } = {}) {
  const dir = await makeTemp('follow-consent-');
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin);
  const view = path.join(dir, 'view.json');
  const pr = (state, head = OLD) => fs.writeFile(view, JSON.stringify({ state, headRefOid: head }));
  await pr('OPEN');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\ncat '${view}'\n`, { mode: 0o755 });
  const old = process.env.PATH;
  process.env.PATH = `${bin}:${old}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' });
  await hub.state.init();
  const lead = (name, live) => ({ name, role: 'lead', live, ready: true, status: live ? 'ready' : 'ended', turn_ended: false, queue: [] });
  await hub.save({
    id: 'one', project: '/repo', machine: 'hub', pinned: {}, queues: {}, sent: [], archived: false,
    sessions: [lead('old', false), lead('lead', true)],
    cards: [{ id: 'done-1', kind: 'done', title: 'Done', pr_url: PR, head: OLD, at: '2026-01-01T00:00:00Z', answered: false }, ...cards],
    follow_through: records,
  });
  const read = () => hub.thread('one');
  const post = (value, session = 'lead') => hub.acceptCard({ thread_id: 'one', session, ...value });
  const records_ = async () => Object.fromEntries((await read()).follow_through.map((item) => [item.id, item]));
  const press = (cardId, action, value) => hub.press('one', cardId, { action, value });
  const add = async (item) => { const thread = await read(); const copy = structuredClone(thread); copy.follow_through.push(item); await hub.save(copy); };
  // The record the core makes for the notification a press queued.
  const notified = async (id) => {
    const message = (await read()).sessions[1].queue.at(-1);
    await add(record(id, { kind: 'card', card_id: message.follow.card_id, choice: message.follow.choice, input_id: message.id }));
  };
  return { hub, read, post, press, pr, add, notified, records: records_, restore: () => { process.env.PATH = old; } };
}

async function run(records, body, options) {
  const f = await fixture(records, options);
  try { await body(f); } finally { f.restore(); }
}

test('a pressed choice saves with its notification and moves the effort off the request', () => run([record('r1')], async (f) => {
  const card = await f.post(question('r1'));
  await f.press(card.id, 'picked', 'Fix it');
  const thread = await f.read();
  const outcome = (await f.records()).r1.offers[card.id].outcome;
  assert.equal(outcome.action, 'fix');
  assert.equal(outcome.notification, thread.sessions[1].queue.at(-1).id);
  assert.equal((await f.records()).r1.outcome, 'superseded');
  await f.notified('r2');
  await f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'fix' });
  assert.equal((await f.records()).r2.workflow.action, 'fix');
  // Another input naming the same card is not the notification that carried the decision.
  await f.add(record('r3', { card_id: card.id }));
  assert.equal(consent.consentOf(await f.read(), (await f.records()).r3), null);
}));

test('a typed go-ahead that wins authorizes once and a repeat does not revoke it', () => run([record('r1')], async (f) => {
  const card = await f.post(question('r1'));
  await f.add(record('r2'));
  const resolve = { kind: 'resolve', card: card.id, note: 'yes please', record: 'r2', choice: 'fix' };
  await f.post(resolve);
  await assert.rejects(f.press(card.id, 'picked', 'Leave it'), /already answered/);
  await assert.rejects(f.post(resolve), /already answered that card/);
  assert.equal((await f.records()).r2.consent.action, 'fix');
  assert.equal((await f.records()).r1.outcome, 'superseded');
}));

test('a question typed in the card box authorizes nothing; a clear yes does', () => run([record('r1'), record('r4')], async (f) => {
  const first = await f.post(question('r1'));
  await f.press(first.id, 'answered', 'What would it change?');
  await f.notified('r2');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'fix' }), /classify the card answer/);
  await f.post({ kind: 'disposition', id: 'r2', outcome: 'working', consent: 'none' });
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'fix' }), /allows no change/);
  const second = await f.post(question('r2'));
  await f.press(second.id, 'answered', 'Yes, go ahead and fix it');
  await f.notified('r3');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r3', outcome: 'working', consent: 'follow-up' }), /not offered/);
  await f.post({ kind: 'disposition', id: 'r3', outcome: 'working', consent: 'fix', action: 'fix' });
  assert.equal((await f.records()).r3.workflow.action, 'fix');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r4', outcome: 'stopped', consent: 'fix' }), /only a card-box answer/);
}));

test('a pull request that merged since the offer needs a new decision', () => run([record('r1'), record('r3')], async (f) => {
  const card = await f.post(question('r1'));
  await f.press(card.id, 'picked', 'Fix it');
  await f.notified('r2');
  await f.pr('MERGED');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'fix' }), /merged.*ask the user again/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'follow-up' }), /allows fix, not follow-up/);
  await assert.rejects(f.post(question('r3')), /merged/);
}));

test('an earlier Done and pull request are only the starting state of a fix', () => run([record('r1')], async (f) => {
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: OLD }), /done needs a card/);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' });
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done' }), /no evidence/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'done-1' }), /no evidence/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: OLD }), /before this decision/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: NEW }), /no evidence/);
  await f.pr('OPEN', NEW);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: NEW });
  assert.equal((await f.records()).r1.outcome, 'done');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'working' }), /already done/);
}));

test('a follow-up already created is found rather than created again', () => run([record('r1')], async (f) => {
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'follow-up' });
  const thread = structuredClone(await f.read());
  thread.cards.push({ id: 'stub-1', kind: 'stub', title: 'Follow-up', answered: false });
  await f.hub.save(thread);
  const view = consent.restartState(await f.read()).follow_through;
  assert.deepEqual(view.unfinished[0].workflow.already_there, ['stub-1']);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'follow-up' }), /already done.*stub-1/);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'stub-1' });
  assert.deepEqual((await f.records()).r1.evidence, { card: 'stub-1' });
}));

test('plan entry needs a mode question from after the decision', () => run([record('r1')], async (f) => {
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'plan' });
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'q-old' }), /no evidence/);
  const mode = await f.post({ kind: 'question', fits: 'Plan', question: 'Which mode?', options: OPTIONS, leaning: 'fix', why: 'Fits' });
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: mode.id });
  assert.equal((await f.records()).r1.outcome, 'done');
}, { cards: [{ id: 'q-old', kind: 'question', question: 'Earlier', options: OPTIONS, answered: true }] }));

test('withdrawing the linked card releases the wait and authorizes nothing', () => run([record('r1', { ended_at: '2026-01-02T00:00:01.000Z' })], async (f) => {
  const card = await f.post(question('r1'));
  // A queued retract can arrive after the lead's turn ended: the released request is looked at again.
  const idle = structuredClone(await f.read());
  idle.sessions[1].turn_ended = true;
  delete idle.sessions[1].follow_check_at;
  await f.hub.save(idle);
  await f.post({ kind: 'retract', card: card.id, note: 'Moot' });
  const thread = await f.read();
  assert.ok(thread.sessions[1].follow_check_at);
  const request = thread.follow_through[0];
  assert.equal(followThrough.waitActive(thread, request.waits[0]), false);
  assert.equal(request.state, 'confirmed');
  assert.equal(request.offers[card.id].outcome, null);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' }), /asked the user first/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'waiting', card: card.id }), /open card/);
}));

test('consent fields must offer an action and a way to decline', () => {
  const check = (value) => validate('question', value, 'lead').ok;
  assert.equal(check(question('r1')), true);
  assert.equal(check(question('r1', {}, { fix: 'fix' })), false);
  assert.equal(check(question('r1', {}, { fix: 'fix', leave: 'plan' })), false);
  assert.equal(check(question('r1', {}, { fix: 'none', leave: 'none' })), false);
  assert.equal(validate('resolve', { kind: 'resolve', card: 'c', note: 'n', record: 'r' }, 'lead').ok, false);
  assert.equal(validate('disposition', { kind: 'disposition', id: 'r', outcome: 'answered', reply: 'x' }, 'lead').ok, true);
  assert.equal(validate('disposition', { kind: 'disposition', id: 'r', outcome: 'answered', reply: 'x' }, 'sub-lead').ok, false);
  assert.equal(validate('disposition', { kind: 'disposition', id: 'r', outcome: 'answered' }, 'lead').ok, false);
  assert.equal(validate('disposition', { kind: 'disposition', id: 'r', outcome: 'waiting', card: 'c', agent: 'a' }, 'lead').ok, false);
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  assert.fail('timed out waiting for condition');
}

// A real hub server and follow-through core. The fake machine answers a submit with a bare
// success, as Antigravity does when its check cannot match the input to the transcript.
async function live(body) {
  const context = await setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: '1500', WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: context.state });
  const f = { context, hub };
  f.submits = (name) => context.machine.sessions.get(name)?.raw_submits || context.machine.sessions.get(name)?.submits || [];
  f.end = (name) => event(context, f.id, name, 'turn-ended');
  f.read = () => hub.thread(f.id);
  f.post = (name, value) => postCard(context, f.id, name, value);
  f.say = (text) => api(context, `/threads/${f.id}/messages`, { method: 'POST', body: { text } });
  // The submitted text with this marker, and the receipt its trailer carries.
  f.receipt = async (name, marker) => {
    const text = await until(() => f.submits(name).find((item) => item.includes(marker)));
    return { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] };
  };
  // Ends the lead's turns, as many as the queue needs, until the input has been submitted.
  f.deliver = async (name, marker) => {
    for (let i = 0; i < 4 && !f.submits(name).some((item) => item.includes(marker)); i++) {
      await f.end(name);
      await delay(50);
    }
    return f.receipt(name, marker);
  };
  try { await body(f); } finally { await close(context); }
}

test('C1: an unmatched delivery is activated by its own proof with its linked consent card', () => live(async (f) => {
  const made = await makeThread(f.context);
  f.id = made.id;
  const lead = made.sessions[0].name;
  await f.say('The total looks wrong');
  const receipt = await f.deliver(lead, 'The total looks wrong');
  assert.equal(followThrough.find(await f.read(), receipt.id).state, 'pending');
  assert.equal((await f.post(lead, question(receipt.id))).status, 409);
  assert.equal((await f.post(lead, question(receipt.id, { proof: 'f'.repeat(32) }))).status, 409);
  const posted = await f.post(lead, question(receipt.id, { proof: receipt.proof }));
  assert.equal(posted.status, 202);
  const thread = await f.read();
  const request = followThrough.find(thread, receipt.id);
  assert.equal(request.state, 'confirmed');
  assert.deepEqual(request.waits, [{ card_id: posted.body.id }]);
  assert.ok(!JSON.stringify(thread.cards).includes(receipt.proof));
  // The linked wait holds the one automatic attempt.
  await f.end(lead);
  await delay(2200);
  assert.equal(f.submits(lead).filter((item) => item.includes('[wc:context follow-through]')).length, 0);
}));

test('C2: Leave it pressed before a typed go-ahead resolves is what the lead must honor', () => live(async (f) => {
  const made = await makeThread(f.context);
  f.id = made.id;
  const lead = made.sessions[0].name;
  await f.say('The total looks wrong');
  const report = await f.deliver(lead, 'The total looks wrong');
  const asked = (await f.post(lead, question(report.id, { proof: report.proof }))).body.id;
  await f.say('yes fix it');
  const typed = await f.deliver(lead, 'yes fix it');
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${asked}/press`, { method: 'POST', body: { action: 'picked', value: 'Leave it' } })).status, 202);
  const refused = await f.post(lead, { kind: 'resolve', card: asked, note: 'yes', record: typed.id, proof: typed.proof, choice: 'fix' });
  assert.equal(refused.status, 422);
  assert.match(refused.body.detail, /picked "Leave it".*make no change/);
  const change = await f.post(lead, { kind: 'disposition', id: typed.id, outcome: 'working', action: 'fix' });
  assert.equal(change.status, 422);
  assert.match(change.body.detail, /allows no change/);
  const press = await f.deliver(lead, 'picked: Leave it');
  const thread = await f.read();
  assert.equal(followThrough.find(thread, press.id).kind, 'card');
  assert.equal(followThrough.find(thread, typed.id).workflow, undefined);
  assert.equal((await f.post(lead, { kind: 'disposition', id: press.id, proof: press.proof, outcome: 'working', action: 'fix' })).status, 422);
}));

test('C3: a settled saved idea is history, and a correction queued during restart goes first', () => live(async (f) => {
  await api(f.context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const stub = (await api(f.context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex', message: 'Build the idea', stub: true } })).body;
  f.id = stub.id;
  const lead = (await api(f.context, `/threads/${stub.id}/open`, { method: 'POST', body: {} })).body.sessions[0].name;
  const first = await f.deliver(lead, 'Build the idea');
  assert.equal((await f.post(lead, { kind: 'disposition', id: first.id, proof: first.proof, outcome: 'stopped' })).status, 202);
  await f.say('Also rename the page');
  const open = await f.deliver(lead, 'Also rename the page');
  assert.equal((await f.post(lead, { kind: 'disposition', id: open.id, proof: open.proof, outcome: 'working' })).status, 202);
  await f.say('And list the open items');
  const kept = await f.deliver(lead, 'And list the open items');
  assert.equal((await f.post(lead, { kind: 'disposition', id: kept.id, proof: kept.proof, outcome: 'working' })).status, 202);
  f.context.machine.sessions.get(lead).running = false;
  await f.hub.init();
  try {
    await f.hub.pollDead();
    const next = (await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} })).body.name;
    const context = await until(async () => f.submits(next)[0]
      || (await f.read()).sessions.find((item) => item.name === next).queue.find((item) => item.source === 'context')?.text);
    const state = JSON.parse(context.slice(context.indexOf('\n') + 1, context.lastIndexOf('}') + 1));
    assert.equal(state.stub_summary, undefined);
    assert.equal(state.stub_history, 'Build the idea');
    assert.deepEqual(state.follow_through.history.map((item) => item.id), [first.id]);
    assert.deepEqual(state.follow_through.unfinished.map((item) => [item.id, item.automatic_attempts_left]), [[open.id, 1], [kept.id, 1]]);
    assert.match(state.follow_through.note, /authorizes a change.*queued messages/);
    assert.ok(![first, open, kept].some((item) => context.includes(item.proof)));
    // The replacement holds the unfinished records from the start, before any turn of its own ends.
    assert.equal((await f.post(next, { kind: 'disposition', id: kept.id, outcome: 'working' })).status, 202);
    // The correction arrives after the context was built, before any continuation.
    await f.say('Stop, leave the page name');
    await f.deliver(next, 'Stop, leave the page name');
    const order = f.submits(next).map((item) => item.split('\n')[0]);
    assert.ok(order[0].startsWith('[wc:context restart]'), order.join(' | '));
    assert.equal(order[1], 'Stop, leave the page name');
    // The new lead honors it without a proof for the handed-over record.
    assert.equal((await f.post(next, { kind: 'disposition', id: open.id, outcome: 'stopped' })).status, 202);
    await f.end(next);
    // Only the request the correction left standing is resumed, and only after the correction.
    const resumed = await until(() => f.submits(next).filter((item) => item.startsWith('[wc:context follow-through]'))[0]);
    assert.ok(resumed.includes('And list the open items') && !resumed.includes('Also rename the page'), resumed);
    assert.equal(f.submits(next).indexOf(resumed), 2);
  } finally { await f.hub.close(); }
}));

test('an old lead continuation is not carried into the replacement queue', () => run([record('r1', { lead: 'old' })], async (f) => {
  const thread = structuredClone(await f.read());
  const dead = thread.sessions[0];
  dead.queue = [
    { id: 'again', text: 'continue', source: followThrough.SOURCE, follow_id: 'r1', submit_id: 's', at: '2026-01-01T00:00:00Z' },
    { id: 'correction', text: 'stop', source: 'user', at: '2026-01-01T00:00:01Z' },
  ];
  thread.queues.old = dead.queue;
  thread.follow_through[0].recovery_id = 'again';
  const target = thread.sessions[1];
  require('../app/threads.js').migrateEndedLeadQueues(f.hub, thread, target);
  assert.deepEqual(target.queue.slice(1).map((item) => item.id), ['correction']);
  assert.equal(thread.follow_through[0].budget, 0);
}));

test('a tracked but unconfirmed first message cannot become actionable restart context', () => {
  const thread = { follow_through: [record('r1', { kind: 'first', state: 'pending' })] };
  assert.deepEqual(consent.restartState(thread), { firstTracked: true });
});

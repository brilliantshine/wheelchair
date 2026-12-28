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

// Use an actual affirmative card notification for workflow evidence fixtures.
async function authorize(f, id, action) {
  const source = `source-${id}`;
  await f.add(record(source));
  const card = await f.post({ ...question(source, {}, { fix: action, leave: 'none' }), ...(action === 'follow-up' ? { follow_up: { option: 'fix', open: { title: 'Follow-up', summary: 'More', depends_on_parent: false } } } : {}) });
  // These tests cover decisions saved before offers carried a scope: store the offer as it was then.
  if (action === 'follow-up') {
    const old = structuredClone(await f.read());
    for (const item of old.follow_through) if (item.offers?.[card.id]) delete item.offers[card.id].scope;
    delete old.cards.find((item) => item.id === card.id).follow_up_scope;
    await f.hub.save(old);
  }
  await f.press(card.id, 'picked', 'Fix it');
  const thread = structuredClone(await f.read());
  const message = thread.sessions[1].queue.at(-1);
  Object.assign(thread.follow_through.find((item) => item.id === id), { kind: 'card', card_id: card.id, input_id: message.id });
  await f.hub.save(thread);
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

test('chat cannot resolve a consent card', () => run([record('r1')], async (f) => {
  const card = await f.post(question('r1'));
  await assert.rejects(f.post({ kind: 'resolve', card: card.id, note: 'yes', record: 'r2', proof: 'p', choice: 'fix' }));
  await assert.rejects(f.post({ kind: 'resolve', card: card.id, note: 'yes' }), /consent card/);
  assert.equal((await f.read()).cards.find((item) => item.id === card.id).answered, false);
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
  await authorize(f, 'r1', 'fix');
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: OLD }), /record outcome working/);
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

const mode = (extra = {}) => ({ kind: 'question', fits: 'Plan', question: 'Which mode?', options: OPTIONS, leaning: 'fix', why: 'Fits', ...extra });
const decision = (id) => ({ decision: { record: id, proof: `proof-${id}` } });
const stub = (id, extra = {}) => ({ id, kind: 'stub', title: 'Follow-up', summary: 'More', answered: false, ...extra });
const push = async (f, card) => { const thread = structuredClone(await f.read()); thread.cards.push(card); await f.hub.save(thread); };

test('an unrelated newer stub neither blocks the follow-up nor proves it', () => run([record('r1')], async (f) => {
  await authorize(f, 'r1', 'follow-up');
  const working = { kind: 'disposition', id: 'r1', outcome: 'working', action: 'follow-up' };
  await f.post(working);
  await push(f, stub('unrelated'));
  await f.post(working);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'unrelated' }), /no evidence/);
  const view = consent.restartState(await f.read()).follow_through.unfinished[0].workflow;
  assert.deepEqual([view.already_there, view.possibly_there], [[], ['unrelated']]);
  // The accepted card of this decision counts; its binding stays off the card.
  await push(f, stub('mine'));
  const thread = structuredClone(await f.read());
  consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'stub', ...decision('r1') })({ id: 'mine' });
  await f.hub.save(thread);
  await assert.rejects(f.post(working), /already done.*mine/);
  await assert.rejects(f.post({ kind: 'stub', title: 'Again', summary: 'More', depends_on_parent: false, ...decision('r1') }), /already done.*mine/);
  assert.equal((await f.read()).cards.filter((card) => card.kind === 'stub').length, 2);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'mine' });
  assert.deepEqual((await f.records()).r1.evidence, { card: 'mine' });
}));

test('plan entry needs the mode question posted for this exact decision', () => run([record('r1'), record('r2')], async (f) => {
  await authorize(f, 'r1', 'plan'); await authorize(f, 'r2', 'plan');
  const working = { kind: 'disposition', id: 'r1', outcome: 'working', action: 'plan' };
  await assert.rejects(f.post(mode(decision('r1'))), /post outcome working/);
  await f.post(working);
  await f.post({ ...working, id: 'r2' });
  const unrelated = await f.post(mode());
  const other = await f.post(mode(decision('r2')));
  for (const card of ['q-old', unrelated.id, other.id]) {
    await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card }), /no evidence/);
  }
  await f.post(working);
  await assert.rejects(f.post(mode({ decision: { record: 'r1', proof: 'proof-r2' } })), /send the proof/);
  const mine = await f.post(mode(decision('r1')));
  const stored = (await f.read()).cards.find((card) => card.id === mine.id);
  assert.equal(stored.decision, undefined);
  assert.ok(!JSON.stringify((await f.read()).cards).includes('proof-r1'));
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: mine.id });
  assert.equal((await f.records()).r1.outcome, 'done');
}, { cards: [{ id: 'q-old', kind: 'question', question: 'Earlier', options: OPTIONS, answered: true }] }));

test('R8 plan slug attribution distinguishes concurrent and sequential decisions', () => run([record('r1'), record('r2'), record('r3')], async (f) => {
  for (const id of ['r1', 'r2', 'r3']) await authorize(f, id, 'plan');
  const work = (id) => f.post({ kind: 'disposition', id, outcome: 'working', action: 'plan' });
  const done = (id, card) => f.post({ kind: 'disposition', id, outcome: 'done', ...(card ? { card } : {}) });
  await work('r1');
  await work('r2');
  let thread = structuredClone(await f.read());
  thread.slug = 'r2-only';
  await f.hub.save(thread);
  await assert.rejects(done('r1'), /decision-linked/);
  const card = await f.post(mode(decision('r2')));
  await done('r2', card.id);
  await assert.rejects(done('r1'), /decision-linked/);
  await assert.rejects(done('r1', card.id), /decision-linked|no evidence/);
  const otherCard = await f.post(mode(decision('r1')));
  await done('r1', otherCard.id);
  assert.deepEqual((await f.records()).r1.evidence, { card: otherCard.id });
  assert.equal((await f.records()).r1.workflow.plan_slug, undefined);
  thread = structuredClone(await f.read());
  delete thread.slug;
  await f.hub.save(thread);
  await work('r3');
  thread = structuredClone(await f.read());
  thread.slug = 'r2-only';
  await f.hub.save(thread);
  await assert.rejects(done('r3'), /decision-linked/);
}));

test('R8 lone newly visible plan slug is valid evidence', () => run([record('r1')], async (f) => {
  await authorize(f, 'r1', 'plan');
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'plan' });
  const thread = structuredClone(await f.read());
  thread.slug = 'new-plan';
  await f.hub.save(thread);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done' });
  assert.deepEqual((await f.records()).r1.evidence, { slug: 'new-plan' });
}));

test('a fix is not proved by a Done card posted for other work', () => run([record('r1')], async (f) => {
  await authorize(f, 'r1', 'fix');
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' });
  await push(f, { id: 'done-2', kind: 'done', title: 'Other', pr_url: PR, head: NEW, answered: false });
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'done-2' }), /no evidence/);
  const thread = structuredClone(await f.read());
  consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('r1') })({ id: 'done-2' });
  await f.hub.save(thread);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'done-2' });
  assert.equal((await f.records()).r1.outcome, 'done');
}));


test('shared starting PR heads require linked Done evidence and cannot settle both decisions', () => run([record('r1'), record('r2')], async (f) => {
  await authorize(f, 'r1', 'fix'); await authorize(f, 'r2', 'fix');
  for (const id of ['r1', 'r2']) await f.post({ kind: 'disposition', id, outcome: 'working', action: 'fix' });
  await f.pr('OPEN', NEW);
  for (const id of ['r1', 'r2']) await assert.rejects(f.post({ kind: 'disposition', id, outcome: 'done', head: NEW }), /decision-linked Done/);
  await push(f, { id: 'done-2', kind: 'done', head: NEW });
  let thread = structuredClone(await f.read());
  consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('r1') })({ id: 'done-2' });
  await f.hub.save(thread);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'done-2' });
  await push(f, { id: 'done-3', kind: 'done', head: NEW });
  thread = structuredClone(await f.read());
  consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('r2') })({ id: 'done-3' });
  await f.hub.save(thread);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'done', card: 'done-3' }), /already belongs/);
}));

test('a head claimed by a prior decision cannot be reused by a later fix', () => run([record('r1'), record('r2')], async (f) => {
  await authorize(f, 'r1', 'fix'); await authorize(f, 'r2', 'fix');
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' });
  await f.pr('OPEN', NEW);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', head: NEW });
  await f.pr('OPEN', OLD);
  await f.post({ kind: 'disposition', id: 'r2', outcome: 'working', action: 'fix' });
  await f.pr('OPEN', NEW);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r2', outcome: 'done', head: NEW }), /decision-linked Done/);
}));

test('R12 regular chat never starts or continues a workflow, regardless of association', () => run([
  ...['Could you fix it?', 'Please fix the total.', 'Please fix what you found.', 'Add avatar resizing on Android'].map((text, i) => record(`chat-${i}`, { text })),
  record('legacy', { workflow: { action: 'fix', start: { cards: 0, prs: [], slug: null }, cards: ['done-1'] } }),
], async (f) => {
  for (const id of ['chat-0', 'chat-1', 'chat-2', 'chat-3', 'legacy']) {
    for (const action of ['fix', 'plan', 'follow-up']) {
      await assert.rejects(f.post({ kind: 'disposition', id, outcome: 'working', action }), /cannot authorize/);
    }
  }
  await assert.rejects(f.post({ kind: 'disposition', id: 'legacy', outcome: 'done', card: 'done-1' }), /cannot authorize/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'chat-0', outcome: 'working', action: 'fix' }), /cannot authorize/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'chat-0', proof: 'wrong', outcome: 'working', action: 'fix' }), /cannot authorize/);
  const thread = structuredClone(await f.read());
  assert.throws(() => consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('legacy') }), /cannot authorize/);
  assert.deepEqual((await f.records()).legacy.workflow.cards, ['done-1']);
}));

test('R12 workflow entry and linked cards require affirmative consent provenance', () => run([
  record('first', { kind: 'first' }),
  record('ordinary', { kind: 'card', card_id: 'ordinary-card' }),
  record('legacy-card', { kind: 'card', card_id: 'ordinary-card', workflow: { action: 'fix', start: { cards: 0, prs: [], slug: null } } }),
], async (f) => {
  for (const id of ['first', 'ordinary', 'legacy-card']) {
    await assert.rejects(f.post({ kind: 'disposition', id, outcome: 'working', action: 'fix' }), /no affirmative consent/);
  }
  await assert.rejects(f.post({ kind: 'disposition', id: 'legacy-card', outcome: 'done', card: 'done-1' }), /no affirmative consent/);
  const thread = await f.read();
  assert.throws(() => consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('legacy-card') }), /no affirmative consent/);
}));

test('R12 old workflow with a different approved action cannot link or complete', () => run([record('r1')], async (f) => {
  await authorize(f, 'r1', 'plan');
  const thread = structuredClone(await f.read());
  thread.follow_through.find((item) => item.id === 'r1').workflow = { action: 'fix', start: { cards: 0, prs: [], slug: null }, cards: ['done-1'] };
  await f.hub.save(thread);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'done-1' }), /allows plan, not fix/);
  assert.throws(() => consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', ...decision('r1') }), /allows plan, not fix/);
}));

test('legacy chat consent cannot revive workflow after recovery', () => run([
  record('r1', { consent: { card: 'old-card', action: 'fix', via: 'chat' }, awaiting_recovery: true }),
], async (f) => {
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', proof: 'proof-r1', outcome: 'working', action: 'fix' }), /cannot authorize/);
  assert.equal((await f.records()).r1.workflow, undefined);
}));

test('a record handed to a replacement lead has no effect without a fresh receipt', () => run([record('r1', { kind: 'card', awaiting_recovery: true, proof: undefined })], async (f) => {
  const before = structuredClone(await f.read());
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' }), { status: 409, agent_reason: true });
  assert.deepEqual(await f.read(), before);
  await assert.rejects(f.post(question('r1')), { status: 409 });
  assert.equal((await f.records()).r1.workflow, undefined);
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'stopped' });
  assert.equal((await f.records()).r1.outcome, 'stopped');
}));

test('affirmative and referential replies are tied to the open offer', () => run([record('r1', { text: 'Could you change the total? It looks wrong.' })], async (f) => {
  const card = await f.post(question('r1'));
  const thread = await f.read();
  const tied = (text, source = 'user', from = thread) => {
    const entry = { source, text };
    consent.associate(from, from.sessions[1], entry);
    return entry.follow?.answers;
  };
  for (const text of ['yes', 'Yes, please fix it.', 'go ahead!', "let's do it", 'Fix it', 'Please fix.', 'fix', 'change please', '[wc:assistant] ok do it', 'Yes, please fix the total you just asked me about', 'Please fix what you just asked about', 'Maybe fix it?', 'yes fix the total', 'yes, rename the page too', 'Please go ahead and fix.', 'what would it change', 'Accept your offer', 'Use that card']) assert.equal(tied(text), card.id, text);
  for (const text of ['Fix avatar cropping when uploading', 'Fix the total', 'fix the header', 'change the sidebar font', 'why?', 'no', 'Add avatar resizing so it works on Android', 'Could you add avatar resizing so it works on Android', 'Change the card background to improve contrast']) assert.equal(tied(text), undefined, text);
  assert.equal(tied('yes', 'card'), undefined);
  const closed = structuredClone(thread);
  closed.cards.find((item) => item.id === card.id).answered = true;
  assert.equal(tied('yes', 'user', closed), card.id);
}));

test('R8 exact offered option replies bind without subject overlap', () => run([record('r1')], async (f) => {
  const options = [{ id: 'fix', label: 'Take the first route', consequence: 'Changes code' }, OPTIONS[1]];
  const card = await f.post(question('r1', {}, undefined, options));
  const thread = await f.read();
  for (const text of ['Take the first route', 'take the first route!', 'yes', 'yes, fix the total']) {
    const entry = { source: 'user', text };
    consent.associate(thread, thread.sessions[1], entry);
    assert.equal(entry.follow?.answers, card.id, text);
  }
}));

test('R8 unrelated imperative stays independent of an offer about totals when switching accounts', () => run([
  record('r1', { text: 'The totals are wrong when switching accounts' }),
], async (f) => {
  const card = await f.post(question('r1'));
  const thread = await f.read();
  const entry = { source: 'user', text: 'Fix avatar cropping when uploading' };
  consent.associate(thread, thread.sessions[1], entry);
  assert.equal(entry.follow?.answers, undefined);
  assert.equal(thread.cards.find((item) => item.id === card.id).answered, false);
}));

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
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'working', action: 'fix' }), /cannot authorize/);
  await assert.rejects(f.post({ kind: 'disposition', id: 'r1', outcome: 'waiting', card: card.id }), /open card/);
}));

test('consent fields must offer an action and a way to decline', () => {
  const check = (value) => validate('question', value, 'lead').ok;
  assert.equal(check(question('r1')), true);
  assert.equal(check(question('r1', {}, { fix: 'fix' })), false);
  assert.equal(check(question('r1', {}, { fix: 'fix', leave: 'plan' })), false);
  assert.equal(check(question('r1', {}, { fix: 'none', leave: 'none' })), false);
  assert.equal(validate('resolve', { kind: 'resolve', card: 'c', note: 'n', record: 'r' }, 'lead').ok, false);
  assert.equal(validate('resolve', { kind: 'resolve', card: 'c', note: 'n', record: 'r', choice: 'fix' }, 'lead').ok, false);
  const linked = { record: 'r', proof: 'p' };
  assert.equal(check({ ...question('r1'), decision: linked }), false);
  assert.equal(validate('stub', { kind: 'stub', title: 't', summary: 's', depends_on_parent: false, decision: linked }, 'lead').ok, true);
  assert.equal(validate('stub', { kind: 'stub', title: 't', summary: 's', depends_on_parent: false, decision: { record: 'r' } }, 'lead').ok, false);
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

  const change = await f.post(lead, { kind: 'disposition', id: typed.id, proof: typed.proof, outcome: 'working', action: 'fix' });
  assert.equal(change.status, 422);
  assert.match(change.body.detail, /cannot authorize/);
  const press = await f.deliver(lead, 'picked: Leave it');
  const thread = await f.read();
  assert.equal(followThrough.find(thread, press.id).kind, 'card');
  assert.equal(followThrough.find(thread, typed.id).workflow, undefined);
  assert.equal((await f.post(lead, { kind: 'disposition', id: press.id, proof: press.proof, outcome: 'working', action: 'fix' })).status, 422);
}));

async function offered(f) {
  const made = await makeThread(f.context);
  f.id = made.id;
  const lead = made.sessions[0].name;
  await f.say('The total looks wrong');
  const report = await f.deliver(lead, 'The total looks wrong');
  const asked = (await f.post(lead, question(report.id, { proof: report.proof }))).body.id;
  const press = (value) => api(f.context, `/threads/${f.id}/cards/${asked}/press`, { method: 'POST', body: { action: 'picked', value } });
  const act = ({ id, proof }, action = 'fix') => f.post(lead, { kind: 'disposition', id, proof, outcome: 'working', action });
  return { lead, asked, press, act };
}

test('Leave it that wins over a queued go-ahead holds even when the lead skips resolve', () => live(async (f) => {
  const { lead, press, act } = await offered(f);
  await f.say('Yes, please fix the total you just asked me about');
  assert.equal((await press('Leave it')).status, 202);
  const typed = await f.deliver(lead, 'Yes, please fix the total you just asked me about');
  assert.equal(followThrough.find(await f.read(), typed.id).kind, 'chat');
  const bypass = await act(typed);
  assert.equal(bypass.status, 422);
  assert.match(bypass.body.detail, /cannot authorize/);
  assert.equal((await act(typed, 'plan')).status, 422);
  assert.equal(followThrough.find(await f.read(), typed.id).workflow, undefined);
}));

test('R8 C2 elliptical action cannot start a fix after Leave it wins', () => live(async (f) => {
  const { lead, asked, press, act } = await offered(f);
  await f.say('Please fix.');
  assert.equal((await press('Leave it')).status, 202);
  const typed = await f.deliver(lead, 'Please fix.');
  const bypass = await act(typed);
  assert.equal(bypass.status, 422);
  assert.match(bypass.body.detail, /cannot authorize/);
  const resolved = await f.post(lead, { kind: 'resolve', card: asked, note: 'fix', record: typed.id, proof: typed.proof, choice: 'fix' });
  assert.equal(resolved.status, 422);
  assert.equal(followThrough.find(await f.read(), typed.id).workflow, undefined);
}));

test('a chat go-ahead cannot authorize or resolve an offer', () => live(async (f) => {
  const { lead, asked, press, act } = await offered(f);
  await f.say('Please go ahead and fix.');
  const typed = await f.deliver(lead, 'Please go ahead and fix.');
  assert.equal((await act(typed)).status, 422);
  assert.equal((await f.post(lead, { kind: 'resolve', card: asked, note: 'yes', record: typed.id, proof: typed.proof, choice: 'fix' })).status, 422);
  assert.equal((await f.post(lead, { kind: 'resolve', card: asked, note: 'yes' })).status, 422);
  assert.equal((await press('Leave it')).status, 202);
}));

test('C2: multiple offers keep exact chat references and card decisions separate', () => live(async (f) => {
  const { lead, asked, act } = await offered(f);
  await f.say('The sidebar is broken');
  const secondRequest = await f.deliver(lead, 'The sidebar is broken');
  const second = (await f.post(lead, question(secondRequest.id, { proof: secondRequest.proof }))).body.id;
  await f.say('Yes, please proceed');
  const ambiguous = await f.deliver(lead, 'Yes, please proceed');
  const refusal = await act(ambiguous);
  assert.equal(refusal.status, 422);
  assert.match(refusal.body.detail, /which offer/);
  await f.say('Yes, please fix the total from the first card');
  const first = await f.deliver(lead, 'Yes, please fix the total from the first card');
  const firstRefusal = await act(first);
  assert.equal(firstRefusal.status, 422);
  assert.match(firstRefusal.body.detail, /ask which/);
  const delivered = f.submits(lead).find((item) => item.includes('Yes, please fix the total from the first card'));
  assert.match(delivered, /ask which offer/);
  assert.ok(!delivered.includes(asked) && !delivered.includes(second));
  const publicChat = await api(f.context, `/threads/${f.id}/chat`);
  assert.ok(!JSON.stringify(publicChat.body).includes('offer_candidates'));
  await f.say(`Please proceed with card ${asked}`);
  const specific = await f.deliver(lead, `Please proceed with card ${asked}`);
  const exactRefusal = await act(specific);
  assert.equal(exactRefusal.status, 422);
  assert.match(exactRefusal.body.detail, new RegExp(asked));
  assert.deepEqual(followThrough.find(await f.read(), specific.id).offer_candidates, [asked]);
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${asked}/press`, { method: 'POST', body: { action: 'picked', value: 'Fix it' } })).status, 202);
  const pressed = await f.deliver(lead, 'picked: Fix it');
  assert.equal((await act(pressed)).status, 202);
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${second}/press`, { method: 'POST', body: { action: 'answered', value: 'Yes, fix it' } })).status, 202);
  const boxed = await f.deliver(lead, 'answered: Yes, fix it');
  assert.equal((await f.post(lead, { kind: 'disposition', id: boxed.id, proof: boxed.proof, outcome: 'working', action: 'fix', consent: 'fix' })).status, 202);
  await f.say(`Yes, card ${asked}`);
  const closed = await f.deliver(lead, `Yes, card ${asked}`);
  assert.equal((await act(closed)).status, 422);
}));

test('a distinct request requires its own confirmation while an offer waits', () => live(async (f) => {
  const { lead, asked, act } = await offered(f);
  await f.say('Add avatar resizing so it works on Android');
  const other = await f.deliver(lead, 'Add avatar resizing so it works on Android');
  assert.equal((await act(other)).status, 422);
  const own = (await f.post(lead, question(other.id, { proof: other.proof }))).body.id;
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${own}/press`, { method: 'POST', body: { action: 'picked', value: 'Fix it' } })).status, 202);
  const decision = await f.deliver(lead, 'picked: Fix it');
  assert.equal((await act(decision)).status, 202);
  assert.equal((await f.read()).cards.find((card) => card.id === asked).answered, false);
}));

test('C2: a referential question can be answered while the offer stays open', () => live(async (f) => {
  const { lead, asked, act } = await offered(f);
  await f.say('What would it change?');
  const questionReceipt = await f.deliver(lead, 'What would it change?');
  assert.equal(followThrough.find(await f.read(), questionReceipt.id).answers, asked);
  assert.equal((await act(questionReceipt)).status, 422);
  assert.equal((await f.post(lead, { kind: 'disposition', id: questionReceipt.id, proof: questionReceipt.proof, outcome: 'answered', reply: 'It would change the total.' })).status, 202);
  const thread = await f.read();
  assert.equal(thread.cards.find((card) => card.id === asked).answered, false);
  assert.equal(followThrough.find(thread, questionReceipt.id).workflow, undefined);
}));

test('C2: closed offer provenance survives replacement and later chat', () => live(async (f) => {
  const { lead, asked, press } = await offered(f);
  // Queue while the old lead is busy, then close the offer before delivery.
  await f.say('Please go ahead and fix.');
  assert.equal((await press('Leave it')).status, 202);
  const before = await f.read();
  const queued = before.sessions.find((session) => session.name === lead).queue.find((entry) => entry.text === 'Please go ahead and fix.');
  assert.deepEqual(queued.follow.offer_candidates, [asked]);
  f.context.machine.sessions.get(lead).running = false;
  await f.hub.init();
  try {
    await f.hub.pollDead();
    const next = (await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} })).body.name;
    const early = await f.deliver(next, 'Please go ahead and fix.');
    const act = (receipt) => f.post(next, { kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' });
    const refused = await act(early);
    assert.equal(refused.status, 422);
    assert.match(refused.body.detail, new RegExp(asked));
    await f.say('Could you go ahead and fix it?');
    const later = await f.deliver(next, 'Could you go ahead and fix it?');
    assert.equal((await act(later)).status, 422);
    await f.say('Please do that');
    const referential = await f.deliver(next, 'Please do that');
    assert.equal((await act(referential)).status, 422);
    const state = await f.read();
    for (const receipt of [early, later, referential]) {
      assert.equal(followThrough.find(state, receipt.id).workflow, undefined);
      if (receipt !== later) assert.deepEqual(followThrough.find(state, receipt.id).offer_candidates, [asked]);
    }
  } finally { await f.hub.close(); }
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

test('R14 completed thread requires the exact follow-up decision before mutation', async () => {
  const dir = await makeTemp('r14-gh-');
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\necho '{"state":"MERGED","headRefOid":"${OLD}"}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}:${oldPath}`;
  try {
    await live(async (f) => {
      const made = await makeThread(f.context); f.id = made.id;
      const lead = made.sessions[0].name;
      let state = structuredClone(await f.read());
      state.slug = 'total';
      state.cards.push({ id: 'prior-done', kind: 'done', title: 'Done', pr_url: PR, head: OLD, created_at: '2026-01-01T00:00:00Z' });
      await f.hub.save(state);
      await f.say('Please fix the total.');
      const request = await f.deliver(lead, 'Please fix the total.');
      state = structuredClone(await f.read());
      state.cards.push({ id: 'unlinked-stub', kind: 'stub', title: 'Unlinked', summary: 'Unlinked', created_at: new Date().toISOString() });
      await f.hub.save(state);
      const post = value => f.post(lead, value);
      const base = { kind: 'stub', title: 'Follow-up', summary: 'Fix total', depends_on_parent: true };
      assert.equal((await post({ kind: 'disposition', ...request, outcome: 'working', action: 'follow-up' })).status, 422);
      const check = await post({ kind: 'check', head: OLD, update: 'Reviewed', steps: [{ where: 'app', do: 'Open total', see: 'Total', agent: 'matched' }] });
      assert.equal(check.status, 202);
      const target = await f.hub.createStub(await f.read(), { title: 'Existing', summary: 'Original', depends_on_parent: false });
      const before = (await f.read()).cards.length;
      const children = () => f.hub.state.allThreads().then(threads => threads.filter(thread => thread.parent === f.id).length);
      const childCount = await children();
      assert.equal((await post(base)).status, 422);
      const addition = await post({ ...base, depends_on_parent: false, adds_to: target.id });
      assert.equal(addition.status, 422);
      assert.match(addition.body.detail, /linked affirmative decision/);
      assert.equal((await post({ ...base, title: 'Make total solid', summary: 'Two-part follow-up for plan total. docs/plans/total/PLAN.md wc/' + f.id })).status, 422);
      assert.equal((await f.read()).cards.length, before);
      assert.equal(await children(), childCount);
      assert.equal((await f.hub.thread(target.id)).context, 'Original');
      assert.equal((await post({ kind: 'disposition', ...request, outcome: 'done', card: 'unlinked-stub' })).status, 422);
      const options = [{ id: 'open', label: 'Open a follow-up', consequence: 'Creates a thread' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
      const offer = await post({ ...question(request.id, { proof: request.proof }, { open: 'follow-up', leave: 'none' }, options), follow_up: { option: 'open', open: { title: base.title, summary: base.summary, depends_on_parent: base.depends_on_parent } } });
      assert.equal(offer.status, 202);
      assert.equal((await api(f.context, `/threads/${f.id}/cards/${offer.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Open a follow-up' } })).status, 202);
      const yes = await f.deliver(lead, 'picked: Open a follow-up');
      assert.equal((await post({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 202);
      const linked = { ...base, decision: { record: yes.id, proof: yes.proof } };
      const child = await post(linked);
      assert.equal(child.status, 202);
      assert.ok(child.body.thread_id);
      assert.equal((await post(linked)).status, 409);
      assert.equal(await children(), childCount + 1);
      assert.equal((await post({ kind: 'disposition', ...yes, outcome: 'done', card: child.body.id })).status, 202);
      assert.equal(followThrough.find(await f.read(), yes.id).outcome, 'done');
    });
  } finally { process.env.PATH = oldPath; }
});

test('R14 locked two-part Deferred owns one child for each Done', () => run([], async f => {
  let thread = structuredClone(await f.read());
  thread.slug = 'total'; thread.branch = 'wc/readable/one';
  thread.cards.unshift({ id: 'deferred', kind: 'deferred', mode: 'two-part', locked: true, bullets: [{ id: 'a', text: 'Harden total' }] });
  await f.hub.save(thread);
  const value = { kind: 'stub', title: 'Make total solid', summary: 'Two-part follow-up for plan total. docs/plans/total/PLAN.md wc/readable/one Harden total', depends_on_parent: true };
  const child = await f.post(value);
  assert.ok(child.thread_id);
  // Older completed threads may have a canonical stub summary without the plan details.
  thread = structuredClone(await f.read());
  thread.cards.find(c => c.id === child.id).summary = 'Two-part follow-up for plan total. Legacy handoff';
  await f.hub.save(thread);
  await assert.rejects(f.post(value), /linked affirmative decision/);
  assert.equal((await f.read()).cards.filter(c => c.kind === 'stub').length, 1);
}));

test('two-part deferred accepts an ID-only summary saved before rename', () => run([], async f => {
  const thread = structuredClone(await f.read());
  thread.slug = 'total'; thread.branch = 'wc/readable/one';
  thread.cards.unshift({ id: 'deferred', kind: 'deferred', mode: 'two-part', locked: true, bullets: [{ id: 'a', text: 'Harden total' }] });
  await f.hub.save(thread);
  const child = await f.post({ kind: 'stub', title: 'Harden', summary: 'Two-part follow-up for plan total. docs/plans/total/PLAN.md wc/one Harden total', depends_on_parent: true });
  assert.ok(child.thread_id);
}));

test('R14 imported completion is gated and system stub creation retains its own path', () => run([], async f => {
  const thread = structuredClone(await f.read());
  thread.cards = [];
  thread.imported = { stage: 'done', at: '2026-01-01T00:00:00Z', pr_url: PR };
  await f.hub.save(thread);
  const value = { kind: 'stub', title: 'Later', summary: 'Follow up', depends_on_parent: true };
  await assert.rejects(f.post(value), /linked affirmative decision/);
  const child = await f.hub.createStub(await f.read(), value);
  assert.equal(child.parent, 'one');
}));

test('R14 a read-only check can settle a chat record', () => run([record('r1')], async f => {
  await push(f, { id: 'check-new', kind: 'check', created_at: '2026-01-03T00:00:00Z' });
  await f.post({ kind: 'disposition', id: 'r1', outcome: 'done', card: 'check-new' });
  assert.deepEqual((await f.records()).r1.evidence, { card: 'check-new' });
}));

test('R14 package coordinator retains its ordinary stub path', () => run([], async f => {
  const thread = structuredClone(await f.read());
  thread.package = { items: [] };
  await f.hub.save(thread);
  const child = await f.post({ kind: 'stub', title: 'Package work', summary: 'Work', depends_on_parent: true });
  assert.ok(child.thread_id);
}));

test('R16 Done row presses bind one child to the exact card and row across replacement', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  const thread = structuredClone(await f.read());
  thread.cards.push({ id: 'done-row', kind: 'done', title: 'Done', can_do: ['First', 'Second'], left_as_is: ['Offline mode', 'Later'], created_at: new Date().toISOString() });
  thread.cards.push({ id: 'newer-done', kind: 'done', title: 'Newer', can_do: ['New'], left_as_is: [], created_at: new Date().toISOString() });
  await f.hub.save(thread);
  const press = value => api(f.context, `/threads/${f.id}/cards/done-row/press`, { method: 'POST', body: { action: 'start-thread', value } });
  const stub = { kind: 'stub', title: 'Offline', summary: 'Follow up Offline mode', depends_on_parent: true, done_row: { card: 'done-row', text: 'Offline mode' } };
  assert.equal((await press('Bad row')).status, 400);
  assert.equal((await f.post(lead, stub)).status, 422);
  assert.equal((await f.post(lead, { ...stub, title: 'Offline mode', done_row: undefined })).status, 422);
  assert.equal((await press('Offline mode')).status, 202);
  assert.ok((await f.read())._done_row_presses.length);
  for (const route of ['/threads', '/threads?view=list', `/threads/${f.id}/chat`]) {
    const response = await api(f.context, route);
    assert.equal(response.status, 200);
    assert.ok(!JSON.stringify(response.body).includes('_done_row_presses'));
  }
  assert.equal(Object.hasOwn(await f.hub.state.pollingThread(f.id), '_done_row_presses'), false);
  assert.equal((await f.post(lead, { ...stub, done_row: { card: 'wrong', text: 'Offline mode' } })).status, 422);
  assert.equal((await f.post(lead, { ...stub, summary: 'Different text' })).status, 422);
  assert.equal((await f.post(lead, { ...stub, adds_to: '0123456789ab' })).status, 422);
  assert.equal((await f.post(lead, stub)).status, 202);
  assert.equal((await f.post(lead, stub)).status, 422);
  assert.equal((await press('Second')).status, 202);
  assert.equal((await f.post(lead, { ...stub, title: 'Second', summary: 'Second', done_row: undefined })).status, 202);
  assert.equal((await press('First')).status, 202);
  const legacy = structuredClone(await f.read());
  legacy._done_row_presses = legacy._done_row_presses.filter(p => p.text !== 'First');
  await f.hub.save(legacy);
  const oldStub = { kind: 'stub', title: 'First', summary: 'Follow up First', depends_on_parent: true };
  assert.equal((await f.post(lead, oldStub)).status, 202);
  assert.equal((await f.post(lead, oldStub)).status, 422);
  assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 3);
  const migrated = structuredClone(await f.read());
  migrated._done_row_presses = migrated._done_row_presses.filter(p => p.text !== 'First');
  await f.hub.save(migrated);
  assert.equal((await f.post(lead, oldStub)).status, 422);

  assert.equal((await press('Later')).status, 202);
  const pending = { ...stub, title: 'Later', summary: 'Follow up Later', done_row: { card: 'done-row', text: 'Later' } };
  f.context.machine.sessions.get(lead).running = false;
  await f.hub.init();
  try {
    await f.hub.pollDead();
    const replacement = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
    assert.ok(replacement.body.name, JSON.stringify(replacement.body));
    assert.equal((await f.post(lead, pending)).status, 409);
    assert.equal((await f.post(replacement.body.name, pending)).status, 202);
    assert.equal((await f.post(replacement.body.name, pending)).status, 422);
    assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 4);
  } finally { await f.hub.close(); }
}));

test('R16 unlinked approval cannot settle a regular chat plan over HTTP', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  await f.say('Please plan a new feature');
  const request = await f.deliver(lead, 'Please plan a new feature');
  const approval = await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(approval.status, 202);
  assert.equal((await f.post(lead, { kind: 'disposition', ...request, outcome: 'done', card: approval.body.id })).status, 422);
  assert.notEqual(followThrough.find(await f.read(), request.id).outcome, 'done');
}));

test('R16 locked Deferred handoff discovers committed plan cold and cached over HTTP', async () => {
  const { execFileSync } = require('node:child_process');
  const dir = await makeTemp('r16-plan-');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  git('init', '-b', 'main'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  await fs.writeFile(path.join(dir, 'base'), 'base'); git('add', 'base'); git('commit', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  await fs.mkdir(path.join(dir, 'docs/plans/total'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/total/PLAN.md'), 'status: done\n');
  git('add', 'docs/plans/total/PLAN.md'); git('commit', '-m', 'plan');
  const bin = await makeTemp('r16-gh-');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\ncat '${bin}/view.json'\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${bin}:${old}`;
  try {
    for (const cached of [false, true]) await live(async f => {
      const made = await makeThread(f.context); f.id = made.id; const lead = made.sessions[0].name;
      await fs.writeFile(path.join(bin, 'view.json'), JSON.stringify({ state: 'MERGED', headRefOid: OLD, headRefName: `wc/${f.id}`, baseRefName: 'main' }));
      const state = structuredClone(await f.read()); state.worktree = dir; state.default_branch = 'main';
      if (cached) state.slug = 'total'; else delete state.slug;
      await f.hub.save(state);
      assert.equal((await f.post(lead, { kind: 'deferred', mode: 'two-part', locked: true, bullets: [{ id: 'a', text: 'Harden total' }] })).status, 202);
      const done = await f.post(lead, { kind: 'done', title: 'Done', can_do: [], left_as_is: [], pr_url: PR, head: OLD, verification: 'quick' });
      assert.equal(done.status, 202, JSON.stringify(done.body));
      const value = { kind: 'stub', title: 'Harden', summary: `Two-part follow-up for plan total. docs/plans/total/PLAN.md wc/${f.id} Harden total`, depends_on_parent: true };
      // This Done saved the list, so it stays here. A Done from before lists were saved still hands it off.
      assert.equal((await f.post(lead, value)).status, 422);
      const older = structuredClone(await f.read());
      const list = older.cards.find(c => c.kind === 'deferred');
      assert.equal(list.saved, 'open'); delete list.saved; await f.hub.save(older);
      assert.equal((await f.post(lead, { ...value, summary: value.summary.replace('Harden total', 'other') })).status, 422);
      assert.equal((await f.post(lead, value)).status, 202);
      if (!cached) assert.equal((await f.read()).slug, undefined);
      assert.equal((await f.post(lead, value)).status, 422);
      assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 1);
    });
  } finally { process.env.PATH = old; }
});

test('round press binds the frozen option and scope', () => run([record('round-source')], async (f) => {
  await f.pr('MERGED');
  const thread = structuredClone(await f.read());
  const spec = { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair' };
  const card = { id: 'round-card', round: spec, options: [{ id: 'go', label: 'Keep going here' }, { id: 'leave', label: 'Leave it' }], consent: { record: 'round-source', actions: { go: 'round', leave: 'none' } } };
  const save = await consent.prepareConsentCard(f.hub, thread, thread.sessions[1], card);
  save(card);
  spec.title = 'Changed';
  const offer = thread.follow_through[0].offers[card.id];
  assert.equal(offer.round.title, 'Next');
  consent.pressConsent(thread, card, { action: 'picked', value: 'Keep going here' })({ id: 'notification', at: 'now' });
  assert.deepEqual(offer.outcome.scope_digest, consent.scopeDigest(offer.round));
  assert.equal(offer.outcome.option, 'go');
}));

test('a broken check of a finished round can be pressed but only leads to a new question', () => run([], async (f) => {
  const setup = structuredClone(await f.read());
  setup.cards.push({ id: 'check-1', kind: 'check', head: OLD, update: 'Checked', steps: [{ where: 'app', do: 'Open', see: 'Works', agent: 'broken' }], at: '2026-01-01T00:01:00Z', answered: false },
    { id: 'round-2', kind: 'round', n: 2, title: 'Next', work: 'plan', at: '2026-01-02T00:00:00Z', answered: false },
    { id: 'done-2', kind: 'done', title: 'Second', pr_url: 'https://github.com/o/r/pull/2', head: NEW, at: '2026-01-03T00:00:00Z', answered: false },
    { id: 'check-2', kind: 'check', head: NEW, update: 'Checked', steps: [{ where: 'app', do: 'Open', see: 'Works', agent: 'broken' }], at: '2026-01-03T00:01:00Z', answered: false });
  setup.rounds = [{ n: 1, title: 'First', first_card: 'done-1', done_card: 'done-1', prs: [{ pr_url: PR, head: OLD }], tips: { primary: OLD }, started_at: '2026-01-01T00:00:00Z', ended_at: '2026-01-02T00:00:00Z' }];
  setup.round = { n: 2, card: 'round-2', started_at: '2026-01-02T00:00:00Z', title: 'Next', work: 'plan', decision: 'd' };
  await f.hub.save(setup);
  const check = (t, id) => t.cards.find((card) => card.id === id);
  let thread = await f.read();
  assert.equal(consent.currentCheckDone(thread, check(thread, 'check-1'))?.id, 'done-1');
  assert.equal(consent.currentCheckDone(thread, check(thread, 'check-2'))?.id, 'done-2');

  await f.press('check-1', 'fix');
  thread = structuredClone(await f.read());
  const message = thread.sessions[1].queue.at(-1);
  assert.equal(message.follow.check_done, 'done-1');
  await f.add(record('old-check', { kind: 'card', card_id: 'check-1', choice: 'fix', check_done: 'done-1', input_id: message.id }));
  const working = structuredClone(await f.read());
  // Round 2's pull request is open; the finished round's is what decides.
  await assert.rejects(consent.applyDisposition(f.hub, working, working.sessions[1], { id: 'old-check', proof: 'proof-old-check', outcome: 'working', action: 'fix' }), /pull request is merged/);
  await assert.rejects(f.post(question('old-check', { proof: 'proof-old-check' })), /pull request is merged/);
  const asked = await f.post(question('old-check', { proof: 'proof-old-check' }, { fix: 'plan', leave: 'none' }));
  assert.ok(asked.id);
}));

test('each offered choice binds only its own scope and changed scope is refused', () => run([record('source')], async f => {
  await f.pr('MERGED');
  const thread = structuredClone(await f.read());
  const card = { id: 'choice', round: { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair' }, options: [{ id: 'go', label: 'Keep going here' }, { id: 'open', label: 'Open a new thread' }, { id: 'leave', label: 'Leave it' }], consent: { record: 'source', actions: { go: 'round', open: 'follow-up', leave: 'none' } } };
  const save = await consent.prepareConsentCard(f.hub, thread, thread.sessions[1], card); save(card);
  const offer = thread.follow_through[0].offers.choice;
  offer.scope = { option: 'open', op: 'open', stub: { title: 'Elsewhere' } };
  for (const [label, action, scope] of [['Keep going here', 'round', offer.round], ['Open a new thread', 'follow-up', offer.scope], ['Leave it', 'none', null]]) {
    consent.pressConsent(thread, card, { action: 'picked', value: label })({ id: 'notice', at: 'now' });
    assert.equal(offer.outcome.action, action);
    assert.equal(offer.outcome.scope_digest, scope ? consent.scopeDigest(scope) : undefined);
  }
  consent.pressConsent(thread, card, { action: 'picked', value: 'Keep going here' })({ id: 'notice', at: 'now' });
  const decision = record('decision', { kind: 'card', card_id: 'choice', input_id: 'notice' });
  consent.assertWorkflowConsent(thread, decision, 'round');
  await f.hub.save(thread);
  const changed = structuredClone(await f.read()); changed.follow_through[0].offers.choice.round.title = 'Changed'; await f.hub.save(changed);
  assert.throws(() => consent.assertWorkflowConsent(changed, decision, 'round'), /exact scope/);
}));

test('typed round scope is delivered and requires its receipt', () => run([record('source')], async f => {
  const thread = structuredClone(await f.read());
  const scope = { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair' };
  thread.cards.push({ id: 'q', options: [{ id: 'go', label: 'Go' }] });
  thread.follow_through[0].offers = { q: { actions: { go: 'round' }, round: scope, outcome: { via: 'box', value: 'yes', notification: 'notice' } } };
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice', receipts: ['proof-answer'] });
  thread.follow_through.push(answer);
  assert.match(consent.scopedAnswerContext(thread, answer), /round/);
  assert.equal(answer.scope_context.digests.go, consent.scopeDigest(scope));
  await assert.rejects(consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: 'answer', outcome: 'working', consent: 'round' }), /scoped follow-up/);
  await consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: 'answer', proof: 'proof-answer', outcome: 'working', consent: 'round' });
  assert.equal(consent.consentOf(thread, answer).action, 'round');
}));

test('typed answers bind either scope and old follow-up-only offers still classify', () => run([], async f => {
  for (const action of ['round', 'follow-up', 'legacy']) {
    const thread = structuredClone(await f.read());
    const follow = { option: 'open', op: 'open', stub: { title: 'Other', summary: 'More', depends_on_parent: false, commits: [], group_name: null } };
    const round = { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair' };
    thread.cards.push({ id: 'q', options: [{ id: 'go', label: 'Go' }, { id: 'open', label: 'Open' }] });
    thread.follow_through.push(record('source', { offers: { q: { actions: { go: 'round', open: 'follow-up' }, scope: follow, ...(action === 'legacy' ? {} : { round }), outcome: { via: 'box', value: 'yes', notification: 'notice' } } } }));
    const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice', receipts: ['proof-answer'] }); thread.follow_through.push(answer);
    const text = consent.scopedAnswerContext(thread, answer);
    assert.match(text, /open/); if (action !== 'legacy') assert.match(text, /round/);
    const choice = action === 'round' ? 'round' : 'follow-up';
    await consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: 'answer', proof: 'proof-answer', outcome: 'working', consent: choice });
    assert.equal(consent.consentOf(thread, answer).digest, consent.scopeDigest(choice === 'round' ? round : follow));
  }
}));

test('direct round press survives save and authorizes only a round', () => run([], async f => {
  const entry = {}; const round = { source: 'next_round', card: 'c', title: 'Next', work: 'fix', summary: 'Repair' };
  followThrough.prepare(entry, { round }); round.title = 'Changed';
  assert.equal(entry.follow.round.title, 'Next');
  const thread = structuredClone(await f.read());
  const answer = record('answer', { kind: 'card', round: entry.follow.round }); thread.follow_through.push(answer);
  await f.hub.save(thread);
  const saved = (await f.read()).follow_through.find(r => r.id === 'answer');
  assert.deepEqual(consent.consentOf(await f.read(), saved), { card: 'c', action: 'round', via: 'press' });
  assert.throws(() => consent.assertWorkflowConsent(thread, saved, 'fix'), /allows round/);
}));

test('round decision checks scope, replacement, repeat and receipt', () => run([], async f => {
  const thread = structuredClone(await f.read());
  const answer = record('answer', { kind: 'card', card_id: 'c', round: { source: 'next_round', card: 'c', title: 'Next', work: 'fix', summary: 'Repair' } });
  thread.follow_through.push(answer); thread.next_round = { card: 'c' }; thread._round_choice = { input: answer.input_id, next: 'c' };
  const input = { record: 'answer', proof: 'proof-answer', title: 'Next', work: 'fix' };
  assert.equal(consent.roundDecision(thread, thread.sessions[1], input).repeat, false);
  assert.throws(() => consent.roundDecision(thread, thread.sessions[1], { ...input, work: 'plan' }), /different round scope/);
  thread._round_choice = { input: 'newer' }; assert.throws(() => consent.roundDecision(thread, thread.sessions[1], input), /replaced by a newer one/);
  delete thread._round_choice; thread.round = { decision: 'other', started_at: '9999' }; assert.throws(() => consent.roundDecision(thread, thread.sessions[1], input), /round that choice was made in has ended/);
  delete thread.round; thread._round_choice = { input: answer.input_id, next: 'c' };
  thread._round_start = { id: 'answer' }; assert.equal(consent.roundDecision(thread, thread.sessions[1], input).repeat, true);
  delete thread._round_start; thread.round = { decision: 'answer' }; assert.equal(consent.roundDecision(thread, thread.sessions[1], input).repeat, true);
  delete thread.round; thread.rounds = [{ n: 2, decision: 'answer' }]; assert.throws(() => consent.roundDecision(thread, thread.sessions[1], input), /already started round 2/);
  thread.rounds = []; answer.awaiting_recovery = true; assert.throws(() => consent.roundDecision(thread, thread.sessions[1], { ...input, proof: 'old' }), /handed over/);
  assert.equal(consent.roundDecision(thread, thread.sessions[1], input).repeat, false);
}));

test('a repeated round decision is accepted after its round began, only with the same scope', () => run([], async f => {
  const thread = structuredClone(await f.read());
  const saved = record('saved', { kind: 'card', card_id: 'c', round: { source: 'next_round', card: 'c', title: 'Next', work: 'fix', summary: 'Repair' } });
  const typed = record('typed', { kind: 'card', card_id: 'm', round: { source: 'merged', card: 'm' } });
  thread.follow_through.push(saved, typed);
  saved.input_id = 'saved-input'; typed.input_id = 'typed-input'; thread._round_choice = { input: 'typed-input' };
  const lead = thread.sessions[1];
  const next = { record: 'saved', proof: 'proof-saved', title: 'Next', work: 'fix' };
  // The finishing save dropped the saved next round and used the list.
  thread.round = { decision: 'saved', title: 'Next', work: 'fix' };
  assert.equal(consent.roundDecision(thread, lead, next).repeat, true);
  thread.round = undefined;
  assert.throws(() => consent.roundDecision(thread, lead, next), /replaced by a newer one/);
  const request = { record: 'typed', proof: 'proof-typed', title: 'Search', work: 'plan', list: 'list' };
  thread.cards.push({ id: 'list', kind: 'deferred', saved: 'open' });
  assert.equal(consent.roundDecision(thread, lead, request).scope.title, 'Search');
  thread.cards.at(-1).saved = 'started';
  for (const key of ['_round_start', 'round']) {
    thread[key] = { id: 'typed', decision: 'typed', title: 'Search', work: 'plan' };
    assert.equal(consent.roundDecision(thread, lead, request).repeat, true);
    assert.throws(() => consent.roundDecision(thread, lead, { ...request, title: 'Other' }), /different round scope/);
    assert.throws(() => consent.roundDecision(thread, lead, { ...request, work: 'fix' }), /different round scope/);
    delete thread[key];
  }
}));

test('round decision refuses a saved question and a changed question scope', () => run([], async f => {
  const thread = structuredClone(await f.read());
  const scope = { option: 'go', when: 'after-merge', title: 'Next', work: 'plan', summary: 'More', list: 'list' };
  const source = record('source', { offers: { q: { actions: { go: 'round' }, round: scope, outcome: { via: 'press', action: 'round', option: 'go', scope_digest: consent.scopeDigest(scope), notification: 'notice' } } } });
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice' }); thread.follow_through.push(source, answer);
  const input = { record: 'answer', title: 'Next', work: 'plan', list: 'list' };
  assert.throws(() => consent.roundDecision(thread, thread.sessions[1], input), /saved and starts by itself/);
  thread._round_choice = { input: 'notice' };
  scope.when = 'now'; source.offers.q.outcome.scope_digest = consent.scopeDigest(scope);
  assert.throws(() => consent.roundDecision(thread, thread.sessions[1], { ...input, list: 'other' }), /different round scope/);
  scope.title = 'Changed'; assert.throws(() => consent.roundDecision(thread, thread.sessions[1], input), /exact scope/);
}));

test('an import from a finished round is not used for current PR lookup', () => {
  const { finishedRound, beforeRound2 } = require('./helpers/finished-round.js');
  assert.equal(consent.prUrls(beforeRound2({ imported: true })).length, 1);
  assert.deepEqual(consent.prUrls(finishedRound({ imported: true })), []);
});

test('round evidence requires a started round and the linked card of its work type', () => run([], async f => {
  for (const [work, kind, wrong] of [['fix', 'done', 'approval'], ['plan', 'approval', 'done']]) {
    const thread = structuredClone(await f.read());
    const answer = record('round-answer', { kind: 'card', round: { source: 'merged', card: 'merged' } });
    thread.follow_through.push(answer);
    const decision = { record: answer.id, proof: 'proof-round-answer' };
    await assert.rejects(consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: answer.id, proof: decision.proof, outcome: 'working', action: 'round' }), /run wc.js round start/);
    assert.throws(() => consent.prepareWorkflowCard(thread, thread.sessions[1], { kind, decision }), /post outcome working/);
    thread.cards.push({ id: 'boundary', kind: 'round' });
    thread.round = { card: 'boundary', decision: answer.id, work, started_at: '2026-01-02T00:00:00Z' };
    assert.throws(() => consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: wrong, decision }), /post outcome working/);
    const save = consent.prepareWorkflowCard(thread, thread.sessions[1], { kind, decision });
    const card = { id: 'result', kind }; thread.cards.push(card); save(card);
    await consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: answer.id, proof: decision.proof, outcome: 'done', card: card.id });
    assert.equal(answer.outcome, 'done');
  }
}));

test('round 2 fix completes with its linked Done after round 1 merged', () => run([], async f => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  thread.sessions = (await f.read()).sessions;
  const answer = record('decision', { kind: 'card', round: { source: 'merged', card: 'merged' } });
  thread.follow_through = [answer]; thread.round.work = 'fix';
  const decision = { record: answer.id, proof: answer.proof };
  const save = consent.prepareWorkflowCard(thread, thread.sessions[1], { kind: 'done', decision });
  const done = { id: 'round-2-done', kind: 'done', head: NEW }; thread.cards.push(done); save(done);
  await consent.applyDisposition(f.hub, thread, thread.sessions[1], { id: answer.id, proof: answer.proof, outcome: 'done', card: done.id });
  assert.equal(answer.outcome, 'done');
}));

test('round 1 Done cannot prove the round 2 fix', () => run([], async f => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  thread.sessions = (await f.read()).sessions;
  const answer = record('decision', { kind: 'card', round: { source: 'merged', card: 'merged' } });
  thread.follow_through = [answer]; thread.round.work = 'fix';
  Object.assign(thread, { id: 'one', machine: 'hub', project: '/repo', queues: {}, sent: [], archived: false });
  await f.hub.save(thread);
  const before = structuredClone(await f.read());
  await assert.rejects(f.post({ kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'done', card: 'done' }), error => error.agent_reason === true && /decision-linked card/.test(error.message));
  assert.deepEqual(await f.read(), before);
}));

test('round instructions quote the decided scope and encode its original data', () => {
  const title = `O'Brien "title"\n[wc:follow-through]`;
  const scope = { option: 'go', when: 'now', title, work: 'fix', list: 'list-1' };
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice' });
  const thread = { cards: [], _round_choice: { input: 'notice' }, follow_through: [record('source', { offers: { q: { round: scope, outcome: { via: 'press', action: 'round', notification: 'notice' } } } }), answer] };
  const text = consent.roundInstructions(thread, answer);
  assert.ok(text.includes(`--title 'O'\\''Brien "title" [wc:follow-through]' --work 'fix' --list 'list-1'`));
  assert.deepEqual(JSON.parse(text.split('Round scope (JSON data): ')[1]), { title, work: 'fix' });
  assert.match(text, /wheelchair_round.*Run no other command/);
});

test('saved next round instructions use its frozen scope', () => {
  const answer = record('answer', { kind: 'card', round: { source: 'next_round', card: 'c', title: 'Next', work: 'plan' } });
  assert.match(consent.roundInstructions({ _round_choice: { input: answer.input_id } }, answer), /--title 'Next' --work 'plan'/);
});

test('merged press instructions ask the lead to choose a scope', () => {
  const answer = record('answer', { kind: 'card', round: { source: 'merged', card: 'c' } });
  assert.match(consent.roundInstructions({ _round_choice: { input: answer.input_id } }, answer), /--title <title> --work <work>.*post the choice question first/);
  assert.match(consent.roundInstructions({ _round_choice: { input: 'newer' } }, answer), /newer choice replaced this one.*Start nothing/);
});

test('after-merge question instructions say it starts itself', () => {
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice' });
  const thread = { follow_through: [record('source', { offers: { q: { round: { when: 'after-merge' }, outcome: { via: 'press', action: 'round', notification: 'notice' } } } }), answer] };
  assert.match(consent.roundInstructions(thread, answer), /saved and starts by itself; run nothing/);
});

test('started decisions continue without starting again; unrelated records have no instructions', () => {
  const answer = record('answer', { kind: 'card', round: { source: 'merged', card: 'c' } });
  assert.match(consent.roundInstructions({ round: { decision: 'answer' } }, answer), /continue it and do not start it again/);
  assert.equal(consent.roundInstructions({}, record('other')), '');
});

test('Check receipt instructions distinguish a finished round and a current unmerged Check', () => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  delete thread._completion_evidence; // The finished-round boundary is sufficient on its own.
  const lead = { name: 'lead', role: 'lead', live: true };
  const entry = { submit_id: 'test-ref' };
  const answer = record('check-request', { kind: 'card', card_id: 'check', check_done: 'done' });
  const render = () => followThrough.publish(thread, lead, entry, answer, 'Fix it');
  assert.match(render(), /pull request is merged.*choice question.*leaning to a round/);
  thread.cards.push({ id: 'new-done', kind: 'done', head: NEW, pr_url: PR }, { id: 'new-check', kind: 'check', head: NEW });
  answer.card_id = 'new-check'; answer.check_done = 'new-done';
  assert.match(render(), /authorizes a current in-place fix/);
  const completion = require('../app/completion-merges.js');
  completion.record(thread, completion.canonical(thread), [{ pr_url: PR, state: 'MERGED', head: NEW }]);
  assert.match(render(), /pull request is merged.*choice question.*leaning to a round/);
});

test('a round base is checked on its question, delivered, and replaced only when missing', () => run([], async f => {
  const { validate } = require('../app/card.js');
  const scope = { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair', base: ['dev'] };
  const question = round => ({ kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'go', round,
    options: [{ id: 'go', label: 'Go', consequence: 'Here.' }, { id: 'leave', label: 'Leave', consequence: 'No.' }],
    consent: { record: 'a', proof: 'b', actions: { go: 'round', leave: 'none' } } });
  assert.equal(validate('question', question(scope), 'lead').ok, true);
  for (const base of ['dev', [], [''], [7]]) assert.equal(validate('question', question({ ...scope, base }), 'lead').ok, false, JSON.stringify(base));

  const thread = structuredClone(await f.read());
  thread.cards.push({ id: 'q', options: [{ id: 'go', label: 'Go' }] });
  thread.follow_through.push(record('source', { offers: { q: { actions: { go: 'round' }, round: scope, outcome: { via: 'box', value: 'yes', notification: 'notice' } } } }));
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice', receipts: ['proof-answer'] });
  thread.follow_through.push(answer);
  assert.match(consent.scopedAnswerContext(thread, answer), /"base":\["dev"\]/);
  answer.consent = { card: 'q', action: 'round', via: 'box', offer: 'q', option: 'go', digest: consent.scopeDigest(scope) };
  thread._round_choice = { input: 'notice' };
  assert.match(consent.roundInstructions(thread, answer), /--base 'dev'/);
  const input = { record: 'answer', proof: 'proof-answer', title: 'Next', work: 'fix' };
  const decide = base => consent.roundDecision(thread, thread.sessions[1], { ...input, ...(base ? { base } : {}) }).scope.named;
  assert.deepEqual(decide(), { primary: 'dev' });
  assert.throws(() => decide(['main']), /different round scope/);
  answer.round_missing = ['primary'];
  assert.deepEqual(decide(['main']), { primary: 'main' });
}));

test('invalid and unauthorized cards are refused before saving', () => run([], async f => {
  const thread = structuredClone(await f.read());
  thread.sessions.push({ name: 'reviewer', role: 'reviewer', live: true, status: 'ready', queue: [] });
  await f.hub.save(thread);
  const before = structuredClone(await f.read());
  await assert.rejects(f.post({ kind: 'question', question: 'Incomplete' }), error => error.status === 422 && error.agent_reason === true);
  assert.deepEqual(await f.read(), before);
  await assert.rejects(f.post({ kind: 'lesson', action: 'add', for: 'worker', text: 'A lesson', why: 'A reason' }, 'reviewer'), error => error.status === 422 && error.agent_reason === true);
  assert.deepEqual(await f.read(), before);
}));

test('invalid Done after branch settlement does not claim nothing happened', () => run([], async f => {
  const thread = structuredClone(await f.read());
  thread.branch_wanted = 'wc/named/one';
  await f.hub.save(thread);
  let calls = 0;
  f.hub.call = async (_machine, route) => { assert.equal(route, '/v1/thread-branch'); calls++; return { result: 'keep' }; };
  await assert.rejects(f.post({ kind: 'done' }), error => error.status === 422 && error.agent_reason === undefined);
  assert.equal(calls, 1);
  assert.equal((await f.read()).branch_wanted, undefined);
}));

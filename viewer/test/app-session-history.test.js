'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const chat = require('../app/chat.js');
const { threadHistory } = require('../app/history.js');
const sessions = require('../app/sessions.js');
const { sessionRequest: cli } = require('../app/wc.js');

const at = n => `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`;
function thread() {
  return { id: 'aaaaaaaaaaaa', machine: 'hub', project: '/one', sessions: [
    { name: 'old', role: 'lead', live: false, queue: [] },
    { name: 'new', role: 'lead', live: true, queue: [] },
    { name: 'worker', role: 'worker', live: true, queue: [] },
  ], cards: [], queues: {}, sent: [], pinned: {} };
}
function mockChat(t, items = []) { t.mock.method(chat, 'chatWithSnapshot', async () => ({ result: { items } })); }
const message = (id, session, type, n, text = id) => ({ id, session, type, at: at(n), text });
async function hubFixture() {
  const hub = new Hub({ stateDir: await makeDir('history-') });
  await hub.state.init(); hub.deliver = async () => {};
  const record = thread(); await hub.state.save(record);
  return { hub, record };
}

test('predecessor and successor history pages include card decisions without gaps', async t => {
  const record = thread();
  mockChat(t, [message('a', 'old', 'human', 1), message('b', 'old', 'assistant', 2), message('c', 'new', 'human', 4), message('d', 'new', 'assistant', 6, 'x'.repeat(4001)), message('hidden', 'worker', 'assistant', 3), message('tool', 'new', 'tool', 3)]);
  record.cards = [{ id: 'one', kind: 'question', title: 'First', answered_action: 'picked', answered_value: 'yes', answered_at: at(3) }, { id: 'two', kind: 'offer', title: 'Second', answered_action: 'picked', answered_value: 'no', answered_at: at(5) }];
  const hub = { threadBySession: async () => record };
  let before; const pages = [];
  do {
    const request = cli('history', [...(before ? ['--before', before] : []), '--limit', '2']);
    const page = await sessions.sessionRequest(hub, { ...request.body, calling_session: 'new' });
    pages.unshift(...page.items); before = page.next_before;
  } while (before);
  assert.deepEqual(pages.map(item => item.id), ['a', 'b', 'card:one', 'c', 'card:two', 'd']);
  assert.deepEqual(pages.map(item => item.who), ['user', 'lead', 'card', 'user', 'card', 'lead']);
  assert.equal(pages[5].text.length, 4000); assert.equal(pages[5].truncated, true);
});

test('durable history includes rows addressed to a lead without a session', async t => {
  const record = thread();
  mockChat(t, [{ to: 'old', type: 'human', at: at(1), text: 'durable', queue_id: 'queued' }, { to: 'worker', type: 'human', at: at(2), text: 'private', submit_id: 'hidden' }]);
  const items = (await threadHistory({}, record)).items;
  assert.deepEqual(items.map(item => [item.id, item.who, item.text]), [['queued', 'user', 'durable']]);
});

test('id-less human history rows have a stable content-derived identity', async t => {
  const record = thread();
  mockChat(t, [{ session: 'old', type: 'human', at: at(1), text: 'legacy' }]);
  const first = (await threadHistory({}, record)).items[0];
  const second = (await threadHistory({}, record)).items[0];
  assert.match(first.id, /^m:[0-9a-f]{16}$/);
  assert.equal(second.id, first.id);
  assert.equal(second.cursor, `${at(1)}|${first.id}`);
});

test('queued and nonqueued presses record decision time', async () => {
  const { hub, record } = await hubFixture();
  record.cards = [{ id: 'q', kind: 'question' }, { id: 'm', kind: 'merged' }]; await hub.state.save(record);
  const earliest = Date.now();
  assert.equal((await hub.press(record.id, 'q', { action: 'answered', value: 'yes' })).queued, true);
  assert.equal((await hub.press(record.id, 'm', { action: 'keep' })).queued, false);
  const saved = await hub.thread(record.id);
  for (const card of saved.cards) assert.ok(Date.parse(card.answered_at) >= earliest && Date.parse(card.answered_at) <= Date.now());
});

test('legacy decisions use matching queue then sent then creation ordering', async t => {
  const record = thread(); mockChat(t);
  record.cards = ['queue', 'sent', 'missing'].map((id, i) => ({ id, kind: 'question', text: id, answered_action: 'picked', answered_value: 'yes', created_at: at(i + 1) }));
  record.queues.old = [{ source: 'card', text: '[wc:assistant] [card queue] talk about: wrong', at: at(1) }, { source: 'card', text: '[wc:project-lead] [card queue] picked: yes', at: at(4) }];
  record.sent = [{ to: 'old', source: 'card', text: '[card sent] picked: yes', at: at(5) }];
  const items = (await threadHistory({}, record)).items;
  assert.deepEqual(items.map(item => [item.id, item.at, item.order_at]), [['card:missing', null, at(3)], ['card:queue', at(4), at(4)], ['card:sent', at(5), at(5)]]);
});

test('recheck and talk actions are excluded from history', async t => {
  const record = thread(); mockChat(t);
  record.cards = [{ id: 'a', answered_action: 'recheck', answered_at: at(1) }, { id: 'b', answered_action: 'talk about', answered_at: at(2) }, { id: 'c', answered_action: 'talk', answered_at: at(3) }, { id: 'd', answered_action: 'picked', answered_at: at(4) }];
  assert.deepEqual((await threadHistory({}, record)).items.map(item => item.id), ['card:d']);
});

test('worker and another thread lead cannot read history', async t => {
  mockChat(t, [message('private', 'old', 'human', 1)]);
  const one = thread(), two = { ...thread(), id: 'bbbbbbbbbbbb', sessions: [{ name: 'other', role: 'lead' }] };
  const hub = { threadBySession: async name => name === 'other' ? two : one };
  await assert.rejects(sessions.sessionRequest(hub, { action: 'history', calling_session: 'worker' }), e => e.status === 403 && e.message === 'history is for the thread lead');
  await assert.rejects(sessions.sessionRequest(hub, { action: 'history', calling_session: 'other', thread: one.id }), e => e.status === 403 && e.message === 'history is for the thread lead');
  assert.equal((await sessions.sessionRequest(hub, { action: 'history', calling_session: 'new' })).items.length, 1);
});

test('malformed history cursor is rejected', async t => {
  mockChat(t); const hub = { threadBySession: async () => thread() };
  await assert.rejects(sessions.sessionRequest(hub, { action: 'history', calling_session: 'new', before: 'broken' }), e => e.status === 400 && e.message === 'invalid cursor');
});

test('handoff history cursor points before the oldest recent message', async t => {
  const record = thread();
  record.sent = [{ to: 'old', source: 'user', queue_id: 'recent', at: at(5), text: 'recent' }];
  mockChat(t, [message('older', 'old', 'human', 1), message('recent', 'old', 'human', 5), message('later', 'new', 'assistant', 6)]);
  t.mock.method(chat, 'sessionTranscript', async () => '');
  // Expose the private builder in this test module without changing its production exports.
  const filename = require.resolve('../app/succession.js');
  const copy = new Module(filename, module); copy.filename = filename; copy.paths = Module._nodeModulePaths(path.dirname(filename));
  copy._compile(fs.readFileSync(filename, 'utf8') + '\nmodule.exports.testHandoffContext = handoffContext;', filename);
  const hub = { root: '/root' };
  const context = await copy.exports.testHandoffContext(hub, record, record.sessions[0]);
  assert.equal(context.history.before, `${at(5)}|recent`);
  assert.deepEqual((await threadHistory(hub, record, { before: context.history.before })).items.map(item => item.id), ['older']);
  record.sent[0].queue_id = 'missing';
  const fallback = await copy.exports.testHandoffContext(hub, record, record.sessions[0]);
  assert.equal(fallback.history.before, `${at(5)}|recent`);
  record.sent[0].at = at(9);
  const beyond = await copy.exports.testHandoffContext(hub, record, record.sessions[0]);
  assert.equal(beyond.history.before, null);
});

test('credential decline sorts after an earlier message', async t => {
  const record = thread();
  const card = { id: 'credential', kind: 'private_secret', created_at: at(1) };
  record.cards.push(card);
  record.private_secret_admissions = { a: { card_id: card.id, state: 'waiting' } };
  mockChat(t, [message('before', 'new', 'human', 2)]);
  require('../app/private-secrets.js').markCancelIntentLocked({}, record, card);
  const items = (await threadHistory({}, record)).items;
  assert.deepEqual(items.map(item => item.id), ['before', 'card:credential']);
  assert.equal(items[1].at, card.answered_at);
});

test('credential retraction sorts at its retraction time', async t => {
  const record = thread();
  const card = { id: 'credential', kind: 'private_secret', created_at: at(1) };
  record.cards.push(card);
  record.private_secret_admissions = { a: { card_id: card.id, state: 'waiting' } };
  mockChat(t, [message('before', 'new', 'human', 2)]);
  require('../app/private-secrets.js').markCancelIntentLocked({}, record, card, { retract: true, by: 'new' });
  const items = (await threadHistory({}, record)).items;
  assert.deepEqual(items.map(item => item.id), ['before', 'card:credential']);
  assert.equal(items[1].at, card.retracted_at);
});

test('recent messages count only chat and preserve complete text and attachment markers', async t => {
  const record = thread();
  const rows = Array.from({ length: 25 }, (_, i) => message(`m${i}`, 'new', i % 2 ? 'assistant' : 'human', i, `text ${i}`));
  rows[10].text = 'first\n  [attached: /invented folder/a b.txt]\nlast';
  rows[11].text = 'z'.repeat(4100);
  rows.push(...Array.from({ length: 30 }, (_, i) => ({ ...message(`card${i}`, 'new', 'human', 30 + i), card: true })));
  rows.push(message('worker', 'worker', 'assistant', 59));
  rows.push(message('decision', 'new', 'card', 59));
  rows.reverse();
  t.mock.method(chat, 'gatherDependencies', async () => ({ thread: record, sessionProved: [true, true] }));
  t.mock.method(chat, 'assembleChatFromDeps', () => ({ result: { items: rows } }));
  const result = await require('../app/history.js').recentMessages({}, record);
  assert.equal(result.incomplete, false);
  assert.equal(result.messages.length, 20);
  assert.equal(result.messages[0].text, 'text 5');
  assert.equal(result.messages[5].text, 'first\n[attachment]\nlast');
  assert.equal(result.messages[6].text, 'z'.repeat(4100));
  assert.equal(result.messages[19].text, 'text 24');
});

test('recent messages report an unproved lead transcript while retaining read messages', async t => {
  const record = thread();
  t.mock.method(chat, 'gatherDependencies', async () => ({ thread: record, sessionProved: [false, true] }));
  t.mock.method(chat, 'assembleChatFromDeps', () => ({ result: { items: [message('one', 'new', 'assistant', 1)] } }));
  assert.deepEqual(await require('../app/history.js').recentMessages({}, record), { messages: [{ at: at(1), who: 'lead', text: 'one' }], incomplete: true });
});

for (const failOld of [true, false]) {
  test(`recent messages prove real transcript reads (old fails: ${failOld})`, async () => {
    const record = thread();
    record.project = null;
    record.sessions = record.sessions.slice(0, 2).map(session => ({ ...session, cli: 'claude', ...(session.name === 'old' ? { ended_at: at(2) } : {}) }));
    const human = text => JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: at(1) }) + '\n';
    const raw = { old: human('old message'), new: human('new message') + human('[card example] picked: yes') };
    const hub = {
      readSnapshot: async () => record,
      state: { settings: async () => null },
      async call(_machine, route) {
        const name = route.includes('/old/') ? 'old' : 'new';
        if (name === 'old' && failOld) throw new Error('invented read failure');
        const data = raw[name];
        return { gen: 'g', start: 0, end: Buffer.byteLength(data), data };
      },
    };
    const deps = await chat.gatherDependencies(hub, record.id);
    assert.ok(chat.assembleChatFromDeps(hub, deps).result.items.some(item => item.card === true));
    const result = await require('../app/history.js').recentMessages(hub, record);
    assert.equal(result.incomplete, failOld);
    assert.deepEqual(result.messages.map(item => item.text).sort(), failOld ? ['new message'] : ['new message', 'old message']);
  });
}

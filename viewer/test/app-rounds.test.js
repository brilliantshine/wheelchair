'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const rounds = require('../app/rounds.js');
const { finishedRound, beforeRound2 } = require('./helpers/finished-round.js');
test('round boundaries follow card position and session creation', () => {
  const t = finishedRound({ imported: true });
  t.cards.push({ id: 'new', kind: 'idea', created_at: '2020-01-01' });
  t.sessions.push({ name: 'new-worker', role: 'worker', created_at: '2026-01-02T00:00:01Z' });
  assert.equal(rounds.number(t), 2);
  assert.deepEqual(rounds.currentCards(t).map(c => c.id), ['round-2', 'new']);
  assert.deepEqual(rounds.currentSessions(t).map(s => s.name), ['new-worker']);
  assert.equal(rounds.imported(t), null);
  t.imported.round = 2;
  assert.equal(rounds.imported(t), t.imported, 'an import that landed in this round applies to it');
  t.imported.round = 1;
  assert.equal(rounds.forCard(t, t.cards[0]), 1);
  assert.equal(rounds.forCard(t, t.cards.at(-1)), 2);
  assert.equal(rounds.forCard(t, { ...t.cards[0] }), 1, 'a copy counts as its card');
  assert.equal(rounds.forCard(t, { id: 'elsewhere' }), null);
  assert.equal(rounds.cardsOf(t, 1).length, t.cards.length - 2);
  assert.equal(rounds.at(t, '1900-01-01').n, 1);
  assert.equal(rounds.at(t, Date.parse(t.round.started_at)).n, 2);
  assert.equal(rounds.at(t, 'bad'), null);
  assert.equal(rounds.forSlug(t, 'first'), t.rounds[0]);
  assert.equal(rounds.forSlug(t, 'missing'), null);
});
test('legacy and freeze preserve facts without mutation', () => {
  const t = beforeRound2({ multiRepo: true, imported: true });
  const original = structuredClone(t);
  const entry = rounds.freeze(t, { title: 'Shipped', done_card: 'done', prs: [], tips: { primary: 'abc' }, ended_at: 'end' });
  assert.deepEqual(t, original);
  assert.equal(entry.first_card, 'offer');
  assert.equal(entry.gallery_current, 'gv-1');
  assert.equal(rounds.boundaryIndex(t), -1);
  assert.equal(rounds.currentCards(t).length, t.cards.length);
  assert.equal(rounds.currentSessions(t).length, 2);
  assert.equal(rounds.imported(t), t.imported);
});

test('two boundaries preserve card membership', () => {
  const t = finishedRound();
  t.cards.push({ id: 'second', kind: 'idea' });
  t.rounds.push(rounds.freeze(t, { title: 'Second', done_card: 'done-2', prs: [], tips: {}, ended_at: '2026-01-03T00:00:00Z' }));
  t.cards.push({ id: 'round-3', kind: 'round' }, { id: 'third', kind: 'idea' });
  t.round = { n: 3, card: 'round-3', started_at: '2026-01-03T00:00:00Z' };
  assert.deepEqual(rounds.cardsOf(t, 2).map(c => c.id), ['round-2', 'second']);
  assert.equal(rounds.forCard(t, t.cards.at(-1)), 3);
  assert.equal(rounds.forCard(t, t.cards[0]), 1);
});
test('fixture represents valid posted cards and a merged completion', () => {
  const { validate, fields } = require('../app/card.js');
  const { isMerged } = require('../app/completion-merges.js');
  const { resolveThreadStatus } = require('../app/status.js');
  const { matches } = require('../../machine/lib/thread-branch.js');
  for (const options of [{}, { multiRepo: true }, { imported: true }]) {
    const t = beforeRound2(options);
    for (const card of t.cards.filter(c => fields[c.kind])) {
      const input = Object.fromEntries(Object.keys(fields[card.kind]).filter(k => card[k] !== undefined).map(k => [k, k === 'mockups' ? card.mockups.request : card[k]]));
      assert.deepEqual(validate(card.kind, input).ok, true, `${card.kind}: ${JSON.stringify(validate(card.kind, input))}`);
    }
    assert.equal(isMerged(t), true);
    assert.equal(resolveThreadStatus(t).label, 'Merged');
    assert.ok(matches(t.branch, t.id));
    assert.ok(matches(finishedRound(options).branch, t.id));
  }
  assert.equal(rounds.imported({}), null);
  assert.notEqual(finishedRound().cards, finishedRound().cards);
});


test('round labels follow current completion and survive projection', () => {
  const { projectThread } = require('../app/polling.js');
  const first = beforeRound2();
  const done = first.cards.find(c => c.kind === 'done');
  done.retracted_at = '2026-01-02T00:00:00Z';
  assert.deepEqual(rounds.labels(first), {});
  delete done.retracted_at;
  assert.deepEqual(rounds.labels(first), { round_number: 1 });
  assert.deepEqual(rounds.labels(projectThread(first)), { round_number: 1 });
  const imported = beforeRound2({ imported: true });
  imported.cards = imported.cards.filter(c => c.kind !== 'done');
  assert.deepEqual(rounds.labels(imported), { round_number: 1 });
  const second = finishedRound();
  assert.deepEqual(rounds.labels(second), { round: { n: 2, title: 'Second round' }, round_number: 2 });
  delete second.round.title;
  assert.deepEqual(rounds.labels(projectThread(second)), { round: { n: 2, title: null }, round_number: 2 });
});

test('pending round fences helper starts and run requests before mutation', async () => {
  const { startSession } = require('../app/sessions.js');
  const { press } = require('../app/threads.js');
  const { exportReason } = require('../app/handoff.js');
  const { acceptCard } = require('../app/cards.js');
  const thread = beforeRound2();
  thread._round_start = { id: 'pending' };
  thread.cards.push({ id: 'cmd', kind: 'command', state: 'waiting' }, { id: 'approval', kind: 'approval' });
  const original = structuredClone(thread);
  let calls = 0;
  const hub = { thread: async () => thread, updateThread: async (_id, fn) => fn(thread), session: () => ({ role: 'lead', name: 'lead' }), client: new Proxy({}, { get: () => () => { calls++; } }) };
  const refused = error => error.status === 409 && error.message === 'a new round is starting';
  await assert.rejects(startSession(hub, thread, { role: 'worker' }), refused);
  await assert.rejects(press(hub, thread.id, 'cmd', { action: 'run' }), refused);
  await assert.rejects(press(hub, thread.id, 'approval', { action: 'start-building' }), refused);
  for (const kind of ['command', 'sudo']) await assert.rejects(acceptCard(hub, { thread_id: thread.id, session: 'lead', kind }), refused);
  assert.equal(exportReason(hub, thread), 'a new round is starting');
  assert.equal(calls, 0);
  assert.deepEqual(thread, original);
  // The same actions get past this check once the start is over.
  delete thread._round_start;
  const open = run => run().then(() => {}, error => assert.notEqual(error.message, 'a new round is starting'));
  await open(() => startSession(hub, thread, { role: 'worker' }));
  await open(() => press(hub, thread.id, 'cmd', { action: 'run' }));
  await open(() => press(hub, thread.id, 'approval', { action: 'start-building' }));
  for (const kind of ['command', 'sudo']) await open(() => acceptCard(hub, { thread_id: thread.id, session: 'lead', kind }));
  assert.notEqual(exportReason(hub, thread), 'a new round is starting');
});


test('round bases freeze per member and preserve old rounds', () => {
  const thread = { default_branch: 'main', multi_repo: { repos: [{ alias: 'one', default_branch: 'dev' }, { alias: 'two', default_branch: 'main' }] }, rounds: [{ n: 1 }, { n: 2, bases: { one: 'old', two: 'old' } }] };
  const bases = { one: 'dev', two: 'main' };
  assert.deepEqual(rounds.freeze(thread, { title: 'Finished' }).bases, bases);
  assert.deepEqual(rounds.basesOf(thread, thread.rounds[0]), bases);
  rounds.keepBases(thread);
  assert.deepEqual(thread.rounds[0].bases, bases);
  assert.deepEqual(thread.rounds[1].bases, { one: 'old', two: 'old' });
  assert.deepEqual(rounds.basesOf({ default_branch: 'main' }, {}), { primary: 'main' });
});


test('parseBases validates single and multi-repository branch choices', () => {
  const { parseBases } = require('../app/threads.js');
  const members = [{ alias: 'one' }, { alias: 'two' }];
  assert.deepEqual(parseBases({}, ['dev']), { primary: 'dev' });
  assert.deepEqual(parseBases(members, ['one:dev', 'two:main']), { one: 'dev', two: 'main' });
  for (const input of [['missing:dev'], ['dev'], ['one:wc/hidden'], ['one:dev', 'one:main']]) assert.throws(() => parseBases(members, input), { status: 400 });
});

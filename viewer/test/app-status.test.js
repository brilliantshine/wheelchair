'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const status = require('../app/status.js');
const { addCard, currentDone, retractCard } = require('../app/cards.js');
const { retractable } = require('../app/card.js');
const { donePr, donePrs } = require('../app/handoff.js');

const t1 = '2026-01-01T00:00:00Z';
const t2 = '2026-01-02T00:00:00Z';
const t3 = '2026-01-03T00:00:00Z';
const done = (extra = {}) => ({ kind: 'done', created_at: t2, pr_url: 'pr1', ...extra });
const progress = (stage, phase, extra = {}) => ({ kind: 'progress', stage, phase, created_at: t3, ...extra });
const key = (thread, plan) => status.resolveThreadStatus(thread, plan).key;

test('1–3: progress and plan precedence before done', () => {
  assert.equal(key({ slug: 'x', cards: [progress('verify', 'clean')] }, 'done'), 'verified');
  assert.equal(key({ slug: 'x', cards: [progress('build')] }, 'done'), 'building');
  assert.equal(key({ slug: 'x', cards: [progress('review')] }, 'planning'), 'planning');
  assert.equal(key({ cards: [progress('verify', 'checking')] }, 'done'), 'verifying');
  assert.equal(key({ slug: 'x' }, ''), 'idea');
  assert.equal(status.resolveThreadStatus({}, '').plan_status, null);
  const ready = status.resolveThreadStatus({ slug: 'x', cards: [progress('review', 'clean')] }, 'approved');
  assert.deepEqual([ready.key, ready.label, ready.group], ['ready', 'Ready to build', 'ready']);
  const review = status.resolveThreadStatus({ slug: 'x' }, 'ready-for-review');
  assert.deepEqual([review.key, review.label, review.group], ['review', 'Review', 'review']);
});

test('4: accepted done boundary ignores retracted, replaced and pre-import cards', () => {
  const accepted = done();
  assert.deepEqual({ key: key({ cards: [accepted] }), tone: status.resolveThreadStatus({ cards: [accepted] }).tone }, { key: 'done', tone: 'green' });
  for (const card of [done({ retracted_at: t3 }), done({ replaced: true })]) {
    assert.equal(status.doneBoundary({ cards: [card] }), null);
  }
  assert.equal(status.doneBoundary({ imported: { at: t2 }, cards: [done({ created_at: t1 })] }), null);
  const thread = { cards: [accepted, done({ pr_url: 'pr2', created_at: t3, retracted_at: t3 }), { kind: 'merged', pr_url: 'pr2', created_at: t3 }] };
  assert.equal(currentDone(thread), accepted);
  assert.equal(key(thread), 'done');
});

test('5: imported done and headless historical attribution', () => {
  const url = 'https://github.com/o/r/pull/1';
  const imported = { stage: 'done', at: t2, pr_url: url };
  assert.equal(key({ imported }), 'done');
  assert.equal(key({ imported, merge_noticed_url: url }), 'merged');
  assert.equal(key({ imported, cards: [{ kind: 'merged', pr_url: url, created_at: t1 }] }), 'done');
  assert.equal(key({ imported, cards: [{ kind: 'merged', pr_url: url, created_at: t3 }] }), 'merged');
  assert.equal(key({ imported, merge_noticed_url: url, cards: [progress('verify', 'clean')] }), 'verified');
});

test('6: multi-repo historical coverage and observed heads', () => {
  const completion = require('../app/completion-merges');
  const prs = [{ repo: 'secondary', pr_url: 'https://github.com/o/s/pull/2' }, { repo: 'primary', pr_url: 'https://github.com/o/r/pull/1' }];
  const thread = { multi_repo: { primary: 'primary' }, cards: [done({ prs, pr_url: undefined, head: 'composite' })] };
  const merged = { kind: 'merged', created_at: t3, prs: [prs[0]] };
  assert.equal(key({ ...thread, cards: [...thread.cards, merged] }), 'done');
  merged.prs.push(prs[1]);
  assert.equal(key({ ...thread, cards: [...thread.cards, merged] }), 'merged');
  const headed = { ...thread, cards: [done({ prs: prs.map(p => ({ ...p, head: 'abc' })), pr_url: undefined, head: 'composite' }), merged] };
  const snap = completion.canonical(headed);
  assert.equal(key(headed), 'done');
  assert.equal(completion.match(snap, prs.map(p => ({ pr_url: p.pr_url, state: 'MERGED' }))).merged, false);
  completion.record(headed, snap, prs.map(p => ({ pr_url: p.pr_url, state: 'MERGED', head: 'abc' })));
  assert.equal(key(headed), 'merged');
  headed.cards.push(progress('verify', 'clean'));
  assert.equal(key(headed), 'verified');
});

test('7: needs selection, titles and amber tone', () => {
  const cards = [
    { id: 's', kind: 'sudo', state: 'waiting' }, { id: 'c', kind: 'command', state: 'starting' },
    { id: 'p', kind: 'permit', pr_number: 12 }, { id: 'r', kind: 'reach' },
    { id: 'q', kind: 'question', question: 'Which?' }, { id: 'a', kind: 'approval' },
    { kind: 'needs', title: 'Help' }, { kind: 'merged' }, { kind: 'sudo', state: 'starting' },
    { kind: 'command', state: 'done' }, { kind: 'needs', answered: true },
    { kind: 'needs', replaced: true }, { kind: 'needs', retracted_at: t1 },
  ];
  assert.deepEqual(status.collectNeeds({ id: 'thread', cards }).map((c) => c.title), ['Run as root?', 'Run a command?', 'Push to #12?', 'Allow cross-project message?', 'Which?', 'Approval', 'Help']);
  assert.deepEqual([status.resolveThreadStatus({ cards }).needs_you, status.resolveThreadStatus({ cards }).tone], [true, 'amber']);
});

test('canonical status counts open needs cards', () => {
  assert.equal(status.resolveThreadStatus({}).needs_count, 0);
  assert.equal(status.resolveThreadStatus({ cards: [{ kind: 'merged' }] }).needs_count, 0);
  const cards = [{ kind: 'needs' }, { kind: 'question' }];
  assert.equal(status.resolveThreadStatus({ cards: cards.slice(0, 1) }).needs_count, 1);
  assert.equal(status.resolveThreadStatus({ cards }).needs_count, 2);
});

test('8: after-done progress and retraction', () => {
  for (const [stage, phase, expected] of [['build', null, 'building'], ['verify', 'checking', 'verifying'], ['verify', 'clean', 'verified']]) {
    const p = progress(stage, phase); const thread = { cards: [done(), p], pinned: { progress: p } };
    assert.equal(key(thread), expected);
    retractCard(p, 'lead', 'dropped');
    assert.equal(key(thread), 'done');
  }
  assert.equal(key({ cards: [progress('build', null, { created_at: t2 }), done()] }), 'done');
});

test('9: any active role works unless archived or handed off', () => {
  for (const role of ['sub-lead', 'verifier', 'reviewer', 'mapper']) {
    const thread = { sessions: [{ role, live: true, ready: true, turn_ended: false }] };
    assert.equal(status.isWorking(thread), true);
    assert.equal(status.isWorking({ ...thread, archived: true }), false);
    assert.equal(status.isWorking({ ...thread, handed_off: true }), false);
  }
  assert.equal(status.isWorking({ sessions: [{ live: true, ready: true, turn_ended: true }] }), false);
});

test('10: card foundations and handoff ignore retracted done', () => {
  const p = { id: 'p', kind: 'progress' };
  assert.equal(retractable({ cards: [p] }, 'p').ok, true);
  const thread = { cards: [p], pinned: { progress: p }, pr_states: { pr1: 'MERGED', pr2: 'OPEN', old: 'MERGED' } };
  addCard(thread, { kind: 'done', prs: [{ pr_url: 'pr1' }, { pr_url: 'pr2' }], head: 'h' });
  assert.equal(thread.pinned.progress, undefined);
  assert.deepEqual(thread.pr_states, {});
  assert.equal(thread.pr_states_head, 'h');
  thread.pinned.progress = p;
  addCard(thread, { kind: 'merged' });
  assert.equal(thread.pinned.progress, p);
  assert.equal(donePr({ cards: [done(), done({ pr_url: 'pr2', retracted_at: t3 })] }), 'pr1');
  const multi = { multi_repo: { primary: 'a', repos: [] }, cards: [done({ prs: [{ repo: 'a', pr_url: 'pr1' }] }), done({ prs: [{ repo: 'a', pr_url: 'pr2' }], retracted_at: t3 })] };
  assert.deepEqual(donePrs(multi), ['pr1']);
});

test('special threads suppress stages but retain needs and working', () => {
  for (const marker of [{ assistant: true }, { project_lead: true }, { package: {} }, { stub: {} }]) {
    const result = status.resolveThreadStatus({ ...marker, cards: [{ kind: 'needs' }, { kind: 'question' }, done()] }, 'done');
    assert.deepEqual([result.key, result.tone, result.done, result.plan_status], [null, 'amber', false, null]);
    assert.equal(result.needs_count, 2);
  }
});

test('completion identity and pending evidence stay scoped across replacement', () => {
  const c = require('../app/completion-merges');
  const url = 'https://github.com/o/r/pull/1';
  const older = { kind: 'done', pr_url: url, head: 'a', at: t1 };
  const thread = { cards: [older] };
  const first = c.canonical(thread);
  thread._completion_pending = [first];
  thread.cards.push({ kind: 'done', id: 'new', pr_url: url, head: 'b', at: t2 });
  assert.equal(c.watchers({ cards: [older, { kind: 'done', pr_url: 'broken', at: t2 }] })[0].identity, first.identity);
  assert.equal(c.record(thread, first, [{ pr_url: url, state: 'MERGED', head: 'a' }]).merged, true);
  assert.equal(c.pending(thread).length, 0);
  assert.equal(c.isMerged(thread), false);
  assert.equal(c.match(c.canonical(thread), [{ pr_url: url, state: 'MERGED', head: 'a' }]).anyMismatch, true);
});


test('completion evidence retains observations and attribution respects boundary and complete heads', () => {
  const c = require('../app/completion-merges');
  const a = 'https://github.com/o/a/pull/1', b = 'https://github.com/o/b/pull/2';
  const thread = { cards: [{ kind: 'done', id: 'a', at: t1, prs: [{ pr_url: a, head: 'a' }, { pr_url: b, head: 'b' }] }] };
  const snap = c.canonical(thread);
  const obs = [{ pr_url: a, state: 'MERGED', head: 'wrong' }, { pr_url: b, state: 'MERGED' }];
  const result = c.record(thread, snap, obs);
  assert.equal(result.anyMismatch, true); assert.equal(result.conflict, false); assert.equal(result.pending, true);
  assert.deepEqual(c.evidence(thread, snap).observations, obs);
  assert.equal(c.match(snap, [obs[0], { ...obs[1], head: 'b' }]).conflict, true);
  const first = { kind: 'done', id: 'first', at: t1, pr_url: a };
  const second = { kind: 'done', id: 'second', at: t2, pr_url: a };
  const history = { cards: [first, second, { kind: 'merged', at: t3, pr_url: a }], merge_noticed_url: a, merge_noticed_at: t3 };
  assert.equal(c.historicalCard(history, c.snapshot(history, first, 0)), false);
  assert.equal(c.isMerged(history, c.snapshot(history, first, 0)), false);
  assert.equal(c.historicalCard(history, c.canonical(history)), true);
  history.cards[2].prs = [{ pr_url: a }, { pr_url: b }];
  assert.equal(c.historicalCard(history, c.canonical(history)), false);
  first.replaced = true;
  assert.deepEqual(c.watchers({ imported: { at: t2, pr_url: b }, cards: [first] }).map(s => s.prs[0].pr_url), [b]);
});


test('undated historical records ignore unrelated completions but reject reused URLs', () => {
  const c = require('../app/completion-merges');
  const a = 'https://github.com/o/a/pull/1', b = 'https://github.com/o/b/pull/2';
  const first = { kind: 'done', id: 'a', at: t1, pr_url: a };
  const other = { kind: 'done', id: 'b', at: t2, pr_url: b };
  const thread = { cards: [first, other, { kind: 'merged', pr_url: a }], merge_noticed_url: a };
  const snap = c.snapshot(thread, first, 0);
  assert.equal(c.historicalCard(thread, snap), true);
  assert.equal(c.isMerged(thread, snap), true);
  thread.cards.push({ kind: 'done', id: 'reuse', at: t3, pr_url: a });
  assert.equal(c.historicalCard(thread, snap), false);
  assert.equal(c.isMerged(thread, snap), false);
});

test('finished rounds do not supply current status or merge evidence', () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const status = require('../app/status.js');
  const completion = require('../app/completion-merges.js');
  const polling = require('../app/polling.js');
  const thread = finishedRound({ imported: true });
  thread.pinned.progress = thread.cards.find(c => c.id === 'progress');
  assert.equal(completion.canonical(thread), null);
  assert.equal(status.activeProgress(thread), null);
  assert.equal(status.resolveThreadStatus(thread, null).key, 'idea');
  assert.equal(status.resolveThreadStatus(polling.projectThread(thread), null).key, 'idea');
  thread.round.work = 'fix';
  assert.equal(status.resolveThreadStatus(thread, null).key, 'building');
  assert.equal(status.resolveThreadStatus(polling.projectThread(thread), null).key, 'building');
});

test('needs are scoped to the current round while old broken checks retain their Done', () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const thread = finishedRound();
  const boundary = thread.cards.findIndex(c => c.id === 'round-2');
  const question = { id: 'old-question', kind: 'question', question: 'Old?' };
  const need = { id: 'old-need', kind: 'needs', title: 'Old need' };
  thread.cards.splice(boundary, 0, question, need);
  const check = thread.cards.find(c => c.id === 'check');
  check.steps[0].agent = 'broken';
  assert.deepEqual(status.collectNeeds(thread), []);
  assert.equal(require('../app/follow-through-consent.js').currentCheckDone(thread, check)?.id, 'done');
  thread.cards.push({ ...question, id: 'new-question' }, { ...need, id: 'new-need' });
  assert.deepEqual(status.collectNeeds(thread).map(c => c.card_id), ['new-question', 'new-need']);
});

test('polling preserves round state and status facts in both rounds', () => {
  const { beforeRound2, finishedRound } = require('./helpers/finished-round.js');
  const { projectThread } = require('../app/polling.js');
  const rounds = require('../app/rounds.js');
  for (const thread of [beforeRound2(), finishedRound()]) {
    thread.next_round = { title: 'Next', work: 'plan', summary: 'Later' };
    const projected = projectThread(thread);
    for (const key of ['round', 'rounds', 'next_round']) assert.deepEqual(projected[key], thread[key]);
    assert.deepEqual(status.resolveThreadStatus(projected, null), status.resolveThreadStatus(thread, null));
    assert.deepEqual(status.collectNeeds(projected), status.collectNeeds(thread));
    assert.deepEqual(rounds.labels(projected), rounds.labels(thread));
  }
});

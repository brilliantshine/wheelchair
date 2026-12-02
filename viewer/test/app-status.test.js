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

test('5: imported done, merge evidence and subsequent progress', () => {
  const imported = { stage: 'done', at: t2, pr_url: 'pr1' };
  assert.equal(key({ imported }), 'done');
  assert.equal(key({ imported, merge_noticed_url: 'pr1' }), 'merged');
  assert.equal(key({ imported, cards: [{ kind: 'merged', pr_url: 'pr1', created_at: t1 }] }), 'done');
  assert.equal(key({ imported, cards: [{ kind: 'merged', pr_url: 'pr1', created_at: t3 }] }), 'merged');
  for (const [stage, phase, expected] of [['build', null, 'building'], ['verify', 'checking', 'verifying'], ['verify', 'clean', 'verified']]) {
    assert.equal(key({ imported, cards: [progress(stage, phase)] }), expected);
  }
});

test('6: merged evidence and multi-repo primary and coverage', () => {
  const prs = [{ repo: 'secondary', pr_url: 'pr2' }, { repo: 'primary', pr_url: 'pr1' }];
  const thread = { multi_repo: { primary: 'primary' }, cards: [done({ prs, pr_url: undefined, head: 'h' })] };
  assert.equal(status.doneBoundary(thread).pr_url, 'pr1');
  assert.equal(key({ ...thread, merge_noticed_url: 'pr1', merge_noticed_at: t1 }), 'done');
  assert.equal(key({ ...thread, merge_noticed_url: 'pr1', merge_noticed_at: t3 }), 'merged');
  assert.equal(key({ ...thread, pr_states_head: 'h', pr_states: { pr1: 'MERGED', pr2: 'MERGED' } }), 'merged');
  const merged = { kind: 'merged', created_at: t3, prs: [{ pr_url: 'pr1' }] };
  assert.equal(key({ ...thread, cards: [...thread.cards, merged] }), 'done');
  merged.prs.push({ pr_url: 'pr2' });
  const result = status.resolveThreadStatus({ ...thread, cards: [...thread.cards, merged] });
  assert.deepEqual([result.key, result.tone, result.needs_you], ['merged', 'green', false]);
  assert.equal(key({ cards: [done(), { kind: 'merged', created_at: t3, pr_url: 'pr1' }] }), 'merged');
  assert.equal(status.doneBoundary({ cards: [done({ prs, pr_url: undefined }), done({ prs, replaced: true })] }).pr_url, 'pr2');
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
  assert.deepEqual(thread.pr_states, { pr1: 'MERGED' });
  assert.equal(thread.pr_states_head, 'h');
  thread.pinned.progress = p;
  addCard(thread, { kind: 'merged' });
  assert.equal(thread.pinned.progress, undefined);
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

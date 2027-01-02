'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { orderGroups, groupSignals, classifyPackage, isReopenedMerge } = require('../pages/thread-list-rules');

const open = (id, fields = {}) => ({ id, sessions: [{ role: 'lead' }], ...fields });
const item = (id, state = 'open', fields = {}) => ({ item_id: id, thread_id: id, state, owned: state === 'open', ...fields });
const index = threads => new Map(threads.map(t => [t.id, t]));

test('projects order by disambiguated name and canonical key independently of input order and activity', () => {
  const groups = [
    { label: 'zeta', key: '["home","/zeta"]', working: true, user_at: '2027-01-02' },
    { label: 'ALPHA', key: '["other","/alpha"]', working: true },
    { label: 'alpha', key: '["home","/alpha"]', working: false },
    { label: 'Bravo · host', key: '["host","/Bravo"]' },
  ];
  const expected = [groups[2], groups[1], groups[3], groups[0]];
  assert.deepEqual(orderGroups(groups), expected);
  groups[2].working = true;
  groups[2].user_at = '2027-01-03';
  groups[0].working = false;
  assert.deepEqual(orderGroups([...groups].reverse()), expected);
  assert.equal(groups[0].label, 'zeta');
});

test('project active counts open ordinary and package work and excludes special and finished rows', () => {
  const ordinary = open('ordinary');
  const returned = open('returned', { done_card: true, status: { done: true, merged: true, key: 'building' } });
  const done = open('done', { done_card: true, status: { done: true, key: 'done' } });
  const merged = open('merged', { status: { done: true, merged: true, key: 'merged' } });
  const archived = open('archived', { archived: true });
  const stub = { id: 'stub', stub: true, ready: true, sessions: [] };
  const unstarted = { id: 'unstarted', sessions: [] };
  const member = open('member');
  const doneMember = { ...done, id: 'done-member' };
  const coordinator = open('coordinator', { package: { items: [
    item('member'), item('stub'), item('archived', 'archived'), item(doneMember.id, 'open', { stage: 'done' }),
  ] } });
  const assistant = open('assistant', { assistant: true });
  const lead = open('lead', { project_lead: true });
  const members = [ordinary, returned, done, merged, archived, stub, unstarted, coordinator, assistant];
  assert.deepEqual(groupSignals(members, lead, index([...members, member, doneMember])), { active: 4, attention: 0, working: false, signal: '' });
});

test('attention counts distinct non-archived rows across folds and takes precedence over working', () => {
  const member = open('member', { status: { needs_you: true, needs_count: 3, working: true } });
  const archived = open('archived', { archived: true, status: { needs_you: true, working: true } });
  const lead = open('lead', { project_lead: true, status: { needs_you: true } });
  const pkg = open('coordinator', { status: { needs_you: true }, package: { items: [item('member'), item('member'), item('archived', 'archived')] } });
  const working = open('working', { status: { working: true } });
  const byId = index([member, archived]);
  assert.deepEqual(groupSignals([pkg, working], lead, byId), { active: 2, attention: 3, working: true, signal: 'attention' });
  assert.deepEqual(groupSignals([working], null, byId), { active: 1, attention: 0, working: true, signal: 'working' });
});

test('package sections keep roadmap order and visibility exceptions leave active counts alone', () => {
  const threads = [
    open('active'),
    open('reopened', { status: { done: true, key: 'verifying' } }),
    open('awaiting', { status: { done: true, key: 'merged' } }),
    open('done', { done_card: true, status: { done: true, key: 'done' } }),
    open('current', { archived: true }),
    { id: 'blocked', stub: true, depends_on_parent: true, ready: false },
    { id: 'ask', stub: true, ready: true, status: { needs_you: true } },
    { id: 'ready', stub: true, ready: true },
    open('away', { handed_off: {} }),
  ];
  const items = [
    item('away', 'away'), item('ready'), item('reopened', 'merged', { owned: true, stage: 'verifying' }),
    item('dependency', 'waiting', { waiting_on: 1 }), item('current', 'archived'), item('blocked'),
    item('merged', 'merged'), item('active'), item('stopped', 'stopped'), item('ask'), item('done', 'open', { stage: 'done' }),
    item('awaiting', 'merged', { owned: true, stage: 'awaiting_done' }),
  ];
  const byId = index(threads);
  const ids = rows => rows.map(row => row.item_id);
  const { visible, hidden, counts } = classifyPackage(items, byId, 'current');
  assert.deepEqual(ids(visible), ['reopened', 'current', 'active', 'ask', 'done', 'awaiting']);
  assert.deepEqual(ids(hidden.waiting), ['dependency', 'blocked']);
  assert.deepEqual(ids(hidden.done), ['merged']);
  assert.deepEqual(ids(hidden.other), ['away', 'ready', 'stopped']);
  assert.deepEqual(counts, { active: 4, waiting: 2, done: 2, other: 4 });
  assert.equal(visible.length + Object.values(hidden).flat().length, items.length);
  assert.ok(isReopenedMerge(items[2], byId.get('reopened')));
  assert.ok(isReopenedMerge(items.at(-1), byId.get('awaiting')));
  assert.equal(isReopenedMerge({ ...items[2], owned: false }, byId.get('reopened')), false);
  assert.equal(isReopenedMerge(items[2], { ...byId.get('reopened'), archived: true }), false);
});

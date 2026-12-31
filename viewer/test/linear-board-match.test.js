'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../app/linear-board/match');

const states = [
  { id: 's2', type: 'started', position: 2 }, { id: 's1', type: 'started', position: 1 },
  { id: 'u', type: 'unstarted', position: 1 }, { id: 'b', type: 'backlog', position: 1 }
];
const lanes = { active: 's1', up_next: 'u', backlog: 'b', someday: null };
const groups = [{ id: 'g1', name: ' Alpha ' }, { id: 'g2', name: 'Beta' }, { id: 'g3', name: 'Local' }];
const labels = [
  { id: 'workspace', name: 'alpha', team_id: null },
  { id: 'team', name: ' ALPHA ', team_id: 't1' },
  { id: 'other', name: 'Alpha', team_id: 't2' },
  { id: 'group', name: 'Beta', team_id: 't1', is_group: true },
  { id: 'beta', name: 'beta', team_id: 't1' },
  { id: 'extra', name: 'unrelated', team_id: 't1' }
];
const matching = m.matchingLabels(groups, labels, 't1');

test('1 defaults choose the lowest position and leave missing types unmatched', () => {
  assert.deepEqual(m.defaultLanes(states), lanes);
  assert.deepEqual(m.defaultLanes([]), { active: null, up_next: null, backlog: null, someday: null });
});

test('2 chosen states override their type', () => {
  assert.equal(m.laneForState(states[0], { ...lanes, someday: 's2' }), 'someday');
});

test('3 state types and unknown states map to lanes', () => {
  for (const [type, lane] of Object.entries({ started: 'active', unstarted: 'up_next', backlog: 'backlog', triage: 'backlog', completed: 'backlog', canceled: 'backlog', duplicate: 'backlog', mystery: 'backlog' })) {
    assert.equal(m.laneForState({ id: 'x', type }, lanes), lane);
  }
  assert.equal(m.laneForState(null, lanes), 'backlog');
  assert.equal(m.stateForLane('active', lanes), 's1');
  assert.equal(m.stateForLane('someday', lanes), null);
});

test('4 moving In Review to Active sends nothing', () => {
  assert.equal(m.laneMove({ lane: 'active', lanes, heading_state: states[0], status: 'open' }), null);
  assert.equal(m.laneMove({ lane: 'up_next', lanes, heading_state: states[0], status: 'open' }), 'u');
});

test('5 unmatched lanes and finished or deleted issues send nothing', () => {
  for (const status of ['done', 'cancelled', 'deleted']) {
    assert.equal(m.laneMove({ lane: 'active', lanes, heading_state: states[2], status }), null);
  }
  assert.equal(m.laneMove({ lane: 'someday', lanes, heading_state: states[2], status: 'open' }), null);
});

test('6 followed issues must be mine, open and in scope', () => {
  const record = { team_id: 't1', project_id: 'p1', assignee_id: 'me', creator_id: 'other' };
  const options = { me: 'me', follow: { kind: 'team', id: 't1' } };
  assert.equal(m.isFollowed(record, states[0], options), true);
  assert.equal(m.isFollowed({ ...record, assignee_id: 'other', creator_id: 'me' }, states[0], options), true);
  assert.equal(m.isFollowed({ ...record, assignee_id: 'other' }, states[0], options), false);
  assert.equal(m.isFollowed(record, { type: 'completed' }, options), false);
  assert.equal(m.isFollowed({ ...record, archived_at: 'date' }, states[0], options), false);
  assert.equal(m.isFollowed({ ...record, trashed: true }, states[0], options), false);
  assert.equal(m.isFollowed({ ...record, team_id: 't2' }, states[0], options), false);
  assert.equal(m.isFollowed(record, states[0], { ...options, follow: { kind: 'project', id: 'p2' } }), false);
  assert.equal(m.isFollowed(record, states[0], { ...options, follow: null }), false);
  assert.equal(m.isInScope({ ...record, team_id: 't2' }, options.follow), false);
  assert.equal(m.isInScope(record, { kind: 'project', id: 'p2' }), false);
  assert.equal(m.isInScope(record, { kind: 'project', id: 'p1' }), true);
});

test('7 usable labels honor team priority, groups, case and spaces', () => {
  assert.equal(m.labelForCategory('alpha', labels, 't1').id, 'team');
  assert.equal(m.labelForCategory('alpha', labels, 't3').id, 'workspace');
  assert.equal(m.labelForCategory('beta', labels.filter(x => x.id !== 'beta'), 't1'), null);
  assert.deepEqual(matching, [{ group_id: 'g1', label_id: 'workspace' }, { group_id: 'g1', label_id: 'team' }, { group_id: 'g2', label_id: 'beta' }]);
  assert.deepEqual(m.seenLabelIds({ label_ids: ['extra', 'team', 'workspace'] }, matching), ['workspace', 'team']);
});

test('8 category moves touch only matching labels and skip the existing result', () => {
  const args = { group_id: 'g2', matching, labels, groups, team_id: 't1', heading_label_ids: ['workspace', 'team', 'extra'], status: 'open' };
  assert.deepEqual(m.labelMove(args), { target_label_ids: ['beta'], add_label_ids: ['beta'], remove_label_ids: ['workspace', 'team'] });
  assert.deepEqual(m.labelMove({ ...args, group_id: 'g3' }), { target_label_ids: [], add_label_ids: [], remove_label_ids: ['workspace', 'team'] });
  assert.equal(m.labelMove({ ...args, heading_label_ids: ['beta', 'extra'] }), null);
  assert.equal(m.labelMove({ ...args, status: 'done' }), null);
});

test('9 changed labels preserve matching and local categories or choose board order', () => {
  const place = (current, before, now) => m.groupFromLabels({ current, before, now, matching });
  assert.equal(place('g3', ['team'], ['team']), 'g3');
  assert.equal(place('g3', ['beta'], ['beta', 'extra']), 'g3');
  assert.equal(place('g2', ['team'], ['team', 'beta']), 'g2');
  assert.equal(place(null, [], ['beta', 'team']), 'g1');
  assert.equal(place('g1', ['team'], []), null);
  assert.equal(place('g3', ['team'], []), 'g3');
  assert.equal(m.groupForNewCard({ now: ['beta', 'team'], matching }), 'g1');
  assert.equal(m.groupForNewCard({ now: [], matching }), null);
});

test('10 taking on assigns me and uses the thread lane without moving back', () => {
  const take = (state, lane, map = lanes) => m.takeOn({ record: {}, state, lane, lanes: map, me: 'me' });
  assert.deepEqual(take(states[3], 'active'), { assignee_id: 'me', state_id: 's1' });
  assert.deepEqual(take(states[3], 'up_next'), { assignee_id: 'me', state_id: 'u' });
  assert.deepEqual(take(states[2], 'up_next'), { assignee_id: 'me' });
  assert.deepEqual(take(states[0], 'up_next'), { assignee_id: 'me' });
  assert.deepEqual(take(states[3], 'someday'), { assignee_id: 'me' });
  assert.deepEqual(take({ id: 'chosen', type: 'unstarted' }, 'up_next', { ...lanes, active: 'chosen' }), { assignee_id: 'me' });
  assert.deepEqual(take(states[0], 'active', { ...lanes, someday: 's2' }), { assignee_id: 'me', state_id: 's1' });
  for (const [record, state] of [[{}, { type: 'completed' }], [{}, { type: 'canceled' }], [{ archived_at: 'date' }, states[2]], [{ trashed: true }, states[2]]]) {
    assert.equal(m.takeOn({ record, state, lane: 'active', lanes, me: 'me' }), null);
  }
});

test('11 missing labels report none, some and all teams', () => {
  const teams = [{ id: 't1', name: 'One' }, { id: 't2', name: 'Two' }];
  assert.deepEqual(m.missingLabels(groups, labels, teams), [
    { group_id: 'g1', missing_label_in: [], missing_everywhere: false },
    { group_id: 'g2', missing_label_in: ['Two'], missing_everywhere: false },
    { group_id: 'g3', missing_label_in: ['One', 'Two'], missing_everywhere: true }
  ]);
});

test('12 issue status covers state types, archive and trash', () => {
  for (const type of ['started', 'unstarted', 'backlog', 'triage', 'unknown']) assert.equal(m.issueStatus({}, { type }), 'open');
  assert.equal(m.issueStatus({}, { type: 'completed' }), 'done');
  for (const type of ['canceled', 'duplicate']) assert.equal(m.issueStatus({}, { type }), 'cancelled');
  assert.equal(m.issueStatus({ archived_at: 'date' }, { type: 'started' }), 'done');
  assert.equal(m.issueStatus({ archived_at: 'date' }, { type: 'duplicate' }), 'cancelled');
  assert.equal(m.issueStatus({ trashed: true }, { type: 'completed' }), 'deleted');
});

test('finish selects the first matching state and prefers the configured active state', () => {
  const choices = [...states, { id: 'done-late', type: 'completed', position: 5 },
    { id: 'done-first', type: 'completed', position: 1 }, { id: 'cancel', type: 'canceled', position: 1 }];
  assert.equal(m.finishState(choices, { ...lanes, active: 's2' }, 'started'), 's2');
  assert.equal(m.finishState(choices, { ...lanes, active: 'missing' }, 'started'), 's1');
  assert.equal(m.finishState(choices, lanes, 'completed'), 'done-first');
  assert.equal(m.finishState(choices, lanes, 'canceled'), 'cancel');
  assert.equal(m.finishState(states, lanes, 'completed'), null);
});

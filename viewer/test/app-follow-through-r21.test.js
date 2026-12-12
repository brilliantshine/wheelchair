'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const { api, card, close, event, setup, thread } = require('./helpers/app.js');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { const value = await fn(); if (value) return value; await delay(25); }
  assert.fail('timed out');
}
async function fixture(fn) {
  const c = await setup({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: c.state });
  try {
    const made = await thread(c), id = made.id, lead = made.sessions[0].name;
    const group = await api(c, '/boards/groups', { method: 'POST', body: { project: made.project, name: 'Exports' } });
    assert.equal(group.status, 201);
    const f = { c, hub, id, lead };
    f.post = (name, value) => card(c, id, name, value);
    f.say = text => api(c, `/threads/${id}/messages`, { method: 'POST', body: { text } });
    f.press = (qid, value) => api(c, `/threads/${id}/cards/${qid}/press`, { method: 'POST', body: { action: 'picked', value } });
    f.read = () => hub.thread(id);
    f.count = async () => (await hub.state.allThreads()).filter(t => t.parent === id).length;
    f.restart = async () => {
      c.machine.sessions.get(lead).running = false;
      return until(async () => { await hub.pollDead(); const r = await api(c, `/threads/${id}/restart`, { method: 'POST', body: {} }); return r.status === 201 && r.body.name; });
    };
    await fn(f);
  } finally { await close(c); }
}
const stub = { title: 'Export follow-up', summary: 'Move the dashboard export scope from the parent plan', depends_on_parent: true, commits: ['a'.repeat(40)], group: 'Exports' };
const details = `Title: "Export follow-up"\nSummary: "Move the dashboard export scope from the parent plan"\nDepends on parent: yes\nCommits: ["${'a'.repeat(40)}"]\nGroup: "Exports"`;
const labels = { split: 'Split it off', replacement: 'Open a replacement thread', proposal: 'Open a follow-up' };
function question(type, metadata = true, consequence = details) {
  return { kind: 'question', fits: 'Review', question: 'What should happen to export?', options: [{ id: 'yes', label: labels[type], consequence }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope', ...(metadata ? { review_stub: { type, option: 'yes', stub } } : {}) };
}
const effect = id => ({ kind: 'stub', ...stub, review_approval: id });
const ok = (r, status) => assert.equal(r.status, status, JSON.stringify(r.body));

for (const type of ['split', 'replacement', 'proposal']) test(`HTTP ${type}: exact saved choice survives chat and a lead replacement`, () => fixture(async f => {
  ok(await f.say('Please explain the current plan.'), 202);
  const q = await f.post(f.lead, question(type)); ok(q, 202);
  ok(await f.post(f.lead, effect(q.body.id)), 422);
  ok(await f.say('What is the status?'), 202);
  ok(await f.press(q.body.id, labels[type]), 202);
  ok(await f.post(f.lead, { ...effect(q.body.id), summary: 'different scope' }), 422);
  assert.equal(await f.count(), 0);
  const next = await f.restart();
  ok(await f.post(f.lead, effect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
  ok(await f.post(next, effect(q.body.id)), 202);
  assert.equal(await f.count(), 1);
  const childCard = (await f.read()).cards.find(item => item.kind === 'stub' && item.thread_id);
  for (const key of ['title', 'summary', 'depends_on_parent', 'commits', 'group']) assert.deepEqual(childCard[key], stub[key]);
  ok(await f.post(next, effect(q.body.id)), 422);
  assert.equal(await f.count(), 1);
  for (const route of ['/threads', '/threads?view=list', `/threads/${f.id}/chat`]) {
    const view = await api(f.c, route);
    ok(view, 200);
    assert.doesNotMatch(JSON.stringify(view.body), /review_stub|_review_press|_review_child/);
    if (route === '/threads') {
      const visible = view.body.threads.find(item => item.id === f.id).cards.find(item => item.id === q.body.id);
      assert.equal(visible.options[0].consequence, details);
    }
  }
}));

test('HTTP declines and unrelated chat do not authorize a child', () => fixture(async f => {
  ok(await f.say('How is it going?'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...stub }), 422);
  const q = await f.post(f.lead, question('split')); ok(q, 202);
  ok(await f.press(q.body.id, 'Keep it here'), 202);
  ok(await f.post(f.lead, effect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
}));

test('HTTP validates visible complete details and a supported affirmative option', () => fixture(async f => {
  for (const bad of [
    { ...question('split'), review_stub: { type: 'split', option: 'no', stub } },
    { ...question('proposal'), options: [{ id: 'yes', label: 'Keep it here', consequence: details }, { id: 'no', label: 'No', consequence: 'Nothing' }] },
  ]) ok(await f.post(f.lead, bad), 422);
  assert.equal(await f.count(), 0);
  // Short copy that shows none of the child fields is the new format; it is admitted and stamped.
  ok(await f.post(f.lead, question('split', true, `${stub.title}: ${stub.summary}`)), 202);
  // Fields that are shown must still match exactly.
  ok(await f.post(f.lead, question('split', true, `${details}\nTitle: "Another"`)), 422);
}));

test('HTTP older exact visible accepted option with a group name alone has no effect', () => fixture(async f => {
  ok(await f.say('Status before the review?'), 202);
  const q = await f.post(f.lead, question('split', false)); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const saved = (await f.read()).cards.find(item => item.id === q.body.id);
  assert.equal(saved.id, q.body.id);
  assert.equal(saved.answered_value, 'Split it off');
  assert.equal(saved.options[0].consequence, details);
  assert.equal(saved.review_stub, undefined);
  ok(await f.post(f.lead, { ...effect(q.body.id), group: 'Other' }), 422);
  assert.equal(await f.count(), 0);
  const denied = await f.post(f.lead, effect(q.body.id)); ok(denied, 422);
  assert.match(JSON.stringify(denied.body), /group identity was not saved/);
  assert.equal(await f.count(), 0);
}));

test('HTTP older vague split remains pending and identifies missing scope', () => fixture(async f => {
  ok(await f.say('A dashboard with export.'), 202);
  const q = await f.post(f.lead, question('split', false, 'Moves part B to its own thread')); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const result = await f.post(f.lead, effect(q.body.id)); ok(result, 422);
  assert.match(JSON.stringify(result.body), /Preserve the pending work.*title, summary, dependency, commits and group/);
  assert.equal(await f.count(), 0);
  const saved = (await f.read()).cards.find(item => item.id === q.body.id);
  assert.equal(saved.answered_value, 'Split it off'); assert.equal(saved._review_child, undefined);
}));


test('HTTP early proposal needs its own press even before any chat', () => fixture(async f => {
  const q = await f.post(f.lead, question('proposal')); ok(q, 202);
  ok(await f.post(f.lead, { kind: 'stub', ...stub }), 422);
  ok(await f.post(f.lead, effect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
  ok(await f.press(q.body.id, 'Open a follow-up'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...stub }), 422);
  ok(await f.post(f.lead, effect(q.body.id)), 202);
  assert.equal(await f.count(), 1);
}));

test('HTTP changing the payload cannot bypass an unanswered or declined proposal', () => fixture(async f => {
  const target = await f.hub.createStub(await f.read(), { title: 'Existing', summary: 'Original', depends_on_parent: false });
  const q = await f.post(f.lead, question('proposal'));
  ok(q, 202);
  const bare = { kind: 'stub', ...stub };
  const unlinked = [
    { ...bare, title: 'Changed title' },
    { ...bare, summary: 'Changed summary' },
    { kind: 'stub', title: 'Append', summary: stub.summary, depends_on_parent: false, adds_to: target.id },
  ];
  for (const changed of unlinked) ok(await f.post(f.lead, changed), 422);
  ok(await f.press(q.body.id, 'Keep it here'), 202);
  for (const changed of unlinked) ok(await f.post(f.lead, changed), 422);
  assert.equal(await f.count(), 1);
  assert.equal((await f.hub.thread(target.id)).context, 'Original');
}));

test('HTTP earlier metadata with hidden dependency cannot authorize a child', () => fixture(async f => {
  ok(await f.say('Review the export plan.'), 202);
  const q = await f.post(f.lead, question('split', false, `${stub.title}: ${stub.summary}`)); ok(q, 202);
  const state = structuredClone(await f.read());
  state.cards.find(item => item.id === q.body.id).review_stub = { type: 'split', option: 'yes', stub };
  await f.hub.save(state);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const result = await f.post(f.lead, effect(q.body.id)); ok(result, 422);
  assert.match(JSON.stringify(result.body), /Preserve the pending work/);
  assert.equal(await f.count(), 0);
}));


test('HTTP ungrouped exact legacy choice recovers once', () => fixture(async f => {
  const plain = { ...stub }; delete plain.group;
  const visible = details.replace('Group: "Exports"', 'Group: null');
  const q = await f.post(f.lead, question('split', false, visible)); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...plain, review_approval: q.body.id }), 202);
  assert.equal(await f.count(), 1);
}));


test('HTTP old exact choice with saved group ID recovers once by identity after rename', () => fixture(async f => {
  const q = await f.post(f.lead, question('split', false)); ok(q, 202);
  const boards = require('../app/boards.js');
  const parent = await f.read();
  const savedGroup = (await boards.getBoard(f.hub, parent)).groups.find(g => g.name === 'Exports');
  const state = structuredClone(parent);
  state.cards.find(item => item.id === q.body.id)._review_group_id = savedGroup.id;
  await f.hub.save(state);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  await boards.renameGroup(f.hub, { ...parent, groupRef: savedGroup.id, name: 'Renamed' });
  const result = await f.post(f.lead, effect(q.body.id)); ok(result, 202);
  const board = await boards.getBoard(f.hub, parent);
  assert.equal(board.items.find(item => item.id === result.body.thread_id).group, savedGroup.id);
  assert.equal(await f.count(), 1);
  ok(await f.post(f.lead, effect(q.body.id)), 422);
  assert.equal(await f.count(), 1);
}));

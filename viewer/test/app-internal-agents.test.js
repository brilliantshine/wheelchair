'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const internal = require('../app/internal-agents.js');
const { publicSession, event } = require('../app/sessions.js');
const { buildAgents } = require('../app/agents.js');
const at = n => `2026-01-01T00:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}.000Z`;
const put = (s, child_id, state, n, run_id) => internal.ingest(s, { payload: { child_id, state, at: at(n), ...(run_id ? { run_id } : {}) } });

test('source ordering, tracking loss, replay and explicit finished evidence', () => {
  const s = { name: 'parent', live: true };
  put(s, 'c', 'finished', 3); assert.equal(internal.nodes(s).length, 0);
  put(s, 'c', 'working', 2); assert.equal(internal.nodes(s)[0].status, 'finished');
  put(s, 'c', 'working', 4); assert.equal(internal.nodes(s)[0].status, 'working');
  internal.ingest(s, { payload: { state: 'untracked', at: at(10) } });
  assert.equal(internal.nodes(s)[0].status, 'unknown');
  put(s, 'c', 'finished', 5); assert.equal(internal.nodes(s)[0].status, 'finished');
  put(s, 'file', 'finished', 8, 'run'); put(s, 'file', 'working', 7, 'run');
  assert.equal(internal.nodes(s).find(x => x.key === internal.nodes(s)[1].key).status, 'finished');
  put(s, 'file', 'working', 9, 'new'); put(s, 'file', 'finished', 8, 'run');
  assert.equal(internal.nodes(s)[1].status, 'working');
  put(s, 'file', 'unknown', 20); assert.equal(internal.nodes(s)[1].status, 'working');
  const key = internal.nodes(s)[1].key; const copy = JSON.parse(JSON.stringify(s));
  assert.equal(internal.nodes(copy)[1].key, key);
  assert.equal(internal.nodes({ ...copy, live: false })[1].status, 'unknown');
});

test('bounded retention shares unknown and finished, and working is separate', () => {
  const s = { name: 'p', live: true };
  for (let i = 0; i < 55; i++) put(s, `w${i}`, 'working', i);
  for (let i = 0; i < 35; i++) put(s, `f${i}`, i % 2 ? 'unknown' : 'finished', i, 'r');
  assert.equal(s.internal_agents.length, 80);
  assert.equal(internal.nodes(s).filter(x => x.status === 'working').length, 50);
  internal.markRecovered(s, at(59)); assert.equal(s.internal_agents.length, 30);
});

test('serialized event semantics, projection, ownership and stripped sessions', async () => {
  const a = { name: 'lead', role: 'lead', live: true, created_at: at(0) };
  const b = { name: 'worker', role: 'worker', live: true, started_by: 'lead', created_at: at(1) };
  const thread = { id: 't', title: 'T', sessions: [a, b], cards: [] };
  const hub = { thread: async () => thread, save: async () => {} };
  const send = payload => event(hub, { thread_id: 't', session: 'worker', type: 'internal_agent', ...payload });
  await send({ delivery_id: 'one', payload: { child_id: 'secret-child', run_id: 'secret-run', state: 'working', at: at(2) } });
  assert.equal((await send({ delivery_id: 'one' })).duplicate, true);
  await send({ payload: { child_id: 'bad', state: 'working', at: 'invalid' } });
  assert.equal(JSON.stringify(publicSession(b)).includes('secret'), false);
  const tree = buildAgents([thread])[0];
  assert.equal(tree.counts.total, 3); assert.equal(tree.counts.working, 3);
  const worker = tree.session.children[0], child = worker.children[0];
  assert.equal(child.kind, 'internal'); assert.equal(child.name, undefined);
  assert.equal(JSON.stringify(tree).includes('secret'), false);
  internal.markRecovered(b, at(9));
  const recovered = buildAgents([thread])[0]; assert.equal(recovered.counts.unknown, 1); assert.equal(recovered.counts.working, 2);
  const replacement = { name: 'replacement', role: 'worker', live: true, started_by: 'lead' };
  thread.sessions.push(replacement); assert.equal(buildAgents([thread])[0].session.children.find(x => x.name === 'replacement').children.length, 0);
});

test('stale tracking loss and source labels cannot overwrite newer evidence', () => {
  const s = { name: 'p', live: true };
  const send = payload => internal.ingest(s, { payload });
  send({ child_id: 'c', run_id: 'new', state: 'working', at: at(20), label: 'Current' });
  assert.equal(send({ state: 'untracked', child_id: 'c', at: at(19) }), false);
  assert.equal(internal.nodes(s)[0].status, 'working');
  assert.equal(send({ child_id: 'c', run_id: 'old', state: 'finished', at: at(18), label: 'Old' }), false);
  assert.equal(send({ child_id: 'c', run_id: 'old', state: 'working', at: at(20), label: 'Tied old' }), false);
  assert.equal(send({ child_id: 'c', run_id: 'new', state: 'working', at: at(19), label: 'Stale' }), false);
  assert.equal(internal.nodes(s)[0].title, 'Current');
  assert.equal(send({ state: 'untracked', at: at(21) }), true);
  const before = JSON.stringify(s);
  assert.equal(internal.markRecovered(s, at(22)), false);
  assert.equal(internal.markRecovered(s, at(23)), false);
  assert.equal(JSON.stringify(s), before);
  send({ child_id: 'c', run_id: 'new', state: 'finished', at: at(20), label: 'Current' });
  assert.equal(internal.nodes(s)[0].status, 'finished');
  assert.equal(send({ child_id: 'c', run_id: 'new', state: 'working', at: at(20), label: 'Delayed' }), false);
  assert.equal(internal.nodes(s)[0].title, 'Current');
});

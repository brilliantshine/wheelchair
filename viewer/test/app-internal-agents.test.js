'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const internal = require('../app/internal-agents.js');
const { publicSession, event, pollDead } = require('../app/sessions.js');
const { buildAgents } = require('../app/agents.js');
const app = require('./helpers/app.js');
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
  put(s, 'generic', 'working', 20, 'new');
  assert.equal(send({ child_id: 'generic', run_id: 'old', state: 'finished', at: at(19), label: 'Old run' }), false);
  assert.equal(internal.nodes(s)[1].title, 'Subagent');
});

test('late child activity for a stopped parent stays within nonworking retention', () => {
  const parent = { name: 'stopped', live: false };
  for (let i = 0; i < 30; i++) put(parent, `old-${i}`, 'finished', i, 'run');
  put(parent, 'delayed', 'working', 50, 'late-run');
  const nodes = internal.nodes(parent);
  assert.equal(nodes.length, 30);
  assert.equal(nodes.filter(child => child.status === 'finished').length, 29);
  assert.equal(nodes.at(-1).status, 'unknown');
});

test('a delayed Claude start reconciles the known completion before trimming a stopped parent', () => {
  const parent = { name: 'stopped', live: false };
  for (let i = 1; i <= 30; i++) put(parent, `old-${i}`, 'finished', i * 2, 'run');
  internal.ingest(parent, { payload: { child_id: 'delayed', label: 'Delayed', state: 'finished', at: at(62) } });
  assert.equal(internal.nodes(parent).length, 30);
  put(parent, 'delayed', 'working', 1);
  assert.equal(internal.nodes(parent).length, 30);
  assert.equal(internal.nodes(parent).find(child => child.title === 'Delayed')?.status, 'finished');
});

test('unknown Kimi ending establishes existence and preserves a reported start or finish', () => {
  const parent = { name: 'kimi', live: true };
  put(parent, 'child', 'unknown', 5, 'run');
  assert.equal(internal.nodes(parent)[0].status, 'unknown');
  put(parent, 'child', 'working', 4, 'run');
  put(parent, 'child', 'unknown', 6, 'run');
  assert.equal(internal.nodes(parent)[0].status, 'working');
  put(parent, 'child', 'finished', 7, 'run');
  put(parent, 'child', 'unknown', 8, 'run');
  assert.equal(internal.nodes(parent)[0].status, 'finished');
});

test('authenticated machine requests serialize child evidence and expose only the Agents projection', async t => {
  const ctx = await app.setup();
  t.after(() => app.close(ctx));
  const thread = await app.thread(ctx);
  const name = thread.sessions[0].name;
  const send = (state, time) => app.event(ctx, thread.id, name, 'internal_agent', {
    delivery_id: `test-${state}`,
    payload: { child_id: 'provider-private-child', run_id: 'provider-private-turn', state, at: at(time) },
  });
  const delivered = await Promise.all([send('finished', 3), send('working', 2)]);
  for (const response of delivered) assert.equal(response.status, 202);
  const repeated = await send('working', 2);
  assert.equal(repeated.body.duplicate, true);
  const list = await app.api(ctx, '/threads');
  assert.equal(list.status, 200);
  assert.doesNotMatch(JSON.stringify(list.body), /provider-private|internal_agent/);
  const agents = await app.api(ctx, '/agents');
  assert.equal(agents.status, 200);
  assert.doesNotMatch(JSON.stringify(agents.body), /provider-private/);
  const child = agents.body.leads.find(lead => lead.thread_id === thread.id).session.children[0];
  assert.equal(child.kind, 'internal');
  assert.equal(child.status, 'finished');
  assert.equal(child.name, undefined);
});

test('a failed machine listing preserves observation and a recovered live parent loses tracking', async () => {
  const parent = { name: 'lead', role: 'lead', live: true, status: 'ready', turn_ended: true };
  const thread = { id: 't', machine: 'm', sessions: [parent], cards: [], queues: {} };
  internal.ingest(parent, { payload: { child_id: 'active', run_id: 'run', state: 'working', at: '2099-01-01T00:00:00.000Z' } });
  put(parent, 'ended', 'finished', 3, 'finished-run');
  let fail = true, saves = 0;
  const hub = {
    allThreads: async () => [thread],
    thread: async () => thread,
    withThread: async (_id, action) => action(),
    save: async () => { saves++; },
    call: async () => {
      if (fail) throw new Error('machine temporarily unavailable');
      return [{ name: 'lead', running: true, recovered: true }];
    },
  };
  await pollDead(hub);
  assert.deepEqual(internal.nodes(parent).map(child => child.status), ['working', 'finished']);
  fail = false;
  await pollDead(hub);
  await pollDead(hub);
  assert.equal(saves, 1);
  assert.equal(parent.live, true);
  assert.deepEqual(internal.nodes(parent).map(child => child.status), ['unknown', 'finished']);
});

test('archiving a visible package prunes newly nonworking Internal children before persistence', async t => {
  const ctx = await app.setup();
  t.after(() => app.close(ctx));
  const thread = await app.thread(ctx);
  const lead = thread.sessions[0].name;
  const offer = await app.card(ctx, thread.id, lead, { kind: 'offer', summary: 'Package retention', package: true });
  assert.equal(offer.status, 202);
  const press = await app.api(ctx, `/threads/${thread.id}/cards/${offer.body.id}/press`, {
    method: 'POST', body: { action: 'picked', value: 'take it on as a package' },
  });
  assert.equal(press.status, 202);
  const events = Array.from({ length: 30 }, (_, index) => ({
    child_id: `finished-${index}`, state: 'finished', run_id: 'run', at: at(index),
  }));
  events.push({ child_id: 'last-active', state: 'working', run_id: 'run', at: at(40) });
  for (const payload of events) assert.equal((await app.event(ctx, thread.id, lead, 'internal_agent', { payload })).status, 202);
  const tree = async () => (await app.api(ctx, '/agents')).body.leads.find(node => node.thread_id === thread.id);
  const before = await tree();
  assert.equal(before.session.children.filter(node => node.status === 'working').length, 1);
  assert.equal(before.session.children.length, 31);
  assert.equal((await app.api(ctx, `/threads/${thread.id}/archive`, { method: 'POST' })).status, 200);
  const after = await tree();
  assert.equal(after.archived, true);
  assert.equal(after.session.children.length, 30);
  assert.equal(after.session.children.filter(node => node.status === 'unknown').length, 1);
  const stored = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', thread.id + '.json'), 'utf8'));
  assert.equal(stored.sessions.find(session => session.name === lead).internal_agents.length, 30);
});

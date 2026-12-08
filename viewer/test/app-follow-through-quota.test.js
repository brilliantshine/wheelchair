'use strict';

// An earlier unfinished request across a later turn's ordinary Codex quota hold.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
const follow = require('../app/follow-through.js');

const ID = 'abc123abc123';
const LEAD = `wc-${ID}-lead`;
const past = () => new Date(Date.now() - 1000).toISOString();
const reading = (limited_until) => ({ account: 'default-gpt', at: new Date().toISOString(), quota_bucket: 'ordinary', reached: true,
  five_hour: { used: 100, resets_at: limited_until }, week: null, limited_until });

// "Fix the header" ends normally with no outcome while "And the footer" waits behind it.
async function fixture() {
  const hub = new Hub({ stateDir: await makeDir('app-follow-quota-') });
  await hub.state.init();
  hub.quietGraceMs = 1;
  const f = { hub, submits: [] };
  hub.call = async (machine, route, method, body) => {
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    if (!/\/submit$/.test(route)) return {};
    f.submits.push(body.text);
    return { ok: true, hook_transport: 'structured-stop', generation: `g${f.submits.length}`, submit_evidence: { id: body.submit_id, kind: 'transcript' } };
  };
  hub.client.passThrough = async () => ({ status: 200, body: { data: '' } });
  await hub.save({
    id: ID, machine: 'hub', project: '/tmp/project', cli: 'codex', provider: 'gpt', title: 'Follow', cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [],
    sessions: [{ name: LEAD, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', pane_generation: 1, live: true, ready: true, status: 'ready', turn_ended: true, queue: [] }],
  });
  f.read = () => hub.thread(ID);
  f.lead = async () => (await f.read()).sessions[0];
  f.say = (text) => hub.withThread(ID, async () => sessions.enqueue(hub, await hub.thread(ID), LEAD, text, 'user'));
  f.event = (type, payload) => hub.withThread(ID, () => sessions.event(hub, { thread_id: ID, session: LEAD, type, pane_generation: 1, ...payload }));
  f.end = async (extra = {}) => {
    const generation = (await f.lead()).managed_turn_generation;
    await f.event('turn-ended', { structured_stop: true, owns_turn: true, generation, delivery_id: `done-${generation}`, turn_end_seq: f.submits.length, quota_interrupted: false, ...extra });
  };
  f.tick = async () => { await new Promise((resolve) => setTimeout(resolve, 10)); await follow.check(hub); };
  f.recoveries = () => f.submits.filter((text) => text.startsWith(follow.CONTEXT));
  await f.say('Fix the header');
  await f.say('And the footer');
  await f.end();
  assert.equal(f.submits.length, 2, 'the queued input runs next');
  return f;
}

async function onlyTheEarlierRequestContinues(f) {
  await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /Saved request:\nFix the header\n/);
  await f.end();
  await f.tick();
  await sessions.releaseLimits(f.hub);
  await f.tick();
  assert.equal(f.submits.length, 3, 'no Continue. and no continuation for the completed limit turn');
  assert.deepEqual((await f.read()).follow_through.map((record) => record.budget), [0, 0]);
}

test('an earlier request resumes once a later completed turn\'s quota hold expires', async () => {
  const f = await fixture();
  await f.end({ reading: reading(new Date(Date.now() + 60_000).toISOString()) });
  const before = await f.read();
  assert.deepEqual(before.follow_through.map((record) => record.budget), [1, 0]);
  await sessions.releaseLimits(f.hub);
  await f.tick();
  assert.equal(f.recoveries().length, 0, 'held until the reset');
  const thread = await f.read();
  thread.sessions[0].limited_until = past();
  await f.hub.save(thread);
  await sessions.releaseLimits(f.hub);
  await onlyTheEarlierRequestContinues(f);
});

test('an earlier request resumes when the hold had already lapsed as the turn end arrived', async () => {
  const f = await fixture();
  await f.end({ reading: reading(past()) });
  await onlyTheEarlierRequestContinues(f);
});

test('an earlier request resumes when an account switch releases the completed hold', async () => {
  const f = await fixture();
  await f.end({ reading: reading(new Date(Date.now() + 60_000).toISOString()) });
  const thread = await f.read();
  thread.sessions[0].switching = { id: 'independent', from: 'default-gpt', to: 'default-gpt' };
  await f.hub.save(thread);
  await f.event('ready', { pane_generation: 2, switch_id: 'independent', hook_transport: 'structured-stop' });
  await f.tick();
  assert.equal(f.recoveries().length, 1);
  assert.match(f.recoveries()[0], /Saved request:\nFix the header\n/);
});

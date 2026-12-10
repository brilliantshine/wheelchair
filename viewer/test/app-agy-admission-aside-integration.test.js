'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const asides = require('../app/asides.js');

async function asideFixture(t) {
  const dir = await makeTemp('wc-aside-gemini-exhausted-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  process.env.WHEELCHAIR_MODELS = path.join(dir, 'models');
  t.after(() => { process.env.WHEELCHAIR_MODELS = prevModels; });
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir, codeVersion: 'same' });
  await hub.state.init();
  t.after(() => hub.close());
  await settings.update(hub, value => { value.aside_access = 'full'; });
  const posts = [];
  const state = { drop: false, result: null };
  hub.call = async (machine, route, method, body) => {
    if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } };
    if (route === '/v1/model-catalog') return { state: 'unknown', models: [] };
    if (route === '/v1/aside-turns' && method === 'POST') {
      posts.push(structuredClone(body));
      if (state.drop) throw new Error('first POST dropped before admission');
      return {};
    }
    if (route.startsWith('/v1/aside-turns/') && method === 'GET' && state.result) return state.result;
    if (route.endsWith('/ack')) return {};
    throw Object.assign(new Error('missing'), { status: 404 });
  };
  await hub.save({ id: 'gemini-exhausted', machine: 'hub', worktree: dir, sessions: [], asides: [{ id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', machine: 'hub', quota_pool: 'gemini', fork_parent: 'parent', cli_id: 'conversation', slot: 'standard', status: 'open', pending: [{ kind: 'ask', text: 'again' }], turn: null, history: [], failed: null }], cards: [], pinned: {}, queues: {}, sent: [] });
  const probeTime = Date.now();
  const probe = (used, offset = 0) => usage.recordSplitProbe(hub, {
    account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date(probeTime + offset).toISOString(),
    pools: { gemini: { state: 'present', five_hour: { used, resets_at: null } } },
  }, { publishCurrent: true });
  return { posts, state, probe, pump: () => asides.pump(hub, 'gemini-exhausted'), aside: async () => (await hub.thread('gemini-exhausted')).asides[0] };
}

test('known exhausted Gemini quota blocks a new Gemini aside', async t => {
  const f = await asideFixture(t);
  await f.probe(100);
  await f.pump();
  const aside = await f.aside();
  assert.equal(f.posts.length, 0);
  assert.equal(aside.pending.length, 1);
  assert.equal(aside.turn, null);
});

test('a saved Gemini aside keeps its frozen input until the same pool has room', async t => {
  const f = await asideFixture(t);
  f.state.drop = true;
  await f.pump();
  assert.equal(f.posts.length, 1);
  const first = f.posts[0];

  f.state.drop = false;
  await f.probe(100);
  await f.pump();
  assert.equal(f.posts.length, 1, 'an exhausted quota must prevent the first admission');
  const held = (await f.aside()).turn;
  assert.equal(held.id, first.turn_id);
  assert.equal(held.message.text, 'again');
  assert.match(held.waiting_reason, /left for you/);

  await f.probe(10, 1);
  await f.pump();
  assert.equal(f.posts.length, 2);
  assert.deepEqual(f.posts[1], first);
  assert.equal((await f.aside()).turn.waiting_reason, undefined);
  await f.probe(100, 2);
  f.state.result = { state: 'ok', conversation_id: 'conversation', reply: 'original result' };
  await f.pump();
  const aside = await f.aside();
  assert.equal(aside.turn, null);
  assert.equal(aside.history.at(-1).reply, 'original result');
  assert.equal(f.posts.length, 2);
});

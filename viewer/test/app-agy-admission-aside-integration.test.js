'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const asides = require('../app/asides.js');


test('independent: known exhausted Gemini quota blocks a new Gemini aside', async t => {
  const dir = await makeTemp('wc-aside-gemini-exhausted-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  process.env.WHEELCHAIR_MODELS = path.join(dir, 'models');
  t.after(() => { process.env.WHEELCHAIR_MODELS = prevModels; });
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir, codeVersion: 'same' });
  await hub.state.init();
  t.after(() => hub.close());
  await settings.update(hub, value => { value.aside_access = 'full'; });
  const posts = [];
  hub.call = async (machine, route, method, body) => {
    if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } };
    if (route === '/v1/model-catalog') return { state: 'unknown', models: [] };
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(body); return {}; }
    throw Object.assign(new Error('missing'), { status: 404 });
  };
  await usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(), pools: { gemini: { state: 'present', five_hour: { used: 100, resets_at: null } } } }, { publishCurrent: true });
  const placement = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub' });
  assert.equal(placement.eligible, false);
  await hub.save({ id: 'gemini-exhausted', machine: 'hub', worktree: dir, sessions: [], asides: [{ id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', machine: 'hub', quota_pool: 'gemini', fork_parent: 'parent', cli_id: 'conversation', slot: 'standard', status: 'open', pending: [{ kind: 'ask', text: 'again' }], turn: null, history: [], failed: null }], cards: [], pinned: {}, queues: {}, sent: [] });
  await asides.pump(hub, 'gemini-exhausted');
  const aside = (await hub.thread('gemini-exhausted')).asides[0];
  assert.equal(posts.length, 0);
  assert.equal(aside.pending.length, 1);
  assert.equal(aside.turn, null);
});

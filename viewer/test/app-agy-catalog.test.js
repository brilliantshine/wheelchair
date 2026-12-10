'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const usage = require('../app/usage.js');
const settings = require('../app/settings.js');
const { requestModelCatalog, modelCatalogOptions } = require('../app/agy-catalog.js');
const oldUsage = usage.machineAccounts, oldSettings = settings.load;
after(() => { usage.machineAccounts = oldUsage; settings.load = oldSettings; });
const row = (value, label, efforts = []) => ({ value, label, efforts });
function fixture() {
  const machines = { remote: { name: 'remote' }, other: { name: 'other' } };
  const states = Object.fromEntries(Object.keys(machines).map(name => [name, { reachable: true, accounts: { 'default-gemini': true }, status: { split_quotas: 1, sign_in_generation: 'one' } }]));
  const calls = [];
  const hub = { machines: async () => machines, state: { resolveMachine: async (all, name) => all[name] }, call: (...args) => { calls.push(args); return hub.reply(...args); } };
  usage.machineAccounts = async () => states;
  settings.load = async () => ({ accounts: [{ id: 'default-gemini', provider: 'gemini' }], harnesses: { gemini: true } });
  return { hub, states, calls };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('cold remote options start coalesced discovery and union efforts', async () => {
  const { hub, calls } = fixture();
  const pending = [];
  hub.reply = name => new Promise(resolve => pending.push([name, resolve]));
  assert.deepEqual(await modelCatalogOptions(hub), { models: [], loading: true });
  await tick();
  const again = requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'one' });
  await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].slice(1), ['/v1/model-catalog', 'POST', { account: 'default-gemini', cli: 'agy', dir: null }, 15000]);
  for (const [name, resolve] of pending) resolve({ state: 'known', models: [row('claude-sonnet', 'Claude Sonnet', [name === 'remote' ? 'low' : 'high']), row('auto', 'Auto'), row('gemini-pro', 'Claude wrong'), row('custom-id', name === 'remote' ? 'Claude custom' : 'GPT custom')] });
  assert.equal((await again).state, 'known');
  await tick();
  const options = await modelCatalogOptions(hub);
  assert.equal(options.loading, false);
  assert.deepEqual(options.models, [{ value: 'claude-sonnet', label: 'Claude Sonnet', efforts: ['low', 'high'], pool: 'third-party' }]);
});

test('empty success is known and failure cannot authorize stale observations', async () => {
  const { hub, states } = fixture();
  hub.reply = async () => ({ state: 'known', models: [] });
  assert.deepEqual(await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'one' }), { state: 'known', models: [] });
  hub.reply = async () => ({ state: 'known', models: [row('gpt-model', 'GPT model')] });
  assert.equal((await requestModelCatalog(hub, { machine: 'other', sign_in_generation: 'one' })).state, 'known');
  states.other.status.sign_in_generation = 'two';
  hub.reply = async () => { throw new Error('offline'); };
  assert.deepEqual(await requestModelCatalog(hub, { machine: 'other', sign_in_generation: 'two' }), { state: 'unknown', models: [] });
  const options = await modelCatalogOptions(hub);
  assert.equal(options.models[0].value, 'gpt-model');
});

test('previous generation in flight cannot overwrite newer observation', async () => {
  const { hub, states } = fixture();
  let resolveOld;
  hub.reply = () => new Promise(resolve => { resolveOld = resolve; });
  const old = requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'one' });
  await tick();
  states.remote.status.sign_in_generation = 'two';
  hub.reply = async () => ({ state: 'known', models: [row('gpt-new', 'GPT New')] });
  const newer = await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'two' });
  resolveOld({ state: 'known', models: [row('claude-old', 'Claude Old')] });
  assert.equal((await old).state, 'unknown');
  assert.equal(newer.models[0].value, 'gpt-new');
  assert.equal((await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'one' })).state, 'unknown');
  assert.equal((await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'two' })).models[0].value, 'gpt-new');
});


test('cold observation survives unknown and missing envelopes until exact known empty', async () => {
  const { hub, states } = fixture();
  states.other.reachable = false;
  hub.reply = async () => ({ state: 'known', models: [row('gpt-model', 'GPT model')] });
  assert.deepEqual(await modelCatalogOptions(hub), { models: [], loading: true });
  await tick();
  assert.equal((await modelCatalogOptions(hub)).models[0].value, 'gpt-model');
  for (const [generation, response] of [['two', { state: 'unknown', models: [] }], ['three', { models: [] }]]) {
    states.remote.status.sign_in_generation = generation;
    hub.reply = async () => response;
    assert.deepEqual(await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: generation }), { state: 'unknown', models: [] });
    assert.equal((await modelCatalogOptions(hub)).models[0].value, 'gpt-model');
  }
  states.remote.status.sign_in_generation = 'four';
  hub.reply = async () => ({ state: 'known', models: [] });
  assert.deepEqual(await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'four' }), { state: 'known', models: [] });
  assert.deepEqual((await modelCatalogOptions(hub)).models, []);
});

test('failed status refresh does not replace known generation', async () => {
  const { hub, states } = fixture();
  let calls = 0;
  usage.machineAccounts = async (_hub, options) => options?.fresh ? {} : states;
  hub.reply = async () => { calls++; return { state: 'known', models: [row('gpt-model', 'GPT model')] }; };
  assert.equal((await requestModelCatalog(hub, { machine: 'remote', sign_in_generation: 'one' })).state, 'unknown');
  assert.equal(calls, 1);
  assert.equal(states.remote.status.sign_in_generation, 'one');
});

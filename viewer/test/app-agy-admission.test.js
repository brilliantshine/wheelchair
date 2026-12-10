'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAntigravityAdmission } = require('../app/agy-admission.js');

function fixture() {
  const f = {
    settings: { harnesses: { gemini: true }, accounts: [{ id: 'default-gemini', provider: 'gemini', paused: false }], leave: 10 },
    pins: { gemini: { lead: { model: 'gemini-pin', effort: 'high' } }, 'gemini-third-party': { lead: { model: 'claude-pin', effort: 'high' } } },
    state: { reachable: true, accounts: { 'default-gemini': true }, status: { version: 'same', split_quotas: 1, sign_in_generation: 'generation-1' } },
    catalog: { state: 'known', models: [{ value: 'claude-pin', label: 'Claude', pool: 'third-party', efforts: ['low', 'medium'] }] },
    eligible: { eligible: true }, calls: [],
  };
  f.resolve = createAntigravityAdmission({
    loadSettings: async () => f.settings, loadModels: async () => f.pins,
    machineAccounts: async () => ({ remote: f.state }), outOfDate: async (_hub, status) => status.version !== 'same',
    requestModelCatalog: async (_hub, args) => { f.calls.push(['catalog', args]); return f.catalog; },
    poolPlacement: async (_hub, args) => { f.calls.push(['quota', args]); return f.eligible; },
  });
  f.run = (extra = {}) => f.resolve({}, { machine: 'remote', account: 'default-gemini', quota_pool: 'gemini', slot: 'lead', ...extra });
  return f;
}

test('same commit and physical enable, pause, login and split gates', async () => {
  const f = fixture();
  f.state.status.version = 'old'; assert.match((await f.run()).reason, /updating/);
  f.state.status.version = 'same'; f.settings.harnesses.gemini = false; assert.equal((await f.run()).ok, false);
  f.settings.harnesses.gemini = true; f.settings.accounts[0].paused = true; assert.equal((await f.run()).ok, false);
  f.settings.accounts[0].paused = false; f.state.accounts['default-gemini'] = false; assert.match((await f.run()).reason, /signed in/);
  f.state.accounts['default-gemini'] = true; f.state.status.split_quotas = 0; assert.match((await f.run({ quota_pool: 'third-party' })).reason, /upgrade/);
});

test('unknown catalog permits recognizable Gemini, known empty blocks restart but not new custom launch', async () => {
  const f = fixture(); f.catalog = { state: 'error', models: [] };
  assert.equal((await f.run({ modelOnly: true })).ok, true);
  assert.equal((await f.run({ requireModelAvailable: true })).ok, true);
  f.catalog = { state: 'known', models: [] };
  assert.match((await f.run({ modelOnly: true })).reason, /unavailable/);
  const replacement = await f.run({ requireModelAvailable: true });
  assert.equal(replacement.ok, false);
  assert.equal(replacement.model_missing, true);
  assert.equal((await f.run({ model: 'gemini-custom' })).ok, true);
});

test('explicit model survives different local pin and uses target effort', async () => {
  const f = fixture(); f.catalog.models.push({ value: 'gemini-remote', label: 'Gemini', pool: 'gemini', efforts: ['low', 'medium'] });
  const result = await f.run({ model: 'gemini-remote', effort: 'high' });
  assert.equal(result.model, 'gemini-remote'); assert.equal(result.effort, 'medium');
  assert.equal(result.sign_in_generation, 'generation-1');
});

test('third party requires known target model and current quota, carrying generation', async () => {
  const f = fixture();
  const result = await f.run({ quota_pool: 'third-party' });
  assert.equal(result.ok, true); assert.equal(result.effort, 'medium');
  assert.equal(f.calls.find(([type]) => type === 'quota')[1].sign_in_generation, 'generation-1');
  f.eligible = { eligible: false, reason: 'stale quota', blocked_until: 'reset', retry_at: 'retry' };
  assert.deepEqual(await f.run({ quota_pool: 'third-party' }), { ok: false, reason: 'stale quota', blocked_until: 'reset', retry_at: 'retry' });
  f.eligible = { ok: true }; assert.equal((await f.run({ quota_pool: 'third-party' })).ok, false);
  f.catalog = { state: 'known', models: [] }; assert.match((await f.run({ quota_pool: 'third-party' })).reason, /unavailable/);
  f.catalog = { state: 'error', models: [], reason: 'catalog request failed' }; assert.equal((await f.run({ quota_pool: 'third-party' })).reason, 'catalog request failed');
  f.catalog = { state: 'ok', models: [{ value: 'claude-pin', label: 'Claude', pool: 'third-party', efforts: [] }] }; assert.equal((await f.run({ quota_pool: 'third-party' })).ok, false);
});

test('model-only checks pin and target catalog before stop without quota or login', async () => {
  const f = fixture(); f.state.accounts['default-gemini'] = false; f.eligible = { eligible: false };
  assert.equal((await f.run({ quota_pool: 'third-party', modelOnly: true })).ok, true);
  assert.equal(f.calls.some(([type]) => type === 'quota'), false);
  f.pins['gemini-third-party'].lead = null;
  assert.match((await f.run({ quota_pool: 'third-party', modelOnly: true })).reason, /not used/);
  f.pins['gemini-third-party'].lead = { model: 'mystery', unresolved: true };
  assert.match((await f.run({ quota_pool: 'third-party', modelOnly: true })).reason, /unresolved/);
  f.pins.gemini.lead = { model: 'gemini-pin', unresolved: true };
  f.catalog = { state: 'unknown', models: [] }; assert.match((await f.run({ modelOnly: true })).reason, /unresolved/);
  f.catalog = { state: 'known', models: [{ value: 'gemini-pin', label: 'Gemini', pool: 'gemini', efforts: [] }] };
  assert.equal((await f.run({ modelOnly: true })).ok, true);
});

test('canonical machine is used for status, catalog and either pool quota', async () => {
  const calls = [];
  const state = { reachable: true, accounts: { 'default-gemini': true }, status: { sign_in_generation: 'g1' } };
  const hub = { machines: async () => ({ workstation: { name: 'workstation' } }), state: { resolveMachine: async (machines, name) => name === 'hub' ? machines.workstation : machines[name] } };
  const resolve = createAntigravityAdmission({
    loadSettings: async () => ({ accounts: [{ id: 'default-gemini', provider: 'gemini' }] }),
    machineAccounts: async () => ({ workstation: state }), outOfDate: async () => false,
    requestModelCatalog: async (_hub, args) => { calls.push(['catalog', args.machine]); return { state: 'unknown' }; },
    poolPlacement: async (_hub, args) => { calls.push(['quota', args.machine, args.quota_pool]); return { eligible: true }; },
  });
  assert.equal((await resolve(hub, { machine: 'hub', quota_pool: 'gemini', model: 'gemini-test' })).ok, true);
  assert.deepEqual(calls, [['catalog', 'workstation'], ['quota', 'workstation', 'gemini']]);
  assert.equal((await resolve(hub, { machine: 'workstation', quota_pool: 'gemini', model: 'gemini-test' })).ok, true);
  assert.match((await resolve(hub, { machine: 'missing', quota_pool: 'gemini', model: 'gemini-test' })).reason, /not reachable/);
});

test('Gemini quota blocks admission but not model-only checks', async () => {
  const f = fixture();
  let checks = 0;
  const resolve = createAntigravityAdmission({
    loadSettings: async () => f.settings, machineAccounts: async () => ({ remote: f.state }), outOfDate: async () => false,
    requestModelCatalog: async () => ({ state: 'unknown' }),
    poolPlacement: async (_hub, args) => { checks++; assert.equal(args.quota_pool, 'gemini'); return { eligible: false, reason: 'exhausted', blocked_until: null }; },
  });
  const args = { machine: 'remote', quota_pool: 'gemini', model: 'gemini-test' };
  assert.deepEqual(await resolve({}, args), { ok: false, reason: 'exhausted', blocked_until: null });
  assert.equal((await resolve({}, { ...args, modelOnly: true })).ok, true);
  assert.equal(checks, 1);
});

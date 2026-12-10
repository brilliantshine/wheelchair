'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAntigravityAdmission } = require('../app/agy-admission.js');
const {
  PHYSICAL_PROVIDER,
  PHYSICAL_CLI,
  PHYSICAL_ACCOUNT,
  GEMINI_KEY,
  THIRD_PARTY_KEY,
  LOGICAL_KEYS,
  isAntigravityKey,
  poolForKey,
  keyForPool,
  physicalProviderFor,
  matchesPhysicalProvider,
  createAntigravityPlacement,
} = require('../app/agy-placement.js');

function makeFixture() {
  const f = {
    settings: {
      harnesses: { gemini: true, claude: true, codex: true },
      accounts: [
        { id: 'default-gemini', provider: 'gemini', paused: false, weight: 1 },
        { id: 'default-claude', provider: 'claude', paused: false, weight: 1 },
      ],
      lead_order: ['gemini-third-party', 'gemini', 'claude', 'any'],
      worker_order: ['claude', 'gemini-third-party', 'gemini', 'codex'],
      provider_orders: { lead: 'lead', worker: 'worker' },
      other_agents: { lead: 'heavy' },
      within: 'soonest',
      leave: 10,
    },
    pins: {
      gemini: {
        light: { model: 'gemini-3.8-flash', effort: 'low' },
        heavy: { model: 'gemini-3.8-flash', effort: 'high' },
        critical: { model: 'gemini-3.8-flash', effort: 'high' },
      },
      'gemini-third-party': {
        light: { model: 'claude-sonnet-4', effort: 'medium' },
        heavy: null,
        critical: null,
      },
    },
    machines: {
      remote: {
        reachable: true,
        accounts: { 'default-gemini': true, 'default-claude': true },
        status: { version: 'same', split_quotas: 1, sign_in_generation: 'gen-1' },
      },
    },
    readings: {
      'default-gemini': {
        five_hour: { used: 20, resets_at: '2026-12-09T15:00:00.000Z' },
        week: { used: 15, resets_at: '2026-12-12T00:00:00.000Z' },
      },
    },
    catalog: {
      state: 'known',
      models: [
        { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pool: 'gemini', efforts: ['low', 'medium', 'high'] },
        { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', pool: 'third-party', efforts: ['low', 'medium'] },
        { value: 'claude-opus-4', label: 'Claude Opus 4', pool: 'third-party', efforts: ['medium', 'high'] },
      ],
    },
    eligible: { eligible: true },
    calls: [],
  };

  const resolveAdmission = createAntigravityAdmission({
    loadSettings: async () => f.settings,
    loadModels: async () => f.pins,
    machineAccounts: async () => f.machines,
    outOfDate: async (_hub, status) => status.version !== 'same',
    requestModelCatalog: async (_hub, args) => {
      f.calls.push(['catalog', args]);
      return f.catalog;
    },
    poolPlacement: async (_hub, args) => {
      f.calls.push(['quota', args]);
      return args.quota_pool === 'third-party' ? f.eligible : { eligible: true };
    },
  });

  f.placement = createAntigravityPlacement({
    resolveAdmission,
    loadSettings: async () => f.settings,
    loadModels: async () => f.pins,
    machineAccounts: async () => f.machines,
  });

  return f;
}

test('central selection mapping and physical provider filters span both entries', () => {
  assert.equal(PHYSICAL_PROVIDER, 'gemini');
  assert.equal(PHYSICAL_CLI, 'agy');
  assert.equal(PHYSICAL_ACCOUNT, 'default-gemini');
  assert.deepEqual(LOGICAL_KEYS, [GEMINI_KEY, THIRD_PARTY_KEY]);
  assert.equal(isAntigravityKey(GEMINI_KEY), true);
  assert.equal(isAntigravityKey(THIRD_PARTY_KEY), true);
  assert.equal(isAntigravityKey('claude'), false);
  assert.equal(poolForKey(GEMINI_KEY), 'gemini');
  assert.equal(poolForKey(THIRD_PARTY_KEY), 'third-party');
  assert.equal(poolForKey('claude'), null);
  assert.equal(keyForPool('gemini'), GEMINI_KEY);
  assert.equal(keyForPool('third-party'), THIRD_PARTY_KEY);
  assert.equal(physicalProviderFor(THIRD_PARTY_KEY), PHYSICAL_PROVIDER);
  assert.equal(physicalProviderFor('claude'), 'claude');

  assert.equal(matchesPhysicalProvider(GEMINI_KEY, 'gemini'), true);
  assert.equal(matchesPhysicalProvider(THIRD_PARTY_KEY, 'gemini'), true);
  assert.equal(matchesPhysicalProvider('claude', 'gemini'), false);
  assert.equal(matchesPhysicalProvider(THIRD_PARTY_KEY, 'claude'), false);
  assert.equal(matchesPhysicalProvider(GEMINI_KEY, THIRD_PARTY_KEY), false);
});

test('explicit quota_pool vs legacy provider and CLI selection', async () => {
  const f = makeFixture();
  const hub = {};

  const explicitGemini = await f.placement.resolveSelection(hub, {
    quota_pool: 'gemini',
    provider: 'gemini',
    slot: 'light',
  });
  assert.deepEqual(explicitGemini, {
    key: GEMINI_KEY,
    quota_pool: 'gemini',
    physicalProvider: PHYSICAL_PROVIDER,
    explicit: true,
  });

  const explicitThirdParty = await f.placement.resolveSelection(hub, {
    quota_pool: 'third-party',
    slot: 'heavy',
  });
  assert.deepEqual(explicitThirdParty, {
    key: THIRD_PARTY_KEY,
    quota_pool: 'third-party',
    physicalProvider: PHYSICAL_PROVIDER,
    explicit: true,
  });

  // Legacy provider/CLI without pool prefers moved third-party pin at chosen slot, else Gemini.
  const legacyMoved = await f.placement.resolveSelection(hub, {
    provider: 'gemini',
    slot: 'light',
  });
  assert.equal(legacyMoved.key, THIRD_PARTY_KEY);
  assert.equal(legacyMoved.explicit, false);

  const legacyCliMoved = await f.placement.resolveSelection(hub, {
    cli: 'agy',
    slot: 'light',
  });
  assert.equal(legacyCliMoved.key, THIRD_PARTY_KEY);

  const legacyFallback = await f.placement.resolveSelection(hub, {
    provider: 'gemini',
    slot: 'heavy',
  });
  assert.equal(legacyFallback.key, GEMINI_KEY);
  assert.equal(legacyFallback.explicit, false);

  assert.equal(await f.placement.resolveSelection(hub, { provider: 'claude', slot: 'light' }), null);

  await assert.rejects(
    () => f.placement.resolveSelection(hub, { quota_pool: 'unknown-pool' }),
    (err) => err.status === 400
  );
  await assert.rejects(
    () => f.placement.resolveSelection(hub, { quota_pool: 'third-party', provider: 'claude' }),
    (err) => err.status === 400
  );
});

test('target catalog absence and wait evidence preservation', async () => {
  const f = makeFixture();
  const now = Date.parse('2026-12-09T10:00:00.000Z');
  f.pins['gemini-third-party'].light = { model: 'claude-sonnet-4', effort: 'high' };
  f.catalog = { state: 'known', models: [{ value: 'gemini-3.8-flash', label: 'Gemini', pool: 'gemini', efforts: ['low'] }] };

  const missingCatalogRes = await f.placement.resolveEntries({}, {
    machine: 'remote',
    slot: 'light',
    settings: f.settings,
    machines: f.machines,
    readings: f.readings,
    now,
  });

  assert.equal(missingCatalogRes[THIRD_PARTY_KEY].ok, false);
  assert.match(missingCatalogRes[THIRD_PARTY_KEY].reason, /unavailable/);
  assert.equal(missingCatalogRes[GEMINI_KEY].ok, true);
  assert.equal(missingCatalogRes[GEMINI_KEY].model, 'gemini-3.8-flash');
  assert.equal(missingCatalogRes[GEMINI_KEY].effort, 'low');
  assert.equal(missingCatalogRes[GEMINI_KEY].sign_in_generation, 'gen-1');

  // When Gemini is also over quota in legacy readings, preserve legacy wait evidence.
  f.readings['default-gemini'].five_hour = { used: 95, resets_at: '2026-12-09T14:00:00.000Z' };
  const bothBlocked = await f.placement.resolveEntries({}, {
    machine: 'remote',
    slot: 'light',
    settings: f.settings,
    machines: f.machines,
    readings: f.readings,
    now,
  });
  assert.equal(bothBlocked[GEMINI_KEY].ok, false);
  assert.equal(bothBlocked[GEMINI_KEY].blocked_until, '2026-12-09T14:00:00.000Z');
});

test('third-party quota dry while Gemini available preserves wait evidence and keeps Gemini eligible', async () => {
  const f = makeFixture();
  const now = Date.parse('2026-12-09T10:00:00.000Z');
  f.eligible = {
    eligible: false,
    reason: 'third-party 5h limit reached',
    blocked_until: '2026-12-09T13:00:00.000Z',
    retry_at: '2026-12-09T10:05:00.000Z',
  };

  const res = await f.placement.resolveEntries({}, {
    machine: 'remote',
    slot: 'light',
    settings: f.settings,
    machines: f.machines,
    readings: f.readings,
    now,
  });

  assert.deepEqual(res[THIRD_PARTY_KEY], {
    ok: false,
    key: THIRD_PARTY_KEY,
    quota_pool: 'third-party',
    physicalProvider: PHYSICAL_PROVIDER,
    reason: 'third-party 5h limit reached',
    blocked_until: '2026-12-09T13:00:00.000Z',
    retry_at: '2026-12-09T10:05:00.000Z',
  });

  assert.equal(res[GEMINI_KEY].ok, true);
  assert.equal(res[GEMINI_KEY].key, GEMINI_KEY);
  assert.equal(res[GEMINI_KEY].quota_pool, 'gemini');
  assert.equal(res[GEMINI_KEY].account.id, 'default-gemini');
  assert.equal(res[GEMINI_KEY].model, 'gemini-3.8-flash');
  assert.equal(res[GEMINI_KEY].effort, 'low');
  assert.equal(res[GEMINI_KEY].sign_in_generation, 'gen-1');
  assert.deepEqual(f.calls.filter(([type]) => type === 'quota').map(([, args]) => [args.quota_pool, args.account, args.machine, args.sign_in_generation]), [
    ['gemini', 'default-gemini', 'remote', 'gen-1'],
    ['third-party', 'default-gemini', 'remote', 'gen-1'],
  ]);
});

test('worker-only pin cannot move lead reserve and reserve uses configured lead slot', async () => {
  const f = makeFixture();
  // light has a third-party pin, but heavy (lead slot) does not.
  const reserved = await f.placement.resolveLeadReserve({}, {
    settings: f.settings,
    machines: f.machines,
    machine: 'remote',
  });
  assert.equal(reserved, GEMINI_KEY);

  // Uses configured lead slot (critical) and skips third-party if its model is absent from target catalog.
  f.settings.other_agents.lead = 'critical';
  f.pins['gemini-third-party'].critical = { model: 'claude-missing', effort: 'high' };
  const reservedMissingCatalog = await f.placement.resolveLeadReserve({}, {
    settings: f.settings,
    machines: f.machines,
    machine: 'remote',
  });
  assert.equal(reservedMissingCatalog, GEMINI_KEY);

  // When third-party lead cell is configured and in target catalog, it wins even if third-party quota is dry.
  f.pins['gemini-third-party'].critical = { model: 'claude-opus-4', effort: 'high' };
  f.eligible = { eligible: false, reason: 'quota dry' };
  const reservedThirdParty = await f.placement.resolveLeadReserve({}, {
    settings: f.settings,
    machines: f.machines,
    machine: 'remote',
  });
  assert.equal(reservedThirdParty, THIRD_PARTY_KEY);
  assert.equal(f.calls.some(([type]) => type === 'quota'), false);

  // Non-Antigravity lead reserve order is preserved.
  f.settings.lead_order = ['claude', 'gemini-third-party', 'gemini'];
  assert.equal(await f.placement.resolveLeadReserve({}), 'claude');
});

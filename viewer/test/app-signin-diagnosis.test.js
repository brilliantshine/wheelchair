'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const kimi = require('../../connectors/kimi/machine.js');
const { makeTempSync } = require('../../test-support/run-dir.js');
require('./helpers/isolate-models.js');
process.env.WHEELCHAIR_MODELS = path.join(makeTempSync('signin-diag-models-'), 'models');

const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const { choose, signInEligibility } = require('../app/balancer.js');
const { makeDir } = require('./helpers/server.js');

const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();

async function setupFixture({
  changes = {},
  readings = {},
  status = {},
  machineKey = 'hub',
  machinesMap = null,
} = {}) {
  const hub = new Hub({ stateDir: await makeDir('signin-diag-') });
  await hub.state.init();
  const registry = machinesMap || { [machineKey]: { name: machineKey, address: '127.0.0.1', port: 7374 } };
  hub.machines = async () => registry;
  hub.state.resolveMachine = async (configured, name) => configured[name] || (name === 'hub' ? registry[machineKey] : null);
  hub.call = async () => status;
  hub.allThreads = async () => [];
  await settings.update(hub, (s) => {
    for (const a of s.accounts) {
      if (a.provider === 'claude' || a.provider === 'gpt') a.paused = false;
    }
    Object.assign(s, changes);
  });
  for (const [id, reading] of Object.entries(readings)) {
    await usage.record(hub, { account: id, at: new Date().toISOString(), ...reading });
  }
  return hub;
}

test('Spec 1: confirmed sign-out on ready provider picks first signed-out account with room and preserves wait shape', async () => {
  const hub = await setupFixture({
    machineKey: 'hearth',
    changes: { lead_order: ['claude', 'gpt'] },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' },
      ],
    },
  });

  const result = await choose(hub, { machine: 'hub' }, 'lead');
  assert.ok(result.wait);
  assert.equal(result.wait.provider, 'claude');
  assert.equal(result.wait.reason, 'no account has room');
  assert.deepEqual(result.signIn, {
    target: { provider: 'claude', account: 'default-claude', machine: 'hearth' },
    disproved: false,
    signedIn: [],
  });

  // Distinguish built-in defaults across providers when claude is paused or gpt is first.
  const gptFirst = await setupFixture({
    machineKey: 'hearth',
    changes: { lead_order: ['gpt', 'claude'] },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' },
      ],
    },
  });
  const gptResult = await choose(gptFirst, { machine: 'hub' }, 'lead');
  assert.equal(gptResult.signIn.target.provider, 'gpt');
  assert.equal(gptResult.signIn.target.account, 'default-gpt');
  assert.equal(gptResult.signIn.target.machine, 'hearth');
});

test('Spec 1: missing or outdated fallback tool does not veto ready sign-in path', async () => {
  for (const fallbackTool of ['missing', 'outdated']) {
    const hub = await setupFixture({
      changes: { lead_order: ['claude', 'gpt'] },
      status: {
        claude: { installed: true, logged_in: false, tool_observation: 'ready' },
        codex: { installed: fallbackTool === 'outdated', logged_in: false, tool_observation: fallbackTool },
        accounts: [
          { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
          { id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' },
        ],
      },
    });
    const result = await choose(hub, { machine: 'hub' }, 'lead');
    assert.deepEqual(result.signIn, {
      target: { provider: 'claude', account: 'default-claude', machine: 'hub' },
      disproved: false,
      signedIn: [],
      unavailable: ['default-gpt'],
    });
  }
});

test('Spec 1: pending, failed, malformed tool checks and unknown login block diagnosis and preserve through unknowns', async () => {
  for (const badTool of ['pending', 'failed', 'error', null, undefined, 123]) {
    const hub = await setupFixture({
      changes: { lead_order: ['claude', 'gpt'] },
      status: {
        claude: { installed: true, logged_in: false, tool_observation: 'ready' },
        codex: { installed: true, logged_in: false, tool_observation: badTool },
        accounts: [
          { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
          { id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' },
        ],
      },
    });
    const result = await choose(hub, { machine: 'hub' }, 'lead');
    assert.ok(result.wait);
    assert.equal(result.signIn, undefined);
  }

  // Ready account with unknown login prevents inference and does not disprove.
  const unknownLogin = await setupFixture({
    changes: { lead_order: ['claude', 'gpt'] },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', logged_in: false },
      ],
    },
  });
  assert.equal((await choose(unknownLogin, { machine: 'hub' }, 'lead')).signIn, undefined);
});

test('Spec 1: signed-in capacity-blocked ready account disproves diagnosis and populates signedIn', async () => {
  const hub = await setupFixture({
    changes: { lead_order: ['claude', 'gpt'] },
    readings: { 'default-gpt': { week: { used: 100, resets_at: future(12) } } },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: true, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', logged_in: true, login_observation: 'signed_in' },
      ],
    },
  });
  const result = await choose(hub, { machine: 'hub' }, 'lead');
  assert.ok(result.wait);
  assert.deepEqual(result.signIn, {
    target: null,
    disproved: true,
    signedIn: ['default-gpt'],
    unavailable: ['default-gpt'],
  });
});

test('Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown', async () => {
  const hub = await setupFixture({
    changes: { lead_order: ['claude', 'gpt'] },
    readings: { 'default-gpt': { week: { used: 100, resets_at: future(12) } } },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: true, tool_observation: 'failed' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', logged_in: true, login_observation: 'signed_in' },
      ],
    },
  });
  const result = await choose(hub, { machine: 'hub' }, 'lead');
  assert.ok(result.wait);
  assert.deepEqual(result.signIn, {
    target: null,
    disproved: false,
    signedIn: ['default-gpt'],
    unavailable: ['default-gpt'],
  });
});

test('Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves', async () => {
  const oneWithRoom = await setupFixture({
    changes: {
      lead_order: ['claude'],
      accounts: [
        { id: 'default-claude', provider: 'claude', name: 'default', plan: 'pro', weight: 1, paused: false },
        { id: 'claude-two', provider: 'claude', name: 'two', plan: 'pro', weight: 1, paused: false },
      ],
    },
    readings: { 'default-claude': { week: { used: 95, resets_at: future(12) } } },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'claude-two', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
      ],
    },
  });
  const picked = await choose(oneWithRoom, { machine: 'hub' }, 'lead');
  assert.deepEqual(picked.signIn, {
    target: { provider: 'claude', account: 'claude-two', machine: 'hub' },
    disproved: false,
    signedIn: [],
    unavailable: ['default-claude'],
  });

  const noneWithRoom = await setupFixture({
    changes: {
      lead_order: ['claude'],
      accounts: [
        { id: 'default-claude', provider: 'claude', name: 'default', plan: 'pro', weight: 1, paused: false },
        { id: 'claude-two', provider: 'claude', name: 'two', plan: 'pro', weight: 1, paused: false },
      ],
    },
    readings: {
      'default-claude': { week: { used: 95, resets_at: future(12) } },
      'claude-two': { limited_until: future(2) },
    },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'claude-two', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
      ],
    },
  });
  const blocked = await choose(noneWithRoom, { machine: 'hub' }, 'lead');
  assert.deepEqual(blocked.signIn, {
    target: null,
    disproved: true,
    signedIn: [],
    unavailable: ['default-claude', 'claude-two'],
  });
});

test('Spec 1: unseeded named account isolation, failed inventory, and unverified present slots', async () => {
  const accounts = [
    { id: 'default-gpt', provider: 'gpt', name: 'default', plan: 'plus', weight: 1, paused: true },
    { id: 'named-gpt', provider: 'gpt', name: 'Named', plan: 'plus', weight: 1, paused: false },
  ];

  // 1. Complete inventory without named-gpt -> confirmed signed out.
  const absent = await setupFixture({
    changes: { lead_order: ['gpt'], accounts },
    status: {
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' }],
      account_inventory: { complete: true, slots: ['other-slot'] },
    },
  });
  assert.deepEqual((await choose(absent, { machine: 'hub' }, 'lead')).signIn, {
    target: { provider: 'gpt', account: 'named-gpt', machine: 'hub' },
    disproved: false,
    signedIn: [],
  });

  // Claude's credentials are not guaranteed to be isolated to the named directory.
  const claudeAbsent = await setupFixture({
    changes: {
      lead_order: ['claude'],
      accounts: [
        { id: 'default-claude', provider: 'claude', name: 'default', plan: 'pro', weight: 1, paused: true },
        { id: 'named-claude', provider: 'claude', name: 'Named', plan: 'pro', weight: 1, paused: false },
      ],
    },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [],
      account_inventory: { complete: true, slots: [] },
    },
  });
  const claudeResult = await choose(claudeAbsent, { machine: 'hub' }, 'lead');
  assert.ok(claudeResult.wait);
  assert.equal(claudeResult.signIn, undefined);

  // 2. Incomplete inventory -> unknown, blocks diagnosis.
  const incomplete = await setupFixture({
    changes: { lead_order: ['gpt'], accounts },
    status: {
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' }],
      account_inventory: { complete: false, slots: [] },
    },
  });
  assert.equal((await choose(incomplete, { machine: 'hub' }, 'lead')).signIn, undefined);

  // 3. Present slot without login_observation (invalid/missing marker) -> unknown, blocks diagnosis.
  const unverified = await setupFixture({
    changes: { lead_order: ['gpt'], accounts },
    status: {
      codex: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: false, login_observation: 'signed_out' }],
      account_inventory: { complete: true, slots: ['named-gpt'] },
    },
  });
  assert.equal((await choose(unverified, { machine: 'hub' }, 'lead')).signIn, undefined);
});

test('Kimi guidance uses missing named slot evidence, not existing credentials', async () => {
  const accounts = [{ id: 'named-kimi', provider: 'kimi', name: 'Named', plan: 'unknown', weight: 1, paused: false }];
  const changes = { lead_order: ['kimi'], accounts, retired_accounts: ['default-kimi'] };
  const tool = { installed: true, logged_in: false, tool_observation: 'ready' };
  const base = `default_model = "kimi-code/k3"
[providers."managed:kimi-code"]
type = "kimi"
api_key = ""
base_url = "https://api.kimi.ai/coding/v1"
[providers."managed:kimi-code".oauth]
key = "oauth/missing"
oauth_host = "https://auth.kimi.ai"
[models."kimi-code/k3"]
provider = "managed:kimi-code"
model = "k3"
`;
  for (const config of [base, base.replace('key = "oauth/missing"', 'storage = "file"\nkey = "oauth/missing"') + 'api_key = "synthetic-model-key"\n']) {
    const dir = makeTempSync('kimi-diagnosis-');
    fs.writeFileSync(path.join(dir, 'config.toml'), config);
    const evidence = kimi.loginStatus(dir);
    assert.deepEqual(evidence, { logged_in: false, authenticated: false });
    const hub = await setupFixture({ changes, status: { kimi: tool, accounts: [{ id: 'named-kimi', cli: 'kimi', ...evidence }], account_inventory: { complete: true, slots: ['named-kimi'] } } });
    const result = await choose(hub, { machine: 'hub' }, 'lead');
    assert.equal(result.wait.reason, 'no kimi account has room');
    assert.equal(result.signIn, undefined);
  }
  const defaultUnknown = await setupFixture({
    changes: { lead_order: ['kimi'], accounts },
    status: { kimi: tool, accounts: [], account_inventory: { complete: true, slots: [] } },
  });
  const defaultResult = await choose(defaultUnknown, { machine: 'hub' }, 'lead');
  assert.equal(defaultResult.wait.reason, 'no kimi account has room');
  assert.equal(defaultResult.signIn, undefined);

  for (const [inventory, expected] of [
    [{ complete: true, slots: [] }, true],
    [{ complete: true, slots: ['named-kimi'] }, false],
    [{ complete: false, slots: [] }, false],
  ]) {
    const hub = await setupFixture({ changes, status: { kimi: tool, accounts: [], account_inventory: inventory } });
    const result = await choose(hub, { machine: 'hub' }, 'lead');
    assert.ok(result.wait);
    if (expected) assert.deepEqual(result.signIn, { target: { provider: 'kimi', account: 'named-kimi', machine: 'hub' }, disproved: false, signedIn: [] });
    else assert.equal(result.signIn, undefined);
  }
});

test('Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations', async () => {
  // Legacy status without observations -> signIn omitted, scheduler behavior unchanged.
  const legacy = await setupFixture({
    changes: { lead_order: ['claude'] },
    status: {
      claude: { installed: true, logged_in: false },
      accounts: [{ id: 'default-claude', cli: 'claude', logged_in: false }],
    },
  });
  const legacyWait = await choose(legacy, { machine: 'hub' }, 'lead');
  assert.ok(legacyWait.wait);
  assert.equal(legacyWait.signIn, undefined);

  // Non-lead roles never include signIn.
  const workerHub = await setupFixture({
    changes: { worker_order: ['claude'] },
    status: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      accounts: [{ id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' }],
    },
  });
  assert.equal((await choose(workerHub, { machine: 'hub' }, 'worker')).signIn, undefined);

  // Retry-local preflight exclusion mutating machineState.accounts[id] = false does not create signed_out evidence.
  const preflightHub = await setupFixture({
    changes: { lead_order: ['gpt'] },
    status: {
      codex: { installed: true, logged_in: true, tool_observation: 'ready' },
      accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: true, login_observation: 'signed_in' }],
    },
  });
  const first = await choose(preflightHub, { machine: 'hub' }, 'lead');
  assert.equal(first.account.id, 'default-gpt');
  assert.deepEqual(first.signIn, { target: null, disproved: true, signedIn: ['default-gpt'] });
  const machineState = await usage.machineAccounts(preflightHub);
  machineState.hub.accounts['default-gpt'] = false;
  const fallback = await choose(preflightHub, { machine: 'hub' }, 'lead');
  assert.ok(fallback.wait);
  assert.deepEqual(fallback.signIn, { target: null, disproved: true, signedIn: ['default-gpt'] });
});

test('signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls', async () => {
  let called = false;
  const hub = await setupFixture({
    machineKey: 'hearth',
    changes: {
      lead_order: ['claude', 'gpt'],
      accounts: [
        { id: 'default-claude', provider: 'claude', name: 'default', plan: 'pro', weight: 1, paused: false },
        { id: 'paused-claude', provider: 'claude', name: 'paused', plan: 'pro', weight: 1, paused: true },
        { id: 'default-gpt', provider: 'gpt', name: 'default', plan: 'plus', weight: 1, paused: false },
      ],
    },
    status: {},
  });
  hub.call = async () => { called = true; throw new Error('network call not allowed'); };

  const unpinned = await signInEligibility(hub, { machine: 'hub' }, 'top');
  assert.equal(called, false);
  assert.equal(unpinned.machine, 'hearth');
  assert.deepEqual(unpinned.accounts.map((a) => a.id), ['default-claude', 'default-gpt']);

  // Pinned lead only includes its pinned provider.
  const pinned = await signInEligibility(hub, { machine: 'hub', provider: 'gpt' }, 'top');
  assert.deepEqual(pinned.accounts.map((a) => a.id), ['default-gpt']);

  // Pinned lead with disabled harness returns empty accounts.
  await settings.update(hub, (s) => { s.harnesses.gpt = false; });
  const disabledPin = await signInEligibility(hub, { machine: 'hub', provider: 'gpt' }, 'top');
  assert.deepEqual(disabledPin.accounts, []);
});

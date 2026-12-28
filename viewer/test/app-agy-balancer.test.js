'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir.js');

require('./helpers/isolate-models.js');
process.env.WHEELCHAIR_MODELS = path.join(makeTempSync('agy-balancer-models-'), 'models');

const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const { choose, signInEligibility, reservedProvider } = require('../app/balancer.js');
const { makeDir } = require('./helpers/server.js');

const MODEL_SH = path.join(__dirname, '../../codex/model.sh');

function runModelSh(args) {
  return execFileSync(MODEL_SH, args, {
    env: { ...process.env, WHEELCHAIR_MODELS: process.env.WHEELCHAIR_MODELS },
    encoding: 'utf8',
  }).trim();
}

async function makeFixture(t, {
  settingsPatch = {},
  pins = [
    ['gemini', 'light', 'gemini-3.8-flash', 'low'],
    ['gemini', 'standard', 'gemini-3.8-flash', 'medium'],
    ['gemini', 'heavy', 'gemini-3.8-flash', 'high'],
    ['gemini', 'critical', 'gemini-3.8-flash', 'high'],
    ['gemini-third-party', 'light', 'claude-sonnet-4', 'medium'],
    ['gemini-third-party', 'standard', 'none'],
    ['gemini-third-party', 'heavy', 'none'],
    ['gemini-third-party', 'critical', 'none'],
  ],
  signed = ['default-claude', 'default-gpt', 'default-gemini'],
  catalog = {
    state: 'known',
    models: [
      { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pool: 'gemini', efforts: ['low', 'medium', 'high'] },
      { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', pool: 'third-party', efforts: ['low', 'medium'] },
      { value: 'claude-opus-4', label: 'Claude Opus 4', pool: 'third-party', efforts: ['medium', 'high'] },
    ],
  },
  thirdPartyEligible = { eligible: true },
  splitQuotas = 1,
  generation = 'gen-1',
  readings = {},
} = {}) {
  runModelSh(['reset']);
  for (const args of pins) runModelSh(['set', ...args]);

  const hub = new Hub({ stateDir: await makeDir('agy-balancer-') });
  await hub.state.init();

  const state = {
    catalog,
    thirdPartyEligible,
    splitQuotas,
    generation,
    calls: [],
    settings: {
      ...(await settings.load(hub)),
      save_for_leads: false,
      within: 'soonest',
      leave: 10,
      margin: 5,
      ...settingsPatch,
    },
  };

  const origLoad = settings.load;
  const origThirdPartyEligibility = usage.thirdPartyEligibility;
  t.after(() => {
    settings.load = origLoad;
    usage.thirdPartyEligibility = origThirdPartyEligibility;
    runModelSh(['reset']);
  });

  settings.load = async () => state.settings;
  usage.thirdPartyEligibility = async (_hub, args) => {
    state.calls.push(['quota', args]);
    return typeof state.thirdPartyEligible === 'function'
      ? state.thirdPartyEligible(args)
      : state.thirdPartyEligible;
  };

  hub.machines = async () => ({ remote: { name: 'remote' } });
  hub.allThreads = async () => [];
  hub.call = async (_machine, endpoint) => {
    state.calls.push(['call', endpoint]);
    if (endpoint === '/v1/status') {
      return {
        claude: { installed: true },
        codex: { installed: true },
        agy: { installed: true },
        kimi: { installed: true },
        pi: { installed: true },
        version: hub.codeVersion,
        split_quotas: state.splitQuotas,
        sign_in_generation: state.generation,
        accounts: signed.map((id) => ({
          id,
          cli: id.includes('gpt') ? 'codex' : id.includes('gemini') ? 'agy' : 'claude',
          logged_in: true,
        })),
      };
    }
    if (endpoint === '/v1/model-catalog') {
      return state.catalog;
    }
    return {};
  };

  for (const [id, reading] of Object.entries(readings)) {
    await usage.record(hub, { account: id, at: new Date().toISOString(), ...reading });
  }

  return { hub, state };
}

test('explicit Gemini vs legacy third party and no cross-entry fallback', async (t) => {
  const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
  const { hub, state } = await makeFixture(t, {
    settingsPatch: {
      worker_order: ['gemini-third-party', 'gemini', 'claude'],
    },
  });

  // Legacy provider: gemini without quota_pool resolves to third-party at light (where third-party pin exists).
  const legacyLight = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(legacyLight.provider, 'gemini');
  assert.equal(legacyLight.account.id, 'default-gemini');
  assert.equal(legacyLight.selection_key, 'gemini-third-party');
  assert.equal(legacyLight.quota_pool, 'third-party');
  assert.equal(legacyLight.model, 'claude-sonnet-4');
  assert.equal(legacyLight.effort, 'medium');
  assert.equal(legacyLight.sign_in_generation, 'gen-1');

  const legacyProviderLight = await choose(hub, { machine: 'remote' }, 'worker', 'light', { provider: 'gemini' });
  assert.equal(legacyProviderLight.selection_key, 'gemini-third-party');
  assert.equal(legacyProviderLight.quota_pool, 'third-party');

  const legacyCliLight = await choose(hub, { machine: 'remote' }, 'worker', 'light', { cli: 'agy' });
  assert.equal(legacyCliLight.selection_key, 'gemini-third-party');
  assert.equal(legacyCliLight.quota_pool, 'third-party');

  // Legacy provider: gemini at standard (where third-party pin is none) resolves to gemini.
  const legacyStandard = await choose(hub, { machine: 'remote' }, 'worker', 'standard', { provider: 'gemini' });
  assert.equal(legacyStandard.selection_key, 'gemini');
  assert.equal(legacyStandard.quota_pool, 'gemini');
  assert.equal(legacyStandard.model, 'gemini-3.8-flash');

  // Explicit quota_pool: 'gemini' stays in gemini even at light where third-party has a pin.
  const explicitGemini = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'gemini' });
  assert.equal(explicitGemini.provider, 'gemini');
  assert.equal(explicitGemini.selection_key, 'gemini');
  assert.equal(explicitGemini.quota_pool, 'gemini');
  assert.equal(explicitGemini.model, 'gemini-3.8-flash');
  assert.equal(explicitGemini.effort, 'low');

  // Explicit quota_pool: 'gemini' never crosses to third-party when gemini quota is dry.
  await usage.record(hub, {
    account: 'default-gemini',
    at: new Date().toISOString(),
    five_hour: { used: 95, resets_at: future(2) },
  });
  const waitGemini = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'gemini' });
  assert.ok(waitGemini.wait);
  assert.equal(waitGemini.wait.provider, 'gemini');
  assert.equal(waitGemini.wait.quota_pool, 'gemini');
  assert.equal(waitGemini.wait.selection_key, 'gemini');

  // Explicit quota_pool: 'third-party' never crosses to gemini when third-party quota is dry.
  state.thirdPartyEligible = {
    eligible: false,
    reason: 'third-party 5h limit reached',
    blocked_until: future(3),
    retry_at: future(0.1),
  };
  const waitThirdParty = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party' });
  assert.ok(waitThirdParty.wait);
  assert.equal(waitThirdParty.wait.provider, 'gemini');
  assert.equal(waitThirdParty.wait.quota_pool, 'third-party');
  assert.equal(waitThirdParty.wait.selection_key, 'gemini-third-party');
  assert.equal(waitThirdParty.wait.reason, 'third-party 5h limit reached');
  assert.equal(waitThirdParty.wait.retry_at, state.thirdPartyEligible.retry_at);

  // Invalid or conflicting quota_pool rejects with 400.
  await assert.rejects(choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'bad' }), { status: 400 });
  await assert.rejects(choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party', provider: 'claude' }), { status: 400 });
  await assert.rejects(choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party', not_provider: 'claude' }), { status: 400 });
});

test('explicit Antigravity requests retain the entry for leads and verifiers', async (t) => {
  const { hub } = await makeFixture(t, {
    settingsPatch: { lead_order: ['gemini', 'gpt'], worker_order: ['gemini', 'gpt'], review_families: 'gpt' },
  });
  const thread = { machine: 'remote' };
  const lead = await choose(hub, thread, 'lead', 'top', { provider: 'gemini', quota_pool: 'gemini' });
  const verifier = await choose(hub, thread, 'verifier', 'top', { quota_pool: 'gemini' });
  assert.equal(lead.quota_pool, 'gemini');
  assert.equal(verifier.quota_pool, 'gemini');
  assert.equal(verifier.account.id, 'default-gemini');
});

test('an explicit pool omitted from the role ladder stays in that pool while waiting', async (t) => {
  const { hub } = await makeFixture(t, {
    settingsPatch: { worker_order: ['gemini', 'gpt'] },
  });
  const { wait } = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party' });
  assert.equal(wait.quota_pool, 'third-party');
  assert.equal(wait.selection_key, 'gemini-third-party');
  assert.match(wait.reason, /third party.*outside this role's provider ladder/);
});

test('separation with other quota dry and physical filter mapping', async (t) => {
  const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
  const { hub, state } = await makeFixture(t, {
    settingsPatch: {
      worker_order: ['gemini-third-party', 'gemini', 'claude'],
    },
  });

  // Third-party quota dry -> normal ladder falls through to gemini.
  state.thirdPartyEligible = {
    eligible: false,
    reason: 'third-party 5h limit reached',
    blocked_until: future(2),
  };
  const pickedGemini = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(pickedGemini.provider, 'gemini');
  assert.equal(pickedGemini.selection_key, 'gemini');
  assert.equal(pickedGemini.quota_pool, 'gemini');
  assert.equal(pickedGemini.model, 'gemini-3.8-flash');

  // Gemini quota dry while third-party eligible -> normal ladder picks gemini-third-party.
  state.thirdPartyEligible = { eligible: true };
  await usage.record(hub, {
    account: 'default-gemini',
    at: new Date().toISOString(),
    five_hour: { used: 95, resets_at: future(2) },
  });
  const pickedThirdParty = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(pickedThirdParty.provider, 'gemini');
  assert.equal(pickedThirdParty.selection_key, 'gemini-third-party');
  assert.equal(pickedThirdParty.quota_pool, 'third-party');

  // not_provider: 'gemini' excludes both Antigravity entries and falls back to claude.
  const excludedPhysical = await choose(hub, { machine: 'remote' }, 'worker', 'light', { not_provider: 'gemini' });
  assert.equal(excludedPhysical.provider, 'claude');

  // providerFilter maps to physical provider.
  const filteredPhysical = await choose(hub, { machine: 'remote' }, 'worker', 'light', {
    providerFilter: (p) => p !== 'gemini',
  });
  assert.equal(filteredPhysical.provider, 'claude');
});

test('lead reserve with worker-only pin and lead slot modelOnly', async (t) => {
  const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
  const { hub, state } = await makeFixture(t, {
    settingsPatch: {
      save_for_leads: true,
      lead_order: ['gemini-third-party', 'gemini', 'claude', 'any'],
      worker_order: ['gemini-third-party', 'gemini', 'claude'],
      other_agents: { lead: 'heavy', 'sub-lead': 'heavy', worker: 'light', reviewer: 'heavy', verifier: 'heavy', mapper: 'standard', designer: 'standard', researcher: 'light' },
    },
  });

  // gemini-third-party has a worker-only pin (light) and no lead pin (heavy):
  // reserve skips gemini-third-party and chooses gemini, so worker still picks gemini-third-party first!
  const workerPick = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(workerPick.selection_key, 'gemini-third-party');
  assert.equal(workerPick.quota_pool, 'third-party');

  // When gemini-third-party has a valid lead pin at heavy, it becomes the lead reserve (even if third-party quota is dry)
  // and worker moves gemini-third-party to the end, picking gemini instead!
  runModelSh(['set', 'gemini-third-party', 'heavy', 'claude-opus-4', 'high']);
  const workerWithLeadReserve = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(workerWithLeadReserve.selection_key, 'gemini');
  assert.equal(workerWithLeadReserve.quota_pool, 'gemini');

  // If third-party lead model is missing from target catalog, reserve falls back to gemini.
  state.generation = 'gen-2';
  state.catalog = {
    state: 'known',
    models: [
      { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pool: 'gemini', efforts: ['low', 'medium', 'high'] },
      { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', pool: 'third-party', efforts: ['low', 'medium'] },
    ],
  };
  const workerAfterCatalogMiss = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(workerAfterCatalogMiss.selection_key, 'gemini-third-party');

  // Synchronous reservedProvider retains physical provider.
  assert.equal(reservedProvider(state.settings, { remote: { accounts: { 'default-gemini': true } } }, 'remote'), 'gemini');

  // Quota dry on third-party still doesn't block reserve check (modelOnly: true).
  state.thirdPartyEligible = { eligible: false, reason: 'quota dry', blocked_until: future(1) };
  state.generation = 'gen-3';
  state.catalog = {
    state: 'known',
    models: [
      { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pool: 'gemini', efforts: ['low', 'medium', 'high'] },
      { value: 'claude-opus-4', label: 'Claude Opus 4', pool: 'third-party', efforts: ['medium', 'high'] },
    ],
  };
  const workerWhenReserveDry = await choose(hub, { machine: 'remote' }, 'worker', 'light');
  assert.equal(workerWhenReserveDry.selection_key, 'gemini');
});

test('target known miss and no misleading ETA for null reset', async (t) => {
  const { hub, state } = await makeFixture(t, {
    settingsPatch: {
      worker_order: ['gemini-third-party'],
    },
    catalog: {
      state: 'known',
      models: [
        { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pool: 'gemini', efforts: ['low', 'medium', 'high'] },
      ],
    },
  });

  // Target known catalog missing claude-sonnet-4 -> wait with unavailable reason.
  const miss = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party' });
  assert.ok(miss.wait);
  assert.equal(miss.wait.provider, 'gemini');
  assert.equal(miss.wait.quota_pool, 'third-party');
  assert.equal(miss.wait.selection_key, 'gemini-third-party');
  assert.match(miss.wait.reason, /unavailable/);

  // Null reset on exhausted third-party window -> no misleading blocked_until ETA.
  state.generation = 'gen-2';
  state.catalog = {
    state: 'known',
    models: [
      { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', pool: 'third-party', efforts: ['low', 'medium'] },
    ],
  };
  state.thirdPartyEligible = {
    eligible: false,
    reason: 'third-party 5h limit reached (reset unknown)',
    blocked_until: null,
    retry_at: '2026-12-09T10:05:00.000Z',
  };
  const nullResetWait = await choose(hub, { machine: 'remote' }, 'worker', 'light', { quota_pool: 'third-party' });
  assert.ok(nullResetWait.wait);
  assert.equal(nullResetWait.wait.blocked_until, null);
  assert.equal(nullResetWait.wait.retry_at, '2026-12-09T10:05:00.000Z');
  assert.equal(nullResetWait.wait.until, '2026-12-09T10:05:00.000Z');
  assert.equal(nullResetWait.wait.reason, 'third-party 5h limit reached (reset unknown)');
});

test('preserved standalone review/roles and deduplicated signInEligibility', async (t) => {
  const { hub, state } = await makeFixture(t, {
    settingsPatch: {
      lead_order: ['gemini-third-party', 'gemini', 'claude', 'any'],
      worker_order: ['claude', 'gpt', 'gemini-third-party', 'gemini'],
      review_families: 'claude',
    },
  });

  // Standalone review keeps claude and existing return shape.
  const reviewer = await choose(hub, { machine: 'remote' }, 'reviewer');
  assert.equal(reviewer.provider, 'claude');
  assert.equal(reviewer.account.id, 'default-claude');
  assert.equal(reviewer.selection_key, undefined);
  assert.equal(reviewer.quota_pool, undefined);

  // Standalone worker keeps claude.
  const worker = await choose(hub, { machine: 'remote' }, 'worker');
  assert.equal(worker.provider, 'claude');
  assert.equal(worker.selection_key, undefined);

  // signInEligibility deduplicates physical default-gemini across both Antigravity entries.
  runModelSh(['set', 'gemini-third-party', 'heavy', 'claude-opus-4', 'high']);
  const elig = await signInEligibility(hub, { machine: 'remote' }, 'top');
  const geminiAccounts = elig.accounts.filter((a) => a.provider === 'gemini');
  assert.equal(geminiAccounts.length, 1);
  assert.equal(geminiAccounts[0].id, 'default-gemini');

  // Disabling physical gemini excludes both entries from signInEligibility.
  state.settings.harnesses.gemini = false;
  const eligDisabled = await signInEligibility(hub, { machine: 'remote' }, 'top');
  assert.equal(eligDisabled.accounts.some((a) => a.provider === 'gemini'), false);
});

test('Ready and dispatch resolve the installer-registered hostname for a local Antigravity start', async (t) => {
  const { hub, state } = await makeFixture(t);
  const http = require('node:http');
  const fs = require('node:fs/promises');
  const { closeHttpServer } = require('../../test-support/http-teardown.js');
  const posts = [];
  const server = http.createServer(async (request, response) => {
    assert.equal(request.url, '/v1/sessions');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers['x-wheelchair-machine-secret'], 'alias-fixture');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    posts.push(body);
    response.writeHead(201, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ name: body.name, status: 'ready' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => closeHttpServer(server));
  const { port } = server.address();
  const entry = { name: 'workstation', address: '127.0.0.1', port, secret: 'alias-fixture' };
  hub.machines = async () => ({ workstation: entry });
  await fs.writeFile(hub.state.machinesPath, JSON.stringify({ workstation: entry }));
  await fs.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port }));
  state.settings.harnesses = { ...state.settings.harnesses, claude: false, gpt: false, kimi: false, openrouter: false };
  state.settings.worker_order = ['gemini'];
  state.settings.lead_order = ['gemini'];

  const originalCall = hub.call;
  const catalogs = [];
  hub.call = async (machine, route, ...args) => {
    if (route === '/v1/model-catalog') catalogs.push(machine);
    if (route === '/v1/sessions') return hub.client.call(machine, route, ...args);
    return originalCall(machine, route, ...args);
  };
  const preview = await require('../app/harnesses.js').describe(hub);
  assert.equal(preview.can_start.worker.ok, true);
  const thread = { id: 'alias-thread', machine: 'hub', project: '/tmp/example', sessions: [], cards: [], pinned: {}, queues: {} };
  const session = await require('../app/sessions.js').startSession(hub, thread, { role: 'worker', tier: 'standard' });
  assert.equal(session.status, 'ready');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].model, 'gemini-3.8-flash');
  assert.equal(posts[0].quota_pool, 'gemini');
  assert.equal(posts[0].sign_in_generation, 'gen-1');
  assert.ok(catalogs.length);
  assert.ok(catalogs.every(machine => machine === 'workstation'));
});

test('native third-party limit fences its pool through an inventory failure and attributes after retry', async t => {
  const { drain } = require('../app/quota-pending');
  const { replacementPlacement, startSession } = require('../app/sessions');
  const { adoptNativeLaunch } = require('../app/lead-input');
  const { completion } = require('../../machine/lib/native/lead');
  let now = Date.now();
  const at = () => new Date(now).toISOString();
  const hub = new Hub({ stateDir: await makeDir('native-pool-limit-'), now: () => now });
  t.after(() => hub.close());
  await hub.state.init();
  const model = 'claude-sonnet-4';
  runModelSh(['reset']);
  runModelSh(['set', 'gemini-third-party', 'light', model, 'medium']);
  runModelSh(['set', 'gemini', 'light', 'gemini-3.8-flash', 'medium']);
  t.after(() => runModelSh(['reset']));
  await settings.update(hub, value => {
    value.worker_order = ['gemini-third-party', 'gemini'];
    value.harnesses.gemini = true;
    value.harnesses['gemini-third-party'] = true;
    value.save_for_leads = false;
  });
  const account = 'default-gemini';
  const machine = 'hub';
  const sign_in_generation = 'generation';
  const quota_pool = 'third-party';
  const status = { version: hub.codeVersion, split_quotas: 1, sign_in_generation,
    agy: { installed: true }, accounts: [{ id: account, cli: 'agy', logged_in: true }] };
  let failInventory = false, failures = 0;
  const starts = [];
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') {
      if (failInventory) {
        failInventory = false;
        failures++;
        throw Error('inventory unavailable');
      }
      return status;
    }
    if (route === '/v1/model-catalog') return { state: 'known', models: [
      { value: model, label: 'Claude', pool: quota_pool, efforts: ['medium'] },
      { value: 'gemini-3.8-flash', label: 'Gemini', pool: 'gemini', efforts: ['medium'] },
    ] };
    if (method === 'POST' && route === '/v1/sessions') {
      starts.push(body);
      return { name: body.name, role: body.role, thread_id: body.thread_id, status: 'ready' };
    }
    throw Error(`Unexpected machine call ${route}`);
  };
  const id = 'native-pool';
  const target = { name: 'wc-native-pool-worker', role: 'worker', provider: 'gemini', cli: 'agy', quota_pool,
    account, model, sign_in_generation, transport: 'native', status: 'ready', live: true, ready: true,
    turn_ended: false, session_instance: 'instance', pane_generation: 1, queue: [], _placement: { role: 'worker', tier: 'light', quota_pool } };
  adoptNativeLaunch(target, { ...target, native_runtime: { version: 1 },
    native_initial: { submit_id: 'role-instance', turn_id: 'turn' } });
  const thread = { id, machine, provider: 'gemini', cli: 'agy', project: '/fixture/project',
    sessions: [target], cards: [], pinned: {}, sent: [], asides: [], queues: {} };
  await hub.save(thread);
  const available = { state: 'present', five_hour: { used: 10, resets_at: null } };
  await usage.recordSplitProbe(hub, { account, machine, generation: sign_in_generation,
    at: at(), pools: { gemini: available, 'third-party': available } });
  const placement = pool => choose(hub, thread, 'worker', 'light', { quota_pool: pool });
  assert.equal((await placement(quota_pool)).account.id, account);
  failInventory = true;
  const event = completion({ thread: id, cli: 'agy', account,
    launch: { name: target.name, instance: target.session_instance, generation: 1 } },
  { status: 'failed', limited: true, turn: 'turn', seq: 1, at: at() });
  assert.deepEqual(await hub.event(event), { ok: true });
  await drain(hub, id);
  const held = await hub.thread(id);
  assert.equal(failures, 1);
  assert.equal(held.pending_quota[0].attempts, 1);
  assert.equal(held.sessions[0].limited_until, new Date(now + 3600000).toISOString());
  assert.equal(held.pending_quota[0].quota_pool, quota_pool);
  assert.match((await placement(quota_pool)).wait.reason, /attribution is pending/);
  assert.equal((await placement('gemini')).quota_pool, 'gemini');
  assert.equal(await replacementPlacement(hub, held, held.sessions[0]), null);
  assert.deepEqual(starts, []);
  const waiting = await startSession(hub, await hub.thread(id), target._placement);
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual(starts, []);
  const started = await startSession(hub, await hub.thread(id), { role: 'worker', tier: 'light', quota_pool: 'gemini' });
  assert.equal(started.account, account);
  assert.equal(started.quota_pool, 'gemini');
  assert.equal(starts.length, 1);

  now += 2000;
  await drain(hub, id);
  assert.equal((await hub.thread(id)).pending_quota, undefined);
  const attributed = await usage.thirdPartyEligibility(hub, { account, machine, sign_in_generation, now });
  assert.equal(attributed.eligible, false);
  assert.equal(attributed.blocked_until, held.sessions[0].limited_until);
  assert.equal((await placement('gemini')).account.id, account);
});

test('a split lead start restores its saved selection after restart and definite refusal', async t => {
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const { hub, state } = await makeFixture(t, { settingsPatch: { lead_order: ['gpt', 'gemini'], worker_order: ['gpt', 'gemini'] } });
  hub.codeVersion = 'test';
  const originalCall = hub.call;
  const statusCall = async (machine, route, method, body) => {
    if (route === '/v1/sessions' && method === 'POST') throw Error('lost reply');
    const response = await originalCall(machine, route, method, body);
    if (route === '/v1/status') return { ...response,
      codex: { installed: true, version: 'codex-cli 0.170.0', tool_observation: 'ready' },
      agy: { installed: true, version: 'Antigravity 1.6.4', tool_observation: 'ready' },
      native_starts: { projects: { '/project': { lead: { required: true, clis: ['codex', 'agy'] } } } },
    };
    return response;
  };
  hub.call = statusCall;
  const record = threads.emptyThread({ project: '/project', machine: 'remote' });
  Object.assign(record, { provider: 'gpt', cli: 'codex', quota_pool: 'third-party' });
  await hub.save(record);
  const pending = await sessions.startSession(hub, record, { role: 'lead' });
  assert.equal(pending.status, 'waiting');
  let saved = await hub.thread(record.id);
  assert.equal(saved.provider, 'gemini');
  assert.deepEqual(saved.sessions[0]._previous_lead, { provider: 'gpt', cli: 'codex', quota_pool: 'third-party' });
  await hub.close();
  const restarted = new Hub({ stateDir: hub.stateDir, codeVersion: 'test' });
  await restarted.state.init();
  restarted.machines = async () => ({ remote: { name: 'remote' } });
  restarted.call = async (machine, route, method, body) => {
    if (route === '/v1/sessions' && method === 'POST') throw Object.assign(new Error('refused'), { status: 422, machine_response: true });
    return statusCall(machine, route, method, body);
  };
  try {
    saved = await restarted.thread(record.id);
    await assert.rejects(sessions.resumeUnanswered(restarted, saved, saved.sessions[0]), /refused/);
    saved = await restarted.thread(record.id);
    assert.deepEqual([saved.provider, saved.cli, saved.quota_pool], ['gpt', 'codex', 'third-party']);
    assert.equal(saved.sessions[0]._previous_lead, undefined);
  } finally { await restarted.close(); }
});

test('a split lead start held back before dispatch stays waiting with its request', async t => {
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const archive = require('../app/archive-confirmed');
  const { hub } = await makeFixture(t, { settingsPatch: { lead_order: ['gemini'], worker_order: ['gemini'] } });
  hub.codeVersion = 'test';
  const originalCall = hub.call;
  let launches = 0;
  hub.call = async (machine, route, method, body) => {
    if (route === '/v1/sessions' && method === 'POST') { launches++; throw Error('unexpected launch'); }
    return originalCall(machine, route, method, body);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'remote' });
  await hub.save(record);
  // The launch gate runs after the start is saved and before anything is sent.
  const refuse = archive.refuse;
  archive.refuse = async () => { throw Object.assign(new Error('quota is being checked'), { status: 503 }); };
  t.after(() => { archive.refuse = refuse; });
  const held = await sessions.startSession(hub, record, { role: 'lead' });
  assert.equal(held.status, 'waiting');
  const saved = (await hub.thread(record.id)).sessions[0];
  assert.equal(saved.live, true);
  assert.equal(saved.waiting_reason, 'quota is being checked');
  assert.ok(saved.unanswered_start.body);
  assert.equal(launches, 0);
});

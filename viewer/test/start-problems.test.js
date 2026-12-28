'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/isolate-models');
const connectors = require('../../connectors');
const { MachineService } = require('../../machine/service');
const usage = require('../app/usage');
const { nativeStart, replacementProtocol, startProblem } = require('../app/start-problems');

// Build the same status object as the machine, with controlled probe results.
async function machineState(changes = {}) {
  const service = Object.create(MachineService.prototype);
  service.version = 'test';
  service.options = { nativePilotProject: ['/project'], nativeRequired: true, nativePilotChildren: true, nativePilotBuilds: true, nativePilotSpecial: true, nativePilotPlanning: true, nativePilotWorkerWrites: true, nativePilotProviders: connectors.list().map(m => m.cli) };
  Object.assign(service.options, changes.options || {});
  service.nativeStartupOptions = true;
  service.config = {};
  service.sessions = {};
  service.nativeOwners = { owners: new Map() };
  service.signInGeneration = { generation: null, observe() {} };
  service.sessionList = () => [];
  service.managedStatus = (_cli, status) => ({ ...status, managed: changes.managed === true });
  const defaults = Object.fromEntries(connectors.list().map(m => [m.cli, { logged_in: true, login_observation: 'signed_in' }]));
  const displayVersion = (cli, version) => version ? ({ codex: `codex-cli ${version}`, claude: `${version} (Claude Code)`, agy: `Antigravity ${version}` }[cli] || version) : version;
  const statuses = Object.fromEntries(connectors.list().map(m => [m.cli, { installed: true, logged_in: true, version: displayVersion(m.cli, m.nativeMinVersion), tool_observation: 'ready' }]));
  for (const [cli, status] of Object.entries(changes.statuses || {})) Object.assign(statuses[cli], status, Object.hasOwn(status, 'version') ? { version: displayVersion(cli, status.version) } : {});
  for (const [cli, login] of Object.entries(changes.logins || {})) { defaults[cli] = login; statuses[cli].logged_in = login.logged_in; }
  const status = service.status(defaults, changes.inventory || { entries: [], inventoryComplete: true, slots: [] }, [], statuses);
  if (changes.native_starts !== undefined) status.native_starts = changes.native_starts;
  const hub = { machines: async () => ({ hub: {} }), call: async () => status };
  return (await usage.machineAccounts(hub)).hub;
}
const thread = () => ({ project: '/project', sessions: [] });
const nativeParent = () => ({ name: 'starter', role: 'lead', live: true, transport: 'native' });
const accounts = () => connectors.list().map(m => ({ id: `default-${m.provider}`, provider: m.provider, paused: false }));

test('replacement protocol follows the switch and the current lead', () => {
  for (const [switchValue, transport, expected] of [
    ['native', 'native', 1], ['terminal', 'native', null],
    ['native', 'terminal', null], ['terminal', 'terminal', null],
    [undefined, 'native', 1], ['native', undefined, null],
  ]) assert.equal(replacementProtocol({ agent_transport: switchValue }, { transport }), expected);
  assert.equal(replacementProtocol(null, null), null);
  assert.equal(replacementProtocol(null, { transport: 'native' }), 1);
});

test('start failures retain only approved codes and HTTP status', () => {
  const { recordStartFailure } = require('../app/sessions');
  for (const [code, status, expected] of [
    ...['native_program', 'native_settings', 'native_model', 'native_exit'].map(code => [code, 422, code]),
    ['private-secret', 399, null], ['other', 600, null], ['native_model', 400.5, 'native_model'],
  ]) {
    const session = {};
    recordStartFailure(session, { code, status, message: 'private-secret' });
    assert.deepEqual(session.start_failure, { code: expected, status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : null });
    assert.doesNotMatch(JSON.stringify(session), /private-secret/);
  }
});

test('native starts follow the machine for leads and their starter for helpers', async () => {
  const state = await machineState();
  for (const [role, input, kind] of [
    ['lead', {}, 'lead'], ['mapper', {}, 'helper'], ['sub-lead', { purpose: 'planning' }, 'planning'],
    ...['sub-lead', 'worker', 'verifier'].flatMap(role => ['comparison', 'standalone'].map(mode => [role, { comparison_build: { mode } }, `${role}:${mode}`])),
  ]) {
    const start = nativeStart(state, thread(), role, input);
    assert.equal(start.kind, kind);
    assert.equal(start.required, role === 'lead');
    assert.deepEqual(start.clis, state.status.native_starts.default[kind].clis);
  }
  assert.equal(nativeStart(state, { ...thread(), assistant: true }, 'lead').kind, 'assistant');
  assert.equal(nativeStart(state, { ...thread(), project_lead: true }, 'lead').kind, 'project-lead');
  assert.equal(nativeStart(state, { ...thread(), project_lead: true }, 'researcher').kind, 'project-lead-helper');
  const parent = { name: 'parent', role: 'lead', transport: 'terminal' };
  const family = { project: '/project', sessions: [parent] };
  const helper = () => nativeStart(state, family, 'worker', { started_by: parent.name });
  assert.equal(helper().required, false);
  assert.equal(startProblem(state, helper(), 'gpt'), null);
  parent.transport = 'native';
  state.status.native_starts.default.lead.required = false;
  state.status.native_starts.default.helper.required = false;
  assert.equal(helper().required, true);
  assert.equal(nativeStart(state, family, 'lead').required, false);
  state.status.native_starts.default.lead.required = true;
  assert.equal(nativeStart(state, family, 'lead').required, true);
  for (const [flag, entry] of [['assistant', state.status.native_starts.assistant], ['project_lead', state.status.native_starts.default['project-lead']]]) {
    const special = { ...family, [flag]: true };
    entry.required = false; assert.equal(nativeStart(state, special, 'lead').required, false);
    entry.required = true; assert.equal(nativeStart(state, special, 'lead').required, true);
  }
});

test('native start problems use certain version and sign-in observations', async () => {
  for (const manifest of connectors.list()) {
    const provider = manifest.provider, cli = manifest.cli;
    const minimum = manifest.nativeMinVersion;
    const parts = minimum.split('.').map(Number);
    const below = parts[2] ? `${parts[0]}.${parts[1]}.${parts[2] - 1}` : `${parts[0]}.${parts[1] - 1}.999`;
    const above = `${parts[0] + 1}.0.0`;
    for (const [version, cause] of [[below, 'too_old'], [minimum, null], [above, 'unsupported'], [`${minimum}-rc.1`, 'unsupported']]) {
      const state = await machineState({ statuses: { [cli]: { version } } });
      const start = { ...nativeStart(state, thread(), 'lead'), accounts: accounts() };
      // The grant for the lead differs by provider; this test isolates version evidence.
      start.clis = connectors.list().map(m => m.cli);
      assert.equal(startProblem(state, start, provider)?.cause || null, cause, `${provider} ${version}`);
    }
    const missing = await machineState({ statuses: { [cli]: { installed: false, version: undefined, tool_observation: 'missing' } } });
    const start = { ...nativeStart(missing, thread(), 'lead'), accounts: accounts(), clis: connectors.list().map(m => m.cli) };
    assert.equal(startProblem(missing, start, provider).cause, 'missing');
    assert.equal(startProblem(missing, { ...start, clis: [] }, provider).cause, 'not_enabled');
    const unknown = await machineState({ statuses: { [cli]: { version: '', tool_observation: undefined } } });
    assert.equal(startProblem(unknown, start, provider), null);
    const signedOut = await machineState({ logins: { [cli]: { logged_in: false, login_observation: 'signed_out' } } });
    assert.equal(startProblem(signedOut, start, provider).cause, 'signed_out');
    const timedOut = await machineState({ logins: { [cli]: { logged_in: false } } });
    assert.equal(startProblem(timedOut, start, provider), null);
    assert.equal(startProblem({ reachable: false }, start, provider), null);
    assert.equal(startProblem(missing, { ...start, required: false }, provider), null);
  }
});

test('only a named Kimi account whose folder is confirmed absent is skipped as signed out', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { choose } = require('../app/balancer');
  // The real adapter reports no sign-in observation for an empty default home.
  const login = connectors.machine('kimi').loginStatus(await makeTemp('kimi-empty-home-'));
  const named = { id: 'work-kimi', provider: 'kimi', paused: false };
  const problem = async (inventory, list) => {
    const state = await machineState({ logins: { kimi: login }, inventory });
    const start = { ...nativeStart(state, thread(), 'lead'), accounts: list, clis: connectors.list().map(m => m.cli) };
    return startProblem(state, start, 'kimi')?.cause || null;
  };
  const absent = { entries: [], inventoryComplete: true, slots: [] };
  const present = { entries: [], inventoryComplete: true, slots: ['work-kimi'] };
  const unread = { entries: [], inventoryComplete: false, slots: [] };
  assert.equal(await problem(absent, [named]), 'signed_out');
  assert.equal(await problem(present, [named]), null);
  assert.equal(await problem(unread, [named]), null);
  assert.equal(await problem(absent, accounts()), null, 'the default account stays unknown');

  const state = await machineState({ logins: { kimi: login }, inventory: absent });
  const hub = new Hub({ stateDir: await makeTemp('kimi-named-placement-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => state.status;
  hub.allThreads = async () => [];
  await settings.update(hub, value => {
    value.lead_order = ['kimi', 'claude']; value.worker_order = ['kimi', 'claude']; value.save_for_leads = false; value.review_families = 'both';
    for (const p of ['gemini', 'gpt', 'openrouter']) value.harnesses[p] = false;
    value.accounts.find(account => account.id === 'default-kimi').paused = true;
    value.accounts.push({ ...named, name: 'Work', plan: value.accounts.find(account => account.id === 'default-kimi').plan });
  });
  try {
    const picked = await choose(hub, { ...thread(), machine: 'hub', sessions: [nativeParent()] }, 'mapper', undefined, { started_by: 'starter' });
    assert.equal(picked.provider, 'claude');
    assert.match(picked.note, /^Kimi.* skipped: is signed out\. Using Claude\.$/);
  } finally { await hub.close(); }
});

test('build placement uses the machine grants for each role and mode', async () => {
  const granted = await machineState({ options: { nativeShellProjects: ['/project'], nativePilotDocuments: '@thread', nativePilotBuildMerges: true, nativePilotSandbox: '/usr/bin/bwrap' } });
  const denied = await machineState({ options: { nativePilotProviders: ['claude'], nativeShellProjects: [], nativePilotDocuments: false, nativePilotBuildMerges: false, nativePilotSandbox: false } });
  for (const role of ['sub-lead', 'worker', 'verifier']) for (const mode of ['comparison', 'standalone']) {
    const input = { comparison_build: { mode }, started_by: 'starter' };
    const family = { ...thread(), sessions: [nativeParent()] };
    const yes = nativeStart(granted, family, role, input);
    const no = nativeStart(denied, family, role, input);
    assert.equal(yes.clis.includes('claude'), true, `${role}:${mode} grant`);
    assert.equal(no.clis.includes('claude'), false, `${role}:${mode} no grant`);
    assert.equal(startProblem(granted, { ...yes, accounts: accounts() }, 'claude'), null);
    assert.equal(startProblem(denied, { ...no, accounts: accounts() }, 'claude').cause, 'not_enabled');
  }
});

test('placement skips a blocked provider before applying lead pins and worker requests', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { choose } = require('../app/balancer');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-placement-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => state.status;
  hub.allThreads = async () => [];
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; value.review_families = 'both'; for (const p of ['gemini', 'kimi', 'openrouter']) value.harnesses[p] = false; });
  try {
    const current = { ...thread(), machine: 'hub', provider: 'gpt', cli: 'codex', sessions: [nativeParent()] };
    const lead = await choose(hub, current, 'lead');
    assert.equal(lead.provider, 'claude');
    assert.equal(lead.pinned_blocked, true);
    assert.equal(lead.note, 'Codex skipped: 0.170.0 is too old. Using Claude.');
    const worker = await choose(hub, current, 'worker', 'top', { provider: 'gpt', started_by: 'starter' });
    assert.equal(worker.provider, 'claude');
    assert.match(worker.note, /Could not use gpt/);
    assert.match(worker.note, /Codex skipped: 0.170.0 is too old/);
    const reviewer = await choose(hub, current, 'reviewer', undefined, { started_by: 'starter' });
    assert.equal(reviewer.provider, 'claude');
    assert.equal(reviewer.note, 'Codex skipped: 0.170.0 is too old. Using Claude.');
    const verifier = await choose(hub, current, 'verifier', undefined, { started_by: 'starter' });
    assert.equal(verifier.provider, 'claude');
    assert.equal(verifier.note, 'Codex skipped: 0.170.0 is too old. Using Claude.');
    assert.equal(await require('../app/balancer').reviewFamilies(hub, current), 'claude');
    const excluded = await choose(hub, current, 'worker', 'top', { not_provider: 'claude', started_by: 'starter' });
    assert.equal(excluded.wait.kind, 'start_problem');
    await settings.update(hub, value => { value.review_families = 'gpt'; });
    const family = await choose(hub, current, 'reviewer', undefined, { started_by: 'starter' });
    assert.equal(family.provider, 'claude');
    assert.match(family.note, /Reviewers and checkers are set to GPT/);
    await settings.update(hub, value => { value.review_families = 'both'; });
    const recovery = await choose(hub, current, 'verifier', 'top', { provider: 'gpt', _recovery: {} });
    assert.equal(recovery.provider, 'gpt');
    await settings.update(hub, value => { value.worker_order = ['claude', 'openrouter']; value.harnesses.openrouter = true; value.margin = 50; value.save_for_leads = false; });
    await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 70, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    const observed = (await usage.machineAccounts(hub)).hub;
    assert.equal(observed.accounts['default-openrouter'], true);
    assert.ok((await settings.load(hub)).worker_order.includes('openrouter'));
    assert.ok(nativeStart(observed, current, 'worker').clis.includes('pi'));
    await settings.modelCommand(hub, ['openrouter', 'heavy']);
    const held = await choose(hub, current, 'worker');
    assert.equal(held.provider, 'openrouter', JSON.stringify(held));
  } finally { await hub.close(); }
});

test('a problem wait retains quota reset and a quota-only wait is unchanged', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { choose } = require('../app/balancer');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-quota-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = state.status;
  hub.call = async () => status;
  hub.allThreads = async () => [];
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; });
  const reset = new Date(Date.now() + 3600000).toISOString();
  await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 100, resets_at: reset } });
  await usage.record(hub, { account: 'default-gpt', at: new Date().toISOString(), week: { used: 100, resets_at: new Date(Date.now() + 600000).toISOString() } });
  try {
    const input = { ...thread(), machine: 'hub' };
    const wait = (await choose(hub, input, 'lead')).wait;
    assert.equal(wait.kind, 'start_problem');
    assert.equal(wait.problems[0].provider, 'gpt');
    assert.equal(wait.until, reset);
    assert.match(wait.reason, /Codex on hub is too old/);
    const when = new Date(reset);
    const date = `${when.getDate()} ${when.toLocaleString('en-GB', { month: 'short' })}, ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    assert.equal(wait.reason, `Waiting: Codex on hub is too old. Claude has room again ${date}.`);
    const sessions = require('../app/sessions');
    const record = require('../app/threads').emptyThread({ project: '/project', machine: 'hub' });
    await hub.save(record);
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    assert.equal(record.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    await usage.record(hub, { account: 'default-gpt', at: new Date().toISOString(), week: { used: 100, resets_at: reset } });
    status = structuredClone(state.status);
    status.codex.version = 'codex-cli 0.178.0';
    usage.clearCache(hub);
    const nativeQuota = (await choose(hub, input, 'lead')).wait;
    await sessions.startSession(hub, record, { ...waiting.pending_start, _waiting: waiting });
    assert.equal(waiting.status, 'waiting');
    assert.notEqual(waiting.waiting_kind, 'start_problem');
    assert.equal(record.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 0);
    const quotaOnly = require('../app/threads').emptyThread({ project: '/project', machine: 'hub' });
    await hub.save(quotaOnly);
    await sessions.startSession(hub, quotaOnly, { role: 'lead' });
    assert.equal(quotaOnly.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 0);
    delete status.native_starts;
    usage.clearCache(hub);
    const terminalQuota = (await choose(hub, input, 'lead')).wait;
    assert.deepEqual(nativeQuota, terminalQuota);
  } finally { await hub.close(); }
});

test('lead fallback is saved on success and restored on definite failure', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  for (const outcome of ['success', 'refusal', 'unmarked', 'outdated', 'prelaunch', 'unknown']) {
    const hub = new Hub({ stateDir: await makeTemp('native-lead-'), codeVersion: 'test' });
    await hub.state.init();
    await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; });
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.allThreads = async () => [];
    let launches = 0;
    hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return outcome === 'outdated' ? { ...state.status, version: 'old' } : state.status;
      if (route === '/v1/sessions' && method === 'POST') {
        launches++;
        if (outcome === 'unmarked') throw Object.assign(new Error('refused'), { status: 422 });
        if (outcome === 'refusal') throw require('../app/state').refusal(422, 'refused');
        if (outcome === 'unknown') throw new Error('connection lost');
        return { name: body.name, status: 'ready', transport: 'native' };
      }
      throw new Error(`unexpected route ${route}`);
    };
    const record = threads.emptyThread({ project: '/project', machine: 'hub' });
    record.provider = 'gpt'; record.cli = 'codex'; record.quota_pool = 'gemini';
    await hub.save(record);
    const archive = require('../app/archive-confirmed');
    const originalRefuse = archive.refuse;
    if (outcome === 'prelaunch') archive.refuse = async () => { throw Object.assign(new Error('local launch gate failed'), { status: 503 }); };
    try {
      if (outcome === 'success') {
        const result = await sessions.startSession(hub, record, { role: 'lead' });
        assert.equal(result.note, 'Codex skipped: 0.170.0 is too old. Using Claude.');
      } else await assert.rejects(sessions.startSession(hub, record, { role: 'lead' }));
      const saved = await hub.state.thread(record.id);
      const restored = ['refusal', 'unmarked', 'outdated', 'prelaunch'].includes(outcome);
      assert.equal(saved.provider, restored ? 'gpt' : 'claude');
      assert.equal(saved.cli, restored ? 'codex' : 'claude');
      assert.equal(saved.quota_pool, restored ? 'gemini' : undefined);
      assert.equal(launches, ['outdated', 'prelaunch'].includes(outcome) ? 0 : outcome === 'unknown' ? 2 : 1);
      if (saved.sessions[0]) {
        if (outcome === 'prelaunch') { assert.equal(saved.sessions[0].start_unconfirmed, undefined); assert.equal(saved.sessions[0].unanswered_start, undefined); }
        if (outcome === 'unknown') { assert.equal(saved.sessions[0].start_unconfirmed, true); assert.ok(saved.sessions[0].unanswered_start); }
        assert.equal(Object.hasOwn(sessions.publicSession(saved.sessions[0]), '_previous_lead'), false);
        assert.doesNotMatch(require('../app/chat-cache').serializeChatJson({ nested: saved.sessions[0] }), /_previous_lead/);
      }
    } finally { archive.refuse = originalRefuse; await hub.close(); }
  }
});

test('ordinary starts save each refusal code and reject out-of-range status', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('start-failures-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  let failure;
  hub.call = async (_machine, route, method) => {
    if (route === '/v1/status') return state.status;
    if (route === '/v1/preflight') return { ok: true };
    if (route === '/v1/sessions' && method === 'POST') throw failure;
    throw new Error(`unexpected route ${route}`);
  };
  try {
    for (const [code, status] of [['native_program', 422], ['native_settings', 422], ['native_model', 422], ['native_exit', 422], ['unknown', 422], ['unknown', 600]]) {
      const record = threads.emptyThread({ project: '/project', machine: 'hub' });
      await hub.save(record);
      failure = Object.assign(new Error('private details'), { code, status });
      await assert.rejects(sessions.startSession(hub, record, { role: 'lead' }));
      const saved = await hub.thread(record.id);
      assert.deepEqual(saved.sessions[0].start_failure, { code: code === 'unknown' ? null : code, status: status <= 599 ? status : null });
    }
  } finally { await hub.close(); }
});

test('a native program refusal invalidates cached status for the next start', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-stale-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  let status = state.status;
  const launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/preflight') return { ok: true };
    if (route === '/v1/sessions' && method === 'POST') {
      launches.push(body.cli);
      if (body.cli === 'codex') {
        status = structuredClone(status); status.codex.version = 'codex-cli 0.170.0';
        throw Object.assign(new Error('Codex is too old'), { status: 422, code: 'native_program' });
      }
      return { name: body.name, status: 'ready', transport: 'native' };
    }
    throw new Error(`unexpected route ${route}`);
  };
  try {
    const first = threads.emptyThread({ project: '/project', machine: 'hub' });
    await hub.save(first);
    await assert.rejects(sessions.startSession(hub, first, { role: 'lead' }), /too old/);
    assert.equal((await hub.state.thread(first.id)).sessions[0].error, 'Codex is too old');
    assert.deepEqual((await hub.state.thread(first.id)).sessions[0].start_failure, { code: 'native_program', status: 422 });
    assert.deepEqual(launches, ['codex']);
    const second = threads.emptyThread({ project: '/project', machine: 'hub' });
    await hub.save(second);
    const selected = await sessions.startSession(hub, second, { role: 'lead' });
    assert.equal(selected.cli, 'claude');
    assert.deepEqual(launches, ['codex', 'claude']);
  } finally { await hub.close(); }
});

test('settings and Ready expose the native minimum only when native is enabled', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const harnesses = require('../app/harnesses');
  const ready = require('../app/ready');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-ready-'), codeVersion: 'test' });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  let status = state.status;
  hub.call = async () => status;
  try {
    let described = await harnesses.describe(hub);
    assert.equal(described.machines[0].harnesses.gpt.native_minimum, '0.178.0');
    let result = await ready.check(hub, { ...thread(), machine: 'hub', cli: 'codex', provider: 'gpt' });
    assert.ok(result.missing.includes('hub: Codex 0.170.0 is too old; agents need 0.178.0 or newer'));
    status = structuredClone(status); status.codex.version = 'codex-cli 1.0.0';
    result = await ready.check(hub, { ...thread(), machine: 'hub', cli: 'codex', provider: 'gpt' });
    assert.ok(result.missing.includes('hub: Wheelchair does not support Codex 1.0.0 yet'));
    status.claude.version = '3.0.0 (Claude Code)';
    result = await ready.check(hub, { ...thread(), machine: 'hub', cli: 'claude', provider: 'claude' });
    assert.ok(result.missing.includes('hub: Wheelchair does not support Claude Code 3.0.0 yet'));
    status.claude.version = '2.1.347 (Claude Code)';
    result = await ready.check(hub, { ...thread(), machine: 'hub', cli: 'claude', provider: 'claude' });
    assert.ok(result.missing.includes('hub: Claude Code 2.1.347 is too old; agents need 2.1.348 or newer'));
    status.codex.version = 'codex-cli 0.170.0'; delete status.native_starts;
    usage.clearCache(hub);
    described = await harnesses.describe(hub);
    assert.equal(Object.hasOwn(described.machines[0].harnesses.gpt, 'native_minimum'), false);
    result = await ready.check(hub, { ...thread(), machine: 'hub', cli: 'codex', provider: 'gpt' });
    assert.equal(result.missing.some(line => line.includes('0.170.0 is too old')), false);
  } finally { await hub.close(); }
});


test('an inherited pool survives a wait and drops when its provider is blocked', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { agy: { version: '1.5.30' }, claude: { version: '2.1.347' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-pool-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gemini', 'claude']; value.worker_order = ['gemini', 'claude']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  let status = state.status, launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/sessions' && method === 'POST') { launches.push(body); return { name: body.name, status: 'ready' }; }
    throw new Error(`unexpected route ${route}`);
  };
  try {
    const record = threads.emptyThread({ project: '/project', machine: 'hub' });
    Object.assign(record, { provider: 'gemini', cli: 'agy', quota_pool: 'gemini' });
    await hub.save(record);
    const asked = await require('../app/balancer').choose(hub, record, 'lead', 'top', { quota_pool: 'gemini' });
    assert.equal(asked.wait.kind, 'start_problem');
    assert.equal(asked.wait.problems[0].provider, 'gemini');
    const waiting = await sessions.startSession(hub, record, { role: 'lead', quota_pool: 'gemini', inherited_pool: true });
    assert.equal(waiting.status, 'waiting');
    assert.equal(waiting.waiting_kind, 'start_problem');
    assert.equal(waiting.pending_start.inherited_pool, true);
    assert.equal(waiting._placement.inherited_pool, true);
    assert.equal(launches.length, 0);
    status = structuredClone(status); status.claude.version = '2.1.348 (Claude Code)'; usage.clearCache(hub);
    const started = await sessions.startSession(hub, record, { ...waiting.pending_start, _waiting: waiting });
    assert.equal(started.provider, 'claude');
    assert.equal(started.waiting_kind, undefined);
    assert.equal(record.quota_pool, undefined);
    assert.equal(launches.length, 1);
    assert.equal(launches[0].cli, 'claude');
  } finally { await hub.close(); }
});

test('a terminal lead starts a helper while native is enabled', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const { choose } = require('../app/balancer');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-terminal-parent-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => state.status;
  hub.allThreads = async () => [];
  const record = { ...thread(), machine: 'hub', sessions: [{ name: 'lead', role: 'lead', live: true, transport: 'terminal' }] };
  try {
    assert.ok((await choose(hub, record, 'mapper', 'top', { started_by: 'lead' })).provider);
    delete state.status.native_starts; usage.clearCache(hub);
    assert.ok((await choose(hub, record, 'mapper', 'top', { started_by: 'lead' })).provider);
  } finally { await hub.close(); }
});

test('ordinary and conversation roles send one native launch after skipping an old provider', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } }, options: { nativeShellProjects: ['/project'], nativePilotDocuments: '@thread', nativePilotBuildMerges: true, nativePilotSandbox: '/usr/bin/bwrap' } });
  const hub = new Hub({ stateDir: await makeTemp('native-roles-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; value.assistant = 'on'; value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  const launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return state.status;
    if (route === '/v1/sessions' && method === 'POST') { launches.push(body); return { name: body.name, status: 'ready' }; }
    throw new Error(`unexpected route ${route}`);
  };
  try {
    for (const kind of ['lead', 'sub-lead', 'mapper', 'designer', 'worker', 'reviewer', 'verifier', 'researcher', 'assistant', 'project-lead', 'project-lead-researcher']) {
      const role = kind === 'assistant' || kind === 'project-lead' ? 'lead' : kind === 'project-lead-researcher' ? 'researcher' : kind;
      const record = threads.emptyThread({ project: '/project', machine: 'hub' });
      if (kind === 'assistant') record.assistant = true;
      if (kind.startsWith('project-lead')) record.project_lead = true;
      const parent = { name: 'native-parent', role: role === 'worker' ? 'sub-lead' : 'lead', live: true, transport: 'native', native_runtime: { required: true } };
      if (role !== 'lead') record.sessions.push(parent);
      await hub.save(record);
      const before = launches.length;
      const started = await sessions.startSession(hub, record, { role, ...(role !== 'lead' ? { started_by: parent.name } : {}) });
      assert.equal(launches.length, before + 1, kind);
      assert.equal(launches.at(-1).cli, 'claude', role);
      assert.equal(launches.at(-1).required_native_protocol, 1, role);
      assert.match(started.note, /Codex skipped: 0.170.0 is too old/, role);
      assert.notEqual(started.status, 'waiting', role);
    }
  } finally { await hub.close(); }
});

test('stopping a start-problem wait clears its waiting details', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' }, claude: { version: '2.1.347' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-stop-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => state.status;
  hub.allThreads = async () => [];
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    assert.equal(waiting.waiting_kind, 'start_problem');
    assert.ok(waiting.waiting_problems.length);
    assert.equal(record.cards.some(card => card.blocker_type === 'sign_in'), false);
    await sessions.stopManagedSession(hub, record, waiting);
    const saved = (await hub.state.thread(record.id)).sessions[0];
    assert.equal(saved.status, 'stopped');
    for (const field of ['waiting_until', 'waiting_reason', 'waiting_provider', 'waiting_kind', 'waiting_problems', 'pending_start']) assert.equal(Object.hasOwn(saved, field), false, field);
  } finally { await hub.close(); }
});

test('terminal placement and start bodies do not depend on native version floors', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('terminal-placement-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.allThreads = async () => [];
  let status = structuredClone(state.status); delete status.native_starts;
  hub.call = async (_machine, route) => route === '/v1/preflight' ? { ok: true } : status;
  try {
    const record = { ...thread(), id: 'terminal-thread', machine: 'hub', provider: null, cli: null, cards: [], queues: {}, sent: [] };
    const first = await sessions.preparePlacement(hub, structuredClone(record), 'lead', {});
    status = structuredClone(status); status.codex.version = 'codex-cli 0.178.0'; usage.clearCache(hub);
    const second = await sessions.preparePlacement(hub, structuredClone(record), 'lead', {});
    assert.deepEqual(first.selection, second.selection);
    const session = { role: 'lead', name: 'wc-terminal-lead', token: 'test', started_by: null };
    const body = placement => sessions.buildStartBody(record, session, { role: 'lead', ...placement }, placement.settings);
    assert.deepEqual(body(first), body(second));
    assert.equal(Object.hasOwn(body(first), 'required_native_protocol'), false);
  } finally { await hub.close(); }
});

test('planning drafter uses the same native placement and note', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const planning = require('../app/planning');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('native-drafter-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.allThreads = async () => [];
  const launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return state.status;
    if (route === '/v1/sessions' && method === 'POST') { launches.push(body); return { name: body.name, status: 'ready' }; }
    throw new Error(`unexpected route ${route}`);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  const parent = { name: 'native-parent', role: 'lead', live: true, transport: 'native', native_runtime: { required: true }, queue: [] };
  const draft = { name: 'draft', role: 'sub-lead', purpose: 'planning', started_by: parent.name, live: true, status: 'starting', queue: [], token: 'test', attempt_id: 'draft', pending_start: { role: 'sub-lead', started_by: parent.name }, planning: { launch: 'reserved', input_commit: 'a'.repeat(40) } };
  record.sessions.push(parent, draft);
  await hub.save(record);
  try {
    await planning.launch(hub, record.id, draft.name);
    const stored = (await hub.state.thread(record.id)).sessions.find(item => item.name === draft.name);
    assert.equal(launches.length, 1);
    assert.equal(launches[0].cli, 'claude');
    assert.equal(launches[0].purpose, 'planning');
    assert.equal(launches[0].required_native_protocol, 1);
    assert.match(stored.note, /Codex skipped: 0.170.0 is too old/);
    assert.equal(stored.planning.launch, 'launched');
    const validStarts = structuredClone(state.status.native_starts);
    state.status.native_starts = (await machineState({ options: { nativePilotPlanning: false } })).status.native_starts;
    usage.clearCache(hub);
    const waitingThread = threads.emptyThread({ project: '/project', machine: 'hub' });
    const waitingDraft = { ...structuredClone(draft), name: 'waiting-draft', attempt_id: 'waiting-draft' };
    waitingThread.sessions.push(structuredClone(parent), waitingDraft);
    await hub.save(waitingThread);
    await planning.launch(hub, waitingThread.id, waitingDraft.name);
    const savedWait = (await hub.state.thread(waitingThread.id)).sessions.find(item => item.name === waitingDraft.name);
    assert.equal(savedWait.waiting_kind, 'start_problem');
    assert.ok(savedWait.waiting_problems.length);
    assert.equal(launches.length, 1);
    const failureThread = threads.emptyThread({ project: '/project', machine: 'hub' });
    const waitingSnapshot = await hub.state.thread(waitingThread.id);
    assert.equal(waitingSnapshot.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    failureThread.cards = structuredClone(waitingSnapshot.cards);
    failureThread.sessions = structuredClone(waitingSnapshot.sessions);
    failureThread.sessions.find(item => item.name === parent.name).transport = 'terminal';
    await hub.save(failureThread);
    await planning.launch(hub, failureThread.id, waitingDraft.name);
    const failed = (await hub.state.thread(failureThread.id)).sessions.find(item => item.name === waitingDraft.name);
    assert.equal(failed.status, 'ready');
    assert.equal(failed.waiting_kind, undefined);
    assert.equal(failed.waiting_problems, undefined);
    assert.equal((await hub.state.thread(failureThread.id)).cards.find(card => card.reason === 'start_problem').answered, true);
    const retireThread = threads.emptyThread({ project: '/project', machine: 'hub' });
    retireThread.cards = structuredClone(waitingSnapshot.cards);
    retireThread.sessions = structuredClone(waitingSnapshot.sessions);
    await hub.save(retireThread);
    assert.equal(await planning.retireForArchive(hub, retireThread), true);
    const retired = (await hub.state.thread(retireThread.id)).sessions.find(item => item.name === waitingDraft.name);
    assert.equal(retired.status, 'stopped');
    assert.equal(retired.waiting_kind, undefined);
    assert.equal(retired.waiting_problems, undefined);
    assert.equal((await hub.state.thread(retireThread.id)).cards.find(card => card.reason === 'start_problem').answered, true);
    const joined = threads.emptyThread({ project: '/project', machine: 'hub' });
    joined.cards = structuredClone(waitingSnapshot.cards);
    joined.sessions = structuredClone(waitingSnapshot.sessions);
    joined.sessions.push({ name: 'other-wait', role: 'mapper', live: true, status: 'waiting', waiting_kind: 'start_problem', waiting_problems: structuredClone(savedWait.waiting_problems) });
    await hub.save(joined);
    assert.equal(await planning.retireForArchive(hub, joined), true);
    assert.equal((await hub.state.thread(joined.id)).cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    state.status.native_starts = validStarts; usage.clearCache(hub);
    await planning.launch(hub, waitingThread.id, waitingDraft.name);
    const resumed = (await hub.state.thread(waitingThread.id)).sessions.find(item => item.name === waitingDraft.name);
    assert.equal(resumed.planning.launch, 'launched');
    assert.equal(resumed.waiting_kind, undefined);
    assert.equal(resumed.waiting_problems, undefined);
    assert.equal((await hub.state.thread(waitingThread.id)).cards.find(card => card.reason === 'start_problem').answered, true);
    assert.equal(launches.length, 3);
  } finally { await hub.close(); }
});

test('build roles use the machine grant in both modes before sending a launch', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const rounds = require('../app/comparison-rounds');
  const threads = require('../app/threads');
  const grant = { nativeShellProjects: ['/project'], nativePilotDocuments: '@thread', nativePilotBuildMerges: true, nativePilotSandbox: '/usr/bin/bwrap' };
  for (const allowed of [false, true]) for (const mode of ['comparison', 'standalone']) for (const role of ['sub-lead', 'worker', 'verifier']) {
    const state = await machineState({ statuses: { codex: { version: '0.170.0' } }, options: allowed ? grant : { nativePilotProviders: ['claude'] } });
    const hub = new Hub({ stateDir: await makeTemp('native-build-grant-'), codeVersion: 'test' });
    await hub.state.init();
    await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; });
    hub.machines = async () => ({ hub: { name: 'hub' } }); hub.allThreads = async () => [];
    const launches = [];
    hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return state.status;
      if (route === '/v1/sessions' && method === 'POST') { launches.push(body); return { name: body.name, role: body.role, thread_id: body.thread_id, status: 'ready' }; }
      throw new Error(`unexpected route ${route}`);
    };
    const record = threads.emptyThread({ project: '/project', machine: 'hub' });
    record.local_run_id = 'run';
    const build = { run_id: 'run', approval_id: 'approval', mode };
    const parent = { name: 'parent', role: role === 'sub-lead' ? 'lead' : 'sub-lead', live: true, status: 'ready', transport: 'native', native_runtime: { required: true }, local_run_id: 'run', attempt_id: 'parent', queue: [], ...(role === 'sub-lead' ? {} : { comparison_build: build }) };
    record.sessions.push(parent);
    if (role !== 'sub-lead') record.comparison_build = build;
    record.pinned.progress = { stage: 'build', tasks: [{ id: 'task', status: 'pending' }] };
    let round;
    if (role === 'verifier' && mode === 'comparison') round = rounds.open(record, parent, { attempt: 'round', pass: 1, slots: 1, revision: 'a'.repeat(40) });
    await hub.save(record);
    try {
      const input = { role, started_by: parent.name, attempt_id: 'child', comparison_build: build, ...(role === 'worker' ? { task: 'task' } : {}), ...(round ? { verification_round: round.id, verification_slot: 1 } : {}) };
      const child = await sessions.startSession(hub, record, input);
      if (allowed) {
        assert.equal(launches.length, 1, `${role}:${mode}`);
        assert.equal(child.provider, 'claude');
        assert.equal(launches[0].required_native_protocol, 1);
        assert.match(child.note, /Codex skipped/);
      } else {
        assert.equal(launches.length, 0, `${role}:${mode}`);
        assert.equal(child.waiting_kind, 'start_problem');
        assert.ok(child.waiting_problems.some(problem => problem.provider === 'claude' && problem.cause === 'not_enabled'));
      }
    } finally { await hub.close(); }
  }
});

test('public session and Agents data include the reason and note without tokens', () => {
  const sessions = require('../app/sessions');
  const agents = require('../app/agents');
  const polling = require('../app/polling');
  const lead = { name: 'lead', role: 'lead', live: true, status: 'waiting', waiting_kind: 'start_problem', waiting_reason: 'Waiting: Codex on hub is too old', note: 'Codex skipped.', token: 'private' };
  const helper = { name: 'helper', role: 'researcher', started_by: 'lead', live: false, status: 'failed', error: 'Could not start', note: 'Claude skipped.', token: 'private' };
  const record = { id: 'public-data', title: 'Example', machine: 'hub', project: '/project', sessions: [lead, helper], cards: [], queues: {}, sent: [] };
  const visible = sessions.publicSession(lead);
  assert.equal(visible.waiting_kind, 'start_problem');
  assert.equal(visible.waiting_reason, lead.waiting_reason);
  assert.equal(visible.note, lead.note);
  assert.equal(Object.hasOwn(visible, 'token'), false);
  for (const rows of [agents.buildAgents([record]), agents.buildAgents([polling.projectThread(record)])]) {
    assert.equal(rows[0].session.note, lead.note);
    const child = rows[0].session.children.find(item => item.name === helper.name);
    assert.equal(child.error, helper.error);
    assert.equal(child.note, helper.note);
    assert.equal(JSON.stringify(rows).includes('private'), false);
  }
});

test('new machine grants become available after the status cache is refreshed', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { choose } = require('../app/balancer');
  const missing = await machineState({ statuses: { codex: { version: '0.170.0' } }, options: { nativePilotBuilds: false } });
  const granted = await machineState({ statuses: { codex: { version: '0.170.0' } }, options: { nativeShellProjects: ['/project'], nativePilotDocuments: '@thread', nativePilotBuildMerges: true, nativePilotSandbox: '/usr/bin/bwrap' } });
  const hub = new Hub({ stateDir: await makeTemp('native-new-grant-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.worker_order = ['gpt', 'claude']; value.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.allThreads = async () => [];
  let status = missing.status;
  hub.call = async () => status;
  const record = { ...thread(), machine: 'hub', sessions: [nativeParent()] };
  const input = { comparison_build: { mode: 'standalone' }, started_by: 'starter' };
  try {
    assert.equal((await choose(hub, record, 'worker', 'top', input)).wait.kind, 'start_problem');
    status = granted.status;
    assert.equal((await choose(hub, record, 'worker', 'top', input)).wait.kind, 'start_problem');
    usage.clearCache(hub);
    assert.equal((await choose(hub, record, 'worker', 'top', input)).provider, 'claude');
  } finally { await hub.close(); }
});


test('lead reservation follows lead grants independently of build worker grants', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { choose } = require('../app/balancer');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-reserve-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.allThreads = async () => [];
  let status = structuredClone(state.status);
  status.native_starts.default.lead.clis = ['claude', 'codex'];
  status.native_starts.default['worker:standalone'].clis = ['codex'];
  hub.call = async () => status;
  await settings.update(hub, value => {
    value.lead_order = ['claude', 'gpt']; value.worker_order = ['claude', 'gpt'];
    value.margin = 5; value.notify_below = 40; value.held_back.worker = true; value.save_for_leads = true;
  });
  const now = Date.now(), reset = new Date(now + 10 * 3600000).toISOString();
  for (const [ago, used] of [[9.1, 31], [7.6, 37], [6.1, 43], [4.6, 49], [3.1, 55], [1.6, 61], [0.1, 67]]) {
    await usage.recordProbe(hub, { account: 'default-gpt', at: new Date(now - ago * 3600000).toISOString(), week: { used, resets_at: reset } }, { publishCurrent: false });
  }
  await usage.record(hub, { account: 'default-gpt', at: new Date(now).toISOString(), week: { used: 70, resets_at: reset } });
  try {
    const configured = await settings.load(hub);
    const forecast = usage.forecast(configured.accounts.filter(account => account.provider === 'gpt'), await usage.placementReadings(hub), now);
    assert.equal(usage.reserveHold(forecast, configured, now), 'forecast');
    const current = { ...thread(), machine: 'hub', sessions: [nativeParent()] };
    const input = { comparison_build: { mode: 'standalone' }, started_by: 'starter' };
    assert.equal((await choose(hub, current, 'worker', 'top', input)).provider, 'gpt');
    status = structuredClone(status); status.claude.version = '2.1.347 (Claude Code)';
    usage.clearCache(hub);
    const held = await choose(hub, current, 'worker', 'top', input);
    assert.equal(held.wait.kind, 'start_problem');
    assert.equal(held.wait.problems[0].provider, 'claude');
  } finally { await hub.close(); }
});

test('waiting text names the first reset in local time', () => {
  const { problemWait } = require('../app/start-problems');
  const at = new Date(2030, 0, 3, 14, 5).toISOString();
  const problems = { gpt: { cause: 'too_old', version: '0.170.0', minimum: '0.178.0' } };
  const wait = problemWait(problems, ['gpt'], 'hub', {}, at, { at, provider: 'claude' });
  assert.equal(wait.reason, 'Waiting: Codex on hub is too old. Claude has room again 3 Jan, 14:05.');
  assert.equal(wait.until, at);
});

test('a waiting start retries itself after the native grant changes', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-retry-grant-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['claude']; value.worker_order = ['claude']; value.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = structuredClone(state.status); status.native_starts.default.lead.clis = [];
  let launches = 0;
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/sessions' && method === 'POST') { launches++; return { name: body.name, status: 'ready', transport: 'native' }; }
    throw Error(`Unexpected ${method} ${route}`);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    assert.equal(waiting.waiting_kind, 'start_problem');
    assert.equal(waiting.waiting_problems[0].cause, 'not_enabled');
    assert.equal(launches, 0);
    status = state.status; usage.clearCache(hub);
    await sessions.retryWaiting(hub);
    const saved = (await hub.thread(record.id)).sessions.find(session => session.name === waiting.name);
    assert.equal(saved.status, 'ready'); assert.equal(saved.provider, 'claude'); assert.equal(launches, 1);
  } finally { await hub.close(); }
});

test('an unanswered lead restores its saved selection after a hub restart settles a refusal', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const dir = await makeTemp('native-restart-selection-');
  const hub = new Hub({ stateDir: dir, codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.lead_order = ['gpt', 'claude']; value.worker_order = ['gpt', 'claude']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async (_machine, route) => {
    if (route === '/v1/status') return state.status;
    throw Error('lost reply');
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  Object.assign(record, { provider: 'gpt', cli: 'codex', quota_pool: 'gemini' });
  await hub.save(record);
  await assert.rejects(sessions.startSession(hub, record, { role: 'lead' }));
  let saved = await hub.thread(record.id);
  assert.equal(saved.provider, 'claude');
  assert.deepEqual(saved.sessions[0]._previous_lead, { provider: 'gpt', cli: 'codex', quota_pool: 'gemini' });
  await hub.close();
  const restarted = new Hub({ stateDir: dir, codeVersion: 'test' });
  await restarted.state.init();
  restarted.call = async () => { throw Object.assign(new Error('refused'), { status: 422, machine_response: true }); };
  try {
    saved = await restarted.thread(record.id);
    await assert.rejects(sessions.resumeUnanswered(restarted, saved, saved.sessions[0]), /refused/);
    saved = await restarted.thread(record.id);
    assert.deepEqual([saved.provider, saved.cli, saved.quota_pool], ['gpt', 'codex', 'gemini']);
    assert.equal(saved.sessions[0]._previous_lead, undefined);
  } finally { await restarted.close(); }
});

test('replacement placement uses a limited worker build grant', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { replacementPlacement } = require('../app/sessions');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-replacement-grant-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => {
    value.accounts.push({ id: 'claude-other', provider: 'claude', name: 'other', plan: 'unknown', weight: 1, paused: false });
    value.worker_order = ['claude', 'gpt']; value.save_for_leads = false;
  });
  let status = structuredClone(state.status);
  status.accounts.push({ id: 'claude-other', cli: 'claude', logged_in: true });
  status.native_starts.default['worker:standalone'].clis = ['codex'];
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => status;
  hub.allThreads = async () => [];
  const build = { run_id: 'run', approval_id: 'approval', mode: 'standalone' };
  const target = { name: 'worker', role: 'worker', provider: 'claude', cli: 'claude', account: 'default-claude', started_by: 'builder', comparison_build: build, _placement: { role: 'worker', provider: 'claude' } };
  const record = { ...thread(), machine: 'hub', local_run_id: 'run', comparison_build: build, sessions: [{ name: 'builder', role: 'sub-lead', transport: 'native' }, target] };
  try {
    assert.equal(await replacementPlacement(hub, record, target), null);
    status = structuredClone(status); status.native_starts.default['worker:standalone'].clis.push('claude');
    usage.clearCache(hub);
    assert.equal((await replacementPlacement(hub, record, target)).account.id, 'claude-other');
  } finally { await hub.close(); }
});

test('a waiting helper still requires native after its starter ends', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState();
  const hub = new Hub({ stateDir: await makeTemp('native-ended-starter-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, value => { value.worker_order = ['claude']; value.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = structuredClone(state.status); status.native_starts.default.helper.clis = [];
  const launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/sessions' && method === 'POST') { launches.push(body); return { name: body.name, status: 'ready', transport: 'native' }; }
    throw Error(`Unexpected ${method} ${route}`);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  record.sessions.push({ name: 'starter', role: 'lead', live: true, status: 'ready', transport: 'native', native_runtime: { required: true }, queue: [] });
  await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'mapper', started_by: 'starter' });
    assert.equal(waiting.waiting_kind, 'start_problem'); assert.equal(launches.length, 0);
    record.sessions[0].live = false; record.sessions[0].status = 'stopped'; await hub.save(record);
    status = state.status; usage.clearCache(hub);
    await sessions.retryWaiting(hub);
    assert.equal(launches.length, 1);
    assert.equal(launches[0].required_native_protocol, 1);
  } finally { await hub.close(); }
});

test('start problem card combines waits and stays dismissed until problems change', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const { emptyThread } = require('../app/threads');
  const { syncCard, closeForArchive, problemWait } = require('../app/start-problems');
  const { resolveCard } = require('../app/cards');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' }, claude: { installed: false, version: null, tool_observation: 'missing' } }, managed: true });
  const hub = new Hub({ stateDir: await makeTemp('problem-card-') });
  await hub.state.init();
  const record = emptyThread({ project: '/project', machine: 'hub' });
  const start = { ...nativeStart(machine, thread(), 'lead'), accounts: accounts(), clis: ['codex', 'claude'] };
  const problems = { gpt: startProblem(machine, start, 'gpt'), claude: startProblem(machine, start, 'claude') };
  const wait = problemWait(problems, ['gpt'], 'hub', machine);
  const extra = problemWait(problems, ['claude'], 'hub', machine).problems;
  record.sessions.push({ live: true, status: 'waiting', role: 'lead', waiting_kind: wait.kind, waiting_problems: wait.problems });
  try {
    await syncCard(hub, record);
    let card = record.cards.at(-1);
    assert.equal(card.title, 'No AI can start the lead');
    assert.equal(card.lines[0].text, 'Codex on hub is 0.170.0. Agents need 0.178.0 or newer. Or turn off Run agents without terminals in Settings → AI providers.');
    assert.equal(card.lines[0].action, 'update');
    resolveCard(card, 'user', 'Dismissed');
    const signin = require('../app/cards').addCard(record, { kind: 'needs', title: 'Sign in', body: 'Sign in', blocker_type: 'sign_in' }, { system: true });
    record.sessions[0].sign_in_request = { active: true, card_id: signin.id };
    await syncCard(hub, record);
    assert.equal(signin.answered, true);
    assert.equal(record.cards.filter(item => item.reason === 'start_problem').length, 1);
    record._gated_restart = { phase: 'placement', waiting_problems: extra };
    await syncCard(hub, record);
    card = record.cards.at(-1);
    assert.equal(card.lines.length, 2);
    assert.equal(card.lines[1].text, 'Claude Code on hub is not installed. Install it in Settings → AI providers.');
    closeForArchive(record);
    assert.equal(card.answered, true);
    const next = emptyThread({ project: '/project', machine: 'hub' });
    next.sessions.push({ live: true, status: 'waiting', role: 'lead', waiting_kind: wait.kind, waiting_problems: wait.problems });
    await syncCard(hub, next);
    resolveCard(next.cards[0], 'user', 'Dismissed');
    next.sessions[0].status = 'stopped';
    await syncCard(hub, next);
    next.sessions[0].status = 'waiting';
    await syncCard(hub, next);
    assert.equal(next.cards.filter(item => !item.answered).length, 1);
  } finally { await hub.close(); }
});

test('a saved card places terminal switch advice on its last old program only', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const { emptyThread } = require('../app/threads');
  const { syncCard } = require('../app/start-problems');
  const hub = new Hub({ stateDir: await makeTemp('problem-advice-') });
  await hub.state.init();
  const record = emptyThread({ project: '/project', machine: 'hub' });
  const old = provider => ({ provider, machine: 'hub', cause: 'too_old', version: '1', minimum: '2', managed: true });
  const missing = { provider: 'kimi', machine: 'hub', cause: 'missing' };
  const session = { live: true, status: 'waiting', role: 'lead', waiting_kind: 'start_problem', waiting_problems: [old('gpt'), missing] };
  record.sessions.push(session);
  const advice = 'Or turn off Run agents without terminals in Settings → AI providers.';
  const saved = async () => { await syncCard(hub, record); await hub.save(record); return (await hub.state.thread(record.id)).cards[0]; };
  try {
    const single = await saved();
    assert.equal(single.lines[0].text.split(advice).length - 1, 1);
    assert.equal(single.lines[0].action, 'update');
    assert.equal(single.problem_signature.includes(advice), false);
    session.waiting_problems = [old('gpt'), old('claude'), missing];
    const card = await saved();
    assert.equal(card.lines[0].id, single.lines[0].id);
    assert.equal(card.lines[0].text.includes(advice), false);
    assert.equal(card.lines[1].text.split(advice).length - 1, 1);
    assert.equal(card.body.split(advice).length - 1, 1);
    assert.deepEqual(card.lines.map(line => [line.provider, line.cause, line.action]), [['gpt', 'too_old', 'update'], ['claude', 'too_old', 'update'], ['kimi', 'missing', null]]);
    assert.equal(card.problem_signature.includes(advice), false);
    session.waiting_problems = [missing];
    const onlyMissing = await saved();
    assert.equal(onlyMissing.body.includes(advice), false);
    assert.equal(onlyMissing.lines[0].cause, 'missing');
  } finally { await hub.close(); }
});

test('card press routes retry after releasing the thread lock', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const { handle } = require('../app/routes');
  const { Readable } = require('node:stream');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  const hub = new Hub({ stateDir: await makeTemp('problem-press-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = state.status, launches = 0, hold = null; const routes = [];
  hub.call = async (_machine, route, method, body) => {
    routes.push(route);
    if (route === '/v1/status') { if (hold) await hold; return status; }
    if (route === '/v1/preflight') return { ok: true };
    if (route === '/v1/sessions' && method === 'POST') { launches++; return { name: body.name, status: 'ready', transport: 'native' }; }
    throw Error(`Unexpected ${method} ${route}`);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  let release;
  try {
    await sessions.startSession(hub, record, { role: 'lead' });
    const card = record.cards.find(c => c.reason === 'start_problem');
    async function route(action, body = {}) {
      const req = Readable.from([Buffer.from(JSON.stringify(body))]); req.method = 'POST'; req.headers = {};
      const res = { writeHead(code) { this.status = code; }, end(raw) { this.body = JSON.parse(raw); } };
      await handle(hub, req, res, new URL(`http://localhost/wheelchair/api/threads/${record.id}/cards/${card.id}/${action}`), false);
      return res;
    }
    await assert.rejects(route('press', { action: 'update', value: 'unknown' }), error => error.agent_reason === true && /no longer available/.test(error.message));
    status = structuredClone(status); status.codex.version = 'codex-cli 0.178.0';
    hold = new Promise(resolve => { release = resolve; });
    const [a, b] = await Promise.all([route('press', { action: 'try-again' }), route('press', { action: 'try-again' })]);
    assert.equal(a.status, 202); assert.equal(b.status, 202);
    const enteredBy = Date.now() + 1000;
    while (routes.filter(route => route === '/v1/status').length < 2 && Date.now() < enteredBy) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(routes.filter(route => route === '/v1/status').length >= 2);
    assert.equal(launches, 0);
    release(); hold = null;
    const deadline = Date.now() + 1000;
    while (hub._startProblemRetry && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(launches, 1, JSON.stringify(routes));
    await assert.rejects(route('press', { action: 'try-again' }), /already answered/);
  } finally { if (release) release(); await hub.close(); }
});

test('card lines explain each machine-observed problem and its action', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const { emptyThread } = require('../app/threads');
  const { syncCard, problemWait } = require('../app/start-problems');
  const hub = new Hub({ stateDir: await makeTemp('problem-lines-') });
  await hub.state.init();
  const cases = [
    [{ statuses: { codex: { installed: false, version: null, tool_observation: 'missing' } } }, 'missing', 'Codex on hub is not installed. Install it in Settings → AI providers.', null],
    [{ logins: { codex: { logged_in: false, login_observation: 'signed_out' } } }, 'signed_out', 'Codex on hub is signed out. Sign in under Settings → AI providers → Accounts.', null],
    [{ statuses: { codex: { version: '1.0.0' } } }, 'unsupported', 'Wheelchair does not support Codex 1.0.0 yet. Update Wheelchair.', null],
    [{ statuses: { codex: { version: '0.170.0' } } }, 'too_old', 'Codex on hub is 0.170.0. Agents need 0.178.0 or newer. Update Codex on hub yourself, then press Try again.', null],
    [{ statuses: { codex: { version: '0.170.0' } }, managed: true }, 'too_old', 'Codex on hub is 0.170.0. Agents need 0.178.0 or newer.', 'update'],
  ];
  try {
    for (const [fixture, cause, expected, action] of cases) {
      const state = await machineState(fixture);
      const start = { ...nativeStart(state, thread(), 'lead'), accounts: accounts(), clis: ['codex'] };
      const problem = startProblem(state, start, 'gpt');
      assert.equal(problem.cause, cause);
      const wait = problemWait({ gpt: problem }, ['gpt'], 'hub', state);
      const record = emptyThread({ project: '/project', machine: 'hub' });
      record.sessions.push({ role: 'lead', live: true, status: 'waiting', waiting_kind: wait.kind, waiting_problems: wait.problems });
      await syncCard(hub, record);
      const line = record.cards[0].lines[0];
      assert.equal(line.text, expected + (cause === 'too_old' ? ' Or turn off Run agents without terminals in Settings → AI providers.' : ''));
      assert.equal(line.action, action); assert.equal(line.state, null);
      assert.equal(line.cause, cause); assert.equal(line.detail, null);
    }
    const state = await machineState();
    const start = { ...nativeStart(state, thread(), 'lead'), accounts: accounts(), clis: [] };
    const wait = problemWait({ gpt: startProblem(state, start, 'gpt') }, ['gpt'], 'hub', state);
    const record = emptyThread({ project: '/project', machine: 'hub' });
    record.sessions.push({ role: 'worker', live: true, status: 'waiting', waiting_kind: wait.kind, waiting_problems: wait.problems });
    await syncCard(hub, record);
    assert.equal(record.cards[0].lines[0].text, 'Codex is not turned on for agents without a terminal on hub. Choose another AI in Settings → Models.');
    assert.equal(record.cards[0].lines[0].action, null);
  } finally { await hub.close(); }
});

test('update and dismiss use the card route and coalesce presses', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const { handle } = require('../app/routes');
  const { Readable } = require('node:stream');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-update-route-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.agent_updates.enabled = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => machine.status;
  let posts = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  hub.client.passThrough = async (_name, _route, method) => {
    if (method === 'GET') return { status: 200, body: { state: 'idle', started_at: null } };
    posts++; await held;
    return { status: 202, body: { state: 'running', started_at: '2030-01-01T00:00:00.000Z' } };
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  try {
    await sessions.startSession(hub, record, { role: 'lead' });
    const card = record.cards.find(item => item.reason === 'start_problem');
    async function route(action, body = {}) {
      const req = Readable.from([Buffer.from(JSON.stringify(body))]); req.method = 'POST'; req.headers = {};
      const res = { writeHead(code) { this.status = code; }, end(raw) { this.body = JSON.parse(raw); } };
      await handle(hub, req, res, new URL(`http://localhost/wheelchair/api/threads/${record.id}/cards/${card.id}/${action}`), false);
      return res;
    }
    const line = card.lines[0];
    assert.equal(line.action, 'update');
    const presses = await Promise.all([route('press', { action: 'update', value: line.id }), route('press', { action: 'update', value: line.id })]);
    assert.deepEqual(presses.map(r => r.status), [202, 202]);
    const deadline = Date.now() + 1000;
    while (!posts && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(posts, 1);
    let displayed;
    while (Date.now() < deadline) {
      displayed = (await hub.thread(record.id)).cards.find(item => item.id === card.id).lines[0];
      if (displayed.state === 'updating') break;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(displayed.state, 'updating');
    assert.equal((await route('dismiss')).status, 200);
    await assert.rejects(route('press', { action: 'update', value: line.id }), /already answered/);
    release();
    while (hub._harnessRequests?.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    const saved = await hub.thread(record.id);
    assert.equal(posts, 1);
    assert.equal(saved.cards.filter(item => item.reason === 'start_problem' && !item.answered).length, 0);
  } finally { release(); await hub.close(); }
});

test('requested install reconciles a hub restart before and after the machine receives it', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const updates = require('../app/harness-update');
  for (const delivered of [false, true]) {
    const dir = await makeTemp('problem-update-restart-');
    const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
    machine.status.recipes.gpt = true;
    let posts = 0, job = { state: 'idle', started_at: null };
    const configure = async () => {
      const hub = new Hub({ stateDir: dir, codeVersion: 'test' });
      await hub.state.init();
      hub.machines = async () => ({ hub: { name: 'hub' } });
      hub.call = async () => machine.status;
      hub.client.passThrough = async (_machine, _route, method) => {
        if (method === 'GET') return { status: 200, body: { ...job } };
        if (delivered) { posts++; job = { state: 'running', started_at: '2030-01-01T00:00:00.000Z' }; }
        throw Error('connection lost');
      };
      return hub;
    };
    let hub = await configure();
    await settings.update(hub, s => { s.agent_updates.enabled = false; });
    if (delivered) await updates.request(hub, 'hub', 'gpt');
    else {
      const fs = require('node:fs/promises');
      const rename = fs.rename;
      fs.rename = async (source, target) => {
        await rename(source, target);
        if (target === require('node:path').join(dir, 'harness-updates.json') && (await fs.readFile(target, 'utf8')).includes('manual_attempt')) throw Error('interrupted after attempt save');
      };
      try { await assert.rejects(updates.request(hub, 'hub', 'gpt'), /interrupted after attempt save/); }
      finally { fs.rename = rename; }
      assert.equal(posts, 0);
    }
    assert.ok((await updates.describe(hub))['hub/gpt'].request);
    await hub.close();
    hub = await configure();
    try {
      await updates.tick(hub);
      let result = (await updates.describe(hub))['hub/gpt'];
      assert.equal(posts, delivered ? 1 : 0);
      if (delivered) {
        assert.ok(result.request);
        assert.equal(result.job_started_at, job.started_at);
        job = { ...job, state: 'succeeded', finished_at: '2030-01-01T00:01:00.000Z' };
        machine.status.codex.version = 'codex-cli 0.178.0';
        await updates.tick(hub);
        result = (await updates.describe(hub))['hub/gpt'];
        assert.equal(result.request, undefined);
      } else {
        assert.equal(result.request, undefined);
        assert.equal(result.error, 'The update did not start');
      }
      assert.equal(posts, delivered ? 1 : 0);
    } finally { await hub.close(); }
  }
});

test('requested updates isolate machines, wait offline and consume unmanaged installs', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const updates = require('../app/harness-update');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const status = { first: structuredClone(machine.status), second: structuredClone(machine.status) };
  const hub = new Hub({ stateDir: await makeTemp('problem-update-machines-') });
  await hub.state.init();
  await settings.update(hub, value => { value.agent_updates.enabled = false; });
  hub.machines = async () => ({ first: { name: 'first' }, second: { name: 'second' } });
  let offline = true;
  hub.call = async name => { if (name === 'first' && offline) throw Error('offline'); return status[name]; };
  const posts = [];
  hub.client.passThrough = async (name, _route, method) => {
    if (method === 'POST') { posts.push(name); return { status: 202, body: { state: 'running', started_at: '2030-01-01T00:00:00.000Z' } }; }
    return { status: 200, body: { state: 'idle', started_at: null } };
  };
  try {
    await updates.request(hub, 'first', 'gpt');
    assert.ok((await updates.describe(hub))['first/gpt'].request);
    assert.equal((await updates.describe(hub))['first/gpt'].waiting, true);
    assert.deepEqual(posts, []);
    await updates.request(hub, 'second', 'gpt');
    assert.deepEqual(posts, ['second']);
    offline = false; status.first.codex.managed = false; status.first.recipes.gpt = false;
    await updates.tick(hub);
    const first = (await updates.describe(hub))['first/gpt'];
    assert.equal(first.request, undefined); assert.equal(first.unmanaged, true);
    assert.deepEqual(posts, ['second']);
  } finally { await hub.close(); }
});

test('failed and still-old requested installs can be requested again', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const updates = require('../app/harness-update');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-update-result-') });
  await hub.state.init();
  await settings.update(hub, s => { s.agent_updates.enabled = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.call = async () => machine.status;
  let posts = 0, job = { state: 'idle', started_at: null };
  hub.client.passThrough = async (_name, _route, method) => {
    if (method === 'GET') return { status: 200, body: { ...job } };
    posts++; job = { state: 'running', started_at: `2030-01-01T00:00:0${posts}.000Z` };
    return { status: 202, body: { ...job } };
  };
  try {
    await updates.request(hub, 'hub', 'gpt');
    job = { ...job, state: 'failed', explanation: 'Install failed' };
    await updates.tick(hub);
    let saved = (await updates.describe(hub))['hub/gpt'];
    assert.equal(saved.request, undefined); assert.equal(saved.error, 'Install failed');
    await updates.request(hub, 'hub', 'gpt');
    assert.equal(posts, 2);
    job = { ...job, state: 'succeeded' };
    await updates.tick(hub);
    saved = (await updates.describe(hub))['hub/gpt'];
    assert.equal(saved.request, undefined); assert.match(saved.error, /still too old/);
    await updates.request(hub, 'hub', 'gpt');
    assert.equal(posts, 3);
  } finally { await hub.close(); }
});

test('one card follows a lead and helpers until the final wait ends', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('problem-many-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.worker_order = ['gpt']; s.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let launches = 0;
  hub.call = async (_machine, route) => { if (route === '/v1/status') return machine.status; launches++; throw Error('unexpected launch'); };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  const parent = { name: 'parent', role: 'lead', live: true, status: 'ready', transport: 'native', native_runtime: { required: true }, queue: [] };
  record.sessions.push(parent);
  await hub.save(record);
  try {
    const helpers = [];
    for (const role of ['mapper', 'designer', 'researcher']) helpers.push(await sessions.startSession(hub, record, { role, started_by: parent.name }));
    parent.live = false; parent.status = 'stopped';
    const lead = await sessions.startSession(hub, record, { role: 'lead' });
    let active = record.cards.filter(card => card.reason === 'start_problem' && !card.answered);
    assert.equal(active.length, 1); assert.equal(active[0].title, 'No AI can start agents'); assert.equal(active[0].lines.length, 1);
    assert.equal(launches, 0);
    for (const target of [...helpers, lead]) {
      await sessions.stopManagedSession(hub, record, target);
      active = record.cards.filter(card => card.reason === 'start_problem' && !card.answered);
      assert.equal(active.length, target === lead ? 0 : 1);
    }
  } finally { await hub.close(); }
});

test('native problems replace a terminal sign-in card and do not reopen it on retry', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const terminal = await machineState({ logins: { codex: { logged_in: false, login_observation: 'signed_out' } } });
  const native = await machineState({ statuses: { codex: { version: '0.170.0' } }, logins: { codex: { logged_in: false, login_observation: 'signed_out' } } });
  delete terminal.status.native_starts;
  const hub = new Hub({ stateDir: await makeTemp('problem-signin-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = terminal.status;
  hub.call = async () => status;
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    const signin = record.cards.find(card => card.blocker_type === 'sign_in');
    assert.ok(signin); assert.equal(signin.answered, false);
    status = native.status; usage.clearCache(hub);
    await sessions.startSession(hub, record, { ...waiting.pending_start, _waiting: waiting });
    assert.equal(signin.answered, true);
    assert.equal(record.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    usage.clearCache(hub);
    await sessions.startSession(hub, record, { ...waiting.pending_start, _waiting: waiting });
    assert.equal(record.cards.filter(card => card.blocker_type === 'sign_in' && !card.answered).length, 0);
    const mixed = threads.emptyThread({ project: '/project', machine: 'hub' });
    const terminalCard = require('../app/cards').addCard(mixed, { kind: 'needs', title: 'Sign in', body: 'Sign in', blocker_type: 'sign_in' }, { system: true });
    mixed.sessions.push({ name: 'terminal', role: 'lead', live: true, status: 'waiting', sign_in_request: { active: true, card_id: terminalCard.id } });
    mixed.sessions.push({ name: 'native', role: 'mapper', live: true, status: 'waiting', waiting_kind: waiting.waiting_kind, waiting_problems: structuredClone(waiting.waiting_problems) });
    await require('../app/start-problems').syncCard(hub, mixed);
    assert.equal(terminalCard.answered, false);
  } finally { await hub.close(); }
});

test('assistant and project lead waits post cards in their own conversations', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('problem-conversations-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.assistant = 'on'; s.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.call = async () => state.status;
  try {
    for (const kind of ['assistant', 'project_lead']) {
      const record = threads.emptyThread({ project: '/project', machine: 'hub' });
      record[kind] = true;
      await hub.save(record);
      const waiting = await sessions.startSession(hub, record, { role: 'lead' });
      assert.equal(waiting.waiting_kind, 'start_problem');
      const saved = await hub.thread(record.id);
      assert.equal(saved.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    }
  } finally { await hub.close(); }
});

test('two retry presses start every waiting session once', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('problem-retry-many-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.worker_order = ['gpt']; s.save_for_leads = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let status = machine.status;
  const launches = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/preflight') return { ok: true };
    if (route === '/v1/sessions' && method === 'POST') { launches.push(body.name); return { name: body.name, status: 'ready', transport: 'native' }; }
    throw Error(`Unexpected ${method} ${route}`);
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  const parent = { name: 'parent', role: 'lead', live: true, status: 'ready', transport: 'native', native_runtime: { required: true }, queue: [] };
  record.sessions.push(parent); await hub.save(record);
  try {
    for (const role of ['mapper', 'designer', 'researcher']) await sessions.startSession(hub, record, { role, started_by: parent.name });
    parent.live = false; parent.status = 'stopped';
    await sessions.startSession(hub, record, { role: 'lead' });
    const card = record.cards.find(item => item.reason === 'start_problem' && !item.answered);
    status = structuredClone(status); status.codex.version = 'codex-cli 0.178.0';
    await Promise.all([hub.press(record.id, card.id, { action: 'try-again' }), hub.press(record.id, card.id, { action: 'try-again' })]);
    const deadline = Date.now() + 1500;
    while (hub._startProblemRetry && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(launches.length, 4); assert.equal(new Set(launches).size, 4);
    assert.equal((await hub.thread(record.id)).cards.filter(item => item.reason === 'start_problem' && !item.answered).length, 0);
  } finally { await hub.close(); }
});

test('one update press does not run daily installs on other machines', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const updates = require('../app/harness-update');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-one-update-') });
  await hub.state.init();
  hub.machines = async () => ({ first: { name: 'first' }, second: { name: 'second' } });
  hub.call = async () => machine.status;
  const posts = [];
  hub.client.passThrough = async (name, _route, method) => {
    if (method === 'GET') return { status: 200, body: { state: 'idle', started_at: null } };
    posts.push(name); return { status: 202, body: { state: 'running', started_at: '2030-01-01T00:00:00.000Z' } };
  };
  try {
    await updates.request(hub, 'first', 'gpt');
    assert.deepEqual(posts, ['first']);
  } finally { await hub.close(); }
});

test('update state reaches every thread waiting on the same machine and AI', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const updates = require('../app/harness-update');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-update-threads-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.agent_updates.enabled = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.call = async () => machine.status;
  let job = { state: 'idle', started_at: null };
  hub.client.passThrough = async (_name, _route, method) => {
    if (method === 'GET') return { status: 200, body: { ...job } };
    job = { state: 'running', started_at: '2030-01-01T00:00:00.000Z' };
    return { status: 202, body: { ...job } };
  };
  const records = [];
  try {
    for (let i = 0; i < 2; i++) {
      const record = threads.emptyThread({ project: '/project', machine: 'hub' });
      await hub.save(record); await sessions.startSession(hub, record, { role: 'lead' }); records.push(record);
    }
    await updates.request(hub, 'hub', 'gpt');
    for (const record of records) assert.equal((await hub.thread(record.id)).cards[0].lines[0].state, 'updating');
    job = { ...job, state: 'succeeded' };
    await updates.tick(hub);
    for (const record of records) {
      const line = (await hub.thread(record.id)).cards[0].lines[0];
      assert.equal(line.state, 'failed'); assert.match(line.detail, /still too old/); assert.equal(line.action, 'update');
    }
  } finally { await hub.close(); }
});

test('a gated restart keeps its card across helper stops and retry wakes reconciliation', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const succession = require('../app/succession');
  const threads = require('../app/threads');
  const problems = require('../app/start-problems');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-gated-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.call = async () => machine.status;
  hub.client.passThrough = async (_name, _route, method) => method === 'GET' ? { status: 200, body: { state: 'idle', started_at: null } } : { status: 202, body: { state: 'running', started_at: '2030-01-01T00:00:00.000Z' } };
  const start = { ...nativeStart(machine, thread(), 'lead'), accounts: accounts(), clis: ['codex'] };
  const rows = problems.problemWait({ gpt: startProblem(machine, start, 'gpt') }, ['gpt'], 'hub', machine).problems;
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  record._gated_restart = { phase: 'placement', waiting_problems: rows };
  await problems.syncCard(hub, record);
  const card = record.cards[0];
  assert.equal(card.title, 'No AI can start the lead'); assert.equal(card.lines.length, 1);
  const helper = { name: 'helper', role: 'mapper', started_by: 'old-lead', live: true, status: 'waiting', waiting_kind: 'quota', queue: [] };
  record.sessions.push(helper); await hub.save(record);
  const previous = succession.reconcileGated;
  let wakes = 0;
  succession.reconcileGated = async (_hub, id) => { assert.equal(id, record.id); wakes++; };
  try {
    await sessions.stopManagedSession(hub, record, helper);
    assert.equal(record.cards.filter(item => item.reason === 'start_problem' && !item.answered).length, 1);
    await require('../app/harness-update').request(hub, 'hub', 'gpt');
    assert.equal((await hub.thread(record.id)).cards[0].lines[0].state, 'updating');
    await hub.press(record.id, card.id, { action: 'try-again' });
    const deadline = Date.now() + 1000;
    while (hub._startProblemRetry && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(wakes, 1);
    const current = await hub.thread(record.id);
    delete current._gated_restart.waiting_problems;
    await problems.syncCard(hub, current);
    assert.equal(current.cards.find(item => item.id === card.id).answered, true);
  } finally { succession.reconcileGated = previous; await hub.close(); }
});

test('a successful requested update retries a waiting start exactly once', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const updates = require('../app/harness-update');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-update-retry-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; s.agent_updates.enabled = false; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  let launches = 0, job = { state: 'idle', started_at: null };
  hub.call = async (_name, route, method, body) => {
    if (route === '/v1/status') return machine.status;
    if (route === '/v1/preflight') return { ok: true };
    if (route === '/v1/sessions' && method === 'POST') { launches++; return { name: body.name, status: 'ready', transport: 'native' }; }
    throw Error(`Unexpected ${method} ${route}`);
  };
  hub.client.passThrough = async (_name, _route, method) => {
    if (method === 'GET') return { status: 200, body: { ...job } };
    job = { state: 'running', started_at: '2030-01-01T00:00:00.000Z' };
    return { status: 202, body: { ...job } };
  };
  const record = threads.emptyThread({ project: '/project', machine: 'hub' }); await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    await updates.request(hub, 'hub', 'gpt');
    assert.equal(launches, 0);
    machine.status.codex.version = 'codex-cli 0.178.0'; job = { ...job, state: 'succeeded' };
    await updates.tick(hub);
    const saved = await hub.thread(record.id);
    assert.equal(launches, 1);
    assert.equal(saved.sessions.find(item => item.name === waiting.name).status, 'ready');
    assert.equal(saved.cards.filter(item => item.reason === 'start_problem' && !item.answered).length, 0);
    await updates.tick(hub);
    assert.equal(launches, 1);
  } finally { await hub.close(); }
});

test('a retry that ends a waiting start closes its card', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const sessions = require('../app/sessions');
  const threads = require('../app/threads');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } } });
  const hub = new Hub({ stateDir: await makeTemp('problem-retry-ends-'), codeVersion: 'test' });
  await hub.state.init();
  await settings.update(hub, s => { s.lead_order = ['gpt']; });
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => machine.status;
  const record = threads.emptyThread({ project: '/project', machine: 'hub' });
  await hub.save(record);
  try {
    const waiting = await sessions.startSession(hub, record, { role: 'lead' });
    // The post-verification this start was for has been skipped.
    waiting.pending_start.post_verify = 'gone';
    await hub.save(record);
    assert.equal(record.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 1);
    await sessions.retryWaiting(hub);
    const saved = await hub.thread(record.id);
    assert.equal(saved.sessions[0].status, 'stopped');
    assert.equal(saved.cards.filter(card => card.reason === 'start_problem' && !card.answered).length, 0);
  } finally { await hub.close(); }
});

test('an update asked for during a running update shows that it is updating', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const updates = require('../app/harness-update');
  const machine = await machineState({ statuses: { codex: { version: '0.170.0' } }, managed: true });
  machine.status.recipes.gpt = true;
  const hub = new Hub({ stateDir: await makeTemp('problem-update-running-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } }); hub.call = async () => machine.status;
  let posts = 0, job = { state: 'idle', started_at: null };
  hub.client.passThrough = async (_name, route, method) => {
    if (!route.includes('/gpt/')) return { status: 503, body: {} };
    if (method === 'GET') return { status: 200, body: { ...job } };
    posts++; job = { state: 'running', started_at: '2030-01-01T00:00:00.000Z' };
    return { status: 202, body: { ...job } };
  };
  try {
    await updates.tick(hub);
    assert.equal(posts, 1);
    await updates.request(hub, 'hub', 'gpt');
    const saved = (await updates.describe(hub))['hub/gpt'];
    assert.ok(saved.request); assert.equal(saved.waiting, false); assert.equal(posts, 1);
    job = { ...job, state: 'failed', explanation: 'Install failed' };
    await updates.tick(hub);
    assert.equal((await updates.describe(hub))['hub/gpt'].request, undefined);
    assert.equal(posts, 1);
  } finally { await hub.close(); }
});

test('no start that waits for a start problem opens a sign-in card', async () => {
  const { reconcileSelection } = require('../app/signin-requests');
  const record = { cards: [{ id: 'signin', kind: 'needs' }], sessions: [] };
  const waiting = { name: 'lead', sign_in_request: { active: true, card_id: 'signin', provider: 'gpt', account: 'default-gpt', machine: 'hub' } };
  const target = { provider: 'gpt', account: 'default-gpt', machine: 'hub' };
  const hub = {};
  await reconcileSelection(hub, record, waiting, { wait: { kind: 'start_problem' }, signIn: { target } });
  assert.equal(record.cards.length, 1);
  assert.equal(record.cards[0].answered, true);
  assert.equal(waiting.sign_in_request, undefined);
});

test('stopped lead restart falls back to a usable AI or waits with a card', async t => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const threads = require('../app/threads');
  for (const allowed of [true, false]) await t.test(allowed ? 'fallback' : 'no usable AI', async t => {
    const hub = new Hub({ stateDir: await makeTemp('native-restart-choice-'), codeVersion: 'test' });
    await hub.state.init();
    t.after(() => hub.close());
    await settings.update(hub, value => {
      value.lead_order = ['gpt', 'claude'];
      value.harnesses.gemini = false; value.harnesses.kimi = false; value.harnesses.openrouter = false;
      if (!allowed) value.harnesses.claude = false;
    });
    const state = await machineState({ statuses: { codex: { version: '0.170.0' } } });
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.allThreads = async () => [];
    let launches = 0;
    hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return state.status;
      if (route === '/v1/sessions' && method === 'POST') {
        launches++;
        return { name: body.name, status: 'ready', transport: 'native' };
      }
      throw Error(`unexpected route ${route}`);
    };
    const record = threads.emptyThread({ project: '/project', machine: 'hub' });
    Object.assign(record, { provider: 'gpt', cli: 'codex' });
    const lead = { name: `wc-${record.id}-lead`, role: 'lead', provider: 'gpt', cli: 'codex', live: false, status: 'ended',
      transport: 'native', native_runtime: { required: true }, queue: [] };
    record.sessions.push(lead); record.active_lead = lead.name;
    await hub.save(record);
    const replacement = await threads.restartLead(hub, record.id);
    const saved = await hub.thread(record.id);
    if (allowed) {
      assert.equal(launches, 1);
      assert.equal(saved.provider, 'claude');
      assert.match(replacement.note, /Codex skipped: 0\.170\.0 is too old/);
    } else {
      assert.equal(launches, 0);
      assert.equal(replacement.status, 'waiting');
      assert.equal(replacement.waiting_kind, 'start_problem');
      assert.ok(saved.cards.some(card => card.reason === 'start_problem' && !card.answered));
    }
  });
});

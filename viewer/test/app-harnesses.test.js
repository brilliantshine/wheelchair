'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sharedSetup, api, machinePost } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const settings = require('../app/settings.js');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir.js');
const { closeHttpServer } = require('../../test-support/http-teardown.js');
process.env.WHEELCHAIR_MODELS = path.join(makeTempSync('harness-models-'), 'models');

test('harness settings normalize and preserve fresh onboarding', () => {
  assert.equal(settings.defaults().onboarding_done, false);
  const saved = settings.normalize({ harnesses: { claude: false, gpt: 1, extra: false } });
  assert.equal(saved.onboarding_done, true);
  assert.deepEqual(saved.harnesses, { claude: false, gpt: true, gemini: true, kimi: true, openrouter: true });
  assert.equal(settings.normalize(settings.defaults()).onboarding_done, false);
});

test('switches, lead guard, waiting reason and harness status', async () => {
  const c = await setup();
  try {
    const start = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/harness-test' } })).body;
    assert.equal((await api(c, '/settings/harnesses/missing', { method: 'PUT', body: { enabled: false } })).status, 404);
    assert.equal((await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: 'no' } })).status, 400);
    const switched = await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: false } });
    assert.equal(switched.status, 200); assert.equal(switched.body.harnesses.claude, false);
    assert.equal((await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } })).status, 409);
    const sub = await machinePost(c, '/machine/session', { calling_session: start.sessions[0].name, action: 'start', role: 'sub-lead', attempt_id: 'left-out' });
    assert.notEqual(sub.body.session.provider, 'claude');
    const data = (await api(c, '/harnesses?fresh=1')).body;
    assert.equal(data.switches.claude, false); assert.equal(data.threads_using.claude, 1);
    assert.deepEqual(data.machines[0].harnesses.claude, { installed: true, version: null, recipe: null, managed: null, signed_in: true });
    assert.equal(data.can_start.machine, 'hub');
  } finally { await close(c); }
});

test('cached status, placement and onboarding follow the installed CLI and enabled orders', async () => {
  const { Hub } = require('../app/hub.js');
  const harnesses = require('../app/harnesses.js');
  const usage = require('../app/usage.js');
  const { choose, reservedProvider } = require('../app/balancer.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('harnesses-'), codeVersion: 'v' });
  await hub.state.init();
  const status = { version: 'v', pi: { installed: true, version: '1' }, accounts: [{ id: 'default-openrouter', cli: 'pi', logged_in: true }], recipes: { openrouter: true } };
  hub.machines = async () => ({ host: { name: 'host' }, offline: { name: 'offline' } });
  hub.state.resolveMachine = async (machines, name) => machines[name === 'hub' ? 'host' : name];
  let calls = 0;
  hub.call = async (name) => { calls++; if (name === 'offline') throw Error('down'); return status; };
  hub.allThreads = async () => [];
  for (const managed of [true, false, undefined]) {
    status.pi.managed = managed; usage.clearCache(hub);
    const accounts = await usage.machineAccounts(hub);
    assert.equal(accounts.host.harnesses.openrouter.managed, managed ?? null);
  }
  let data = await harnesses.describe(hub);
  assert.equal(data.can_start.machine, 'host');
  assert.equal(data.can_start.lead.ok, false); assert.match(data.can_start.lead.reason, /Pi \(OpenRouter\).*Worker ladder/);
  assert.equal(data.can_start.worker.ok, false); assert.deepEqual(data.machines[1], { name: 'offline', reachable: false, harnesses: {} });
  const before = calls; await harnesses.describe(hub); assert.equal(calls, before);
  await harnesses.describe(hub, true); assert.ok(calls > before);
  const pending = await harnesses.onboarding(hub); assert.equal(pending.steps[0].done, true); assert.equal(pending.steps[1].done, true); assert.equal(pending.steps[2].done, false);
  await settings.update(hub, (s) => { s.worker_order.push('openrouter'); });
  data = await harnesses.describe(hub); assert.equal(data.can_start.lead.ok, true); assert.equal(data.can_start.worker.ok, true);
  assert.deepEqual(await harnesses.onboarding(hub), { show: false, steps: [] });
  status.pi.installed = false; usage.clearCache(hub);
  assert.equal((await choose(hub, { machine: 'hub', sessions: [] }, 'worker', 'standard')).wait !== undefined, true);
  assert.deepEqual(await harnesses.onboarding(hub), { show: false, steps: [] });
  await settings.update(hub, (s) => { s.harnesses.openrouter = false; });
  assert.equal(reservedProvider(await settings.load(hub), { host: { accounts: { 'default-openrouter': true } } }, 'host'), null);
});

test('install routes preserve machine responses and report unreachable machines', async () => {
  const { handle } = require('../app/routes.js');
  const { Readable } = require('node:stream');
  let failure = false;
  const hub = { machines: async () => ({ hub: { name: 'hub' } }), state: { resolveMachine: async (m, name) => m[name], settings: async () => null }, client: { passThrough: async (name, route, method) => { assert.equal(name, 'hub'); assert.equal(route, '/v1/harnesses/gpt/install'); if (failure) throw Error('offline'); return { status: method === 'POST' ? 202 : 409, body: { state: 'running' } }; } } };
  async function request(method) {
    const req = Readable.from([]); req.method = method;
    const response = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
    await handle(hub, req, response, new URL('http://localhost/wheelchair/api/machines/hub/harnesses/gpt/install'), false);
    return response;
  }
  assert.equal((await request('POST')).status, 202);
  const get = await request('GET'); assert.equal(get.status, 409); assert.deepEqual(get.body, { state: 'running' });
  failure = true; const down = await request('GET'); assert.equal(down.status, 502); assert.match(down.body.error, /hub/);
});

const { Hub } = require('../app/hub.js');
const harnesses = require('../app/harnesses.js');
const usage = require('../app/usage.js');
const { choose, reservedProvider } = require('../app/balancer.js');
const { makeDir } = require('./helpers/server.js');

async function harnessFixture(statuses = {}) {
  const hub = new Hub({ stateDir: await makeDir('harness-fixture-'), codeVersion: 'v' });
  await hub.state.init();
  const configured = Object.fromEntries(Object.keys(statuses).map(name => [name, { name }]));
  hub.machines = async () => configured;
  hub.state.resolveMachine = async (machines, name) => machines[name === 'hub' && !machines.hub ? Object.keys(machines)[0] : name];
  let calls = 0;
  hub.call = async name => { calls++; if (!statuses[name]) throw Error('offline'); return statuses[name]; };
  hub.allThreads = async () => [];
  return { hub, statuses, calls: () => calls };
}
const statusFor = (...providers) => {
  const clis = { claude: 'claude', gpt: 'codex', gemini: 'agy', kimi: 'kimi', openrouter: 'pi' };
  return { version: 'v', ...Object.fromEntries(providers.map(p => [clis[p], { installed: true, version: '1' }])), accounts: providers.map(p => ({ id: `default-${p}`, cli: clis[p], logged_in: true })) };
};

test('GET settings describes the harness switches', async () => {
  const c = await setup();
  try { assert.deepEqual((await api(c, '/settings')).body.harnesses, settings.defaults().harnesses); }
  finally { await close(c); }
});

test('switch and balancing writes guard the expanded lead order with the exact message', async () => {
  const c = await setup();
  const message = "Leads would have no enabled provider left. Turn a provider on under Settings → AI providers or add another to Leads' provider ladder in Settings → Models first.";
  try {
    let r = await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: false } });
    assert.equal(r.status, 200); assert.equal(r.body.harnesses.claude, false);
    r = await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
    assert.equal(r.status, 409); assert.equal(r.body.detail, message);
    r = await api(c, '/settings/preferences', { method: 'PUT', body: { provider_orders: { lead: ['claude'] } } });
    assert.equal(r.status, 409); assert.equal(r.body.detail, message);
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { provider_orders: { reviewer: ['any'] } } })).status, 400);
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { other_agents: { unknown: 'light' } } })).status, 400);
    await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: true } });
    await api(c, '/settings/preferences', { method: 'PUT', body: { provider_orders: { lead: ['claude'] } } });
    r = await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: false } });
    assert.equal(r.status, 409); assert.equal(r.body.detail, message);
    assert.equal((await api(c, '/settings/harnesses/claude', { method: 'PUT', body: { enabled: 0 } })).status, 400);
    assert.equal((await api(c, '/settings/harnesses/nope', { method: 'PUT', body: { enabled: false } })).status, 404);
  } finally { await close(c); }
});

test('new leads and all ordered worker roles skip switched-off harnesses', async () => {
  const { hub } = await harnessFixture({ hub: statusFor('claude', 'gpt') });
  await settings.update(hub, s => { s.harnesses.claude = false; s.lead_order = ['claude', 'any']; s.worker_order = ['claude', 'gpt']; s.save_for_leads = false; });
  for (const role of ['lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer']) assert.equal((await choose(hub, { machine: 'hub', sessions: [] }, role, 'standard')).provider, 'gpt', role);
});

test('a switched-off review family uses the existing fallback', async () => {
  const { hub } = await harnessFixture({ hub: statusFor('claude', 'gpt') });
  await settings.update(hub, s => { s.harnesses.claude = false; s.review_families = 'claude'; s.worker_order = ['gpt']; });
  for (const role of ['reviewer', 'verifier']) {
    const result = await choose(hub, { machine: 'hub', sessions: [] }, role, 'standard');
    assert.equal(result.provider, 'gpt');
    assert.equal(result.note, 'Reviewers and checkers are set to Claude, but Claude is not available; using GPT.');
  }
});

test('ready and pinned leads report the left-out harness; unpinned waits name an enabled one', async () => {
  const { hub } = await harnessFixture({ hub: statusFor() });
  await settings.update(hub, s => { s.harnesses.claude = false; });
  assert.deepEqual(await require('../app/ready.js').check(hub, { machine: 'hub', provider: 'claude', cli: 'claude' }), { ok: false, missing: ['Claude Code is left out in Settings'] });
  assert.equal((await choose(hub, { machine: 'hub', provider: 'claude', sessions: [] }, 'lead')).wait.reason, 'Claude Code is left out in Settings');
  assert.equal((await choose(hub, { machine: 'hub', sessions: [] }, 'lead')).wait.provider, 'gpt');
});

test('status shape counts live threads, ignores paused and retired logins, and marks old recipes unknown', async () => {
  const s = statusFor('claude', 'gpt');
  s.accounts.push({ id: 'retired', cli: 'claude', logged_in: true });
  const { hub } = await harnessFixture({ hub: s, offline: null });
  await settings.update(hub, v => { v.accounts.find(a => a.provider === 'claude').paused = true; v.accounts = v.accounts.filter(a => a.provider !== 'gpt'); v.retired_accounts.push('retired', 'default-gpt'); });
  hub.allThreads = async () => [{ provider: 'claude', sessions: [{ live: true, provider: 'claude' }, { live: true, provider: 'claude' }] }, { sessions: [{ live: false, provider: 'gpt' }] }];
  const data = await harnesses.describe(hub);
  assert.deepEqual(data.threads_using, { claude: 1, gpt: 0, gemini: 0, kimi: 0, openrouter: 0 });
  assert.deepEqual(data.machines[1], { name: 'offline', reachable: false, harnesses: {} });
  assert.deepEqual(data.machines[0].harnesses.claude, { installed: true, version: '1', recipe: null, managed: null, signed_in: false });
  assert.equal(data.machines[0].harnesses.gpt.signed_in, false);
});

test('fresh harness status fetch clears cached machine status', async () => {
  const { hub, calls } = await harnessFixture({ hub: statusFor('gpt') });
  await harnesses.describe(hub); const first = calls();
  await harnesses.describe(hub); assert.equal(calls(), first);
  await harnesses.describe(hub, true); assert.equal(calls(), first + 1);
});

test('can_start reports orders, room, version, connectivity and the resolved hub hostname', async () => {
  const s = statusFor('openrouter');
  const { hub, statuses } = await harnessFixture({ hostname: s });
  let data = await harnesses.describe(hub);
  assert.equal(data.can_start.machine, 'hostname');
  for (const role of ['lead', 'worker']) { assert.equal(data.can_start[role].ok, false); assert.match(data.can_start[role].reason, /Pi \(OpenRouter\).*Worker ladder/); }
  await settings.update(hub, v => { v.worker_order.push('openrouter'); v.escalation.max_tier = 'standard'; });
  data = await harnesses.describe(hub); assert.deepEqual(data.can_start.lead, { ok: true }); assert.deepEqual(data.can_start.worker, { ok: true });
  Object.assign(s, statusFor('gpt')); delete s.pi; usage.clearCache(hub);
  await settings.update(hub, v => { v.lead_order = ['claude']; });
  data = await harnesses.describe(hub); assert.match(data.can_start.lead.reason, /Codex.*Lead ladder/);
  await settings.update(hub, v => { v.harnesses.gpt = false; });
  data = await harnesses.describe(hub); assert.equal(data.can_start.lead.ok, false); assert.doesNotMatch(data.can_start.lead.reason, /Add Codex/);
  await settings.update(hub, v => { v.harnesses.gpt = true; v.lead_order = ['gpt']; });
  await usage.record(hub, { account: 'default-gpt', at: new Date().toISOString(), limited_until: new Date(Date.now() + 3600000).toISOString() });
  data = await harnesses.describe(hub); assert.equal(data.can_start.lead.reason, 'No account has room for a new lead right now (usage limits, or the share saved for leads).');
  s.version = 'old'; usage.clearCache(hub); data = await harnesses.describe(hub); assert.equal(data.can_start.worker.reason, 'hostname needs updating: re-run ./install.sh on it.');
  statuses.hostname = null; usage.clearCache(hub); data = await harnesses.describe(hub); assert.equal(data.can_start.lead.reason, "hostname isn't reachable.");
});

test('onboarding requires installation and sign-in on the same machine, saves completion, and short-circuits', async () => {
  const { hub, statuses, calls } = await harnessFixture({ hub: statusFor(), other: statusFor() });
  let result = await harnesses.onboarding(hub); assert.equal(result.steps[0].done, false); assert.equal(result.steps[1].done, false); assert.equal(result.steps[2].reason, (await harnesses.describe(hub)).can_start.lead.reason);
  statuses.hub = statusFor('gpt'); statuses.hub.accounts = []; usage.clearCache(hub);
  result = await harnesses.onboarding(hub); assert.equal(result.steps[0].done, true); assert.equal(result.steps[1].done, false);
  statuses.other = statusFor('gpt'); statuses.other.codex.installed = false; usage.clearCache(hub);
  result = await harnesses.onboarding(hub); assert.equal(result.steps[1].done, false);
  statuses.hub.accounts = statusFor('gpt').accounts; usage.clearCache(hub);
  assert.deepEqual(await harnesses.onboarding(hub), { show: false, steps: [] }); assert.equal((await settings.load(hub)).onboarding_done, true);
  const before = calls(); const original = require('../app/balancer.js').choose; let choices = 0;
  require('../app/balancer.js').choose = () => { choices++; throw Error('unexpected choose'); };
  try { assert.deepEqual(await harnesses.onboarding(hub), { show: false, steps: [] }); assert.equal(calls(), before); assert.equal(choices, 0); }
  finally { require('../app/balancer.js').choose = original; }
  const down = await harnessFixture({ hub: null }); assert.equal((await harnesses.onboarding(down.hub)).show, false);
});

test('missing executable prevents placement and ranking identifies switched-off providers', async () => {
  const s = statusFor('claude', 'gpt'); s.claude.installed = false;
  const { hub } = await harnessFixture({ hub: s });
  assert.equal((await choose(hub, { machine: 'hub', sessions: [] }, 'lead')).provider, 'gpt');
  const v = await settings.load(hub); v.harnesses.gpt = false;
  assert.equal(usage.rank([v.accounts.find(a => a.provider === 'gpt')], {}, { hub: { accounts: { 'default-gpt': true } } }, v, 'hub')[0].reason, 'skipped: left out in Settings');
});

test('lead reservation skips a switched-off provider', () => {
  const v = settings.defaults(); v.harnesses.claude = false;
  assert.equal(reservedProvider(v, { hub: { accounts: { 'default-claude': true, 'default-gpt': true } } }, 'hub'), 'gpt');
});

test('a live lead aside fork and an unanswered start retry survive switching off', async () => {
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/harness-retry' } })).body;
    const lead = made.sessions[0]; c.machine.dropNextStart = 2;
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', attempt_id: 'switch-retry' };
    assert.equal((await machinePost(c, '/machine/session', body)).status, 503);
    const selected = [...c.machine.sessions.values()].find(s => s.role === 'reviewer');
    assert.ok(selected);
    assert.equal((await api(c, `/settings/harnesses/${selected.provider || 'gpt'}`, { method: 'PUT', body: { enabled: false } })).status, 200);
    const retried = await machinePost(c, '/machine/session', body);
    assert.equal(retried.status, 200); assert.equal(retried.body.session.name, selected.name); assert.equal(retried.body.duplicate, true);
  } finally { await close(c); }
  const { hub } = await harnessFixture({ hub: statusFor('gpt') });
  await settings.update(hub, s => { s.harnesses.gpt = false; });
  const a = { id: 'a', anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'why?' }], history: [], turn: null };
  await hub.save({ id: 'aside-switch', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [a], cards: [], pinned: {}, queues: {}, sent: [] });
  const original = settings.modelCommand; let posted;
  settings.modelCommand = async () => ({ stdout: 'model' });
  hub.call = async (_, route, method, body) => { if (route === '/v1/aside-turns' && method === 'POST') { posted = body; return {}; } const error = Error('missing'); error.status = 404; throw error; };
  try { await require('../app/asides.js').pump(hub, 'aside-switch'); assert.equal(posted.mode, 'fork'); assert.equal(posted.from, 'parent'); }
  finally { settings.modelCommand = original; }
});

test('wc session start prints the left-out waiting reason', async () => {
  const http = require('node:http'); const fs = require('node:fs/promises');
  const brief = path.join(await makeDir('wc-left-out-'), 'brief'); await fs.writeFile(brief, 'work');
  let reason = 'Claude Code is left out in Settings';
  let kind;
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ session: { status: 'waiting', waiting_until: 'soon', waiting_reason: reason, ...(kind ? { waiting_kind: kind } : {}) } })); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'session', 'start', '--role', 'worker', '--brief-file', brief, '--attempt', 'x'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
    let output = ''; child.stdout.on('data', chunk => { output += chunk; });
    assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
    assert.match(output, /waiting for room until soon\nwaiting: Claude Code is left out in Settings\n/);
    reason = 'Claude is set to Not used for heavy in Settings → Models';
    const second = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'session', 'start', '--role', 'worker', '--brief-file', brief, '--attempt', 'y'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
    let next = ''; second.stdout.on('data', chunk => { next += chunk; });
    assert.equal(await new Promise(resolve => second.on('close', resolve)), 0);
    assert.ok(next.startsWith(`waiting: ${reason}\n`)); assert.doesNotMatch(next, /waiting for room until/);
    reason = 'Waiting: Codex on hub is too old'; kind = 'start_problem';
    const third = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'session', 'start', '--role', 'worker', '--brief-file', brief, '--attempt', 'z'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
    let problem = ''; third.stdout.on('data', chunk => { problem += chunk; });
    assert.equal(await new Promise(resolve => third.on('close', resolve)), 0);
    assert.ok(problem.startsWith(`${reason}\n`)); assert.doesNotMatch(problem, /waiting for room until/);
    reason = 'no account has room'; kind = undefined;
    const fourth = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'session', 'start', '--role', 'worker', '--brief-file', brief, '--attempt', 'quota'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
    let quota = ''; fourth.stdout.on('data', chunk => { quota += chunk; });
    assert.equal(await new Promise(resolve => fourth.on('close', resolve)), 0);
    assert.ok(quota.startsWith('waiting for room until soon\n'));
  } finally { await closeHttpServer(server); }
});

test('install forwarders retain every machine status and response body', async () => {
  const { handle } = require('../app/routes.js'); const { Readable } = require('node:stream');
  let status = 202;
  const hub = { machines: async () => ({ hub: { name: 'hub' } }), state: { resolveMachine: async m => m.hub, settings: async () => null }, client: { passThrough: async () => { if (status === 502) throw Error('down'); return { status, body: { message: `response ${status}` } }; } } };
  for (const code of [202, 404, 409, 502]) {
    status = code; const req = Readable.from([]); req.method = code === 202 ? 'POST' : 'GET';
    const res = { writeHead(code) { this.status = code; }, end(body) { this.body = JSON.parse(body); } };
    await handle(hub, req, res, new URL('http://localhost/wheelchair/api/machines/hub/harnesses/gpt/install'), false);
    assert.equal(res.status, code);
    if (code === 502) assert.match(res.body.error, /hub/); else assert.deepEqual(res.body, { message: `response ${code}` });
  }
});

async function routed(hub, method, url) {
  const { handle } = require('../app/routes.js'); const { Readable } = require('node:stream');
  const req = Readable.from(method === 'PUT' ? [Buffer.from(JSON.stringify({ enabled: url.enabled }))] : []); req.method = method;
  const res = { writeHead(code) { this.status = code; }, end(body) { this.body = JSON.parse(body); } };
  await handle(hub, req, res, new URL(url.path), false);
  return res;
}

test('install passthrough accepts DELETE and refuses POST while the harness is switched off', async () => {
  const { hub } = await harnessFixture({ hub: statusFor('gpt') });
  const seen = [];
  let down = false;
  hub.client = { passThrough: async (name, route, method) => { seen.push(method); if (down) throw Error('offline'); return { status: method === 'DELETE' ? 202 : 200, body: { state: 'cancelling' } }; } };
  const path = 'http://localhost/wheelchair/api/machines/hub/harnesses/gpt/install';
  const del = await routed(hub, 'DELETE', { path });
  assert.equal(del.status, 202); assert.deepEqual(del.body, { state: 'cancelling' });
  down = true; const out = await routed(hub, 'DELETE', { path }); assert.equal(out.status, 502); assert.match(out.body.error, /hub/);
  down = false;
  await settings.update(hub, s => { s.harnesses.gpt = false; });
  seen.length = 0;
  const post = await routed(hub, 'POST', { path });
  assert.equal(post.status, 409); assert.deepEqual(post.body, { error: 'Codex is switched off' }); assert.deepEqual(seen, []);
  assert.equal((await routed(hub, 'GET', { path })).status, 200);
  assert.equal((await routed(hub, 'DELETE', { path })).status, 202);
});

test('switching a harness off cancels its install on every known machine, without waiting', async () => {
  const { hub } = await harnessFixture({ hub: statusFor('claude', 'gpt'), other: statusFor('claude', 'gpt'), third: statusFor('claude', 'gpt') });
  const calls = [];
  let hubPending = false;
  let resolveThirdCall;
  const thirdCall = new Promise(resolve => { resolveThirdCall = resolve; });
  hub.client = { passThrough: async (name, route, method) => {
    calls.push([name, route, method]);
    if (calls.length === 3) resolveThirdCall();
    if (name === 'other') throw Error('offline');
    if (name === 'third') return { status: 409, body: { error: 'not installing' } };
    hubPending = true;
    return new Promise(() => {});
  } };
  const path = 'http://localhost/wheelchair/api/settings/harnesses/gpt';
  const withTimeout = (promise, ms, label) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
  await withTimeout((async () => {
    const off = await routed(hub, 'PUT', { path, enabled: false });
    assert.equal(off.status, 200); assert.equal(off.body.harnesses.gpt, false);
    assert.equal(hubPending, true);
    await thirdCall;
  })(), 10000, 'Harness cancellation route and machine requests');
  assert.deepEqual(calls.map(c => c[0]).sort(), ['hub', 'other', 'third']);
  assert.ok(calls.every(c => c[1] === '/v1/harnesses/gpt/install' && c[2] === 'DELETE'));
  calls.length = 0;
  const on = await routed(hub, 'PUT', { path, enabled: true });
  assert.equal(on.status, 200); assert.equal(on.body.harnesses.gpt, true);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(calls, []);
});

test('lead diagnostics name the owning ladder and show configuration waits', async () => {
  const { hub } = await harnessFixture({ hub: statusFor('gpt') });
  await settings.update(hub, s => { s.worker_order = ['claude']; s.provider_orders.lead = 'worker'; });
  assert.match((await harnesses.describe(hub)).can_start.lead.reason, /Worker ladder/);
  await settings.update(hub, s => { s.provider_orders.lead = ['claude']; });
  assert.match((await harnesses.describe(hub)).can_start.lead.reason, /Leads provider order/);
  await settings.update(hub, s => { s.harnesses.claude = false; });
  assert.match((await harnesses.describe(hub)).can_start.lead.reason, /No enabled provider.*in Settings → Models$/);
});

test('lead ladder guard treats gemini-third-party as governed by the physical gemini harness switch', async () => {
  const c = await setup();
  try {
    const put = await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gemini-third-party'] } });
    assert.equal(put.status, 200);
    const off = await api(c, '/settings/harnesses/gemini', { method: 'PUT', body: { enabled: false } });
    assert.equal(off.status, 409);
    const rolePut = await api(c, '/settings/preferences', { method: 'PUT', body: { provider_orders: { lead: ['gemini-third-party'] } } });
    assert.equal(rolePut.status, 200);
  } finally { await close(c); }
});

test('readiness uses each CLI login and reserves preflight for Codex', async () => {
  const ready = require('../app/ready');
  for (const [cli, label] of [['claude', 'Claude'], ['codex', 'GPT'], ['agy', 'Antigravity'], ['kimi', 'Kimi Code'], ['pi', 'OpenRouter']]) {
    const calls = [];
    const hub = { codeVersion: 'v1', call: async (_machine, route) => {
      calls.push(route);
      if (route === '/v1/preflight') throw new Error('no login');
      return { version: 'v1', [cli]: { installed: true, logged_in: false } };
    } };
    assert.deepEqual(await ready.check(hub, { machine: 'test-machine', cli }), { ok: false, missing: [`test-machine: ${cli === 'codex' ? 'Codex preflight failed' : `${label} is not logged in`}`] }, cli);
    assert.deepEqual(calls, cli === 'codex' ? ['/v1/status', '/v1/preflight'] : ['/v1/status'], cli);
    hub.call = async (_machine, route) => route === '/v1/status' ? { version: 'v1', [cli]: { installed: true, logged_in: true } } : {};
    assert.deepEqual(await ready.check(hub, { machine: 'test-machine', cli }), { ok: true, missing: [] }, cli);
  }
});

async function updateFixture({ realStatus = false } = {}) {
  const scheduler = require('../app/harness-update.js');
  let status = statusFor('gpt');
  if (realStatus) {
    const connectors = require('../../connectors');
    const { MachineService } = require('../../machine/service');
    const service = Object.create(MachineService.prototype); service.config = {};
    service.version = 'v'; service.options = {}; service.sessions = {};
    service.signInGeneration = { generation: null, observe() {} }; service.nativeOwners = { owners: new Map() };
    service.sessionList = () => []; service.managedStatus = (_cli, entry) => ({ ...entry, managed: true });
    const defaults = Object.fromEntries(connectors.list().map(m => [m.cli, { logged_in: true, login_observation: 'signed_in' }]));
    const statuses = Object.fromEntries(connectors.list().map(m => [m.cli, { installed: true, version: m.nativeMinVersion, tool_observation: 'ready' }]));
    status = service.status(defaults, { entries: [], inventoryComplete: true, slots: [] }, [], statuses);
  }
  status.codex.managed = true;
  if (realStatus) status.recipes.gpt = true; else status.recipes = { gpt: true };
  const { hub } = await harnessFixture({ host: status });
  let now = Date.parse('2026-01-01T00:00:00Z'), threads = [], posts = 0, refusal = false;
  let job = { state: 'idle', started_at: null, finished_at: null, explanation: null, output_tail: '' };
  hub.state.now = () => now; hub.allThreads = async () => threads;
  hub.client.passThrough = async (name, route, method) => {
    assert.equal(name, 'host'); assert.equal(route, '/v1/harnesses/gpt/install');
    if (method === 'GET') return { status: 200, body: { ...job } };
    posts++; if (refusal) return { status: 409, body: { error: 'already installing' } };
    job = { state: 'running', started_at: new Date(now).toISOString(), finished_at: null, explanation: null, output_tail: '' };
    return { status: 202, body: { state: 'running', started_at: job.started_at } };
  };
  return { hub, scheduler, status, tick: () => scheduler.tick(hub), data: async () => (await scheduler.describe(hub))['host/gpt'], setThreads: t => { threads = t; }, setTime: n => { now += n; }, setJob: j => { job = { ...job, ...j }; }, refuse: () => { refusal = true; }, posts: () => posts };
}
test('scheduler starts daily and saves the machine job identity', async () => {
  const f = await updateFixture(); await f.tick(); assert.equal(f.posts(), 1); assert.equal((await f.data()).job_started_at, '2026-01-01T00:00:00.000Z');
});
for (const [name, machine, provider, expected] of [['busy same machine', 'host', 'gpt', 0], ['busy hub alias', 'hub', 'gpt', 0], ['busy other machine', 'other', 'gpt', 1], ['busy other provider', 'host', 'claude', 1]]) test(`scheduler ${name}`, async () => {
  const f = await updateFixture(); f.setThreads([{ machine: 'host', sessions: [{ live: true, machine, provider, ready: false }], asides: [] }]); await f.tick(); assert.equal(f.posts(), expected);
  if (!expected) { assert.equal((await f.data()).waiting, true); f.setThreads([]); await f.tick(); assert.equal((await f.data()).waiting, false); assert.equal(f.posts(), 1); }
});
for (const kind of ['disabled', 'uninstalled', 'no recipe', 'unmanaged']) test(`scheduler skips ${kind}`, async () => {
  const f = await updateFixture(); if (kind === 'disabled') await settings.update(f.hub, s => { s.agent_updates.enabled = false; }); if (kind === 'uninstalled') f.status.codex.installed = false; if (kind === 'no recipe') f.status.recipes.gpt = false; if (kind === 'unmanaged') f.status.codex.managed = false;
  await f.tick(); assert.equal(f.posts(), 0); if (kind === 'unmanaged') assert.equal((await f.data()).unmanaged, true);
});
test('scheduler finishes while disabled after loading persisted state', async () => {
  const f = await updateFixture(); await f.tick(); await settings.update(f.hub, s => { s.agent_updates.enabled = false; }); delete require.cache[require.resolve('../app/harness-update.js')]; f.status.codex.version = '2'; f.setJob({ state: 'succeeded', finished_at: '2026-01-01T00:01:00.000Z' }); await require('../app/harness-update.js').tick(f.hub); assert.equal((await f.data()).status, 'updated');
});
test('scheduler ignores another job and closes lost jobs with and without identity', async () => {
  for (const without of [false, true]) { const f = await updateFixture(); await f.tick(); const fs = require('node:fs/promises'), file = path.join(f.hub.state.dir, 'harness-updates.json'); if (without) { const d = JSON.parse(await fs.readFile(file)); d['host/gpt'].job_started_at = null; await fs.writeFile(file, JSON.stringify(d)); } f.setJob({ state: 'succeeded', started_at: 'different' }); await f.tick(); assert.equal((await f.data()).status, 'updating'); f.setTime(1200000); await f.tick(); assert.match((await f.data()).error, /Lost track/); }
});
test('scheduler records refused POST and retries after a day', async () => {
  const f = await updateFixture(); f.refuse(); await f.tick(); assert.match((await f.data()).error, /^Couldn't start the update:/); assert.equal((await f.data()).status, 'failed'); f.setTime(86399999); await f.tick(); assert.equal(f.posts(), 1); f.setTime(1); await f.tick(); assert.equal(f.posts(), 2);
});
test('scheduler describes a successful unchanged version as current', async () => {
  const f = await updateFixture(); await f.tick(); assert.equal((await f.data()).status, 'updating'); f.setJob({ state: 'succeeded' }); await f.tick(); assert.equal((await f.data()).status, 'current');
});
test('scheduler records matching completed job after deadline', async () => {
  const f = await updateFixture(); await f.tick(); f.status.codex.version = '2'; f.setJob({ state: 'succeeded' }); f.setTime(25 * 60000); await f.tick(); assert.equal((await f.data()).status, 'updated'); assert.equal((await f.data()).error, null);
});
test('scheduler waits for a busy aside on the same machine', async () => {
  const f = await updateFixture(); f.setThreads([{ machine: 'host', sessions: [], asides: [{ provider: 'gpt', turn: {} }] }]); await f.tick(); assert.equal(f.posts(), 0); assert.equal((await f.data()).waiting, true);
});
test('scheduler maps an Antigravity split aside to Gemini', async () => {
  const status = statusFor('gemini'); status.agy.managed = true; status.recipes = { gemini: true };
  const { hub } = await harnessFixture({ host: status });
  hub.allThreads = async () => [{ machine: 'host', sessions: [], asides: [{ provider: require('../app/agy-placement.js').THIRD_PARTY_KEY, turn: {} }] }];
  let posts = 0; hub.client.passThrough = async (_machine, _route, method) => { if (method === 'POST') posts++; return { status: 200, body: { state: 'idle', started_at: null, finished_at: null, explanation: null, output_tail: '' } }; };
  const scheduler = require('../app/harness-update.js'); await scheduler.tick(hub); assert.equal(posts, 0); assert.equal((await scheduler.describe(hub))['host/gemini'].waiting, true);
});

test('scheduler waits for versionCheck CLIs to finish probing before recording version_after', async () => {
  const fs = require('node:fs/promises');
  const { MachineService } = require('../../machine/service.js');
  const scheduler = require('../app/harness-update.js');
  const root = await makeDir('kimi-scheduler-');
  const home = path.join(root, 'home'), bin = path.join(home, '.kimi-code', 'bin');
  const exe = path.join(bin, 'kimi'), release = path.join(root, 'release');
  await fs.mkdir(bin, { recursive: true });
  const keys = ['HOME', 'PATH', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'KIMI_CODE_HOME', 'PI_CODING_AGENT_DIR', 'WHEELCHAIR_HARNESS_RECIPES'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.HOME = home; process.env.PATH = bin;
  for (const key of keys.slice(2)) delete process.env[key];
  const noWsl = { procRoot: root, etcRoot: root, runRoot: root };
  const machine = new MachineService({ win: noWsl, stateDir: path.join(root, 'state'), kimiVersionTimeoutMs: 30000 });
  const writeExe = async (file, body) => fs.writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const settled = async version => {
    const deadline = Date.now() + 10000;
    let status;
    do {
      status = machine.status();
      if (status.kimi.version === version) return status;
      await new Promise(resolve => setImmediate(resolve));
    } while (Date.now() < deadline);
    assert.equal(status.kimi.version, version, 'Kimi probe did not settle');
  };
  try {
    await writeExe(path.join(bin, 'sh'), 'exec /bin/sh "$@"');
    await writeExe(exe, 'echo 2.10.1');
    await settled('2.10.1');
    const { hub } = await harnessFixture({ host: {} });
    let observed;
    hub.call = async () => {
      observed = JSON.parse(JSON.stringify(machine.status()));
      return observed;
    };
    let now = Date.parse('2026-01-01T00:00:00Z');
    let job = { state: 'idle', started_at: null, finished_at: null, explanation: null, output_tail: '' };
    hub.state.now = () => now;
    hub.client.passThrough = async (_machine, _route, method) => {
      if (method === 'GET') return { status: 200, body: { ...job } };
      job = { state: 'running', started_at: new Date(now).toISOString(), finished_at: null, explanation: null, output_tail: '' };
      return { status: 202, body: { state: 'running', started_at: job.started_at } };
    };
    await scheduler.tick(hub);
    assert.equal((await scheduler.describe(hub))['host/kimi'].version_before, '2.10.1');
    const replacement = path.join(bin, 'replacement');
    await writeExe(replacement, `while [ ! -f "${release}" ]; do :; done\necho 2.11.0`);
    const future = new Date(Date.now() + 2000);
    await fs.utimes(replacement, future, future); await fs.rename(replacement, exe);
    job = { ...job, state: 'succeeded', finished_at: '2026-01-01T00:00:30.000Z' };
    now += 60000;
    await scheduler.tick(hub);
    assert.equal(observed.kimi.version, undefined);
    assert.equal(observed.kimi.problem, "Checking Kimi Code's version");
    const pending = (await scheduler.describe(hub))['host/kimi'];
    assert.equal(pending.status, 'updating');
    assert.equal(pending.version_after, null);
    assert.equal(pending.finished_at, null);
    await fs.writeFile(release, '');
    await settled('2.11.0');
    now += 60000; await scheduler.tick(hub);
    const done = (await scheduler.describe(hub))['host/kimi'];
    assert.equal(done.status, 'updated');
    assert.equal(done.version_before, '2.10.1');
    assert.equal(done.version_after, '2.11.0');
  } finally {
    await fs.writeFile(release, '');
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
});

test('requested updates bypass the daily switch and wait for busy agents', async () => {
  const f = await updateFixture({ realStatus: true });
  await settings.update(f.hub, s => { s.agent_updates.enabled = false; });
  f.setThreads([{ machine: 'host', sessions: [{ live: true, provider: 'gpt', ready: false }], asides: [] }]);
  await Promise.all([f.scheduler.request(f.hub, 'host', 'gpt'), f.scheduler.request(f.hub, 'host', 'gpt')]);
  assert.equal(f.posts(), 0);
  assert.ok((await f.data()).request);
  assert.equal((await f.data()).waiting, true);
  f.setThreads([]);
  await f.tick();
  assert.equal(f.posts(), 1);
  assert.ok((await f.data()).request);
  f.status.codex.version = '2';
  f.setJob({ state: 'succeeded' });
  await f.tick();
  assert.equal((await f.data()).request, undefined);
  assert.equal(f.posts(), 1);
});

test('requested updates adopt a running machine job without sending an install', async () => {
  const f = await updateFixture({ realStatus: true });
  f.setJob({ state: 'running', started_at: '2026-01-01T00:00:00.000Z' });
  await f.scheduler.request(f.hub, 'host', 'gpt');
  assert.equal(f.posts(), 0);
  assert.equal((await f.data()).job_started_at, '2026-01-01T00:00:00.000Z');
});

test('transport switch invalidates cached status and the next lead follows it', async () => {
  const c = await setup();
  try {
    Object.assign(c.machine.status, {
      agent_transport: 'native',
      native_starts: { default: { lead: { required: true, clis: ['codex'] }, helper: { required: true, clis: ['codex'] } }, assistant: { required: true, clis: ['codex'] } },
      codex: { installed: true, logged_in: true, version: 'codex-cli 0.170.0', tool_observation: 'ready' },
    });
    await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'], worker_order: ['gpt'] } });
    const before = (await api(c, '/harnesses?fresh=1')).body;
    assert.equal(before.machines[0].agent_transport, 'native');
    assert.equal(before.can_start.lead.ok, false);
    const result = await api(c, '/machines/hub/agent-transport', { method: 'POST', body: { transport: 'terminal' } });
    assert.deepEqual(result.body, { transport: 'terminal' }); assert.equal(result.status, 200);
    const after = (await api(c, '/harnesses')).body;
    assert.equal(after.machines[0].agent_transport, 'terminal');
    assert.equal(after.can_start.lead.ok, true);
    const created = await api(c, '/threads', { method: 'POST', body: { project: '/tmp/transport-switch' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const start = c.machine.calls.findLast(call => call.method === 'POST' && call.path === '/v1/sessions');
    assert.equal(start.body.role, 'lead'); assert.equal(start.body.required_native_protocol, undefined);
  } finally { await close(c); }
});

test('transport switch route checks authentication, machine, value and machine refusal', async () => {
  const c = await setup();
  try {
    c.machine.status.agent_transport = 'native';
    const route = '/machines/hub/agent-transport';
    const unsigned = await fetch(`${c.server.url}/api${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(c.server.url).origin }, body: JSON.stringify({ transport: 'terminal' }), redirect: 'manual' });
    assert.ok([401, 403].includes(unsigned.status), `status ${unsigned.status}`);
    assert.equal((await api(c, '/machines/unknown/agent-transport', { method: 'POST', body: { transport: 'terminal' } })).status, 404);
    assert.equal((await api(c, route, { method: 'POST', body: { transport: 'bad' } })).status, 400);
    c.machine.transportReply = { status: 409, body: { error: 'Machine refused' } };
    const refused = await api(c, route, { method: 'POST', body: { transport: 'terminal' } });
    assert.equal(refused.status, 409); assert.equal(refused.body.error, 'Machine refused');
    assert.equal(c.machine.status.agent_transport, 'native');
    c.machine.transportReply = 'drop';
    const offline = await api(c, route, { method: 'POST', body: { transport: 'terminal' } });
    assert.equal(offline.status, 502); assert.match(offline.body.error, /isn't reachable/);
    assert.equal(c.machine.status.agent_transport, 'native');
  } finally { await close(c); }
});

test('a terminal lead starts a helper without native checks or a pin when the switch is on', async () => {
  const c = await setup();
  try {
    const created = await api(c, '/threads', { method: 'POST', body: { project: '/tmp/terminal-family' } });
    const lead = created.body.sessions[0].name;
    Object.assign(c.machine.status, {
      agent_transport: 'native',
      native_starts: { default: { lead: { required: true, clis: [] }, helper: { required: true, clis: [] } } },
    });
    await api(c, '/harnesses?fresh=1');
    const result = await machinePost(c, '/machine/session', { calling_session: lead, action: 'start', role: 'mapper', attempt_id: 'terminal-helper' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.notEqual(result.body.session.status, 'waiting');
    assert.doesNotMatch(result.body.note || '', /skipped/);
    const start = c.machine.calls.findLast(call => call.method === 'POST' && call.path === '/v1/sessions' && call.body.role === 'mapper');
    assert.ok(start); assert.equal(start.body.required_native_protocol, undefined);
  } finally { await close(c); }
});

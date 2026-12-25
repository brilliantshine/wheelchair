'use strict';

const { makeTemp } = require('../../test-support/run-dir');
const test = require('node:test');
const assert = require('node:assert/strict');
const usage = require('../app/usage.js');
const settings = require('../app/settings.js');
const ready = require('../app/ready.js');
const { transcriptItems } = require('../app/chat.js');
const { api, sharedSetup } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const now = Date.parse('2026-01-04T12:00:00Z');
const reset = '2026-01-08T00:00:00.000Z';
const account = { id: 'a', provider: 'claude', name: 'A', plan: 'pro', weight: 1, paused: false };
const reading = { account: 'a', at: new Date(now).toISOString(), week: { used: 50, resets_at: reset }, five_hour: null };
test('account normalization and balancing settings survive round trip', () => {
  const value = settings.defaults(); value.accounts.push({ ...account, id: 'other', plan: 'max5', weight: undefined }); value.accounts.push(value.accounts[0]);
  const normalized = settings.normalize(value);
  assert.equal(normalized.accounts.filter((a) => a.id === 'default-claude').length, 1);
  assert.equal(normalized.accounts.find((a) => a.id === 'other').weight, 5);
  assert.deepEqual(settings.normalize(normalized), normalized);
  const old = { ...normalized }; delete old.held_back;
  assert.deepEqual(settings.normalize(old).held_back, { worker: true, reviewer: true, verifier: true, mapper: true, designer: true, researcher: true });
  assert.deepEqual(settings.normalize({ ...old, held_back: {} }).held_back, settings.defaults().held_back);
});
test('effective windows, room and forecasts', () => {
  assert.deepEqual(usage.effective({ week: { used: 90, resets_at: '2026-01-01T00:00:00Z' } }, now).week, { used: 0, resets_at: null });
  const options = { loggedIn: true, leave: 10, now };
  assert.equal(usage.hasRoom(account, reading, options), true);
  assert.equal(usage.hasRoom({ ...account, paused: true }, reading, options), false);
  assert.equal(usage.hasRoom(account, reading, { ...options, loggedIn: false }), false);
  assert.equal(usage.hasRoom(account, { ...reading, limited_until: reset }, options), false);
  assert.equal(usage.hasRoom(account, { ...reading, week: { used: 90, resets_at: reset } }, options), false);
  const f = usage.forecast([account], { a: reading }, now);
  assert.equal(f.left, 0.5); assert.equal(f.runs_out_at, null); assert.equal(f.pace, 0); assert.equal(f.amber, false);
  assert.equal(usage.forecast([account], { a: { ...reading, week: { used: 90, resets_at: reset } } }, now).amber, false);
  assert.equal(usage.forecast([{ ...account, paused: true }], { a: reading }, now).all_paused, true);
  const noReset = usage.forecast([account], { a: { ...reading, week: { used: 90, resets_at: null } } }, now);
  assert.equal(noReset.amber, false); assert.equal(usage.belowMargin(noReset, 100, now), false);
});
test('ranking and unknown transcript', () => {
  const accounts = [account, { ...account, id: 'b', paused: true }, { ...account, id: 'c' }];
  const ranked = usage.rank(accounts, { a: reading }, { hub: { reachable: true, accounts: { a: true, b: true, c: false } } }, settings.defaults(), 'hub', now);
  assert.deepEqual(ranked.map((a) => a.reason), ['next: refills soonest', 'skipped: paused', 'skipped: signed out on hub']);
  const state = { hub: { reachable: true, accounts: { a: true, b: true, c: true } } };
  const one = { ...settings.defaults(), within: 'one' };
  assert.equal(usage.rank(accounts, { a: reading }, state, one, 'hub', now, { claude: 'c' }).find((a) => a.next).id, 'c');
  assert.equal(usage.rank(accounts, { a: reading }, state, one, 'hub', now, 'b').find((a) => a.next).id, 'a');
  assert.match(transcriptItems('other', '{}', {})[0].text, /has no transcript reader/);
});
test('Ready accepts a second signed-in account and old service status', async () => {
  const value = settings.defaults(); value.accounts.push({ ...account });
  const status = { version: 'v', claude: { installed: true, logged_in: false }, codex: { installed: false }, accounts: [{ id: 'a', cli: 'claude', logged_in: true }] };
  const hub = { codeVersion: 'v', state: { settings: async () => value }, call: async () => status };
  assert.equal((await ready.check(hub, { cli: 'claude', machine: 'hub' })).ok, true);
  delete status.accounts; status.claude.logged_in = true;
  assert.equal((await ready.check(hub, { cli: 'claude', machine: 'hub' })).ok, true);
});
test('account and balancing routes and usage shape', async () => {
  const ctx = await setup();
  try {
    const add = await api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'claude', name: 'My Account', plan: 'max5' } });
    assert.equal(add.status, 201); assert.equal(add.body.weight, 5);
    for (const body of [{ provider: 'bad', name: 'a', plan: 'pro' }, { provider: 'gpt', name: '', plan: 'pro' }, { provider: 'gpt', name: 'x', plan: 'max5' }]) assert.equal((await api(ctx, '/settings/accounts', { method: 'POST', body })).status, 400);
    for (const body of [{ name: '' }, { plan: 'plus' }, { weight: 0 }, { paused: 'yes' }]) assert.equal((await api(ctx, `/settings/accounts/${add.body.id}`, { method: 'PUT', body })).status, 400);
    for (const body of [{ lead_order: [] }, { worker_order: [] }, { lead_order: ['any', 'claude'] }, { lead_order: ['gpt', 'gpt'] }, { worker_order: ['any'] }, { worker_order: ['bad'] }, { within: 'bad' }, { leave: -1 }, { notify_below: 101 }, { margin: '5' }, { save_claude_for_leads: 1 }, { held_back: { worker: true, reviewer: true, verifier: true } }, { held_back: { worker: true, reviewer: true, verifier: true, mapper: true, designer: true, extra: true } }, { held_back: { worker: true, reviewer: 'yes', verifier: true, mapper: true, designer: true } }, { held_back: [] }]) assert.equal((await api(ctx, '/settings/balancing', { method: 'PUT', body })).status, 400);
    assert.equal((await api(ctx, '/settings/balancing', { method: 'PUT', body: { save_claude_for_leads: false } })).body.detail, 'invalid save_claude_for_leads');
    const renamed = await api(ctx, '/settings/balancing', { method: 'PUT', body: { save_for_leads: false, lead_order: ['gpt', 'any'] } });
    assert.equal(renamed.status, 200); assert.equal(renamed.body.save_for_leads, false); assert.equal(renamed.body.reserved_provider, 'GPT');
    const preferences = await api(ctx, '/settings/preferences', { method: 'PUT', body: { review_families: 'gpt' } });
    assert.equal(preferences.body.review_families, 'gpt');
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { review_families: 'bad' } })).body.detail, 'review_families must be both, claude, gpt, gemini, kimi or openrouter');
    const described = (await api(ctx, '/settings')).body; assert.equal(described.review_families, 'gpt'); assert.equal(described.reserved_provider, 'GPT');
    const held = { worker: true, reviewer: false, verifier: true, mapper: true, designer: false, researcher: false };
    const saved = await api(ctx, '/settings/balancing', { method: 'PUT', body: { held_back: held } });
    assert.equal(saved.status, 200); assert.deepEqual(saved.body.held_back, held);
    const result = await api(ctx, '/usage'); assert.equal(result.status, 200); assert.equal(result.body.providers.claude.accounts.length, 2); assert.ok(result.body.providers.gpt.accounts[0].machines.hub);
  } finally { await close(ctx); }
});

test('normalization supplies defaults and all plan weights', () => {
  assert.equal(settings.normalize({ save_claude_for_leads: false }).save_for_leads, false);
  assert.equal(settings.normalize({ review_families: 'bad' }).review_families, 'both');
  const plans = [['claude', 'pro', 1], ['claude', 'max5', 5], ['claude', 'max20', 20], ['gpt', 'plus', 1], ['gpt', 'prolite', 5], ['gpt', 'pro', 10], ['gpt', 'promax', 25], ['gpt', 'unknown', 1]];
  const value = settings.defaults();
  value.accounts = plans.map(([provider, plan], i) => ({ ...account, id: `p${i}`, provider, plan, weight: undefined }));
  value.accounts.push({ ...account, id: 'explicit', weight: 42 });
  const normalized = settings.normalize(value);
  for (const [i, [, , weight]] of plans.entries()) assert.equal(normalized.accounts.find(a => a.id === `p${i}`).weight, weight);
  assert.equal(normalized.accounts.find(a => a.id === 'explicit').weight, 42);
  for (const provider of ['claude', 'gpt']) assert.equal(normalized.accounts.filter(a => a.id === `default-${provider}`).length, 1);
  const duplicate = settings.normalize({ ...normalized, accounts: [...normalized.accounts, ...normalized.accounts.filter(a => a.id.startsWith('default-'))] });
  for (const provider of ['claude', 'gpt']) assert.equal(duplicate.accounts.filter(a => a.id === `default-${provider}`).length, 1);
  for (const key of settings.BALANCING) assert.deepEqual(settings.normalize(normalized)[key], normalized[key]);
});

test('room boundaries, windows, forecast and margin', () => {
  const future = { used: 22, resets_at: reset };
  assert.deepEqual(usage.effective({ week: future }, now).week, future);
  const opts = { loggedIn: true, leave: 10, now };
  assert.equal(usage.hasRoom(account, { ...reading, limited_until: '2026-01-01T00:00:00Z' }, opts), true);
  assert.equal(usage.hasRoom(account, { ...reading, week: { used: 89.99, resets_at: reset } }, opts), true);
  assert.equal(usage.hasRoom(account, null, opts), true);
  const f = usage.forecast([account], { a: reading }, now);
  assert.equal(f.pace, 0);
  assert.equal(usage.belowMargin(f, 60, now), true);
  assert.equal(usage.belowMargin(f, 50, now), false);
  const weighted = usage.forecast([{ ...account, weight: 5 }, { ...account, id: 'b' }], { a: { ...reading, week: { used: 20, resets_at: reset } }, b: { ...reading, week: { used: 80, resets_at: reset } } }, now);
  assert.equal(weighted.used, (5 * 0.2 + 0.8) / 6);
  assert.equal(usage.forecast([{ ...account, paused: true }], { a: reading }, now).amber, false);
});

test('rank chooses by reset, weighted room, live sessions and last choice and explains skips', () => {
  const a = account, b = { ...account, id: 'b' }, c = { ...account, id: 'c' };
  const state = { hub: { reachable: true, accounts: { a: true, b: true, c: true } } };
  const later = '2026-01-09T00:00:00Z';
  const values = { a: { ...reading, week: { used: 50, resets_at: later } }, b: reading };
  const pick = (rows, reads, opts, last) => usage.rank(rows, reads, state, { ...settings.defaults(), ...opts }, 'hub', now, last).find(x => x.next)?.id;
  assert.equal(pick([a, b, c], values, {}), 'b');
  assert.equal(pick([a, { ...b, weight: 5 }], values, { within: 'spread' }), 'b');
  assert.equal(pick([{ ...a, live_sessions: 2 }, { ...b, live_sessions: 1 }], values, { within: 'spread' }), 'b');
  assert.equal(pick([a, b], values, { within: 'one' }, 'a'), 'a');
  assert.equal(pick([{ ...a, paused: true }, b], values, { within: 'one' }, 'a'), 'b');
  const denied = usage.rank([{ ...a, paused: true }, b, c, { ...a, id: 'd' }], { c: { ...reading, limited_until: reset }, d: { ...reading, week: { used: 90, resets_at: reset } } }, { hub: { accounts: { a: true, b: false, c: true, d: true } } }, settings.defaults(), 'hub', now);
  assert.equal(denied[0].reason, 'skipped: paused');
  assert.equal(denied[1].reason, 'skipped: signed out on hub');
  assert.equal(denied[2].reason, `skipped: limit until ${new Date(reset).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`);
  assert.equal(denied[3].reason, 'skipped: under the 10% left for you');
});

test('record serializes readings and chosen accounts', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { State } = require('../app/state.js');
  const dir = await makeTemp('usage-test-');
  const hub = { state: new State(dir) };
  await usage.record(hub, reading);
  await usage.record(hub, { ...reading, at: '2025-01-01T00:00:00Z', week: null });
  assert.deepEqual((await usage.readings(hub)).a, reading);
  const newer = { ...reading, at: '2027-01-01T00:00:00Z' };
  await Promise.all([usage.record(hub, newer), usage.recordChosen(hub, 'claude', 'a'), usage.recordChosen(hub, 'gpt', 'b')]);
  assert.deepEqual((await usage.readings(hub)).a, newer);
  assert.deepEqual(await usage.lastChosen(hub), { claude: 'a', gpt: 'b' });
});

test('Ready rejects paused accounts and preserves old Codex preflight', async () => {
  const value = settings.defaults(); value.accounts[0].paused = true;
  const status = { version: 'v', claude: { installed: true, logged_in: true }, codex: { installed: false }, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }] };
  let preflight = false;
  const hub = { codeVersion: 'v', state: { settings: async () => value }, call: async (_m, path) => { if (path === '/v1/preflight') { preflight = true; throw Error('failed'); } return status; } };
  const result = await ready.check(hub, { cli: 'claude', machine: 'hub' });
  assert.equal(result.ok, false); assert.match(result.missing[0], /Claude/);
  delete status.accounts; status.claude.installed = false; status.codex.installed = true;
  const old = await ready.check(hub, { cli: 'codex', machine: 'hub' });
  assert.equal(preflight, true); assert.match(old.missing[0], /Codex preflight failed/);
});

test('account route assigns unique slugs and resets weight on plan change', async () => {
  const ctx = await setup();
  try {
    const add = () => api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'claude', name: 'Same Name', plan: 'max5' } });
    const first = await add(), second = await add();
    assert.equal(first.body.id, 'same-name'); assert.equal(second.body.id, 'same-name-2');
    const update = await api(ctx, `/settings/accounts/${first.body.id}`, { method: 'PUT', body: { plan: 'max20' } });
    assert.equal(update.body.weight, 20);
    assert.equal((await api(ctx, '/settings/accounts/absent', { method: 'PUT', body: { name: 'x' } })).status, 404);
  } finally { await close(ctx); }
});

test('usage endpoints expose machine state, sessions and alert weeks', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup();
  try {
    ctx.machine.status.accounts = [{ id: 'default-claude', cli: 'claude', logged_in: true }];
    const machinesPath = path.join(ctx.state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(machinesPath));
    machines.offline = { name: 'offline', address: '127.0.0.1', port: 1, secret: 'test' };
    await fs.writeFile(machinesPath, JSON.stringify(machines));
    await fs.mkdir(path.join(ctx.state, 'threads'), { recursive: true });
    await fs.writeFile(path.join(ctx.state, 'threads', 'usage-test.json'), JSON.stringify({ id: 'usage-test', sessions: [{ live: true, account: 'default-claude' }, { live: false, account: 'default-claude' }, { live: true, account: 'default-gpt' }] }));
    const future = new Date(Date.now() + 48 * 3600000).toISOString();
    const data = { readings: { 'default-claude': { account: 'default-claude', at: new Date().toISOString(), week: { used: 90, resets_at: future }, five_hour: null } }, seen: {} };
    await fs.writeFile(path.join(ctx.state, 'usage.json'), JSON.stringify(data));
    const result = await api(ctx, '/usage');
    assert.equal(result.status, 200);
    const provider = result.body.providers.claude, row = provider.accounts[0];
    for (const key of ['label', 'left', 'amber', 'runs_out_at', 'first_refill', 'below_notify', 'all_paused', 'accounts']) assert.ok(Object.hasOwn(provider, key), key);
    for (const key of ['id', 'name', 'plan', 'weight', 'paused', 'machines', 'reading', 'next', 'reason', 'live_sessions']) assert.ok(Object.hasOwn(row, key), key);
    assert.equal(row.machines.hub, 'signed_in'); assert.equal(row.machines.offline, 'unknown'); assert.equal(row.live_sessions, 1);
    assert.equal((await api(ctx, '/usage/alert')).body.dot, true);
    assert.equal((await api(ctx, '/usage/seen', { method: 'POST', body: {} })).status, 200);
    assert.equal((await api(ctx, '/usage/alert')).body.dot, false);
    const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'usage.json')));
    saved.readings['default-claude'].week.resets_at = new Date(Date.now() + 72 * 3600000).toISOString();
    await fs.writeFile(path.join(ctx.state, 'usage.json'), JSON.stringify(saved));
    assert.equal((await api(ctx, '/usage/alert')).body.dot, false);
  } finally { await close(ctx); }
});

test('sign-in proxies forward the account, machine path and payload', async () => {
  const http = require('node:http'), fs = require('node:fs/promises'), path = require('node:path');
  const calls = [];
  const service = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    calls.push({ path: req.url, method: req.method, body: raw ? JSON.parse(raw) : {} });
    res.writeHead(req.method === 'POST' && req.url === '/v1/logins' ? 201 : 200, { 'content-type': 'application/json' }); res.end('{}');
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  const ctx = await setup();
  try {
    const machinesPath = path.join(ctx.state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(machinesPath));
    machines.test = { name: 'test', address: '127.0.0.1', port: service.address().port, secret: 'test' };
    await fs.writeFile(machinesPath, JSON.stringify(machines));
    const added = await api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'gpt', name: 'Second', plan: 'pro' } });
    assert.equal((await api(ctx, '/accounts/default-claude/signin', { method: 'POST', body: { machine: 'test' } })).status, 201);
    assert.deepEqual(calls.at(-1).body, { account: 'default-claude', cli: 'claude', dir: null });
    assert.equal((await api(ctx, '/accounts/second/signin', { method: 'POST', body: { machine: 'test' } })).status, 201);
    assert.equal(added.body.id, 'second');
    assert.deepEqual(calls.at(-1).body, { account: 'second', cli: 'codex', dir: '~/.wheelchair/accounts/second' });
    for (const [suffix, method, body] of [['', 'GET'], ['/code', 'POST', { code: '123' }], ['/pane', 'GET'], ['/keys', 'POST', { keys: 'Enter' }]]) {
      assert.equal((await api(ctx, `/accounts/second/signin/test${suffix}`, { method, body })).status, 200);
      assert.equal(calls.at(-1).path, `/v1/logins/second${suffix}`);
      assert.equal(calls.at(-1).method, method);
      if (body) assert.deepEqual(calls.at(-1).body, body);
    }
    assert.equal((await api(ctx, '/accounts/absent/signin', { method: 'POST', body: { machine: 'test' } })).status, 404);
    assert.equal((await api(ctx, '/accounts/second/signin', { method: 'POST', body: { machine: 'absent' } })).status, 404);
  } finally { await close(ctx); await new Promise(resolve => service.close(resolve)); }
});

test('removing an account leaves its live session intact and removes it from settings and usage', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup();
  try {
    const added = await api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'gpt', name: 'Remove me', plan: 'pro' } });
    await fs.mkdir(path.join(ctx.state, 'threads'), { recursive: true });
    await fs.writeFile(path.join(ctx.state, 'threads', 'remove-test.json'), JSON.stringify({ id: 'remove-test', sessions: [{ name: 'live', live: true, account: added.body.id }] }));
    assert.equal((await api(ctx, `/settings/accounts/${added.body.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await api(ctx, '/settings')).body.accounts.some(a => a.id === added.body.id), false);
    assert.equal((await api(ctx, '/usage')).body.providers.gpt.accounts.some(a => a.id === added.body.id), false);
    assert.equal(JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', 'remove-test.json'))).sessions[0].live, true);
  } finally { await close(ctx); }
});

test('newer ordinary readings preserve a future limit until it expires', async () => {
  const { Hub } = require('../app/hub.js');
  const { event } = require('./helpers/app.js');
  const ctx = await setup();
  try {
    const thread = (await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/usage-limit' } })).body;
    const lead = thread.sessions[0], limit = new Date(Date.now() + 3600000).toISOString();
    await event(ctx, thread.id, lead.name, 'limit-hit', { limited_until: limit });
    const hub = new Hub({ stateDir: ctx.state });
    const previous = (await usage.readings(hub))[lead.account];
    await usage.record(hub, { account: lead.account, at: new Date(Date.parse(previous.at) + 1000).toISOString(), five_hour: null, week: null });
    const stored = (await usage.readings(hub))[lead.account];
    assert.equal(stored.limited_until, limit);
    assert.equal(usage.hasRoom(account, stored, { loggedIn: true }), false);
    assert.equal(usage.hasRoom(account, stored, { loggedIn: true, now: Date.parse(limit) + 1 }), true);
    const later = new Date(Date.parse(limit) + 3600000).toISOString();
    await usage.record(hub, { ...stored, at: new Date(Date.parse(stored.at) + 1000).toISOString(), limited_until: later });
    assert.equal((await usage.readings(hub))[lead.account].limited_until, later);
  } finally { await close(ctx); }
});

test('removed account ids are retired and do not inherit usage or sessions', async () => {
  const { Hub } = require('../app/hub.js');
  const ctx = await setup();
  try {
    const add = () => api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'gpt', name: 'Personal', plan: 'pro' } });
    const first = (await add()).body;
    const hub = new Hub({ stateDir: ctx.state });
    await usage.record(hub, { account: first.id, at: new Date().toISOString() });
    const thread = (await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/retired-account' } })).body;
    const stored = await hub.thread(thread.id); stored.sessions[0].account = first.id; await hub.save(stored);
    assert.equal((await api(ctx, `/settings/accounts/${first.id}`, { method: 'DELETE' })).status, 200);
    const second = (await add()).body;
    assert.notEqual(second.id, first.id); assert.equal(second.id, 'personal-2');
    assert.ok((await settings.load(hub)).retired_accounts.includes(first.id));
    const summary = (await api(ctx, '/usage')).body.providers.gpt.accounts.find(a => a.id === second.id);
    assert.equal(summary.reading, null); assert.equal(summary.live_sessions, 0);
  } finally { await close(ctx); }
});

test('alerts are acknowledged per provider and local ISO week', async () => {
  const { Hub } = require('../app/hub.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('alert-week-') });
  await hub.state.init();
  await settings.update(hub, s => { s.accounts.push({ ...account, id: 'b' }); });
  const monday = new Date(2026, 0, 5, 12).getTime();
  const nextWeek = new Date(2026, 0, 12, 12).getTime();
  await usage.record(hub, { account: 'default-claude', at: new Date(monday).toISOString(), week: { used: 99, resets_at: null } });
  await usage.record(hub, { account: 'b', at: new Date(monday).toISOString(), week: { used: 99, resets_at: null } });
  assert.equal((await usage.summary(hub, false, monday)).providers.claude.first_refill, null);
  assert.equal((await usage.alert(hub, monday)).dot, true);
  await usage.seen(hub, monday);
  assert.equal((await usage.alert(hub, monday)).dot, false);
  await usage.record(hub, { account: 'default-claude', at: new Date(monday + 1000).toISOString(), week: { used: 99, resets_at: new Date(nextWeek + 86400000).toISOString() } });
  await usage.record(hub, { account: 'b', at: new Date(monday + 1000).toISOString(), week: { used: 99, resets_at: new Date(nextWeek + 172800000).toISOString() } });
  await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; });
  assert.equal((await usage.alert(hub, monday)).dot, false);
  assert.equal((await usage.alert(hub, nextWeek)).dot, true);
});

test('legacy reserve value is carried over from the saved settings file', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { Hub } = require('../app/hub.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('legacy-reserve-') });
  await hub.state.init();
  await fs.writeFile(path.join(hub.state.dir, 'settings.json'), JSON.stringify({ save_claude_for_leads: false }));
  assert.equal((await settings.load(hub)).save_for_leads, false);
});
test('a default account can be removed, stays removed, and can be added back', async () => {
  const ctx = await setup();
  try {
    assert.equal((await api(ctx, '/settings/accounts/default-claude/restore', { method: 'POST' })).status, 400);
    assert.equal((await api(ctx, '/settings/accounts/default-claude', { method: 'DELETE' })).status, 200);
    assert.equal((await api(ctx, '/settings/accounts/default-gemini', { method: 'DELETE' })).status, 200);
    let saved = (await api(ctx, '/settings')).body;
    assert.equal(saved.accounts.some((a) => a.id === 'default-claude' || a.id === 'default-gemini'), false);
    assert.ok(saved.retired_accounts === undefined || saved.retired_accounts.includes('default-claude'));
    assert.equal((await api(ctx, '/settings/accounts', { method: 'POST', body: { provider: 'gemini', name: 'x', plan: 'pro' } })).status, 400);
    assert.equal((await api(ctx, '/settings/accounts/default-nope/restore', { method: 'POST' })).status, 404);
    const back = await api(ctx, '/settings/accounts/default-claude/restore', { method: 'POST' });
    assert.equal(back.status, 201); assert.equal(back.body.name, 'default');
    assert.equal((await api(ctx, '/settings/accounts/default-gemini/restore', { method: 'POST' })).status, 201);
    saved = (await api(ctx, '/settings')).body;
    assert.ok(saved.accounts.some((a) => a.id === 'default-claude'));
    assert.ok(saved.accounts.some((a) => a.id === 'default-gemini'));
  } finally { await close(ctx); }
});

// Exercise polling against the scripted machine service, with a separate hub over the same state.
async function pollSetup() {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  const hub = new Hub({ stateDir: c.state });
  await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-gpt').paused = true; });
  return { c, hub };
}
function usageCalls(c) { return c.machine.calls.filter(call => call.path === '/v1/usage'); }
function gate() { let release, entered; const waiting = new Promise(r => { release = r; }); const called = new Promise(r => { entered = r; }); return { release, called, respond: async input => { entered(); await waiting; return { reading: { account: input.account, week: { used: 20, resets_at: null } } }; } }; }

test('idle poll probes eligible accounts in order and records the selected machine', async () => {
  const { c, hub } = await pollSetup();
  try {
    await settings.update(hub, s => { s.accounts.push({ ...account, id: 'signed-out' }, { ...account, id: 'live', paused: true }, { ...account, id: 'paused', paused: true }); });
    c.machine.status.agy = { installed: true, logged_in: true };
    c.machine.status.pi = { installed: true, logged_in: true };
    c.machine.status.accounts.push({ id: 'live', cli: 'claude', logged_in: true }, { id: 'paused', cli: 'claude', logged_in: true }, { id: 'default-gemini', cli: 'agy', logged_in: true }, { id: 'default-openrouter', cli: 'pi', logged_in: true });
    await hub.save({ id: 'poll-live', sessions: [{ live: true, account: 'live' }] });
    await hub.pollIdle();
    assert.deepEqual(usageCalls(c).map(x => x.body), [
      { account: 'default-claude', cli: 'claude', dir: null },
      { account: 'default-gemini', cli: 'agy', dir: null },
    ]);
    assert.equal((await usage.readings(hub))['default-claude'].machine, 'hub');
    assert.equal((await usage.readings(hub))['default-gemini'].machine, 'hub');
  } finally { await close(c); }
});

test('idle poll stores default and named Kimi account readings', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { c, hub } = await pollSetup();
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; s.accounts.push({ ...account, id: 'other-kimi', provider: 'kimi', plan: 'unknown' }); });
    c.machine.status.kimi = { installed: true, logged_in: true };
    c.machine.status.accounts.push({ id: 'default-kimi', cli: 'kimi', logged_in: true }, { id: 'other-kimi', cli: 'kimi', logged_in: true });
    await hub.pollIdle();
    assert.deepEqual(usageCalls(c).map(x => x.body), [
      { account: 'default-kimi', cli: 'kimi', dir: null },
      { account: 'other-kimi', cli: 'kimi', dir: '~/.wheelchair/accounts/other-kimi' },
    ]);
    const saved = JSON.parse(await fs.readFile(path.join(c.state, 'usage.json'))).readings;
    assert.equal(saved['default-kimi'].machine, 'hub');
    assert.equal(saved['other-kimi'].machine, 'hub');
  } finally { await close(c); }
});

test('idle poll stores a Claude reading while its session is live', async () => {
  const { c, hub } = await pollSetup();
  c.machine.usageReply = { reading: { account: 'default-claude', five_hour: { used: 34, resets_at: null }, week: { used: 30, resets_at: null } } };
  try {
    await hub.save({ id: 'claude-live', sessions: [{ live: true, account: 'default-claude' }] });
    await hub.pollIdle();
    const saved = (await usage.readings(hub))['default-claude'];
    assert.equal(saved.five_hour.used, 34); assert.equal(saved.week.used, 30);
  } finally { await close(c); }
});

test('idle poll stores a Kimi reading while its session is live', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; });
    c.machine.status.kimi = { installed: true, logged_in: true };
    c.machine.status.accounts.push({ id: 'default-kimi', cli: 'kimi', logged_in: true });
    await hub.save({ id: 'kimi-live', sessions: [{ live: true, account: 'default-kimi' }] });
    const poll = hub.pollIdle(); await g.called; g.release(); await poll;
    assert.equal(usageCalls(c)[0].body.cli, 'kimi');
    assert.equal((await usage.readings(hub))['default-kimi'].week.used, 20);
  } finally { g.release(); await close(c); }
});

test('idle poll stores an Antigravity reading while its session is live', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; });
    c.machine.status.agy = { installed: true, logged_in: true };
    c.machine.status.accounts.push({ id: 'default-gemini', cli: 'agy', logged_in: true });
    await hub.save({ id: 'agy-live', sessions: [{ live: true, account: 'default-gemini' }] });
    const poll = hub.pollIdle(); await g.called; g.release(); await poll;
    assert.equal(usageCalls(c)[0].body.cli, 'agy');
    assert.equal((await usage.readings(hub))['default-gemini'].week.used, 20);
  } finally { g.release(); await close(c); }
});

test('idle poll tries another machine when a Kimi probe fails', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { startMachine } = require('./helpers/app-machine.js');
  const { c, hub } = await pollSetup(); const second = await startMachine();
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; });
    for (const machine of [c.machine, second]) {
      machine.status.kimi = { installed: true, logged_in: true };
      machine.status.accounts.push({ id: 'default-kimi', cli: 'kimi', logged_in: true });
    }
    c.machine.usageReply = { status: 502 };
    second.usageReply = { reading: { account: 'default-kimi', week: { used: 42, resets_at: null } } };
    const machinesPath = path.join(c.state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(machinesPath));
    machines.second = { name: 'second', address: '127.0.0.1', port: second.port, secret: second.secret };
    await fs.writeFile(machinesPath, JSON.stringify(machines));
    await hub.pollIdle();
    assert.equal(usageCalls(c).length, 1);
    assert.equal(second.calls.filter(call => call.path === '/v1/usage').length, 1);
    const saved = (await usage.readings(hub))['default-kimi'];
    assert.equal(saved.week.used, 42); assert.equal(saved.machine, 'second');
  } finally { await second.stop(); await close(c); }
});

test('idle poll drops a reading when the account becomes live', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try { await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-claude').paused = true; s.accounts.find(a => a.id === 'default-gpt').paused = false; }); const poll = hub.pollIdle(); await g.called; await hub.save({ id: 'during', sessions: [{ live: true, account: 'default-gpt' }] }); g.release(); await poll; assert.equal((await usage.readings(hub))['default-gpt'], undefined); } finally { g.release(); await close(c); }
});

test('ordinary Codex recovery sees a live probe without replacing current usage', async () => {
  const { c, hub } = await pollSetup();
  const id = 'default-gpt';
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === id).paused = false; });
    await hub.save({ id: 'live-gpt', sessions: [{ live: true, account: id, provider: 'gpt', recovery: { source: id } }] });
    const current = {
      account: id, at: new Date(Date.now() - 600_000).toISOString(), quota_bucket: 'ordinary',
      five_hour: { used: 100, resets_at: new Date(Date.now() - 1000).toISOString() }, ordinary_allowed: false,
      week: { used: 27, resets_at: null },
    };
    await usage.record(hub, current);
    c.machine.usageReply = input => ({ reading: input.account === id ? {
      account: id, quota_bucket: 'ordinary', ordinary_allowed: true, five_hour: { used: 4, resets_at: null },
      week: { used: 30, resets_at: null },
    } : { account: input.account, week: { used: 20, resets_at: null } } });
    await hub.pollIdle();
    assert.equal(usageCalls(c).filter(call => call.body.account === id).length, 1);
    assert.deepEqual((await usage.readings(hub))[id], current);
    assert.equal((await usage.placementReadings(hub))[id].week.used, 27);
    assert.equal((await usage.probeState(hub)).latestWeeklyProbeAt[id], undefined);
    assert.equal((await usage.recoveryReading(hub, id)).ordinary_allowed, true);
    assert.equal((await usage.recoveryReading(hub, id)).five_hour.used, 4);
    assert.equal((await usage.recoveryReading(hub, id)).week.used, 30);
    await hub.pollIdle();
    assert.equal(usageCalls(c).filter(call => call.body.account === id).length, 1);
  } finally { await close(c); }
});

test('protected placement requires fresh ordinary evidence after a cap or permission denial', async () => {
  const { State } = require('../app/state.js');
  const hub = { state: new State(await makeTemp('ordinary-recovery-')) };
  const source = { id: 'source', provider: 'gpt' };
  const alternate = { id: 'alternate', provider: 'gpt' };
  const iso = minutes => new Date(now + minutes * 60_000).toISOString();
  const room = { used: 5, resets_at: iso(90) };
  const ordinary = (account, minutes, fields) => ({
    account, at: iso(minutes), quota_bucket: 'ordinary', five_hour: room, ...fields,
  });
  const placement = () => usage.recoveryPlacement(hub, [source, alternate], { source: source.id, since: iso(-20), now });
  const ids = async () => (await placement()).accounts.map(a => a.id);
  await usage.record(hub, { account: alternate.id, at: iso(-21), limited_until: iso(-1) });
  await usage.recordRecoveryLimit(hub, { account: source.id, at: iso(-20), limited_until: iso(-1) });
  assert.deepEqual(await ids(), []);
  assert.equal(await usage.recoveryReading(hub, alternate.id), null);

  await usage.recordProbe(hub, ordinary(source.id, -19, { ordinary_allowed: null }));
  await usage.recordProbe(hub, ordinary(alternate.id, -19, { quota_bucket: 'reserve', ordinary_allowed: true }));
  assert.deepEqual(await ids(), []);
  assert.equal((await usage.placementReadings(hub))[alternate.id].limited_until, iso(-1));
  await usage.recordProbe(hub, ordinary(alternate.id, -18, {}));
  await usage.record(hub, ordinary(source.id, -17, { ordinary_allowed: false, week: { used: 100, resets_at: iso(80) } }));
  await usage.recordProbe(hub, ordinary(source.id, -16, {}));
  assert.deepEqual(await ids(), [alternate.id]);
  await usage.recordProbe(hub, ordinary(source.id, -15, { ordinary_allowed: null }));
  assert.deepEqual(await ids(), [alternate.id]);
  await usage.recordProbe(hub, ordinary(source.id, -14, { ordinary_allowed: true }));
  assert.deepEqual(await ids(), [source.id, alternate.id]);
  assert.equal((await placement()).readings[source.id].week.used, 100);
  assert.equal(usage.hasRoom(source, (await placement()).readings[source.id], { loggedIn: true, now }), false);
  await usage.recordProbe(hub, ordinary(source.id, -13, { ordinary_allowed: true, week: room }));
  assert.equal(usage.hasRoom(source, (await placement()).readings[source.id], { loggedIn: true, now }), true);
  await usage.recordProbe(hub, ordinary(source.id, -12, { quota_bucket: 'reserve', ordinary_allowed: null }));
  assert.deepEqual(await ids(), [alternate.id]);
  assert.equal((await usage.recoveryReading(hub, source.id)).quota_bucket, 'ordinary');
  assert.equal((await usage.recoveryReading(hub, source.id)).week.used, 5);
  await usage.recordProbe(hub, ordinary(source.id, -11, { ordinary_allowed: true, five_hour: null }));
  assert.deepEqual(await ids(), [source.id, alternate.id]);
});

test('an alternate held for its own downgrade needs fresh ordinary recovery evidence', async () => {
  const { State } = require('../app/state.js');
  const hub = { state: new State(await makeTemp('alternate-recovery-')) };
  const alternate = { id: 'alternate', provider: 'gpt' };
  const at = minutes => new Date(now + minutes * 60_000).toISOString();
  const room = { used: 8, resets_at: at(60) };
  const readings = [
    { account: alternate.id, at: at(-30), quota_bucket: 'ordinary', ordinary_allowed: true, five_hour: room },
    { account: alternate.id, at: at(-5), quota_bucket: 'ordinary', ordinary_allowed: true, five_hour: room },
  ];
  const eligible = async time => (await usage.recoveryPlacement(hub, [alternate], { source: 'other-lead', since: at(-10), now: time })).accounts;

  await usage.record(hub, readings[0]);
  await usage.recordRecoveryLimit(hub, { account: alternate.id, at: at(-20), limited_until: at(10), quota_bucket: 'ordinary' });
  assert.deepEqual(await eligible(now), []);
  assert.deepEqual(await eligible(now + 11 * 60_000), []);
  await usage.recordProbe(hub, readings[1], { recoveryOnly: true });
  assert.deepEqual(await eligible(now), [alternate]);
});

test('idle poll keeps stored usage on failure and throttles retries', async () => {
  const { c, hub } = await pollSetup();
  try { const old = { account: 'default-claude', at: new Date(Date.now() - 600000).toISOString(), week: { used: 80, resets_at: null } }; await usage.record(hub, old); c.machine.usageReply = { status: 502 }; await hub.pollIdle(); await hub.pollIdle(); assert.deepEqual((await usage.readings(hub))['default-claude'], old); assert.equal(usageCalls(c).length, 1); } finally { await close(c); }
});

test('overlapping idle polls share one run', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try { const first = hub.pollIdle(); await g.called; const second = hub.pollIdle(); assert.equal(first, second); g.release(); await Promise.all([first, second]); assert.equal(usageCalls(c).length, 1); } finally { g.release(); await close(c); }
});

test('idle poll skips readings less than nine minutes old', async () => {
  const { c, hub } = await pollSetup();
  try { const at = new Date().toISOString(); await usage.record(hub, { account: 'default-claude', at }); await usage.recordProbe(hub, { account: 'default-claude', at, week: { used: 1, resets_at: null } }); await hub.pollIdle(); assert.equal(usageCalls(c).length, 0); } finally { await close(c); }
});

test('idle poll rechecks later accounts before probing', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try { await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-gpt').paused = false; }); const poll = hub.pollIdle(); await g.called; await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-gpt').paused = true; }); g.release(); await poll; assert.deepEqual(usageCalls(c).map(x => x.body.account), ['default-claude']); } finally { g.release(); await close(c); }
});

test('a newer live reading survives an idle probe after the session ends', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try { const poll = hub.pollIdle(); await g.called; const fresh = { account: 'default-claude', at: new Date(Date.now() + 1000).toISOString(), week: { used: 77, resets_at: null } }; await usage.record(hub, fresh); g.release(); await poll; assert.deepEqual((await usage.readings(hub))['default-claude'], fresh); } finally { g.release(); await close(c); }
});

test('idle poll drops a removed account result', async () => {
  const { c, hub } = await pollSetup(); const g = gate(); c.machine.usageReply = g.respond;
  try { const poll = hub.pollIdle(); await g.called; await api(c, '/settings/accounts/default-claude', { method: 'DELETE' }); g.release(); await poll; assert.equal((await usage.readings(hub))['default-claude'], undefined); } finally { g.release(); await close(c); }
});

test('idle poll promotes a waiting start when usage frees room', async () => {
  const { machinePost } = require('./helpers/app.js');
  const { c, hub } = await pollSetup();
  try {
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'default-gpt').paused = false; });
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/poll-waiting', cli: 'claude' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'poll-sub' })).body.session;
    const reset = new Date(Date.now() + 3600000).toISOString();
    await usage.record(hub, { account: 'default-gpt', at: new Date(Date.now() - 600000).toISOString(), week: { used: 100, resets_at: reset } });
    const waiting = (await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'poll-wait', brief: 'work' })).body.session;
    assert.equal(waiting.status, 'waiting');
    c.machine.usageReply = { reading: { account: 'default-gpt', week: { used: 0, resets_at: reset } } };
    await hub.pollIdle();
    assert.equal((await hub.thread(made.id)).sessions.find(s => s.name === waiting.name).status, 'ready');
  } finally { await close(c); }
});

test('a reported GPT plan sets the account plan and weight unless the weight was typed in', async () => {
  const { State } = require('../app/state.js');
  const hub = { state: new State(await makeTemp('usage-plan-')) };
  const gptReading = (plan_type) => ({ account: 'default-gpt', at: new Date().toISOString(), week: { used: 10, resets_at: reset }, five_hour: null, plan_type });
  const gpt = async () => (await settings.load(hub)).accounts.find((a) => a.id === 'default-gpt');
  await usage.record(hub, gptReading('prolite'));
  assert.deepEqual([(await gpt()).plan, (await gpt()).weight], ['prolite', 5]);
  await usage.record(hub, gptReading('promax'));
  assert.deepEqual([(await gpt()).plan, (await gpt()).weight], ['promax', 25]);
  await usage.record(hub, { ...gptReading('prolite'), at: '2020-01-01T00:00:00Z' });
  assert.equal((await gpt()).plan, 'promax');
  await usage.record(hub, gptReading('constructor'));
  await usage.record(hub, gptReading('enterprise'));
  assert.equal((await gpt()).plan, 'promax');
  await settings.update(hub, (v) => { v.accounts.find((a) => a.id === 'default-gpt').weight = 3; });
  await usage.record(hub, gptReading('plus'));
  assert.deepEqual([(await gpt()).plan, (await gpt()).weight], ['promax', 3]);
  assert.deepEqual(settings.reportedPlan({ provider: 'gpt', plan: 'pro', weight: 6 }, 'pro'), { plan: 'pro', weight: 10 });
  assert.equal(settings.reportedPlan({ provider: 'claude', plan: 'pro', weight: 1 }, 'max'), null);
});

test('machineAccounts caches validated observations separately from scheduler booleans', async () => {
  const { State } = require('../app/state.js');
  const dir = await makeTemp('usage-obs-');
  const statuses = {
    primary: {
      claude: { installed: true, logged_in: false, tool_observation: 'ready' },
      codex: { installed: true, logged_in: true, tool_observation: 'outdated' },
      agy: { installed: false, logged_in: false, tool_observation: 'missing' },
      kimi: { installed: true, logged_in: false, tool_observation: 'pending' },
      pi: { installed: true, logged_in: false, tool_observation: 42 },
      accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', provider: 'claude', logged_in: true, login_observation: 'signed_in' },
        { id: 'dup', cli: 'claude', logged_in: false, login_observation: 'signed_out' },
        { id: 'dup', cli: 'claude', logged_in: true, login_observation: 'signed_in' },
        { id: 'bad-cli', cli: 'bogus', logged_in: false, login_observation: 'signed_out' },
      ],
      account_inventory: { complete: true, slots: ['work-claude'] },
    },
    legacy: {
      claude: { installed: true, logged_in: false },
      codex: { installed: true, logged_in: true },
    },
  };
  const hub = {
    state: new State(dir),
    machines: async () => ({ primary: { name: 'primary' }, legacy: { name: 'legacy' }, down: { name: 'down' } }),
    call: async (name) => {
      if (name === 'down') throw new Error('offline');
      return statuses[name];
    },
  };
  const result = await usage.machineAccounts(hub);
  assert.equal(result.primary.accounts['default-claude'], false);
  assert.equal(result.primary.accounts['default-gpt'], true);
  assert.deepEqual(result.primary.loginObservations['default-claude'], { state: 'signed_out', cli: 'claude', provider: 'claude' });
  assert.equal(result.primary.loginObservations['default-gpt'], undefined);
  assert.equal(result.primary.loginObservations.dup, undefined);
  assert.equal(result.primary.loginObservations['bad-cli'], undefined);
  assert.equal(result.primary.toolObservations.claude, 'ready');
  assert.equal(result.primary.toolObservations.codex, 'outdated');
  assert.equal(result.primary.toolObservations.agy, 'missing');
  assert.equal(result.primary.toolObservations.kimi, 'unknown');
  assert.equal(result.primary.toolObservations.pi, 'unknown');
  assert.deepEqual(result.primary.accountInventory, { complete: true, slots: ['work-claude'] });

  assert.equal(result.legacy.accounts['default-gpt'], true);
  assert.deepEqual(result.legacy.loginObservations, {});
  assert.equal(result.legacy.toolObservations.claude, 'unknown');
  assert.deepEqual(result.legacy.accountInventory, { complete: false, slots: [] });

  assert.equal(result.down.reachable, false);
  assert.deepEqual(result.down.loginObservations, {});
  assert.deepEqual(result.down.toolObservations, {});
  assert.deepEqual(result.down.accountInventory, { complete: false, slots: [] });

  statuses.primary.account_inventory.slots = ['invalid slot'];
  usage.clearCache(hub);
  assert.deepEqual((await usage.machineAccounts(hub)).primary.accountInventory, { complete: false, slots: [] });
});

// Forecast fixtures use hub timestamps and the same persisted shape as real probes.
test('weekly probe store preserves ordering, independent holds, and real history bounds', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-store-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  const probe = (h, used, resets_at = reset, extra = {}) => ({ account: 'a', at: iso(h), week: { used, resets_at }, ...extra });
  await usage.record(hub, { ...reading, at: iso(-3) }, { receivedAt: iso(-3) });
  const launch = (await usage.readings(hub)).a;
  await usage.record(hub, { account: 'a', at: iso(-2), five_hour: { used: 12, resets_at: reset } }, { receivedAt: iso(-2) });
  assert.equal(await usage.recordProbe(hub, probe(-1, 55, reset, { limited_until: iso(8) }), { publishCurrent: true, snapshotAtLaunch: launch }), true);
  assert.equal((await usage.readings(hub)).a.five_hour.used, 12);
  assert.equal((await usage.placementReadings(hub)).a.week.used, 55);
  await usage.recordProbe(hub, probe(-0.5, 56, reset, { limited_until: iso(4) }));
  assert.equal((await usage.placementReadings(hub)).a.limited_until, iso(4));
  await usage.recordProbe(hub, probe(-0.75, 99, reset, { limited_until: iso(10) }));
  assert.equal((await usage.placementReadings(hub)).a.week.used, 56);
  assert.equal((await usage.probeState(hub)).latestWeeklyProbeAt.a, iso(-0.5));
  await usage.recordProbe(hub, probe(0, 57, null));
  assert.equal((await usage.placementReadings(hub)).a.week.resets_at, null);
  await usage.recordProbe(hub, probe(1, 58));
  let data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.deepEqual(data.weekly_history.a.runs.map(r => r.used), [55, 56, 58]);
  await usage.recordProbe(hub, probe(2, 58));
  await usage.recordProbe(hub, probe(3, 59));
  data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs.at(-2).last_at, iso(2));
  await usage.recordProbe(hub, probe(4, 60, new Date(Date.parse(reset) + 1000).toISOString()));
  data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs.length, 1); // any reset change, even one second
  await usage.recordProbe(hub, probe(5, 20));
  data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs.length, 1); // reset and decrease start a series
});

test('weekly choice uses hub receipt, tie preference, legacy migration and expiry before fallback', async () => {
  const { State } = require('../app/state.js'); const dir = await makeTemp('weekly-choice-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  await usage.record(hub, { ...reading, at: iso(-4), week: { used: 10, resets_at: null } }, { receivedAt: iso(-4) });
  await usage.recordProbe(hub, { account: 'a', at: iso(-2), week: { used: 92, resets_at: reset } });
  await usage.record(hub, { ...reading, at: iso(-1), week: { used: 40, resets_at: null } }, { receivedAt: iso(-2) });
  assert.equal((await usage.placementReadings(hub)).a.week.used, 40); // current wins equal time
  await usage.record(hub, { ...reading, at: iso(0), week: { used: 80, resets_at: null } }, { receivedAt: iso(-3) });
  assert.equal((await usage.placementReadings(hub)).a.week.used, 40); // delayed queue receipt
  await usage.recordProbe(hub, { account: 'a', at: iso(1), week: { used: 90, resets_at: iso(2) } });
  const selected = (await usage.placementReadings(hub)).a;
  assert.deepEqual(usage.effective(selected, now + 3 * 3600000).week, { used: 0, resets_at: null });
  await usage.record(hub, { ...reading, at: iso(2), week: { used: 99, resets_at: null } }, { receivedAt: iso(2), limitOnly: true });
  assert.equal((await usage.placementReadings(hub)).a.week.used, 90);
  assert.equal((await usage.placementReadings(hub)).missing, undefined);
});

test('forecast uses sustained bounded probe increases and ages without moving on flat or five-hour updates', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-forecast-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  async function seed(runs, opts = {}) {
    const data = { readings: {}, weekly_probes: {}, weekly_history: {} };
    for (const [id, points] of Object.entries(runs)) {
      data.weekly_probes[id] = { at: iso(points.at(-1)[0]), week: { used: points.at(-1)[1], resets_at: reset } };
      data.weekly_history[id] = { resets_at: reset, runs: points.map(([h, used]) => ({ used, first_at: iso(h), last_at: iso(h) })) };
    }
    Object.assign(data, opts); await fs.writeFile(path.join(dir, 'usage.json'), JSON.stringify(data)); usage.clearCache(hub);
    return usage.placementReadings(hub);
  }
  const sustained = [[-9, 0], [-7.5, 6], [-6, 12], [-4.5, 18], [-3, 24], [-1.5, 30], [0, 36]];
  let map = await seed({ a: sustained }); let f = usage.forecast([account], map, now);
  assert.ok(f.pace > 0); assert.ok(f.runs_out_at); const original = f.pace;
  await usage.recordProbe(hub, { account: 'a', at: iso(1), week: { used: 36, resets_at: reset } });
  await usage.record(hub, { account: 'a', at: iso(2), five_hour: { used: 1, resets_at: reset } }, { receivedAt: iso(2) });
  map = await usage.placementReadings(hub); assert.equal(usage.forecast([account], map, now).pace, original);
  assert.equal(map.a.week.used, 36);
  assert.equal(usage.forecast([account], map, now + 4 * 3600000).pace, 0);
  assert.equal(usage.forecast([account], { a: reading }, now).pace, 0);
  for (const burst of [30, 50]) {
    map = await seed({ a: [[-9, 0], [-8, burst], [-2, burst], [-1, burst + 1], [0, burst + 2]] });
    assert.equal(usage.forecast([account], map, now).pace, 0);
  }
  const b = { ...account, id: 'b' };
  map = await seed({ a: [[-9, 0], [-7.5, 12], [-6, 24], [-4.5, 36]], b: [[-4.5, 0], [-3, 12], [-1.5, 24], [0, 36]] });
  assert.ok(usage.forecast([account, b], map, now).pace > 0);
  map = await seed({ a: [[-9, 0], [-8, 50]], b: [[-2, 0], [-1, 1], [0, 2]] });
  assert.equal(usage.forecast([account, b], map, now).pace, 0);
});

test('probe history retains 512 runs and trims a day without inventing bounds', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-bounds-'); const hub = { state: new State(dir) };
  const iso = ms => new Date(ms).toISOString();
  const runs = Array.from({ length: 512 }, (_, i) => ({ used: i / 10, first_at: iso(now - 23 * 3600000 + i * 60000), last_at: iso(now - 23 * 3600000 + i * 60000) }));
  runs[0].first_at = iso(now - 25 * 3600000);
  await fs.writeFile(path.join(dir, 'usage.json'), JSON.stringify({ weekly_history: { a: { resets_at: reset, runs } }, weekly_probes: { a: { at: runs.at(-1).last_at, week: { used: 51.1, resets_at: reset } } } }));
  await usage.recordProbe(hub, { account: 'a', at: iso(now), week: { used: 51.1, resets_at: reset } });
  let data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs[0].first_at, iso(now - 25 * 3600000));
  await usage.recordProbe(hub, { account: 'a', at: iso(now + 60000), week: { used: 51.2, resets_at: reset } });
  data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs.length, 512);
  assert.equal(data.weekly_history.a.runs[0].used, 0.1);
  await usage.recordProbe(hub, { account: 'a', at: iso(now + 25 * 3600000), week: { used: 51.2, resets_at: null } });
  data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a.runs.length, 0);
});

test('forecast cap gates, shared boundaries, late spikes and refill rollover', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-cap-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  async function evaluate(points, extra = {}) {
    const runs = points.map(([h, used, last = h]) => ({ used, first_at: iso(h), last_at: iso(last) }));
    const data = { readings: {}, weekly_probes: { a: { at: iso(points.at(-1)[2] ?? points.at(-1)[0]), week: { used: points.at(-1)[1], resets_at: reset } } }, weekly_history: { a: { resets_at: reset, runs } }, ...extra };
    await fs.writeFile(path.join(dir, 'usage.json'), JSON.stringify(data)); usage.clearCache(hub);
    return usage.forecast([account], await usage.placementReadings(hub), now);
  }
  // The cap ranges are [-7,-4] and [-4,-1], with an older qualifying increase.
  const points = [[-9, 0], [-8, 4, -5], [-4, 6, -2], [-1, 8]];
  const exact = await evaluate(points);
  assert.ok(Math.abs(exact.pace - 0.02 / 3) < 1e-12);
  assert.equal((await evaluate([[-9, 0], [-8, 4, -5], [-4, 5.999, -2], [-1, 7.999]])).pace, 0);
  // A late spike is capped by the earlier range; a crossing interval cannot enter it.
  assert.ok(Math.abs((await evaluate([[-9, 0], [-8, 4, -5], [-4, 6, -2], [-1, 56]])).pace - 0.02 / 3) < 1e-12);
  assert.equal((await evaluate([[-9, 0], [-8, 4, -5], [-3.5, 6, -2], [-1, 8]])).pace, 0);
  // A shared boundary alone does not supply the required 30-minute separation.
  assert.equal((await evaluate([[-11, 0], [-10, 4, -5], [-4, 6], [-1, 8]])).pace, 0);
  // Shared endpoints are included when other intervals provide the required separation.
  const adjacent = [[-10, 0], [-9, 4, -7], [-6, 6], [-4, 8], [-3, 10], [-2, 12], [-1, 14]];
  assert.ok((await evaluate(adjacent)).pace > 0);
  // A newer conflicting live window supersedes the older probe series even after expiry.
  const old = { at: iso(-0.5), week: { used: 99, resets_at: iso(-0.25) } };
  assert.equal((await evaluate(points, { current_weekly: { a: old } })).pace, 0);
  const olderExpired = { at: iso(-10), week: { used: 99, resets_at: iso(-9) } };
  const rollover = await evaluate(points, { current_weekly: { a: olderExpired } });
  assert.ok(rollover.pace > 0);
  assert.equal(rollover.first_refill, reset);
  assert.equal((await evaluate(points, { current_weekly: { a: { ...old, week: { used: 99, resets_at: iso(10) } } } })).pace, 0);
});

test('reset-less probes retain non-decreasing evidence and clear it on decrease', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-resetless-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  for (const [h, used] of [[-9, 0], [-8, 4], [-5, 4], [-4, 6], [-2, 6], [-1, 8]]) {
    await usage.recordProbe(hub, { account: 'a', at: iso(h), week: { used, resets_at: reset } });
  }
  const rate = () => usage.placementReadings(hub).then(m => usage.forecast([account], m, now).pace);
  const before = await rate(); assert.ok(before > 0);
  await usage.recordProbe(hub, { account: 'a', at: iso(-0.5), week: { used: 8, resets_at: null } });
  assert.equal(await rate(), before);
  await usage.recordProbe(hub, { account: 'a', at: iso(-0.25), week: { used: 7, resets_at: null } });
  assert.equal(await rate(), 0);
  const data = JSON.parse(await fs.readFile(path.join(dir, 'usage.json')));
  assert.equal(data.weekly_history.a, undefined);
});


test('an expired changed probe reset ends the old forecast series', async () => {
  const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-expired-reset-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  const b = { ...account, id: 'b' };
  for (const [h, used] of [[-9, 0], [-8, 8], [-5, 8], [-4, 14], [-2, 14], [-1, 20]]) {
    await usage.recordProbe(hub, { account: 'a', at: iso(h), week: { used, resets_at: reset } });
  }
  await usage.recordProbe(hub, { account: 'b', at: iso(-1), week: { used: 90, resets_at: iso(80) } });
  let map = await usage.placementReadings(hub);
  let f = usage.forecast([account, b], map, now);
  assert.ok(f.pace > 0);
  assert.equal(usage.belowMargin(f, 20, now), true);
  await usage.recordProbe(hub, { account: 'a', at: iso(-0.25), week: { used: 20, resets_at: iso(-0.5) } });
  map = await usage.placementReadings(hub);
  assert.deepEqual(map.a.week, { used: 20, resets_at: iso(-0.5) });
  assert.deepEqual(usage.effective(map.a, now).week, { used: 0, resets_at: null });
  f = usage.forecast([account, b], map, now);
  assert.equal(f.pace, 0);
  assert.equal(f.first_refill, iso(80));
  assert.equal(usage.belowMargin(f, 20, now), false);
});


test('live window expiry does not revive superseded probe evidence', async () => {
  const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-live-expiry-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  const b = { ...account, id: 'b' };
  for (const [h, used] of [[-9, 0], [-8, 8], [-5, 8], [-4, 14], [-2, 14], [-1, 20]]) {
    await usage.recordProbe(hub, { account: 'a', at: iso(h), week: { used, resets_at: iso(100) } });
  }
  await usage.record(hub, { account: 'a', at: iso(-0.75), week: { used: 48, resets_at: iso(0.5) } }, { receivedAt: iso(-0.75) });
  await usage.recordProbe(hub, { account: 'a', at: iso(-0.5), week: { used: 48, resets_at: null } });
  await usage.recordProbe(hub, { account: 'b', at: iso(-0.5), week: { used: 76, resets_at: iso(80) } });
  const map = await usage.placementReadings(hub);
  for (const time of [now, now + 3600000]) {
    const f = usage.forecast([account, b], map, time);
    assert.equal(f.left, 0.38); assert.equal(f.first_refill, iso(80));
    assert.equal(f.pace, 0); assert.equal(f.amber, false);
    assert.equal(usage.belowMargin(f, 25, time), false);
  }
});

test('timed probes after refill and live windows expired at receipt retain forecast evidence', async () => {
  const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-live-received-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  const addSeries = async () => {
    for (const [h, used] of [[-9, 0], [-8, 8], [-5, 8], [-4, 14], [-2, 14], [-1, 20]]) {
      await usage.recordProbe(hub, { account: 'a', at: iso(h), week: { used, resets_at: iso(100) } });
    }
  };
  await usage.record(hub, { account: 'a', at: iso(-11), week: { used: 99, resets_at: iso(-10) } }, { receivedAt: iso(-11) });
  await addSeries();
  let map = await usage.placementReadings(hub);
  assert.ok(usage.forecast([account], map, now).pace > 0);
  await usage.record(hub, { account: 'a', at: iso(-0.5), week: { used: 99, resets_at: iso(-0.75) } }, { receivedAt: iso(-0.5) });
  map = await usage.placementReadings(hub);
  assert.ok(usage.forecast([account], map, now).pace > 0);
});

test('expired and aged increases retain timing ceilings until newer eligible evidence', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { State } = require('../app/state.js');
  const dir = await makeTemp('weekly-timing-ceiling-'); const hub = { state: new State(dir) };
  const iso = h => new Date(now + h * 3600000).toISOString();
  const b = { ...account, id: 'b' };
  async function seed(aPoints, aReset, bPoints) {
    const history = (points, end) => ({ resets_at: iso(end), runs: points.map(([h, used]) => ({ used, first_at: iso(h), last_at: iso(h) })) });
    const data = { weekly_history: { a: history(aPoints, aReset), b: history(bPoints, 80) },
      weekly_probes: { a: { at: iso(aPoints.at(-1)[0]), week: { used: 48, resets_at: null } }, b: { at: iso(bPoints.at(-1)[0]), week: { used: 76, resets_at: iso(80) } } } };
    await fs.writeFile(path.join(dir, 'usage.json'), JSON.stringify(data)); usage.clearCache(hub);
    return usage.placementReadings(hub);
  }
  const older = [[-10, 52], [-9, 60], [-7, 60], [-5.5, 68], [-2.5, 68], [-1.5, 76]];
  for (const [points, end] of [[[[-0.75, 20], [-0.25, 48]], 0.5], [[[-23.5, 20], [-0.25, 48]], 100]]) {
    const map = await seed(points, end, older);
    for (const time of [now, now + 3600000]) {
      const f = usage.forecast([account, b], map, time);
      assert.equal(f.left, 0.38); assert.equal(f.first_refill, iso(80));
      assert.equal(f.pace, 0); assert.equal(f.amber, false); assert.equal(usage.belowMargin(f, 25, time), false);
    }
  }
  const supported = [[-10, 40], [-9, 44], [-7, 44], [-6.5, 52], [-6, 52], [-5, 60], [-3, 60], [-2, 76]];
  let map = await seed([[-0.75, 20], [-0.25, 48]], 0.5, supported);
  const limited = usage.forecast([account, b], map, now + 3600000).pace;
  assert.ok(Math.abs(limited - 8 / (100 * 2 * 3)) < 1e-12);
  await usage.recordProbe(hub, { account: 'b', at: iso(0), week: { used: 76, resets_at: iso(80) } });
  await usage.recordProbe(hub, { account: 'b', at: iso(1), week: { used: 92, resets_at: iso(80) } });
  map = await usage.placementReadings(hub);
  assert.ok(usage.forecast([account, b], map, now + 3600000).pace > limited);
});

test('third-party observations are generation and machine scoped, with independent missing-window blockers', async () => {
  const { State } = require('../app/state.js');
  const hub = { state: new State(await makeTemp('agy-split-')) };
  const stamp = (ms) => new Date(now + ms).toISOString();
  const pool = (five_hour, week) => ({ state: 'present', ...(five_hour ? { five_hour } : {}), ...(week ? { week } : {}) });
  const w = (used) => ({ used, resets_at: null });
  const probe = (machine, generation, ms, third) => usage.recordSplitProbe(hub, { account: 'default-gemini', machine, generation, at: stamp(ms), pools: { 'third-party': third } });
  const check = (machine, generation, ms = 0) => usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine, sign_in_generation: generation, now: now + ms });
  await probe('one', 'old', -2000, pool(w(100), w(10)));
  assert.equal((await check('one', 'old')).eligible, false);
  await probe('one', 'old', -1000, pool(null, w(10)));
  assert.equal((await check('one', 'old')).eligible, false);
  assert.equal((await check('one', 'new')).eligible, false);
  assert.equal((await check('two', 'old')).eligible, false);
  await probe('one', 'new', 0, pool(w(10), w(10)));
  assert.equal((await check('one', 'new')).eligible, true);
  assert.equal((await check('one', 'new', 19 * 60000)).eligible, false);
  await probe('one', 'new', 1000, { state: 'absent' });
  assert.equal((await check('one', 'new', 1000)).eligible, false);
});

test('Check Once Built #1: a split probe begun before sign-out and sign-in cannot authorize that generation', async () => {
  const { State } = require('../app/state.js');
  const { pollIdle } = require('../app/usage-poll.js');
  const state = new State(await makeTemp('agy-race-'));
  state.resolveMachine = async (machines) => machines.hub;
  let generation = 'before';
  let signedIn = true;
  let release;
  let launched;
  let calls = 0;
  const started = new Promise((resolve) => { launched = resolve; });
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' } }),
    allThreads: async () => [],
    call: async (_machine, route) => {
      if (route === '/v1/status') return { split_quotas: 1, sign_in_generation: generation, agy: { installed: true, logged_in: signedIn } };
      if (route === '/v1/usage') {
        if (++calls === 1) {
          launched();
          return new Promise((resolve) => { release = resolve; });
        }
        return {
          split_quotas: 1,
          sign_in_generation: generation,
          pools: {
            gemini: { state: 'present', week: { used: 1, resets_at: null } },
            'third-party': { state: 'present', five_hour: { used: 1, resets_at: null }, week: { used: 1, resets_at: null } },
          },
        };
      }
      throw Error(route);
    },
  };
  const polling = pollIdle(hub);
  await started;
  generation = 'signed-out';
  signedIn = false;
  await usage.machineAccounts(hub, { fresh: true });
  generation = 'after';
  signedIn = true;
  release({
    split_quotas: 1,
    sign_in_generation: 'before',
    pools: {
      gemini: { state: 'present', week: { used: 1, resets_at: null } },
      'third-party': { state: 'present', five_hour: { used: 1, resets_at: null }, week: { used: 1, resets_at: null } },
    },
  });
  await polling;
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'after' })).eligible, false);
  await pollIdle(hub);
  assert.equal(calls, 2);
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'after' })).eligible, true);
});

test('split probes retain good siblings, failed timestamps and order independent holds', async () => {
  const { State } = require('../app/state.js');
  const { pollIdle } = require('../app/usage-poll.js');
  const state = new State(await makeTemp('agy-order-'));
  state.resolveMachine = async (machines, name) => machines[name];
  const iso = (ms) => new Date(now + ms).toISOString();
  let failProbe = false;
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' } }),
    allThreads: async () => [],
    call: async (_machine, route) => {
      if (route === '/v1/status') return { split_quotas: 1, sign_in_generation: 'g', agy: { installed: true, logged_in: true } };
      if (route === '/v1/usage') {
        if (failProbe) throw new Error('probe failed');
        return {
          split_quotas: 1,
          sign_in_generation: 'g',
          pools: {
            gemini: { state: 'present', week: { used: 40, resets_at: iso(86400000) } },
            'third-party': { state: 'present', five_hour: { used: 20, resets_at: null }, week: { used: 20, resets_at: iso(86400000) } },
          },
        };
      }
      throw Error(route);
    },
  };
  const pool = (used, poolState = 'present') => ({ state: poolState, week: { used, resets_at: null } });
  const submit = (ms, third, gemini) => usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g', at: iso(ms), pools: { gemini, 'third-party': third } }, { publishCurrent: true });
  await submit(-3000, pool(20), pool(40));
  await usage.recordPoolLimit(hub, { account: 'default-gemini', machine: 'hub', quota_pool: 'third-party', sign_in_generation: 'g', at: iso(-1000), limited_until: iso(60000) });
  await submit(-2000, pool(10), { state: 'invalid' });
  const held = await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g', now });
  assert.equal(held.eligible, false);
  assert.equal((await usage.readings(hub))['default-gemini'].week.used, 40);
  await submit(0, pool(10), { state: 'invalid' });
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g', now })).eligible, true);
  assert.equal((await usage.readings(hub))['default-gemini'].at, iso(-3000));
  assert.equal((await usage.readings(hub))['default-gemini'].week.used, 40);
  // Invalid third-party sibling keeps earlier third-party reading timestamp while suspending eligibility.
  await submit(1000, { state: 'invalid' }, pool(45));
  assert.equal((await usage.readings(hub))['default-gemini'].week.used, 45);
  assert.equal((await usage.probeState(hub)).agyThirdParty[JSON.stringify(['default-gemini', 'hub'])].at, iso(0));
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g', now })).eligible, false);
  // Failed probe preserves earlier timestamps on both pools.
  await submit(2000, pool(15), pool(46));
  failProbe = true;
  hub.usageRefresh = new Set(['default-gemini']);
  await pollIdle(hub);
  assert.equal((await usage.readings(hub))['default-gemini'].at, iso(2000));
  assert.equal((await usage.probeState(hub)).agyThirdParty[JSON.stringify(['default-gemini', 'hub'])].at, iso(2000));
  assert.equal(await usage.recordPoolLimit(hub, { account: 'default-gemini', machine: 'hub', quota_pool: 'third-party', sign_in_generation: 'old', at: iso(3000), limited_until: iso(60000) }), false);
});

test('legacy generic holds migrate using bound session machine, aside evidence, and measured Gemini blockers', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { State } = require('../app/state.js');
  const iso = (ms) => new Date(now + ms).toISOString();
  async function fixture(threads, { measured = false, probeLimit = false, weekUsed = 20, generation = 'g', readingExtra = {} } = {}) {
    const dir = await makeTemp('agy-migrate-');
    const hub = {
      state: new State(dir),
      allThreads: async () => threads,
      machines: async () => ({
        hub: { name: 'hub', address: '127.0.0.1', port: 1 },
        remote: { name: 'remote-node', address: '127.0.0.2', port: 2 },
      }),
      call: async (m) => ({
        split_quotas: 1,
        sign_in_generation: m === 'remote' ? 'g-remote' : generation,
        agy: { installed: true, logged_in: true },
      }),
    };
    hub.state.resolveMachine = async (machines, target) => machines[target] || Object.values(machines).find((m) => m.name === target) || null;
    const original = {
      account: 'default-gemini',
      at: iso(-1000),
      limited_until: iso(60000),
      week: { used: measured ? 100 : weekUsed, resets_at: measured ? iso(60000) : iso(120000) },
      ...readingExtra,
    };
    const payload = {
      readings: { 'default-gemini': original },
      weekly_history: { 'default-gemini': { resets_at: iso(120000), runs: [{ used: weekUsed, first_at: iso(-1000), last_at: iso(-1000) }] } },
      ...(probeLimit ? { probe_limits: { 'default-gemini': { at: iso(-1000), limited_until: iso(60000) } } } : {}),
    };
    await fs.writeFile(path.join(dir, 'usage.json'), JSON.stringify(payload));
    const result = await usage.placementReadings(hub);
    return { hub, result, data: JSON.parse(await fs.readFile(path.join(dir, 'usage.json'))) };
  }
  const source = { account: 'default-gemini', model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g', limited_until: iso(60000), limit_observed_at: iso(-2000) };
  // Session's own machine overrides thread.machine and resolves canonically ('remote-node' -> 'remote').
  const ownMachine = await fixture([{ machine: 'hub', sessions: [{ ...source, machine: 'remote-node', sign_in_generation: 'g-remote' }] }]);
  assert.equal(ownMachine.result['default-gemini'].limited_until, undefined);
  assert.equal(ownMachine.result['default-gemini'].week.used, 20);
  assert.equal(ownMachine.data.weekly_history['default-gemini'].runs.length, 1);
  const migratedRemote = ownMachine.data.agy_third_party[JSON.stringify(['default-gemini', 'remote'])];
  assert.equal(migratedRemote.holds.generic.limited_until, iso(60000));
  assert.equal(migratedRemote.holds.generic.at, iso(-2000));
  assert.equal(ownMachine.data.agy_third_party[JSON.stringify(['default-gemini', 'hub'])], undefined);
  // Retained aside evidence can prove a third-party hold.
  const asideProven = await fixture([{
    machine: 'hub',
    sessions: [],
    asides: [{ account: 'default-gemini', model: 'gpt-5', quota_pool: 'third-party', sign_in_generation: 'g', limited_until: iso(60000), limit_observed_at: iso(-2000) }],
  }]);
  assert.equal(asideProven.result['default-gemini'].limited_until, undefined);
  assert.equal(asideProven.data.agy_third_party[JSON.stringify(['default-gemini', 'hub'])].holds.generic.limited_until, iso(60000));
  const asidePreviousTurn = await fixture([{
    machine: 'hub',
    asides: [{ account: 'default-gemini', turn: { model: 'gpt-5', quota_pool: 'third-party', sign_in_generation: 'g' },
      history: [{ model: 'gpt-5', limited_until: iso(60000), at: iso(-2000) }] }],
  }]);
  assert.equal(asidePreviousTurn.data.agy_third_party, undefined);
  assert.equal(asidePreviousTurn.hub.usageRefresh.has('default-gemini'), true);
  // Disagreeing aside vs session evidence is treated as ambiguous and requests refresh.
  const asideAmbiguous = await fixture([{
    machine: 'hub',
    sessions: [source],
    asides: [{ account: 'default-gemini', model: 'gemini-pro', quota_pool: 'gemini', limited_until: iso(60000), limit_observed_at: iso(-2000) }],
  }]);
  assert.equal(asideAmbiguous.result['default-gemini'].limited_until, undefined);
  assert.equal(asideAmbiguous.data.agy_legacy_holds.length, 1);
  assert.equal(asideAmbiguous.data.agy_third_party, undefined);
  assert.equal(asideAmbiguous.hub.usageRefresh.has('default-gemini'), true);
  // Independent measured Gemini blockers (window reset match and probe_limits) survive under Gemini.
  const measured = await fixture([{ machine: 'hub', sessions: [source] }], { measured: true });
  assert.equal(measured.result['default-gemini'].limited_until, iso(60000));
  assert.equal(measured.data.agy_third_party[JSON.stringify(['default-gemini', 'hub'])].holds.generic.limited_until, iso(60000));
  const probeDerived = await fixture([{ machine: 'hub', sessions: [source] }], { probeLimit: true });
  assert.equal(probeDerived.result['default-gemini'].limited_until, iso(60000));
  // Proven Gemini generic hold stays under Gemini.
  const geminiProven = await fixture([{ machine: 'hub', sessions: [{ ...source, model: 'gemini-3.8-flash', quota_pool: 'gemini' }] }]);
  assert.equal(geminiProven.result['default-gemini'].limited_until, iso(60000));
  // Newer observation (> reading.at) cannot prove source, and unproven generation cannot bind to current third-party.
  const newer = await fixture([{ machine: 'hub', sessions: [{ ...source, limit_observed_at: iso(0) }] }]);
  assert.equal(newer.data.agy_third_party, undefined);
  const wrongGen = await fixture([{ machine: 'hub', sessions: [{ ...source, sign_in_generation: 'old' }] }]);
  assert.equal(wrongGen.result['default-gemini'].limited_until, undefined);
  assert.equal(wrongGen.data.agy_third_party, undefined);
  assert.equal(wrongGen.hub.usageRefresh.has('default-gemini'), true);
  assert.equal(usage.hasRoom({ ...account, provider: 'gemini' }, { limited_until: iso(60000) }, { loggedIn: true, now: now + 60001 }), true);
});

test('third-party blockers have a null ETA when any exhausted window lacks a reset', async () => {
  const { State } = require('../app/state.js');
  const hub = { state: new State(await makeTemp('agy-eta-')) };
  const future = new Date(now + 3600000).toISOString();
  const probe = (ms, third) => usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g', at: new Date(now + ms).toISOString(), pools: { 'third-party': third } });
  const check = (ms) => usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g', now: now + ms });
  await probe(0, { state: 'present', five_hour: { used: 100, resets_at: null }, week: { used: 100, resets_at: future } });
  assert.equal((await check(0)).blocked_until, null);
  await probe(1000, { state: 'present', week: { used: 2, resets_at: future } });
  assert.equal((await check(1000)).blocked_until, null);
  await probe(2000, { state: 'present', five_hour: { used: 2, resets_at: null } });
  assert.equal((await check(2000)).eligible, true);
  await probe(3000, { state: 'invalid' });
  assert.equal((await check(3000)).eligible, false);
});

test('one split poll publishes both pools while legacy machines leave third party inactive', async () => {
  const { State } = require('../app/state.js');
  const { pollIdle } = require('../app/usage-poll.js');
  const state = new State(await makeTemp('agy-poll-'));
  state.resolveMachine = async (machines, name) => machines[name];
  const calls = [];
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } }),
    allThreads: async () => [],
    call: async (machine, route, _method, body) => {
      if (route === '/v1/status') return machine === 'remote' ? { split_quotas: 1, sign_in_generation: 'g', agy: { installed: true, logged_in: true } } : { agy: { installed: true, logged_in: true } };
      if (route === '/v1/usage') {
        calls.push({ machine, body });
        return machine === 'remote'
          ? { split_quotas: 1, sign_in_generation: 'g', pools: { gemini: { state: 'present', week: { used: 15, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 20, resets_at: null } } } }
          : { reading: { account: 'default-gemini', week: { used: 90, resets_at: null } } };
      }
      throw Error(route);
    },
  };
  await pollIdle(hub);
  assert.deepEqual(calls.map((c) => [c.machine, c.body.split_quotas]), [['hub', undefined], ['remote', 1]]);
  assert.equal((await usage.readings(hub))['default-gemini'].week.used, 90);
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'remote', sign_in_generation: 'g' })).eligible, true);
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g' })).eligible, false);
  calls.length = 0;
  const conflict = await usage.recordPoolEvent(hub, {
    account: 'default-gemini', machine: 'remote', quota_pool: 'third-party',
    actual_model: 'gemini-3.8-flash', sign_in_generation: 'g', at: new Date().toISOString(),
  });
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.recorded, false);
  await pollIdle(hub);
  assert.deepEqual(calls.map(call => call.machine), ['remote']);
  assert.equal((await usage.readings(hub))['default-gemini'].week.used, 90);
});

test('old and unproven admissions cannot hold a new generation with a partial probe', async () => {
  const { State } = require('../app/state.js');
  const state = new State(await makeTemp('agy-old-hold-'));
  let generation = 'old';
  const hub = { state, machines: async () => ({ hub: { name: 'hub' } }), call: async () => ({ split_quotas: 1, sign_in_generation: generation, agy: { installed: true, logged_in: true } }) };
  const at = (ms) => new Date(now + ms).toISOString();
  const record = (gen, ms, pool) => usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: gen, at: at(ms), pools: { 'third-party': pool } });
  const hold = (gen, ms) => usage.recordPoolLimit(hub, { account: 'default-gemini', machine: 'hub', quota_pool: 'third-party', sign_in_generation: gen, at: at(ms), limited_until: at(60000) });
  await record('old', -3000, { state: 'present', five_hour: { used: 100, resets_at: null } });
  assert.equal(await hold('old', -2000), true);
  generation = 'new';
  await record('new', -1000, { state: 'present', week: { used: 10, resets_at: null } });
  assert.equal(await hold('old', 0), false);
  assert.equal(await hold(undefined, 0), false);
  assert.equal((await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'new', now })).eligible, true);
});

test('third-party weekly forecast is scoped to its machine and current generation', async () => {
  const { State } = require('../app/state.js');
  const state = new State(await makeTemp('agy-forecast-'));
  state.resolveMachine = async (machines, name) => machines[name];
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } }),
    allThreads: async () => [],
    call: async (machine) => ({
      split_quotas: 1,
      sign_in_generation: machine === 'remote' ? 'g-remote' : 'g',
      agy: { installed: true, logged_in: true },
    }),
  };
  const clock = Date.now();
  const resetAt = new Date(clock + 86400000).toISOString();
  // Previous generation data on hub must not carry into current generation forecast.
  for (const [hours, used] of [[-12, 0], [-11, 40], [-7, 40], [-6.5, 80]]) {
    await usage.recordSplitProbe(hub, {
      account: 'default-gemini',
      machine: 'hub',
      generation: 'old',
      at: new Date(clock + hours * 3600000).toISOString(),
      pools: { 'third-party': { state: 'present', week: { used, resets_at: resetAt } } },
    });
  }
  for (const [hours, used] of [[-6, 10], [-5.9, 20], [-0.5, 20], [0, 30]]) {
    await usage.recordSplitProbe(hub, {
      account: 'default-gemini',
      machine: 'hub',
      generation: 'g',
      at: new Date(clock + hours * 3600000).toISOString(),
      pools: { 'third-party': { state: 'present', week: { used, resets_at: resetAt } } },
    });
  }
  // Second machine has its own isolated reading/forecast and does not combine capacity with hub.
  for (const [hours, used] of [[-6, 0], [-5.9, 50], [-0.5, 50], [0, 80]]) {
    await usage.recordSplitProbe(hub, {
      account: 'default-gemini',
      machine: 'remote',
      generation: 'g-remote',
      at: new Date(clock + hours * 3600000).toISOString(),
      pools: { 'third-party': { state: 'present', week: { used, resets_at: resetAt } } },
    });
  }
  const summary = await usage.summary(hub, true, clock);
  const thirdParty = summary.providers['gemini-third-party'];
  assert.equal(thirdParty.left, null);
  const hubRow = thirdParty.accounts.find((a) => a.machine === 'hub');
  const remoteRow = thirdParty.accounts.find((a) => a.machine === 'remote');
  assert.equal(hubRow.forecast.left, 0.7);
  assert.ok(hubRow.forecast.pace > 0);
  assert.equal(hubRow.weekly.used, 30);
  assert.ok(Math.abs(remoteRow.forecast.left - 0.2) < 1e-12);
  assert.ok(remoteRow.forecast.pace > hubRow.forecast.pace);
  assert.equal(remoteRow.weekly.used, 80);
});

test('pool helpers expose reserve eligibility, absent history retention, retry holds, and conflict withholding', async () => {
  const { State } = require('../app/state.js');
  const state = new State(await makeTemp('agy-helpers-'));
  state.resolveMachine = async (machines, name) => machines[name];
  const clock = now;
  const resetAt = new Date(clock + 2 * 3600000).toISOString();
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' } }),
    allThreads: async () => [],
    call: async () => ({ split_quotas: 1, sign_in_generation: 'g', agy: { installed: true, logged_in: true } }),
  };
  const probeAt = (ms, pools) => usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g', at: new Date(clock + ms).toISOString(), pools }, { publishCurrent: true });
  await probeAt(-6 * 3600000, { gemini: { state: 'present', week: { used: 10, resets_at: resetAt } }, 'third-party': { state: 'present', week: { used: 20, resets_at: resetAt } } });
  // Absent third-party suspends eligibility and display while retaining history in the same generation.
  await probeAt(-1000, { 'third-party': { state: 'absent' } });
  const absentSummary = await usage.summary(hub, true, clock);
  const absentRow = absentSummary.providers['gemini-third-party'].accounts.find((a) => a.machine === 'hub');
  assert.equal(absentRow.state, 'absent');
  assert.equal(absentRow.reading, null);
  assert.equal(absentRow.eligible, false);
  await probeAt(0, { 'third-party': { state: 'present', week: { used: 95, resets_at: resetAt } } });
  const reserveBlocked = await usage.leadReserveEligibility(hub, { selection_key: 'gemini-third-party', machine: 'hub', sign_in_generation: 'g', role: 'worker', margin: 20, held_back: { worker: true }, now: clock });
  assert.equal(reserveBlocked.below_margin, true);
  assert.equal(reserveBlocked.held_back, true);
  assert.equal(reserveBlocked.eligible, false);
  // Generic retry hold without reset creates 1h retry_at, cleared by newer probe with room; conflicting actual_model or unknown pool leaves pools untouched.
  const window = (used) => ({ state: 'present', week: { used, resets_at: resetAt } });
  await probeAt(1000, { gemini: window(10), 'third-party': window(10) });
  const conflict = await usage.recordPoolEvent(hub, { account: 'default-gemini', machine: 'hub', quota_pool: 'third-party', actual_model: 'gemini-3.8-flash', sign_in_generation: 'g', at: new Date(clock + 2000).toISOString() });
  assert.equal(conflict.recorded, false);
  assert.equal(conflict.conflict, true);
  const unknown = await usage.recordPoolEvent(hub, { account: 'default-gemini', machine: 'hub', model: 'custom-unclassified', at: new Date(clock + 2000).toISOString() });
  assert.equal(unknown.recorded, false);
  assert.equal(unknown.refresh_requested, true);
  assert.equal(hub.agyUsageRefresh.has(JSON.stringify(['default-gemini', 'hub'])), true);
  const pools = ['gemini', 'third-party'];
  const eventAt = new Date(clock + 2000).toISOString();
  const retryAt = new Date(clock + 2000 + 3600000).toISOString();
  const place = (quota_pool, ms) => usage.poolPlacement(hub, { quota_pool, machine: 'hub', sign_in_generation: 'g', now: clock + ms });
  for (const quota_pool of pools) {
    const retryEvent = await usage.recordPoolEvent(hub, { account: 'default-gemini', machine: 'hub', quota_pool, sign_in_generation: 'g', at: eventAt });
    assert.equal(retryEvent.recorded, true, quota_pool);
    const held = await place(quota_pool, 2000);
    assert.equal(held.eligible, false, quota_pool);
    assert.equal(held.retry_at, retryAt, quota_pool);
    assert.equal(held.blocked_until, null, quota_pool);
  }
  await probeAt(2500, { gemini: window(100), 'third-party': window(100) });
  for (const quota_pool of pools) {
    const measured = await place(quota_pool, 2500);
    assert.equal(measured.eligible, false, quota_pool);
    assert.equal(measured.blocked_until, resetAt, quota_pool);
    assert.equal(measured.retry_at, retryAt, quota_pool);
  }
  await probeAt(3000, { gemini: window(12), 'third-party': window(12) });
  for (const quota_pool of pools) {
    const cleared = await place(quota_pool, 3000);
    assert.equal(cleared.eligible, true, quota_pool);
    assert.equal(cleared.retry_at, undefined, quota_pool);
  }
});

test('Gemini partial split probes show omitted windows as unknown while keeping blockers, forecast, and failed-probe preservation', async () => {
  const { State } = require('../app/state.js');
  const state = new State(await makeTemp('agy-gemini-partial-'));
  state.resolveMachine = async (machines, name) => machines[name];
  const clock = now;
  const futureReset = new Date(clock + 86400000).toISOString();
  const iso = (ms) => new Date(clock + ms).toISOString();
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } }),
    allThreads: async () => [],
    call: async () => ({ split_quotas: 1, sign_in_generation: 'g', agy: { installed: true, logged_in: true } }),
  };
  const probe = (ms, gemini, options = {}) => usage.recordSplitProbe(hub, {
    account: 'default-gemini',
    machine: options.machine || 'hub',
    generation: 'g',
    at: iso(ms),
    pools: { gemini },
  }, { publishCurrent: true, ...options });

  // The first partial probe must preserve a measured blocker saved before split rollout.
  const legacyAt = -8 * 3600000;
  await usage.record(hub, { account: 'default-gemini', machine: 'hub', at: iso(legacyAt), five_hour: { used: 100, resets_at: null } });
  await probe(legacyAt + 1000, { state: 'present', week: { used: 5, resets_at: null } });
  const upgraded = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock + legacyAt + 1000 });
  assert.equal(upgraded.eligible, false);
  assert.equal(upgraded.reading.five_hour.used, 100);
  assert.equal((await usage.readings(hub))['default-gemini'].five_hour, undefined);

  // Build sustained weekly forecast history before an exhausted resetless weekly observation.
  for (const [hours, used] of [[-6, 10], [-5.9, 20], [-0.5, 20]]) {
    await probe(hours * 3600000, { state: 'present', five_hour: { used: 10, resets_at: null }, week: { used, resets_at: futureReset } });
  }
  await probe(-2000, { state: 'present', five_hour: { used: 15, resets_at: null }, week: { used: 100, resets_at: null } });
  await usage.recordPoolLimit(hub, { account: 'default-gemini', machine: 'hub', quota_pool: 'gemini', at: iso(-1500), limited_until: iso(60000) });

  // Five-hour-only split probe: weekly display must be unknown (null) without a false reset, while weekly blocker and limit remain in force.
  await probe(0, { state: 'present', five_hour: { used: 20, resets_at: null }, week: { used: 'bad' } });
  let placement = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock });
  assert.equal(placement.eligible, false);
  assert.equal(placement.blocked_until, null);
  assert.equal(placement.reading.limited_until, iso(60000));
  let sum = await usage.summary(hub, false, clock);
  let display = sum.providers.gemini.accounts[0];
  assert.equal(display.reading.at, iso(0));
  assert.equal(display.reading.five_hour.used, 20);
  assert.equal(display.reading.week, undefined);
  assert.equal(display.weekly, null);
  assert.equal(sum.providers.gemini.left, 0);

  // Invalid Gemini probe or non-selected machine probe preserves earlier displayed data/timestamps.
  assert.equal(await probe(500, { state: 'invalid' }), false);
  assert.equal(await probe(600, { state: 'present', week: { used: 5, resets_at: futureReset } }, { machine: 'remote', geminiEnabled: false, publishCurrent: false }), false);
  display = (await usage.summary(hub, false, clock)).providers.gemini.accounts[0];
  assert.equal(display.reading.at, iso(0));
  assert.equal(display.weekly, null);
  assert.equal((await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock })).eligible, false);

  // Newer known weekly evidence restores both display and eligibility, and clears the stale limit.
  await probe(1000, { state: 'present', five_hour: { used: 20, resets_at: null }, week: { used: 15, resets_at: futureReset } });
  placement = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock + 1000 });
  assert.equal(placement.eligible, true);
  assert.equal(placement.reading.limited_until, undefined);
  display = (await usage.summary(hub, false, clock + 1000)).providers.gemini.accounts[0];
  assert.equal(display.reading.week.used, 15);
  assert.deepEqual(display.weekly, { used: 15, resets_at: futureReset });

  // Symmetric case: exhausted resetless five-hour window followed by week-only probe omits five_hour in display while keeping five-hour blocker.
  await probe(2000, { state: 'present', five_hour: { used: 100, resets_at: null }, week: { used: 15, resets_at: futureReset } });
  await probe(3000, { state: 'present', week: { used: 18, resets_at: futureReset } });
  placement = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock + 3000 });
  assert.equal(placement.eligible, false);
  assert.equal(placement.blocked_until, null);
  display = (await usage.summary(hub, false, clock + 3000)).providers.gemini.accounts[0];
  assert.equal(display.reading.five_hour, undefined);
  assert.deepEqual(display.weekly, { used: 18, resets_at: futureReset });

  // Newer known five-hour evidence restores five-hour display and eligibility.
  await probe(4000, { state: 'present', five_hour: { used: 10, resets_at: null }, week: { used: 18, resets_at: futureReset } });
  placement = await usage.poolPlacement(hub, { selection_key: 'gemini', machine: 'hub', now: clock + 4000 });
  assert.equal(placement.eligible, true);
  display = (await usage.summary(hub, false, clock + 4000)).providers.gemini.accounts[0];
  assert.equal(display.reading.five_hour.used, 10);
});

test('third-party resetless retry holds publish retry_at across stale, absent, and unusable probes while rejecting old generations and clearing expired holds', async () => {
  const { State } = require('../app/state.js');
  const state = new State(await makeTemp('agy-retry-stale-'));
  state.resolveMachine = async (machines, name) => machines[name];
  let generation = 'g';
  const hub = {
    state,
    machines: async () => ({ hub: { name: 'hub' } }),
    allThreads: async () => [],
    call: async () => ({ split_quotas: 1, sign_in_generation: generation, agy: { installed: true, logged_in: true } }),
  };
  const clock = now;
  const fixture = { account: 'default-gemini', machine: 'hub' };
  const probeAt = (ms, gen, pool) => usage.recordSplitProbe(hub, {
    ...fixture,
    generation: gen,
    at: new Date(clock + ms).toISOString(),
    pools: { 'third-party': pool },
  }, { publishCurrent: true });
  const place = (ms, gen = generation) => usage.poolPlacement(hub, {
    ...fixture,
    quota_pool: 'third-party',
    sign_in_generation: gen,
    now: clock + ms,
  });

  // 1. Stale (19-minute-old) reading with active resetless retry hold publishes retry_at, keeps stale reason and null blocked_until.
  await probeAt(-19 * 60000, 'g', { state: 'present', five_hour: { used: 25, resets_at: null } });
  const retryEvent = await usage.recordPoolEvent(hub, {
    ...fixture,
    quota_pool: 'third-party',
    sign_in_generation: 'g',
    at: new Date(clock).toISOString(),
  });
  assert.equal(retryEvent.recorded, true);
  const expectedRetry = new Date(clock + 3600000).toISOString();
  const staleOutcome = await place(0);
  assert.equal(staleOutcome.eligible, false);
  assert.equal(staleOutcome.reason, 'third-party quota is stale');
  assert.equal(staleOutcome.reading, null);
  assert.equal(staleOutcome.blocked_until, null);
  assert.equal(staleOutcome.retry_at, expectedRetry);
  const staleSummary = (await usage.summary(hub, true, clock)).providers['gemini-third-party'].accounts[0];
  assert.equal(staleSummary.state, 'stale');
  assert.equal(staleSummary.eligible, false);
  assert.equal(staleSummary.blocked_until, null);
  assert.equal(staleSummary.retry_at, expectedRetry);

  // 2. Absent and unusable (no valid windows / invalid) probes on current generation also preserve retry_at.
  await probeAt(1000, 'g', { state: 'absent' });
  const absentOutcome = await place(1000);
  assert.equal(absentOutcome.eligible, false);
  assert.equal(absentOutcome.reason, 'third-party quota absent');
  assert.equal(absentOutcome.reading, null);
  assert.equal(absentOutcome.blocked_until, null);
  assert.equal(absentOutcome.retry_at, expectedRetry);

  await probeAt(2000, 'g', { state: 'present' });
  const noWinOutcome = await place(2000);
  assert.equal(noWinOutcome.eligible, false);
  assert.equal(noWinOutcome.reason, 'third-party quota has no usable windows');
  assert.equal(noWinOutcome.reading, null);
  assert.equal(noWinOutcome.blocked_until, null);
  assert.equal(noWinOutcome.retry_at, expectedRetry);

  await probeAt(3000, 'g', { state: 'invalid' });
  const invalidOutcome = await place(3000);
  assert.equal(invalidOutcome.eligible, false);
  assert.equal(invalidOutcome.reason, 'third-party quota invalid');
  assert.equal(invalidOutcome.reading, null);
  assert.equal(invalidOutcome.blocked_until, null);
  assert.equal(invalidOutcome.retry_at, expectedRetry);

  // 3. Expired hold clears retry_at.
  const expiredOutcome = await place(3600000);
  assert.equal(expiredOutcome.eligible, false);
  assert.equal(expiredOutcome.blocked_until, null);
  assert.equal(expiredOutcome.retry_at, undefined);

  // 4. Old or unproven generation never publishes retry_at.
  generation = 'g2';
  const oldGenOutcome = await place(4000, 'g');
  assert.equal(oldGenOutcome.eligible, false);
  assert.equal(oldGenOutcome.blocked_until, null);
  assert.equal(oldGenOutcome.retry_at, undefined);
  const unprovenOutcome = await place(4000, undefined);
  assert.equal(unprovenOutcome.eligible, false);
  assert.equal(unprovenOutcome.blocked_until, null);
  assert.equal(unprovenOutcome.retry_at, undefined);

  // 5. Measured reset (non-retry hold) keeps blocked_until when fresh and does not fabricate blocked_until or retry_at when stale.
  const measuredLimit = new Date(clock + 1800000).toISOString();
  await probeAt(5000, 'g2', { state: 'present', five_hour: { used: 20, resets_at: null } });
  assert.equal(await usage.recordPoolLimit(hub, {
    ...fixture,
    quota_pool: 'third-party',
    sign_in_generation: 'g2',
    at: new Date(clock + 6000).toISOString(),
    limited_until: measuredLimit,
  }), true);
  const freshMeasured = await place(6000, 'g2');
  assert.equal(freshMeasured.eligible, false);
  assert.equal(freshMeasured.blocked_until, measuredLimit);
  assert.equal(freshMeasured.retry_at, undefined);
  const staleMeasured = await place(5000 + 19 * 60000, 'g2');
  assert.equal(staleMeasured.eligible, false);
  assert.equal(staleMeasured.reason, 'third-party quota is stale');
  assert.equal(staleMeasured.blocked_until, null);
  assert.equal(staleMeasured.retry_at, undefined);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir.js');
require('./helpers/isolate-models.js');
process.env.WHEELCHAIR_MODELS = path.join(makeTempSync('balancer-models-'), 'models');
const { sharedSetup, api, machinePost, event, waitForHubEffect } = require('./helpers/app.js');
const { setup, close } = sharedSetup();

function waitForSession(hub, threadId, name, status) {
  return waitForHubEffect(async () => {
    const target = (await hub.thread(threadId)).sessions.find(session => session.name === name);
    return target?.status === status && target;
  }, `${name} to become ${status}`);
}

test('default placement, strict and preferred constraints, and invalid flags', async () => {
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/placement' } })).body;
    assert.equal(made.provider, 'claude');
    assert.equal(made.cli, 'claude');
    assert.equal(made.sessions[0].account, 'default-claude');
    const lead = made.sessions[0].name;
    await api(c, '/settings/preferences', { method: 'PUT', body: { review_families: 'gpt' } });
    const list = await machinePost(c, '/machine/session', { calling_session: lead, action: 'list' });
    assert.equal(list.body.review_families, 'gpt'); assert.ok(Array.isArray(list.body.sessions));
    await api(c, '/settings/preferences', { method: 'PUT', body: { review_families: 'both' } });
    const sub = await machinePost(c, '/machine/session', { calling_session: lead, action: 'start', role: 'sub-lead', attempt_id: 'sub' });
    assert.equal(sub.body.session.provider, 'claude');
    const worker = await machinePost(c, '/machine/session', { calling_session: sub.body.session.name, action: 'start', role: 'worker', attempt_id: 'worker' });
    assert.equal(worker.body.session.provider, 'gpt');
    assert.deepEqual(c.machine.calls.find((x) => x.path === '/v1/sessions' && x.body.name === worker.body.session.name).body.account, { id: 'default-gpt', dir: null });
    const invalid = await machinePost(c, '/machine/session', { calling_session: lead, action: 'start', role: 'mapper', provider: 'gpt', attempt_id: 'bad' });
    assert.equal(invalid.status, 400);
    const setDesigner = await api(c, '/settings/preferences', { method: 'PUT', body: { other_agents: { designer: 'critical' } } });
    assert.equal(setDesigner.body.other_agents.designer, 'critical');
    const designer = await machinePost(c, '/machine/session', { calling_session: lead, action: 'start', role: 'designer', attempt_id: 'designer' });
    assert.equal(designer.status, 200);
    const call = c.machine.calls.find((x) => x.path === '/v1/sessions' && x.body.name === designer.body.session.name);
    assert.equal(call.body.worktree, made.worktree);
    assert.equal(call.body.branch, made.branch);
    const model = require('node:child_process').execFileSync(path.join(__dirname, '../../codex/model.sh'), [designer.body.session.provider, 'critical'], { env: { ...process.env, WHEELCHAIR_MODELS: c.models }, encoding: 'utf8' }).trim();
    assert.equal(call.body.model, model);
    const denied = await machinePost(c, '/machine/session', { calling_session: sub.body.session.name, action: 'start', role: 'designer', attempt_id: 'denied' });
    assert.equal(denied.status, 403);
    for (const flag of ['provider', 'not_provider']) {
      const refused = await machinePost(c, '/machine/session', { calling_session: lead, action: 'start', role: 'designer', [flag]: 'gpt', attempt_id: `bad-${flag}` });
      assert.equal(refused.status, 400);
    }
    assert.equal((await event(c, made.id, lead, 'ready')).status, 202);
    const failed = await event(c, made.id, lead, 'turn-failed', { error: 'broken' });
    assert.equal(failed.status, 202);
    const hub = new (require('../app/hub.js').Hub)({ stateDir: c.state });
    let current = await hub.thread(made.id);
    assert.ok(current.sessions[0]._carry_on_at);
    assert.equal(current.sessions[0]._stall, undefined);
    assert.equal(current.cards.some(card => card.kind === 'needs'), false);
    await waitForHubEffect(async () => (await hub.thread(made.id)).sent.some(entry =>
      entry.to === lead && entry.source === 'app' && entry.text.includes('Carry on from where you stopped')),
    'the carry-on to start');
    assert.equal((await event(c, made.id, lead, 'turn-ended')).status, 202);
    current = await hub.thread(made.id);
    assert.equal(current.sessions[0]._carry_on_at, undefined);
    assert.equal(current.cards.some(card => card.kind === 'needs'), false);
  } finally { await close(c); }
});

test('placement ranks accounts and respects provider policy', async (t) => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const usage = require('../app/usage.js');
  const { choose, reviewFamilies } = require('../app/balancer.js');
  const { makeDir } = require('./helpers/server.js');
  async function fixture(changes = {}, readings = {}, signed = ['default-claude', 'default-gpt', 'gpt-two']) {
    const hub = new Hub({ stateDir: await makeDir('balance-') });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.call = async () => ({ version: hub.codeVersion, claude: { installed: true }, codex: { installed: true }, agy: { installed: true }, kimi: { installed: true }, pi: { installed: true }, accounts: signed.map((id) => ({ id, cli: id.includes('gpt') ? 'codex' : id.includes('gemini') ? 'agy' : 'claude', logged_in: true })) });
    hub.allThreads = async () => [];
    await settings.update(hub, (s) => { s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'two', plan: 'unknown', weight: 1, paused: false }); Object.assign(s, changes); });
    for (const [id, reading] of Object.entries(readings)) await usage.record(hub, { account: id, at: new Date().toISOString(), ...reading });
    return hub;
  }
  const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
  const samples = { 'default-gpt': { week: { used: 60, resets_at: future(24) } }, 'gpt-two': { week: { used: 20, resets_at: future(48) } } };
  for (const [mode, expected] of [['soonest', 'default-gpt'], ['spread', 'gpt-two'], ['one', 'gpt-two']]) await t.test(mode, async () => {
    const hub = await fixture({ within: mode }, samples);
    if (mode === 'one') await usage.recordChosen(hub, 'gpt', 'gpt-two');
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker')).account.id, expected);
  });
  await t.test('a replacement prefers another account only after a native limit in this build', async () => {
    const hub = await fixture();
    const build = { run_id: 'run', approval_id: 'approved', mode: 'comparison' };
    const old = { role: 'sub-lead', local_run_id: 'run', status: 'stopped', comparison_build: build, account: 'default-claude' };
    const thread = { machine: 'hub', comparison_build: build, local_run_id: 'run', sessions: [old] };
    const pick = async (h = hub) => (await choose(h, thread, 'sub-lead')).account.id;
    assert.equal(await pick(), 'default-claude');
    old._native_build_limit = old.account;
    assert.match(await pick(), /gpt/);
    assert.equal(await pick(await fixture({}, {}, ['default-claude'])), 'default-claude');
    thread.comparison_build = { ...build, approval_id: 'new' };
    assert.equal(await pick(), 'default-claude');
  });
  await t.test('three provider placement and constraints', async () => {
    const all = ['default-claude', 'default-gpt', 'default-gemini'];
    const hub = await fixture({ save_for_leads: false, worker_order: ['gpt', 'claude', 'gemini'] }, {}, all);
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker')).provider, 'gpt');
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { not_provider: 'gpt' })).provider, 'claude');
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gemini' })).provider, 'gemini');
    await settings.update(hub, (s) => { s.review_families = 'gemini'; });
    assert.equal((await choose(hub, { machine: 'hub' }, 'reviewer')).provider, 'gemini');
    const onlyGemini = await fixture({ save_for_leads: false }, {}, ['default-gemini']);
    assert.equal((await choose(onlyGemini, { machine: 'hub' }, 'worker')).provider, 'gemini');
  });
  await t.test('leave, paused and signed out', async () => {
    const hub = await fixture({}, { 'default-gpt': { week: { used: 90, resets_at: future(24) } } }, ['default-gpt']);
    assert.ok((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).wait);
    await settings.update(hub, (s) => { s.accounts.find((a) => a.id === 'default-gpt').paused = true; });
    assert.ok((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).wait);
  });
  await t.test('save Claude and pinned leads', async () => {
    const hub = await fixture({ worker_order: ['claude', 'gpt'], lead_order: ['claude', 'any'] });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker')).provider, 'gpt');
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { not_provider: 'gpt' })).provider, 'claude');
    assert.equal((await choose(hub, { machine: 'hub', provider: 'gpt' }, 'lead')).provider, 'gpt');
    assert.equal((await choose(hub, { machine: 'hub', provider: 'gpt' }, 'sub-lead')).provider, 'claude');
  });
  await t.test('lead any and constraint fallback', async () => {
    const hub = await fixture({ lead_order: ['claude', 'any'] }, {}, ['default-gpt']);
    assert.equal((await choose(hub, { machine: 'hub' }, 'lead')).provider, 'gpt');
    assert.deepEqual((( { provider, note }) => ({ provider, note }))(await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'claude' })), { provider: 'gpt', note: 'Could not use claude; using gpt.' });
    assert.ok((await choose(hub, { machine: 'hub' }, 'worker', 'top', { not_provider: 'gpt' })).wait);
    for (const role of ['reviewer', 'verifier']) {
      const selection = await choose(hub, { machine: 'hub' }, role, 'top', { provider: 'claude' });
      assert.equal(selection.provider, 'gpt'); assert.match(selection.note, /claude.*gpt/);
      const excluded = await choose(hub, { machine: 'hub' }, role, 'top', { not_provider: 'gpt' });
      assert.equal(excluded.provider, 'gpt'); assert.match(excluded.note, /gpt/);
    }
    for (const role of ['lead', 'sub-lead', 'mapper', 'designer', 'researcher']) for (const flag of ['provider', 'not_provider']) await assert.rejects(choose(hub, { machine: 'hub' }, role, 'top', { [flag]: 'gpt' }), { status: 400 });
    await assert.rejects(choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt', not_provider: 'claude' }), { status: 400 });
  });
  await t.test('lead reserve follows signed-in lead order and margin', async () => {
    const { reservedProvider } = require('../app/balancer.js');
    const ordered = await fixture({ lead_order: ['gpt', 'any'], worker_order: ['gpt', 'claude'] });
    assert.equal((await choose(ordered, { machine: 'hub' }, 'worker')).provider, 'claude');
    const hub = await fixture({ lead_order: ['gpt', 'any'], worker_order: ['gpt', 'claude'], margin: 50 }, { 'default-gpt': { week: { used: 70, resets_at: future(24) } }, 'gpt-two': { week: { used: 70, resets_at: future(24) } } });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker')).provider, 'claude');
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).provider, 'claude');
    const value = await settings.load(hub);
    assert.equal(reservedProvider(value, { hub: { accounts: { 'default-claude': true } } }, 'hub'), 'claude');
    assert.equal(reservedProvider(value, { hub: { accounts: { 'default-gpt': true } } }, null), 'gpt');
    assert.equal(reservedProvider(value, {}, null), null);
  });
  await t.test('single review family overrides flags and waits or falls back', async () => {
    const hub = await fixture({ review_families: 'claude', worker_order: ['gpt'] });
    assert.equal((await choose(hub, { machine: 'hub' }, 'reviewer')).provider, 'claude');
    await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 100, resets_at: future(24) } });
    assert.equal((await choose(hub, { machine: 'hub' }, 'reviewer')).wait.provider, 'claude');
    const fallback = await fixture({ review_families: 'claude', worker_order: ['gpt'] }, {}, ['default-gpt']);
    const selection = await choose(fallback, { machine: 'hub' }, 'reviewer');
    assert.equal(selection.provider, 'gpt');
    assert.equal(selection.note, 'Reviewers and checkers are set to Claude, but Claude is not available; using GPT.');
    const gpt = await fixture({ review_families: 'gpt' });
    assert.equal((await choose(gpt, { machine: 'hub' }, 'reviewer', 'top', { provider: 'claude' })).provider, 'gpt');
    assert.equal((await choose(gpt, { machine: 'hub' }, 'verifier', 'top', { not_provider: 'gpt' })).provider, 'gpt');
  });
  await t.test('mixed families report the one family when only one is signed in', async () => {
    const lone = await fixture({}, {}, ['default-openrouter']);
    assert.equal(await reviewFamilies(lone, { machine: 'hub' }), 'openrouter');
    assert.equal((await choose(lone, { machine: 'hub' }, 'reviewer')).provider, 'openrouter');
    assert.deepEqual((({ provider, note }) => ({ provider, note }))(await choose(lone, { machine: 'hub' }, 'verifier', 'top', { not_provider: 'gpt' })), { provider: 'openrouter', note: undefined });
    assert.equal((await choose(lone, { machine: 'hub' }, 'verifier', 'top', { not_provider: 'openrouter' })).note, 'Could not avoid openrouter; using openrouter.');
    assert.equal(await reviewFamilies(await fixture({}, {}, ['default-gpt']), { machine: 'hub' }), 'gpt');
    assert.equal(await reviewFamilies(await fixture({}, {}, ['default-claude', 'default-gpt']), { machine: 'hub' }), 'both');
    assert.equal(await reviewFamilies(await fixture({ review_families: 'claude' }, {}, ['default-gpt']), { machine: 'hub' }), 'claude');
    const paused = await fixture({}, {}, ['default-claude', 'default-gpt']);
    await settings.update(paused, (s) => { s.accounts.find((a) => a.id === 'default-claude').paused = true; });
    assert.equal(await reviewFamilies(paused, { machine: 'hub' }), 'gpt');
    // Claude turned off at the reviewer tier still counts: verifiers may use it at their own tier.
    const tierOff = await fixture({}, {}, ['default-claude', 'default-gpt']);
    await settings.update(tierOff, (s) => { s.other_agents.reviewer = 'critical'; });
    const models = (args) => new Promise((resolve, reject) => require('node:child_process').execFile(path.join(tierOff.root, 'codex', 'model.sh'), args, (e) => (e ? reject(e) : resolve())));
    await models(['set', 'claude', 'critical', 'none']);
    try { assert.equal(await reviewFamilies(tierOff, { machine: 'hub' }), 'both'); } finally { await models(['reset']); }
  });
  await t.test('wait estimate accounts for every exhausted window', async () => {
    const five = future(2), week = future(5);
    const hub = await fixture({}, { 'default-gpt': { five_hour: { used: 100, resets_at: five }, week: { used: 100, resets_at: week } } }, ['default-gpt']);
    const selection = await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' });
    assert.equal(selection.wait.until, week);
  });
  await t.test('reviewers and verifiers wait when neither provider has room', async () => {
    const hub = await fixture({}, {}, []);
    for (const role of ['reviewer', 'verifier']) assert.ok((await choose(hub, { machine: 'hub' }, role, 'top', { provider: 'gpt' })).wait);
  });
  await t.test('margin skips Claude for workers but not leads', async () => {
    const hub = await fixture({ worker_order: ['claude', 'gpt'], margin: 50, save_for_leads: false }, { 'default-claude': { week: { used: 70, resets_at: future(24) } } });
    for (const role of ['worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher']) assert.equal((await choose(hub, { machine: 'hub' }, role)).provider, 'gpt');
    await settings.update(hub, (s) => { s.held_back.reviewer = false; s.held_back.researcher = false; s.save_for_leads = false; });
    assert.equal((await choose(hub, { machine: 'hub' }, 'researcher')).provider, 'claude');
    const reviewer = await choose(hub, { machine: 'hub' }, 'reviewer', 'top', { provider: 'claude' });
    assert.equal(reviewer.provider, 'claude'); assert.equal(reviewer.note, undefined);
    const worker = await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'claude' });
    assert.equal(worker.provider, 'gpt'); assert.match(worker.note, /claude.*gpt/);
    assert.equal((await choose(hub, { machine: 'hub' }, 'lead')).provider, 'claude');
  });
});

test('a reading promotes the same waiting worker and keeps its queue', async () => {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/waiting' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-wait' })).body.session;
    const reset = new Date(Date.now() + 3600000).toISOString();
    const reading = { account: 'default-gpt', at: new Date(Date.now() - 1000).toISOString(), five_hour: null, week: { used: 100, resets_at: reset } };
    await event(c, made.id, lead.name, 'usage', { reading });
    const payload = { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'wait-1', brief: 'work' };
    const waiting = (await machinePost(c, '/machine/session', payload)).body.session;
    assert.equal(waiting.status, 'waiting');
    assert.equal((await machinePost(c, '/machine/session', payload)).body.session.name, waiting.name);
    const hub = new Hub({ stateDir: c.state });
    const stored = await hub.thread(made.id);
    const target = stored.sessions.find((s) => s.name === waiting.name);
    target.queue.push({ text: 'kept', source: 'app' });
    const token = target.token;
    await hub.save(stored);
    await event(c, made.id, lead.name, 'usage', { reading: { ...reading, at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: reset } } });
    const promoted = await waitForSession(hub, made.id, waiting.name, 'ready');
    assert.equal(promoted.status, 'ready');
    assert.equal(promoted.token, token); assert.equal(promoted.attempt_id, 'wait-1'); assert.equal(promoted.started_by, sub.name);
    assert.equal(promoted.queue[0].text, 'kept');
    for (const key of ['pending_start', 'waiting_until', 'waiting_reason']) assert.equal(Object.hasOwn(promoted, key), false);
    assert.deepEqual(c.machine.calls.find((call) => call.path === '/v1/sessions' && call.body.name === waiting.name).body.account, { id: 'default-gpt', dir: null });
  } finally { await close(c); }
});

test('a turn-ended reading promotes the same waiting worker and keeps its token', async () => {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/waiting-turn-ended' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-wait-turn-ended' })).body.session;
    const reset = new Date(Date.now() + 3600000).toISOString();
    const reading = { account: 'default-gpt', at: new Date(Date.now() - 1000).toISOString(), five_hour: null, week: { used: 100, resets_at: reset } };
    await event(c, made.id, lead.name, 'usage', { reading });
    const payload = { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'wait-turn-ended', brief: 'work' };
    const waiting = (await machinePost(c, '/machine/session', payload)).body.session;
    assert.equal(waiting.status, 'waiting');
    const hub = new Hub({ stateDir: c.state });
    const stored = await hub.thread(made.id);
    const target = stored.sessions.find((s) => s.name === waiting.name);
    const token = target.token;
    await event(c, made.id, lead.name, 'turn-ended', { reading: { ...reading, at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: reset } } });
    const promoted = await waitForSession(hub, made.id, waiting.name, 'ready');
    assert.equal(promoted.status, 'ready');
    assert.equal(promoted.token, token);
  } finally { await close(c); }
});

test('limit hold releases with Continue and failed turns notify without a result', async () => {
  const { Hub } = require('../app/hub.js');
  const { releaseLimits } = require('../app/sessions.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/limits' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-limit' })).body.session;
    const worker = (await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', attempt_id: 'worker-limit' })).body.session;
    const reviewer = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'reviewer', attempt_id: 'review-limit' })).body.session;
    await event(c, made.id, worker.name, 'limit-hit', { limited_until: new Date(Date.now() + 3600000).toISOString(), error: 'limit' });
    let hub = new Hub({ stateDir: c.state });
    let stored = await hub.thread(made.id);
    assert.ok(stored.sessions.find((s) => s.name === worker.name).limited_until);
    const readings = await require('../app/usage.js').readings(hub);
    assert.equal(readings[worker.account].limited_until, stored.sessions.find((s) => s.name === worker.name).limited_until);
    await hub.enqueue(stored, worker.name, 'held during limit');
    stored = await hub.thread(made.id);
    assert.ok(stored.sessions.find((s) => s.name === worker.name).queue.some((q) => q.text === 'held during limit'));
    assert.ok(!c.machine.sessions.get(worker.name).submits?.includes('held during limit'));
    stored.sessions.find((s) => s.name === worker.name).limited_until = new Date(Date.now() - 1000).toISOString();
    await hub.save(stored); await releaseLimits(hub);
    stored = await hub.thread(made.id);
    const released = stored.sessions.find((s) => s.name === worker.name);
    assert.equal(released.limited_until, undefined);
    assert.ok(released.queue.some((q) => q.text === 'Continue.') || c.machine.sessions.get(worker.name).submits?.includes('Continue.'));
    for (let i = 0; i < 2; i++) await event(c, made.id, worker.name, 'turn-failed', { error: 'worker broke' });
    await event(c, made.id, reviewer.name, 'turn-failed', { error: 'review broke', result: 'wrong result' });
    stored = await hub.thread(made.id);
    assert.equal(stored.sessions.find((s) => s.name === reviewer.name).finished, undefined);
    assert.ok(!JSON.stringify(stored).includes('wrong result'));
    assert.ok(JSON.stringify([stored.queues, c.machine.sessions.get(sub.name).submits]).includes('its turn failed (worker broke)'));
  } finally { await close(c); }
});

test('promotion failure marks the waiting session failed', async () => {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/promotion-failure' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-fail' })).body.session;
    const reset = new Date(Date.now() + 3600000).toISOString();
    const reading = { account: 'default-gpt', at: new Date(Date.now() - 1000).toISOString(), five_hour: null, week: { used: 100, resets_at: reset } };
    await event(c, made.id, lead.name, 'usage', { reading });
    const waiting = (await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'failed-promotion' })).body.session;
    assert.equal(waiting.status, 'waiting');
    c.machine.startOk = false;
    await event(c, made.id, lead.name, 'usage', { reading: { ...reading, at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: reset } } });
    const target = await waitForSession(new Hub({ stateDir: c.state }), made.id, waiting.name, 'failed');
    assert.equal(target.status, 'failed'); assert.equal(target.live, false); assert.ok(target.error);
  } finally { await close(c); }
});

test('waiting sessions survive polling and stop without a machine call', async () => {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/wait-stop' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-stop' })).body.session;
    const reset = new Date(Date.now() + 3600000).toISOString();
    await event(c, made.id, lead.name, 'usage', { reading: { account: 'default-gpt', at: new Date().toISOString(), five_hour: null, week: { used: 100, resets_at: reset } } });
    const waiting = (await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'wait-stop' })).body.session;
    const hub = new Hub({ stateDir: c.state }); await hub.pollDead();
    assert.equal((await hub.thread(made.id)).sessions.find(s => s.name === waiting.name).live, true);
    const before = c.machine.calls.length;
    assert.equal((await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'stop', name: waiting.name })).status, 200);
    assert.equal(c.machine.calls.slice(before).some(call => call.path.includes(encodeURIComponent(waiting.name))), false);
    assert.equal((await hub.thread(made.id)).sessions.find(s => s.name === waiting.name).status, 'stopped');
  } finally { await close(c); }
});

test('old threads acquire a provider on first read', async () => {
  const { Hub } = require('../app/hub.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('old-thread-') }); await hub.state.init();
  await hub.save({ id: 'old', cli: 'codex', sessions: [{ name: 'old-lead' }] });
  assert.equal((await hub.thread('old')).provider, 'gpt');
});

test('unused worker cell refuses a strict provider', async () => {
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/unused' } })).body;
    const sub = (await machinePost(c, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'sub-lead', attempt_id: 'sub-unused' })).body.session;
    await api(c, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: null } });
    const response = await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'heavy', attempt_id: 'unused' });
    assert.equal(response.status, 400); assert.equal(response.body.detail, 'GPT is not used at heavy');
  } finally { await close(c); }
});

test('preflight retries on the other signed-in GPT account', async () => {
  const c = await setup();
  try {
    await api(c, '/settings/accounts', { method: 'POST', body: { provider: 'gpt', name: 'Second', plan: 'pro' } });
    c.machine.status.accounts.push({ id: 'second', cli: 'codex', logged_in: true });
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/retry' } })).body;
    const sub = (await machinePost(c, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'sub-lead', attempt_id: 'sub-retry' })).body.session;
    const usage = require('../app/usage.js');
    const hub = new (require('../app/hub.js').Hub)({ stateDir: c.state });
    await usage.record(hub, { account: 'default-gpt', at: new Date().toISOString(), week: { used: 20, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    c.machine.preflightOk = input => input.dir !== null;
    const started = await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'retry' });
    assert.equal(started.body.session.account, 'second');
    assert.deepEqual(c.machine.calls.filter(x => x.path === '/v1/preflight').map(x => x.body.dir), [null, '~/.wheelchair/accounts/second']);
  } finally { await close(c); }
});

test('a second failed Codex preflight returns the marked reason', async () => {
  const c = await setup();
  try {
    await api(c, '/settings/accounts', { method: 'POST', body: { provider: 'gpt', name: 'Second', plan: 'pro' } });
    c.machine.status.accounts.push({ id: 'second', cli: 'codex', logged_in: true });
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/retry-failure' } })).body;
    const sub = (await machinePost(c, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'sub-lead', attempt_id: 'sub-retry-failure' })).body.session;
    const usage = require('../app/usage.js');
    const hub = new (require('../app/hub.js').Hub)({ stateDir: c.state });
    await usage.record(hub, { account: 'default-gpt', at: new Date().toISOString(), week: { used: 20, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    c.machine.preflightOk = false;
    const result = await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'retry-failure' });
    assert.equal(result.status, 409);
    assert.equal(result.body.detail, 'Codex preflight failed: Codex is signed out. Sign in under Settings → AI providers → Accounts.');
    assert.equal(result.body.agent_reason, true);
    assert.deepEqual(c.machine.calls.filter(x => x.path === '/v1/preflight').map(x => x.body.dir), [null, '~/.wheelchair/accounts/second']);
  } finally { await close(c); }
});

test('startup promotes a waiting session when room is available', async () => {
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/startup-wait' } })).body;
    const hub = new Hub({ stateDir: c.state });
    const stored = await hub.thread(made.id);
    stored.sessions.push({ name: `wc-${made.id}-worker-startup`, role: 'worker', status: 'waiting', live: true, token: 'token', queue: [], pending_start: { role: 'worker', provider: 'gpt', attempt_id: 'startup' } });
    await hub.save(stored); await hub.init();
    assert.equal((await hub.thread(made.id)).sessions.at(-1).status, 'ready');
  } finally { await close(c); }
});


test('worker placement uses account login on its own machine', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { choose } = require('../app/balancer.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('balance-machines-') });
  await hub.state.init();
  await settings.update(hub, s => { s.accounts.push({ id: 'gpt-b', provider: 'gpt', name: 'B', plan: 'unknown', weight: 1, paused: false }); });
  hub.machines = async () => ({ a: { name: 'a' }, b: { name: 'b' } });
  hub.call = async machine => ({ codex: { installed: true }, accounts: [
    { id: 'default-gpt', cli: 'codex', logged_in: machine === 'a' },
    { id: 'gpt-b', cli: 'codex', logged_in: machine === 'b' },
  ] });
  hub.allThreads = async () => [];
  for (const [machine, account] of [['a', 'default-gpt'], ['b', 'gpt-b']]) {
    const selection = await choose(hub, { machine }, 'worker', 'top', { provider: 'gpt' });
    assert.equal(selection.account.id, account);
  }
});

test('limited verifier reports only after release and continuation', async () => {
  const { Hub } = require('../app/hub.js');
  const { releaseLimits } = require('../app/sessions.js');
  const c = await setup();
  try {
    const thread = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/limited-verifier' } })).body;
    const verifier = (await machinePost(c, '/machine/session', { calling_session: thread.sessions[0].name, action: 'start', role: 'verifier', attempt_id: 'limited-verifier' })).body.session;
    const future = new Date(Date.now() + 3600000).toISOString();
    await event(c, thread.id, verifier.name, 'turn-ended', { reading: { account: verifier.account, at: new Date().toISOString(), limited_until: future }, 'last-assistant-message': 'Partial report' });
    const hub = new Hub({ stateDir: c.state });
    let stored = await hub.thread(thread.id);
    assert.equal(stored.sessions.find(s => s.name === verifier.name).finished, undefined);
    assert.equal(stored.cards.filter(card => card.kind === 'result').length, 0);
    const usage = require('../app/usage.js');
    assert.equal(usage.hasRoom({ paused: false }, (await usage.readings(hub))[verifier.account], { loggedIn: true }), false);
    stored.sessions.find(s => s.name === verifier.name).limited_until = new Date(Date.now() - 1000).toISOString();
    await hub.save(stored); await releaseLimits(hub);
    assert.ok(c.machine.sessions.get(verifier.name).submits.includes('Continue.'));
    await event(c, thread.id, verifier.name, 'turn-ended', { 'last-assistant-message': 'Complete report' });
    stored = await hub.thread(thread.id);
    const results = stored.cards.filter(card => card.kind === 'result');
    assert.equal(results.length, 1); assert.equal(results[0].summary, 'Complete report');
    assert.equal(stored.sessions.find(s => s.name === verifier.name).finished, true);
  } finally { await close(c); }
});

for (const role of ['reviewer', 'verifier', 'worker']) {
  for (const scenario of ['live', 'late', 'spooled retry', 'limit-hit', 'control']) {
    test(`${role}: ${scenario} limit-ended delivery`, async () => {
      const { Hub } = require('../app/hub.js');
      const { releaseLimits } = require('../app/sessions.js');
      const c = await setup();
      try {
        const thread = (await api(c, '/threads', { method: 'POST', body: { project: `/tmp/d18-${role}-${scenario}` } })).body;
        let starter = thread.sessions[0];
        if (role === 'worker') starter = (await machinePost(c, '/machine/session', { calling_session: starter.name, action: 'start', role: 'sub-lead', attempt_id: 'sub' })).body.session;
        const target = (await machinePost(c, '/machine/session', { calling_session: starter.name, action: 'start', role, attempt_id: 'target' })).body.session;
        const hub = new Hub({ stateDir: c.state });
        const until = new Date(Date.now() + (scenario === 'live' ? 3600000 : -3600000)).toISOString();
        const extra = { 'last-assistant-message': 'Partial report' };
        if (scenario === 'limit-hit') extra.limited_until = until;
        else if (scenario !== 'control') extra.reading = { account: target.account, at: new Date().toISOString(), limited_until: until };
        if (scenario === 'spooled retry') extra.delivery_id = 'retry-id';
        const type = scenario === 'limit-hit' ? 'limit-hit' : 'turn-ended';
        await event(c, thread.id, target.name, type, extra);
        if (scenario === 'spooled retry') await event(c, thread.id, target.name, type, extra);
        let stored = await hub.thread(thread.id);
        const current = stored.sessions.find(s => s.name === target.name);
        const results = () => stored.cards.filter(card => card.kind === 'result');
        const submits = () => c.machine.sessions.get(target.name).submits || [];
        if (scenario === 'control') {
          assert.equal(results().length, role === 'worker' ? 0 : 1);
          if (role !== 'worker') assert.equal(results()[0].summary, 'Partial report');
          return;
        }
        assert.equal(current.finished, undefined);
        assert.equal(results().length, 0);
        if (scenario === 'live') {
          assert.equal(current.limited_until, until);
          assert.equal(submits().length, 0);
          current.limited_until = new Date(Date.now() - 1000).toISOString();
          await hub.save(stored);
          await releaseLimits(hub);
        } else assert.equal(current.limited_until, undefined);
        await waitForHubEffect(async () => {
          const settled = (await hub.thread(thread.id)).sessions.find(item => item.name === target.name);
          return submits().length > 0 && !settled.queue.some(item => item.text === 'Continue.');
        }, 'the limit continuation to settle');
        assert.deepEqual(submits(), ['Continue.']);
        await event(c, thread.id, target.name, 'turn-ended', { 'last-assistant-message': 'Complete report' });
        stored = await hub.thread(thread.id);
        assert.equal(results().length, role === 'worker' ? 0 : 1);
        if (role !== 'worker') assert.equal(results()[0].summary, 'Complete report');
      } finally { await close(c); }
    });
  }
}

test('waiting lead records provider and promoted role layers and style', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { retryWaiting } = require('../app/sessions.js');
  const c = await setup();
  try {
    const hub = new Hub({ stateDir: c.state });
    await settings.update(hub, s => { s.lead_order = ['gpt', 'any']; s.accounts.forEach(a => { a.paused = true; }); s.style_version = 3; s.templates.push({ id: 'lead-template', role: 'lead', scope: 'all', in_use: true, switches: {}, text: '', name: 'Lead' }); });
    const thread = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/waiting-lead' } })).body;
    const lead = thread.sessions[0];
    assert.equal(lead.status, 'waiting'); assert.equal(lead.waiting_provider, 'gpt');
    await settings.update(hub, s => { s.accounts.forEach(a => { a.paused = false; }); });
    await retryWaiting(hub);
    let stored = await hub.thread(thread.id);
    const promoted = stored.sessions.find(s => s.name === lead.name);
    assert.equal(promoted.template_id, 'lead-template'); assert.equal(promoted.style_version, 3);
    await event(c, thread.id, lead.name, 'turn-ended');
    stored = await hub.thread(thread.id); await hub.enqueue(stored, lead.name, 'First message');
    assert.ok(c.machine.sessions.get(lead.name).submits.includes('First message'));
    assert.ok(!c.machine.sessions.get(lead.name).submits.some(s => s.includes('[wc:style]')));
  } finally { await close(c); }
});

test('standalone roles use their configured tier', async () => {
  const { slotFor, expandOrder } = require('../app/balancer.js');
  const settings = require('../app/settings.js');
  const value = settings.defaults();
  value.other_agents['sub-lead'] = 'light'; value.other_agents.assistant = 'critical';
  const hub = { state: { settings: async () => value } };
  assert.equal(await slotFor(hub, 'lead'), 'heavy');
  assert.equal(await slotFor(hub, 'sub-lead'), 'light');
  assert.equal(await slotFor(hub, 'lead', 'top', { assistant: true }), 'critical');
  assert.deepEqual(expandOrder(['gpt', 'any'], value), ['gpt', ...value.worker_order]);
});

test('OpenRouter explicit placement outside order respects review family', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { choose } = require('../app/balancer.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('balance-openrouter-') });
  await hub.state.init();
  await settings.update(hub, s => { s.worker_order = ['claude']; s.save_for_leads = false; });
  hub.machines = async () => ({ m: { name: 'm' } });
  hub.call = async () => ({ pi: { installed: true }, claude: { installed: true }, codex: { installed: true }, accounts: [
    { id: 'default-openrouter', cli: 'pi', logged_in: true },
    { id: 'default-claude', cli: 'claude', logged_in: true },
    { id: 'default-gpt', cli: 'codex', logged_in: true },
  ] });
  hub.allThreads = async () => [];
  const thread = { machine: 'm' };
  for (const role of ['worker', 'reviewer', 'verifier']) assert.equal((await choose(hub, thread, role, 'heavy', { provider: 'openrouter' })).provider, 'openrouter');
  assert.equal((await choose(hub, thread, 'worker', 'heavy')).provider, 'claude');
  assert.ok((await choose(hub, thread, 'worker', 'heavy', { provider: 'gpt' })).wait);
  await settings.update(hub, s => { s.review_families = 'claude'; });
  assert.equal((await choose(hub, thread, 'reviewer', 'heavy', { provider: 'openrouter' })).provider, 'claude');
});

test('standalone ladders, waiting metadata and selected slots', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { choose, slotFor } = require('../app/balancer.js');
  const { resolveModel } = require('../app/sessions.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('role-ladders-') }); await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => ({ claude: { installed: true }, codex: { installed: true }, pi: { installed: true }, accounts: ['claude', 'gpt', 'openrouter'].map((p, i) => ({ id: `default-${p}`, cli: ['claude', 'codex', 'pi'][i], logged_in: true })) });
  hub.allThreads = async () => [];
  const roles = ['lead', 'sub-lead', 'assistant', 'project-lead', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'];
  await settings.update(hub, s => { s.save_for_leads = false; for (const role of roles) { s.other_agents[role] = 'light'; s.provider_orders[role] = ['gpt']; } });
  for (const role of roles) {
    const thread = { machine: 'hub', ...(role === 'assistant' ? { assistant: true, provider: 'claude' } : role === 'project-lead' ? { project_lead: true, provider: 'claude' } : role === 'sub-lead' ? { provider: 'claude' } : {}) };
    const actual = ['assistant', 'project-lead'].includes(role) ? 'lead' : role;
    assert.equal(await slotFor(hub, actual, 'critical', thread), 'light', role);
    const selected = await choose(hub, thread, actual, 'critical');
    assert.equal(selected.provider, 'gpt', role); assert.equal(selected.slot, 'light', role);
  }
  assert.equal(await slotFor(hub, 'worker', 'critical'), 'critical');
  const selection = await choose(hub, { machine: 'hub' }, 'mapper', 'critical');
  await settings.update(hub, s => { s.other_agents.mapper = 'critical'; s.accounts.forEach(a => { a.paused = true; }); });
  assert.equal((await resolveModel(hub, 'codex', 'mapper', 'critical', null, selection.slot)).slot, 'light');
  for (const [role, thread, expected] of [['sub-lead', { provider: 'claude' }, null], ['lead', { assistant: true, provider: 'claude' }, 'gpt'], ['lead', { project_lead: true, provider: 'claude' }, 'gpt'], ['lead', { provider: 'claude' }, 'claude']]) {
    assert.equal((await choose(hub, { machine: 'hub', ...thread }, role)).wait.provider, expected);
  }
  await settings.update(hub, s => { s.harnesses.gpt = false; });
  assert.match((await choose(hub, { machine: 'hub' }, 'mapper')).wait.reason, /No enabled provider.*Settings → Models$/);
});

test('Not used waits account for pinned, single, multiple and appended candidates', async () => {
  const { Hub } = require('../app/hub.js'); const settings = require('../app/settings.js'); const { choose } = require('../app/balancer.js');
  const { execFileSync } = require('node:child_process'); const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('unused-ladders-') }); await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => ({ claude: { installed: true }, codex: { installed: true }, pi: { installed: true }, accounts: [{ id: 'default-openrouter', cli: 'pi', logged_in: true }] }); hub.allThreads = async () => [];
  const model = (...args) => execFileSync(path.join(__dirname, '../../codex/model.sh'), args);
  try {
    model('set', 'claude', 'heavy', 'none'); model('set', 'gpt', 'heavy', 'none');
    await settings.update(hub, s => { s.provider_orders.lead = ['claude']; s.worker_order = ['claude', 'gpt']; });
    for (const thread of [{ machine: 'hub', provider: 'claude' }, { machine: 'hub' }]) { const wait = (await choose(hub, thread, 'lead')).wait; assert.equal(wait.provider, 'claude'); assert.match(wait.reason, /Not used for heavy in Settings → Models$/); }
    await settings.update(hub, s => { s.provider_orders.lead = ['claude', 'gpt']; });
    const wait = (await choose(hub, { machine: 'hub' }, 'lead')).wait; assert.equal(wait.provider, null); assert.match(wait.reason, /All enabled providers.*Not used/);
    const appended = await choose(hub, { machine: 'hub' }, 'worker', 'heavy', { provider: 'openrouter' }); assert.equal(appended.provider, 'openrouter');
    model('set', 'openrouter', 'heavy', 'none');
    hub.call = async () => ({ claude: { installed: true }, pi: { installed: true }, accounts: [{ id: 'default-openrouter', cli: 'pi', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }] });
    const afterAppend = await choose(hub, { machine: 'hub' }, 'reviewer', 'heavy', { provider: 'openrouter' });
    assert.match(afterAppend.wait.reason, /All enabled providers.*Not used/);
  } finally { model('reset'); }
});


test('waiting lead preflight retries keep recording cards with stable blocker identity', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { retryWaiting } = require('../app/sessions.js');
  const c = await setup();
  try {
    const hub = new Hub({ stateDir: c.state });
    await settings.update(hub, s => { s.assistant = 'on'; s.lead_order = ['gpt']; s.accounts.forEach(a => { a.paused = true; }); });
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/preflight-wait' } })).body;
    const lead = made.sessions[0];
    assert.equal(lead.status, 'waiting');
    const record = await hub.thread(made.id); record.provider = 'gpt'; await hub.save(record);
    await settings.update(hub, s => { s.harnesses.gpt = false; });
    await retryWaiting(hub);
    let notices = (await hub.thread(made.id))._assistant_notices;
    assert.equal(notices.at(-1).text, 'Provider is left out in Settings');
    const stale = await hub.thread(made.id);
    stale.sessions.find(s => s.name === lead.name).waiting_until = '2000-01-01T00:00:00.000Z';
    await hub.save(stale);
    await retryWaiting(hub);
    const retried = await hub.thread(made.id);
    assert.notEqual(retried.sessions.find(s => s.name === lead.name).waiting_until, '2000-01-01T00:00:00.000Z');
    assert.deepEqual(retried._assistant_notices, notices);
    const model = (...args) => require('node:child_process').execFileSync(path.join(__dirname, '../../codex/model.sh'), args);
    try {
      model('set', 'gpt', 'heavy', 'none');
      await settings.update(hub, s => { s.harnesses.gpt = true; });
      await retryWaiting(hub);
      notices = (await hub.thread(made.id))._assistant_notices;
      assert.equal(notices.at(-1).text, 'Check provider settings in Models');
    } finally { model('reset'); }
    await settings.update(hub, s => { s.accounts.forEach(a => { a.paused = false; }); });
    c.machine.preflightOk = false;
    await retryWaiting(hub);
    require('../app/usage.js').clearCache(hub);
    await retryWaiting(hub);
    const stored = await hub.thread(made.id);
    const cards = stored.cards.filter(card => card.title === 'Codex preflight failed');
    assert.equal(cards.length, 2);
    assert.notEqual(cards[0].id, cards[1].id);
    for (const card of cards) {
      assert.equal(card.waiting_session, lead.name);
      assert.equal(card.blocker_type, 'codex_preflight');
      assert.equal(card.system, true);
    }
    assert.equal(stored.sessions.find(s => s.name === lead.name).status, 'waiting');
    assert.equal(stored._assistant_notices.filter(n => n.text === 'Codex preflight failed').length, 1);
  } finally { await close(c); }
});

// Weekly probe observations in placement: S2/Hold reach ranking, leave checks, retry times and the reserve.
test('weekly probe values and holds reach both placement paths', async (t) => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const usage = require('../app/usage.js');
  const sessions = require('../app/sessions.js');
  const { choose, chooseSwitch } = require('../app/balancer.js');
  const { makeDir } = require('./helpers/server.js');
  const H = 3600000;
  async function fixture(changes = {}, signed = ['default-gpt', 'gpt-two']) {
    const hub = new Hub({ stateDir: await makeDir('probe-balance-') });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.call = async () => ({ claude: { installed: true }, codex: { installed: true }, accounts: signed.map((id) => ({ id, cli: id.includes('gpt') ? 'codex' : 'claude', logged_in: true })) });
    hub.allThreads = async () => [];
    await settings.update(hub, (s) => { s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'two', plan: 'unknown', weight: 1, paused: false }, { id: 'claude-two', provider: 'claude', name: 'two', plan: 'unknown', weight: 1, paused: false }); Object.assign(s, changes); });
    return hub;
  }
  const at = (ms) => new Date(ms).toISOString();
  const probe = (hub, account, ago, reading, publishCurrent = false) => usage.recordProbe(hub, { account, at: at(Date.now() - ago * H), ...reading }, { publishCurrent });
  // Sustained use on one account near a refill: the supported forecast projects a shortage that the current reading alone does not.
  async function seedForecast(hub, account, resetHours = 10) {
    const base = Date.now(), reset = at(base + resetHours * H);
    for (const [ago, used] of [[9.1, 31], [7.6, 37], [6.1, 43], [4.6, 49], [3.1, 55], [1.6, 61], [0.1, 67]]) await usage.recordProbe(hub, { account, at: at(base - ago * H), week: { used, resets_at: reset } }, { publishCurrent: false });
  }

  await t.test('weekly forecast only holds below the current warning threshold', async () => {
    const clock = Date.now();
    const refill = at(clock + 162 * H);
    const hub = await fixture({
      worker_order: ['gpt', 'claude'], lead_order: ['gpt'], save_for_leads: false,
      notify_below: 25, margin: 5, leave: 10,
    }, ['default-gpt', 'gpt-two', 'work1', 'default-claude']);
    await settings.update(hub, s => {
      for (const account of s.accounts.filter(a => a.provider === 'gpt')) account.weight = 5;
      s.accounts.push({ id: 'work1', provider: 'gpt', name: 'work1', plan: 'unknown', weight: 5, paused: false });
    });
    const record = (account, used, resetsAt = refill, extra = {}, when = clock) =>
      usage.record(hub, { account, at: at(when), week: { used, resets_at: resetsAt }, ...extra }, { receivedAt: at(when) });
    await record('default-gpt', 1, at(clock + 163 * H));
    await record('work1', 0, null, { limited_until: at(clock + 48 * H) });
    await record('default-claude', 90, at(clock + H));
    for (const [minutes, used] of [[-360, 1], [-354, 7], [-5, 7], [0, 13]]) {
      await usage.recordProbe(hub, { account: 'gpt-two', at: at(clock + minutes * 60000), week: { used, resets_at: refill } }, { publishCurrent: false });
    }
    const thread = { machine: 'hub' };
    const start = (constraints = {}, now = clock) => choose(hub, thread, 'worker', 'standard', { ...constraints, now });
    const prediction = (now = clock) => usage.summary(hub, false, now).then(result => result.providers.gpt);
    const initial = await prediction();
    assert.equal(initial.left, 0.9533333333333334);
    assert.equal(initial.amber, true);
    assert.equal(initial.below_notify, false);
    assert.equal((await start()).account.id, 'gpt-two');
    assert.equal((await chooseSwitch(hub, thread, { provider: 'gpt', role: 'worker' })).account.id, 'gpt-two');
    const excluded = await start({ not_provider: 'gpt' });
    assert.equal(excluded.wait.reason, 'no claude account has room');
    assert.equal(excluded.wait.until, at(clock + H));

    for (const [used, below] of [[75, false], [76, true], [95, true]]) {
      const now = clock + (used - 74) * 1000;
      await record('default-gpt', used, at(clock + 163 * H), {}, now);
      await record('work1', used, null, { limited_until: at(clock + 48 * H) }, now);
      await record('gpt-two', used, refill, {}, now);
      const current = await prediction(now);
      assert.equal(current.below_notify, below);
      if (!below) assert.equal(current.left, 0.25);
      if (used === 76) assert.equal(current.amber, true);
      const placement = await start({}, now);
      if (used === 75) assert.equal(placement.account.id, 'gpt-two');
      if (used === 76) {
        assert.equal(placement.wait.reason, 'The weekly forecast is holding Codex for leads');
        assert.equal((await start({ not_provider: 'gpt' }, now)).wait.reason, 'no claude account has room');
      }
      if (used === 95) assert.equal(placement.wait.reason, 'no account has room');
    }
  });

  await t.test('a forecast-only reset-less 92% reading blocks placement with the leave reason and no timed sample', async () => {
    const hub = await fixture({}, ['default-gpt']);
    await probe(hub, 'default-gpt', 0, { week: { used: 92, resets_at: null } });
    assert.equal(await usage.readings(hub).then((r) => r['default-gpt']), undefined);
    const selection = await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' });
    assert.ok(selection.wait);
    assert.equal(selection.wait.until && Date.parse(selection.wait.until) > Date.now(), true);
    const settingsValue = await settings.load(hub);
    const ranked = usage.rank(settingsValue.accounts.filter((a) => a.provider === 'gpt'), await usage.placementReadings(hub), await usage.machineAccounts(hub), settingsValue, 'hub');
    assert.equal(ranked.find((a) => a.id === 'default-gpt').reason, `skipped: under the ${settingsValue.leave}% left for you`);
    const visible = await usage.summary(hub, false);
    assert.deepEqual(visible.providers.gpt.accounts.find((a) => a.id === 'default-gpt').weekly, { used: 92, resets_at: null });
    const saved = JSON.parse(await require('node:fs/promises').readFile(path.join(hub.state.dir, 'usage.json'), 'utf8'));
    assert.equal(saved.weekly_history?.['default-gpt'], undefined);
  });

  await t.test('a newer probe weekly value changes ranking and the wait reset, and limit-only writes cannot supersede it', async () => {
    const hub = await fixture({ within: 'spread' });
    await usage.record(hub, { account: 'default-gpt', at: at(Date.now() - 3 * H), week: { used: 10, resets_at: at(Date.now() + 40 * H) } }, { receivedAt: at(Date.now() - 3 * H) });
    await usage.record(hub, { account: 'gpt-two', at: at(Date.now() - 3 * H), week: { used: 50, resets_at: at(Date.now() + 40 * H) } }, { receivedAt: at(Date.now() - 3 * H) });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).account.id, 'default-gpt');
    const reset = at(Date.now() + 5 * H);
    await probe(hub, 'default-gpt', 0.5, { week: { used: 80, resets_at: reset } });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).account.id, 'gpt-two');
    // A session limit write copies the stale snapshot forward; its older weekly value must not win.
    await usage.record(hub, { account: 'default-gpt', at: at(Date.now()), week: { used: 10, resets_at: at(Date.now() + 40 * H) }, limited_until: at(Date.now() + 600000) }, { limitOnly: true });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).account.id, 'gpt-two');
    await probe(hub, 'gpt-two', 0.4, { week: { used: 96, resets_at: at(Date.now() + 8 * H) } });
    await probe(hub, 'default-gpt', 0.3, { week: { used: 96, resets_at: reset } });
    const exhausted = await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' });
    assert.equal(exhausted.wait.until, reset);
  });

  await t.test('an explicit probe limit keeps blocking placement and shorter session limits cannot erase it', async () => {
    const hub = await fixture({}, ['default-gpt']);
    await usage.record(hub, { account: 'default-gpt', at: at(Date.now() - 600000), five_hour: { used: 5, resets_at: null } });
    const limit = at(Date.now() + 3 * H);
    await usage.recordProbe(hub, { account: 'default-gpt', at: at(Date.now() - 1000), limited_until: limit, week: { used: 92, resets_at: null } }, { publishCurrent: false });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).wait.until, limit);
    const configured = await settings.load(hub);
    const ranked = usage.rank(configured.accounts.filter((a) => a.provider === 'gpt'), await usage.placementReadings(hub), await usage.machineAccounts(hub), configured, 'hub');
    assert.match(ranked.find((a) => a.id === 'default-gpt').reason, /^skipped: limit until /);
    await usage.record(hub, { account: 'default-gpt', at: at(Date.now() + 1000), five_hour: { used: 5, resets_at: null }, limited_until: at(Date.now() + H) }, { limitOnly: true });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker', 'top', { provider: 'gpt' })).wait.until, limit);
    assert.equal((await usage.readings(hub))['default-gpt'].limited_until, at(Date.parse((await usage.readings(hub))['default-gpt'].limited_until)));
    assert.ok(Date.parse((await usage.readings(hub))['default-gpt'].limited_until) < Date.parse(limit));
  });

  await t.test('a supported forecast holds back new starts and the initial switch for selected roles, with exemptions and no switch retry', async () => {
    const changes = { worker_order: ['claude', 'gpt'], lead_order: ['claude'], margin: 30, notify_below: 40, save_for_leads: false };
    const signed = ['default-claude', 'claude-two', 'default-gpt'];
    const withForecast = await fixture(changes, signed);
    await usage.record(withForecast, { account: 'claude-two', at: at(Date.now() - H), week: { used: 67, resets_at: at(Date.now() + 10 * H) } }, { receivedAt: at(Date.now() - H) });
    await seedForecast(withForecast, 'default-claude');
    const control = await fixture(changes, signed);
    await usage.record(control, { account: 'default-claude', at: at(Date.now() - H), week: { used: 67, resets_at: at(Date.now() + 10 * H) } }, { receivedAt: at(Date.now() - H) });
    await usage.record(control, { account: 'claude-two', at: at(Date.now() - H), week: { used: 67, resets_at: at(Date.now() + 10 * H) } }, { receivedAt: at(Date.now() - H) });
    const thread = { machine: 'hub' };
    const accounts = (await settings.load(withForecast)).accounts.filter(a => a.provider === 'claude');
    const supported = usage.forecast(accounts, await usage.placementReadings(withForecast));
    const withoutEvidence = usage.forecast(accounts, await usage.placementReadings(control));
    assert.ok(supported.pace > 0);
    assert.equal(usage.belowMargin(supported, changes.margin), true);
    assert.equal(withoutEvidence.pace, 0);
    assert.ok(withoutEvidence.left > changes.margin / 100);
    assert.equal(usage.belowMargin(withoutEvidence, changes.margin), false);
    const roles = ['worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'];
    for (const role of roles) {
      assert.equal((await choose(withForecast, thread, role)).provider, 'gpt', `${role} start held back`);
      assert.equal((await choose(control, thread, role)).provider, 'claude', `${role} start not held without evidence`);
    }
    assert.equal((await choose(withForecast, thread, 'lead')).provider, 'claude');
    const hold = { account: 'default-claude', at: at(Date.now()), limited_until: at(Date.now() + H) };
    await usage.record(withForecast, hold, { limitOnly: true });
    await usage.record(control, hold, { limitOnly: true });
    for (const role of roles) {
      assert.equal(await chooseSwitch(withForecast, thread, { provider: 'claude', role }), null, `${role} switch held back`);
      assert.equal((await chooseSwitch(control, thread, { provider: 'claude', role })).account.id, 'claude-two');
    }
    assert.equal((await chooseSwitch(withForecast, thread, { provider: 'claude', role: 'lead' })).account.id, 'claude-two');
  });

  await t.test('the current reserve works without evidence', async () => {
    const hub = await fixture({ worker_order: ['claude', 'gpt'], lead_order: ['claude'], margin: 50, save_for_leads: true }, ['default-claude', 'default-gpt']);
    await probe(hub, 'default-claude', 0, { week: { used: 70, resets_at: at(Date.now() + 24 * H) } });
    assert.equal((await choose(hub, { machine: 'hub' }, 'worker')).provider, 'gpt');
    assert.equal((await choose(hub, { machine: 'hub' }, 'lead')).provider, 'claude');
  });
});

test('quota pool start input rejects invalid values and conflicting transports', async () => {
  const { preparePlacement } = require('../app/sessions.js');
  for (const input of [
    { quota_pool: 'unknown' },
    { quota_pool: 'third-party', provider: 'claude' },
    { quota_pool: 'gemini', cli: 'codex' },
    { quota_pool: 'gemini', not_provider: 'gemini' },
  ]) {
    await assert.rejects(preparePlacement({}, {}, 'worker', input), error => error.status === 400 && /quota_pool/.test(error.message));
  }
});

test('session CLI forwards an explicit quota pool', () => {
  const fs = require('node:fs');
  const file = path.join(makeTempSync('pool-brief-'), 'brief');
  fs.writeFileSync(file, 'test');
  const { sessionRequest } = require('../app/wc.js');
  const request = sessionRequest('start', ['--role', 'worker', '--brief-file', file, '--attempt', 'one', '--quota-pool', 'third-party']);
  assert.equal(request.body.quota_pool, 'third-party');
});


test('split placement rechecks the model placement chose and keeps a pool-less CLI legacy', async () => {
  const { Hub } = require('../app/hub.js');
  const balancer = require('../app/balancer.js');
  const admission = require('../app/agy-admission.js');
  const agyPlacement = require('../app/agy-placement.js');
  const { preparePlacement } = require('../app/sessions.js');
  const { makeDir } = require('./helpers/server.js');
  const originalChoose = balancer.choose, originalAdmission = admission.resolveAntigravityAdmission;
  const chosen = [], checked = [];
  let verdict = { ok: true };
  balancer.choose = async (_hub, _thread, _role, _tier, input) => {
    chosen.push(input);
    return { provider: 'gemini', account: { id: 'default-gemini' }, slot: 'standard', quota_pool: 'third-party', model: 'claude-picked', effort: 'high', sign_in_generation: 'stale' };
  };
  admission.resolveAntigravityAdmission = async (_hub, args) => {
    checked.push(args);
    return verdict.ok ? { ok: true, quota_pool: args.quota_pool, model: args.model, effort: 'medium', sign_in_generation: 'gen-2' } : { ok: false, reason: 'Antigravity model claude-picked is unavailable on hub' };
  };
  try {
    const hub = new Hub({ stateDir: await makeDir('split-prepare-'), codeVersion: 'fixture' });
    await hub.state.init();
    const thread = { id: 't1', machine: 'hub', project: '/tmp/p', sessions: [] };
    const placed = await preparePlacement(hub, thread, 'worker', { quota_pool: 'third-party', effort: 'xhigh' }, { saveOnError: false });
    assert.equal(checked.length, 1);
    assert.equal(checked[0].model, 'claude-picked', 'the target recheck uses the model placement chose');
    assert.equal(checked[0].effort, 'xhigh', 'a requested effort is checked against the target');
    assert.equal(checked[0].quota_pool, 'third-party');
    assert.equal(placed.resolved.model, 'claude-picked');
    assert.equal(placed.sessionEffort, 'medium');
    assert.equal(placed.selection.sign_in_generation, 'gen-2', 'the generation comes from the recheck');
    verdict = { ok: false };
    const waiting = await preparePlacement(hub, thread, 'worker', { quota_pool: 'third-party' }, { saveOnError: false });
    assert.match(waiting.wait.reason, /claude-picked is unavailable/);
    assert.equal(waiting.wait.quota_pool, 'third-party');
    // The Antigravity CLI without a pool reaches placement as the legacy transport request.
    await preparePlacement(hub, thread, 'worker', { cli: 'agy' }, { saveOnError: false });
    assert.equal(chosen.at(-1).cli, 'agy');
    assert.equal(chosen.at(-1).quota_pool, undefined);
    const legacy = await agyPlacement.resolveSelection(hub, { cli: 'agy', slot: 'standard', pins: { 'gemini-third-party': { standard: { model: 'claude-moved' } } } });
    assert.equal(legacy.explicit, false);
    const explicit = await agyPlacement.resolveSelection(hub, { cli: 'agy', quota_pool: 'gemini' });
    assert.equal(explicit.explicit, true);
  } finally { balancer.choose = originalChoose; admission.resolveAntigravityAdmission = originalAdmission; }
});

test('replacement placement previews the same account as a real start without saving or reserving', async t => {
  const fs = require('node:fs/promises');
  const { Hub } = require('../app/hub');
  const settings = require('../app/settings');
  const { replacementPlacement, retryWaiting, retryQueues, startSession, publicSession } = require('../app/sessions');
  const { serializeChatJson } = require('../app/chat-cache');
  const { makeDir } = require('./helpers/server');
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const inputs = [
    ['pinned lead', { role: 'lead', cli: 'codex' }, 'claude', 'gpt', 'default-gpt'],
    ['avoided provider', { role: 'verifier', not_provider: 'gpt' }, 'gpt', 'gpt', 'default-claude'],
    ['comparison sub-lead', { role: 'sub-lead', comparison_build: build }, 'gpt', 'gpt', 'gpt-other'],
    ['paused account', { role: 'worker', provider: 'gpt' }, 'claude', 'gpt', 'gpt-other'],
  ];
  for (const [name, input, provider, pinned, expected] of inputs) await t.test(name, async t => {
    let now = Date.parse('2030-02-01T12:00:00Z');
    const stateDir = await makeDir('replacement-placement-');
    const hub = new Hub({ stateDir, now: () => now });
    t.after(() => hub.close());
    await hub.state.init();
    const { comparison_build, ...request } = input;
    await settings.update(hub, value => {
      value.accounts.push({ id: 'gpt-other', provider: 'gpt', name: 'Other', plan: 'unknown', weight: 1, paused: false });
      value.accounts.find(account => account.id === 'default-gpt').paused = name === 'paused account';
      value.worker_order = ['gpt', 'claude'];
      value.lead_order = ['gpt', 'claude'];
      value.review_families = 'both';
      value.save_for_leads = false;
    });
    const starts = [];
    const stops = [];
    const usage = require('../app/usage');
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/status') return { version: hub.codeVersion, comparison_launch: 1,
        claude: { installed: true }, codex: { installed: true },
        accounts: ['default-gpt', 'gpt-other', 'default-claude'].map(id => ({
          id, cli: id.includes('gpt') ? 'codex' : 'claude', logged_in: true,
        })) };
      if (route === '/v1/preflight') return { ok: true };
      if (route === '/v1/sessions' && method === 'POST') {
        starts.push(body);
        return {
          name: body.name, role: body.role, thread_id: body.thread_id, status: 'ready',
          ...(body.role === 'verifier' ? { transport: 'native', native_runtime: { version: 1 },
            session_instance: 'verifier-instance', pane_generation: 1,
            native_initial: { submit_id: 'role-verifier-instance', turn_id: 'verifier-turn' } } : {}),
        };
      }
      if (method === 'DELETE') stops.push(route);
      throw Error(`Unexpected ${method} ${route}`);
    };
    const target = { name: `wc-placement-${input.role}`, role: input.role, provider, account: `default-${provider}`,
      status: 'ready', live: true, ready: true, launch_confirmed: true, transport: 'native', queue: [],
      local_run_id: 'run', _placement: request, ...(comparison_build ? { comparison_build, _native_build_limit: 'default-gpt' } : {}) };
    const thread = { id: 'placement', machine: 'hub', project: '/fixture/project', provider: pinned, local_run_id: 'run',
      sessions: [target], cards: [], pinned: {}, queues: {}, sent: [], asides: [], ...(comparison_build ? { comparison_build } : {}) };
    await hub.save(thread);
    if (name === 'paused account') {
      await usage.recordRecoveryLimit(hub, { account: 'gpt-other', at: new Date(now).toISOString(),
        limited_until: new Date(now + 60000).toISOString() });
      const waited = await startSession(hub, await hub.thread(thread.id), { ...input, brief: 'fixture private brief' });
      assert.equal(waited.status, 'waiting');
      assert.deepEqual(waited._placement, request);
      assert.deepEqual(starts, []);
      now += 60000;
      await retryWaiting(hub);
      const launched = (await hub.thread(thread.id)).sessions.find(s => s.name === waited.name);
      assert.equal(launched.status, 'ready');
      assert.equal(launched.account, expected);
      assert.deepEqual(launched._placement, request);
      assert.equal(Object.hasOwn(publicSession(launched), '_placement'), false);
      // Reset only call observation. The preview must not reserve another dispatch.
      starts.length = 0;
    }
    const before = await hub.threadSnapshot(thread.id);
    const usagePath = path.join(stateDir, 'usage.json');
    const readUsage = () => fs.readFile(usagePath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const usageBefore = await readUsage();
    const choice = await replacementPlacement(hub, thread, target);
    assert.equal(choice?.account.id, expected);
    assert.deepEqual(await hub.threadSnapshot(thread.id), before);
    assert.equal(await readUsage(), usageBefore);
    assert.deepEqual(starts, []);

    const fresh = await hub.thread(thread.id);
    Object.assign(fresh.sessions[0], { status: 'stopped', live: false });
    const started = await startSession(hub, fresh, input);
    assert.equal(started.account, choice.account.id);
    assert.equal(starts[0].account.id, choice.account.id);
    assert.deepEqual((await hub.thread(thread.id)).sessions.find(session => session.name === started.name)._placement, request);
    assert.equal(Object.hasOwn(publicSession(started), '_placement'), false);
    assert.doesNotMatch(serializeChatJson({ nested: started }), /_placement/);
    if (name === 'avoided provider') {
      const { completion } = require('../../machine/lib/native/lead');
      await hub.event(completion({ thread: thread.id, cli: started.cli, account: started.account,
        launch: { name: started.name, instance: started.session_instance, generation: started.pane_generation } },
      { status: 'failed', limited: true, turn: 'verifier-turn', seq: 1, at: new Date(now).toISOString() }));
      await retryQueues(hub);
      const held = (await hub.thread(thread.id)).sessions.find(s => s.name === started.name);
      assert.ok(held.native_limit);
      assert.equal(held._stall, undefined);
      assert.equal(held.live, true);
      assert.deepEqual(stops, []);
    }
  });
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir.js');
require('./helpers/isolate-models.js');
process.env.WHEELCHAIR_MODELS = path.join(makeTempSync('succession-models-'), 'models');
const policy = require('../app/succession-policy.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const { Hub } = require('../app/hub.js');
const { makeDir } = require('./helpers/server.js');
const status = { lead_input_protocol: 1, lead_succession: 1 };
const now = Date.now();
const future = new Date(now + 3600000).toISOString();
const past = new Date(now - 1000).toISOString();
const lead = { role: 'lead', provider: 'gpt', account: 'default-gpt', model: 'custom-model', effort: 'high' };

// Adapted from app-balancer.test.js's "placement ranks accounts and respects provider policy" fixture.
async function fixture(changes = {}, readings = {}, signed = ['default-claude', 'default-gpt', 'gpt-two']) {
  const hub = new Hub({ stateDir: await makeDir('succession-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async () => ({ claude: { installed: true }, codex: { installed: true }, agy: { installed: true }, kimi: { installed: true }, pi: { installed: true }, accounts: signed.map((id) => ({ id, cli: id.includes('gpt') ? 'codex' : id.includes('gemini') ? 'agy' : id.includes('openrouter') ? 'pi' : 'claude', logged_in: true })) });
  hub.allThreads = async () => [];
  await settings.update(hub, (s) => { s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'two', plan: 'unknown', weight: 1, paused: false }); Object.assign(s, changes); });
  for (const [id, reading] of Object.entries(readings)) await usage.record(hub, { account: id, at: new Date().toISOString(), ...reading });
  return hub;
}

test('usage thresholds for both measured windows', () => {
  for (const window of ['five_hour', 'week']) {
    assert.deepEqual(policy.usageTrigger({ [window]: { used: 90, resets_at: future } }, { leave: 10 }, now), { trigger: true, window });
    assert.equal(policy.usageTrigger({ [window]: { used: 89.99, resets_at: future } }, { leave: 10 }, now).trigger, false);
  }
});
test('usage missing reset, expired reset and absent windows', () => {
  assert.equal(policy.usageTrigger({ week: { used: 90 } }, { leave: 10 }, now).trigger, true);
  for (const resets_at of [past, new Date(now).toISOString()]) assert.equal(policy.usageTrigger({ week: { used: 100, resets_at } }, { leave: 10 }, now).trigger, false);
  assert.equal(policy.usageTrigger({}, { leave: 10 }, now).trigger, false);
});
test('spend accounts never trigger', () => {
  assert.equal(policy.usageTrigger({ account: 'default-openrouter', week: { used: 100 } }, { leave: 10, accounts: [{ id: 'default-openrouter', provider: 'openrouter' }] }, now).trigger, false);
});
test('receipt support requires eligible connector and both machine protocols', () => {
  for (const provider of ['claude', 'gpt', 'gemini', 'kimi']) {
    assert.equal(policy.isReceiptCapableLead(provider, status), true);
    assert.equal(policy.isReceiptCapableLead(provider, { lead_input_protocol: 1 }), false);
    assert.equal(policy.isReceiptCapableLead(provider, { lead_succession: 1 }), false);
  }
  assert.equal(policy.isReceiptCapableLead('openrouter', status), false);
  assert.equal(policy.isReceiptCapableLead('pi', status), false);
});
test('approval validity and accepted build hold', () => {
  const card = { id: 'a', kind: 'approval', answered: false, ready: { ok: false } };
  const thread = { pinned: { approval: card } };
  const assessment = { approval_card: card, plan_status: 'approved', build_owner: false };
  assert.equal(policy.approvalHold(thread, assessment), true);
  card.ready.ok = true;
  assert.equal(policy.approvalHold(thread, assessment), true);
  card.answered = true; card.answered_action = 'start-building'; delete thread.pinned.approval;
  assert.equal(policy.approvalHold(thread, assessment), true);
  assert.equal(policy.approvalHold(thread, { ...assessment, plan_status: null }), true);
  assert.equal(policy.approvalHold(thread, { ...assessment, build_owner: true }), false);
  for (const plan_status of ['implementing', 'verifying', 'done', 'review', 'planning', 'ready-for-review']) assert.equal(policy.approvalHold(thread, { ...assessment, plan_status }), false);
  card.retracted_at = future;
  assert.equal(policy.approvalHold(thread, assessment), false);
  delete card.retracted_at; card.replaced = true;
  assert.equal(policy.approvalHold(thread, assessment), false);
  delete card.replaced; thread.pinned.approval = { id: 'new', kind: 'approval' };
  assert.equal(policy.approvalHold(thread, assessment), false);
  delete thread.pinned.approval; card.answered_action = 'talk';
  assert.equal(policy.approvalHold(thread, assessment), false);
});
test('approval holds without an assessment and for unknown plan status', () => {
  const open = { id: 'open', kind: 'approval', answered: false };
  assert.equal(policy.approvalHold({ pinned: { approval: open }, cards: [open] }), true);
  const accepted = { id: 'accepted', kind: 'approval', answered: true, answered_action: 'start-building' };
  assert.equal(policy.approvalHold({ pinned: {}, cards: [accepted] }), true);
});
test('open approval holds for an unexpected plan status', () => {
  const open = { id: 'open', kind: 'approval', answered: false };
  assert.equal(policy.approvalHold({ pinned: { approval: open }, cards: [open] }, { approval_card: open, plan_status: 'unexpected' }), true);
});
test('same provider ranking excludes outgoing, paused and limited accounts', async () => {
  const hub = await fixture({}, { 'default-gpt': { week: { used: 5, resets_at: future } } });
  const thread = { machine: 'hub', provider: 'gpt' };
  let choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
  assert.equal(choice.account.id, 'gpt-two'); assert.equal(choice.reason, 'same-model');
  assert.equal(choice.model, lead.model); assert.equal(choice.effort, lead.effort);
  await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-two').paused = true; });
  choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
  assert.equal(choice.provider, 'claude');
  await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-two').paused = false; });
  await usage.record(hub, { account: 'gpt-two', at: new Date().toISOString(), limited_until: future }, { limitOnly: true });
  choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
  assert.equal(choice.provider, 'claude');
});
test('ladder ignores pin and spend provider, and requires machine receipts', async () => {
  const hub = await fixture({ provider_orders: { lead: ['openrouter', 'claude', 'gpt'] } }, {}, ['default-openrouter', 'default-claude', 'default-gpt']);
  const thread = { machine: 'hub', provider: 'gpt' };
  assert.equal((await require('../app/balancer.js').choose(hub, thread, 'lead', 'top', { ignorePin: true })).provider, 'openrouter');
  const choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
  assert.equal(choice.provider, 'claude'); assert.equal(choice.reason, 'ladder'); assert.ok(choice.model);
  assert.equal((await policy.chooseSuccessor(hub, thread, lead, { machineStatus: { lead_input_protocol: 1 }, now })).none, true);
});
test('no eligible candidate', async () => {
  const hub = await fixture({}, {}, ['default-gpt']);
  assert.equal((await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gpt' }, lead, { machineStatus: status, now })).none, true);
});
test('attempt requires ordinary lead, deliverable queue, no approval and usage or owned limit', () => {
  const thread = { pinned: {} }, reading = { week: { used: 90 } };
  const opts = { reading, settings: { leave: 10 }, machineStatus: status, queueDeliverable: true, now };
  assert.equal(policy.shouldAttempt(thread, lead, opts).attempt, true);
  assert.equal(policy.shouldAttempt(thread, lead, { ...opts, queueDeliverable: false }).attempt, false);
  for (const flag of ['assistant', 'project_lead', 'package']) assert.equal(policy.shouldAttempt({ ...thread, [flag]: true }, lead, opts).attempt, false);
  const card = { id: 'a', kind: 'approval', ready: { ok: false } };
  assert.equal(policy.shouldAttempt({ pinned: { approval: card } }, lead, { ...opts, assessment: { approval_card: card, plan_status: 'approved' } }).attempt, false);
  assert.equal(policy.shouldAttempt({ ...thread, _succession: { limit_owned: { limited_until: future } } }, lead, { ...opts, reading: null }).attempt, true);
  assert.equal(policy.shouldAttempt({ ...thread, _succession: { limit_owned: { limited_until: past } } }, lead, { ...opts, reading: null }).attempt, false);
  assert.equal(policy.shouldAttempt(thread, { ...lead, provider: 'openrouter' }, opts).attempt, false);
});
test('an Antigravity lead keeps its saved pool, else its bound model family, never current pins', () => {
  assert.equal(policy.leadQuotaPool({ provider: 'gemini', quota_pool: 'gemini', model: 'claude-sonnet-5' }), 'gemini');
  assert.equal(policy.leadQuotaPool({ cli: 'agy', model: 'claude-sonnet-5' }), 'third-party');
  assert.equal(policy.leadQuotaPool({ provider: 'gemini', model: 'gpt-6' }), 'third-party');
  assert.equal(policy.leadQuotaPool({ provider: 'gemini', model: 'gemini-3-pro' }), 'gemini');
  assert.equal(policy.leadQuotaPool({ provider: 'gemini', model: 'auto' }), null);
  assert.equal(policy.leadQuotaPool({ provider: 'gemini', quota_pool: 'bogus', model: 'custom-alias' }), null);
  assert.equal(policy.leadQuotaPool({ provider: 'claude', quota_pool: 'gemini', model: 'gemini-3-pro' }), null);
});
test('a ladder choice of an Antigravity entry uses the split-aware selection, not a generic model lookup', async t => {
  const hub = await fixture({}, {}, ['default-gpt']);
  const balancer = require('../app/balancer.js');
  const sessions = require('../app/sessions.js');
  const calls = [];
  t.mock.method(balancer, 'choose', async (_hub, _thread, role, tier, constraints) => {
    calls.push({ role, tier, constraints });
    return { provider: 'gemini', account: { id: 'default-gemini' }, slot: 'heavy', selection_key: 'gemini-third-party',
      quota_pool: 'third-party', model: 'claude-sonnet-5', effort: 'medium', sign_in_generation: 'g1' };
  });
  t.mock.method(sessions, 'resolveModel', async () => assert.fail('the Gemini cell must not name a third-party successor'));
  const choice = await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gpt' }, lead, { machineStatus: status, now });
  assert.deepEqual(choice, { account: { id: 'default-gemini' }, provider: 'gemini', model: 'claude-sonnet-5', effort: 'medium',
    quota_pool: 'third-party', sign_in_generation: 'g1', reason: 'ladder' });
  assert.equal(calls[0].constraints.ignorePin, true);
  assert.equal(calls[0].constraints.quota_pool, undefined, 'ordinary succession keeps its cross-provider ladder');
});
test('a pooled choice stays in its entry and reports the pool wait', async t => {
  const hub = await fixture({}, {}, ['default-gpt']);
  const balancer = require('../app/balancer.js');
  const calls = [];
  let reply = { wait: { provider: 'gemini', quota_pool: 'third-party', reason: 'third-party quota is stale' } };
  t.mock.method(balancer, 'choose', async (_hub, _thread, _role, _tier, constraints) => { calls.push(constraints); return reply; });
  const source = { provider: 'gemini', cli: 'agy', account: 'default-gemini', model: 'claude-sonnet-5', quota_pool: 'third-party' };
  const waiting = await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gemini' }, source, { machineStatus: status, quotaPool: 'third-party', pinned: true, now });
  assert.equal(waiting.none, true);
  assert.equal(waiting.reason, 'third-party quota is stale');
  assert.deepEqual([calls[0].quota_pool, calls[0].ignorePin], ['third-party', false]);
  // A selection from the other entry is never accepted for this pool.
  reply = { provider: 'gemini', account: { id: 'default-gemini' }, quota_pool: 'gemini', model: 'gemini-3-pro', effort: 'high' };
  assert.equal((await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gemini' }, source, { machineStatus: status, quotaPool: 'third-party', now })).none, true);
  reply = { provider: 'gemini', account: { id: 'default-gemini' }, quota_pool: 'third-party', model: 'claude-sonnet-5', effort: 'high', sign_in_generation: 'g2' };
  const chosen = await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gemini' }, source, { machineStatus: status, quotaPool: 'third-party', now });
  assert.deepEqual([chosen.reason, chosen.quota_pool, chosen.model, chosen.sign_in_generation], ['pool', 'third-party', 'claude-sonnet-5', 'g2']);
});
test('an Antigravity predecessor does not keep its model on a ranked Gemini account', async t => {
  const hub = await fixture({}, {}, ['default-gemini', 'default-claude']);
  const balancer = require('../app/balancer.js');
  t.mock.method(balancer, 'choose', async () => ({ provider: 'claude', account: { id: 'default-claude' }, slot: 'heavy' }));
  const source = { role: 'lead', provider: 'gemini', cli: 'agy', account: 'default-gemini', model: 'claude-sonnet-5', quota_pool: 'third-party' };
  const choice = await policy.chooseSuccessor(hub, { machine: 'hub', provider: 'gemini' }, source, { machineStatus: status, excludeAccounts: [], now });
  assert.equal(choice.provider, 'claude');
  assert.equal(choice.reason, 'ladder');
});

test('successor skips a blocked same-provider account and reports a start-problem wait', async () => {
  const hub = await fixture({ lead_order: ['gpt', 'claude'] });
  const thread = { machine: 'hub', project: '/project', provider: 'gpt', sessions: [{ ...lead, name: 'source', transport: 'native', native_runtime: { required: true } }] };
  let clis = ['codex', 'claude'];
  hub.call = async () => ({
    claude: { installed: true, version: '2.1.358 (Claude Code)', tool_observation: 'ready' },
    codex: { installed: true, version: 'codex-cli 0.170.0', tool_observation: 'ready' },
    accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: true }, { id: 'gpt-two', cli: 'codex', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }],
    native_starts: { projects: { '/project': { lead: { required: true, clis } } } },
  });
  try {
    usage.clearCache(hub);
    const choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
    assert.equal(choice.provider, 'claude');
    clis = ['codex'];
    usage.clearCache(hub);
    const wait = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
    assert.equal(wait.none, true);
    assert.equal(wait.wait.kind, 'start_problem');
    assert.ok(wait.wait.problems.some(problem => problem.provider === 'gpt'));
  } finally { await hub.close(); }
});

test('successor uses the real placement after checking blocked programs', async t => {
  const hub = await fixture({}, {}, []);
  t.after(() => hub.close());
  const problems = require('../app/start-problems.js');
  const balancer = require('../app/balancer.js');
  const sessions = require('../app/sessions.js');
  t.mock.method(problems, 'startProblem', (_status, _start, provider) => provider === 'gpt' ? { cause: 'too_old' } : null);
  const thread = { machine: 'hub', provider: 'gpt', sessions: [{ ...lead, name: 'source', transport: 'native' }] };
  const calls = [];
  t.mock.method(balancer, 'choose', async (_hub, candidate, _role, _tier, constraints) => {
    calls.push({ candidate, preview: constraints.preview });
    return constraints.preview
      ? { provider: 'gpt', account: { id: 'preview' }, slot: 'heavy' }
      : { provider: 'claude', account: { id: 'actual' }, slot: 'heavy', note: 'Codex skipped.' };
  });
  t.mock.method(sessions, 'resolveModel', async () => ({ model: 'real-model', effort: 'high' }));
  const choice = await policy.chooseSuccessor(hub, thread, lead, { machineStatus: status, now });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].preview, true);
  assert.notEqual(calls[0].candidate, thread);
  assert.equal(calls[1].candidate, thread);
  assert.equal(calls[1].preview, undefined);
  assert.equal(choice.account.id, 'actual');
  assert.equal(choice.note, 'Codex skipped.');
});

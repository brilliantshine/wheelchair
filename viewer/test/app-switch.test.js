'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const balancer = require('../app/balancer.js');
const { chooseSwitch } = balancer;
const sessions = require('../app/sessions.js');
const leadRecovery = require('../app/lead-recovery.js');
const quiet = require('../app/quiet.js');
const { makeDir } = require('./helpers/server.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');
const carry = '[wc:context switch] Your account hit its usage limit, so this conversation was moved to another account. Carry on from where you stopped.';
const future = () => new Date(Date.now() + 3600000).toISOString();
async function fixture(provider = 'claude', extra = true) {
  const hub = new Hub({ stateDir: await makeDir('switch-') }); await hub.state.init();
  const calls = [], submits = [];
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async (machine, path, method, body) => {
    if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(path)) throw Object.assign(new Error('not found'), { status: 404 });
    calls.push({ path, body });
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(path)) {
      throw Object.assign(new Error('not found'), { status: 404 });
    }
    if (path === '/v1/status') return { claude: { installed: true }, codex: { installed: true }, agy: { installed: true }, accounts: [{ id: `default-${provider}`, cli: provider === 'gpt' ? 'codex' : provider === 'gemini' ? 'agy' : 'claude', logged_in: true }, ...(extra ? [{ id: 'second', cli: provider === 'gpt' ? 'codex' : provider === 'gemini' ? 'agy' : 'claude', logged_in: true }] : [])] };
    if (path.endsWith('/submit')) { submits.push(withoutAppTrailer(body.text)); return {}; }
    return { accepted: true };
  };
  await settings.update(hub, s => { if (extra) s.accounts.push({ id: 'second', provider, name: 'Second', plan: 'unknown', weight: 1, paused: false }); s.held_back.worker = false; s.assistant = 'on'; });
  const target = { name: 'agent', role: 'lead', provider, account: `default-${provider}`, model: 'saved-model', live: true, ready: true, turn_ended: false, queue: [] };
  const thread = { id: 'switchtest', project: '/tmp/project', machine: 'hub', sessions: [target], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  return { hub, calls, submits, thread, target };
}
async function current(c) { return (await c.hub.thread(c.thread.id)).sessions[0]; }
async function waitFor(fn) { for (let i = 0; i < 300; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 20)); } throw new Error('timed out'); }
async function protectedDestinationFixture() {
  const c = await fixture('gpt');
  c.thread.sessions[0].pane_generation = 1;
  c.hub.queueRetryInterval = 1;
  await c.hub.save(c.thread);
  const downgrade = () => c.hub.event({
    thread_id: c.thread.id, session: 'agent', type: 'turn-ended', pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });
  const pauseDestination = () => settings.update(c.hub, value => {
    value.accounts.find(account => account.id === 'second').paused = true;
  });
  return { ...c, downgrade, pauseDestination };
}

test('an account paused during protected request persistence is skipped before dispatch', async () => {
  const c = await protectedDestinationFixture();
  const save = c.hub.save.bind(c.hub);
  let pausedBeforeDispatch = false;
  c.hub.save = async thread => {
    await save(thread);
    if (!pausedBeforeDispatch && thread.sessions[0].recovery?.attempt?.state === 'pending_dispatch') {
      await c.pauseDestination();
      pausedBeforeDispatch = true;
    }
  };
  await c.downgrade();
  await waitFor(() => pausedBeforeDispatch);
  await c.hub.withThread(c.thread.id, async () => {});
  assert.deepEqual(c.calls.filter(call => call.path.endsWith('/switch')), []);
  assert.ok((await current(c)).recovery);
  assert.equal((await current(c)).account, 'default-gpt');
});

test('fresh hub looks up the unaccepted recovery ID and skips its newly paused account', async () => {
  const c = await protectedDestinationFixture();
  const baseCall = c.hub.call;
  c.hub.call = async (...args) => {
    const result = await baseCall(...args);
    if (args[2] === 'POST' && args[1].endsWith('/switch')) throw new Error('lost reply before acceptance');
    return result;
  };
  await c.downgrade();
  let attempt;
  await waitFor(async () => {
    attempt = (await current(c)).recovery?.attempt;
    return attempt?.state === 'ambiguous';
  });
  await c.pauseDestination();
  const restarted = new Hub({ stateDir: c.hub.state.dir, queueRetryInterval: 1 });
  await restarted.state.init();
  restarted.machines = c.hub.machines;
  const lookedUp = [];
  restarted.call = async (machine, endpoint, method, body) => {
    if (method === 'GET' && endpoint.includes('/switch/')) {
      lookedUp.push(endpoint.split('/').at(-1));
      throw Object.assign(new Error('unknown switch'), { status: 404 });
    }
    return baseCall(machine, endpoint, method, body);
  };
  await waitFor(async () => {
    await sessions.retryQueues(restarted);
    return lookedUp.length > 0;
  });
  assert.deepEqual(lookedUp, [attempt.id]);
  assert.equal(c.calls.filter(call => call.path.endsWith('/switch')).length, 1);
  const [lead] = (await restarted.thread(c.thread.id)).sessions;
  assert.equal(lead.account, 'default-gpt');
  assert.equal(lead.recovery.attempt, null);
});

test('previous-pane completion and duplicate readiness leave the replacement turn and queue intact', async () => {
  const c = await fixture('gpt');
  const thread = await c.hub.thread(c.thread.id);
  const target = thread.sessions[0];
  Object.assign(target, { account: 'second', pane_generation: 3, turn_ended: false });
  target.last_switch = {
    id: 'new-switch', from: 'default-gpt', to: 'second', source_generation: 2,
    dest_generation: 3, confirmed: true, model: target.model, effort: 'high',
  };
  target.completed_switch_ids = ['old-switch', 'new-switch'];
  target.queue.push({ text: 'wait for the new turn', source: 'user', at: new Date().toISOString() });
  await c.hub.save(thread);

  await c.hub.event({ thread_id: thread.id, session: target.name, type: 'turn-ended', pane_generation: 2 });
  assert.equal((await current(c)).turn_ended, false);
  assert.deepEqual(c.submits, []);
  await c.hub.event({ thread_id: thread.id, session: target.name, type: 'ready', switch_id: 'old-switch', pane_generation: 2 });
  assert.equal((await current(c)).pane_generation, 3);
  assert.equal((await current(c)).queue[0].text, 'wait for the new turn');
});
for (const provider of ['claude', 'gpt']) test(`${provider} switches and carries on before held messages`, async () => {
  const c = await fixture(provider); const limit = future();
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: provider === 'gpt' ? 'turn-ended' : 'limit-hit', ...(provider === 'gpt' ? { reading: { account: 'default-gpt', at: new Date().toISOString(), limited_until: limit }, 'last-assistant-message': 'partial' } : { limited_until: limit }) });
  await waitFor(async () => (await current(c)).account === 'second');
  let thread = await c.hub.thread(c.thread.id), target = thread.sessions[0];
  assert.deepEqual(thread._assistant_notices, []);
  assert.equal(target.switches.length, 1); assert.equal(target.switches[0].from, `default-${provider}`);
  const request = c.calls.find(x => x.path.endsWith('/switch'));
  assert.deepEqual(request.body, { switch_id: target.switching.id, account: { id: 'second', dir: '~/.wheelchair/accounts/second' }, model: 'saved-model', project: 'project', project_dir: '/tmp/project' });
  await sessions.enqueue(c.hub, thread, 'agent', 'held one');
  thread = await c.hub.thread(c.thread.id); await sessions.enqueue(c.hub, thread, 'agent', 'held two');
  assert.deepEqual(c.submits, []);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: target.switching.id });
  assert.deepEqual(c.submits, [carry]);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'turn-ended' });
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'turn-ended' });
  assert.deepEqual(c.submits, [carry, 'held one', 'held two']);
  assert.deepEqual((await c.hub.thread(c.thread.id))._assistant_notices, []);
});
test('no alternate and other providers retain the limit hold', async () => {
  for (const provider of ['claude', 'gemini']) {
    const c = await fixture(provider, false), limit = future();
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: limit });
    let thread = await c.hub.thread(c.thread.id); assert.equal(thread.sessions[0].limited_until, limit);
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: future() });
    thread.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString(); await c.hub.save(thread); await sessions.releaseLimits(c.hub);
    assert.deepEqual(c.submits, ['Continue.']); assert.equal(c.calls.some(x => x.path.endsWith('/switch')), false);
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: future() });
    assert.deepEqual((await c.hub.thread(c.thread.id))._assistant_notices, []);
  }
});

test('a delivery after an expired hold and a new limit give no notice', async () => {
  const c = await fixture('gemini', false);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: future() });
  let thread = await c.hub.thread(c.thread.id);
  thread.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString();
  thread.sessions[0].turn_ended = true;
  await c.hub.save(thread);
  await sessions.enqueue(c.hub, thread, 'agent', 'ordinary message');
  thread = await c.hub.thread(c.thread.id);
  assert.deepEqual(c.submits, ['ordinary message']);
  assert.equal(thread.sent.at(-1).to, 'agent');
  assert.ok(Date.parse(thread.sent.at(-1).at) > Date.parse(thread.sessions[0].limited_until));
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: future() });
  assert.deepEqual((await c.hub.thread(c.thread.id))._assistant_notices, []);
});

// Claude limit-hit never reaches report delivery; its worker case covers the switch.
// The GPT reviewer case exercises report suppression on a limited turn-ended.
for (const [provider, role] of [['gpt', 'worker'], ['claude', 'worker'], ['gpt', 'reviewer']]) test(`${provider} ${role} does not report a limited turn to its starter`, async () => {
  const c = await fixture(provider), limit = future();
  const thread = await c.hub.thread(c.thread.id);
  Object.assign(thread.sessions[0], { role, started_by: 'starter', owes_reply: true });
  thread.sessions.push({ name: 'starter', role: 'sub-lead', live: true, ready: true, turn_ended: true, queue: [] });
  await c.hub.save(thread);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: provider === 'gpt' ? 'turn-ended' : 'limit-hit', 'last-assistant-message': 'A completed report', ...(provider === 'gpt' ? { reading: { account: 'default-gpt', at: new Date().toISOString(), limited_until: limit } } : { limited_until: limit }) });
  await waitFor(async () => (await current(c)).account === 'second');
  const after = await c.hub.thread(c.thread.id);
  assert.ok(after.sessions[0].switching);
  assert.deepEqual(after.sessions[1].queue, []);
  assert.deepEqual(c.submits, []);
  assert.equal(after.cards.some(card => card.kind === 'result'), false);
});
test('gemini holds even with another signed-in account', async () => {
  const c = await fixture('gemini'), limit = future();
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: limit });
  const target = await current(c);
  assert.equal(target.limited_until, limit);
  assert.equal(target.switching, undefined);
  assert.equal(c.calls.some(x => x.path.endsWith('/switch')), false);
});
test('quiet sweep holds reminders during a switch and sends them afterward', async () => {
  const c = await fixture();
  let thread = await c.hub.thread(c.thread.id);
  Object.assign(thread.sessions[0], { role: 'worker', started_by: 'starter', owes_reply: true, turn_ended: true, quiet_check_at: new Date(Date.now() - 1000).toISOString(), switching: { id: 'switch', to: 'second' } });
  thread.sessions.push({ name: 'starter', role: 'sub-lead', live: true, ready: true, turn_ended: true, queue: [] });
  await c.hub.save(thread);
  await quiet.checkQuiet(c.hub);
  thread = await c.hub.thread(c.thread.id);
  assert.deepEqual(thread.sessions.map(s => s.queue), [[], []]);
  assert.deepEqual(c.submits, []);
  assert.equal(thread.sessions[0].quiet_stage || 0, 0);
  delete thread.sessions[0].switching; await c.hub.save(thread);
  await quiet.checkQuiet(c.hub);
  assert.match(c.submits.join(' '), /Your turn ended without a result or a question/);
});
test('matching failures restore hold and unrelated callbacks are ignored', async () => {
  const c = await fixture(); const limit = future();
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: limit });
  await waitFor(async () => (await current(c)).account === 'second');
  const id = (await current(c)).switching.id;
  for (const type of ['ready', 'switch-failed']) await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type, switch_id: 'other' });
  assert.equal((await current(c)).switching.id, id);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'switch-failed', switch_id: id });
  const target = await current(c); assert.equal(target.account, 'default-claude'); assert.equal(target.limited_until, limit); assert.equal(target.switching, undefined);
});
test('selector respects reserve and preflight retry', async () => {
  const c = await fixture('gpt');
  await settings.update(c.hub, s => { s.accounts.push({ id: 'third', provider: 'gpt', name: 'Third', plan: 'unknown', weight: 1, paused: false }); });
  const oldCall = c.hub.call; c.hub.call = async (...args) => { if (args[1] === '/v1/status') { const value = await oldCall(...args); value.accounts.push({ id: 'third', cli: 'codex', logged_in: true }); return value; } if (args[1] === '/v1/preflight' && args[3].dir === '~/.wheelchair/accounts/second') throw Error('preflight'); return oldCall(...args); };
  await usage.record(c.hub, { account: 'default-gpt', at: new Date().toISOString(), limited_until: future() });
  for (const role of ['lead', 'mapper', 'designer', 'reviewer']) assert.equal((await chooseSwitch(c.hub, c.thread, { provider: 'gpt', role })).account.id, 'third');
  const thread = await c.hub.thread(c.thread.id); thread.sessions[0].switching = { id: 'x', to: 'third', at: new Date().toISOString() }; thread.sessions[0].owes_reply = true; thread.sessions[0].role = 'worker'; thread.sessions[0].started_by = 'starter'; thread.sessions[0].turn_ended = true;
  quiet.arm(c.hub, thread.sessions[0]); assert.equal(thread.sessions[0].quiet_check_at, undefined); assert.equal(quiet.isQuiet(thread, thread.sessions[0]), false);
});
test('refused and unreachable switch requests restore the old hold', async () => {
  for (const refused of [true, false]) {
    const c = await fixture(), limit = future(), original = c.hub.call; let attempts = 0;
    c.hub.call = async (...args) => { if (args[1].endsWith('/switch')) { attempts++; const e = new Error('failed'); if (refused) e.status = 404; throw e; } return original(...args); };
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: limit });
    await waitFor(async () => !(await current(c)).switching);
    let thread = await c.hub.thread(c.thread.id); assert.equal(thread.sessions[0].account, 'default-claude'); assert.equal(thread.sessions[0].limited_until, limit); assert.equal(attempts, refused ? 1 : 3);
    thread.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString(); await c.hub.save(thread); await sessions.releaseLimits(c.hub); assert.deepEqual(c.submits, ['Continue.']);
  }
});
test('lead reserve holds a worker back', async () => {
  const c = await fixture();
  await settings.update(c.hub, s => { s.lead_order = ['claude']; s.margin = 90; s.held_back.worker = true; });
  await usage.record(c.hub, { account: 'default-claude', at: new Date().toISOString(), limited_until: future(), week: { used: 70, resets_at: future() } });
  await usage.record(c.hub, { account: 'second', at: new Date().toISOString(), week: { used: 70, resets_at: future() } });
  assert.equal(await chooseSwitch(c.hub, c.thread, { provider: 'claude', role: 'worker' }), null);
  assert.equal((await chooseSwitch(c.hub, c.thread, { provider: 'claude', role: 'lead' })).account.id, 'second');
});

test('forecast holds the immediate worker switch; the original session expiry still continues it', async (t) => {
  const now = Date.now(), hour = 3600000, at = ms => new Date(ms).toISOString();
  t.mock.timers.enable({ apis: ['Date'], now });
  const c = await fixture('claude');
  await settings.update(c.hub, s => { s.lead_order = ['claude']; s.margin = 30; s.notify_below = 40; s.held_back.worker = true; });
  const reset = at(now + 10 * hour);
  for (const [ago, used] of [[9.1, 31], [7.6, 37], [6.1, 43], [4.6, 49], [3.1, 55], [1.6, 61], [0.1, 67]]) {
    await usage.recordProbe(c.hub, { account: 'default-claude', at: at(now - ago * hour), week: { used, resets_at: reset } }, { publishCurrent: false });
  }
  await usage.record(c.hub, { account: 'second', at: at(now - hour), week: { used: 67, resets_at: reset } });
  let thread = await c.hub.thread(c.thread.id); thread.sessions[0].role = 'worker'; await c.hub.save(thread);
  const sessionLimit = at(now + hour), probeLimit = at(now + 3 * hour);
  await usage.recordProbe(c.hub, { account: 'default-claude', at: at(now), limited_until: probeLimit }, { publishCurrent: false });
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: sessionLimit });
  assert.equal((await current(c)).limited_until, sessionLimit);
  assert.equal((await usage.placementReadings(c.hub))['default-claude'].limited_until, probeLimit);
  assert.equal(c.calls.some(x => x.path.endsWith('/switch')), false);
  t.mock.timers.setTime(now + hour);
  await sessions.releaseLimits(c.hub);
  assert.deepEqual(c.submits, ['Continue.']);
  assert.equal(c.calls.some(x => x.path.endsWith('/switch')), false);
  assert.equal((await usage.placementReadings(c.hub))['default-claude'].limited_until, probeLimit);
});

async function gptProtectedFixture(t, { extra = true, model = 'gpt-6.1-sol', effort = 'high', extraAccounts = [] } = {}) {
  const hub = new Hub({ stateDir: await makeDir('switch-prot-') });
  hub.queueRetryInterval = 20;
  await hub.state.init();
  const calls = [], submits = [];
  const switchStates = new Map();
  const submitStates = new Map();
  const recoveryLimits = [];
  const recoveryReadings = new Map();
  let chooseRecoveryImpl = async (_hub, _thread, target, opts) => {
    if (opts?.destination) {
      const r = recoveryReadings.get(opts.destination);
      if (r && r.ordinary_allowed === false) return null;
      return { account: { id: opts.destination } };
    }
    const candidates = ['default-gpt', ...(extra ? ['second'] : []), ...extraAccounts];
    for (const id of candidates) {
      if (id === opts?.source) continue;
      const r = recoveryReadings.get(id);
      if (r?.limited_until && Date.parse(r.limited_until) > Date.now()) continue;
      if (r && (r.ordinary_allowed === false || r.ordinary_allowed === null)) continue;
      return { account: { id } };
    }
    if (opts?.source) {
      const r = recoveryReadings.get(opts.source);
      if (r && r.ordinary_allowed === true && Date.parse(r.at) > Date.parse(opts.since || 0) && !(r.limited_until && Date.parse(r.limited_until) > Date.now())) {
        return { account: { id: opts.source } };
      }
    }
    return null;
  };

  const origRecordRecoveryLimit = usage.recordRecoveryLimit;
  const origRecoveryReading = usage.recoveryReading;
  const origChooseRecovery = balancer.chooseRecovery;
  usage.recordRecoveryLimit = async (_hub, rec) => {
    recoveryLimits.push(rec);
    const prev = recoveryReadings.get(rec.account) || {};
    recoveryReadings.set(rec.account, { ...prev, ...rec });
  };
  usage.recoveryReading = async (_hub, account) => recoveryReadings.get(account) || null;
  balancer.chooseRecovery = (...args) => chooseRecoveryImpl(...args);
  t.after(() => {
    usage.recordRecoveryLimit = origRecordRecoveryLimit;
    usage.recoveryReading = origRecoveryReading;
    balancer.chooseRecovery = origChooseRecovery;
  });

  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async (_machine, reqPath, method, body) => {
    calls.push({ path: reqPath, method, body });
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(reqPath)) {
      throw Object.assign(new Error('not found'), { status: 404 });
    }
    if (reqPath === '/v1/status') {
      return {
        codex: { installed: true },
        accounts: [
          { id: 'default-gpt', cli: 'codex', logged_in: true },
          ...(extra ? [{ id: 'second', cli: 'codex', logged_in: true }] : []),
          ...extraAccounts.map((id) => ({ id, cli: 'codex', logged_in: true })),
        ],
      };
    }
    if (reqPath.endsWith('/submit')) {
      // `calls` keeps the dispatched body; `submits` compares the input without the app trailer.
      submits.push({ ...body, text: withoutAppTrailer(body.text) });
      submitStates.set(body.submit_id, { id: body.submit_id, state: 'running' });
      return { submission: { id: body.submit_id, state: 'running' } };
    }
    if (reqPath.includes('/submit/')) {
      const id = decodeURIComponent(reqPath.split('/submit/')[1]);
      const sub = submitStates.get(id);
      if (!sub) { const err = new Error('not found'); err.status = 404; throw err; }
      return { submission: sub };
    }
    if (reqPath.includes('/switch/')) {
      const id = decodeURIComponent(reqPath.split('/switch/')[1]);
      const st = switchStates.get(id);
      if (!st) { const err = new Error('not found'); err.status = 404; throw err; }
      return st;
    }
    if (reqPath.endsWith('/switch')) {
      switchStates.set(body.switch_id, { state: 'running' });
      return { accepted: true };
    }
    return { ok: true };
  };

  await settings.update(hub, (s) => {
    if (extra) s.accounts.push({ id: 'second', provider: 'gpt', name: 'Second', plan: 'unknown', weight: 1, paused: false });
    for (const id of extraAccounts) s.accounts.push({ id, provider: 'gpt', name: id, plan: 'unknown', weight: 1, paused: false });
    s.held_back.worker = false;
    s.assistant = 'on';
    s.project_leads = 'on';
  });

  const target = {
    name: 'agent',
    role: 'lead',
    provider: 'gpt',
    cli: 'codex',
    account: 'default-gpt',
    model,
    effort,
    pane_generation: 1,
    live: true,
    ready: true,
    turn_ended: false,
    queue: [],
  };
  const thread = { id: 'prot-thread', project: '/tmp/project', machine: 'hub', sessions: [target], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  return {
    hub,
    calls,
    submits,
    thread,
    target,
    switchStates,
    submitStates,
    recoveryLimits,
    recoveryReadings,
    setChooseRecovery: (fn) => { chooseRecoveryImpl = fn; },
  };
}

test('protected recovery switches to second account, blocks sendNow/compaction while held, and deduplicates ready', async (t) => {
  const c = await gptProtectedFixture(t, { effort: 'xhigh' });
  await sessions.enqueue(c.hub, c.thread, 'agent', 'queued before', 'user', false, { deliver: false });

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', effort: 'medium', source_effort: 'high', account: 'default-gpt', generation: 1 },
  });

  await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
  const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
  assert.equal(swCall.body.protected, true);
  assert.equal(swCall.body.from, 'default-gpt');
  assert.equal(swCall.body.source_generation, 1);
  assert.equal(swCall.body.model, 'gpt-6.1-sol');
  assert.equal(swCall.body.effort, 'xhigh');
  assert.equal(swCall.body.account.id, 'second');

  // While held, sendNow is refused with 409 and compaction is suppressed.
  let thread = await c.hub.thread(c.thread.id);
  const queuedAt = thread.sessions[0].queue[0].at;
  await assert.rejects(() => sessions.sendNow(c.hub, thread, queuedAt), (err) => err.status === 409);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'turn-ended', context_tokens: 999999 });
  assert.equal(c.calls.some((x) => x.path.endsWith('/compact')), false);

  const swId = swCall.body.switch_id;
  c.switchStates.set(swId, { state: 'done', pane_generation: 2, model: 'gpt-6.1-sol', effort: 'xhigh' });

  // Deliver ready event twice + run retryQueues lookup; only one continuation is queued/sent.
  await c.hub.event({ thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: swId, pane_generation: 2, model: 'gpt-6.1-sol', effort: 'xhigh' });
  await c.hub.event({ thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: swId, pane_generation: 2, model: 'gpt-6.1-sol', effort: 'xhigh' });
  await waitFor(async () => {
    await sessions.retryQueues(c.hub);
    return c.submits.length && (await current(c)).active_submit_id;
  });

  thread = await c.hub.thread(c.thread.id);
  assert.equal(thread.sessions[0].account, 'second');
  assert.equal(thread.sessions[0].pane_generation, 2);
  assert.equal(thread.sessions[0].recovery, undefined);
  assert.equal(c.submits.length, 1);
  assert.match(c.submits[0].text, /^\[wc:context switch\].*moved to another account.*gpt-6\.1-sol/);

  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'turn-ended', submission: { id: c.submits[0].submit_id, state: 'done' } });
  assert.equal(c.submits.length, 2);
  assert.equal(c.submits[1].text, 'queued before');
});

test('a terminal receipt for the recovery continuation releases the next queued message', async t => {
  const c = await gptProtectedFixture(t, { effort: 'high' });
  await sessions.enqueue(c.hub, c.thread, 'agent', 'next queued message', 'user', false, { deliver: false });
  const baseCall = c.hub.call;
  const continuationIds = [];
  c.hub.call = async (machine, path, method, body) => {
    if (method === 'POST' && path.endsWith('/submit') && body.text.startsWith('[wc:context switch]')) {
      continuationIds.push(body.submit_id);
      if (continuationIds.length === 1) throw new Error('continuation acknowledgement lost');
      return { ok: true, duplicate: true, submission: { id: body.submit_id, state: 'done' } };
    }
    return baseCall(machine, path, method, body);
  };
  await c.hub.event({
    thread_id: c.thread.id, session: 'agent', type: 'turn-ended', pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });
  await waitFor(() => c.calls.some(call => call.path.endsWith('/switch')));
  const { switch_id } = c.calls.find(call => call.path.endsWith('/switch')).body;
  await c.hub.event({
    thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id,
    pane_generation: 2, model: 'gpt-6.1-sol', effort: 'high',
  });
  await waitFor(async () => continuationIds.length > 0 && Boolean((await current(c)).delivery_error));
  assert.equal(continuationIds.length, 1);
  await sessions.retryQueues(c.hub);
  assert.deepEqual(continuationIds, [continuationIds[0], continuationIds[0]]);
  assert.equal((await current(c)).turn_ended, true);
  assert.equal((await current(c)).active_submit_id, undefined);
  await waitFor(async () => {
    await sessions.retryQueues(c.hub);
    return (await c.hub.thread(c.thread.id)).sent.some(entry => entry.text === 'next queued message');
  });
  assert.deepEqual(c.submits.map(submission => submission.text), ['next queued message']);
  const done = await c.hub.thread(c.thread.id);
  assert.equal(done.sent.filter(entry => entry.submit_id === continuationIds[0]).length, 1);
});

test('ordinary reset timer ignores reserve bucket and retries on ordinary reset', async (t) => {
  const c = await gptProtectedFixture(t, { extra: false });
  const reserveFuture = new Date(Date.now() + 7200_000).toISOString();
  const ordinaryPast = new Date(Date.now() - 1000).toISOString();

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    reading: { account: 'default-gpt', at: new Date().toISOString(), quota_bucket: 'reserve', limited_until: reserveFuture },
    model_evidence: { model: 'gpt-reserve', account: 'default-gpt', generation: 1 },
  });

  await waitFor(async () => Boolean((await current(c)).recovery?.retry_at));
  let s = await current(c);
  assert.notEqual(s.limited_until, reserveFuture);
  assert.equal(c.calls.some((x) => x.path.endsWith('/switch')), false);

  // Even if limited_until expires while ordinary_allowed is false or null, no Continue. or switch is dispatched.
  s.limited_until = ordinaryPast;
  s.recovery.retry_at = ordinaryPast;
  const thread = await c.hub.thread(c.thread.id);
  thread.sessions[0] = s;
  await c.hub.save(thread);
  c.recoveryReadings.set('default-gpt', { account: 'default-gpt', at: new Date().toISOString(), ordinary_allowed: false });
  await sessions.releaseLimits(c.hub);
  assert.deepEqual(c.submits, []);
  assert.equal(c.calls.some((x) => x.path.endsWith('/switch')), false);

  // When a live sole-account probe reports ordinary_allowed: true newer than since, same-account relaunch runs.
  c.recoveryReadings.set('default-gpt', { account: 'default-gpt', at: new Date(Date.now() + 5000).toISOString(), ordinary_allowed: true });
  s = await current(c);
  s.limited_until = ordinaryPast;
  s.recovery.retry_at = ordinaryPast;
  const t2 = await c.hub.thread(c.thread.id);
  t2.sessions[0] = s;
  await c.hub.save(t2);
  await sessions.releaseLimits(c.hub);

  const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
  assert.ok(swCall);
  assert.equal(swCall.body.account.id, 'default-gpt');
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: swCall.body.switch_id, pane_generation: 2, model: 'gpt-6.1-sol', effort: 'high' });
  assert.match(c.submits[0].text, /relaunched on the same account/);
});

test('delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409', async (t) => {
  const c = await gptProtectedFixture(t);
  const baseCall = c.hub.call;
  let enrollmentId = 'enroll-1';
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath === '/v1/lead-input/agent' && method === 'GET') {
      return { protocol: 1, enrolled: true, enrollment_id: enrollmentId, pane_generation: 1, account: 'default-gpt', session_instance: 'inst-1', turn_id: 'older-turn-1', idle_boundary: null };
    }
    if (reqPath === '/v1/lead-input/agent/enroll' && method === 'POST') {
      enrollmentId = body.enrollment_id;
      return { protocol: 1, enrolled: true, enrollment_id: enrollmentId, pane_generation: 1, account: 'default-gpt', session_instance: 'inst-1' };
    }
    if (reqPath === '/v1/lead-input/agent/submit' && method === 'POST') {
      c.calls.push({ path: reqPath, method, body });
      c.submits.push({ submit_id: body.id, ...body });
      c.submitStates.set(body.id, { id: body.id, state: 'running' });
      return { protocol: 1, id: body.id, disposition: 'accepted', pane_generation: 1, account: 'default-gpt', session_instance: 'inst-1', turn_id: 'newer-turn-2', turn_state: 'running' };
    }
    if (reqPath.startsWith('/v1/lead-input/agent/receipts/') && method === 'GET') {
      const id = decodeURIComponent(reqPath.split('/receipts/')[1]);
      const sub = c.submitStates.get(id);
      if (!sub) return { protocol: 1, id, disposition: 'absent' };
      return { protocol: 1, id, disposition: 'accepted', pane_generation: 1, account: 'default-gpt', session_instance: 'inst-1', turn_id: 'newer-turn-2', turn_state: sub.state === 'aborted' ? 'ended' : 'running' };
    }
    return baseCall(machine, reqPath, method, body);
  };
  await sessions.enqueue(c.hub, c.thread, 'agent', 'newer user msg', 'user', false, { deliver: false });
  let thread = await c.hub.thread(c.thread.id);
  await sessions.sendNow(c.hub, thread, thread.sessions[0].queue[0].at);
  assert.equal(c.submits.length, 1);
  const newerSubmitId = c.submits[0].submit_id;

  // Delayed Turn 1 completion arrives with Luna evidence.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    receipt_turn_id: 'older-turn-1',
    submission: { id: 'older-turn-1', state: 'done' },
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });

  await new Promise((r) => setTimeout(r, 40));
  let s = await current(c);
  assert.ok(s.recovery);
  assert.equal(s.turn_ended, false);
  assert.equal(c.calls.some((x) => x.path.endsWith('/switch')), false);

  // Newer submission finishes (aborted), then busy 409 leaves hold pending until next retry.
  let returnBusy = true;
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/switch') && returnBusy) {
      returnBusy = false;
      const err = new Error('session is busy');
      err.status = 409;
      throw err;
    }
    return origCall(machine, reqPath, method, body);
  };
  c.submitStates.set(newerSubmitId, { id: newerSubmitId, state: 'aborted' });
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    receipt_turn_id: 'newer-turn-2',
    submission: { id: newerSubmitId, state: 'aborted' },
  });
  await new Promise((r) => setTimeout(r, 40));
  assert.ok((await current(c)).recovery);
  await sessions.retryQueues(c.hub);
  await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
});

test('restart after ambiguous switch response queries GET /switch/:id without starting a new switch', async (t) => {
  const c = await gptProtectedFixture(t);
  let failPostSwitch = true;
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/switch') && failPostSwitch) {
      failPostSwitch = false;
      c.calls.push({ path: reqPath, method, body });
      throw new Error('socket hang up');
    }
    return origCall(machine, reqPath, method, body);
  };

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });

  await waitFor(async () => (await current(c)).recovery?.attempt?.state === 'ambiguous');
  const firstId = (await current(c)).recovery.attempt.id;

  // Simulate machine having actually completed the switch.
  c.switchStates.set(firstId, { state: 'done', pane_generation: 2, model: 'gpt-6.1-sol', effort: 'high' });
  await new Promise((r) => setTimeout(r, 30));
  await sessions.retryQueues(c.hub);

  const postSwitches = c.calls.filter((x) => x.path.endsWith('/switch'));
  const getSwitches = c.calls.filter((x) => x.path.endsWith(`/switch/${firstId}`));
  assert.equal(postSwitches.length, 1);
  assert.equal(getSwitches.length, 1);
  assert.equal((await current(c)).account, 'second');
  assert.equal((await current(c)).recovery, undefined);
});

test('late evidence after completed switch with unconfirmed effort reassesses destination without capping it', async (t) => {
  const c = await gptProtectedFixture(t, { effort: 'high' });
  const future = new Date(Date.now() + 3600_000).toISOString();

  // Ordinary limit-hit triggers ordinary switch default-gpt -> second.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    reading: { account: 'default-gpt', at: new Date().toISOString(), quota_bucket: 'ordinary', limited_until: future },
  });
  await waitFor(async () => (await current(c)).account === 'second');
  const ordinaryId = (await current(c)).switching.id;

  // Ready arrives with unconfirmed effort (effort omitted).
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'ready',
    switch_id: ordinaryId,
    pane_generation: 2,
    model: 'gpt-6.1-sol',
  });
  assert.equal(c.submits.length, 1);
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 2,
    submission: { id: c.submits[0].submit_id, state: 'done' },
  });

  // Late model_evidence arrives from generation 1 (source pane).
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });

  // Healthy destination ('second') must NOT be recorded in recoveryLimits.
  assert.equal(c.recoveryLimits.some((r) => r.account === 'second'), false);
  await waitFor(async () => c.calls.filter((x) => x.path.endsWith('/switch')).length === 2);
  const reassessCall = c.calls.filter((x) => x.path.endsWith('/switch'))[1];
  assert.equal(reassessCall.body.protected, true);
  assert.equal(reassessCall.body.account.id, 'second');
});

test('lost submit response persists submit_id and reconciles accepted message before releasing recovery', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  let failSubmitOnce = true;
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/submit') && failSubmitOnce) {
      failSubmitOnce = false;
      c.submitStates.set(body.submit_id, { id: body.submit_id, state: 'done' });
      throw new Error('lost response');
    }
    return origCall(machine, reqPath, method, body);
  };

  let thread = await c.hub.thread(c.thread.id);
  thread.sessions[0].turn_ended = true;
  await c.hub.save(thread);
  await sessions.enqueue(c.hub, thread, 'agent', 'first lost msg');
  thread = await c.hub.thread(c.thread.id);
  const lostId = thread.sessions[0].queue[0].submit_id;
  assert.ok(lostId);

  await sessions.enqueue(c.hub, thread, 'agent', 'second unsent msg', 'user', false, { deliver: false });

  // Downgrade with blank effort -> effort: null + default-effort disclosure in continuation.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });

  await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
  const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
  assert.equal(swCall.body.effort, null);

  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: swCall.body.switch_id, pane_generation: 2, model: 'gpt-6.1-sol', effort: null });

  thread = await c.hub.thread(c.thread.id);
  assert.equal(thread.sent.filter((s) => s.submit_id === lostId).length, 1);
  assert.match(c.submits[0].text, /Codex chose the default effort/);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'turn-ended', submission: { id: c.submits[0].submit_id, state: 'done' } });
  assert.equal(c.submits[1].text, 'second unsent msg');
});

test('failed model recovery exposes Restart lead until its next retry and preserves queued work on success', async (t) => {
  const c = await gptProtectedFixture(t, { extraAccounts: ['third'] });
  let thread = await c.hub.thread(c.thread.id);
  thread.sessions[0].account = 'second';
  thread.sessions[0].pane_generation = 2;
  thread.sessions[0].switches = [{ from: 'default-gpt', to: 'second', at: new Date().toISOString() }];
  await c.hub.save(thread);

  c.recoveryReadings.set('default-gpt', { account: 'default-gpt', at: new Date().toISOString(), ordinary_allowed: false });

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 2,
    model_evidence: { model: 'gpt-6-luna', account: 'second', generation: 2 },
  });

  await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
  const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
  assert.equal(swCall.body.from, 'second');
  assert.equal(swCall.body.account.id, 'third');

  await c.hub.withThread(c.thread.id, async () => {
    const saved = await c.hub.thread(c.thread.id);
    await sessions.enqueue(c.hub, saved, 'agent', 'Queued work', 'user', false, { deliver: false });
  });
  await c.hub.event({ thread_id: c.thread.id, session: 'agent', type: 'switch-failed', switch_id: swCall.body.switch_id, error: 'tmux error' });
  await quiet.checkQuiet(c.hub);

  thread = await c.hub.thread(c.thread.id);
  assert.equal(thread.sessions[0].account, 'second');
  assert.ok(Date.parse(thread.sessions[0].limited_until) > c.hub.now());
  assert.equal(thread.sessions[0]._stall.reason, 'recovery_failed');
  assert.deepEqual(thread.sessions[0]._stall.detail, { delivery: 'may_have_been_received', error: 'tmux error' });
  const openRestartCards = saved => saved.cards.filter(card => card.reason === 'lead_restart' && !card.answered);
  const cards = openRestartCards(thread);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].session, 'agent');
  assert.equal(thread.cards.some(card => card.reason === 'lead_recovery_failed'), false);

  // The next attempt holds the card until its outcome. The retry keeps the same stall.
  thread.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString();
  thread.sessions[0].recovery.retry_at = thread.sessions[0].limited_until;
  await c.hub.save(thread);
  await sessions.releaseLimits(c.hub);

  const sw2 = c.calls.filter((x) => x.path.endsWith('/switch'))[1];
  await quiet.checkQuiet(c.hub);
  thread = await c.hub.thread(c.thread.id);
  assert.equal(thread.sessions[0].recovery.attempt.id, sw2.body.switch_id);
  assert.equal(thread.sessions[0]._stall.reason, 'recovery_failed');
  assert.deepEqual(openRestartCards(thread), []);

  await c.hub.event({ thread_id: c.thread.id, session: 'agent', type: 'ready', switch_id: sw2.body.switch_id, pane_generation: 3, model: 'gpt-6.1-sol', effort: 'high' });
  await quiet.checkQuiet(c.hub);
  thread = await c.hub.thread(c.thread.id);
  assert.equal(thread.sessions[0].recovery, undefined);
  assert.equal(thread.sessions[0]._stall, undefined);
  assert.deepEqual(openRestartCards(thread), []);
  assert.equal(thread.cards.find(card => card.id === cards[0].id).answered, true);
  assert.deepEqual(thread.sessions[0].queue.filter(entry => entry.source === 'user').map(entry => entry.text), ['Queued work']);
});

test('protected recovery preserves assistant and project lead scope', async (t) => {
  for (const kind of ['assistant', 'project_lead']) {
    const c = await gptProtectedFixture(t);
    const thread = await c.hub.thread(c.thread.id);
    if (kind === 'assistant') {
      thread.assistant = true;
      thread.project = null;
    } else {
      thread.project_lead = true;
    }
    await c.hub.save(thread);

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
    });

    await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
    const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
    assert.equal(swCall.body.protected, true);
    if (kind === 'assistant') {
      assert.equal(swCall.body.assistant, true);
      assert.equal(Object.hasOwn(swCall.body, 'project'), false);
    } else {
      assert.equal(swCall.body.project_lead, true);
      assert.equal(swCall.body.project, 'project');
    }
  }
});

test('ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/switch')) {
      const err = new Error('switch rejected');
      err.status = 409;
      throw err;
    }
    return origCall(machine, reqPath, method, body);
  };

  c.recoveryReadings.set('default-gpt', {
    account: 'default-gpt',
    at: new Date().toISOString(),
    quota_bucket: 'ordinary',
    limited_until: futureIso,
  });

  await sessions.enqueue(c.hub, c.thread, 'agent', 'queued input', 'user', false, { deliver: false });
  const thread = await c.hub.thread(c.thread.id);
  thread.sessions[0].active_submit_id = 'sub-in-flight';
  await c.hub.save(thread);

  // Trigger ordinary switch default-gpt -> second, then attach late downgrade_evidence
  // before requestSwitch acquires the thread lock and executes POST /switch.
  await c.hub.withThread(c.thread.id, async () => {
    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      reading: { account: 'default-gpt', at: new Date().toISOString(), quota_bucket: 'ordinary', limited_until: futureIso },
    });
    assert.ok((await current(c)).switching, 'ordinary switch should be in flight');

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, source_effort: 'high' },
    });
    assert.ok((await current(c)).switching?.downgrade_evidence, 'downgrade_evidence should be attached');
  });

  await waitFor(async () => !(await current(c)).switching);
  const target = await current(c);
  assert.equal(target.account, 'default-gpt');
  assert.equal(target.source_effort, 'high');
  assert.equal(target.limited_until, futureIso);
  assert.equal(target.active_submit_id, 'sub-in-flight');
  assert.deepEqual(target.queue.map((q) => q.text), ['queued input']);
  assert.ok(target.recovery, 'protected recovery hold should be established');
  assert.equal(target.recovery.source, 'default-gpt');
  assert.equal(target.recovery.effort, 'high');
  assert.equal(target.recovery.reassess_destination, false);
  assert.equal((await usage.readings(c.hub))['default-gpt']?.quota_bucket, 'ordinary');
});

test('destination reassessment compares against recovered original effort when configured pin is blank', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  const futureIso = new Date(Date.now() + 3600_000).toISOString();

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    reading: { account: 'default-gpt', at: new Date().toISOString(), quota_bucket: 'ordinary', limited_until: futureIso },
  });
  await waitFor(async () => (await current(c)).account === 'second');
  const ordinaryId = (await current(c)).switching.id;

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'ready',
    switch_id: ordinaryId,
    pane_generation: 2,
    model: 'gpt-6.1-sol',
  });
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 2,
    submission: { id: c.submits[0].submit_id, state: 'done' },
  });

  // Late downgrade evidence from source pane with source_effort 'high'.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, source_effort: 'high' },
  });
  assert.equal((await current(c)).recovery?.reassess_destination, true);
  assert.equal((await current(c)).recovery?.effort, 'high');

  // Mismatch: destination runs assigned model at 'low'. Hold and 'high' must remain intact.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 2,
    model_evidence: { model: 'gpt-6.1-sol', effort: 'low', account: 'second', generation: 2 },
  });
  let target = await current(c);
  assert.equal(target.recovery?.reassess_destination, true);
  assert.equal(target.recovery?.effort, 'high');
  assert.equal(target.source_effort, 'high');
  assert.equal(target.last_switch?.confirmed, false);

  await waitFor(async () => c.calls.filter((x) => x.path.endsWith('/switch')).length === 2);
  const reassessCall = c.calls.filter((x) => x.path.endsWith('/switch'))[1];
  assert.equal(reassessCall.body.effort, 'high');

  // Matching evidence: destination runs assigned model at 'high' -> confirms and clears hold.
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 2,
    model_evidence: { model: 'gpt-6.1-sol', effort: 'high', account: 'second', generation: 2 },
  });
  target = await current(c);
  assert.equal(target.recovery, undefined);
  assert.equal(target.source_effort, 'high');
  assert.equal(target.last_switch?.confirmed, true);
  assert.equal(target.last_switch?.effort, 'high');
});

test('ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  const thirtyMinIso = new Date(Date.now() + 30 * 60_000).toISOString();
  const sevenHoursIso = new Date(Date.now() + 7 * 3600_000).toISOString();
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/switch')) {
      const err = new Error('switch rejected');
      err.status = 409;
      throw err;
    }
    return origCall(machine, reqPath, method, body);
  };

  await c.hub.withThread(c.thread.id, async () => {
    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      reading: { account: 'default-gpt', at: new Date().toISOString(), limited_until: sevenHoursIso },
    });
    assert.ok((await current(c)).switching, 'ordinary switch should be in flight');

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      reading: { account: 'default-gpt', at: new Date(Date.now() + 1000).toISOString(), quota_bucket: 'ordinary', five_hour: { used: 100, resets_at: thirtyMinIso } },
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, source_effort: 'high' },
    });
    assert.ok((await current(c)).switching?.downgrade_evidence, 'downgrade_evidence should be attached');
  });

  await waitFor(async () => !(await current(c)).switching);
  const target = await current(c);
  assert.equal(target.account, 'default-gpt');
  assert.ok(target.recovery, 'protected recovery hold should be established');
  assert.equal(target.recovery.retry_at, thirtyMinIso);
  assert.equal(target.limited_until, thirtyMinIso);

  // Older record lacking downgrade_evidence.retry_at also resolves from classified ordinary quota.
  const thread2 = await c.hub.thread(c.thread.id);
  const t2 = thread2.sessions[0];
  delete t2.recovery;
  delete t2.limited_until;
  t2.switching = {
    id: 'legacy-sw',
    from: 'default-gpt',
    to: 'second',
    source_generation: 1,
    at: new Date().toISOString(),
    downgrade_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, effort: 'high', at: new Date().toISOString(), reading: null },
  };
  await c.hub.save(thread2);
  await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'switch-failed', switch_id: 'legacy-sw', error: 'rejected' });
  const legacyTarget = await current(c);
  assert.equal(legacyTarget.recovery?.retry_at, thirtyMinIso);
  assert.equal(legacyTarget.limited_until, thirtyMinIso);
});

test('legacy active cap followed by classified ordinary no-window reading uses one-hour fallback', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  const sevenHoursIso = new Date(Date.now() + 7 * 3600_000).toISOString();
  const origCall = c.hub.call;
  c.hub.call = async (machine, reqPath, method, body) => {
    if (reqPath.endsWith('/switch')) {
      const err = new Error('switch rejected');
      err.status = 409;
      throw err;
    }
    return origCall(machine, reqPath, method, body);
  };

  await c.hub.withThread(c.thread.id, async () => {
    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      reading: { account: 'default-gpt', at: new Date().toISOString(), limited_until: sevenHoursIso },
    });
    assert.ok((await current(c)).switching, 'ordinary switch should be in flight');

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      reading: { account: 'default-gpt', at: new Date(Date.now() + 1000).toISOString(), quota_bucket: 'ordinary' },
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, source_effort: 'high' },
    });
  });

  await waitFor(async () => !(await current(c)).switching);
  const target = await current(c);
  assert.ok(target.recovery, 'protected recovery hold should be established');
  const retryMs = Date.parse(target.recovery.retry_at);
  assert.ok(retryMs > Date.now() + 50 * 60_000 && retryMs < Date.now() + 70 * 60_000, `expected ~1h fallback, got ${target.recovery.retry_at}`);
  assert.equal(target.limited_until, target.recovery.retry_at);
  assert.equal((await usage.readings(c.hub))['default-gpt']?.limited_until, sevenHoursIso);
});

test('durable ready outcome effort overrides null hub request in continuation and saved source_effort', async (t) => {
  const c = await gptProtectedFixture(t, { effort: null });
  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'turn-ended',
    pane_generation: 1,
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
  });

  await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
  const swCall = c.calls.find((x) => x.path.endsWith('/switch'));
  assert.equal(swCall.body.effort, null);

  await sessions.event(c.hub, {
    thread_id: c.thread.id,
    session: 'agent',
    type: 'ready',
    switch_id: swCall.body.switch_id,
    pane_generation: 2,
    model: 'gpt-6.1-sol',
    effort: 'high',
  });

  assert.equal(c.submits.length, 1);
  assert.match(c.submits[0].text, /\bhigh\b/);
  assert.doesNotMatch(c.submits[0].text, /default effort/i);
  const target = await current(c);
  assert.equal(target.source_effort, 'high');
  assert.equal(target.last_switch?.effort, 'high');
});

test('subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context', async (t) => {
  for (const includeLaunchEffort of [true, false]) {
    const c = await gptProtectedFixture(t, { effort: null });
    c.setChooseRecovery((_hub, _thread, target) => ({
      account: { id: target.account === 'default-gpt' ? 'second' : 'default-gpt' },
    }));

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
    });

    await waitFor(async () => c.calls.some((x) => x.path.endsWith('/switch')));
    const firstSwitch = c.calls.find((x) => x.path.endsWith('/switch'));
    assert.equal(firstSwitch.body.effort, null);

    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'ready',
      switch_id: firstSwitch.body.switch_id,
      pane_generation: 2,
      model: 'gpt-6.1-sol',
      effort: 'high',
    });

    let target = await current(c);
    assert.equal(target.source_effort, 'high');
    assert.equal(target.last_switch?.confirmed, true);
    assert.equal(target.last_switch?.dest_generation, 2);
    assert.equal(target.last_switch?.effort, 'high');

    // Old evidence from completed prior pane must not overwrite confirmed destination effort.
    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 1,
      model_evidence: {
        model: 'gpt-6-luna',
        account: 'default-gpt',
        generation: 1,
        launch_effort: 'high',
        source_effort: 'low',
      },
    });
    target = await current(c);
    assert.equal(target.source_effort, 'high');
    assert.equal(target.recovery, undefined);

    // Subsequent downgrade on generation 2 with copied old low context.
    if (target.active_submit_id) {
      c.submitStates.set(target.active_submit_id, { id: target.active_submit_id, state: 'done' });
    }
    await sessions.event(c.hub, {
      thread_id: c.thread.id,
      session: 'agent',
      type: 'turn-ended',
      pane_generation: 2,
      ...(target.active_submit_id ? { submission: { id: target.active_submit_id, state: 'done' } } : {}),
      model_evidence: {
        model: 'gpt-6-luna',
        account: 'second',
        generation: 2,
        source_effort: 'low',
        ...(includeLaunchEffort ? { launch_effort: 'high' } : {}),
      },
    });

    await waitFor(async () => c.calls.filter((x) => x.path.endsWith('/switch')).length >= 2);
    target = await current(c);
    assert.equal(target.source_effort, 'high', `includeLaunchEffort=${includeLaunchEffort}`);
    assert.equal(target.recovery?.effort, 'high', `includeLaunchEffort=${includeLaunchEffort}`);
    const secondSwitch = c.calls.filter((x) => x.path.endsWith('/switch'))[1];
    assert.equal(secondSwitch.body.effort, 'high', `includeLaunchEffort=${includeLaunchEffort}`);
  }
});

test('an account switch sends the recorded base, single and multi-repository', async () => {
  const members = [{ alias: 'one', path: '/tmp/project', default_branch: 'dev', base_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'trunk' }];
  for (const [record, sent] of [
    [{ default_branch: 'dev', base_branch: 'dev' }, body => assert.equal(body.base_branch, 'dev')],
    [{ default_branch: 'dev', multi_repo: { id: 'g', primary: 'one', repos: members } }, body => assert.deepEqual(body.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'trunk'])],
  ]) {
    const c = await fixture('claude');
    await c.hub.save(Object.assign(await c.hub.thread(c.thread.id), record));
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: new Date(Date.now() + 60_000).toISOString() });
    await waitFor(() => c.calls.some(call => call.path.endsWith('/switch')));
    sent(c.calls.find(call => call.path.endsWith('/switch')).body);
  }
});

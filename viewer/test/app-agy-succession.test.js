'use strict';

// Antigravity leads in succession lineage: gated live restart and its replacement placement.
// The fixture reuses the gated-restart shape of app-lead-succession-init.test.js with an
// isolated machine fixture that reports split quotas, a sign-in generation and a model catalog.
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const { Hub } = require('../app/hub.js');
const { appError } = require('../app/state.js');
const usage = require('../app/usage.js');
const settings = require('../app/settings.js');

const execFileAsync = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const threadId = 'a9a5ccce5510';
const original = `wc-${threadId}-lead`;
const successor = `${original}-2`;
const past = new Date(0).toISOString();
const future = () => new Date(Date.now() + 60_000).toISOString();
const active = thread => thread.sessions.find(lead => lead.name === thread.active_lead);
const CATALOG = [
  { value: 'gemini-3-pro', label: 'Gemini 3 Pro', efforts: ['low', 'high'] },
  { value: 'claude-sonnet-5', label: 'Claude Sonnet 5', efforts: ['medium', 'high'] },
  { value: 'claude-opus-5', label: 'Claude Opus 5', efforts: ['medium', 'high'] },
];

async function until(check, label = 'expected state') {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const found = await check();
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  assert.fail(`gated restart did not reach the ${label}`);
}

function latch() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return { wait, release };
}

// Pins live in their own file per test; codex/model.sh is the pin authority.
function pinEnv(dir) {
  return { ...process.env, WHEELCHAIR_MODELS: path.join(dir, 'models'), WHEELCHAIR_MODELS_CACHE: path.join(dir, 'models-cache.json'), WHEELCHAIR_AGY: '' };
}

async function pins(dir, cells) {
  const env = pinEnv(dir);
  Object.assign(process.env, { WHEELCHAIR_MODELS: env.WHEELCHAIR_MODELS, WHEELCHAIR_MODELS_CACHE: env.WHEELCHAIR_MODELS_CACHE });
  await fs.writeFile(env.WHEELCHAIR_MODELS_CACHE, JSON.stringify({ models: [] }));
  const sh = path.join(root, 'codex', 'model.sh');
  await execFileAsync(sh, ['init'], { env });
  for (const [key, cell] of Object.entries(cells)) {
    await execFileAsync(sh, ['set', key, 'heavy', ...(cell ? [cell.model, ...(cell.effort ? [cell.effort] : [])] : ['none'])], { env });
  }
}

async function fixture(t, { lead: leadFields = {}, cells, catalog = CATALOG, gate = 'open', thirdPartyRoom = true } = {}) {
  const machine = await startMachine();
  t.after(() => machine.stop());
  Object.assign(machine.status, {
    lead_succession: 1, lead_input_protocol: 1, live_restart: 1, split_quotas: 1, sign_in_generation: 'g1',
    agy: { installed: true, logged_in: true },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }],
  });
  const dir = await makeTemp('agy-succession-');
  await pins(dir, cells || {
    gemini: { model: 'gemini-3-pro', effort: 'high' },
    'gemini-third-party': { model: 'claude-sonnet-5', effort: 'high' },
  });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const f = {
    machine, starts: [], stops: [], retires: [], unadmitted: [], catalogs: 0, retirements: new Set(), retiredNames: new Map(), submits: [],
    catalog, retireAnswer: null, inspects: 0, dir,
  };
  // Repins one lead cell, as the user would in Settings.
  f.pin = (key, model, effort) => execFileAsync(path.join(root, 'codex', 'model.sh'), ['set', key, 'heavy', model, ...(effort ? [effort] : [])], { env: pinEnv(dir) });
  const admission = (name, account) => ({
    status: { protocol: 1, enrolled: false, session_instance: name, pane_generation: 1, idle_boundary: 'idle', account, turn_id: null },
    receipts: new Map(),
  });
  const recordRetirement = (name, attempt) => {
    f.retirements.add(attempt);
    const names = f.retiredNames.get(attempt) || new Set();
    names.add(name);
    f.retiredNames.set(attempt, names);
  };
  const isRetired = (name, attempt) => f.retirements.has(attempt) && (f.retiredNames.get(attempt)?.has(name) ?? true);
  async function open() {
    const hub = new Hub({ stateDir: dir, root, codeVersion: machine.status.version });
    await hub.state.init();
    const prepare = hub.client.prepareCall.bind(hub.client);
    const call = async (...args) => (await prepare(...args))();
    hub.client.prepareCall = async (host, route, method, body, ...args) => {
      const [pathname] = route.split('?');
      if (pathname.endsWith('/retire-if-unadmitted') || pathname.endsWith('/succession') || body?.kind === 'initialize'
          || (pathname.endsWith('/restart') && ['stop', 'retire'].includes(body?.action))) {
        return () => hub.client.call(host, pathname, method, body, ...args);
      }
      return prepare(host, route, method, body, ...args);
    };
    hub.client.call = async (host, route, method, body, timeout) => {
      const name = route.split('/')[3];
      if (route === '/v1/model-catalog') {
        f.catalogs++;
        return f.catalog ? { state: 'known', models: f.catalog } : { state: 'unknown' };
      }
      if (route === '/v1/sessions/retire-if-unadmitted') {
        f.unadmitted.push(structuredClone(body));
        await f.blockUnadmitted?.wait;
        if (f.retireAnswer === 'lost-after-retirement') {
          recordRetirement(body.name, body.attempt_id);
          throw new Error('retirement reply dropped after durable fence');
        }
        if (f.retireAnswer === 'unknown') throw new Error('retirement reply lost');
        const pane = machine.sessions.get(body.name);
        if (pane && pane.restart_attempt === body.attempt_id) return { state: 'admitted', session: { ...pane, account: pane.account?.id } };
        recordRetirement(body.name, body.attempt_id);
        return { state: 'retired' };
      }
      if (route === '/v1/status' && f.staleStatus && await f.staleStatus()) {
        return { ...await call(host, route, method, body, timeout), version: 'other-commit' };
      }
      if (route === '/v1/sessions' && method === 'POST' && f.dropStart) {
        // Lost before it reaches the machine: nothing is admitted.
        f.dropStart = false;
        f.dropped = structuredClone(body);
        throw new Error('first request dropped before reaching the machine');
      }
      if (route === '/v1/sessions' && method === 'POST') {
        f.starts.push(structuredClone(body));
        if (f.refuseStart) { const reason = f.refuseStart; await f.onRefuse?.(); throw appError(409, reason); }
        await f.blockStart?.wait;
        // The machine fences a name and attempt together; a later replacement has a new name.
        if (isRetired(body.name, body.restart_attempt)) {
          f.refusedLateStart = true;
          throw appError(409, 'replacement start was retired');
        }
        const result = await call(host, route, method, body, timeout);
        machine.sessions.get(body.name).status = 'starting';
        machine.leadInputs.set(body.name, admission(body.name, body.account.id));
        if (f.loseStartReply) throw new Error('socket closed');
        return result;
      }
      if (route.endsWith('/restart')) {
        const pane = machine.sessions.get(name);
        const id = body.restart_attempt;
        if (body.action === 'retire') {
          f.retires.push({ name, id });
          recordRetirement(name, id);
          if (pane) pane.running = false;
          return { state: 'retired' };
        }
        if (body.action === 'stop') {
          f.stops.push(name);
          if (pane) pane.running = false;
          return { state: pane ? 'stopped' : 'absent' };
        }
        f.inspects++;
        if (f.inspectFails) throw new Error('lookup reply lost');
        if (isRetired(name, id)) return { state: 'retired' };
        if (!pane || f.inspectAbsent) return { state: 'absent' };
        if (f.inspectStarting) return { state: 'starting' };
        return { state: pane.running ? 'running' : 'stopped', session: { ...pane, account: pane.account?.id } };
      }
      if (route.endsWith('/succession')) return { state: 'activated' };
      if (route.endsWith('/enroll')) {
        const info = machine.leadInputs.get(name);
        Object.assign(info.status, { enrolled: true, enrollment_id: body.enrollment_id });
        return info.status;
      }
      if (route.startsWith('/v1/lead-input/') && route.endsWith('/submit')) {
        f.submits.push({ name, ...structuredClone(body) });
        machine.leadInputs.get(name).status.turn_id = `turn-${body.id}`;
      }
      return call(host, route, method, body, timeout);
    };
    f.hub = hub;
    t.after(() => hub.close());
  }
  await open();
  f.restartHub = async () => { await f.hub.close(); await open(); };
  await settings.update(f.hub, config => {
    config.lead_order = ['gemini', 'gemini-third-party', 'claude'];
  });
  if (thirdPartyRoom) await probe(f.hub);
  f.saved = () => f.hub.thread(threadId);
  f.change = async change => f.hub.withThread(threadId, async () => {
    const thread = await f.saved();
    await change(thread, active(thread));
    await f.hub.save(thread);
  });
  f.tick = () => f.hub.retryQueues();
  f.waitLaunch = () => until(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return op?.phase === 'dispatched' && f.starts.some(start => start.name === op.name) && op;
  }, 'dispatched replacement');
  f.restart = (attempt = 'click') => f.hub.liveRestartLead(threadId, { expected_lead: successor, attempt_id: attempt });
  const at = new Date().toISOString();
  const lead = {
    name: successor, role: 'lead', cli: 'agy', provider: 'gemini', account: 'default-gemini',
    model: 'claude-sonnet-5', effort: 'high', quota_pool: 'third-party', sign_in_generation: 'g1', machine: 'hub',
    restart_attempt: 'handoff', created_at: at,
    live: true, ready: true, status: 'ready', turn_ended: true,
    launch_confirmed: true, session_instance: successor, pane_generation: 1,
    init_gate: { state: gate, submit_id: 'first-init', deadline_at: future() },
    _lead_input_enrollment: { state: 'committed', id: 'enroll' },
    queue: [],
    ...leadFields,
  };
  for (const [key, value] of Object.entries(leadFields)) if (value === undefined) delete lead[key];
  machine.sessions.set(successor, { ...lead, running: true, idle_start: true });
  machine.leadInputs.set(successor, admission(successor, lead.account));
  await f.hub.save({
    id: threadId, title: 'Antigravity lineage', machine: 'hub', project: dir, worktree: dir, branch: `wc/${threadId}`,
    cli: 'agy', provider: 'gemini', created_at: at, user_at: at, cards: [], pinned: {},
    sessions: [{ name: original, role: 'lead', live: false, superseded_at: at, created_at: at }, lead],
    queues: { [successor]: lead.queue }, active_lead: successor,
    lead_succession: [{ attempt_id: 'handoff', from: original, to: successor, at }],
    _succession: { attempt_id: 'handoff', state: 'promoted', candidate: successor, predecessor: original,
      activated_at: at, predecessor_stopped_at: at },
  });
  return f;
}

// Room in both pools under sign-in generation g1, read by the third-party placement.
function probe(hub) {
  return usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(),
    pools: { gemini: { state: 'present', five_hour: { used: 10, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null } } } });
}

async function refused(f, pattern) {
  await assert.rejects(() => f.restart(), error => error.status === 409 && pattern.test(error.message));
  const saved = await f.saved();
  assert.equal(saved._gated_restart, undefined, 'no gated stop was saved');
  assert.equal(active(saved).name, successor);
  assert.equal(active(saved).live, true);
  assert.equal(active(saved).restart_hold, undefined);
  assert.deepEqual(f.stops, [], 'no stop request reached the machine');
  assert.deepEqual(f.retires, [], 'no retire request reached the machine');
  assert.deepEqual(f.starts, []);
  assert.equal(f.machine.sessions.get(successor).running, true);
}

test('a successful catalog missing the third-party lead model leaves the lineage lead live with the reason', async t => {
  const f = await fixture(t, { catalog: [CATALOG[0]] });
  await refused(f, /Cannot restart: Antigravity model claude-sonnet-5 is unavailable on hub/);
  assert.ok(f.catalogs >= 1, 'the target catalog was consulted before stop');
});

test('an unknown source pool leaves the lineage lead live without consulting current pins', async t => {
  const f = await fixture(t, { lead: { model: 'auto', quota_pool: undefined } });
  await refused(f, /Cannot restart: this Antigravity lead has no saved model or pool to keep/);
  assert.equal(f.catalogs, 0);
});

test('an explicit pool resolves an unknown lineage lead', async t => {
  const unknown = await fixture(t, { lead: { quota_pool: undefined, model: 'auto' } });
  const succession = require('../app/succession.js');
  await unknown.change((thread, lead) =>
    succession.requestGatedRestart(unknown.hub, thread, lead, { quotaPool: 'third-party', attemptId: 'chosen-pool' }));
  assert.equal((await unknown.saved())._gated_restart.quota_pool, 'third-party');
});

test('a selected pool cannot override the pool of a bound lineage lead', async t => {
  const succession = require('../app/succession.js');
  const bound = await fixture(t);
  await assert.rejects(bound.change((thread, lead) =>
    succession.requestGatedRestart(bound.hub, thread, lead, { quotaPool: 'gemini' })), /cannot restart with quota_pool/);
  assert.equal((await bound.saved())._gated_restart, undefined);
  assert.equal(active(await bound.saved()).live, true);
});

test('an off same-pool lead cell leaves the lineage lead live even when the other pool is set', async t => {
  const f = await fixture(t, { cells: { gemini: { model: 'gemini-3-pro', effort: 'high' }, 'gemini-third-party': null } });
  await refused(f, /Cannot restart: Antigravity gemini-third-party model is not used for heavy/);
});

test('a bound Gemini model keeps the Gemini pool, saves it before stop and sends it explicitly', async t => {
  // No saved pool: the bound model identifies Gemini although the third-party cell is set.
  const f = await fixture(t, { lead: { model: 'gemini-3-pro', quota_pool: undefined, sign_in_generation: undefined } });
  assert.equal((await f.restart()).state, 'pending');
  const stopping = (await f.saved())._gated_restart;
  assert.equal(stopping.quota_pool, 'gemini');
  const op = await f.waitLaunch();
  const saved = await f.saved();
  const replacement = active(saved);
  assert.equal(replacement.name, op.name);
  assert.deepEqual([replacement.quota_pool, replacement.model, replacement.effort, replacement.sign_in_generation, replacement.machine],
    ['gemini', 'gemini-3-pro', 'high', 'g1', 'hub']);
  const body = f.starts.at(-1);
  assert.deepEqual([body.cli, body.account.id, body.quota_pool, body.model, body.effort, body.sign_in_generation, body.restart_attempt],
    ['agy', 'default-gemini', 'gemini', 'gemini-3-pro', 'high', 'g1', op.launch_id]);
  assert.deepEqual(f.unadmitted, []);
});

test('a third-party replacement waits in its own pool after stop and launches there when quota returns', async t => {
  const f = await fixture(t, { thirdPartyRoom: false });
  assert.equal((await f.restart()).state, 'pending');
  const waiting = await until(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return op?.phase === 'placement' && op.waiting_reason && op;
  }, 'pool wait');
  assert.equal(waiting.quota_pool, 'third-party');
  assert.deepEqual(f.starts, [], 'Gemini had room but the replacement stayed in the third-party pool');
  const save = f.hub.save.bind(f.hub);
  let saves = 0;
  f.hub.save = (...args) => { saves++; return save(...args); };
  await require('../app/succession.js').reconcileGated(f.hub, threadId);
  await require('../app/succession.js').reconcileGated(f.hub, threadId);
  f.hub.save = save;
  assert.equal(saves, 0, 'unchanged pooled quota wait does not save on retry');
  // The source is stopped through its own exact launch, once, before the wait.
  assert.deepEqual(f.retires, [{ name: successor, id: 'handoff' }]);
  await probe(f.hub);
  const op = await f.waitLaunch();
  assert.equal(op.waiting_reason, undefined);
  const body = f.starts.at(-1);
  assert.deepEqual([body.quota_pool, body.model, body.sign_in_generation], ['third-party', 'claude-sonnet-5', 'g1']);
});

test('a refused pooled replacement is retired with retire-if-unadmitted, never stopped, before recovery', async t => {
  const f = await fixture(t);
  f.refuseStart = 'model pool unavailable; upgrade or choose a supported model';
  await f.restart();
  // The refusal can settle within one sweep, so wait for the POST rather than the phase.
  const op = await until(async () => {
    await f.tick();
    const saved = (await f.saved())._gated_restart;
    return saved?.name && f.starts.some(start => start.name === saved.name) && saved;
  }, 'refused replacement POST');
  const recovered = await until(async () => {
    await f.tick();
    const saved = await f.saved();
    return saved._gated_restart.phase === 'recovery' && saved;
  }, 'recovery');
  assert.deepEqual(f.unadmitted, [{ name: op.name, thread_id: threadId, attempt_id: op.launch_id }]);
  assert.ok(!f.retires.some(item => item.id === op.launch_id), 'no killing retire for the refused start');
  assert.equal(f.starts.length, 1, 'no replacement dispatch before the retirement receipt');
  assert.equal(active(recovered).init_gate.state, 'recovering');
  assert.equal(active(recovered).init_gate.failure, 'model pool unavailable; upgrade or choose a supported model');
  assert.equal(recovered._gated_restart.request.state, 'failed');
});


test('generation changes between frozen gated dispatch and first admission', async t => {
  const f = await fixture(t);
  f.refuseStart = 'sign-in generation changed or is unknown';
  f.retireAnswer = 'lost-after-retirement';
  f.onRefuse = async () => {
    f.machine.status.sign_in_generation = 'g2';
    f.refuseStart = null;
  };
  await f.restart();
  const after = await until(async () => { await f.tick(); const thread = await f.saved();
    const op = thread._gated_restart;
    return f.starts.length && f.retirements.has(f.starts[0].restart_attempt) && ['placement','recovery'].includes(op.phase) && thread;
  }, 'old dispatch retired');
  const refused = f.starts[0];
  assert.equal(refused.sign_in_generation, 'g1');
  assert.ok(f.retirements.has(refused.restart_attempt));
  assert.equal(f.starts.length, 1);
  await usage.recordSplitProbe(f.hub, {
    account: 'default-gemini', machine: 'hub', generation: 'g2', at: new Date().toISOString(),
    pools: { 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null }, week: { used: 10, resets_at: null } } },
  });
  for (let i = 0; i < 5; i++) await f.tick();
  const current = (await f.saved())._gated_restart;
  assert.equal(current.request.state, 'pending');
  assert.equal(current.request.error, undefined);
  await f.waitLaunch();
  // An exact replay of the same identity is allowed under load; count identities and spawns.
  const fresh = f.starts.slice(1);
  assert.equal(new Set(fresh.map(body => body.restart_attempt)).size, 1);
  assert.ok(fresh.every(body => body.sign_in_generation === 'g2' && body.name === fresh[0].name));
  assert.notEqual(fresh[0].restart_attempt, refused.restart_attempt);
  assert.equal([...f.machine.sessions.keys()].filter(name => name === fresh[0].name).length, 1);
});

test('a slow original sender cannot POST again after the replay launched the same identity', async t => {
  const f = await fixture(t);
  // The initial sender is the closure advanceGated starts; its frame names this source line.
  const source = (await fs.readFile(path.join(root, 'viewer/app/succession.js'), 'utf8')).split('\n');
  const initialSenderLine = source.findIndex(line => line.includes('sendGatedDispatch(hub, thread, op, { replay: false })')) + 1;
  assert.ok(initialSenderLine > 1);
  f.refuseStart = 'sign-in generation changed or is unknown';
  f.retireAnswer = 'lost-after-retirement';
  f.onRefuse = async () => {
    f.machine.status.sign_in_generation = 'g2';
    f.refuseStart = null;
  };
  await f.restart();
  await until(async () => { await f.tick(); const op = (await f.saved())._gated_restart;
    return f.starts.length && f.retirements.has(f.starts[0].restart_attempt) && ['placement', 'recovery'].includes(op.phase);
  }, 'old dispatch retired');
  const entered = latch(), release = latch();
  const call = f.hub.call.bind(f.hub);
  let held = false;
  f.hub.call = async (...args) => {
    // Hold only the initial sender's status check; the replay worker is awaited by tick().
    if (!held && args[1] === '/v1/status' && new Error().stack.includes(`succession.js:${initialSenderLine}:`)) {
      held = true;
      entered.release();
      await release.wait;
    }
    return call(...args);
  };
  await usage.recordSplitProbe(f.hub, {
    account: 'default-gemini', machine: 'hub', generation: 'g2', at: new Date().toISOString(),
    pools: { 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null }, week: { used: 10, resets_at: null } } },
  });
  await until(async () => { await f.tick(); return held; }, 'initial sender waiting on status');
  const before = f.starts.length;
  for (let i = 0; i < 6; i++) await f.tick();
  release.release();
  await until(async () => { await f.tick(); return f.starts.length > before && f.machine.sessions.has(f.starts[before].name); }, 'replacement admitted');
  for (let i = 0; i < 8; i++) await f.tick();
  const fresh = f.starts.slice(1);
  assert.equal(new Set(fresh.map(body => body.restart_attempt)).size, 1, 'one new identity');
  assert.equal(fresh.length, 1, 'the identity is POSTed once while the first sender held the launch');
  assert.equal([...f.machine.sessions.keys()].filter(name => name === fresh[0].name).length, 1);
});

test('gated restart placements ask the balancer for confirmed model availability', async t => {
  const balancer = require('../app/balancer.js');
  const f = await fixture(t);
  const calls = [];
  const choose = balancer.choose;
  balancer.choose = (hub, thread, ...rest) => { calls.push(rest[2]); return choose.call(balancer, hub, thread, ...rest); };
  t.after(() => { balancer.choose = choose; });
  await f.restart();
  await f.waitLaunch();
  assert.ok(calls.length >= 1, 'reservation chose');
  assert.ok(calls.every(options => options?.requireModelAvailable === true), JSON.stringify(calls));
});

test('a Gemini gated restart does not allocate another ID while the fresh catalog still omits its configured model', async t => {
  const f = await fixture(t, { lead: { quota_pool: 'gemini', model: 'gemini-3-pro' } });
  await f.restart();
  f.refuseStart = 'model is unavailable on this machine';
  f.onRefuse = async () => { f.catalog = CATALOG.slice(1); };
  const firstConfirmation = await until(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return op.phase === 'placement' && op.retry_after && f.starts[0];
  }, 'first admission refusal and fence');
  const catalogsBefore = f.catalogs;
  await f.change(thread => { thread._gated_restart.retry_after = past; });
  const op = await until(async () => {
    await f.tick();
    const state = (await f.saved())._gated_restart;
    return f.catalogs > catalogsBefore && state.waiting_reason && state;
  }, 'fresh catalog read and waiting reason');
  assert.equal(f.starts.length, 1, 'no new POST while fresh catalog omits the configured model');
  assert.ok(op.waiting_reason, 'a pending reason stays visible');
  // The model returns: the same restart starts once, under a fresh exact identity.
  f.refuseStart = null;
  f.catalog = CATALOG;
  // The 30s catalog cache window ends: the next read is fresh.
  await require('../app/agy-catalog.js').invalidateModelCatalog(f.hub, { machine: 'hub' });
  await f.change(thread => { if (thread._gated_restart.retry_after) thread._gated_restart.retry_after = past; });
  await until(async () => { await f.tick(); return f.starts.length >= 2; }, 'restored model starts');
  for (let i = 0; i < 3; i++) await f.tick();
  assert.equal(f.starts.length, 2);
  assert.notEqual(f.starts[1].restart_attempt, f.starts[0].restart_attempt);
  assert.equal(f.starts[1].quota_pool, 'gemini');
  assert.equal((await f.saved())._gated_restart.request.attempt_id, op.request.attempt_id);
});

test('an original replacement POST that wins admission before retire-if-unadmitted keeps running', async t => {
  const f = await fixture(t);
  f.loseStartReply = true;
  // The machine is still bringing the pane up, so the lookup is no admission receipt.
  f.inspectStarting = true;
  await f.restart();
  const op = await f.waitLaunch();
  await until(() => f.machine.sessions.has(op.name), 'machine admission');
  // The start deadline passes while the hub still has no reply for the original POST.
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  await until(async () => {
    await f.tick();
    return (await f.saved())._gated_restart.admitted;
  }, 'admitted receipt');
  const saved = await f.saved();
  assert.equal(saved._gated_restart.phase, 'dispatched');
  assert.ok(Date.parse(saved._gated_restart.deadline_at) > Date.now());
  assert.deepEqual(f.unadmitted.map(item => item.attempt_id), [op.launch_id]);
  assert.ok(!f.retires.some(item => item.id === op.launch_id), 'the admitted replacement is not stopped');
  assert.equal(f.starts.length, 1, 'no replacement dispatch begins');
  // The admitted pane reports ready, and the same replacement initializes.
  f.inspectStarting = false;
  f.machine.sessions.get(op.name).status = 'ready';
  await f.hub.event({ type: 'ready', thread_id: threadId, session: op.name, idle_start: true,
    restart_attempt: op.launch_id, pane_generation: 1, session_instance: op.name });
  await until(async () => {
    await f.tick();
    return f.submits.find(input => input.name === op.name && input.kind === 'initialize');
  }, 'initialization');
  assert.equal(active(await f.saved()).name, op.name);
  assert.equal(f.starts.length, 1);
});

test('an unanswered retire-if-unadmitted keeps reconciling the original dispatch', async t => {
  const f = await fixture(t);
  f.blockStart = latch();
  t.after(f.blockStart.release);
  f.retireAnswer = 'unknown';
  await f.restart();
  const op = await f.waitLaunch();
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  await until(async () => { await f.tick(); return f.unadmitted.length >= 2; }, 'repeated retirement request');
  const saved = await f.saved();
  assert.equal(saved._gated_restart.phase, 'dispatched');
  assert.equal(saved._gated_restart.launch_id, op.launch_id);
  assert.equal(active(saved).init_gate.state, 'pending');
  assert.ok(!f.retires.some(item => item.id === op.launch_id), 'the uncertain replacement is not stopped');
  assert.equal(f.starts.length, 1);
  // The reply arrives: the target retires the exact dispatch and the delayed POST cannot start.
  f.retireAnswer = null;
  await until(async () => { await f.tick(); return (await f.saved())._gated_restart.phase === 'recovery'; }, 'recovery');
  f.blockStart.release();
  await until(() => f.refusedLateStart, 'late start refusal');
  assert.equal(f.starts.length, 1);
});

test('a standalone Claude lineage lead keeps its ordinary gated restart', async t => {
  const f = await fixture(t, { lead: { cli: 'claude', provider: 'claude', account: 'default-claude', model: 'saved-model', quota_pool: undefined, sign_in_generation: undefined, machine: undefined } });
  f.machine.status.accounts.push({ id: 'default-claude', cli: 'claude', logged_in: true });
  await f.change(thread => { thread.provider = 'claude'; thread.cli = 'claude'; });
  await f.restart();
  const op = await f.waitLaunch();
  const body = f.starts.at(-1);
  assert.equal(body.cli, 'claude');
  assert.equal(body.model, 'saved-model');
  assert.equal(body.quota_pool, undefined);
  assert.equal((await f.saved())._gated_restart.quota_pool, undefined);
  assert.equal(f.catalogs, 0);
  assert.equal(op.quota_pool, undefined);
});

// A pooled replacement whose first POST is lost before the machine: drops it while every lookup
// is uncertain, so nothing may change until a lookup answers.
async function lostDispatch(f) {
  f.dropStart = true;
  f.inspectFails = true;
  await f.restart();
  return until(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return f.dropped && op?.phase === 'dispatched' && op.dispatch && op;
  }, 'lost first POST');
}

test('a lost first pooled POST is repeated exactly once after a hub restart, under the same name', async t => {
  const f = await fixture(t);
  const op = await lostDispatch(f);
  // The exact dispatch, with its token, is saved before the first POST, and stays private.
  assert.deepEqual(op.dispatch.body, f.dropped);
  assert.ok(f.dropped.token && f.dropped.restart_attempt === op.launch_id);
  const projected = JSON.stringify(require('../app/polling.js').projectThread(await f.saved()));
  assert.ok(!projected.includes(f.dropped.token), 'the saved dispatch token is not projected');
  assert.ok(!projected.includes('"dispatch"'));
  // Uncertain lookups, even past the deadline, authorize no replay and no retirement.
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  for (let i = 0; i < 4; i++) await f.tick();
  assert.deepEqual([f.starts.length, f.unadmitted.length], [0, 0]);
  assert.ok(f.inspects > 0, 'the exact launch kept being inspected');
  const names = (await f.saved()).sessions.map(lead => lead.name);
  f.inspectFails = false;
  await f.restartHub();
  await until(async () => { await f.tick(); return f.starts.length; }, 'replayed dispatch');
  for (let i = 0; i < 4; i++) await f.tick();
  const saved = await f.saved();
  assert.equal(f.starts.length, 1, 'one replay');
  assert.deepEqual(f.starts[0], f.dropped, 'the exact saved body is repeated');
  assert.deepEqual(f.unadmitted, [], 'no retirement');
  assert.ok(!f.retires.some(item => item.id === op.launch_id));
  assert.deepEqual(saved.sessions.map(lead => lead.name), names, 'no new name');
  assert.deepEqual([saved._gated_restart.phase, saved._gated_restart.name, saved._gated_restart.launch_id, saved._gated_restart.posts],
    ['dispatched', op.name, op.launch_id, 2]);
  assert.ok(Date.parse(saved._gated_restart.deadline_at) > Date.now(), 'the replay has its own startup window');
  // Past that window, the exact running pane found by lookup is the admission receipt: no fence.
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  await until(async () => { await f.tick(); return (await f.saved())._gated_restart.admitted; }, 'admission by lookup');
  assert.deepEqual(f.unadmitted, [], 'no retire-if-unadmitted for an exactly inspected launch');
  assert.ok(!f.retires.some(item => item.id === op.launch_id));
  assert.equal((await f.saved())._gated_restart.phase, 'dispatched');
  // The replayed replacement reports ready and initializes.
  f.machine.sessions.get(op.name).status = 'ready';
  await f.hub.event({ type: 'ready', thread_id: threadId, session: op.name, idle_start: true,
    restart_attempt: op.launch_id, pane_generation: 1, session_instance: op.name });
  await until(async () => {
    await f.tick();
    return f.submits.find(input => input.name === op.name && input.kind === 'initialize');
  }, 'initialization');
  assert.equal((await f.saved())._gated_restart.dispatch, undefined, 'the saved body is dropped once initializing');
  assert.equal(f.starts.length, 1);
});

test('a changed same-pool tuple fences the lost dispatch, then the same restart continues in the saved pool', async t => {
  const f = await fixture(t);
  const op = await lostDispatch(f);
  await f.pin('gemini-third-party', 'claude-opus-5', 'high');
  // Still uncertain: the change authorizes nothing yet.
  for (let i = 0; i < 4; i++) await f.tick();
  assert.deepEqual([f.starts.length, f.unadmitted.length], [0, 0]);
  f.inspectFails = false;
  const next = await until(async () => {
    await f.tick();
    const saved = await f.saved();
    const current = saved._gated_restart;
    return current?.name && current.name !== op.name && current.phase === 'dispatched' && f.starts.length && saved;
  }, 'automatic continuation');
  assert.deepEqual(f.unadmitted, [{ name: op.name, thread_id: threadId, attempt_id: op.launch_id }]);
  assert.ok(!f.retires.some(item => item.id === op.launch_id), 'no killing retire');
  const request = next._gated_restart.request;
  assert.ok(!request || request.state === 'pending', 'the logical restart did not fail');
  assert.notEqual(active(next).name, op.name);
  assert.equal(next.sessions.find(lead => lead.name === op.name).live, false, 'the fenced identity is ended');
  assert.deepEqual([f.starts.length, f.starts[0].quota_pool, f.starts[0].model], [1, 'third-party', 'claude-opus-5']);
  assert.notEqual(f.starts[0].restart_attempt, op.launch_id);
});

test('a fresh placement wait keeps the lost dispatch, posts nothing, and replays exactly when room returns', async t => {
  const f = await fixture(t);
  const op = await lostDispatch(f);
  const names = (await f.saved()).sessions.map(lead => lead.name);
  await usage.recordSplitProbe(f.hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(),
    pools: { 'third-party': { state: 'present', five_hour: { used: 100, resets_at: null } } } });
  f.inspectFails = false;
  const waiting = await until(async () => {
    await f.tick();
    const saved = (await f.saved())._gated_restart;
    return saved.waiting_reason && saved;
  }, 'wait');
  for (let i = 0; i < 3; i++) await f.tick();
  assert.equal(f.starts.length, 0, 'no POST while the pool has no room');
  assert.deepEqual(f.unadmitted, [], 'no retirement either');
  assert.deepEqual([waiting.phase, waiting.name, waiting.launch_id, waiting.quota_pool], ['dispatched', op.name, op.launch_id, 'third-party']);
  assert.deepEqual((await f.saved()).sessions.map(lead => lead.name), names);
  await probe(f.hub);
  await until(async () => { await f.tick(); return f.starts.length; }, 'exact replay');
  const saved = await f.saved();
  assert.deepEqual(f.starts[0], f.dropped);
  assert.equal(saved._gated_restart.waiting_reason, undefined);
  assert.equal(saved._gated_restart.launch_id, op.launch_id);
});

test('a changed tuple keeps the original dispatch when retire-if-unadmitted finds it admitted', async t => {
  const f = await fixture(t);
  f.loseStartReply = true;
  f.inspectFails = true;
  await f.restart();
  const op = await until(async () => {
    await f.tick();
    const saved = (await f.saved())._gated_restart;
    return saved?.phase === 'dispatched' && f.machine.sessions.has(saved.name) && saved;
  }, 'admitted but unanswered POST');
  await f.pin('gemini-third-party', 'claude-opus-5', 'high');
  // A stale lookup misses the admitted pane; the fence still finds the receipt.
  f.inspectFails = false;
  f.inspectAbsent = true;
  await until(async () => { await f.tick(); return (await f.saved())._gated_restart.admitted; }, 'admitted receipt');
  const saved = await f.saved();
  assert.deepEqual([saved._gated_restart.phase, saved._gated_restart.name], ['dispatched', op.name]);
  assert.deepEqual(f.unadmitted.map(item => item.attempt_id), [op.launch_id]);
  assert.equal(f.starts.length, 1, 'no replay and no new dispatch');
  assert.ok(!f.retires.some(item => item.id === op.launch_id));
});

test('same-commit status gates the first pooled POST and its replay; inspection continues', async t => {
  const f = await fixture(t);
  // The target moves to another commit after placement, before the first POST.
  f.staleStatus = async () => (await f.saved())._gated_restart?.phase === 'dispatched';
  await f.restart();
  const op = await until(async () => {
    await f.tick();
    const saved = (await f.saved())._gated_restart;
    return saved?.phase === 'dispatched' && saved.dispatch && saved;
  }, 'saved dispatch');
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  const inspects = f.inspects;
  for (let i = 0; i < 5; i++) await f.tick();
  assert.deepEqual([f.starts.length, f.unadmitted.length], [0, 0], 'no POST and no retirement during the upgrade');
  assert.ok(f.inspects > inspects, 'the exact launch is still inspected');
  assert.equal((await f.saved())._gated_restart.phase, 'dispatched');
  f.staleStatus = null;
  await until(async () => { await f.tick(); return f.starts.length; }, 'first POST');
  for (let i = 0; i < 3; i++) await f.tick();
  assert.equal(f.starts.length, 1);
  assert.deepEqual(f.starts[0], op.dispatch.body, 'the saved body is the one sent');
  assert.equal((await f.saved())._gated_restart.name, op.name);
});

test('same-commit status gates the replay of a lost pooled POST', async t => {
  const f = await fixture(t);
  const op = await lostDispatch(f);
  f.staleStatus = async () => true;
  f.inspectFails = false;
  const inspects = f.inspects;
  for (let i = 0; i < 5; i++) await f.tick();
  assert.deepEqual([f.starts.length, f.unadmitted.length], [0, 0]);
  assert.ok(f.inspects > inspects);
  f.staleStatus = null;
  await until(async () => { await f.tick(); return f.starts.length; }, 'replay');
  assert.deepEqual(f.starts, [f.dropped]);
  assert.equal((await f.saved())._gated_restart.launch_id, op.launch_id);
});

test('archiving cancels a lost pooled dispatch with the exact retire and never replays it', async t => {
  const f = await fixture(t);
  const op = await lostDispatch(f);
  const succession = require('../app/succession.js');
  await f.change(thread => succession.cancelForArchive(f.hub, thread));
  f.inspectFails = false;
  await until(async () => { await f.tick(); return (await f.saved())._gated_restart.phase === 'cancelled'; }, 'cancelled');
  for (let i = 0; i < 3; i++) await f.tick();
  assert.equal(f.starts.length, 0);
  assert.ok(f.retires.some(item => item.name === op.name && item.id === op.launch_id), 'the exact killing retire');
});

const waitFor = async (f, check, label) => until(async () => { await f.tick(); return check(await f.saved()); }, label);

test('a lost retirement reply with a durable retired lookup continues the same restart in the saved pool', async t => {
  const f = await fixture(t);
  const old = await lostDispatch(f);
  f.retireAnswer = 'lost-after-retirement';
  await f.pin('gemini-third-party', 'claude-opus-5', 'high');
  f.inspectFails = false;
  const saved = await waitFor(f, thread => f.starts.length && thread, 'continued replacement');
  assert.deepEqual(f.unadmitted.length > 0 && f.unadmitted[0], { name: old.name, thread_id: threadId, attempt_id: old.launch_id });
  assert.ok(f.retirements.has(old.launch_id));
  assert.equal(saved._gated_restart.request.state, 'pending');
  assert.equal(saved._gated_restart.request.attempt_id, 'click');
  assert.equal(saved._gated_restart.request.expected_lead, successor);
  assert.deepEqual([f.starts.length, f.starts[0].model, f.starts[0].quota_pool], [1, 'claude-opus-5', 'third-party']);
  assert.notEqual(f.starts[0].restart_attempt, old.launch_id);
});

test('the retirement intent is saved before the call and survives a hub restart', async t => {
  const f = await fixture(t);
  const old = await lostDispatch(f);
  f.retireAnswer = 'unknown';
  await f.pin('gemini-third-party', 'claude-opus-5', 'high');
  f.inspectFails = false;
  await until(async () => { await f.tick(); return f.unadmitted.length; }, 'retirement request');
  const fence = (await f.saved())._gated_restart.fence;
  assert.deepEqual(fence && fence.rerank, true);
  assert.equal(f.starts.length, 0, 'nothing dispatches before the receipt');
  // The reply is gone and the target retired the launch: a new hub process recovers the receipt.
  f.retirements.add(old.launch_id);
  await f.restartHub();
  const next = await f.waitLaunch();
  assert.notEqual(next.name, old.name);
  assert.equal(f.starts.length, 1);
  assert.equal(next.fence, undefined);
});

test('an unrelated retired lookup without a saved intent still fails the restart as before', async t => {
  const f = await fixture(t);
  const old = await lostDispatch(f);
  f.retirements.add(old.launch_id);
  f.inspectFails = false;
  const saved = await waitFor(f, thread => thread._gated_restart.phase === 'recovery' && thread, 'recovery');
  assert.equal(saved._gated_restart.request.state, 'failed');
  assert.equal(f.unadmitted.length, 0);
});

test('a refusal because the model is unavailable fences the start, waits in the saved pool and resumes', async t => {
  const f = await fixture(t);
  f.refuseStart = 'model availability is unknown or unavailable';
  // The pool fills as the machine refuses, so the fenced restart has to wait for room.
  f.onRefuse = async () => {
    f.refuseStart = null;
    await usage.recordSplitProbe(f.hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(),
      pools: { 'third-party': { state: 'present', five_hour: { used: 100, resets_at: null } } } });
  };
  await f.restart();
  await until(async () => { await f.tick(); return f.starts.length; }, 'refused POST');
  const refused = { name: f.starts[0].name, launch_id: f.starts[0].restart_attempt };
  const waiting = await waitFor(f, thread => thread._gated_restart.phase === 'placement' && thread._gated_restart.waiting_reason && thread, 'wait');
  assert.equal(waiting._gated_restart.request.state, 'pending');
  assert.equal(waiting._gated_restart.request.waiting_reason, waiting._gated_restart.waiting_reason);
  assert.ok(f.unadmitted.some(item => item.attempt_id === refused.launch_id));
  const before = f.starts.length;
  for (let i = 0; i < 3; i++) await f.tick();
  assert.equal(f.starts.length, before, 'no launch while the pool has no room');
  // The refusal's retry interval is over and room is back.
  await f.change(thread => { thread._gated_restart.retry_after = past; });
  await probe(f.hub);
  const next = await f.waitLaunch();
  assert.notEqual(next.name, refused.name);
  const done = await f.saved();
  assert.equal(done._gated_restart.request.state, 'pending');
  assert.equal(done._gated_restart.request.waiting_reason, undefined);
  assert.equal(f.starts.at(-1).quota_pool, 'third-party');
  assert.ok(f.starts.slice(before).every(start => start.quota_pool === 'third-party'));
  const projected = JSON.stringify(require('../app/polling.js').projectThread(done));
  assert.ok(!projected.includes(f.starts.at(-1).token));
});

test('the quota wait clears from the request when the restart ends', async t => {
  const f = await fixture(t, { thirdPartyRoom: false });
  await f.restart();
  const waiting = await waitFor(f, thread => thread._gated_restart.request?.waiting_reason && thread, 'request wait');
  assert.equal(waiting._gated_restart.request.waiting_reason, waiting._gated_restart.waiting_reason);
  const succession = require('../app/succession.js');
  await f.change(thread => succession.cancelForArchive(f.hub, thread));
  const ended = await waitFor(f, thread => thread._gated_restart.request.state !== 'pending' && thread, 'terminal');
  assert.equal(ended._gated_restart.request.waiting_reason, undefined);
});

test('a continued replacement keeps the stopped lead as predecessor with its recent reply', async t => {
  const f = await fixture(t);
  const marker = 'Unique source lead reply needed for restart';
  f.machine.sessions.get(successor).transcript = [{ type: 'USER_INPUT', content: 'Original question' },
    { type: 'PLANNER_RESPONSE', content: marker }].map(row => JSON.stringify(row)).join('\n') + '\n';
  const old = await lostDispatch(f);
  await f.change(thread => { thread._gated_restart.restart_entry = { id: 'kept', source: 'context', restart_context: true, at: new Date().toISOString(), text: 'kept restart context' }; });
  await f.pin('gemini-third-party', 'claude-opus-5', 'high');
  f.inspectFails = false;
  const next = await f.waitLaunch();
  assert.notEqual(next.name, old.name);
  assert.equal(next.from, successor);
  f.machine.sessions.get(next.name).status = 'ready';
  await f.hub.event({ type: 'ready', thread_id: threadId, session: next.name, idle_start: true,
    restart_attempt: next.launch_id, pane_generation: 1, session_instance: next.name });
  await until(async () => { await f.tick(); return f.submits.find(input => input.name === next.name && input.kind === 'initialize'); }, 'initialization');
  const brief = JSON.parse((await f.saved()).sessions.find(lead => lead.name === next.name).brief.split('\n').at(-1));
  assert.equal(brief.predecessor.name, successor);
  assert.ok(brief.recent_messages.some(row => row.text === marker));
  assert.equal(f.starts.length, 1);
});

test('a model the machine refuses while the hub caches it present waits visibly, bounds retries and resumes', async t => {
  const f = await fixture(t);
  // The pre-stop check cached the model as present in the hub.
  await f.restart();
  f.refuseStart = 'model availability is unknown or unavailable';
  f.onRefuse = async () => {
    f.refuseStart = null;
    // The refusal reflects the machine: its catalog now really omits the model.
    f.catalog = CATALOG.filter(row => row.value !== 'claude-sonnet-5');
  };
  await until(async () => { await f.tick(); return f.starts.length; }, 'refused POST');
  const old = f.starts[0];
  const waiting = await waitFor(f, thread => thread._gated_restart.phase === 'placement' && thread._gated_restart.request.waiting_reason && thread, 'visible wait');
  assert.match(waiting._gated_restart.request.waiting_reason, /claude-sonnet-5 is unavailable/);
  assert.ok(waiting._gated_restart.retry_after, 'the next attempt is bounded');
  for (let i = 0; i < 5; i++) await f.tick();
  assert.equal(f.starts.length, 1, 'no repeat POST during the interval');
  // The interval is over, the machine still omits the model: a fresh catalog, not the cached one, keeps it waiting.
  await f.change(thread => { thread._gated_restart.retry_after = past; });
  for (let i = 0; i < 5; i++) await f.tick();
  assert.equal(f.starts.length, 1, 'the cached catalog is not trusted again');
  const still = (await f.saved())._gated_restart;
  assert.match(still.request.waiting_reason, /unavailable/);
  assert.equal(still.request.state, 'pending');
  // The model returns: the same restart resumes in its pool without another action.
  f.catalog = CATALOG;
  await require('../app/agy-catalog.js').invalidateModelCatalog(f.hub, { machine: 'hub' });
  const next = await f.waitLaunch();
  assert.notEqual(next.name, old.name);
  assert.equal(f.starts.length, 2);
  assert.deepEqual([f.starts[1].quota_pool, f.starts[1].model], ['third-party', 'claude-sonnet-5']);
  assert.equal((await f.saved())._gated_restart.request.waiting_reason, undefined);
});

test('a normal Gemini restart asks placement for a confirmed model, waits visibly after a refusal and posts nothing in the interval', async t => {
  const f = await fixture(t, { lead: { quota_pool: 'gemini', model: 'gemini-3-pro', init_gate: undefined } });
  await f.change((thread, lead) => { delete thread._succession; delete thread.lead_succession; delete lead.restart_attempt; });
  f.hub.prepareCall = async (...args) => () => f.hub.call(...args);
  const sessions = require('../app/sessions.js');
  const original = sessions.preparePlacement;
  const flags = [];
  sessions.preparePlacement = (...args) => { flags.push(args[3]?.requireModelAvailable === true); return original.apply(sessions, args); };
  t.after(() => { sessions.preparePlacement = original; });
  f.refuseStart = 'model is unavailable on this machine';
  f.onRefuse = async () => { f.refuseStart = null; f.catalog = CATALOG.slice(1); };
  const outcome = await f.restart();
  assert.equal(outcome.state, 'pending');
  assert.ok(flags.length && flags.every(Boolean), 'every restart placement requires a confirmed model');
  assert.equal(f.starts.length, 1);
  const before = f.catalogs;
  await f.change(thread => { thread._live_restart.model_refusal.until = past; });
  for (let i = 0; i < 3; i++) await require('../app/live-restart.js').reconcileThread(f.hub, threadId);
  assert.ok(f.catalogs > before, 'a fresh catalog is read once the interval is over');
  const op = (await f.saved())._live_restart;
  assert.equal(op.state, 'pending');
  assert.equal(f.starts.length, 1, 'a fresh catalog omitting the model sends nothing');
  assert.match(op.waiting_reason, /gemini-3-pro is unavailable|unavailable/);
  assert.match(require('../app/live-restart.js').latestOutcome(await f.saved()).waiting_reason, /unavailable/);
  const first = f.starts[0];
  // The model returns: the same attempt sends exactly one fresh-ID POST in Gemini, with no fallback.
  f.catalog = CATALOG;
  await require('../app/agy-catalog.js').invalidateModelCatalog(f.hub, { machine: 'hub' });
  for (let i = 0; i < 4; i++) await require('../app/live-restart.js').reconcileThread(f.hub, threadId);
  assert.equal(f.starts.length, 2, 'exactly one more POST');
  assert.notEqual(f.starts[1].name, first.name);
  assert.deepEqual([f.starts[1].quota_pool, f.starts[1].model], ['gemini', 'gemini-3-pro']);
  const done = await f.saved();
  assert.equal(done._live_restart?.state, 'succeeded');
  assert.equal(done._live_restart?.waiting_reason, undefined);
  assert.equal(done._live_restart?.attempt_id, op.attempt_id);
});

test('a model refusal holds the same restart for its interval with the reason shown and no repeat POST', async t => {
  const f = await fixture(t, { lead: { quota_pool: 'gemini', model: 'gemini-3-pro', init_gate: undefined } });
  await f.change((thread, lead) => { delete thread._succession; delete thread.lead_succession; delete lead.restart_attempt; });
  f.hub.prepareCall = async (...args) => () => f.hub.call(...args);
  f.refuseStart = 'model is unavailable on this machine';
  await f.restart();
  const saved = await f.saved();
  assert.ok(Date.parse(saved._live_restart.model_refusal.until) > Date.now());
  const posts = f.starts.length;
  for (let i = 0; i < 4; i++) await require('../app/live-restart.js').reconcileThread(f.hub, threadId);
  assert.equal(f.starts.length, posts, 'no POST while the refusal interval runs');
  const waiting = (await f.saved()).sessions.find(item => item.status === 'waiting');
  assert.match(waiting?.waiting_reason || '', /unavailable/);
});

test('a stopped lineage lead still checks its pool model when Antigravity can start', async t => {
  const f = await fixture(t, { cells: { gemini: { model: 'gemini-3-pro', effort: 'high' }, 'gemini-third-party': null } });
  await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; });
  const succession = require('../app/succession.js');
  await assert.rejects(f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead, { attemptId: 'stopped-model' })), /model is not used/);
  assert.equal((await f.saved())._gated_restart, undefined);
  assert.equal(f.starts.length, 0);
});

test('a stopped lineage lead without a pool is refused whether Antigravity works or is blocked', async t => {
  for (const blocked of [false, true]) await t.test(blocked ? 'blocked' : 'working', async t => {
    const f = await fixture(t, { lead: { model: 'auto', quota_pool: undefined } });
    if (blocked) {
      Object.assign(f.machine.status, { native_starts: { projects: { [f.dir]: { lead: { required: true, clis: ['agy'] } } } },
        agy: { installed: false, logged_in: true, tool_observation: 'missing' } });
      usage.clearCache(f.hub);
    }
    await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; });
    const succession = require('../app/succession.js');
    await assert.rejects(f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead, { attemptId: 'stopped-no-pool' })), /no saved model or pool/);
    assert.equal((await f.saved())._gated_restart, undefined);
    assert.equal(f.starts.length, 0);
  });
});

test('a stopped gated restart shows a start problem until Try again admits one replacement', async t => {
  const f = await fixture(t);
  const waitBriefly = async check => {
    const deadline = Date.now() + 1000;
    do {
      const found = await check();
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < deadline);
    assert.fail('gated restart did not advance');
  };
  const succession = require('../app/succession.js');
  Object.assign(f.machine.status, {
    native_starts: { projects: { [f.dir]: { lead: { required: true, clis: ['agy'] } } } },
    agy: { installed: false, logged_in: true, tool_observation: 'missing' },
  });
  usage.clearCache(f.hub);
  await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; });
  await f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead, { quotaPool: 'third-party', attemptId: 'blocked-stopped' }));
  const waiting = await waitBriefly(async () => {
    await f.tick();
    const saved = await f.saved();
    return saved._gated_restart.request?.waiting_kind === 'start_problem' && saved;
  });
  const card = waiting.cards.find(item => item.reason === 'start_problem' && !item.answered);
  assert.ok(card);
  assert.equal(waiting._gated_restart.request.waiting_reason, 'Waiting: Antigravity on hub is not installed.');
  assert.equal(waiting.cards.some(item => item.blocker_type === 'sign_in' && !item.answered), false);
  assert.equal(f.starts.length, 0);
  Object.assign(f.machine.status.agy, { installed: true, version: '1.6.4', tool_observation: 'ready' });
  usage.clearCache(f.hub);
  await f.hub.press(threadId, card.id, { action: 'try-again' });
  await waitBriefly(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return op?.phase === 'dispatched' && f.starts.some(start => start.name === op.name);
  });
  const started = await f.saved();
  assert.equal(f.starts.length, 1);
  assert.equal(started.cards.find(item => item.id === card.id).answered, true);
  assert.equal(started._gated_restart.waiting_problems, undefined);
  assert.equal(started._gated_restart.request.waiting_kind, undefined);
});

test('a live gated restart reports the start problem before checking its model or stopping', async t => {
  const f = await fixture(t, { cells: { gemini: { model: 'gemini-3-pro', effort: 'high' }, 'gemini-third-party': null } });
  const policy = require('../app/succession-policy.js');
  const problem = { cause: 'missing' };
  t.mock.method(policy, 'checkStartPlacement', async () => ({ blocked: { gemini: problem },
    selection: { wait: { kind: 'start_problem', reason: 'Waiting: Antigravity on hub is not installed.' } } }));
  await refused(f, /Waiting: Antigravity on hub is not installed/);
});

test('a cleared start problem is saved even if recovery admission closes before launch', async t => {
  const f = await fixture(t);
  const succession = require('../app/succession.js');
  const policy = require('../app/succession-policy.js');
  const problem = { provider: 'gemini', machine: 'hub', cause: 'missing', version: null, minimum: '1.5.31' };
  await f.change(async (thread, lead) => {
    lead.live = false; lead.status = 'ended';
    thread._gated_restart = { from: lead.name, phase: 'placement', quota_pool: 'third-party',
      waiting_reason: 'Waiting for Antigravity', waiting_problems: [problem],
      request: { attempt_id: 'admission-closes', state: 'pending', waiting_reason: 'Waiting for Antigravity', waiting_kind: 'start_problem' } };
    await require('../app/start-problems.js').syncCard(f.hub, thread);
  });
  t.mock.method(policy, 'chooseSuccessor', async (_hub, thread) => {
    thread._archive_input_hold = { state: 'pending' };
    return { account: { id: 'default-gemini' }, provider: 'gemini', model: 'claude-sonnet-5', quota_pool: 'third-party' };
  });
  await succession.reconcileGated(f.hub, threadId);
  const saved = await f.saved();
  assert.equal(saved._gated_restart.phase, 'placement');
  assert.equal(saved._gated_restart.waiting_problems, undefined);
  assert.equal(saved._gated_restart.request.waiting_kind, undefined);
  assert.equal(saved.cards.find(item => item.reason === 'start_problem').answered, true);
  assert.equal(f.starts.length, 0);
});

test('cancelling a stopped gated restart closes its start-problem card', async t => {
  const f = await fixture(t);
  const succession = require('../app/succession.js');
  const problem = { provider: 'gemini', machine: 'hub', cause: 'missing', version: null, minimum: '1.5.31' };
  await f.change(async (thread, lead) => {
    lead.live = false; lead.status = 'ended';
    thread._gated_restart = { from: lead.name, phase: 'placement', quota_pool: 'third-party',
      waiting_reason: 'Waiting for Antigravity', waiting_problems: [problem],
      request: { attempt_id: 'cancel-wait', state: 'pending', waiting_reason: 'Waiting for Antigravity', waiting_kind: 'start_problem' } };
    await require('../app/start-problems.js').syncCard(f.hub, thread);
    thread._gated_restart.cancel_for = 'freeze';
  });
  await succession.reconcileGated(f.hub, threadId);
  const saved = await f.saved();
  assert.equal(saved._gated_restart.phase, 'cancelled');
  assert.equal(saved._gated_restart.request.state, 'failed');
  assert.equal(saved.cards.find(item => item.reason === 'start_problem').answered, true);
  assert.equal(f.starts.length, 0);
});

test('a stopped lineage lead drops an inherited blocked pool but waits for an explicitly requested one', async t => {
  for (const explicit of [false, true]) await t.test(explicit ? 'explicit pool' : 'inherited pool', async t => {
    const f = await fixture(t);
    Object.assign(f.machine.status, {
      native_starts: { projects: { [f.dir]: { lead: { required: true, clis: ['claude'] } } } },
      claude: { installed: true, logged_in: true, version: '2.1.358 (Claude Code)', tool_observation: 'ready' },
      agy: { installed: false, logged_in: true, tool_observation: 'missing' },
      accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }],
    });
    usage.clearCache(f.hub);
    await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; });
    const succession = require('../app/succession.js');
    await f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead, {
      ...(explicit ? { quotaPool: 'third-party' } : {}), attemptId: `pool-${explicit}`,
    }));
    let saved;
    const deadline = Date.now() + 1000;
    do {
      await f.tick();
      saved = await f.saved();
      if (explicit ? saved._gated_restart.request?.waiting_kind === 'start_problem' : f.starts.length) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < deadline);
    if (explicit) {
      assert.equal(saved._gated_restart.request.waiting_kind, 'start_problem');
      assert.ok(saved.cards.some(card => card.reason === 'start_problem' && !card.answered));
      assert.equal(f.starts.length, 0);
    } else {
      assert.equal(f.starts.length, 1);
      assert.equal(f.starts[0].cli, 'claude');
      assert.equal(f.starts[0].quota_pool, undefined);
      assert.equal(saved.provider, 'claude');
      assert.match(active(saved).note, /Antigravity skipped/);
    }
  });
});

test('a live gated restart keeps its blocked pool even when another AI can start', async t => {
  const f = await fixture(t);
  Object.assign(f.machine.status, {
    native_starts: { projects: { [f.dir]: { lead: { required: true, clis: ['claude'] } } } },
    claude: { installed: true, logged_in: true, version: '2.1.358 (Claude Code)', tool_observation: 'ready' },
    agy: { installed: false, logged_in: true, tool_observation: 'missing' },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }],
  });
  usage.clearCache(f.hub);
  await refused(f, /Waiting: Antigravity/);
});

test('recovery closes the start-problem card in its save only when no other session waits', async t => {
  for (const helper of [false, true]) await t.test(helper ? 'helper still waits' : 'restart was the only wait', async t => {
    const f = await fixture(t);
    const problem = { provider: 'gemini', machine: 'hub', cause: 'missing' };
    await f.change(async (thread, lead) => {
      thread._gated_restart = { name: lead.name, phase: 'initializing', waiting_problems: [problem],
        request: { state: 'pending', waiting_kind: 'start_problem', waiting_reason: 'Waiting' } };
      if (helper) thread.sessions.push({ name: 'wc-helper', role: 'worker', live: true, status: 'waiting',
        waiting_kind: 'start_problem', waiting_problems: [problem] });
      await require('../app/start-problems.js').syncCard(f.hub, thread);
      lead.init_gate = { state: 'recovering', submit_id: 'fixture', failure: 'failed' };
    });
    const saved = await f.saved();
    assert.equal(saved._gated_restart.phase, 'recovery');
    assert.equal(saved._gated_restart.waiting_problems, undefined);
    assert.equal(!!saved.cards.find(card => card.reason === 'start_problem').answered, !helper);
  });
});

test('archiving a stopped gated restart closes its waiting start-problem card', async t => {
  const f = await fixture(t);
  Object.assign(f.machine.status, {
    native_starts: { projects: { [f.dir]: { lead: { required: true, clis: ['agy'] } } } },
    agy: { installed: false, logged_in: true, tool_observation: 'missing' },
  });
  usage.clearCache(f.hub);
  await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; });
  await f.change((thread, lead) => require('../app/succession.js').requestGatedRestart(f.hub, thread, lead,
    { quotaPool: 'third-party', attemptId: 'archive-wait' }));
  const waiting = await until(async () => {
    await f.tick();
    const saved = await f.saved();
    return saved._gated_restart?.request?.waiting_kind === 'start_problem' && saved;
  });
  const card = waiting.cards.find(item => item.reason === 'start_problem' && !item.answered);
  assert.ok(card);
  await f.hub.archive(threadId, 'user');
  const saved = await f.saved();
  assert.equal(saved.cards.find(item => item.id === card.id).answered, true);
  assert.equal(saved.cards.find(item => item.id === card.id).resolved_note, 'Thread archived');
  assert.equal(f.starts.length, 0);
});

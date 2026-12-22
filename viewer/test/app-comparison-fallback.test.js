'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const rounds = require('../app/comparison-rounds');
const results = require('../app/comparison-results');
const workflow = require('../app/comparison-workflow');
const fallback = require('../app/comparison-fallback');
const { choose } = require('../app/balancer');
const { PROVIDERS } = require('../app/providers');
const wc = require('../app/wc');
const { Hub } = require('../app/hub');
const sessions = require('../app/sessions');
const { makeTemp } = require('../../test-support/run-dir');
const { MachineService } = require('../../machine/service');
const { setup, close, thread, card, api, machinePost } = require('./helpers/app');

const execFileAsync = promisify(execFile);
const REV = 'a'.repeat(40);
const BUILD = { run_id: 'run1', approval_id: 'approved1', mode: 'comparison' };

function threadFixture(p1 = 'claude', p2 = 'gpt') {
  const lead = { name: 'lead', role: 'lead', live: true, status: 'ready', provider: p1 };
  const sub = {
    name: 'sub',
    role: 'sub-lead',
    live: true,
    status: 'ready',
    attempt_id: 'sub-a',
    local_run_id: 'run1',
    comparison_build: structuredClone(BUILD),
    provider: p1,
  };
  const v1 = {
    name: 'v1',
    role: 'verifier',
    started_by: 'sub',
    attempt_id: 'v1a',
    local_run_id: 'run1',
    live: true,
    status: 'ready',
    provider: p2,
    note: `Could not use ${p1}; using ${p2}.`,
    launch_confirmed: true,
    comparison_build: structuredClone(BUILD),
    comparison_report: { round_id: 'r1', slot: 1, pass: 1, revision: REV, slot_count: 2 },
  };
  const s = {
    id: 't1',
    machine: 'hub',
    local_run_id: 'run1',
    comparison_build: structuredClone(BUILD),
    sessions: [lead, sub, v1],
    cards: [],
    comparison_rounds: [{
      id: 'r1',
      open_attempt: 'open1',
      starter: 'sub',
      starter_attempt: 'sub-a',
      build: structuredClone(BUILD),
      local_run_id: 'run1',
      pass: 1,
      revision: REV,
      slots: [
        { slot: 1, children: [{ name: 'v1', attempt_id: 'v1a', started_by: 'sub', machine: 'hub', revision: REV }] },
        { slot: 2, children: [] },
      ],
      sealed: false,
    }],
  };
  return { thread: s, sub, v1 };
}

test('CLI verification-omit flags parse strictly and reject wrong slots/args', () => {
  assert.deepEqual(
    wc.sessionRequest('verification-omit', ['--verification-round', 'round-1', '--verification-slot', '2']),
    { path: '/session', body: { action: 'verification-omit', verification_round: 'round-1', verification_slot: 2 } },
  );
  assert.throws(() => wc.sessionRequest('verification-omit', ['--verification-round', 'r1', '--verification-slot', '1']), /verification-slot 2/);
  assert.throws(() => wc.sessionRequest('verification-omit', ['--verification-round', 'r1', '--verification-slot', '3']), /verification-slot 2/);
  assert.throws(() => wc.sessionRequest('verification-omit', ['--verification-slot', '2']), /verification-round/);
  assert.throws(() => wc.sessionRequest('verification-omit', ['extra', '--verification-round', 'r1', '--verification-slot', '2']), /verification-round/);
});

test('fallback helper, rounds, results, workflow and balancer preserve ordinary rosters and filter only authenticated omissions', async () => {
  // Balancer provider choices remain untouched when distinct built providers are available.
  const bState = await makeTemp('balancer-check-');
  const bHub = new Hub({ stateDir: bState });
  await bHub.state.init();
  bHub.machines = async () => ({ hub: { name: 'hub' } });
  bHub.call = async () => ({
    claude: { installed: true, logged_in: true },
    codex: { installed: true, logged_in: true },
    accounts: [
      { id: 'default-claude', cli: 'claude', logged_in: true },
      { id: 'default-gpt', cli: 'codex', logged_in: true },
    ],
  });
  bHub.allThreads = async () => [];
  const picked1 = await choose(bHub, { machine: 'hub' }, 'verifier', 'top', { provider: 'claude' });
  const picked2 = await choose(bHub, { machine: 'hub' }, 'verifier', 'top', { provider: 'gpt' });
  assert.equal(picked1.provider, 'claude');
  assert.equal(picked1.note, undefined);
  assert.equal(picked2.provider, 'gpt');
  assert.equal(picked2.note, undefined);

  // parseFallbackNote accepts only real provider-switch notes.
  assert.deepEqual(fallback.parseFallbackNote('Could not use claude; using gpt.'), { requested: 'claude', actual: 'gpt' });
  assert.equal(fallback.parseFallbackNote('Could not use claude; using claude.'), null);
  assert.equal(fallback.parseFallbackNote('Could not use fake; using gpt.'), null);
  assert.equal(fallback.parseFallbackNote('unrelated note'), null);

  // Case 1 policy: unomitted 2-slot missing slot 2 is rejected; authenticated omission filters slot 2 cleanly.
  const f1 = threadFixture();
  assert.throws(() => rounds.roster(f1.thread, f1.sub, 'r1', true), /unbound slots/);
  const auth1 = fallback.authorizeOmission(f1.thread, f1.sub, { verification_round: 'r1', verification_slot: 2 });
  assert.equal(auth1.reason, 'first_fallback');
  f1.thread.comparison_rounds[0].slots[1].omission = {
    ...auth1.omission,
    state: 'accepted',
    receipt: fallback.verifyOmitReply(auth1.request, { omitted: true, ...auth1.request }),
  };
  assert.throws(() => rounds.bind(f1.thread, f1.sub, { round_id: 'r1', slot: 2, name: 'v2', attempt_id: 'v2a', machine: 'hub', revision: REV }), /omitted/);
  assert.throws(() => rounds.verifierReport(f1.thread, f1.sub, 'r1', 2), /omitted/);
  const sealed1 = rounds.roster(f1.thread, f1.sub, 'r1', true);
  assert.deepEqual(sealed1.children.map(c => c.slot), [1]);
  assert.deepEqual(fallback.orderedEligibleCohort(f1.thread, f1.thread.comparison_rounds[0]).map(c => c.name), ['v1']);

  const reserved1 = results.reserveVerifier(f1.thread, f1.v1, 'hub', { event_id: 'ev1' });
  assert.deepEqual(
    results.resolve(f1.thread, 'hub', reserved1.id, f1.sub, {
      machine: 'hub',
      sharing_session: 'sub',
      run_id: 'run1',
      result_ids: [reserved1.id],
      cohort: fallback.orderedEligibleCohort(f1.thread, f1.thread.comparison_rounds[0]),
    }).binding.slot,
    1,
  );
  // Proof claiming slot 2 even alongside omitted slot 2 is rejected.
  assert.throws(() => results.resolve(f1.thread, 'hub', reserved1.id, f1.sub, {
    machine: 'hub',
    sharing_session: 'sub',
    run_id: 'run1',
    result_ids: [reserved1.id],
    cohort: [{ slot: 1, name: 'v1', attempt_id: 'v1a', started_by: 'sub', machine: 'hub', revision: REV }, { slot: 2, name: 'v2', attempt_id: 'v2a', started_by: 'sub', machine: 'hub', revision: REV }],
  }), { status: 409 });

  // Case 2 policy & malformed/foreign omission rejection.
  const f2 = threadFixture('claude', 'gpt');
  delete f2.v1.note;
  f2.v1.provider = 'claude';
  const v2 = {
    name: 'v2',
    role: 'verifier',
    started_by: 'sub',
    attempt_id: 'v2a',
    local_run_id: 'run1',
    live: false,
    status: 'stopped',
    provider: 'claude',
    note: 'Could not use gpt; using claude.',
    launch_confirmed: true,
    comparison_build: structuredClone(BUILD),
    comparison_report: { round_id: 'r1', slot: 2, pass: 1, revision: REV, slot_count: 2 },
  };
  f2.thread.sessions.push(v2);
  f2.thread.comparison_rounds[0].slots[1].children.push({ name: 'v2', attempt_id: 'v2a', started_by: 'sub', machine: 'hub', revision: REV });
  const auth2 = fallback.authorizeOmission(f2.thread, f2.sub, { verification_round: 'r1', verification_slot: 2 });
  assert.equal(auth2.reason, 'second_same_provider');
  f2.thread.comparison_rounds[0].slots[1].omission = {
    ...auth2.omission,
    state: 'accepted',
    receipt: { omitted: true, ...auth2.request },
  };
  f2.thread.comparison_rounds[0]._closed_children = ['v2'];
  f2.thread.comparison_rounds[0]._registrations = [{ result_id: 'r-v2', payload: { session: 'v2', attempt_id: 'v2a' }, state: 'abandoned' }];
  assert.equal(fallback.isAuthenticatedOmission(f2.thread, f2.thread.comparison_rounds[0], f2.thread.comparison_rounds[0].slots[1]), true);
  assert.throws(() => results.reserveVerifier(f2.thread, v2, 'hub', { event_id: 'ev2' }), { status: 409 });
  const sealed2 = rounds.roster(f2.thread, f2.sub, 'r1', true);
  assert.deepEqual(sealed2.children.map(c => c.slot), [1]);

  // Original 1-slot and 2-slot rosters without omissions preserve exact ordinary behavior.
  const ord1 = threadFixture('claude', 'gpt');
  delete ord1.v1.note;
  ord1.thread.comparison_rounds[0].slots.pop();
  ord1.v1.comparison_report.slot_count = 1;
  assert.deepEqual(rounds.roster(ord1.thread, ord1.sub, 'r1', true).children.map(c => c.slot), [1]);

  const ord2 = threadFixture('claude', 'gpt');
  delete ord2.v1.note;
  ord2.thread.sessions.push({
    ...ord2.v1, name: 'v2', attempt_id: 'v2a', provider: 'gpt',
    comparison_report: { round_id: 'r1', slot: 2, pass: 1, revision: REV, slot_count: 2 },
  });
  ord2.thread.comparison_rounds[0].slots[1].children.push({ name: 'v2', attempt_id: 'v2a', started_by: 'sub', machine: 'hub', revision: REV });
  assert.deepEqual(rounds.roster(ord2.thread, ord2.sub, 'r1', true).children.map(c => c.slot), [1, 2]);

  // Malformed / foreign omissions are rejected at roster and resolve.
  for (const corrupt of [
    t => { t.comparison_rounds[0].slots[1].omission.state = 'pending'; },
    t => { t.comparison_rounds[0].slots[1].omission.receipt.slot = 1; },
    t => { t.comparison_rounds[0].slots[1].omission.request.local_run_id = 'foreign'; },
    t => { t.comparison_rounds[0]._closed_children = []; },
    t => { t.comparison_rounds[0]._registrations[0].state = 'pending'; },
    t => { t.sessions.find(s => s.name === 'v2').live = true; t.sessions.find(s => s.name === 'v2').status = 'ready'; },
    t => { t.sessions.find(s => s.name === 'v2').provider = 'gemini'; t.sessions.find(s => s.name === 'v2').note = 'Could not use gpt; using gemini.'; },
  ]) {
    const bad = structuredClone(f2.thread);
    corrupt(bad);
    assert.equal(fallback.isAuthenticatedOmission(bad, bad.comparison_rounds[0], bad.comparison_rounds[0].slots[1]), false);
    const badSub = bad.sessions.find(s => s.name === 'sub');
    const badV1 = bad.sessions.find(s => s.name === 'v1');
    bad.comparison_rounds[0].sealed = false;
    assert.throws(() => rounds.roster(bad, badSub, 'r1', true), { status: 409 });
    // Even if forced sealed with corrupted omission, results.resolve rejects.
    bad.comparison_rounds[0].sealed = true;
    const res1 = results.reserveVerifier(bad, badV1, 'hub', { event_id: 'ev1b' });
    assert.throws(() => results.resolve(bad, 'hub', res1.id, badSub, {
      machine: 'hub',
      sharing_session: 'sub',
      run_id: 'run1',
      result_ids: [res1.id],
      cohort: [{ slot: 1, name: 'v1', attempt_id: 'v1a', started_by: 'sub', machine: 'hub', revision: REV }],
    }), { status: 409 });
  }

  // Third-provider fallback or honoured slot 2 are refused by authorizeOmission.
  const f3 = threadFixture('claude', 'gpt');
  delete f3.v1.note; f3.v1.provider = 'claude';
  f3.thread.sessions.push({ ...f3.v1, name: 'v2', attempt_id: 'v2a', live: false, status: 'stopped', provider: 'gemini', note: 'Could not use gpt; using gemini.', comparison_report: { round_id: 'r1', slot: 2, pass: 1, revision: REV, slot_count: 2 } });
  f3.thread.comparison_rounds[0].slots[1].children.push({ name: 'v2', attempt_id: 'v2a', started_by: 'sub', machine: 'hub', revision: REV });
  assert.throws(() => fallback.authorizeOmission(f3.thread, f3.sub, { verification_round: 'r1', verification_slot: 2 }), /slot 1 provider/);
});

async function integrationFixture(t, providersConfigured) {
  const ctx = await setup({ machine: { identityRoles: ['verifier'] } });
  const state = {
    heads: [],
    abandoned: [],
    omissions: new Map(),
    verifierReports: [],
    failNextOmitStatus: null,
    tamperNextOmitReply: false,
    machineAliveOverrides: new Map(),
  };

  const readBody = req => new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
  const sendJson = (res, status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };

  const proxy = http.createServer(async (req, res) => {
    if (req.headers['x-wheelchair-machine-secret'] !== ctx.machine.secret) {
      return sendJson(res, 401, { error: 'machine secret required' });
    }
    if (req.url === '/v1/comparisons/heads' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      state.heads.push(body);
      return sendJson(res, 200, { revision: REV });
    }
    if (req.url === '/v1/sessions' && req.method === 'GET') {
      const list = Array.from(ctx.machine.sessions.values()).map(s => ({
        name: s.name,
        thread_id: s.thread_id,
        managed: true,
        session_instance: s.session_instance,
        pane_generation: s.pane_generation,
        status: s.status,
        running: state.machineAliveOverrides.has(s.name) ? state.machineAliveOverrides.get(s.name) : s.running !== false && s.status !== 'stopped',
      }));
      return sendJson(res, 200, list);
    }
    if (req.url === '/v1/comparisons/abandon' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      state.abandoned.push(body);
      return sendJson(res, 200, { abandoned: true });
    }
    if (req.url === '/v1/comparisons/omit' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (state.failNextOmitStatus) {
        const status = state.failNextOmitStatus;
        state.failNextOmitStatus = null;
        if (status === 503) {
          // Simulate machine recording omission before lost reply on first try.
          state.omissions.set(`${body.thread_id}:${body.local_run_id}:${body.round_id}`, {
            omitted: true,
            thread_id: body.thread_id,
            local_run_id: body.local_run_id,
            round_id: body.round_id,
            slot: 2,
            session: body.session,
            attempt_id: body.attempt_id,
          });
        }
        return sendJson(res, status, { error: 'simulated omit failure' });
      }
      const key = `${body.thread_id}:${body.local_run_id}:${body.round_id}`;
      const existing = state.omissions.get(key);
      if (existing) {
        if (existing.session !== body.session || existing.attempt_id !== body.attempt_id) {
          return sendJson(res, 409, { error: 'comparison omission conflict' });
        }
        return sendJson(res, 200, existing);
      }
      const reply = {
        omitted: true,
        thread_id: body.thread_id,
        local_run_id: body.local_run_id,
        round_id: body.round_id,
        slot: 2,
        session: body.session,
        attempt_id: body.attempt_id,
      };
      if (state.tamperNextOmitReply) {
        state.tamperNextOmitReply = false;
        return sendJson(res, 200, { ...reply, slot: 1 });
      }
      state.omissions.set(key, reply);
      return sendJson(res, 200, reply);
    }
    if (req.url === '/v1/comparisons/verifier-report' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (state.abandoned.some(a => a.session === body.session && a.attempt_id === body.attempt_id)) {
        return sendJson(res, 403, { error: 'comparison request refused' });
      }
      state.verifierReports.push(body);
      return sendJson(res, 200, { accepted: true, result_id: body.result_id });
    }
    const upstream = http.request({ host: '127.0.0.1', port: ctx.machine.port, method: req.method, path: req.url, headers: req.headers }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));

  // Agent proxy so real `wc.js` CLI can talk to Hub /machine/session cleanly.
  const hub = new Hub({ stateDir: ctx.state });
  const cliProxy = http.createServer(async (req, res) => {
    if (req.url === '/v1/agent/session' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const token = req.headers['x-wheelchair-session-token'];
      const t = (await hub.allThreads()).find(item => item.sessions.some(s => s.token === token));
      const caller = t?.sessions.find(s => s.token === token);
      if (!caller) return sendJson(res, 401, { error: 'unauthorized' });
      const result = await machinePost(ctx, '/machine/session', { ...body, calling_session: caller.name });
      return sendJson(res, result.status, result.body);
    }
    sendJson(res, 404, { error: 'not found' });
  });
  await new Promise(resolve => cliProxy.listen(0, '127.0.0.1', resolve));

  t.after(async () => {
    await close(ctx);
    await new Promise(resolve => proxy.close(resolve));
    await new Promise(resolve => cliProxy.close(resolve));
  });

  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret },
  }));
  await api(ctx, '/settings/preferences', { method: 'PUT', body: { review_families: 'both' } });

  const made = await thread(ctx);
  const lead = made.sessions[0].name;
  const approval = await card(ctx, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  const pressed = await api(ctx, `/threads/${made.id}/cards/${approval.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
  assert.equal(pressed.status, 202);

  // Two distinct builders trigger `both` review_families; second worker uses distinct provider.
  const subStart = await machinePost(ctx, '/machine/session', { action: 'start', calling_session: lead, role: 'sub-lead', attempt_id: 'sub1' });
  assert.equal(subStart.status, 200, JSON.stringify(subStart.body));
  const subName = subStart.body.session.name;
  const progress = await card(ctx, made.id, subName, {
    kind: 'progress', done: 0, total: 2, machines: ['hub'], choice_waiting: false,
    tasks: [{ id: 'T1', title: 'First', status: 'in_progress' }, { id: 'T2', title: 'Second', status: 'in_progress' }],
  });
  assert.equal(progress.status, 202);
  const w1 = await machinePost(ctx, '/machine/session', { action: 'start', calling_session: subName, role: 'worker', attempt_id: 'w1', task: 'T1', provider: 'claude' });
  assert.equal(w1.status, 200, JSON.stringify(w1.body));
  const w2 = await machinePost(ctx, '/machine/session', { action: 'start', calling_session: subName, role: 'worker', attempt_id: 'w2', task: 'T2', provider: 'gpt' });
  assert.equal(w2.status, 200, JSON.stringify(w2.body));

  return { ctx, state, hub, made, lead, subName, cliOrigin: `http://127.0.0.1:${cliProxy.address().port}` };
}

test('hub/machine integration: Case 1 first_fallback survives lost reply via retryQueues and explicit CLI retry', async t => {
  const f = await integrationFixture(t);
  const post = data => machinePost(f.ctx, '/machine/session', { calling_session: f.subName, ...data });

  const opened = await post({ action: 'verification-open', attempt: 'o1', pass: 1, slots: 2 });
  assert.equal(opened.status, 200);
  const roundId = opened.body.round_id;

  // Pause claude account right before launching v1 so --provider claude falls back to gpt.
  const pauseClaude = await api(f.ctx, '/settings/accounts/default-claude', { method: 'PUT', body: { paused: true } });
  assert.equal(pauseClaude.status, 200);
  const v1 = await post({ action: 'start', role: 'verifier', attempt_id: 'v1', provider: 'claude', verification_round: roundId, verification_slot: 1 });
  assert.equal(v1.status, 200);
  assert.equal(v1.body.session.provider, 'gpt');
  assert.match(v1.body.note, /^Could not use claude; using gpt\.$/);

  // Tampered machine reply must refuse cleanly without leaving pending omission wedged.
  f.state.tamperNextOmitReply = true;
  assert.equal((await post({ action: 'verification-omit', verification_round: roundId, verification_slot: 2 })).status, 409);
  assert.equal((await f.hub.thread(f.made.id)).comparison_rounds[0].slots[1].omission, undefined);

  // Foreign caller (lead instead of original sub-lead starter) must be refused.
  assert.equal((await machinePost(f.ctx, '/machine/session', {
    calling_session: f.lead, action: 'verification-omit', verification_round: roundId, verification_slot: 2,
  })).status, 409);

  // Simulated 503 lost reply persists pending state so retryQueues completes it durably!
  f.state.failNextOmitStatus = 503;
  const lost = await post({ action: 'verification-omit', verification_round: roundId, verification_slot: 2 });
  assert.equal(lost.status, 503);
  const afterLost = await f.hub.thread(f.made.id);
  assert.equal(afterLost.comparison_rounds[0].slots[1].omission.state, 'pending');
  assert.equal(sessions.needsQueueRetry({ ...afterLost, sessions: [] }), true);
  f.hub.threadWork.apply({ ...afterLost, sessions: [] });
  f.hub.initialized = true;
  assert.deepEqual(await f.hub.threadWork.candidateIds(f.hub, 'queue_retry'), [f.made.id]);

  await sessions.retryQueues(f.hub);
  const retried = await f.hub.thread(f.made.id);
  assert.equal(retried.comparison_rounds[0].slots[1].omission.state, 'accepted');
  assert.equal(retried.comparison_rounds[0].slots[1].omission.reason, 'first_fallback');
  assert.equal(sessions.needsQueueRetry({ ...retried, sessions: [] }), false);

  // Explicit CLI replay via real wc.js subprocess works idempotently and returns exact receipt.
  const subSession = retried.sessions.find(s => s.name === f.subName);
  const cliEnv = { ...process.env, WHEELCHAIR_SESSION_TOKEN: subSession.token, WHEELCHAIR_MACHINE_ORIGIN: f.cliOrigin };
  delete cliEnv.WHEELCHAIR_MACHINE_URL;
  const { stdout } = await execFileAsync(process.execPath, [
    path.resolve(__dirname, '../app/wc.js'), 'session', 'verification-omit',
    '--verification-round', roundId, '--verification-slot', '2',
  ], { env: cliEnv });
  const cliReceipt = JSON.parse(stdout.trim());
  assert.deepEqual(cliReceipt, {
    omitted: true,
    thread_id: f.made.id,
    local_run_id: retried.local_run_id,
    round_id: roundId,
    slot: 2,
    session: v1.body.session.name,
    attempt_id: 'v1',
  });

  // Subsequent attempt to launch slot 2 is rejected cleanly.
  assert.equal((await post({ action: 'start', role: 'verifier', attempt_id: 'v2', provider: 'gpt', verification_round: roundId, verification_slot: 2 })).status, 409);

  // Roster seals with only slot 1 and resolve validates 1 eligible cohort member.
  const latest = await f.hub.thread(f.made.id);
  const starter = latest.sessions.find(s => s.name === f.subName);
  const child1 = latest.sessions.find(s => s.name === v1.body.session.name);
  const selected1 = workflow.selectVerifier(latest, child1, 'hub', { event_id: 'ev1', report_text: 'pass' });
  const sealed = rounds.roster(latest, starter, roundId, true);
  assert.deepEqual(sealed.children.map(c => c.slot), [1]);
  await f.hub.save(latest);
  const resolved = results.resolve(latest, 'hub', selected1.id, starter, {
    machine: 'hub',
    sharing_session: starter.name,
    run_id: latest.local_run_id,
    result_ids: [selected1.id],
    cohort: sealed.children,
  });
  assert.equal(resolved.binding.slot, 1);
});

test('hub/machine integration: Case 2 second_same_provider requires stopped slot 2, keeps late report private and survives lost reply', async t => {
  const f = await integrationFixture(t);
  const post = data => machinePost(f.ctx, '/machine/session', { calling_session: f.subName, ...data });

  const opened = await post({ action: 'verification-open', attempt: 'o2', pass: 1, slots: 2 });
  assert.equal(opened.status, 200);
  const roundId = opened.body.round_id;

  const v1 = await post({ action: 'start', role: 'verifier', attempt_id: 'v1', provider: 'claude', verification_round: roundId, verification_slot: 1 });
  assert.equal(v1.status, 200);
  assert.equal(v1.body.session.provider, 'claude');

  // Now simulate gpt unavailable at v2 start so balancer picks claude with fallback note.
  const pauseGpt = await api(f.ctx, '/settings/accounts/default-gpt', { method: 'PUT', body: { paused: true } });
  assert.equal(pauseGpt.status, 200);
  const v2 = await post({ action: 'start', role: 'verifier', attempt_id: 'v2', provider: 'gpt', verification_round: roundId, verification_slot: 2 });
  assert.equal(v2.status, 200);
  assert.equal(v2.body.session.provider, 'claude');
  assert.match(v2.body.note, /^Could not use gpt; using claude\.$/);

  // Refused while v2 is still running.
  assert.equal((await post({ action: 'verification-omit', verification_round: roundId, verification_slot: 2 })).status, 409);

  // Stop v2, then ALSO pretend machine still reports v2 running -> still refused!
  assert.equal((await post({ action: 'stop', name: v2.body.session.name })).status, 200);
  f.state.machineAliveOverrides.set(v2.body.session.name, true);
  assert.equal((await post({ action: 'verification-omit', verification_round: roundId, verification_slot: 2 })).status, 409);
  f.state.machineAliveOverrides.delete(v2.body.session.name);

  // Even if v2 had a pending registration recorded earlier, retryQueues skips it and omission abandons it.
  const preOmit = await f.hub.thread(f.made.id);
  const child2 = preOmit.sessions.find(s => s.name === v2.body.session.name);
  const earlyReg = workflow.selectVerifier(preOmit, child2, 'hub', { event_id: 'ev2-private', report_text: 'private v2 report' });
  await f.hub.save(preOmit);

  // Explicit CLI retry succeeds even after lost first reply (503).
  f.state.failNextOmitStatus = 503;
  assert.equal((await post({ action: 'verification-omit', verification_round: roundId, verification_slot: 2 })).status, 503);
  const pendingState = await f.hub.thread(f.made.id);
  assert.equal(pendingState.comparison_rounds[0].slots[1].omission.state, 'pending');

  // Verify retryVerifierRegistrations does NOT send v2's private report while omission is pending.
  const savedCountBefore = f.state.verifierReports.length;
  await sessions.retryQueues(f.hub);
  assert.equal(f.state.verifierReports.length, savedCountBefore);

  const finalized = await f.hub.thread(f.made.id);
  const om = finalized.comparison_rounds[0].slots[1].omission;
  assert.equal(om.state, 'accepted');
  assert.equal(om.reason, 'second_same_provider');
  assert.equal(om.replaced_slot_child.session, v2.body.session.name);
  assert.equal(om.replaced_slot_child.requested_provider, 'gpt');
  assert.equal(om.replaced_slot_child.provider, 'claude');
  assert.ok(finalized.comparison_rounds[0]._closed_children.includes(v2.body.session.name));
  assert.equal(finalized.comparison_rounds[0]._registrations.find(r => r.result_id === earlyReg.id).state, 'abandoned');
  assert.equal(f.state.abandoned.some(a => a.session === v2.body.session.name && a.attempt_id === 'v2'), true);

  // Late turn-ended / result for stopped v2 cannot enter comparison registrations or resolve proof.
  assert.throws(() => workflow.selectVerifier(finalized, finalized.sessions.find(s => s.name === v2.body.session.name), 'hub', { event_id: 'ev2-late', report_text: 'late' }), { status: 409 });

  const starter = finalized.sessions.find(s => s.name === f.subName);
  const child1 = finalized.sessions.find(s => s.name === v1.body.session.name);
  const sel1 = workflow.selectVerifier(finalized, child1, 'hub', { event_id: 'ev1', report_text: 'v1 report' });
  const sealed = rounds.roster(finalized, starter, roundId, true);
  assert.deepEqual(sealed.children.map(c => c.slot), [1]);
  await f.hub.save(finalized);
  const resolved = results.resolve(finalized, 'hub', sel1.id, starter, {
    machine: 'hub',
    sharing_session: starter.name,
    run_id: finalized.local_run_id,
    result_ids: [sel1.id],
    cohort: sealed.children,
  });
  assert.equal(resolved.binding.reporter, v1.body.session.name);
});

test('real Hub <-> real MachineService HTTP omission works end to end for Case 2 with stopped + abandoned slot 2', async t => {
  const ctx = await setup();
  const root = await makeTemp('real-hub-machine-omit-');
  const mState = path.join(root, 'machine');
  const repo = path.join(root, 'repo');
  await fs.mkdir(mState);
  await fs.mkdir(repo);
  const secretPath = path.join(root, 'secret');
  await fs.writeFile(secretPath, 'real-secret');
  await fs.writeFile(path.join(mState, 'machine.json'), JSON.stringify({ secret_file: secretPath, host: '127.0.0.1', port: 0 }));

  const made = await thread(ctx);
  const subName = `wc-${made.id}-sub`;
  const v1Name = `wc-${made.id}-v1`;
  const v2Name = `wc-${made.id}-v2`;
  const live = new Set([subName, v1Name, v2Name]);
  const service = new MachineService({ stateDir: mState });
  service.liveTmux = () => new Set(live);
  service.comparisonPaneMatches = session => live.has(session.name);
  await service.listen();
  t.after(async () => {
    await close(ctx);
    await new Promise(resolve => service.server.close(resolve));
  });

  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: service.server.address().port, secret: 'real-secret' },
  }));

  const hub = new Hub({ stateDir: ctx.state });
  const build = { run_id: 'run-real', approval_id: 'app-real', mode: 'comparison' };
  const tState = await hub.thread(made.id);
  tState.machine = 'hub';
  tState.local_run_id = 'run-real';
  tState.comparison_build = structuredClone(build);
  tState.sessions.push(
    { name: subName, role: 'sub-lead', attempt_id: 'sub-a', local_run_id: 'run-real', live: true, status: 'ready', comparison_build: structuredClone(build), provider: 'claude' },
    { name: v1Name, role: 'verifier', started_by: subName, attempt_id: 'v1-a', local_run_id: 'run-real', live: true, status: 'ready', provider: 'claude', launch_confirmed: true, comparison_build: structuredClone(build), comparison_report: { round_id: 'round-real', slot: 1, pass: 1, revision: REV, slot_count: 2 } },
    { name: v2Name, role: 'verifier', started_by: subName, attempt_id: 'v2-a', local_run_id: 'run-real', live: false, status: 'stopped', provider: 'claude', note: 'Could not use gpt; using claude.', launch_confirmed: true, comparison_build: structuredClone(build), comparison_report: { round_id: 'round-real', slot: 2, pass: 1, revision: REV, slot_count: 2 } },
  );
  tState.comparison_rounds = [{
    id: 'round-real',
    open_attempt: 'open-real',
    starter: subName,
    starter_attempt: 'sub-a',
    build: structuredClone(build),
    local_run_id: 'run-real',
    pass: 1,
    revision: REV,
    slots: [
      { slot: 1, children: [{ name: v1Name, attempt_id: 'v1-a', started_by: subName, machine: 'hub', revision: REV }] },
      { slot: 2, children: [{ name: v2Name, attempt_id: 'v2-a', started_by: subName, machine: 'hub', revision: REV }] },
    ],
    sealed: false,
  }];
  await hub.save(tState);

  service.sessions = {
    [subName]: { name: subName, thread_id: made.id, role: 'sub-lead', attempt_id: 'sub-a', token: 'sub-tok', session_instance: 'sub-inst', status: 'ready', created_at: '2026-01-01T00:00:00Z', worktree: repo, comparison_build: build, comparison_launch: 'started' },
    [v1Name]: { name: v1Name, thread_id: made.id, role: 'verifier', attempt_id: 'v1-a', session_instance: 'v1-inst', status: 'ready', created_at: '2026-01-01T00:01:00Z', started_by: subName, started_by_instance: 'sub-inst', worktree: repo, comparison_build: build, comparison_launch: 'started', comparison_report: { round_id: 'round-real', slot: 1, pass: 1, revision: REV, slot_count: 2 } },
    [v2Name]: { name: v2Name, thread_id: made.id, role: 'verifier', attempt_id: 'v2-a', session_instance: 'v2-inst', status: 'stopped', created_at: '2026-01-01T00:01:30Z', started_by: subName, started_by_instance: 'sub-inst', worktree: repo, comparison_build: build, comparison_launch: 'started', comparison_report: { round_id: 'round-real', slot: 2, pass: 1, revision: REV, slot_count: 2 } },
  };
  await service.persistSessions();

  // Machine still sees v2Name live in tmux -> real Hub -> real Machine GET /v1/sessions refuses 409!
  await assert.rejects(
    hub.sessionRequest({ calling_session: subName, action: 'verification-omit', verification_round: 'round-real', verification_slot: 2 }),
    { status: 409 },
  );

  // Stop v2Name on tmux -> real Hub <-> real Machine succeeds and updates both hub round & machine journal + s1.comparison_omission.
  live.delete(v2Name);
  const receipt = await hub.sessionRequest({ calling_session: subName, action: 'verification-omit', verification_round: 'round-real', verification_slot: 2 });
  assert.deepEqual(receipt, { omitted: true, thread_id: made.id, local_run_id: 'run-real', round_id: 'round-real', slot: 2, session: v1Name, attempt_id: 'v1-a' });
  const savedHub = await hub.thread(made.id);
  assert.equal(savedHub.comparison_rounds[0].slots[1].omission.state, 'accepted');
  assert.ok(service.sessions[v1Name].comparison_omission);
  assert.equal((await service.comparison.journal.status()).omissions.length, 1);
  assert.equal((await service.comparison.journal.status()).abandoned_attempts.length, 1);
});

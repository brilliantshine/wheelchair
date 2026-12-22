'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const { GREEK } = require('../app/names.js');
const { api, card, event, machinePost, thread } = require('./helpers/app.js');
const { waitForSubmitted, withContext, createThread, startSublead, startVerifier } = require('./helpers/app-hub.js');

test('allows a lead to start only its permitted roles', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const denied = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'worker',
      cli: 'codex',
      attempt_id: 'worker-1',
    });
    assert.equal(denied.status, 403);
    const allowed = await startSublead(context, made, lead);
    assert.equal(allowed.role, 'sub-lead');
  });
});

test('refuses a second live sub-lead', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await startSublead(context, made, lead);
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'sub-lead',
      cli: 'codex',
      attempt_id: 'build-2',
    });
    assert.equal(result.status, 409);
  });
});

test('deduplicates a live start attempt', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const started = await startSublead(context, made, lead, 'same-attempt');
    const duplicate = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'sub-lead',
      cli: 'codex',
      attempt_id: 'same-attempt',
    });
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(duplicate.body.session.name, started.name);
  });
});

test('two starts fired at once with one attempt id start one session', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-1' };
    const [first, second] = await Promise.all([
      machinePost(context, '/machine/session', body),
      machinePost(context, '/machine/session', body),
    ]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(first.body.session.name, second.body.session.name);
    const reviewers = [...context.machine.sessions.values()].filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
  });
});

test('a start the machine never answered is asked again by name, and a retry returns it', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    context.machine.dropNextStart = true;
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-slow' };
    const started = await machinePost(context, '/machine/session', body);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const retried = await machinePost(context, '/machine/session', body);
    assert.equal(retried.body.duplicate, true);
    assert.equal(retried.body.session.name, started.body.session.name);
    const starts = context.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.role === 'reviewer');
    assert.deepEqual(starts.map((call) => call.body.name), [started.body.session.name, started.body.session.name]);
    assert.equal([...context.machine.sessions.values()].filter((item) => item.role === 'reviewer').length, 1);
    const listed = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'list' });
    const reviewers = listed.body.sessions.filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
    assert.equal(reviewers[0].live, true);
  });
});

test('pending native role retries preserve the original launch and adopt its turn once', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const body = { calling_session: made.sessions[0].name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-pending' };
    const retry = () => machinePost(context, '/machine/session', body);
    context.machine.pendingRole = true;
    assert.equal((await retry()).status, 503);
    assert.equal((await retry()).status, 503);
    const child = [...context.machine.sessions.values()].find(s => s.role === 'reviewer');
    Object.assign(child, { account: child.account.id, transport: 'native', native_runtime: { version: 1 }, session_instance: 'one',
      pane_generation: 1, native_initial: { submit_id: 'role-one', turn_id: 'first' } });
    const complete = () => event(context, made.id, child.name, 'turn-ended', {
      delivery_id: '29703f6f-2a73-4b38-9564-92d25c6edb3a', native_outcome: 'completed',
      receipt_turn_id: 'first', session_instance: 'one', pane_generation: 1, account: child.account,
    });
    assert.equal((await complete()).status, 503);
    context.machine.pendingRole = false;
    for (let i = 0; i < 2; i++) {
      const reply = await retry();
      assert.equal(reply.status, 200);
      assert.equal(reply.body.session.name, child.name);
      assert.equal(reply.body.session.native_initial, undefined);
    }
    const requests = context.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions' && c.body.role === 'reviewer');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.name, child.name);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', made.id + '.json'), 'utf8'));
    const recovered = saved.sessions.find(s => s.name === child.name);
    assert.equal(recovered.unanswered_start, undefined);
    assert.equal(recovered._lead_input_enrollment.id, 'one');
    assert.equal(recovered.active_completion_hold.turn_id, 'first');
    assert.equal((await complete()).status, 202);
    assert.equal((await complete()).body.duplicate, true);
    const settled = JSON.parse(await fs.readFile(path.join(context.state, 'threads', made.id + '.json'), 'utf8'));
    assert.equal(settled.sessions.find(s => s.name === child.name).turn_ended, true);
  });
});

test('a start unanswered twice answers 503, and the retry finds the same session', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    context.machine.dropNextStart = 2;
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-silent' };
    const first = await machinePost(context, '/machine/session', body);
    assert.equal(first.status, 503, JSON.stringify(first.body));
    const retried = await machinePost(context, '/machine/session', body);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.duplicate, true);
    assert.equal(retried.body.session.unanswered_start, undefined);
    const onMachine = [...context.machine.sessions.values()].filter((item) => item.role === 'reviewer');
    assert.equal(onMachine.length, 1);
    assert.equal(retried.body.session.name, onMachine[0].name);
    const listed = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'list' });
    const reviewers = listed.body.sessions.filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
    assert.equal(reviewers[0].live, true);
    const again = await machinePost(context, '/machine/session', body);
    assert.equal(again.body.session.name, onMachine[0].name);
  });
});

test('allows a lead to stop a session it started', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'stop',
      name: sublead.name,
    });
    assert.equal(result.status, 200);
    assert.equal(context.machine.sessions.get(sublead.name).running, false);
  });
});

test('starts a replacement lead after the old lead ends', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Queued before death.' });
    const oldLead = made.sessions[0];
    context.machine.sessions.get(oldLead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      assert.equal(restarted.status, 201);
      assert.notEqual(restarted.body.name, oldLead.name);
      // The replacement works in the thread's existing worktree and branch, not a new one.
      const started = context.machine.sessions.get(restarted.body.name);
      assert.equal(started.worktree, `/tmp/${oldLead.name}`);
      assert.equal(started.branch, `wc/${made.id}`);
      const after = await hub.thread(made.id);
      assert.equal(after.lead_name, made.lead_name);
      assert.ok(after.cards.filter((item) => item.title === 'Sessions ended').every((item) => item.answered));
      // The queued message moves once; the old lead keeps no copy.
      const lead = after.sessions.find((item) => item.name === restarted.body.name);
      assert.equal(lead.queue.filter((item) => item.text === 'Queued before death.').length, 1);
      assert.equal(after.sessions.find((item) => item.name === oldLead.name).queue.length, 0);
    } finally { await hub.close(); }
  });
});

test('a fresh Claude lead with no first message takes its queue without a turn-ended event', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude', message: 'Deliver me now.' });
    const submits = context.machine.sessions.get(made.sessions[0].name).submits || [];
    assert.deepEqual(submits, ['Deliver me now.']);
  });
});

test('puts restart context ahead of transferred queued messages', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Queued before death.' });
    const oldLead = made.sessions[0];
    context.machine.sessions.get(oldLead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      await event(context, made.id, restarted.body.name, 'turn-ended');
      await waitForSubmitted(context, restarted.body.name);
      const submits = context.machine.sessions.get(restarted.body.name).submits;
      assert.match(submits[0], /^\[wc:context restart]/);
    } finally { await hub.close(); }
  });
});

test('reports a dead worker to its starter', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    context.machine.sessions.get(sublead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      await event(context, made.id, lead.name, 'turn-ended');
      await waitForSubmitted(context, lead.name);
      assert.match(context.machine.sessions.get(lead.name).submits[0], /session .* ended/);
    } finally { await hub.close(); }
  });
});

test('raises Sessions ended when the lead dies', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.sessions.get(made.sessions[0].name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const chat = await api(context, `/threads/${made.id}/chat`);
      assert.equal(chat.body.cards.find((item) => item.title === 'Sessions ended').reason, 'sessions_ended');
    } finally { await hub.close(); }
  });
});

test('returns every machine session and persists its last-seen time', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await api(context, '/sessions');
    assert.equal(result.body[0].reachable, true);
    assert.equal(result.body[0].sessions[0].name, made.sessions[0].name);
    assert.match(result.body[0].last_seen, /^\d{4}-\d{2}-\d{2}T/);
    const machines = JSON.parse(await fs.readFile(path.join(context.state, 'machines.json'), 'utf8'));
    assert.match(machines.hub.last_seen, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(Date.parse(machines.hub.last_seen) <= Date.parse(result.body[0].last_seen));
  });
});

test('throttles persisted last-seen times and retries a failed write', async () => {
  let now = 0; let writes = 0; let fail = false;
  const hub = new Hub({ now: () => now, codeVersion: '' });
  hub.state.markMachineSeen = async () => { writes++; if (fail) { fail = false; throw new Error('write failed'); } };
  await hub.markMachineSeen('machine', 'first');
  now = 59_999;
  await hub.markMachineSeen('machine', 'later');
  assert.equal(writes, 1);
  assert.equal(hub.machineSeen('machine'), 'later');
  now = 60_000;
  await hub.markMachineSeen('machine', 'boundary');
  assert.equal(writes, 2);
  now = 120_000; fail = true;
  await assert.rejects(hub.markMachineSeen('machine', 'failed'), /write failed/);
  await hub.markMachineSeen('machine', 'retry');
  assert.equal(writes, 4);
});

test('proxies pane reads and raw terminal keys through the machine service', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const name = made.sessions[0].name;
    const pane = await api(context, `/sessions/${name}/pane`);
    const keys = await api(context, `/sessions/${name}/keys`, {
      method: 'POST',
      body: { keys: 'C-c' },
    });
    assert.equal(pane.body.pane, 'fake pane');
    assert.equal(keys.body.ok, true);
  });
});

test('reads an unrecorded service pane but refuses its keys', async () => {
  await withContext(async (context) => {
    context.machine.sessions.set('scratch-shell', { name: 'scratch-shell', status: 'ready', running: true });
    const pane = await api(context, '/sessions/scratch-shell/pane');
    const keys = await api(context, '/sessions/scratch-shell/keys', {
      method: 'POST', body: { keys: 'C-c' },
    });
    assert.equal(pane.status, 200);
    assert.equal(keys.status, 403);
  });
});

test('a verifier the lead starts is pointed at the thread branch', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name, action: 'start', role: 'verifier', cli: 'codex', attempt_id: 'verify-1',
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(context.machine.sessions.get(result.body.session.name).verify_ref, `wc/${made.id}`);
  });
});

test('a verifier report from its transcript reaches the lead as its result', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    const verifier = await startVerifier(context, made);
    context.machine.sessions.get(verifier.name).transcript = [
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Looking.' }] } },
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'COMMIT: cbd916f\nVERDICT: PASS' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    await event(context, made.id, verifier.name, 'turn-ended');
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const after = await hub.thread(made.id);
      const result = after.cards.find((item) => item.kind === 'result');
      assert.equal(result.commit, 'cbd916f');
      assert.equal(result.session, verifier.name);
      await waitForSubmitted(context, lead.name);
      assert.deepEqual(context.machine.sessions.get(lead.name).submits.at(-1), `[wc:from ${verifier.name}] result: COMMIT: cbd916f\nVERDICT: PASS`);
    } finally { await hub.close(); }
  });
});

test('a Codex verifier report comes from the notify payload when present, once', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const verifier = await startVerifier(context, made);
    await event(context, made.id, verifier.name, 'turn-ended', { 'last-assistant-message': 'COMMIT: abc1234\nVERDICT: FAIL\nGAP: x' });
    await event(context, made.id, verifier.name, 'turn-ended', { 'last-assistant-message': 'later chatter' });
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const results = (await hub.thread(made.id)).cards.filter((item) => item.kind === 'result');
      assert.equal(results.length, 1);
      assert.match(results[0].summary, /VERDICT: FAIL/);
    } finally { await hub.close(); }
  });
});

test('a mapper works in the thread worktree; a worker branches from the thread branch', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const mapper = await machinePost(context, '/machine/session', {
      calling_session: lead.name, action: 'start', role: 'mapper', cli: 'codex', attempt_id: 'map-1',
    });
    const started = context.machine.sessions.get(mapper.body.session.name);
    assert.equal(started.worktree, `/tmp/${lead.name}`);
    assert.equal(started.branch, `wc/${made.id}`);
    const sublead = await startSublead(context, made, lead, 'build-w');
    const worker = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'T1-1',
    });
    const workerStarted = context.machine.sessions.get(worker.body.session.name);
    assert.equal(workerStarted.base, `wc/${made.id}`);
    assert.equal(workerStarted.worktree, `/tmp/${worker.body.session.name}`);
  });
});

function pinned(context, provider, tier) {
  return execFileSync(path.join(__dirname, '..', '..', 'codex', 'model.sh'), [provider, tier], {
    encoding: 'utf8', env: { ...process.env, WHEELCHAIR_MODELS: context.models, WHEELCHAIR_MODELS_CACHE: context.modelsCache },
  }).trim();
}

async function startAs(context, lead, role, cli, tier) {
  return machinePost(context, '/machine/session', {
    calling_session: lead.name, action: 'start', role, cli, provider: cli === 'claude' ? 'claude' : 'gpt', tier, attempt_id: `${role}-${cli}-${tier}`,
  });
}

test('models per role: leads, other agents, workers, aliases, and critical resolve through their provider cells', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).model, pinned(context, 'gpt', 'lead'));
    for (const tier of ['light', 'standard', 'heavy', 'critical', 'luna', 'terra', 'sol', 'astra', 'top']) {
      const result = await startAs(context, lead, 'reviewer', 'codex', tier);
      assert.equal(result.status, 200);
      assert.equal(context.machine.sessions.get(result.body.session.name).model, pinned(context, 'gpt', 'heavy'));
    }
    const sublead = await startSublead(context, made, lead, 'models-worker');
    const worker = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'critical', attempt_id: 'critical-worker' });
    assert.equal(context.machine.sessions.get(worker.body.session.name).model, pinned(context, 'gpt', 'critical'));
    const alias = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'terra', attempt_id: 'alias-worker' });
    assert.equal(context.machine.sessions.get(alias.body.session.name).model, pinned(context, 'gpt', 'standard'));
  });
});

test('models per role: Claude always gets a model and effort, and preferences reach the machine', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'claude', slot: 'heavy', model: 'claude-opus-5-5', effort: 'high' } });
    await api(context, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass', other_agents: { reviewer: 'critical' } } });
    const made = await thread(context, { cli: 'claude' });
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).model, 'claude-opus-5-5');
    assert.equal(context.machine.sessions.get(lead.name).effort, 'high');
    assert.equal(context.machine.sessions.get(lead.name).permission_mode, 'bypass');
    assert.equal(context.machine.sessions.get(lead.name).codex_mode, 'unrestricted');
    const codexLead = (await thread(context, { cli: 'codex' })).sessions[0];
    assert.equal(context.machine.sessions.get(codexLead.name).codex_mode, 'unrestricted');
    const reviewer = await startAs(context, lead, 'reviewer', 'claude', 'haiku');
    assert.equal(context.machine.sessions.get(reviewer.body.session.name).model, pinned(context, 'claude', 'critical'));
  });
});

test('models per role: Claude family aliases do not become Codex tiers', async () => {
  await withContext(async (context) => {
    const codex = await thread(context, { cli: 'codex' });
    const codexSublead = await startSublead(context, codex, codex.sessions[0], 'codex-aliases');
    const codexAlias = await machinePost(context, '/machine/session', {
      calling_session: codexSublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'haiku', attempt_id: 'codex-haiku',
    });
    assert.equal(codexAlias.status, 200);
    assert.equal(context.machine.sessions.get(codexAlias.body.session.name).model, pinned(context, 'gpt', 'light'));

    const claude = await thread(context, { cli: 'claude', project: '/tmp/claude-aliases' });
    const claudeSublead = await machinePost(context, '/machine/session', {
      calling_session: claude.sessions[0].name, action: 'start', role: 'sub-lead', cli: 'claude', attempt_id: 'claude-aliases',
    });
    assert.equal(claudeSublead.status, 200);
    const claudeAlias = await machinePost(context, '/machine/session', {
      calling_session: claudeSublead.body.session.name, action: 'start', role: 'worker', provider: 'claude', tier: 'haiku', attempt_id: 'claude-haiku',
    });
    assert.equal(claudeAlias.status, 200);
    assert.equal(context.machine.sessions.get(claudeAlias.body.session.name).model, pinned(context, 'claude', 'light'));

    const oldClaudeAlias = await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { reviewer: 'haiku' } } });
    assert.equal(oldClaudeAlias.status, 400);
    const oldTierAlias = await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { reviewer: 'luna' } } });
    assert.equal(oldTierAlias.status, 200);
    assert.equal(oldTierAlias.body.other_agents.reviewer, 'light');
  });
});

test('models per role: unknown tiers and unused provider cells are refused', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead, 'bad-tier');
    const wrong = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', tier: 'wrong', attempt_id: 'wrong-tier' });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.detail, /light, standard, heavy, critical/);
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: null } });
    const unused = await startAs(context, lead, 'reviewer', 'codex', 'light');
    assert.equal(unused.status, 200);
    assert.equal(unused.body.session.provider, 'claude');
    assert.match(unused.body.note, /gpt.*claude/);
  });
});

test('no session starts while the machine service runs another commit', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.status.version = 'not-the-hubs-commit';
    const refused = await startAs(context, made.sessions[0], 'reviewer', 'codex', 'top');
    assert.equal(refused.status, 409);
    assert.match(refused.body.detail, /machine service out of date/);
    const lead = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(lead.status, 409);
  });
});

test('the Ready check covers only the thread family and uses account login status', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    const approval = await card(context, made.id, made.sessions[0].name, {
      kind: 'approval', objections: [], ready: { ok: true, missing: [] },
    });
    const press = () => api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'recheck' },
    });
    assert.deepEqual((await press()).body.ready, { ok: true, missing: [] });
    context.machine.status.codex.logged_in = false;
    const failed = (await press()).body.ready;
    assert.deepEqual(failed, { ok: true, missing: [] });
    context.machine.status.codex.logged_in = true;
    context.machine.status.codex = { installed: false, logged_in: false };
    assert.equal((await press()).body.ready.ok, true);
    context.machine.status.codex = { installed: true, logged_in: true };
    context.machine.status.claude.logged_in = false;
    assert.match((await press()).body.ready.missing[0], /Claude is not logged in/);
  });
});

test('the sessions list passes unmanaged tmux sessions through as read-only', async () => {
  await withContext(async (context) => {
    await thread(context);
    const result = await api(context, '/sessions');
    assert.deepEqual(result.body[0].sessions.at(-1), { name: 'other-shell', managed: false });
  });
});

test('runs Codex preflight before a lead start and records its failure as a need', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.preflightOk = false;
    const result = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(result.status, 409);
    const [stored] = await (new Hub({ stateDir: context.state })).allThreads();
    assert.equal(stored.cards.at(-1).title, 'Codex preflight failed');
    assert.equal(stored.cards.at(-1).waiting_session, undefined);
    assert.equal(stored.cards.at(-1).blocker_type, undefined);
    assert.equal(stored.lead_name, undefined);
    assert.equal(stored.sessions.length, 0);
    assert.ok(context.machine.calls.some((call) => call.path === '/v1/preflight'));
  });
});

test('terminal Enter marks its session busy before the next hook event', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    await api(context, `/sessions/${made.sessions[0].name}/keys`, { method: 'POST', body: { keys: 'Enter' } });
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false);
  });
});

test('unreachable sessions are public and marked unreachable', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.sessionsAvailable = false;
    const result = await api(context, '/sessions');
    const session = result.body[0].sessions.find((item) => item.name === made.sessions[0].name);
    assert.equal(result.body[0].reachable, false);
    assert.equal(session.state, 'unreachable');
    assert.equal(Object.hasOwn(session, 'token'), false);
  });
});

test('reachable Sessions responses do not expose tokens', async () => {
  await withContext(async (context) => {
    await thread(context);
    const result = await api(context, '/sessions');
    assert.ok(result.body[0].sessions.every((session) => !Object.hasOwn(session, 'token')));
  });
});

test('a replacement sub-lead stops its predecessor worker, but a worker cannot stop a worker child', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const first = await startSublead(context, made, made.sessions[0], 'first');
    const worker = (await machinePost(context, '/machine/session', {
      calling_session: first.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'worker',
    })).body.session;
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.sessions.find((session) => session.name === first.name).live = false;
    stored.sessions.find((session) => session.name === worker.name).worktree = '/tmp/reused-worker';
    stored.sessions.find((session) => session.name === worker.name).branch = 'wc/reused-worker';
    await fs.writeFile(file, JSON.stringify(stored));
    const second = await startSublead(context, made, made.sessions[0], 'second');
    const stopped = await machinePost(context, '/machine/session', { calling_session: second.name, action: 'stop', name: worker.name });
    assert.equal(stopped.status, 200);
    const current = JSON.parse(await fs.readFile(file, 'utf8'));
    const other = { ...current.sessions.find((session) => session.name === worker.name), name: 'wc-other-worker', started_by: second.name, role: 'worker', live: true };
    const child = { ...other, name: 'wc-worker-child', started_by: other.name, live: true };
    current.sessions.push(other, child);
    await fs.writeFile(file, JSON.stringify(current));
    const denied = await machinePost(context, '/machine/session', { calling_session: worker.name, action: 'stop', name: child.name });
    assert.equal(denied.status, 403);
  });
});

test('worker replacement reuses a dead worker worktree and branch only', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const sublead = await startSublead(context, made, made.sessions[0], 'build');
    const worker = (await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'original',
    })).body.session;
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    const old = stored.sessions.find((session) => session.name === worker.name);
    Object.assign(old, { live: false, worktree: '/tmp/reused-worker', branch: 'wc/reused-worker' });
    await fs.writeFile(file, JSON.stringify(stored));
    // Its tmux session is gone too: a replacement is refused while that still runs.
    context.machine.sessions.get(worker.name).running = false;
    const replacement = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'replacement', replaces: worker.name,
    });
    assert.equal(replacement.status, 200);
    const start = context.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST').at(-1).body;
    assert.equal(start.worktree, '/tmp/reused-worker');
    assert.equal(start.branch, 'wc/reused-worker');
    const current = JSON.parse(await fs.readFile(file, 'utf8'));
    current.sessions.find((session) => session.name === worker.name).live = true;
    await fs.writeFile(file, JSON.stringify(current));
    const live = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'live', replaces: worker.name,
    });
    assert.equal(live.status, 400);
    const nonWorker = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'non-worker', replaces: sublead.name,
    });
    assert.equal(nonWorker.status, 400);
  });
});

test('worker effort overrides and escalation ceilings reject before starting', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: 'gpt-6-sol', effort: 'high' } });
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'standard', model: 'gpt-6-sol', effort: 'xhigh' } });
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const made = await thread(context);
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).effort, 'high');
    const sub = await startSublead(context, made, lead, 'ceilings');
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_tier: 'standard', max_effort: 'high' } } });
    const start = (extra) => machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: `try-${Math.random()}`, ...extra });
    const before = (await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.length;
    const preflights = context.machine.calls.filter((call) => call.path === '/v1/preflight').length;
    for (const tier of ['critical', 'top']) {
      const result = await start({ tier });
      assert.equal(result.status, 400);
      assert.equal(result.body.detail, `tier ${tier === 'top' ? 'heavy' : tier} is above the highest tier in Settings (standard)`);
    }
    assert.equal((await start({ tier: 'standard', effort: 'xhigh' })).body.detail, 'effort xhigh is above the highest effort in Settings (high)');
    assert.equal((await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.length, before);
    assert.equal(context.machine.calls.filter((call) => call.path === '/v1/preflight').length, preflights);
    const pinned = await start({ tier: 'standard' });
    assert.equal(pinned.status, 200);
    assert.equal(context.machine.sessions.get(pinned.body.session.name).effort, 'xhigh');
    for (const role of ['reviewer', 'verifier']) {
      const refused = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role, provider: 'gpt', effort: 'high', attempt_id: role });
      assert.equal(refused.body.detail, 'effort can only be set for a worker');
    }
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_effort: 'max' } } });
    assert.equal((await start({ tier: 'standard', effort: 'max' })).body.detail, "GPT's highest effort is xhigh");
    const accepted = await start({ tier: 'standard', effort: 'xhigh' });
    assert.equal(accepted.status, 200);
    assert.equal(context.machine.sessions.get(accepted.body.session.name).effort, 'xhigh');
    const override = await start({ tier: 'standard', effort: 'low' });
    assert.equal(context.machine.sessions.get(override.body.session.name).effort, 'low');
  });
});

test('a Kimi worker started with an effort stores none and sends none to the machine', async () => {
  await withContext(async (context) => {
    context.machine.status.kimi = { installed: true, logged_in: true };
    context.machine.status.accounts.push({ id: 'default-kimi', cli: 'kimi', logged_in: true });
    const made = await thread(context);
    const sub = await startSublead(context, made, made.sessions[0], 'kimi-effort');
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_tier: 'standard', max_effort: 'high' } } });
    const claude = await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'claude', tier: 'standard', effort: 'xhigh', attempt_id: 'kimi-effort-c' });
    assert.equal(claude.status, 400);
    assert.equal(claude.body.detail, 'effort xhigh is above the highest effort in Settings (high)');
    const result = await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'kimi', tier: 'standard', effort: 'xhigh', attempt_id: 'kimi-effort-w' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.session.provider, 'kimi', JSON.stringify(result.body));
    assert.equal(result.body.session.effort ?? null, null);
    const body = context.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST').at(-1)?.body;
    assert.ok(body, 'the machine start call was recorded');
    assert.equal(Object.hasOwn(body, 'effort'), false);
    const stored = (await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.find((s) => s.name === result.body.session.name);
    assert.equal(stored.effort ?? null, null);
  });
});

test('wc session start includes effort only when supplied', () => {
  const { sessionRequest } = require('../app/wc.js');
  const args = ['--role', 'worker', '--attempt', 'one', '--brief-file', __filename];
  assert.equal(Object.hasOwn(sessionRequest('start', args).body, 'effort'), false);
  assert.equal(sessionRequest('start', [...args, '--effort', 'xhigh']).body.effort, 'xhigh');
});

test('restarting a failed lead answers its turn-failed card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const old = made.sessions[0];
    await event(context, made.id, old.name, 'turn-failed', { error: 'failed' });
    context.machine.sessions.get(old.name).running = false;
    const hub = new Hub({ stateDir: context.state }); await hub.pollDead();
    assert.equal((await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} })).status, 201);
    assert.ok((await hub.thread(made.id)).cards.some(card => card.title === "The lead's turn failed" && card.answered));
  });
});

test('concurrent threads get distinct persisted names and session model', async () => {
  await withContext(async (context) => {
    const made = await Promise.all([thread(context), thread(context)]);
    assert.equal(new Set(made.map((t) => t.lead_name)).size, 2);
    for (const t of made) {
      const stored = (await api(context, '/threads')).body.threads.find((item) => item.id === t.id);
      assert.equal(stored.lead_name, t.lead_name);
      assert.ok(stored.sessions[0].model);
      assert.ok(Object.hasOwn(stored.sessions[0], 'effort'));
    }
  });
});

test('hub startup backfills existing unnamed leads with distinct names', async () => {
  await withContext(async (context) => {
    const first = await thread(context);
    const second = await thread(context);
    for (const [i, made] of [first, second].entries()) {
      const file = path.join(context.state, 'threads', `${made.id}.json`);
      const value = JSON.parse(await fs.readFile(file, 'utf8'));
      delete value.lead_name; value.created_at = `2020-01-0${i + 1}T00:00:00Z`;
      await fs.writeFile(file, JSON.stringify(value));
    }
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const names = [(await hub.thread(first.id)).lead_name, (await hub.thread(second.id)).lead_name];
      for (const name of names) assert.ok(GREEK.includes(name), name);
      assert.notEqual(names[0], names[1]);
    } finally { await hub.close(); }
  });
});

test('researcher lifecycle, shared workspace and transcript report', async () => {
  await withContext(async context => {
    await api(context, '/settings/preferences', { method: 'PUT', body: { shared_tools_repo: 'owner/tools', provider_orders: { researcher: ['gpt'] } } });
    const made = await thread(context);
    const lead = made.sessions[0];
    const sub = await startSublead(context, made, lead, 'research-sub');
    const worker = (await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', attempt_id: 'research-worker' })).body.session;
    const start = (caller, id) => machinePost(context, '/machine/session', { calling_session: caller.name, action: 'start', role: 'researcher', attempt_id: id });
    assert.equal((await start(worker, 'denied-research')).status, 403);
    const a = await start(lead, 'lead-research');
    const b = await start(sub, 'sub-research');
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    for (const session of [a.body.session, b.body.session]) {
      const call = context.machine.calls.find(x => x.path === '/v1/sessions' && x.body.name === session.name);
      assert.equal(call.body.worktree, made.worktree); assert.equal(call.body.branch, made.branch);
      assert.equal(call.body.shared_tools.repo, 'owner/tools');
    }
    assert.equal((await machinePost(context, '/machine/session', { calling_session: worker.name, action: 'stop', name: a.body.session.name })).status, 403);
    assert.equal((await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'stop', name: b.body.session.name })).status, 200);
    await event(context, made.id, lead.name, 'turn-ended');
    context.machine.sessions.get(a.body.session.name).transcript = [
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Research findings.' }] } },
    ].map(row => JSON.stringify(row)).join('\n');
    await event(context, made.id, a.body.session.name, 'turn-ended');
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    const result = stored.cards.find(x => x.kind === 'result' && x.session === a.body.session.name);
    assert.equal(result.task, 'researcher'); assert.equal(result.outcome, 'done'); assert.equal(result.summary, 'Research findings.');
    await waitForSubmitted(context, lead.name);
    assert.equal(context.machine.sessions.get(lead.name).submits.at(-1), `[wc:from ${a.body.session.name}] result: Research findings.`);
    assert.equal((await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'stop', name: a.body.session.name })).status, 200);
  });
});

test('stopped lead reports route to current lead while stopped sub-lead routes only researcher', async () => {
  for (const starterRole of ['lead', 'sub-lead']) for (const role of ['researcher', 'reviewer', 'verifier']) {
    await withContext(async context => {
      const made = await createThread(context);
      const lead = made.sessions[0];
      const live = starterRole === 'lead' ? lead : await startSublead(context, made, lead, 'replacement-sub');
      const starter = role === 'reviewer' ? lead : live;
      const response = await machinePost(context, '/machine/session', { calling_session: starter.name, action: 'start', role, attempt_id: 'routing' });
      assert.equal(response.status, 200);
      const target = response.body.session;
      const hub = new Hub({ stateDir: context.state });
      const state = await hub.thread(made.id);
      state.sessions.push({ name: 'old-starter', role: starterRole, live: false, queue: [] });
      state.sessions.find(s => s.name === target.name).started_by = 'old-starter';
      await hub.save(state);
      await event(context, made.id, target.name, 'turn-ended', { 'last-assistant-message': 'Routed findings.' });
      const after = await hub.thread(made.id);
      const recipient = after.sessions.find(s => s.name === ((role === 'researcher' || starterRole === 'lead') ? live.name : 'old-starter'));
      assert.ok(recipient.queue.some(q => q.text === `[wc:from ${target.name}] result: Routed findings.`));
    });
  }
});

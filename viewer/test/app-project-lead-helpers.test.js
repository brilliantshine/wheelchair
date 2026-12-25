'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, sharedSetup, setup: setupIsolated, close: closeIsolated } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const sessions = require('../app/sessions.js');
const projectLead = require('../app/project-lead.js');
const followThrough = require('../app/follow-through.js');
const { splitFollowTrailer, followHash } = require('../../connectors/hub-common.js');
const { transcriptItems } = require('../app/chat.js');

const PROJECT = '/tmp/pl-helpers-project';

async function makeHubFromSetup(c) {
  const stateDir = await makeDir('pl-helpers-hub-');
  await fs.mkdir(path.join(stateDir, 'threads'), { recursive: true });
  for (const name of ['machines.json', 'settings.json']) {
    await fs.copyFile(path.join(c.state, name), path.join(stateDir, name)).catch(() => {});
  }
  for (const name of await fs.readdir(path.join(c.state, 'threads')).catch(() => [])) {
    await fs.copyFile(path.join(c.state, 'threads', name), path.join(stateDir, 'threads', name));
  }
  const hub = new Hub({ stateDir });
  await hub.init();
  return { hub, stateDir };
}

async function createProjectLead(c, { machine = 'hub', projectPath = PROJECT } = {}) {
  const seed = {
    ...emptyThread({ machine, project: projectPath }),
    sessions: [{ name: `wc-src-${Math.random().toString(36).slice(2, 7)}`, role: 'lead', live: true, status: 'running', ready: true, created_at: '2026-12-14T00:00:00.000Z' }],
  };
  await fs.mkdir(path.join(c.state, 'threads'), { recursive: true });
  await fs.writeFile(path.join(c.state, 'threads', `${seed.id}.json`), JSON.stringify(seed));
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', assistant: 'off' } })).status, 200);
  const res = await api(c, '/project-leads', { method: 'POST', body: { machine, path: projectPath } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.thread;
}

async function seedProjectLeadWithLead(hub, threadId, leadName = 'wc-pl-lead') {
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    thread.sessions.push({
      name: leadName,
      role: 'lead',
      live: true,
      ready: true,
      status: 'ready',
      cli: 'claude',
      provider: 'claude',
      account: 'default-claude',
      machine: thread.machine,
      worktree: `/tmp/project-lead-${thread.id}`,
      created_at: '2026-12-14T00:00:00.000Z',
      queue: [],
    });
    await hub.save(thread);
    return thread;
  });
}

function captureCalls(hub) {
  const calls = [];
  const origCall = hub.call.bind(hub);
  hub.call = async (machine, route, method = 'GET', body = undefined, timeoutMs = undefined) => {
    calls.push({ machine, route, method, body: body ? structuredClone(body) : body });
    return origCall(machine, route, method, body, timeoutMs);
  };
  return calls;
}

test('1. project lead starts a researcher; body has project_lead_helper, no worktree/branch/project_lead', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');
  const calls = captureCalls(hub);

  const res = await sessions.sessionRequest(hub, {
    calling_session: 'wc-pl-lead',
    action: 'start',
    role: 'researcher',
    attempt_id: 'helper-att-1',
    tier: 'top',
    brief: 'Investigate auth flow',
    title: 'Auth investigation',
  });

  assert.equal(res.session.role, 'researcher');
  assert.equal(res.session.started_by, 'wc-pl-lead');
  assert.equal(res.session.live, true);

  const startCall = calls.find((item) => item.method === 'POST' && item.route === '/v1/sessions');
  assert.ok(startCall, 'expected POST /v1/sessions call');
  const body = startCall.body;
  assert.equal(body.role, 'researcher');
  assert.equal(body.project_lead_helper, true);
  assert.equal(body.project_machine, 'hub');
  assert.equal(body.project_dir, PROJECT);
  assert.equal(body.codex_mode, 'unrestricted');
  for (const forbidden of ['project_lead', 'prompt_role', 'worktree', 'branch', 'from_remote_branch', 'default_branch', 'shared_tools']) {
    assert.equal(Object.hasOwn(body, forbidden), false, `expected ${forbidden} to be omitted`);
  }
});

test('2. multi-repo body shape for project lead researcher helper', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const multiId = 'mr-helpers-1';
  const multiProject = `multi:${multiId}`;
  const repos = [
    { alias: 'app', path: '/tmp/mr-app' },
    { alias: 'lib', path: '/tmp/mr-lib' },
  ];
  await fs.writeFile(path.join(c.state, 'settings.json'), JSON.stringify({
    ...(JSON.parse(await fs.readFile(path.join(c.state, 'settings.json'), 'utf8').catch(() => '{}'))),
    project_leads: 'on',
    assistant: 'off',
    multi_repo_projects: [{ id: multiId, name: 'Multi App', machine: 'hub', primary: 'app', repos }],
  }));
  const plRes = await api(c, '/project-leads', { method: 'POST', body: { machine: 'hub', path: multiProject } });
  assert.equal(plRes.status, 200, JSON.stringify(plRes.body));
  const plId = plRes.body.thread;
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    thread.multi_repo = { id: multiId, name: 'Multi App', machine: 'hub', primary: 'app', repos };
    thread.sessions.push({
      name: 'wc-pl-mr-lead',
      role: 'lead',
      live: true,
      ready: true,
      status: 'ready',
      cli: 'claude',
      provider: 'claude',
      account: 'default-claude',
      machine: 'hub',
      created_at: '2026-12-14T00:00:00.000Z',
      queue: [],
    });
    await hub.save(thread);
  });
  const calls = captureCalls(hub);

  const res = await sessions.sessionRequest(hub, {
    calling_session: 'wc-pl-mr-lead',
    action: 'start',
    role: 'researcher',
    attempt_id: 'helper-mr-1',
    tier: 'top',
    brief: 'Check multi-repo contracts',
  });
  assert.equal(res.session.role, 'researcher');

  const startCall = calls.find((item) => item.method === 'POST' && item.route === '/v1/sessions');
  assert.ok(startCall);
  assert.equal(startCall.body.project_lead_helper, true);
  assert.equal(startCall.body.project_dir, '/tmp/mr-app');
  assert.deepEqual(startCall.body.multi_repo, {
    id: multiId,
    primary: 'app',
    repos: [
      { alias: 'app', path: '/tmp/mr-app' },
      { alias: 'lib', path: '/tmp/mr-lib' },
    ],
  });
  assert.equal(Object.hasOwn(startCall.body, 'project_lead'), false);
  assert.equal(Object.hasOwn(startCall.body, 'prompt_role'), false);
  assert.equal(Object.hasOwn(startCall.body, 'worktree'), false);
  assert.equal(Object.hasOwn(startCall.body, 'branch'), false);
});

test('3. other roles refused with the exact 403', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  for (const role of ['worker', 'mapper', 'designer', 'reviewer', 'verifier', 'sub-lead', 'lead']) {
    await assert.rejects(
      () => sessions.sessionRequest(hub, {
        calling_session: 'wc-pl-lead',
        action: 'start',
        role,
        attempt_id: `bad-role-${role}`,
        brief: 'nope',
      }),
      (err) => err.status === 403 && err.message === 'a project lead may only start researcher helpers',
    );
  }

  for (const action of ['history', 'leads', 'planning-result', 'planning-close', 'planning-supersede']) {
    await assert.rejects(
      () => sessions.sessionRequest(hub, { calling_session: 'wc-pl-lead', action }),
      (err) => err.status === 403 && err.message === "a project lead can't do that",
    );
  }
});

test('4. disallowed fields refused when starting a researcher helper', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  const disallowedCases = [
    { purpose: 'planning' },
    { input_commit: 'abc1234' },
    { post_verify: 'pv-1' },
    { round: 1 },
    { effort: 'high' },
    { replaces: 'wc-pl-researcher-1' },
    { verification_round: 'vr-1' },
    { verification_slot: 'slot-1' },
    { verification_replaces: 'old-v' },
  ];

  for (let i = 0; i < disallowedCases.length; i++) {
    await assert.rejects(
      () => sessions.sessionRequest(hub, {
        calling_session: 'wc-pl-lead',
        action: 'start',
        role: 'researcher',
        attempt_id: `disallowed-${i}`,
        brief: 'test',
        ...disallowedCases[i],
      }),
      (err) => err.status === 400,
    );
  }
});

test('5. non-current lead refused for start and stop', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    thread.sessions.push(
      {
        name: 'wc-pl-old-lead',
        role: 'lead',
        live: false,
        status: 'ended',
        created_at: '2026-12-14T00:00:00.000Z',
        queue: [],
      },
      {
        name: 'wc-pl-current-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        created_at: '2026-12-14T00:01:00.000Z',
        queue: [],
      },
      {
        name: 'wc-pl-researcher-1',
        role: 'researcher',
        live: true,
        status: 'ready',
        started_by: 'wc-pl-current-lead',
        created_at: '2026-12-14T00:02:00.000Z',
        queue: [],
      },
    );
    await hub.save(thread);
  });

  await assert.rejects(
    () => sessions.sessionRequest(hub, {
      calling_session: 'wc-pl-old-lead',
      action: 'start',
      role: 'researcher',
      attempt_id: 'old-lead-start',
      brief: 'should fail',
    }),
    (err) => err.status === 403,
  );

  await assert.rejects(
    () => sessions.sessionRequest(hub, {
      calling_session: 'wc-pl-old-lead',
      action: 'stop',
      name: 'wc-pl-researcher-1',
    }),
    (err) => err.status === 403,
  );

  await assert.rejects(
    () => sessions.sessionRequest(hub, {
      calling_session: 'wc-pl-researcher-1',
      action: 'start',
      role: 'researcher',
      attempt_id: 'helper-nested',
      brief: 'should fail',
    }),
    (err) => err.status === 403,
  );

  // Retired project lead generation fails checkCurrent.
  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    thread.project_lead_generation = 99;
    await hub.save(thread);
  });
  await assert.rejects(
    () => sessions.sessionRequest(hub, {
      calling_session: 'wc-pl-current-lead',
      action: 'start',
      role: 'researcher',
      attempt_id: 'retired-gen-start',
      brief: 'should fail',
    }),
    (err) => err.status === 409,
  );
});

test('6. start/stop refused during a plain and a delegated follow-update turn', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    thread.sessions.push({
      name: 'wc-pl-researcher-1',
      role: 'researcher',
      live: true,
      status: 'ready',
      started_by: 'wc-pl-lead',
      created_at: '2026-12-14T00:02:00.000Z',
      queue: [],
    });
    const lead = thread.sessions.find((s) => s.name === 'wc-pl-lead');
    lead._follow_update_turn = { state: 'active', submit_id: 'sub-plain-1', follow_update_delegated: false };
    await hub.save(thread);
  });

  for (const req of [
    { calling_session: 'wc-pl-lead', action: 'start', role: 'researcher', attempt_id: 'fu-plain', brief: 'no' },
    { calling_session: 'wc-pl-lead', action: 'stop', name: 'wc-pl-researcher-1' },
  ]) {
    await assert.rejects(
      () => sessions.sessionRequest(hub, req),
      (err) => err.status === 403 && err.message === 'cannot start or stop helpers during a follow-update turn',
    );
  }

  // Delegated follow-update turn also refuses start and stop, while list still succeeds.
  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    const lead = thread.sessions.find((s) => s.name === 'wc-pl-lead');
    lead._follow_update_turn = {
      state: 'active',
      submit_id: 'sub-del-1',
      follow_update_delegated: true,
      delegated_targets: [{ thread_id: 't-src', delegation_id: 'del-1' }],
    };
    await hub.save(thread);
  });

  for (const req of [
    { calling_session: 'wc-pl-lead', action: 'start', role: 'researcher', attempt_id: 'fu-del', brief: 'no' },
    { calling_session: 'wc-pl-lead', action: 'stop', name: 'wc-pl-researcher-1' },
  ]) {
    await assert.rejects(
      () => sessions.sessionRequest(hub, req),
      (err) => err.status === 403 && err.message === 'cannot start or stop helpers during a follow-update turn',
    );
  }

  const listed = await sessions.sessionRequest(hub, { calling_session: 'wc-pl-lead', action: 'list' });
  assert.equal(listed.sessions.length, 2);
});

test('7. list/stop of a researcher; stop of a non-researcher refused', async (t) => {
  const c = await setupIsolated({ machine: { identityRoles: ['researcher'] } });
  t.after(() => closeIsolated(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  const started = await sessions.sessionRequest(hub, {
    calling_session: 'wc-pl-lead',
    action: 'start',
    role: 'researcher',
    attempt_id: 'helper-list-stop',
    brief: 'Check logs',
  });
  const helperName = started.session.name;

  const listed = await sessions.sessionRequest(hub, { calling_session: 'wc-pl-lead', action: 'list' });
  assert.deepEqual(
    listed.sessions.map((s) => ({ name: s.name, role: s.role })),
    [
      { name: 'wc-pl-lead', role: 'lead' },
      { name: helperName, role: 'researcher' },
    ],
  );
  assert.equal(listed.post_verify, undefined);

  await assert.rejects(
    () => sessions.sessionRequest(hub, { calling_session: 'wc-pl-lead', action: 'stop', name: 'wc-pl-lead' }),
    (err) => err.status === 403,
  );

  const stopped = await sessions.sessionRequest(hub, { calling_session: 'wc-pl-lead', action: 'stop', name: helperName });
  assert.equal(stopped.ok, true);
  const updated = await hub.thread(plId);
  assert.equal(updated.sessions.find((s) => s.name === helperName).live, false);
  assert.equal(updated.sessions.find((s) => s.name === helperName).status, 'stopped');
});

test('8. kimi/agy configured -> eligible provider picked, or 400 when none', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);

  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  // Configure researcher ladder with kimi first, gpt (codex) second -> gpt picked.
  const initialSettings = await hub.state.settings(null);
  initialSettings.harnesses = { ...initialSettings.harnesses, gpt: true, claude: true, kimi: true, gemini: true, openrouter: false };
  initialSettings.provider_orders = { ...initialSettings.provider_orders, researcher: ['kimi', 'gpt'] };
  await hub.state.saveSettings(initialSettings);

  const calls = captureCalls(hub);

  const ok = await sessions.sessionRequest(hub, {
    calling_session: 'wc-pl-lead',
    action: 'start',
    role: 'researcher',
    attempt_id: 'ladder-fallback',
    tier: 'top',
    brief: 'Check provider choice',
  });
  assert.equal(ok.session.provider, 'gpt');
  const startCall = calls.find((item) => item.method === 'POST' && item.route === '/v1/sessions');
  assert.equal(startCall.body.cli, 'codex');

  // Now configure researcher ladder with only kimi and gemini (agy) -> 400 with T2's message.
  const settings = await hub.state.settings(null);
  settings.provider_orders = { ...settings.provider_orders, researcher: ['kimi', 'gemini'] };
  await hub.state.saveSettings(settings);

  await assert.rejects(
    () => sessions.sessionRequest(hub, {
      calling_session: 'wc-pl-lead',
      action: 'start',
      role: 'researcher',
      attempt_id: 'ladder-none',
      tier: 'top',
      brief: 'Should fail 400',
    }),
    (err) => err.status === 400
      && err.message === 'project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)',
  );
});

test('9. researcher result on a project-lead thread: input hidden, lead reply visible', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    const helper = {
      name: 'wc-pl-researcher-1',
      role: 'researcher',
      live: true,
      status: 'ready',
      cli: 'claude',
      token: 'tok-pl-r1',
      started_by: 'wc-pl-lead',
      created_at: '2026-12-14T00:01:00.000Z',
      queue: [],
    };
    thread.sessions.push(helper);
    await hub.save(thread);
  });

  await sessions.event(hub, {
    thread_id: plId,
    session: 'wc-pl-researcher-1',
    token: 'tok-pl-r1',
    type: 'turn-ended',
    'last-assistant-message': 'Found root cause in auth.js:42',
  }, undefined, { deliver: false });

  const saved = await hub.thread(plId);
  const lead = saved.sessions.find((s) => s.name === 'wc-pl-lead');
  assert.equal(lead.queue.length, 1);
  const queued = lead.queue[0];
  assert.equal(queued.source, 'result');
  const { text: stripped, trailer } = splitFollowTrailer(queued.text);
  assert.match(stripped, /^\[wc:from wc-pl-researcher-1\] result: Found root cause in auth\.js:42$/);
  assert.ok(trailer, 'expected [wc:follow-through] trailer');
  assert.equal(saved.follow_publication[followHash(trailer)], 'replies');
  assert.equal(saved.follow_through, undefined);

  // Simulate delivery settling turn_visibility.
  followThrough.delivered(hub, saved, lead, queued, { id: 'sub-1' }, { midTurn: false, show: 'chat' });
  assert.equal(lead.turn_visibility, 'public');

  // Verify the rendered turn: [wc:from ...] input is hidden and project lead reply is visible.
  const rawTranscript = [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: queued.text } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I checked the researcher findings: auth.js:42 needs a null guard.' }] } }),
  ].join('\n');
  const items = transcriptItems('claude', rawTranscript, saved, 'lead');
  assert.deepEqual(
    items.map((item) => ({ type: item.type, text: item.text })),
    [{ type: 'assistant', text: 'I checked the researcher findings: auth.js:42 needs a null guard.' }],
  );
});

test('10. ordinary thread researcher delivery unchanged', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const ordinary = {
    ...emptyThread({ machine: 'hub', project: PROJECT }),
    sessions: [
      {
        name: 'wc-ord-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        cli: 'claude',
        created_at: '2026-12-14T00:00:00.000Z',
        queue: [],
      },
      {
        name: 'wc-ord-researcher-1',
        role: 'researcher',
        live: true,
        status: 'ready',
        cli: 'claude',
        token: 'tok-ord-r1',
        started_by: 'wc-ord-lead',
        created_at: '2026-12-14T00:01:00.000Z',
        queue: [],
      },
    ],
  };
  await hub.save(ordinary);

  await sessions.event(hub, {
    thread_id: ordinary.id,
    session: 'wc-ord-researcher-1',
    token: 'tok-ord-r1',
    type: 'turn-ended',
    'last-assistant-message': 'Ordinary thread research finding',
  }, undefined, { deliver: false });
  const savedOrdinary = await hub.thread(ordinary.id);
  const lead = savedOrdinary.sessions[0];
  assert.equal(lead.queue.length, 1);
  const queued = lead.queue[0];
  assert.equal(queued.text, '[wc:from wc-ord-researcher-1] result: Ordinary thread research finding');
  assert.equal(splitFollowTrailer(queued.text).trailer, null);
  assert.equal(savedOrdinary.follow_publication, undefined);

  followThrough.delivered(hub, savedOrdinary, lead, queued, { id: 'sub-ord-1' }, { midTurn: false, show: 'chat' });
  assert.equal(lead.turn_visibility, 'private');

  const rawTranscript = [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: queued.text } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Internal lead reply' }] } }),
  ].join('\n');
  const items = transcriptItems('claude', rawTranscript, savedOrdinary, 'lead');
  assert.deepEqual(items, []);
});

test('11. stopping the project lead stops its researchers', async (t) => {
  const c = await setupIsolated({ machine: { identityRoles: ['researcher'] } });
  t.after(() => closeIsolated(c));
  const plId = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await seedProjectLeadWithLead(hub, plId, 'wc-pl-lead');

  const started = await sessions.sessionRequest(hub, {
    calling_session: 'wc-pl-lead',
    action: 'start',
    role: 'researcher',
    attempt_id: 'helper-stop-with-pl',
    brief: 'Background research',
  });
  const helperName = started.session.name;

  await hub.withThread(plId, async () => {
    const thread = await hub.thread(plId);
    await projectLead.stop(hub, thread);
  });

  const afterStop = await hub.thread(plId);
  assert.equal(afterStop.sessions.find((s) => s.name === 'wc-pl-lead').live, false);
  assert.equal(afterStop.sessions.find((s) => s.name === helperName).live, false);
  assert.equal(afterStop.sessions.find((s) => s.name === helperName).status, 'stopped');
});

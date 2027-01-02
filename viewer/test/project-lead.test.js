'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, card, close: freshClose, event, machinePost, setup: freshSetup, sharedSetup, thread, waitForHubEffect } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const { makeDir, startServer } = require('./helpers/server.js');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const { emptyThread } = require('../app/threads.js');

const project = '/tmp/project';
const projectStatus = (c, id) => api(c, id === undefined ? '/project-lead' : '/project-lead?thread=' + id);
const preferences = (c, body) => api(c, '/settings/preferences', { method: 'PUT', body });
const post = (c, route, body = {}) => api(c, route, { method: 'POST', body });
const create = (c, machine = 'hub', projectPath = project) => post(c, '/project-leads', { machine, path: projectPath });

function refused(response, status, text) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  assert.match(JSON.stringify(response.body), text);
}

async function seed(c, fields = {}) {
  const record = { ...emptyThread({ machine: 'hub', project }), ...fields };
  const dir = path.join(c.state, 'threads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, record.id + '.json'), JSON.stringify(record));
  return record;
}

async function edit(c, id, change) {
  const file = path.join(c.state, 'threads', id + '.json');
  const record = JSON.parse(await fs.readFile(file, 'utf8'));
  change(record);
  await fs.writeFile(file, JSON.stringify(record));
  return record;
}

async function enableAndCreate(c) {
  assert.equal((await preferences(c, { project_leads: 'on' })).body.project_leads, 'on');
  const created = await create(c);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  return created.body.thread;
}

test('concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const entry = { name: 'local-host', address: '127.0.0.1', port: c.machine.port, secret: c.machine.secret };
  await fs.writeFile(path.join(c.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port }));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({
    'local-host': entry,
    'other-host': { ...entry, name: 'other-host', address: 'localhost' },
  }));
  const local = await seed(c);
  const remote = await seed(c, { machine: 'other-host' });
  const anotherPath = await seed(c, { project: '/another/project' });
  const assistant = await seed(c, { assistant: true, project: null });
  assert.equal((await preferences(c, { project_leads: 'on', assistant: 'off' })).status, 200);
  const [alias, host, other, another] = await Promise.all([
    create(c), create(c, 'local-host'), create(c, 'other-host'), create(c, 'hub', anotherPath.project),
  ]);
  for (const response of [alias, host, other, another]) assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(alias.body, host.body);
  assert.equal(new Set([alias.body.thread, other.body.thread, another.body.thread]).size, 3);
  assert.equal((await projectStatus(c, local.id)).body.thread, alias.body.thread);
  assert.equal((await projectStatus(c, remote.id)).body.thread, other.body.thread);
  const listed = (await api(c, '/threads?view=list')).body.threads;
  assert.equal(listed.find((row) => row.id === local.id).machine_key, 'local-host');
  assert.equal(listed.find((row) => row.id === remote.id).machine_key, 'other-host');
  assert.equal(listed.some((row) => row.id === assistant.id), false);
  const leads = listed.filter((row) => row.project_lead);
  assert.equal(leads.length, 3);
  const lead = leads.find((row) => row.id === alias.body.thread);
  assert.deepEqual([lead.project, lead.machine, lead.machine_key, lead.title], [project, 'hub', 'local-host', 'project lead']);
  assert.deepEqual(lead.sessions, []);
  for (const field of ['branch', 'slug', 'pr_url']) assert.equal(Object.hasOwn(lead, field), false);
  assert.equal(c.machine.calls.some((call) => call.path === '/v1/sessions' && call.body?.thread_id), false);
});

test('project status is read-only and requires a non-archived ordinary thread in the project', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const active = await seed(c);
  const archived = await seed(c, { archived: true, project: '/tmp/archived' });
  const assistant = await seed(c, { assistant: true, project: null });
  assert.equal((await api(c, '/settings')).body.project_leads, 'off');
  assert.deepEqual((await projectStatus(c)).body, { on: false });
  assert.deepEqual((await projectStatus(c, active.id)).body, { on: false });
  refused(await create(c), 404, /project leads are off/);
  refused(await preferences(c, { project_leads: 'maybe' }), 400, /project_leads must be off or on/);
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  assert.equal((await api(c, '/settings')).body.assistant, 'off');
  assert.deepEqual((await projectStatus(c)).body, { on: true });
  const before = (await fs.readdir(path.join(c.state, 'threads'))).sort();
  assert.deepEqual((await projectStatus(c, active.id)).body, {
    on: true, project: { machine: 'hub', path: project, name: 'project' }, thread: null, lead_live: false,
  });
  for (const id of ['', archived.id, assistant.id, 'missing']) {
    assert.deepEqual((await projectStatus(c, id)).body, { on: true, project: null });
  }
  assert.deepEqual((await fs.readdir(path.join(c.state, 'threads'))).sort(), before);
  refused(await create(c, 'hub', archived.project), 404, /no such project/);
  const id = (await create(c)).body.thread;
  assert.ok(id);
  assert.deepEqual((await projectStatus(c, id)).body, { on: true, project: null });
  await edit(c, active.id, (record) => { record.archived = true; });
  assert.deepEqual((await projectStatus(c, active.id)).body, { on: true, project: null });
  refused(await create(c), 404, /no such project/);
  await edit(c, active.id, (record) => { record.archived = false; });
  assert.deepEqual((await create(c)).body, { thread: id });
});

test('project lead start uses unrestricted Codex mode and includes only the project role layers', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const normal = await thread(c);
  const id = await enableAndCreate(c);
  assert.equal((await preferences(c, { user_name: 'Collin', codex_mode: 'unrestricted' })).status, 200);
  for (const role of ['lead', 'reviewer']) {
    const lesson = await card(c, normal.id, normal.sessions[0].name, {
      kind: 'lesson', action: 'add', for: role, text: 'Private ' + role + ' lesson', why: 'Test fixture',
    });
    assert.equal(lesson.status, 202, JSON.stringify(lesson.body));
  }
  const hub = new Hub({ stateDir: await makeDir('project-lead-start-') });
  await hub.state.init();
  await fs.copyFile(path.join(c.state, 'machines.json'), path.join(hub.stateDir, 'machines.json'));
  await fs.copyFile(path.join(c.state, 'settings.json'), path.join(hub.stateDir, 'settings.json'));
  await fs.copyFile(path.join(c.state, 'threads', id + '.json'), path.join(hub.stateDir, 'threads', id + '.json'));
  const record = await hub.thread(id);
  await sessions.startSession(hub, record, { role: 'lead', brief: '', tier: 'top', worktree: '/ignore', branch: 'ignore', from_remote_branch: { sha: 'ignore' } });
  const start = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.body?.thread_id === id)?.body;
  assert.ok(start);
  assert.equal(start.project_lead, true);
  assert.equal(start.prompt_role, 'project-lead');
  assert.equal(start.project_dir, project);
  assert.equal(start.project, 'project');
  assert.equal(start.project_machine, 'hub');
  assert.equal(start.codex_mode, 'unrestricted');
  for (const field of ['worktree', 'branch', 'assistant', 'from_remote_branch']) assert.equal(Object.hasOwn(start, field), false, field);
  assert.match(start.role_layers, /The user’s name is Collin/);
  assert.match(start.role_layers, /writing style/);
  assert.match(start.role_layers, /Scout model for code reading/);
  assert.doesNotMatch(start.role_layers, /Private .* lesson|Nothing below overrides|behavior template/i);
  assert.equal(Object.hasOwn(await hub.thread(id), 'branch'), false);
});

test('off stops sessions, hides records, and guards direct thread routes', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const normal = await thread(c);
  const id = await enableAndCreate(c);
  const assistant = await seed(c, { assistant: true, project: null });
  assert.equal((await preferences(c, { assistant: 'on' })).status, 200);
  const started = await post(c, `/threads/${id}/restart`);
  assert.equal(started.status, 201, JSON.stringify(started.body));
  assert.equal((await projectStatus(c, normal.id)).body.lead_live, true);
  refused(await post(c, `/threads/${id}/archive`), 409, /a project lead can't be archived/);
  refused(await post(c, `/threads/${id}/export`), 409, /a project lead can't be handed off or exported/);
  refused(await post(c, `/threads/${id}/asides`), 403, /no asides in a project lead thread/);
  assert.equal((await preferences(c, { project_leads: 'off' })).body.project_leads, 'off');
  assert.equal(c.machine.sessions.get(started.body.name).running, false);
  const listed = (await api(c, '/threads')).body.threads;
  assert.equal(listed.some((row) => row.id === id), false);
  assert.equal(listed.find((row) => row.id === assistant.id).machine_key, 'hub');
  for (const suffix of ['', '/chat', '/handoff']) refused(await api(c, `/threads/${id}${suffix}`), 404, /project leads are off/);
  for (const suffix of ['/archive', '/restart', '/messages']) refused(await post(c, `/threads/${id}${suffix}`), 404, /project leads are off/);
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  assert.equal((await projectStatus(c, normal.id)).body.thread, id);
  assert.equal((await projectStatus(c, normal.id)).body.lead_live, false);
});

test('project lead sessions cannot use the machine session relay or receive cross-thread cards', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const normal = await thread(c);
  const id = await enableAndCreate(c);
  const lead = { name: `wc-${id}-lead`, role: 'lead', live: true, queue: [] };
  await edit(c, id, (record) => { record.sessions.push(lead); });
  refused(await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'leads', all_projects: true }), 403, /a project lead can't do that/);
  refused(await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'worker' }), 403, /a project lead may only start researcher helpers/);
  const listed = await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'list' });
  assert.equal(listed.status, 200);
  assert.ok(Array.isArray(listed.body.sessions));
  const from = normal.sessions[0].name;
  refused(await card(c, normal.id, from, { kind: 'message', to: lead.name, text: 'Hello' }), 422, /a project lead takes messages only from the user/);
  assert.equal((await preferences(c, { user_name: 'Collin' })).status, 200);
  refused(await card(c, normal.id, from, { kind: 'reach', thread: id, why: 'Work overlaps' }), 422, /a project lead takes messages only from Collin/);
  refused(await card(c, id, lead.name, { kind: 'lesson', action: 'add', for: 'lead', text: 'Wrong kind', why: 'Test fixture' }), 422, /a project lead doesn't post lesson/);
});

test('features and peer discovery exclude project leads but Needs you keeps their open questions', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const normal = await thread(c);
  const id = await enableAndCreate(c);
  const lead = { name: `wc-${id}-lead`, role: 'lead', live: true, queue: [] };
  await edit(c, id, (record) => {
    record.slug = 'should-not-appear';
    record.last_status = 'implementing';
    record.sessions.push(lead);
  });
  const question = await card(c, id, lead.name, {
    kind: 'question', fits: 'Fits', question: 'Choose?', options: [{ id: 'a', label: 'Yes', consequence: 'Yes' }, { id: 'b', label: 'No', consequence: 'No' }], leaning: 'a', why: 'Why',
  });
  assert.equal(question.status, 202, JSON.stringify(question.body));
  // Created through the hub so its ThreadWork buckets know it; a file written behind the
  // running hub's back is not seen by listLeads (viewer-scan-thrash, Accepted Risks).
  const control = await thread(c);
  await edit(c, control.id, (record) => { record.slug = 'control'; record.sessions = [{ name: 'control-lead', role: 'lead', live: true }]; });
  const features = await api(c, '/features');
  assert.equal(features.status, 200);
  const { needs, ...groups } = features.body;
  assert.ok(!Object.values(groups).flat().some((row) => row.id === id));
  assert.ok(Object.values(groups).flat().some((row) => row.id === control.id));
  assert.deepEqual(needs.filter((item) => item.thread_id === id).map((item) => item.card_id), [question.body.id]);
  const peers = await machinePost(c, '/machine/session', { calling_session: normal.sessions[0].name, action: 'leads', all_projects: true });
  assert.equal(peers.status, 200, JSON.stringify(peers.body));
  assert.deepEqual(peers.body.leads.map((entry) => entry.thread), [control.id]);
  await edit(c, normal.id, (record) => { record.project = '/tmp/now-different'; });
  await edit(c, control.id, (record) => { record.project = '/tmp/now-different'; });
  assert.ok(!(await api(c, '/new-thread')).body.previous.includes(project));
});

test('restart keeps card answers and renders the project lead fresh-context line', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  await thread(c);
  const id = await enableAndCreate(c);
  await edit(c, id, (record) => {
    record.sessions.push({ name: `wc-${id}-lead`, role: 'lead', live: false, queue: [
      { text: 'Waiting user message', source: 'user' }, { text: '[card answered] answered: Yes', source: 'card' },
    ] });
    record.cards.push({ id: 'answered', kind: 'question', question: 'Continue?', answered: true, answered_action: 'answered', answered_value: 'Yes' }, { id: 'q', kind: 'question', answered: false }, { id: 'n', kind: 'needs', answered: false });
    record.sent.push({ text: 'Old history', source: 'user' });
  });
  assert.equal((await preferences(c, { provider_orders: { 'project-lead': ['gpt'] } })).status, 200);
  const restarted = await post(c, `/threads/${id}/restart`);
  assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
  const saved = JSON.parse(await fs.readFile(path.join(c.state, 'threads', id + '.json'), 'utf8'));
  assert.equal(saved.provider, 'gpt'); assert.equal(saved.cli, 'codex');
  const queue = saved.sessions.at(-1).queue;
  assert.ok(queue.some((message) => message.text === 'Waiting user message'));
  assert.match(queue.find((message) => message.source === 'card').text, /decision:.*Continue/);
  const context = queue.find((message) => message.source === 'context')?.text;
  assert.equal(context, `[wc:context restart] Thread state:\n${JSON.stringify({ thread: id, title: 'project lead', project_lead: true })}`);
  for (const old of saved.cards.filter((item) => ['q', 'n'].includes(item.id))) assert.equal(old.retracted_at, undefined);
  const { renderTurn } = require('../../connectors/hub-common.js');
  assert.equal(renderTurn({ human: context, replies: [] }, saved)[0].text, 'Project lead restarted · starting fresh');
});

test('auto-merge ignores an otherwise eligible project lead record', async () => {
  const hub = new Hub({ stateDir: await makeDir('project-lead-auto-merge-') });
  await hub.state.init();
  await settings.update(hub, (value) => { value.auto_merge = 'on'; });
  const head = 'a'.repeat(40);
  const cards = [
    { kind: 'done', head, pr_url: 'https://github.com/o/r/pull/1', verified: true },
    { id: 'check', kind: 'check', head, steps: [{ agent: 'not-tried' }] },
  ];
  const ordinary = { ...emptyThread({ project }), cards };
  const lead = { ...emptyThread({ project }), project_lead: true, cards };
  await hub.save(ordinary);
  await hub.save(lead);
  const merge = require('../app/auto-merge.js');
  merge.afterCheck(hub, ordinary.id, 'check');
  merge.afterCheck(hub, lead.id, 'check');
  await merge.settled();
  assert.equal((await hub.thread(ordinary.id)).auto_merge_attempts?.[head]?.outcome, 'held');
  assert.equal((await hub.thread(lead.id)).auto_merge_attempts, undefined);
});

test('the merged-PR poller calls GitHub only for ordinary threads', async (t) => {
  const dir = await makeDir('project-lead-merged-');
  const log = path.join(dir, 'calls');
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$3" >> '${log}'\nprintf '{"state":"MERGED"}'\n`, { mode: 0o755 });
  const originalPath = process.env.PATH;
  process.env.PATH = dir + path.delimiter + originalPath;
  t.after(() => { process.env.PATH = originalPath; });
  const hub = new Hub({ stateDir: path.join(dir, 'state') });
  await hub.state.init();
  const ordinary = { ...emptyThread({ project }), cards: [{ kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }] };
  const lead = { ...emptyThread({ project }), project_lead: true, cards: [{ kind: 'done', pr_url: 'https://github.com/o/r/pull/2' }] };
  await hub.save(ordinary);
  await hub.save(lead);
  await hub.pollMerged();
  assert.equal((await fs.readFile(log, 'utf8')).trim(), ordinary.cards[0].pr_url);
  assert.ok((await hub.thread(ordinary.id)).cards.some((item) => item.kind === 'merged'));
  assert.ok(!(await hub.thread(lead.id)).cards.some((item) => item.kind === 'merged'));
});

test('account switching keeps the project lead identity', async () => {
  const hub = new Hub({ stateDir: await makeDir('project-lead-switch-') });
  await hub.state.init();
  const calls = [];
  hub.machines = async () => ({ remote: { name: 'remote' } });
  hub.call = async (machine, route, method, body) => {
    calls.push({ machine, route, body });
    if (route === '/v1/status') {
      return { claude: { installed: true }, accounts: [
        { id: 'default-claude', cli: 'claude', logged_in: true },
        { id: 'second', cli: 'claude', logged_in: true },
      ] };
    }
    return { accepted: true };
  };
  await settings.update(hub, (value) => {
    value.project_leads = 'on';
    value.accounts.push({ id: 'second', provider: 'claude', name: 'Second', plan: 'unknown', weight: 1, paused: false });
  });
  const record = {
    ...emptyThread({ project, machine: 'remote' }),
    project_lead: true,
    sessions: [{ name: 'agent', role: 'lead', provider: 'claude', account: 'default-claude', model: 'saved', live: true, ready: true, queue: [] }],
  };
  await hub.save(record);
  await sessions.event(hub, { thread_id: record.id, session: 'agent', type: 'limit-hit', limited_until: new Date(Date.now() + 3600000).toISOString() });
  for (let i = 0; i < 100 && !calls.some((call) => call.route.endsWith('/switch')); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  const request = calls.find((call) => call.route.endsWith('/switch'));
  assert.ok(request);
  assert.equal(request.machine, 'remote');
  assert.deepEqual({ project_lead: request.body.project_lead, project: request.body.project, project_dir: request.body.project_dir }, {
    project_lead: true, project: 'project', project_dir: project,
  });
  assert.equal(Object.hasOwn(request.body, 'assistant'), false);
  await hub.withThread(record.id, async () => {});
});

const savedLead = async (c, id) => JSON.parse(await fs.readFile(path.join(c.state, 'threads', id + '.json'), 'utf8'));
const sendMessage = (c, id, text) => post(c, `/threads/${id}/messages`, { text });
const starts = (c, id) => c.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST' && call.body.thread_id === id);

test('opening a project lead starts it only on the first message', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await api(c, `/threads/${id}`);
  assert.equal(starts(c, id).length, 0);
  const reply = await sendMessage(c, id, 'first');
  assert.equal(reply.status, 202); assert.equal(reply.body.queued, true);
  assert.equal(typeof reply.body.id, 'string'); assert.equal(typeof reply.body.at, 'string');
  assert.equal(starts(c, id).length, 1);
  const waiting = await sendMessage(c, id, 'waiting');
  assert.equal(waiting.status, 202);
  const taken = await post(c, `/threads/${id}/take-back`, { id: waiting.body.id });
  assert.equal(taken.status, 200);
  assert.deepEqual(taken.body, { taken_back: true, text: 'waiting', attachments: [] });
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: waiting.body.id })).body, taken.body);
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: waiting.body.id, ack: true })).body, { acknowledged: true });
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: waiting.body.id, ack: true })).body, { acknowledged: true });
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: waiting.body.id })).body, { disposition: 'already_taken_back' });
});

test('failed starts retain queued messages in order and a later start carries them', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c); c.machine.startOk = false;
  const first = await sendMessage(c, id, 'first');
  assert.equal(first.status, 202); assert.match(first.body.start_error, /start refused/);
  assert.deepEqual((await savedLead(c, id)).sessions.at(-1).queue.map((m) => m.text), ['first']);
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: first.body.id })).body, { taken_back: true, text: 'first', attachments: [] });
  await sendMessage(c, id, 'first');
  const second = await sendMessage(c, id, 'second'); assert.equal(second.status, 202);
  assert.deepEqual((await savedLead(c, id)).sessions.at(-1).queue.map((m) => m.text), ['first', 'second']);
  c.machine.startOk = true;
  assert.equal((await sendMessage(c, id, 'third')).status, 202);
  const record = await savedLead(c, id);
  assert.deepEqual(record.sessions.at(-1).queue.filter((m) => m.source === 'user').map((m) => m.text), ['first', 'second', 'third']);
});

test('concurrent first sends start only one lead and preserve order', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  const replies = await Promise.all([sendMessage(c, id, 'first'), sendMessage(c, id, 'second')]);
  assert.ok(replies.every((r) => r.status === 202)); assert.equal(starts(c, id).length, 1);
  const record = await savedLead(c, id);
  const messages = [...record.sent.filter((m) => m.source === 'user'), ...record.sessions.at(-1).queue.filter((m) => m.source === 'user')];
  assert.deepEqual(messages.map((m) => m.text).sort(), ['first', 'second']);
  assert.deepEqual(messages.map((m) => m.at), messages.map((m) => m.at).sort());
});

async function finishQueuedProjectLeadTurns(c, id, name, inputs) {
  const received = () => c.machine.sessions.get(name).submits || [];
  for (const input of inputs) {
    if (!received().some(text => text.startsWith(input))) await event(c, id, name, 'turn-ended');
    await waitForHubEffect(async () => {
      const saved = (await savedLead(c, id)).sessions.find(session => session.name === name);
      return received().some(text => text.startsWith(input)) && !saved.queue.some(entry => entry.text.startsWith(input));
    }, `the project lead's ${input} input to settle`);
  }
}

test('a dead lead restarts on a message and turn ends deliver queued messages', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await edit(c, id, (record) => record.sessions.push({ name: 'dead-lead', role: 'lead', live: false, queue: [] }));
  await sendMessage(c, id, 'first'); await sendMessage(c, id, 'second');
  assert.equal(starts(c, id).length, 1);
  const lead = (await savedLead(c, id)).sessions.at(-1);
  await finishQueuedProjectLeadTurns(c, id, lead.name, ['[wc:context restart]', 'first', 'second']);
  const submitted = c.machine.calls.filter((call) => call.path.endsWith('/submit')).map((call) => call.body.text);
  assert.ok(submitted.indexOf('first') >= 0); assert.ok(submitted.indexOf('second') > submitted.indexOf('first'));
});

test('off refuses messages and failed stops retry on machine contact only while off', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c); await preferences(c, { default_project_folder: '/tmp' }); await sendMessage(c, id, 'first');
  const lead = (await savedLead(c, id)).sessions.at(-1);
  c.machine.stopOk = false; await preferences(c, { project_leads: 'off' });
  assert.equal((await savedLead(c, id)).stop_pending, true);
  const count = starts(c, id).length;
  refused(await sendMessage(c, id, 'off'), 404, /project leads are off/); assert.equal(starts(c, id).length, count);
  c.machine.stopOk = true;
  await api(c, '/new-thread');
  for (let i = 0; i < 100 && (await savedLead(c, id)).stop_pending; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await savedLead(c, id)).stop_pending, undefined); assert.equal(c.machine.sessions.get(lead.name).running, false);
  await preferences(c, { project_leads: 'on' }); await sendMessage(c, id, 'again');
  c.machine.stopOk = false; await preferences(c, { project_leads: 'off' });
  await preferences(c, { project_leads: 'on' }); c.machine.stopOk = true;
  const deletes = () => c.machine.calls.filter((call) => call.method === 'DELETE' && call.path.startsWith('/v1/sessions/')).length;
  const before = deletes(); await api(c, '/new-thread'); await new Promise((r) => setTimeout(r, 100));
  assert.equal(deletes(), before); assert.equal((await savedLead(c, id)).stop_pending, undefined);
});

test('ordinary threads still reject messages without a live lead', async (t) => {
  const c = await setup(); t.after(() => close(c)); const record = await seed(c);
  refused(await sendMessage(c, record.id, 'hello'), 409, /no live lead/);
});

function readyCopy(record, name = 'project-lead-session') {
  record.active_lead = name;
  record.sessions = [{ name, role: 'lead', live: true, ready: true, status: 'ready',
    machine: record.machine, worktree: `/machine/worktrees/project/project-lead-${record.id}` }];
  return record;
}

test('project lead actions enforce project scope and redact cross-project content', async () => {
  const dir = await makeDir('project-lead-actions-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  await settings.update(hub, (value) => { value.project_leads = 'on'; value.assistant = 'on'; });
  const own = readyCopy({ ...emptyThread({ machine: 'hub', project }), project_lead: true });
  const same = emptyThread({ machine: 'hub', project });
  const other = emptyThread({ machine: 'hub', project: '/elsewhere/project' });
  other.sessions.push({ name: 'other-lead', role: 'lead', live: true });
  const personal = { ...emptyThread({ machine: 'hub', project: null }), assistant: true };
  same.sessions.push({ name: 'same-lead', role: 'lead', live: true });
  same.queues = { 'same-lead': [{ text: '[wc:from other-lead] outside secret' }, { text: 'inside queued' }] };
  same.peer_log = [{ thread: other.id, text: 'outside secret', direction: 'received' }, { thread: same.id, text: 'inside text', direction: 'sent' }];
  same.lead_links = [other.id, same.id]; same.peer_pauses = { [other.id]: 'outside', [same.id]: 'inside' };
  same.cards = [{ id: 'reach1', kind: 'reach', title: 'secret' }, { id: 'permit1', kind: 'permit', pr_number: 99 }, { id: 'msg1', kind: 'message', to: 'other-lead', text: 'outside secret' }, { id: 'local-message', kind: 'message', to: 'same-lead', text: 'inside card' }, { id: 'sudo1', kind: 'sudo' }, { id: 'command1', kind: 'command' }];
  for (const record of [own, same, other, personal]) await hub.save(record);
  const dispatch = require('../app/project-lead-actions.js').dispatch;
  const call = (action, extra = {}) => dispatch(hub, { calling_session: 'project-lead-session', action, ...extra }, 'hub');
  for (const action of ['thread', 'message', 'press', 'restart', 'archive']) for (const target of [own, other, personal]) {
    await assert.rejects(call(action, { thread: target.id }), /that thread is in another project/);
  }
  await assert.rejects(dispatch(hub, { calling_session: 'stranger', action: 'threads' }, 'hub'), /only a project lead/);
  await assert.rejects(call('projects'), /unsupported project lead action/);
  const rows = (await call('threads')).threads;
  assert.deepEqual(rows.map((r) => r.id), [same.id]);
  const detail = await call('thread', { thread: same.id });
  assert.doesNotMatch(JSON.stringify(detail), /outside secret|other-lead|secret|#99/);
  assert.match(JSON.stringify(detail), /inside text/);
  assert.match(JSON.stringify(detail), /inside queued/); assert.match(JSON.stringify(detail), /inside card/);
  assert.deepEqual(detail.lead_links, [same.id]); assert.deepEqual(Object.keys(detail.peer_pauses), [same.id]);
  assert.deepEqual(detail.cards.find((c) => c.id === 'reach1'), { id: 'reach1', kind: 'reach', text: "a request to talk to another project's lead" });
  assert.equal(detail.waiting.find((c) => c.id === 'permit1').text, "a request to push to someone else's pull request");
  for (const card of ['reach1', 'permit1', 'sudo1', 'command1']) await assert.rejects(call('press', { thread: same.id, card }), /that needs you/);
  let created; hub.createThread = async (input) => { created = input; return { id: 'new-thread' }; };
  assert.equal((await call('start', { project: '/wrong', machine: 'wrong', message: 'hello' })).thread, 'new-thread');
  assert.equal(created.project, project); assert.equal(created.machine, 'hub'); assert.equal(created.message, '[wc:project-lead] hello');
  let refresh; hub.call = async (...args) => { refresh = args; return { ok: true, commit: 'abc' }; };
  assert.deepEqual(await call('refresh'), { ok: true, commit: 'abc' });
  assert.deepEqual(refresh, ['hub', '/v1/project-lead/refresh', 'POST', { thread_id: own.id, project_dir: project }, 100000]);
  await settings.update(hub, (value) => { value.project_leads = 'off'; });
  await assert.rejects(call('threads'), /project leads are off/);
});

test('project lead CLI sends files and retries reads only', async () => {
  const http = require('node:http'), { spawn } = require('node:child_process');
  let calls = [], fail = false;
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    calls.push({ path: req.url, body: JSON.parse(Buffer.concat(chunks)) });
    res.writeHead(fail && calls.length === 1 ? 503 : 200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const file = path.join(await makeDir('project-lead-cli-'), 'message'); await fs.writeFile(file, 'hello\n');
  const run = (...args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'project-lead', ...args], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}` } });
    let output = ''; child.stdout.on('data', (s) => { output += s; }); child.on('error', reject); child.on('close', () => resolve(JSON.parse(output)));
  });
  try {
    await run('start', '--message-file', file); assert.equal(calls[0].path, '/project-lead'); assert.equal(calls[0].body.message, 'hello\n');
    calls = []; await run('message', 'target', '--text-file', file); assert.equal(calls[0].body.text, 'hello\n');
    const input = { request_id: 'save', category: 'goal', text: 'Private memory', source: { type: 'repo', path: 'README.md' } };
    await fs.writeFile(file, JSON.stringify(input));
    calls = []; const saved = await run('memory-save', file);
    assert.equal(Object.keys(saved)[0], 'memory_result');
    assert.deepEqual(calls[0].body, { action: 'memory-save', payload: input });
    calls = []; fail = true;
    assert.equal((await run('memory', '--query', 'weekly release codename', '--cursor', 'some-page')).ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].body, { action: 'memory', query: 'weekly release codename', cursor: 'some-page' });
    calls = []; assert.equal((await run('memory-save', file)).ok, false); assert.equal(calls.length, 1);
    calls = []; assert.equal((await run('memory', '--query')).ok, false); assert.equal(calls.length, 0);
    calls = []; await run('refresh'); assert.equal(calls.length, 2);
    calls = []; await run('archive', 'target'); assert.equal(calls.length, 1);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

async function actionFixture() {
  const hub = new Hub({ stateDir: await makeDir('project-lead-followup-') });
  await hub.state.init();
  await settings.update(hub, (value) => { value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } });
  const source = readyCopy({ ...emptyThread({ machine: 'hub', project }), project_lead: true });
  const local = emptyThread({ machine: 'hub', project });
  const outside = { ...emptyThread({ machine: 'remote', project }), title: 'Outside project title' };
  const otherLead = { ...emptyThread({ machine: 'hub', project: '/other/project-path' }), project_lead: true };
  for (const record of [source, local, outside, otherLead]) await hub.save(record);
  const call = (action, extra = {}, machine = 'hub') => require('../app/project-lead-actions.js').dispatch(hub, { calling_session: 'project-lead-session', action, ...extra }, machine);
  return { hub, source, local, outside, otherLead, call };
}

test('refresh waits for a slow machine', { timeout: 30000 }, async (t) => {
  const c = await setup(); t.after(() => close(c));
  await preferences(c, { project_leads: 'on' });
  const source = await seed(c, { project_lead: true });
  await edit(c, source.id, readyCopy);
  c.machine.refreshDelay = 6000;
  const result = await machinePost(c, '/machine/project-lead', { calling_session: 'project-lead-session', action: 'refresh' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, commit: 'a'.repeat(40) });
});

test('outside titles do not erase local question text', async () => {
  const { hub, local, outside, call } = await actionFixture();
  outside.title = 'Release notes'; await hub.save(outside);
  const question = 'Are the Release notes ready?';
  local.cards = [{ id: 'question1', kind: 'question', question }]; await hub.save(local);
  const row = (await call('threads')).threads.find((item) => item.id === local.id);
  assert.equal(row.waiting[0].text, question);
  const detail = await call('thread', { thread: local.id });
  assert.equal(detail.cards[0].question, question);
});

test('outside pull request URLs are removed from recent chat', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const urls = ['https://github.com/outside/repo/pull/1', 'https://github.com/outside/repo/pull/2', 'https://github.com/outside/repo/pull/3'];
  outside.pr_url = urls[0]; outside.target_pr = urls[1]; outside.cards = [{ kind: 'done', pr_url: urls[2] }]; await hub.save(outside);
  const own = 'https://github.com/local/repo/pull/4'; local.pr_url = own; await hub.save(local);
  hub.chat = async () => ({ items: [...urls, own].map((text) => ({ type: 'human', text })) });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map((item) => item.text), [own]);
});

test('pull requests of an outside thread stay removed after it starts another round', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  for (const options of [{}, { multiRepo: true }, { imported: true }, { targetPr: true }]) {
    const { hub, local, outside, call } = await actionFixture();
    const { cards, round, rounds, target_pr, imported } = finishedRound(options);
    Object.assign(outside, { cards, round, rounds, target_pr }, imported && { imported }); await hub.save(outside);
    const own = 'https://github.com/local/repo/pull/4';
    hub.chat = async () => ({ items: [...rounds[0].prs.map((pr) => pr.pr_url), own].map((text) => ({ type: 'human', text })) });
    assert.deepEqual((await call('thread', { thread: local.id })).recent.map((item) => item.text), [own], JSON.stringify(options));
  }
});

test('outside PR URLs match whole URLs without hiding local PR prefixes', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const url = 'https://github.com/wheelchair/wheelchair/pull/18';
  outside.pr_url = url; await hub.save(outside);
  local.pr_url = `${url}6`;
  const question = `Should I rebase ${local.pr_url}?`;
  local.cards = [{ id: 'q1', kind: 'question', question }]; await hub.save(local);
  hub.chat = async () => ({ items: [local.pr_url, url, `${url}.`].map((text) => ({ type: 'human', text })) });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map((item) => item.text), [local.pr_url]);
  assert.equal(detail.pr_url, local.pr_url);
  assert.equal((await call('threads')).threads.find((row) => row.id === local.id).waiting[0].text, question);
});

test('GitHub PR variants are filtered while other PRs remain visible', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const external = 'https://github.com/Foo/Bar/pull/12';
  const own = 'https://github.com/local/repo/pull/34';
  outside.pr_url = external; local.pr_url = own;
  await hub.save(outside); await hub.save(local);
  const hidden = [external, `${external}/`, `${external}/files`, `${external}?view=1`,
    `${external}#issuecomment-123`, `[review](${external}/files?view=1#issuecomment-123)`,
    'https://github.com/foo/bAR/pull/12'];
  const visible = ['https://github.com/foo/bar/pull/123', own, `[own](${own}/files)`];
  hub.chat = async () => ({ items: [...hidden, ...visible].map(text => ({ type: 'human', text })) });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map(item => item.text), visible);
  assert.equal(detail.pr_url, own);
});

test('non-GitHub known URLs retain exact-link filtering', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const url = 'https://git.example.com/team/repo/pull/7';
  outside.pr_url = url; await hub.save(outside);
  const visible = [`${url}/files`, `${url}1`];
  hub.chat = async () => ({ items: [url, `${url}/`, ...visible].map(text => ({ type: 'human', text })) });
  assert.deepEqual((await call('thread', { thread: local.id })).recent.map(item => item.text), visible);
});

test('project paths use whole components and the longest known owner', async () => {
  const { hub, source, local, outside, call } = await actionFixture();
  source.project = '/x/one/child'; local.project = source.project;
  outside.project = '/x/one';
  const sibling = emptyThread({ machine: 'hub', project: '/x/one/child-local' });
  for (const record of [source, local, outside, sibling]) await hub.save(record);
  const hidden = ['/x/one', '/x/one/file.js', '/x/one/child-local', '/x/one/child-local/file.js'];
  const visible = ['/x/one/child', '/x/one/child/file.js', '/x/one+notes', '/x/oné', '/x/one世界'];
  hub.chat = async () => ({ items: [...hidden, ...visible].map(text => ({ type: 'human', text })) });
  assert.deepEqual((await call('thread', { thread: local.id })).recent.map(item => item.text), visible);
});

test('outside object target PR URLs are removed from thread details', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const url = 'https://github.com/wheelchair/wheelchair/pull/77';
  outside.target_pr = { url, number: 77 }; await hub.save(outside);
  hub.chat = async () => ({ items: [{ type: 'human', text: `See ${url}` }, { type: 'human', text: 'local' }] });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map((item) => item.text), ['local']);
  assert.equal(JSON.stringify(detail).includes(url), false);
});

test('the same path on another registered machine is outside the project', async () => {
  const { local, outside, call } = await actionFixture();
  assert.deepEqual((await call('threads')).threads.map((row) => row.id), [local.id]);
  for (const action of ['thread', 'message', 'press', 'restart', 'archive']) await assert.rejects(call(action, { thread: outside.id }), /that thread is in another project/);
});

test('another project lead is refused as a target of every targeted action', async () => {
  const { otherLead, call } = await actionFixture();
  for (const action of ['thread', 'message', 'press', 'restart', 'archive']) await assert.rejects(call(action, { thread: otherLead.id }), /that thread is in another project/);
});

test('closed reach and permit cards are absent from waiting and cards', async () => {
  const { hub, local, call } = await actionFixture();
  local.cards = ['reach', 'permit'].flatMap((kind) => [
    { id: `${kind}-open`, kind }, { id: `${kind}-answered`, kind, answered: true },
    { id: `${kind}-retracted`, kind, retracted_at: '2026-01-01' }, { id: `${kind}-replaced`, kind, replaced: true },
  ]);
  await hub.save(local);
  const detail = await call('thread', { thread: local.id });
  for (const field of ['waiting', 'cards']) assert.deepEqual(detail[field].map((card) => card.id).sort(), ['permit-open', 'reach-open']);
});

test('cross-thread messages and recent chat omit other project identifiers but keep titles', async () => {
  const { hub, local, outside, otherLead, call } = await actionFixture();
  outside.sessions.push({ name: 'outside-session', role: 'lead', live: true });
  outside.pr_url = 'https://github.com/outside/repo/pull/10'; await hub.save(outside);
  const values = [outside.id, otherLead.project, 'outside-session', outside.pr_url, outside.title];
  local.cross_thread_messages = [...values.map((text) => ({ text: `mentions ${text}` })), { text: 'local message' }];
  await hub.save(local);
  hub.chat = async () => ({ items: [...values.map((text) => ({ type: 'human', text: `mentions ${text}` })), { type: 'human', text: 'local chat' }] });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.cross_thread_messages, [{ text: `mentions ${outside.title}` }, { text: 'local message' }]);
  assert.deepEqual(detail.recent.map((item) => item.text), [`mentions ${outside.title}`, 'local chat']);
});

test('short other-project titles do not redact same-project text', async () => {
  const { hub, local, outside, call } = await actionFixture();
  outside.title = 'ok'; await hub.save(outside);
  local.cross_thread_messages = [{ text: 'ok' }]; await hub.save(local);
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.cross_thread_messages, [{ text: 'ok' }]);
});

test('same-project text mentioning its project path remains in recent chat', async () => {
  const { hub, local, call } = await actionFixture();
  hub.chat = async () => ({ items: [{ type: 'human', text: `working in ${project}` }] });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map((item) => item.text), [`working in ${project}`]);
});

test('every project lead action is refused when the setting is off', async () => {
  const { hub, local, call } = await actionFixture();
  await settings.update(hub, (value) => { value.project_leads = 'off'; });
  for (const action of ['threads', 'thread', 'start', 'message', 'press', 'restart', 'archive', 'refresh']) await assert.rejects(call(action, { thread: local.id }), /project leads are off/);
});

test('project lead CLI retries thread reads and does not retry writes', async () => {
  const http = require('node:http'), { spawn } = require('node:child_process');
  let calls = 0;
  const server = http.createServer((req, res) => { calls++; res.writeHead(calls === 1 ? 503 : 200, { 'content-type': 'application/json' }); res.end(calls === 1 ? '{"error":"hub unavailable"}' : '{"ok":true}'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const file = path.join(await makeDir('project-lead-retry-'), 'message'); await fs.writeFile(file, 'hello');
  const run = (...args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'project-lead', ...args], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}` } });
    let output = ''; child.stdout.on('data', (data) => { output += data; }); child.on('error', reject); child.on('close', () => resolve(JSON.parse(output)));
  });
  try {
    for (const args of [['threads'], ['thread', 'target']]) { calls = 0; assert.equal((await run(...args)).ok, true); assert.equal(calls, 2); }
    for (const args of [['message', 'target', '--text-file', file], ['restart', 'target'], ['archive', 'target']]) { calls = 0; assert.match((await run(...args)).error, /hub unavailable/); assert.equal(calls, 1); }
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('board actions isolate names, items, groups and moves', async () => {
  const { hub, local, outside, otherLead, call } = await actionFixture();
  outside.pr_url = 'https://example.com/outside/123'; await hub.save(outside);
  local.title = otherLead.project; local.package_of = outside.id; await hub.save(local);
  const created = await call('board-group', { op: 'create', name: otherLead.project });
  assert.equal(created.group.name, '[redacted]');
  const id = created.group.id;
  let board = await call('board');
  assert.deepEqual(board.lanes, ['active', 'up_next', 'backlog', 'someday']);
  assert.deepEqual(board.groups, [{ id, name: '[redacted]' }]);
  const item = board.items.find(i => i.id === local.id);
  assert.equal(Object.keys(item).length, 15); assert.equal(item.title, '[redacted]'); assert.equal(item.package_of, null);
  assert.equal((await call('board-group', { op: 'rename', group: id, name: 'Topic' })).group.name, 'Topic');
  assert.equal((await call('board-group', { op: 'rename', group: 'Topic', name: outside.pr_url })).group.name, '[redacted]');
  let moved = await call('board-move', { moves: [{ thread: local.id, lane: 'someday', group: id }] });
  assert.equal(moved.ok, true);
  assert.ok(Array.isArray(moved.updated));
  assert.deepEqual(moved.updated, [{ thread_id: local.id, lane: 'someday', group: id, group_explicit: true }]);
  board = await call('board'); assert.equal(board.items.find(i => i.id === local.id).group, id);
  moved = await call('board-move', { moves: [{ thread: local.id, lane: 'up_next', group: null }, { thread: local.id, group: 'none' }] });
  assert.equal(moved.ok, true);
  assert.ok(Array.isArray(moved.updated));
  assert.deepEqual(moved.updated, [
    { thread_id: local.id, lane: 'up_next', group: null, group_explicit: true },
    { thread_id: local.id, lane: 'up_next', group: null, group_explicit: true },
  ]);
  board = await call('board'); assert.equal(board.items.find(i => i.id === local.id).group, null); assert.equal(board.items.find(i => i.id === local.id).lane, 'up_next');
  await assert.rejects(call('board-move', { moves: [{ thread: outside.id, lane: 'active' }] }), e => e.status === 403);
  assert.equal((await call('board-group', { op: 'delete', group: id })).deleted, id);
  await assert.rejects(call('board-group', { op: 'bad' }), e => e.status === 400);
});

test('save-idea validates before saving and reports placement failures', async () => {
  const { hub, call } = await actionFixture();
  hub.call = async () => ({ checked: { ok: true, path: project } });
  const createThread = hub.createThread.bind(hub);
  let count = 0;
  hub.createThread = async input => { count++; return createThread(input); };
  for (const [extra, status] of [[{ message: ' ' }, 400], [{ message: 'x', lane: 'bad' }, 400], [{ message: 'x', group: 'missing' }, 404]]) {
    await assert.rejects(call('save-idea', extra), e => e.status === status);
  }
  assert.equal(count, 0);
  const saved = await call('save-idea', { message: ' idea ', title: 'A title' });
  let record = await hub.threadSnapshot(saved.thread); assert.equal(record.title, 'A title'); assert.equal(record.stub, true); assert.equal(record.sessions.length, 0);
  assert.equal(saved.lane, 'backlog'); assert.equal(saved.group, null);
  assert.equal((await call('board')).items.find(i => i.id === saved.thread).group_explicit, false);
  const ungrouped = await call('save-idea', { message: 'ungrouped', group: 'none' });
  assert.deepEqual(((await call('board')).items.filter(i => i.id === ungrouped.thread)).map(i => [i.group, i.group_explicit]), [[null, true]]);
  const group = (await call('board-group', { op: 'create', name: 'Ideas' })).group;
  const placed = await call('save-idea', { message: 'later', lane: 'someday', group: 'Ideas' });
  assert.equal(placed.group, group.id); assert.equal(placed.lane, 'someday');
  assert.deepEqual(((await call('board')).items.filter(i => i.id === placed.thread)).map(i => [i.group, i.group_explicit]), [[group.id, true]]);
  const boards = require('../app/boards.js'), move = boards.moveItems;
  boards.moveItems = async () => { throw new Error('placement failed'); };
  try { const failed = await call('save-idea', { message: 'saved' }); assert.equal(failed.ok, false); assert.equal(failed.error, 'placement failed'); assert.equal(failed.url, `/wheelchair/app/thread?id=${failed.thread}`); assert.ok(await hub.threadSnapshot(failed.thread)); }
  finally { boards.moveItems = move; }
});

test('new board actions require an enabled live project lead', async () => {
  const { hub, source, call } = await actionFixture();
  const actions = ['board', 'board-group', 'board-move', 'save-idea'];
  await settings.update(hub, value => { value.project_leads = 'off'; });
  for (const action of actions) await assert.rejects(call(action), e => e.status === 403);
  await settings.update(hub, value => { value.project_leads = 'on'; });
  source.sessions[0].live = false; await hub.save(source);
  for (const action of actions) await assert.rejects(call(action), e => e.status === 403);
  source.sessions[0].live = true; source.project_lead = false; await hub.save(source);
  for (const action of actions) await assert.rejects(call(action), e => e.status === 403);
});

test('project lead start places its new thread in Active even when launch fails', async () => {
  const { hub, call } = await actionFixture();
  hub.call = async (machine, route) => { if (route.startsWith('/v1/projects?')) return { checked: { ok: true, path: project } }; throw new Error('launch unavailable'); };
  const result = await call('start', { message: 'start work' });
  assert.ok(result.thread);
  assert.equal((await call('board')).items.find(i => i.id === result.thread).lane, 'active');
});

test('project status accepts machine and project query params', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const entry = { name: 'local-host', address: '127.0.0.1', port: c.machine.port, secret: c.machine.secret };
  await fs.writeFile(path.join(c.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port }));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ 'local-host': entry }));
  await seed(c);
  await seed(c, { archived: true, project: '/tmp/archived' });
  const byProject = (m, p) => {
    const q = new URLSearchParams();
    if (m !== undefined) q.set('machine', m);
    if (p !== undefined) q.set('project', p);
    return api(c, '/project-lead?' + q.toString());
  };
  assert.deepEqual((await byProject('hub', project)).body, { on: false });
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  const expected = { on: true, project: { machine: 'hub', path: project, name: 'project' }, thread: null, lead_live: false };
  assert.deepEqual((await byProject('hub', project)).body, expected);
  assert.deepEqual((await byProject('local-host', project + '/')).body, expected);
  for (const args of [['hub', undefined], [undefined, project], ['', project], ['hub', ''], ['unknown', project], ['hub', '/tmp/archived'], ['hub', '/tmp/nope']]) {
    assert.deepEqual((await byProject(...args)).body, { on: true, project: null });
  }
  const id = (await create(c)).body.thread;
  assert.equal((await byProject('hub', project)).body.thread, id);
  const settingsFile = path.join(c.state, 'settings.json');
  const current = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
  current.saved_dirs = [{ machine: 'hub', name: 'fresh', path: '/tmp/fresh' }];
  current.disconnected_projects = [{ machine: 'hub', path: project }];
  await fs.writeFile(settingsFile, JSON.stringify(current));
  assert.deepEqual((await byProject('hub', project)).body, { on: true, project: null });
  assert.deepEqual((await byProject('hub', '/tmp/fresh')).body, {
    on: true, project: { machine: 'hub', path: '/tmp/fresh', name: 'fresh' }, thread: null, lead_live: false,
  });
  const freshLead = await create(c, 'hub', '/tmp/fresh');
  assert.equal(freshLead.status, 200, JSON.stringify(freshLead.body));
  assert.equal((await byProject('hub', '/tmp/fresh')).body.thread, freshLead.body.thread);
});

test('auto-group guards decisions and sends only the stub identifier to a live lead', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js');
  const boards = require('../app/boards.js');
  await boards.createGroup(hub, { machine: 'hub', project, name: 'Secret group' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, context: 'Secret idea' };
  await hub.save(stub);
  source.cards = [{ kind: 'question' }]; await hub.save(source);
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'pending-user-decision');
  source.cards = [{ kind: 'needs', system: true }]; await hub.save(source);
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'live' });
  const saved = await hub.thread(source.id);
  const message = saved.sessions[0].queue[0];
  assert.equal(message.auto_group, true); assert.equal(message.source, 'app');
  assert.match(message.text, new RegExp(stub.id));
  assert.doesNotMatch(message.text, /Secret idea|Secret group/);
  assert.match(message.text, /only paths listed in `attachments` read-only/);
});

test('delivery drops blocked auto-group work and keeps the following user message', async () => {
  const hub = new Hub({ stateDir: await makeDir('auto-group-deliver-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [{ text: 'auto', source: 'app', auto_group: true }, { text: 'hello', source: 'user' }] };
  const record = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [lead], queues: { lead: lead.queue }, cards: [{ kind: 'question' }] };
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  await sessions.deliver(hub, record, lead);
  assert.deepEqual(submitted, ['hello']);
  assert.deepEqual(lead.queue, []);
});

test('send now submits a queued restart divider before the resumed user message', async () => {
  const hub = new Hub({ stateDir: await makeDir('auto-group-send-now-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, queue: [{ text: '[wc:context restart] state', source: 'context' }, { text: 'hello', source: 'user', at: 'now' }] };
  const record = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [lead], queues: { lead: lead.queue } };
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  assert.equal(await sessions.sendNow(hub, record, 'now'), true);
  assert.deepEqual(submitted, ['[wc:context restart] state', 'hello']);
});

test('auto-group eligibility and pending decision cover stopped and live leads', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js'); const boards = require('../app/boards.js');
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, context: 'idea' }; await hub.save(stub);
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'no-groups');
  await boards.createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  for (const live of [true, false]) for (const decision of [{ cards: [{ kind: 'needs' }], queues: {} }, { cards: [], queues: { lead: [{ source: 'card' }] } }]) {
    source.sessions[0].live = live; source.cards = decision.cards; source.queues = decision.queues; await hub.save(source);
    assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'pending-user-decision');
  }
  assert.equal(pl.hasPendingUserDecision({ cards: [{ kind: 'needs', system: true }], queues: {} }), false);
  await boards.setThreadBoard(hub, stub, { lane: 'backlog', group: null, group_explicit: true });
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'already-set');
  await settings.update(hub, (value) => { value.project_leads = 'off'; });
  assert.equal((await pl.requestAutoGroup(hub, stub)).reason, 'project-leads-off');
});

test('background auto-group tracking waits for the request to finish', async () => {
  const { hub } = await actionFixture();
  const pl = require('../app/project-lead.js');
  let release; const held = new Promise((resolve) => { release = resolve; });
  const original = hub.machines.bind(hub); hub.machines = async () => { await held; return original(); };
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  pl.scheduleAutoGroup(hub, stub);
  let idle = false; const waiting = pl.whenIdle(hub).then(() => { idle = true; });
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(idle, false);
  release(); await waiting; assert.equal(hub._pendingAutoGroups.size, 0);
});

test('silent restart transfers user messages once and preserves non-system questions', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await edit(c, id, record => {
    const lead = { name: `wc-${id}-lead`, role: 'lead', live: false, queue: [{ source: 'user', text: 'waiting' }, { source: 'app', text: 'stale', auto_group: true }] };
    record.sessions.push(lead); record.queues[lead.name] = lead.queue;
    record.cards.push({ kind: 'needs', title: 'Sessions ended', system: true }, { kind: 'question', id: 'keep' });
  });
  const hub = new Hub({ stateDir: c.state });
  await require('../app/threads.js').restartLead(hub, id, undefined, { silent: true });
  const saved = await hub.thread(id); const lead = saved.sessions.at(-1);
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.equal(saved.cards.find(card => card.title === 'Sessions ended').answered, true);
  assert.equal(saved.cards.find(card => card.id === 'keep').retracted_at, undefined);
  assert.equal(saved.sent.at(-1).source, 'context');
  assert.deepEqual(lead.queue.map(item => item.source), ['user']);
  assert.equal(lead.queue.filter(item => item.text === 'waiting').length, 1);
  await event(c, id, lead.name, 'turn-ended');
  await waitForHubEffect(() => c.machine.sessions.get(lead.name).submits?.length >= 2, 'message after silent restart');
  const submits = c.machine.sessions.get(lead.name).submits;
  assert.equal(submits.filter(text => text === 'waiting').length, 1);
  assert.match(submits[0], /^\[wc:context restart\]/);
  assert.equal(submits[1], 'waiting');
});

test('silent restart defers the divider until the next user message', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  await edit(c, id, record => { record.sessions.push({ name: `wc-${id}-lead`, role: 'lead', live: false, queue: [] }); });
  const hub = new Hub({ stateDir: c.state });
  await require('../app/threads.js').restartLead(hub, id, undefined, { silent: true });
  let saved = await hub.thread(id); assert.equal(saved.sessions.at(-1).silent_wake, true);
  assert.equal(saved.sessions.at(-1).queue.length, 0);
  assert.equal((await sendMessage(c, id, 'resume')).status, 202);
  saved = await hub.thread(id); const lead = saved.sessions.at(-1);
  assert.equal(lead.silent_wake, undefined);
  assert.equal(saved.sent.at(-1).source, 'context');
  assert.deepEqual(lead.queue.map(item => item.source), ['user']);
  const restart = saved.sent.at(-1).text;
  c.machine.sessions.get(lead.name).transcript = [
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: restart } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I restarted' }] } },
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'resume' } },
  ].map(JSON.stringify).join('\n');
  const chat = await api(c, `/threads/${id}/chat`);
  const texts = chat.body.items.map(item => item.text);
  assert.ok(texts.indexOf('Project lead restarted · starting fresh') >= 0);
  assert.ok(texts.indexOf('Project lead restarted · starting fresh') < texts.indexOf('resume'));
});

test('S3-10. auto-group starts and silently restarts through startLead and cleans up on failure', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c); await enableAndCreate(c);
  const hub = new Hub({ stateDir: c.state }); const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'private saved text' });
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'started' });
  const leadId = (await projectStatus(c, stub.id)).body.thread;
  let saved = await hub.thread(leadId); let first = saved.sessions.at(-1);
  assert.ok(first.queue.some(item => item.auto_group && item.text.includes(stub.id)) || saved.sent.some(item => item.text.includes(stub.id)));
  await hub.withThread(leadId, async () => {
    const current = await hub.thread(leadId); const lead = current.sessions.at(-1);
    lead.live = false; lead.queue = []; current.queues[lead.name] = [];
    current.cards.push({ kind: 'needs', title: 'Sessions ended', system: true }); await hub.save(current);
  });
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'restarted' });
  saved = await hub.thread(leadId); first = saved.sessions.at(-1);
  assert.equal(first.silent_wake, true);
  assert.equal(saved.cards.find(item => item.title === 'Sessions ended').answered, true);
  assert.ok(!first.queue.some(item => item.source === 'context'));
  await hub.withThread(leadId, async () => {
    const current = await hub.thread(leadId), lead = current.sessions.at(-1);
    lead.live = false; lead.queue = [{ source: 'user', text: 'keep' }, { source: 'app', text: 'discard', auto_group: true }];
    current.queues[lead.name] = lead.queue; await hub.save(current);
  });
  t.mock.method(require('../app/threads.js'), 'restartLead', async () => { throw new Error('start failed'); });
  const failed = await pl.requestAutoGroup(hub, stub);
  assert.equal(failed.reason, 'start-failed');
  assert.deepEqual((await hub.thread(leadId)).sessions.at(-1).queue.map(item => item.text), ['keep']);
});

test('idle auto-group submits the hidden prompt immediately without saved content', async () => {
  const { hub, source } = await actionFixture();
  const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Secret group' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true, title: 'Secret title', context: 'Secret context' };
  await hub.save(stub);
  Object.assign(source.sessions[0], { ready: true, turn_ended: true, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  const enqueue = hub.enqueue.bind(hub); const enqueued = [];
  hub.enqueue = async (...args) => { enqueued.push(args); return enqueue(...args); };
  assert.deepEqual(await pl.requestAutoGroup(hub, stub), { requested: true, mode: 'live' });
  assert.equal(submitted.length, 1);
  assert.match(submitted[0], /^\[wc:from app\]/);
  assert.ok(submitted[0].includes('node <root>/viewer/app/wc.js project-lead thread ' + stub.id));
  assert.doesNotMatch(submitted[0], /Secret title|Secret context|Secret group/);
  assert.equal(enqueued[0][3], 'app'); assert.equal(enqueued[0][5].autoGroup, true);
});

test('a stopped project lead with an unanswered question is not restarted', async () => {
  const { hub, source } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  source.sessions[0].live = false; source.cards = [{ kind: 'question', id: 'q' }]; await hub.save(source);
  let starts = 0; hub.call = async () => { starts++; throw new Error('unexpected start'); };
  assert.deepEqual(await require('../app/project-lead.js').requestAutoGroup(hub, stub), { requested: false, reason: 'pending-user-decision' });
  assert.equal(starts, 0); assert.equal((await hub.thread(source.id)).sessions.length, 1);
});

test('busy lead drops auto-group work when a question opens before turn end', async () => {
  const { hub, source } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  Object.assign(source.sessions[0], { ready: true, turn_ended: false, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { submitted.push(body.text); return {}; };
  await require('../app/project-lead.js').requestAutoGroup(hub, stub);
  let saved = await hub.thread(source.id);
  await hub.enqueue(saved, saved.sessions[0].name, 'user follow-up', 'user');
  saved = await hub.thread(source.id); assert.deepEqual(saved.sessions[0].queue.map(x => x.source), ['app', 'user']);
  saved.cards.push({ kind: 'question', id: 'q' }); await hub.save(saved);
  await hub.event({ thread_id: source.id, session: saved.sessions[0].name, type: 'turn-ended' });
  await waitForHubEffect(async () => !(await hub.thread(source.id)).sessions[0].queue.length, 'replacement after obsolete auto-group work');
  assert.deepEqual(submitted, ['user follow-up']);
  assert.deepEqual((await hub.thread(source.id)).sessions[0].queue, []);
});

test('save-idea does not feed auto-group back to the live project lead', async () => {
  const { hub, source, call } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  Object.assign(source.sessions[0], { ready: true, turn_ended: true, queue: [] }); await hub.save(source);
  const submitted = []; hub.call = async (machine, route, method, body) => { if (route.startsWith('/v1/projects?')) return { checked: { ok: true, path: project } }; submitted.push(body?.text); return {}; };
  const saved = await call('save-idea', { message: 'saved privately' }); assert.ok(saved.thread);
  await require('../app/project-lead.js').whenIdle(hub);
  assert.deepEqual(submitted, []);
  assert.equal((await hub.thread(source.id)).sessions[0].queue.some(x => x.auto_group), false);
});

test('auto-group handles a stub deleted after initial eligibility', async () => {
  const { hub } = await actionFixture();
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  const snapshot = hub.threadSnapshot.bind(hub);
  hub.threadSnapshot = async id => { if (id === stub.id) throw Object.assign(new Error('gone'), { status: 404 }); return snapshot(id); };
  assert.deepEqual(await require('../app/project-lead.js').requestAutoGroup(hub, stub), { requested: false, reason: 'not-eligible' });
});

test('failed restart removes auto-group entries and preserves other queued messages', async () => {
  const { hub, source } = await actionFixture();
  const threads = require('../app/threads.js'); const original = threads.restartLead;
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = { ...emptyThread({ machine: 'hub', project }), stub: true }; await hub.save(stub);
  const queue = [{ source: 'user', text: 'user' }, { source: 'app', text: 'other' }, { source: 'app', text: 'stale', auto_group: true }];
  source.sessions[0].live = false; source.sessions[0].queue = queue; source.queues[source.sessions[0].name] = queue; await hub.save(source);
  threads.restartLead = async () => { throw new Error('start failed'); };
  try {
    const result = await require('../app/project-lead.js').requestAutoGroup(hub, stub);
    assert.equal(result.requested, false); assert.equal(result.reason, 'start-failed');
    assert.deepEqual((await hub.thread(source.id)).sessions[0].queue.map(item => item.text), ['user', 'other']);
  } finally { threads.restartLead = original; }
});

test('ordinary restart drops a failed waiting auto-group entry and carries other messages', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  const queue = [{ source: 'app', auto_group: true, text: 'stale auto' }, { source: 'user', text: 'waiting user' }, { source: 'app', text: 'other app' }];
  await edit(c, id, record => {
    const lead = { name: `wc-${id}-lead`, role: 'lead', live: false, status: 'ended', queue };
    record.sessions.push(lead); record.queues[lead.name] = queue;
  });
  const hub = new Hub({ stateDir: c.state });
  const lead = await require('../app/threads.js').restartLead(hub, id);
  const saved = await hub.thread(id);
  assert.deepEqual(saved.sessions.at(-1).queue.filter(item => item.source !== 'context').map(item => item.text), ['waiting user', 'other app']);
  assert.equal(saved.sessions.at(-1).name, lead.name);
  assert.deepEqual(saved.sessions[0].queue, []);
});

test('real auto-group lifecycle hides queued and transcript turns in all wake modes', async (t) => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  await preferences(c, { project_leads: 'on' });
  const hub = new Hub({ stateDir: c.state });
  const pl = require('../app/project-lead.js');
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'saved idea' });
  const checkChat = async id => {
    const response = await api(c, `/threads/${id}/chat`);
    assert.equal(response.status, 200); assert.equal(response.body.queued, 0);
    assert.doesNotMatch(JSON.stringify(response.body.items), /Project lead restarted|I restarted|\[wc:from app\]|auto-group reply/);
  };
  const addTranscript = lead => {
    const machine = c.machine.sessions.get(lead.name);
    const prompt = machine.submits.find(text => text.startsWith('[wc:from app]'));
    assert.ok(prompt && prompt.includes(stub.id));
    machine.transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: prompt } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'auto-group reply' }] } },
    ].map(JSON.stringify).join('\n');
  };
  // First start delivers synchronously.
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'started');
  const id = (await projectStatus(c, stub.id)).body.thread;
  let saved = await hub.thread(id); let lead = saved.sessions.at(-1);
  await checkChat(id); addTranscript(lead); await checkChat(id);
  // A live, busy lead retains the prompt until its turn ends.
  await hub.withThread(id, async () => {
    const record = await hub.thread(id); const active = record.sessions.at(-1);
    active.turn_active = true; active.turn_ended = false; await hub.save(record);
  });
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'live');
  saved = await hub.thread(id); lead = saved.sessions.at(-1);
  assert.ok(lead.queue.some(item => item.source === 'app' && item.auto_group));
  await checkChat(id);
  c.machine.sessions.get(lead.name).submits = [];
  await event(c, id, lead.name, 'turn-ended');
  await waitForHubEffect(async () => c.machine.sessions.get(lead.name).submits?.length
    && !(await hub.thread(id)).sessions.at(-1).queue.length, 'queued auto-group work to settle');
  addTranscript(lead); await checkChat(id);
  // End the lead without a user decision; the silent wake has no divider.
  await hub.withThread(id, async () => {
    const record = await hub.thread(id); const ended = record.sessions.at(-1);
    assert.deepEqual(await sessions.stopManagedSession(hub, record, ended), { ok: true });
    assert.ok(c.machine.calls.some(call => call.method === 'DELETE' && call.path === `/v1/sessions/${encodeURIComponent(ended.name)}`));
    assert.equal(c.machine.sessions.get(ended.name).running, false);
    const persisted = (await hub.thread(id)).sessions.at(-1);
    assert.equal(persisted.status, 'stopped'); assert.equal(persisted.live, false); assert.ok(persisted.ended_at);
  });
  assert.equal((await pl.requestAutoGroup(hub, stub)).mode, 'restarted');
  saved = await hub.thread(id); lead = saved.sessions.at(-1);
  await checkChat(id); addTranscript(lead); await checkChat(id);
});

test('scoped detail redacts URL boundaries, queue keys and the last 30 surviving chat items', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const url = 'https://example.com/pull/1';
  outside.pr_url = url; outside.sessions = [{ name: 'outside-session', role: 'lead' }]; await hub.save(outside);
  local.sessions = [{ name: 'local-lead', role: 'lead' }, { name: 'outside-session', role: 'lead' }];
  local.queues = { 'local-lead': [{ text: 'inside queue' }, { text: outside.id }], 'outside-session': [{ text: 'hidden queue' }] };
  local.peer_log = [{ thread: local.id, text: 'inside peer' }, { thread: outside.id, text: 'outside peer' }];
  local.imported = { history: [{ text: 'inside history' }, { text: outside.id }] };
  await hub.save(local);
  const good = Array.from({ length: 35 }, (_, i) => ({ type: 'human', text: `local ${i}` }));
  hub.chat = async () => ({ items: [...good, { type: 'tool', text: 'tool' }, ...[url, `${url}/`, `${url}.`, outside.id].map(text => ({ type: 'assistant', text })), { type: 'context', text: `${url}0` }, { type: 'context', text: `${url}/files` }] });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.queued, ['inside queue']);
  assert.equal(detail.recent.length, 30);
  assert.deepEqual(detail.recent.slice(-2).map(i => i.text), [`${url}0`, `${url}/files`]);
  assert.deepEqual(detail.peer_log.map(i => i.text), ['inside peer']);
  assert.deepEqual(detail.imported.history.map(i => i.text), ['inside history']);
});

test('project lead recent chat retains pre-import history and redacts outside references', async () => {
  const { hub, local, outside, call } = await actionFixture();
  local.imported = { at: '2026-04-01T12:00:00.000Z', history: [{ text: 'inside history' }, { text: outside.id }] };
  await hub.save(local);
  hub.chat = async () => ({
    thread: local,
    items: [
      { type: 'human', at: '2026-04-01T11:00:00.000Z', text: 'before import' },
      { type: 'assistant', at: '2026-04-01T11:30:00.000Z', text: `leaked ${outside.id}` },
      { type: 'context', at: '2026-04-01T12:00:00.000Z', text: 'at import' },
      { type: 'human', at: '2026-04-01T12:05:00.000Z', text: 'after import' },
    ],
  });
  const detail = await call('thread', { thread: local.id });
  assert.deepEqual(detail.recent.map(i => i.text), ['before import', 'at import', 'after import']);
  assert.deepEqual(detail.imported.history.map(i => i.text), ['inside history']);
});

test('scoped reads refresh only the selected thread and reauthorize chat', async () => {
  const { hub, local, outside, call } = await actionFixture();
  const read = hub.readSnapshot.bind(hub), seen = [];
  hub.readSnapshot = async (id, options) => { seen.push(id); return read(id, options); };
  hub.chat = async id => ({ thread: { ...local, id: outside.id }, items: [] });
  await assert.rejects(call('thread', { thread: local.id }), e => e.status === 404);
  assert.ok(seen.includes(local.id)); assert.equal(seen.includes(outside.id), false);
});

test('legacy slash URL and cached remote status are redacted', async () => {
  const { hub, source, local, outside, call } = await actionFixture();
  source.machine = 'remote'; readyCopy(source); local.machine = 'remote'; outside.machine = 'hub';
  local.last_status = `status ${outside.id}`;
  for (const record of [source, local, outside]) await hub.save(record);
  assert.equal((await call('thread', { thread: local.id }, 'remote')).last_status, null);
  outside.pr_url = '/'; await hub.save(outside);
  hub.chat = async () => ({ items: [{ type: 'human', text: '.' }, { type: 'human', text: 'abc' }] });
  await assert.rejects(call('thread', { thread: local.id }, 'remote'), e => e.status === 404);
});

test('package scoped detail refreshes referenced sibling states and rejects exported snapshots', async () => {
  const hub = new Hub({ stateDir: await makeDir('package-scoped-') }); await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  const coordinator = { ...emptyThread({ machine: 'hub', project }), sessions: [{ name: 'coordinator-lead', role: 'lead', live: true }], package: { items: [] } };
  const sibling = { ...emptyThread({ machine: 'hub', project }), archived: true };
  const member = { ...emptyThread({ machine: 'hub', project }), package_of: coordinator.id, package_item: 'part', package: { items: [{ id: 'sibling', title: 'Sibling', scope: '', needs: [], thread: sibling.id }] } };
  coordinator.package.items.push({ id: 'part', title: 'Part', scope: 'Member', needs: [], thread: member.id });
  for (const record of [coordinator, member, sibling]) await hub.save(record);
  const call = () => require('../app/packages.js').dispatch(hub, { calling_session: 'coordinator-lead', action: 'thread', thread: member.id });
  hub.chat = async () => ({ thread: member, items: [] });
  assert.equal((await call()).package.items[0].state, 'archived');
  const read = hub.readSnapshot; let handedOff = false;
  hub.readSnapshot = async (id, options) => {
    if (id === member.id && !handedOff) {
      handedOff = true;
      await hub.save({ ...member, handed_off: { at: 'now' } });
    }
    return read.call(hub, id, options);
  };
  await assert.rejects(call(), e => e.status === 404);
  assert.equal(handedOff, true);
  await hub.save(member);
  hub.readSnapshot = read;
  hub.chat = async () => ({ thread: { ...member, handed_off: { at: 'now' } }, items: [] });
  await assert.rejects(call(), e => e.status === 404);
});

test('large redaction yields to an unrelated list poll', async () => {
  const { hub, local, outside, call } = await actionFixture();
  local.peer_log = Array.from({ length: 12000 }, (_, i) => ({ thread: local.id, text: `local peer ${i} ${'x'.repeat(300)}` }));
  local.imported = { history: Array.from({ length: 12000 }, (_, i) => ({ text: `history ${i}` })) };
  local.handoff_op = { carried: { history: Array.from({ length: 12000 }, (_, i) => ({ text: `carried ${i}` })) } };
  await hub.save(local);
  for (let i = 0; i < 40; i++) await hub.save({ ...emptyThread({ machine: 'remote', project: `/outside/project-${i}` }), sessions: [{ name: `forbidden-session-${i}`, role: 'lead' }] });
  for (const action of ['threads', 'thread']) {
    let finished = false;
    const scan = call(action, action === 'thread' ? { thread: local.id } : {}).then(result => { finished = true; return result; });
    await new Promise(resolve => setImmediate(resolve));
    await require('../app/routes.js').listThreads(hub, true, { include: t => t.id === outside.id });
    assert.equal(finished, false);
    const result = await scan;
    assert.ok(action === 'threads' ? result.threads.some(row => row.id === local.id) : result.id === local.id);
  }
});

test('empty redaction lists preserve ordinary content', async () => {
  const { hub, source, local, call } = await actionFixture();
  source.id = 's'; readyCopy(source, 'lead'); await hub.save(source);
  const only = [source, local]; hub.allThreads = async () => only;
  hub.chat = async () => ({ items: [{ type: 'human', text: 'ordinary text' }] });
  const result = await require('../app/project-lead-actions.js').dispatch(hub, { calling_session: 'lead', action: 'thread', thread: local.id }, 'hub');
  assert.equal(result.recent[0].text, 'ordinary text');
});

test('scoped read returns discovered on-disk status while the thread lock is held', async () => {
  const { execFileSync } = require('node:child_process');
  const { hub, local, call } = await actionFixture();
  const worktree = await makeDir('scoped-slug-');
  execFileSync('git', ['-C', worktree, 'init'], { stdio: 'ignore' });
  execFileSync('git', ['-C', worktree, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'base'], { stdio: 'ignore' });
  await fs.mkdir(path.join(worktree, 'docs/plans/new-plan'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs/plans/new-plan/PLAN.md'), '---\nstatus: implementing\n---\n');
  local.worktree = worktree; local.last_status = 'approved'; await hub.save(local);
  let release, entered; const gate = new Promise(r => { release = r; }); const inside = new Promise(r => { entered = r; });
  const lock = hub.withThread(local.id, async () => { entered(); await gate; });
  try {
    await inside;
    const detail = await Promise.race([call('thread', { thread: local.id }), new Promise((_, reject) => setTimeout(() => reject(new Error('scoped read blocked')), 2000))]);
    assert.equal(detail.last_status, 'implementing');
    assert.equal((await hub.state.thread(local.id)).slug, undefined);
  } finally { release(); await lock; }
});

for (const keyed of [false, true]) test('list and chat polls complete during slow project lead startup, keyed=' + keyed, async (t) => {
  const http = require('node:http');
  const c = await setup(); t.after(() => close(c));
  let release, entered; const gate = new Promise(r => { release = r; }); const started = new Promise(r => { entered = r; });
  const proxy = http.createServer(async (req, res) => {
    try {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      if (req.method === 'POST' && req.url === '/v1/sessions') { entered(); await gate; }
      const response = await fetch(`http://127.0.0.1:${c.machine.port}${req.url}`, { method: req.method, headers: req.headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: Buffer.concat(chunks) }) });
      res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.destroy(); }
  });
  await new Promise(r => proxy.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => proxy.close(r)));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: c.machine.secret } }));
  await seed(c); const id = await enableAndCreate(c);
  let settled = false;
  const send = (keyed ? post(c, `/threads/${id}/messages`, { text: 'hello', client_id: 'cold' }) : sendMessage(c, id, 'hello')).finally(() => { settled = true; });
  try {
    await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(new Error('startup did not begin')), 5000))]);
    const polls = await Promise.race([Promise.all([api(c, '/threads?view=list'), api(c, `/threads/${id}/chat`)]), new Promise((_, reject) => setTimeout(() => reject(new Error('poll blocked')), 2000))]);
    if (keyed) {
      const next = await Promise.race([post(c, `/threads/${id}/messages`, { text: 'second', client_id: 'warm' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('second save blocked')), 2000))]);
      assert.equal(next.status, 202);
      assert.deepEqual((await savedLead(c, id)).sessions.at(-1).queue.map(item => item.text), ['hello', 'second']);
    }
    assert.equal(settled, keyed); assert.deepEqual(polls.map(p => p.status), [200, 200]);
    assert.ok(polls[1].body.thread.export); assert.ok(Object.hasOwn(polls[1].body.thread, 'handoff_op'));
  } finally { release(); await send; }
});

test('HTTP list poll can finish while a large project read is scanning', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await preferences(c, { project_leads: 'on' });
  const source = await seed(c, { project_lead: true });
  await edit(c, source.id, readyCopy);
  const history = Array.from({ length: 25000 }, (_, i) => ({ text: `history ${i} ${'x'.repeat(80)}` }));
  await seed(c, { peer_log: history.map(item => ({ ...item, thread: 'local' })), imported: { history }, handoff_op: { carried: { history } } });
  for (let i = 0; i < 40; i++) await seed(c, { project: `/outside/project-${i}`, sessions: [{ name: `outside-session-${i}`, role: 'lead' }] });
  const scanController = new AbortController();
  let finished = false;
  let scanError = null;
  const scan = api(c, '/machine/project-lead', {
    method: 'POST',
    secret: c.machine.secret,
    body: { calling_session: 'project-lead-session', action: 'threads' },
    signal: scanController.signal,
    timeoutMs: 120_000,
  }).then(
    (r) => { finished = true; return r; },
    (err) => { scanError = err; return null; },
  );
  try {
    await new Promise(resolve => setTimeout(resolve, 20));
    const poll = await api(c, '/threads?view=list');
    assert.equal(poll.status, 200); assert.equal(finished, false);
    if (scanError) throw scanError;
    const scanResult = await scan;
    if (scanError) throw scanError;
    assert.equal(scanResult.status, 200);
  } finally {
    if (!finished && !scanError) scanController.abort(new Error('test teardown'));
    await scan;
  }
});

test('read-only existing lead discovery uses exact project identity and current eligibility', async () => {
  const pl = require('../app/project-lead.js');
  const hub = new Hub({ stateDir: await makeDir('consult-discovery-') }); await hub.state.init();
  const registry = { local: { name: 'local', address: 'host', port: 7374 }, remote: { name: 'remote', address: 'other' } };
  await fs.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: 'host', port: 7374 }));
  const value = { project_leads: 'on', multi_repo_projects: [{ id: 'group', name: 'Current' }], disconnected_projects: [] };
  const source = { id: 'source', machine: 'hub', project: '/p/', archived: true };
  const lead = { id: 'pl', machine: 'local', project: '/p', project_lead: true, sessions: [
    { name: 'old', role: 'lead', live: true, created_at: '2020', consultation_supported: true },
    { name: 'new', role: 'lead', live: true, created_at: '2021', consultation_supported: true },
  ] };
  const remote = { ...lead, id: 'remote', machine: 'remote', sessions: [{ name: 'remote', role: 'lead', live: true, consultation_supported: true }] };
  const multi = require('../app/multi-repo.js');
  const grouped = { ...lead, id: 'grouped', project: multi.multiRepoKey('group'), multi_repo: { id: 'group', name: 'Old' } };
  const records = [source, lead, remote, grouped];
  const before = structuredClone(records);
  const get = query => pl.discoverExisting(hub, query, value, registry, records);
  assert.equal((await get({ thread: 'source' })).session, 'new');
  assert.equal((await get({ machine: 'remote', project: '/p/' })).thread, 'remote');
  assert.equal((await get({ machine: 'hub', project: grouped.project })).thread, 'grouped');
  assert.equal((await get({ machine: 'remote', project: grouped.project })).status, 'unavailable');
  assert.equal((await get({ thread: 'pl' })).status, 'unavailable');
  assert.equal((await get({ machine: 'hub', project: '/absent' })).status, 'unavailable');
  assert.deepEqual(records, before);
  assert.equal(pl.eligibility(grouped, { ...value, multi_repo_projects: [] }, 'hub', new Set()).status, 422);
  assert.equal(pl.eligibility(lead, { ...value, project_leads: 'off' }, 'hub', new Set()).status, 404);
  assert.equal(pl.eligibility(lead, { ...value, disconnected_projects: [{ machine: 'hub', path: '/p/' }] }, 'hub', new Set()).status, 409);
  assert.equal(pl.eligibility(lead, value, 'hub', new Set([settings.projectKey('hub', '/p')])).status, 409);
  lead.sessions = [{ role: 'lead', live: true, status: 'waiting' }];
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
  lead.sessions = [{ role: 'lead', live: false, status: 'stopped' }];
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
  lead.sessions = [{ role: 'lead', live: true, status: 'running' }];
  assert.equal((await get({ thread: 'source' })).status, 'restart_required');
  lead.handed_off = { at: 'now' };
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
});

test('consultation machine authentication binds a unique canonical identity', async () => {
  const { MachineClient } = require('../app/machine-client.js');
  const hub = new Hub({ stateDir: await makeDir('consult-secret-') }); await hub.state.init();
  const local = { name: 'local', address: 'host', secret: 'one' };
  let registry = { local, remote: { name: 'remote', address: 'other', secret: 'two' } };
  await fs.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: 'host' }));
  hub.state.machines = async () => registry;
  const client = new MachineClient(hub.state);
  const request = secret => ({ headers: { 'x-wheelchair-machine-secret': secret } });
  assert.equal(await client.authenticatedMachine(request('one')), 'hub');
  assert.equal(await client.authenticatedMachine(request('two')), 'remote');
  assert.equal(await client.authenticatedMachine(request('wrong')), null);
  assert.equal(await client.authenticates(request('two')), true);
  registry = { hub: { ...local }, local: { ...local }, remote: registry.remote };
  assert.equal(await client.authenticatedMachine(request('one')), 'hub');
  registry = { ...registry, remote: { ...registry.remote, secret: 'one' } };
  assert.equal(await client.authenticatedMachine(request('one')), null);
  assert.equal(await client.authenticates(request('one')), true);
});

test('consultation routes exchange a scoped hidden turn from a legacy assistant and reject a duplicate reply', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await fs.writeFile(path.join(c.state, 'settings.json'), JSON.stringify({ assistant: 'on', project_leads: 'on' }));
  await fs.writeFile(path.join(c.state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: c.machine.port }));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ local: { name: 'local', address: '127.0.0.1', port: c.machine.port, secret: c.machine.secret }, other: { name: 'other', address: 'localhost', port: c.machine.port, secret: 'other-secret' } }));
  const source = await seed(c, { assistant: true, project: null, sessions: [{ name: 'assistant-consult', role: 'lead', live: true }] });
  const lead = await seed(c, { project_lead: true, sessions: [{ name: 'lead-consult', role: 'lead', live: true, status: 'ready', ready: true, turn_ended: true, consultation_supported: true, queue: [] }] });
  const ordinary = await seed(c, { archived: true });
  c.machine.sessions.set('lead-consult', { name: 'lead-consult', thread_id: lead.id });
  const input = { action: 'consult', calling_session: 'assistant-consult', thread: ordinary.id, text: 'Scoped question' };
  assert.equal((await api(c, '/machine/assistant', { method: 'POST', secret: 'other-secret', body: input })).status, 403);
  await edit(c, source.id, (record) => { record.cli = 'codex'; delete record.provider; });
  const pending = machinePost(c, '/machine/assistant', input);
  const until = Date.now() + 5000;
  while (!c.machine.calls.some(call => call.path.endsWith('/lead-consult/submit')) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
  const submit = c.machine.calls.find(call => call.path.endsWith('/lead-consult/submit'));
  assert.ok(submit);
  assert.match(submit.body.text, /^\[wc:from app\]\n\[wc:consultation /);
  assert.match(submit.body.text, /Scoped question/);
  const id = submit.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
  const reply = { action: 'consult-reply', calling_session: 'lead-consult', request_id: id, text: 'Scoped answer' };
  assert.equal((await api(c, '/machine/project-lead', { method: 'POST', secret: 'other-secret', body: reply })).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', { ...reply, calling_session: 'wrong-lead' })).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 200);
  assert.deepEqual((await pending).body, { status: 'answered', answer: 'Scoped answer' });
  const assistantRecord = JSON.parse(await fs.readFile(path.join(c.state, 'threads', source.id + '.json'), 'utf8'));
  assert.equal(assistantRecord.provider, undefined);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 409);
  const visible = await api(c, `/threads/${lead.id}/chat`);
  assert.doesNotMatch(JSON.stringify(visible.body), /Scoped question|Scoped answer/);
  assert.equal(c.machine.calls.some(call => call.path === '/v1/sessions' && call.method === 'POST'), false);
  const registry = JSON.parse(await fs.readFile(path.join(c.state, 'machines.json'), 'utf8'));
  registry.other.secret = c.machine.secret;
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify(registry));
  assert.equal((await machinePost(c, '/machine/assistant', input)).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 403);
});

async function consultationFixture(t, timeout = 1000) {
  const { startMachine } = require('./helpers/app-machine.js');
  const machine = await startMachine();
  const state = await makeDir('consultation-');
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const hub = new Hub({ stateDir: state });
  await hub.init();
  hub.consultationTimeoutMs = timeout;
  await settings.update(hub, value => { value.assistant = 'on'; value.project_leads = 'on'; });
  const source = { ...emptyThread({ machine: 'hub', project: null }), assistant: true, sessions: [{ name: 'assistant-test', role: 'lead', live: true }] };
  const target = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [{ name: 'lead-test', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, consultation_supported: true, queue: [] }] };
  const ordinary = { ...emptyThread({ machine: 'hub', project }), archived: true };
  for (const item of [source, target, ordinary]) await hub.save(item);
  machine.sessions.set('lead-test', { name: 'lead-test' });
  t.after(async () => { await hub.close(); await machine.stop(); });
  return { hub, source, target, ordinary, machine };
}

async function waitForConsultQueue(hub, id) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const thread = await hub.thread(id);
    if (thread.sessions[0].queue.length) return thread;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('consultation did not reach the queue');
}

test('consultation deadline includes a held target lock and never enqueues after release', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 100);
  let release;
  let entered;
  const locked = new Promise(resolve => { entered = resolve; });
  const hold = hub.withThread(target.id, async () => { entered(); await new Promise(resolve => { release = resolve; }); });
  await locked;
  const result = await require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  assert.deepEqual(result, { status: 'timed_out' });
  release(); await hold;
  await hub.withThread(target.id, async () => {});
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('consultation deadline prevents persistence while the settings lock is held', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 200);
  target.sessions[0].ready = true; await hub.save(target);
  let release, entered;
  const locked = new Promise(resolve => { entered = resolve; });
  let hold;
  const enqueue = hub.enqueue.bind(hub);
  hub.enqueue = async (...args) => {
    hold = hub.state.withSettingsLock(async () => { entered(); await new Promise(resolve => { release = resolve; }); });
    await locked;
    return enqueue(...args);
  };
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await locked;
  assert.deepEqual(await pending, { status: 'timed_out' });
  release(); await hold;
  await hub.withThread(target.id, async () => {});
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('consultation deadline prevents publication after staging the target thread', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 200);
  let deliveries = 0;
  const deliver = hub.deliver.bind(hub);
  hub.deliver = async (...args) => { deliveries++; return deliver(...args); };
  const originalWrite = fs.writeFile;
  let entered, release;
  const staged = new Promise(resolve => { entered = resolve; });
  const resume = new Promise(resolve => { release = resolve; });
  fs.writeFile = async (file, value, options) => {
    if (String(file).includes(`/.${target.id}.`) && /"source": ?"consultation"/.test(String(value))) {
      entered();
      await resume;
    }
    return originalWrite(file, value, options);
  };
  try {
    const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
    await Promise.race([staged, pending.then(() => { throw new Error('staging was not reached'); })]);
    assert.deepEqual(await pending, { status: 'timed_out' });
    release();
    await hub.withThread(target.id, async () => {});
    assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
    assert.equal(deliveries, 0);
    assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
    assert.equal((await fs.readdir(hub.state.threadsDir)).some(file => file.startsWith(`.${target.id}.`)), false);
  } finally {
    release();
    fs.writeFile = originalWrite;
  }
});

test('consultation checks expiry again after final project eligibility lookup', async (t) => {
  for (const action of ['submit', 'reply']) {
    const { hub, target, ordinary, machine } = await consultationFixture(t);
    const consultation = require('../app/consultation.js');
    const pending = consultation.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
    const thread = await waitForConsultQueue(hub, target.id);
    const entry = thread.sessions[0].queue[0];
    const request = hub.consultations.get(entry.request_id);
    const allThreads = hub.allThreads.bind(hub);
    let checks = 0;
    hub.allThreads = async () => {
      const snapshot = await allThreads();
      // The caller lookup reads the polling projection now, so the eligibility lookup is the first scan.
      if (++checks === 1) request.deadline = Date.now() - 1;
      return snapshot;
    };
    if (action === 'submit') {
      assert.equal(await consultation.submit(hub, thread, thread.sessions[0], entry, { text: entry.text }), null);
    } else {
      await assert.rejects(consultation.reply(hub, { calling_session: 'lead-test', request_id: request.id, text: 'late' }, 'hub'), /no longer active/);
    }
    assert.deepEqual(await pending, { status: 'timed_out' });
    assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  }
});

test('durable opt-out invalidates queued consultations even after re-enable', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.assistant = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.assistant = 'on'; });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
});

test('ending a target session resolves its queued waiter', async (t) => {
  const { hub, target, ordinary } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const thread = await waitForConsultQueue(hub, target.id);
  thread.sessions[0].live = false;
  await hub.save(thread);
  assert.deepEqual(await pending, { status: 'unavailable' });
});

test('opt-out during asynchronous machine lookup prevents submission after re-enable', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const original = hub.state.machine.bind(hub.state);
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  hub.state.machine = async (...args) => { entered(); await new Promise(resolve => { release = resolve; }); return original(...args); };
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waiting;
  await settings.update(hub, value => { value.assistant = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.assistant = 'on'; });
  release();
  await hub.withThread(target.id, async () => {});
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('project revocation after submit refuses the original reply after restoration', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  const call = machine.calls.find(call => call.path.endsWith('/submit'));
  assert.ok(call);
  const id = call.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
  await settings.update(hub, value => { value.project_leads = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.project_leads = 'on'; });
  await assert.rejects(require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id: id, text: 'late' }, 'hub'), /no longer active/);
});

test('expired consultation at the queue head does not delay an ordinary message', async (t) => {
  const { hub, target, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => {
    const thread = await hub.thread(target.id);
    const lead = thread.sessions[0];
    lead.ready = true;
    lead.queue = [{ source: 'consultation', request_id: 'expired', deadline: Date.now() - 1, text: 'private' }, { source: 'user', text: 'ordinary', at: new Date().toISOString() }];
    thread.queues[lead.name] = lead.queue;
    await hub.save(thread);
    assert.equal(await sessions.deliver(hub, thread, lead), true);
  });
  const sent = machine.calls.find(call => call.path.endsWith('/submit'));
  assert.ok(sent);
  assert.equal(sent.body.text, 'ordinary');
});

test('machine session polling resolves a waiter after the submitted lead dies', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 5000);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(machine.calls.some(call => call.path.endsWith('/submit')));
  await hub.withThread(target.id, async () => {
    const current = await hub.thread(target.id);
    assert.equal(current.sessions[0].queue.length, 0);
  });
  machine.sessions.delete('lead-test');
  machine.sessions.set('assistant-test', { name: 'assistant-test', running: true });
  await sessions.pollDead(hub);
  assert.deepEqual(await pending, { status: 'unavailable' });
});

test('disconnecting a project invalidates its queued request permanently', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.disconnected_projects.push({ machine: 'hub', path: project }); });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.disconnected_projects = []; });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('removing a multi-repo identity invalidates its queued request', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
  for (const record of [target, ordinary]) { record.project = 'multi:group'; await hub.save(record); }
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.multi_repo_projects = []; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('public thread intake and chat omit queued consultation while counting ordinary messages', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await fs.writeFile(path.join(c.state, 'settings.json'), JSON.stringify({ assistant: 'on', project_leads: 'on' }));
  await seed(c, { assistant: true, project: null, sessions: [{ name: 'assistant-queue', role: 'lead', live: true }] });
  const userEntry = { id: 'user-entry', text: 'visible user message', source: 'user', at: new Date().toISOString() };
  const lead = await seed(c, { project_lead: true, sessions: [{ name: 'lead-queue', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, consultation_supported: true, queue: [userEntry] }], queues: { 'lead-queue': [userEntry] } });
  const ordinary = await seed(c);
  c.machine.sessions.set('lead-queue', { name: 'lead-queue', transcript: '' });
  const pending = machinePost(c, '/machine/assistant', { action: 'consult', calling_session: 'assistant-queue', thread: ordinary.id, text: 'hidden question' });
  let stored;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    stored = JSON.parse(await fs.readFile(path.join(c.state, 'threads', lead.id + '.json'), 'utf8'));
    if (stored.sessions[0].queue.length === 2) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(stored.sessions[0].queue.length, 2);
  const chat = await api(c, `/threads/${lead.id}/chat`);
  assert.equal(chat.status, 200);
  assert.equal(chat.body.queued, 1);
  assert.match(JSON.stringify(chat.body), /visible user message/);
  assert.doesNotMatch(JSON.stringify(chat.body), /hidden question|request_id/);
  const list = await api(c, '/threads');
  assert.doesNotMatch(JSON.stringify(list.body), /hidden question|request_id/);
  const id = stored.sessions[0].queue[1].request_id;
  assert.equal((await machinePost(c, '/machine/project-lead', { action: 'consult-reply', calling_session: 'lead-queue', request_id: id, text: 'answer' })).status, 200);
  assert.equal((await pending).body.status, 'answered');
});

test('separate project consultations contain only their own scoped text and identity', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const second = { ...emptyThread({ machine: 'hub', project: '/tmp/second' }), project_lead: true, sessions: [{ name: 'second-lead', role: 'lead', live: true, status: 'ready', ready: true, turn_ended: true, consultation_supported: true, queue: [] }] };
  await hub.save(second);
  machine.sessions.set('second-lead', { name: 'second-lead' });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const consult = require('../app/consultation.js');
  const first = consult.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'first scoped question' }, 'hub');
  const other = consult.consult(hub, { calling_session: 'assistant-test', machine: 'hub', project: '/tmp/second', text: 'second scoped question' }, 'hub');
  const deadline = Date.now() + 5000;
  while (machine.calls.filter(call => call.path.endsWith('/submit')).length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  const calls = machine.calls.filter(call => call.path.endsWith('/submit'));
  assert.equal(calls.length, 2);
  const firstCall = calls.find(call => call.path.includes('/lead-test/'));
  const secondCall = calls.find(call => call.path.includes('/second-lead/'));
  assert.match(firstCall.body.text, /first scoped question/);
  assert.doesNotMatch(firstCall.body.text, /second scoped question|\/tmp\/second/);
  assert.match(secondCall.body.text, /second scoped question/);
  assert.doesNotMatch(secondCall.body.text, /first scoped question|\/tmp\/project/);
  for (const [call, name] of [[firstCall, 'lead-test'], [secondCall, 'second-lead']]) {
    const request_id = call.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
    await consult.reply(hub, { calling_session: name, request_id, text: name }, 'hub');
  }
  assert.deepEqual(await first, { status: 'answered', answer: 'lead-test' });
  assert.deepEqual(await other, { status: 'answered', answer: 'second-lead' });
});

test('expired consultation debris remains inert after a hub restart', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 100);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private debris' }, 'hub');
  const queued = await waitForConsultQueue(hub, target.id);
  const request_id = queued.sessions[0].queue[0].request_id;
  assert.deepEqual(await pending, { status: 'timed_out' });
  await assert.rejects(require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id, text: 'late' }, 'hub'), /no longer active/);
  await hub.close();
  const restarted = new Hub({ stateDir: hub.stateDir });
  await restarted.init();
  t.after(() => restarted.close());
  await restarted.withThread(target.id, async () => { const thread = await restarted.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(restarted, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  assert.deepEqual((await restarted.thread(target.id)).sessions[0].queue, []);
});

test('disconnect and multi-repo deletion reject replies already in flight', async (t) => {
  for (const kind of ['disconnect', 'multi']) {
    const { hub, target, ordinary, machine } = await consultationFixture(t);
    if (kind === 'multi') {
      await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
      for (const record of [target, ordinary]) { record.project = 'multi:group'; await hub.save(record); }
    }
    await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
    const consult = require('../app/consultation.js');
    const pending = consult.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: kind }, 'hub');
    const deadline = Date.now() + 5000;
    while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    const sent = machine.calls.find(call => call.path.endsWith('/submit'));
    assert.ok(sent);
    const request_id = sent.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
    await settings.update(hub, value => { if (kind === 'multi') value.multi_repo_projects = []; else value.disconnected_projects.push({ machine: 'hub', path: project }); });
    assert.deepEqual(await pending, { status: 'unavailable' });
    await settings.update(hub, value => { if (kind === 'multi') value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); else value.disconnected_projects = []; });
    await assert.rejects(consult.reply(hub, { calling_session: 'lead-test', request_id, text: 'late' }, 'hub'), /no longer active/);
  }
});

test('project lead actions attribute starts, messages, presses and check cards, reject take-back and block privileged cards', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await preferences(c, { project_leads: 'on', assistant: 'on' });
  const target = await thread(c, { project });
  const leadSession = 'project-lead-session';
  const source = await seed(c, { project_lead: true });
  await edit(c, source.id, record => readyCopy(record, leadSession));
  const assistantStatus = (await api(c, '/assistant')).body;
  const assistantSession = (await api(c, `/threads/${assistantStatus.thread}/chat`)).body.thread.sessions[0].name;

  const plCall = (body) => machinePost(c, '/machine/project-lead', { calling_session: leadSession, ...body });
  const asstCall = (body) => machinePost(c, '/machine/assistant', { calling_session: assistantSession, ...body });

  const started = await plCall({ action: 'start', message: 'PL title\nDetails' });
  assert.equal(started.status, 200);
  const startedThread = (await api(c, `/threads/${started.body.thread}/chat`)).body.thread;
  assert.equal(startedThread.sessions[0].queue[0].source, 'user');
  assert.equal(startedThread.sessions[0].queue[0].text, '[wc:project-lead] PL title\nDetails');

  const msg = await plCall({ action: 'message', thread: target.id, text: 'PL queued msg' });
  assert.deepEqual(msg.body, { ok: true, queued: true });
  const userMsg = await post(c, `/threads/${target.id}/messages`, { text: 'Ordinary user msg' });
  assert.equal(userMsg.status, 202);
  const asstMsg = await asstCall({ action: 'message', thread: target.id, text: 'Asst queued msg' });
  assert.deepEqual(asstMsg.body, { ok: true, queued: true });

  const q = await card(c, target.id, target.sessions[0].name, {
    kind: 'question', fits: 'Fits', question: 'Pick?', options: [{ id: 'a', label: 'A', consequence: 'A' }, { id: 'b', label: 'B', consequence: 'B' }], leaning: 'a', why: 'Why',
  });
  assert.equal(q.status, 202);
  const plPress = await plCall({ action: 'press', thread: target.id, card: q.body.id, press_action: 'picked', value: 'A' });
  assert.equal(plPress.body.ok, true);

  await edit(c, target.id, (rec) => {
    rec.cards.push(
      { id: 'done-1', kind: 'done', head: 'abc123', summary: 'Done' },
      { id: 'check-1', kind: 'check', head: 'abc123', update: 'Check', steps: [{ label: 'step', agent: 'broken' }], answered: false, at: new Date().toISOString() },
      { id: 'cmd-1', kind: 'command', command: 'echo hi', state: 'waiting' },
      { id: 'sudo-1', kind: 'sudo', command: 'id', state: 'waiting' },
      { id: 'reach-1', kind: 'reach', thread: 'other-t', title: 'Other' },
      { id: 'permit-1', kind: 'permit', pr_url: 'https://github.com/o/r/pull/1', pr_number: 1, head_branch: 'b', pr_title: 't', pr_author: 'a' },
    );
  });
  const checkPress = await plCall({ action: 'press', thread: target.id, card: 'check-1', press_action: 'fix' });
  assert.equal(checkPress.body.ok, true);

  for (const blocked of ['cmd-1', 'sudo-1', 'reach-1', 'permit-1']) {
    const res = await plCall({ action: 'press', thread: target.id, card: blocked, press_action: 'picked', value: 'allow' });
    assert.equal(res.status, 403, blocked);
    assert.match(res.body.error, /that needs you/);
  }

  const qAsst = await card(c, target.id, target.sessions[0].name, {
    kind: 'question', fits: 'Fits', question: 'Asst pick?', options: [{ id: 'a', label: 'A', consequence: 'A' }, { id: 'b', label: 'B', consequence: 'B' }], leaning: 'b', why: 'Why',
  });
  const asstPress = await asstCall({ action: 'press', thread: target.id, card: qAsst.body.id, press_action: 'picked', value: 'B' });
  assert.equal(asstPress.body.ok, true);

  const after = (await api(c, `/threads/${target.id}/chat`)).body;
  assert.equal(after.cards.find((x) => x.id === q.body.id).answered_by, 'project-lead');
  assert.equal(after.cards.find((x) => x.id === 'check-1').answered_by, 'project-lead');
  assert.equal(after.cards.find((x) => x.id === qAsst.body.id).answered_by, 'assistant');

  const queue = after.thread.sessions[0].queue;
  const plQueued = queue.find((e) => e.text === '[wc:project-lead] PL queued msg');
  const asstQueued = queue.find((e) => e.text === '[wc:assistant] Asst queued msg');
  const ordinaryQueued = queue.find((e) => e.text === 'Ordinary user msg');
  assert.equal(plQueued.source, 'user');
  assert.equal(asstQueued.source, 'user');
  assert.ok(queue.some((e) => e.source === 'card' && e.text === `[wc:project-lead] [card ${q.body.id}] picked: A`));
  assert.ok(queue.some((e) => e.source === 'card' && e.text === '[wc:project-lead] [card check-1] fix what the check found'));
  assert.ok(queue.some((e) => e.source === 'card' && e.text === `[wc:assistant] [card ${qAsst.body.id}] picked: B`));

  const tbPl = await post(c, `/threads/${target.id}/take-back`, { id: plQueued.id, at: plQueued.at });
  assert.equal(tbPl.status, 404);
  const tbAsst = await post(c, `/threads/${target.id}/take-back`, { id: asstQueued.id, at: asstQueued.at });
  assert.equal(tbAsst.status, 404);
  const tbUser = await post(c, `/threads/${target.id}/take-back`, { id: ordinaryQueued.id, at: ordinaryQueued.at });
  assert.equal(tbUser.status, 200);
  assert.equal(tbUser.body.taken_back, true);
});

// ---- Recovery of queued user messages after a confirmed unexpected exit (S2) ----
const projectLead = require('../app/project-lead.js');
const until = async (check, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await check()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };

// A hub of its own over the fixture's state, as the session poll tests use. Its locks and
// recovery chains are the ones under test; `fail` makes the next starts throw this message.
function recoveryHub(c) {
  const hub = new Hub({ stateDir: c.state });
  hub.failStarts = null; hub.holdStart = null; hub.startAttempts = 0;
  const call = hub.call.bind(hub);
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'POST') {
      hub.startAttempts++;
      if (hub.failStarts) return Promise.reject(Object.assign(new Error(hub.failStarts), { status: 500 }));
      // A start for this thread stays open until the test opens the gate.
      if (hub.holdStart && rest[0]?.thread_id === hub.holdStart.thread) { hub.holdStart.reached = true; return hub.holdStart.gate.then(() => call(machine, route, method, ...rest)); }
    }
    return call(machine, route, method, ...rest);
  };
  return hub;
}
// The first send starts the lead and is delivered at once; the later ones wait in its queue.
async function leadWithQueue(c, id, texts = ['queued']) {
  for (const text of ['delivered', ...texts]) assert.equal((await sendMessage(c, id, text)).status, 202);
  const lead = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(lead.live, true);
  return lead;
}
const kill = (c, name) => { c.machine.sessions.get(name).running = false; };
const userTexts = (lead) => (lead.queue || []).filter((m) => m.source === 'user').map((m) => m.text);
async function settle(hub) { await hub.pollDead(); await projectLead.whenIdle(hub); }
async function fixture(t) {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  return { c, id, hub: recoveryHub(c) };
}

test('recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['one', 'two']);
  assert.equal(starts(c, id).length, 1);
  kill(c, first.name);
  await settle(hub);
  assert.equal(starts(c, id).length, 2);
  const record = await savedLead(c, id);
  const [old, replacement] = record.sessions.filter((s) => s.role === 'lead');
  assert.equal(old.live, false); assert.equal(old.status, 'ended'); assert.deepEqual(old.queue, []);
  assert.equal(replacement.live, true);
  assert.deepEqual(userTexts(replacement), ['one', 'two']);
  assert.ok(replacement.queue.filter((m) => m.source === 'user').every((m) => m.recovery_attempted === true));
  assert.equal(record.lead_start_error, undefined);
  await finishQueuedProjectLeadTurns(c, id, replacement.name, ['[wc:context restart]', 'one', 'two']);
  const submitted = c.machine.sessions.get(replacement.name).submits || [];
  assert.ok(submitted.indexOf('one') >= 0 && submitted.indexOf('two') > submitted.indexOf('one'), JSON.stringify(submitted));
});

test('recovery: failed successor recovery leaves an inherited permission queue on its live original', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['Queued on the original']);
  await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    const original = thread.sessions[0];
    Object.assign(original, {
      live: false, status: 'stopped', ended_at: new Date().toISOString(),
      permission_open: true, needs_open: true, needs_card: 'inherited',
    });
    thread.cards.push({
      id: 'inherited', kind: 'needs', reason: 'permission_prompt',
      system: true, session: original.name, answered: false,
    });
    thread.sessions.push({
      ...original, name: `${original.name}-2`, status: 'ended',
      permission_open: false, needs_open: false, queue: [],
    });
    await hub.save(thread);
  });

  assert.equal(c.machine.sessions.get(first.name).running, true);
  const outcome = await projectLead.recover(hub, id);
  assert.equal(outcome.started, false);
  assert.match(outcome.error, /cannot confirm .* stopped/);
  assert.equal(starts(c, id).length, 1);
  const thread = await hub.thread(id);
  assert.deepEqual(thread.sessions.map(userTexts), [['Queued on the original'], []]);
  assert.equal(thread.cards.find((card) => card.id === 'inherited').answered, false);

  kill(c, first.name);
  c.machine.startOk = false;
  const failedStart = await hub.withThread(id, async () => projectLead.message(hub, await hub.thread(id), 'Queued on the successor'));
  assert.match(failedStart.start_error, /start refused/);
  const afterFailure = await hub.thread(id);
  assert.deepEqual(userTexts(afterFailure.sessions[0]), ['Queued on the original']);
  assert.equal(afterFailure.cards.find((card) => card.id === 'inherited').answered, false);
  assert.equal(afterFailure.sessions[0].permission_open, true);
  assert.equal(afterFailure.sessions.at(-1).status, 'failed');

  c.machine.startOk = true;
  await hub.restartLead(id);
  const afterReplacement = await hub.thread(id);
  assert.deepEqual(afterReplacement.sessions[0].queue, []);
  assert.equal(afterReplacement.cards.find((card) => card.id === 'inherited').answered, true);
  assert.deepEqual(userTexts(afterReplacement.sessions.at(-1)), ['Queued on the original', 'Queued on the successor']);
});

test('recovery: an outage, an intentional stop, the switch, auto-group alone and no user text are not eligible', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  // Unconfirmed: the first listing says gone, the confirming one fails or shows it running.
  const real = hub.call;
  let listings = 0;
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'GET') { listings++; if (listings === 1) return Promise.resolve([{ name: lead.name, running: false }]); return Promise.reject(new Error('machine unreachable')); }
    return real(machine, route, method, ...rest);
  };
  await settle(hub);
  assert.equal((await savedLead(c, id)).sessions.at(-1).live, true);
  listings = 0;
  hub.call = (machine, route, method, ...rest) => {
    if (route === '/v1/sessions' && method === 'GET') { listings++; return Promise.resolve([{ name: lead.name, running: listings > 1 }]); }
    return real(machine, route, method, ...rest);
  };
  await settle(hub);
  assert.equal((await savedLead(c, id)).sessions.at(-1).live, true);
  hub.call = real;
  assert.equal(starts(c, id).length, 1);
  // Intentional stop: recorded stopped, never "ended".
  await hub.withThread(id, async () => { await projectLead.stop(hub, await hub.thread(id)); });
  assert.equal((await savedLead(c, id)).sessions.at(-1).status, 'stopped');
  assert.equal((await projectLead.recover(hub, id)).started, false);
  await settle(hub);
  assert.equal(starts(c, id).length, 1);
  // Seeded ended leads: each case differs in exactly one thing from the eligible state.
  const ended = (queue) => edit(c, id, (record) => {
    record.stop_pending = undefined;
    for (const earlier of record.sessions) earlier.queue = [];
    record.sessions.push({ name: `wc-${id}-lead-9`, role: 'lead', live: false, status: 'ended', queue });
  });
  const user = { id: 'u1', text: 'typed', source: 'user', at: new Date().toISOString() };
  await ended([{ id: 'a1', text: 'wake', source: 'app', auto_group: true, at: user.at }]);
  assert.equal((await projectLead.recover(hub, id)).reason, 'no-new-user-message');
  await edit(c, id, (record) => { record.sessions.at(-1).queue = [{ id: 'c1', text: 'ctx', source: 'context', at: user.at }, { id: 'k1', text: 'card', source: 'card', at: user.at }]; });
  assert.equal((await projectLead.recover(hub, id)).reason, 'no-new-user-message');
  await edit(c, id, (record) => { record.sessions.at(-1).queue = [user]; });
  assert.equal((await preferences(c, { project_leads: 'off' })).status, 200);
  assert.equal((await projectLead.recover(hub, id)).reason, 'not-eligible');
  assert.equal(starts(c, id).length, 1);
  assert.equal((await savedLead(c, id)).sessions.at(-1).queue[0].recovery_attempted, undefined);
  // The same record is eligible once the switch is back on: the fixture itself is sound.
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  assert.equal((await projectLead.recover(hub, id)).started, true);
  assert.equal(starts(c, id).length, 2);
});

test('recovery: an overlapping normal start wins, and a slot-waiting lead is pending, not dead', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  kill(c, lead.name);
  await hub.withThread(id, async () => {
    // The poll's confirmed exit and a user send both want this thread; the send holds the lock.
    await hub.call('hub', '/v1/sessions', 'GET');
    await edit(c, id, (record) => { const s = record.sessions.at(-1); s.live = false; s.status = 'ended'; });
    projectLead.scheduleRecovery(hub, id);
    const sent = await projectLead.message(hub, await hub.thread(id), 'during');
    assert.equal(sent.queued, true); assert.equal(sent.start_error, undefined);
  });
  await projectLead.whenIdle(hub);
  assert.equal(starts(c, id).length, 2);
  const record = await savedLead(c, id);
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['queued', 'during']);
  // A lead waiting for a slot: live, status waiting, nothing started.
  await edit(c, id, (r) => { const s = r.sessions.at(-1); s.live = true; s.status = 'waiting'; });
  assert.equal((await projectLead.recover(hub, id)).reason, 'not-eligible');
  assert.equal(starts(c, id).length, 2);
});

test('recovery: a failed automatic start keeps the queue and a repeat poll does not retry it', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  kill(c, lead.name); c.machine.startOk = false;
  await settle(hub);
  const attempts = starts(c, id).length;
  assert.equal(attempts, 2);
  let record = await savedLead(c, id);
  assert.match(record.lead_start_error.message, /start refused|machine/i);
  const latest = record.sessions.filter((s) => s.role === 'lead').at(-1);
  assert.equal(latest.live, false);
  assert.deepEqual(userTexts(latest), ['queued']);
  assert.equal(latest.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(record.sessions.filter((s) => s.role === 'lead' && (s.queue || []).length).length, 1);
  await settle(hub); await settle(hub);
  assert.equal(starts(c, id).length, attempts);
  assert.equal((await projectLead.recover(hub, id)).started, false);
  // The queue is still there for Restart, which works.
  c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  assert.deepEqual(userTexts((await savedLead(c, id)).sessions.at(-1)), ['queued']);
});

test('auto-group restart clears a published recovery error before a later exit', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['queued']);
  kill(c, first.name); hub.failStarts = 'recovery failed';
  await settle(hub);
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'recovery failed');
  hub.failStarts = null;
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project, name: 'Ideas' });
  const stub = await seed(c, { stub: true, context: 'A saved idea' });
  assert.deepEqual(await projectLead.requestAutoGroup(hub, stub), { requested: true, mode: 'restarted' });
  const replacement = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(replacement.live, true);
  assert.equal((await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error, undefined);
  kill(c, replacement.name); await settle(hub);
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread;
  assert.equal(shown.sessions.at(-1).status, 'ended');
  assert.equal(shown.lead_start_error, undefined);
});

test('recovery: a replacement that dies with only attempted entries starts nothing; a later fresh message qualifies', async (t) => {
  const { c, id, hub } = await fixture(t);
  const first = await leadWithQueue(c, id, ['queued']);
  kill(c, first.name); await settle(hub);
  assert.equal(starts(c, id).length, 2);
  const replacement = (await savedLead(c, id)).sessions.at(-1);
  kill(c, replacement.name); await settle(hub);
  assert.equal(starts(c, id).length, 2);
  let record = await savedLead(c, id);
  assert.equal(record.sessions.at(-1).status, 'ended');
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['queued']);
  assert.equal(record.lead_start_error, undefined);
  // Restart by hand; the carried entry keeps its attempted mark.
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  const third = (await savedLead(c, id)).sessions.at(-1);
  assert.equal(third.queue.find((m) => m.text === 'queued').recovery_attempted, true);
  assert.equal((await sendMessage(c, id, 'later')).status, 202);
  assert.equal(starts(c, id).length, 3);
  kill(c, third.name); await settle(hub);
  assert.equal(starts(c, id).length, 4);
  const fourth = (await savedLead(c, id)).sessions.at(-1);
  assert.deepEqual(userTexts(fourth), ['queued', 'later']);
  assert.ok(fourth.queue.every((m) => m.source !== 'user' || m.recovery_attempted === true));
});

test('recovery: the latest start error is persisted, replaced by a later failure and cleared by a start', async (t) => {
  const { c, id, hub } = await fixture(t);
  // An ordinary failed send publishes nothing by itself.
  c.machine.startOk = false;
  const first = await sendMessage(c, id, 'plain');
  assert.equal(first.status, 202); assert.match(first.body.start_error, /\S/);
  assert.equal((await savedLead(c, id)).lead_start_error, undefined);
  c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  const lead = (await savedLead(c, id)).sessions.at(-1);
  await hub.withThread(id, async () => { await hub.enqueue(await hub.thread(id), lead.name, 'waiting', 'user', false, { deliver: false }); });
  kill(c, lead.name);
  hub.failStarts = 'first recovery failure';
  await settle(hub);
  let record = await savedLead(c, id);
  assert.equal(record.lead_start_error.message, 'first recovery failure');
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread;
  assert.equal(shown.lead_start_error.message, 'first recovery failure');
  // A later message whose start fails replaces it with the latest error.
  c.machine.startOk = false;
  assert.equal((await sendMessage(c, id, 'again')).status, 202);
  record = await savedLead(c, id);
  assert.match(record.lead_start_error.message, /start refused|machine/i);
  assert.notEqual(record.lead_start_error.message, 'first recovery failure');
  // A manual Restart that fails does the same through the hub.
  hub.failStarts = 'manual failure';
  await assert.rejects(() => hub.restartLead(id), /manual failure/);
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'manual failure');
  assert.ok((await savedLead(c, id)).lead_start_error.at);
  // Every queued message is still on the latest lead, and a successful start clears the error.
  hub.failStarts = null; c.machine.startOk = true;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(record.sessions.at(-1)), ['plain', 'waiting', 'again']);
});

// ---- Gaps found in review: poll independence, waiting starts, which error the pages show ----
const pauseAccounts = (hub, paused) => settings.update(hub, (value) => { value.lead_order = ['gpt', 'any']; value.accounts.forEach((account) => { account.paused = paused; }); });
const leadsOf = (record) => record.sessions.filter((item) => item.role === 'lead');
const stamp = '2026-01-01T00:00:00.000Z';

test('recovery: a held recovery start does not hold up the next poll sweep for another project', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await seed(c); const other = await seed(c, { project: '/another/project' });
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  const a = (await create(c)).body.thread; const b = (await create(c, 'hub', other.project)).body.thread;
  const leadA = await leadWithQueue(c, a, ['queued']);
  const leadB = await leadWithQueue(c, b, []);
  const hub = recoveryHub(c);
  let open; hub.holdStart = { thread: a, reached: false, gate: new Promise((resolve) => { open = resolve; }) };
  try {
    kill(c, leadA.name);
    await sessions.pollDead(hub); // sweep 1: A's exit is confirmed and its recovery starts detached
    assert.equal(await until(() => hub.holdStart.reached), true, 'the recovery start never reached the machine');
    assert.equal(hub._recoveries.has(a), true);
    kill(c, leadB.name);
    // Sweep 2 must finish while A's start is still open; a deadline fails it instead of hanging.
    const sweep = sessions.pollDead(hub);
    const outcome = await Promise.race([sweep.then(() => 'done'), new Promise((resolve) => setTimeout(() => resolve('blocked'), 3000))]);
    assert.equal(outcome, 'done', 'the sweep waited for the thread whose start is in flight');
    const ended = leadsOf(await savedLead(c, b)).at(-1);
    assert.equal(ended.live, false); assert.equal(ended.status, 'ended');
    assert.equal(hub._recoveries.has(a), true);
    assert.equal(leadsOf(await savedLead(c, a)).length, 2);
  } finally { open(); await projectLead.whenIdle(hub); }
  // Once A's start settles, its replacement is live with the queue.
  assert.equal(leadsOf(await savedLead(c, a)).at(-1).live, true);
  assert.deepEqual(userTexts(leadsOf(await savedLead(c, a)).at(-1)), ['queued']);
});

test('recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  assert.equal(starts(c, id).length, 1);
  let record = await savedLead(c, id);
  let waiting = leadsOf(record).at(-1);
  assert.equal(waiting.live, true); assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.recovery_start, true);
  assert.deepEqual(userTexts(waiting), ['queued']);
  assert.equal(waiting.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(record.lead_start_error, undefined);
  // Waiting is pending: nothing is published, and a second poll starts nothing.
  await settle(hub);
  assert.equal(leadsOf(await savedLead(c, id)).length, 2);
  // The slot opens, the machine refuses: the failure is published and the attempt is spent.
  await pauseAccounts(hub, false);
  hub.failStarts = 'slot start failed';
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  assert.equal(hub.startAttempts, before + 1);
  record = await savedLead(c, id);
  waiting = leadsOf(record).at(-1);
  assert.equal(record.lead_start_error.message, 'slot start failed');
  assert.equal(waiting.live, false); assert.equal(waiting.status, 'failed');
  assert.equal(waiting.recovery_start, undefined); assert.equal(waiting.pending_start, undefined);
  assert.deepEqual(userTexts(waiting), ['queued']);
  assert.equal(waiting.queue.find((m) => m.source === 'user').recovery_attempted, true);
  assert.equal(leadsOf(record).filter((item) => (item.queue || []).length).length, 1);
  await require('../app/quiet.js').checkQuiet(hub);
  const cards = (await savedLead(c, id)).cards.filter(card => card.reason === 'lead_restart' && !card.answered);
  assert.deepEqual(cards.map(card => card.session), [waiting.name]);
  // Neither the retry sweep nor the poll tries the same attempt again.
  await sessions.retryWaiting(hub); await settle(hub); await settle(hub);
  assert.equal(hub.startAttempts, before + 1);
  assert.equal(leadsOf(await savedLead(c, id)).length, 2);
  // Restart still works and clears the error once it really starts.
  hub.failStarts = null;
  assert.equal((await post(c, `/threads/${id}/restart`)).status, 201);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(leadsOf(record).at(-1)), ['queued']);
});

test('recovery: a waiting start that finally succeeds clears the error a failed start published earlier', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { record.lead_start_error = { message: 'earlier failure', at: stamp }; });
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  let record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting');
  assert.equal(record.lead_start_error.message, 'earlier failure');
  // A user send while it waits is queued on the waiting lead (the route's path for any live lead);
  // it neither clears the error nor starts a second lead, and a manual Restart is refused.
  await hub.withThread(id, async () => { const thread = await hub.thread(id); await hub.enqueue(thread, leadsOf(thread).at(-1).name, 'during', 'user', false, { deliver: false }); });
  await assert.rejects(() => hub.restartLead(id), /still live/);
  record = await savedLead(c, id);
  assert.equal(record.lead_start_error.message, 'earlier failure');
  assert.equal(leadsOf(record).length, 2);
  assert.equal(starts(c, id).length, 1);
  // Still no slot: the retry leaves the lead waiting and the error where it was.
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting'); assert.equal(record.lead_start_error.message, 'earlier failure');
  // A slot opens and the start works: now the error is cleared and the intent is gone.
  await pauseAccounts(hub, false);
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  const started = leadsOf(record).at(-1);
  assert.equal(started.live, true); assert.notEqual(started.status, 'waiting');
  assert.equal(started.recovery_start, undefined);
  assert.equal(record.lead_start_error, undefined);
  assert.equal(starts(c, id).length, 2);
  assert.deepEqual(userTexts(started), ['queued', 'during']);
});

test('recovery: a manual restart or a send that only waits for a slot keeps the published error', async (t) => {
  const { c, id, hub } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; record.lead_start_error = { message: 'earlier failure', at: stamp }; });
  await pauseAccounts(hub, true);
  assert.equal((await hub.restartLead(id)).status, 'waiting');
  assert.equal((await savedLead(c, id)).lead_start_error.message, 'earlier failure');
  // The waiting lead ends without starting (stopped by hand); a send then waits for a slot too.
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; delete last.pending_start; });
  await hub.withThread(id, async () => { assert.equal((await projectLead.message(hub, await hub.thread(id), 'sent')).start_error, undefined); });
  const record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'waiting');
  assert.equal(record.lead_start_error.message, 'earlier failure');
  assert.equal(starts(c, id).length, 1);
  // Once a start really works, the next successful restart path clears it.
  await pauseAccounts(hub, false);
  await sessions.retryWaiting(hub);
  assert.equal((await savedLead(c, id)).lead_start_error, undefined);
});

test('recovery: an ordinary waiting start that fails publishes nothing new', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; });
  await pauseAccounts(hub, true);
  await hub.withThread(id, async () => { assert.equal((await projectLead.message(hub, await hub.thread(id), 'plain')).queued, true); });
  let record = await savedLead(c, id);
  const waiting = leadsOf(record).at(-1);
  assert.equal(waiting.status, 'waiting'); assert.equal(waiting.recovery_start, undefined);
  await pauseAccounts(hub, false);
  hub.failStarts = 'ordinary failure';
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  assert.equal(leadsOf(record).at(-1).status, 'failed');
  assert.equal(record.lead_start_error, undefined);
  assert.deepEqual(userTexts(leadsOf(record).at(-1)), ['queued', 'plain']);
  assert.ok(lead.name);
});

test('recovery: an ordinary waiting start survives a transient admission failure and retries its queue', async (t) => {
  const { c, id, hub } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { const last = leadsOf(record).at(-1); last.live = false; last.status = 'stopped'; });
  await pauseAccounts(hub, true);
  await hub.withThread(id, async () => { await projectLead.message(hub, await hub.thread(id), 'plain'); });
  const initial = leadsOf(await savedLead(c, id)).at(-1);
  assert.equal(initial.status, 'waiting'); assert.equal(initial.recovery_start, undefined);
  const pending = structuredClone(initial.pending_start);
  const key = settings.projectKey(await settings.canonicalMachine(hub, 'hub'), project);
  hub.removingProjects = new Set([key]);
  await pauseAccounts(hub, false);
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  let record = await savedLead(c, id);
  let waiting = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before);
  assert.equal(waiting.live, true); assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.pending_start, pending);
  assert.deepEqual(userTexts(waiting), ['queued', 'plain']);
  assert.equal(record.lead_start_error, undefined);
  hub.removingProjects.clear();
  await sessions.retryWaiting(hub);
  record = await savedLead(c, id);
  waiting = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before + 1);
  assert.equal(waiting.name, initial.name); assert.equal(waiting.live, true);
  assert.notEqual(waiting.status, 'waiting');
  assert.deepEqual(userTexts(waiting), ['queued', 'plain']);
});

test('recovery: an automatic waiting start refused at admission ends once and publishes the error', async (t) => {
  const { c, id, hub } = await fixture(t);
  const lead = await leadWithQueue(c, id, ['queued']);
  await pauseAccounts(hub, true);
  kill(c, lead.name);
  await settle(hub);
  const initial = leadsOf(await savedLead(c, id)).at(-1);
  assert.equal(initial.status, 'waiting'); assert.equal(initial.recovery_start, true);
  const key = settings.projectKey(await settings.canonicalMachine(hub, 'hub'), project);
  hub.removingProjects = new Set([key]);
  await pauseAccounts(hub, false);
  const before = hub.startAttempts;
  await sessions.retryWaiting(hub);
  let record = await savedLead(c, id);
  const failed = leadsOf(record).at(-1);
  assert.equal(hub.startAttempts, before);
  assert.equal(failed.live, false); assert.equal(failed.status, 'failed');
  assert.equal(failed.pending_start, undefined); assert.equal(failed.recovery_start, undefined);
  assert.deepEqual(userTexts(failed), ['queued']);
  assert.match(record.lead_start_error.message, /project is being removed/i);
  hub.removingProjects.clear();
  await sessions.retryWaiting(hub); await settle(hub);
  record = await savedLead(c, id);
  assert.equal(hub.startAttempts, before);
  assert.equal(leadsOf(record).length, 2);
});

test('recovery: the thread page data carries the latest published error over an older failed restart', async (t) => {
  const { c, id } = await fixture(t);
  await leadWithQueue(c, id, ['queued']);
  await edit(c, id, (record) => { record.lead_start_error = { message: 'first published', at: stamp }; });
  assert.equal((await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error.message, 'first published');
  await edit(c, id, (record) => { record.lead_start_error = { message: 'second published', at: '2026-01-01T00:00:05.000Z' }; });
  const shown = (await api(c, `/threads/${id}/chat`)).body.thread.lead_start_error;
  assert.equal(shown.message, 'second published');
  assert.equal(shown.at, '2026-01-01T00:00:05.000Z');
});

test('sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices', async (t) => {
  const { c, id, hub } = await fixture(t);
  const balancer = require('../app/balancer.js');
  const settings = require('../app/settings.js');
  const machines = await hub.machines();
  const machineKey = Object.keys(machines)[0];
  await settings.update(hub, s => { s.assistant = 'on'; });
  await edit(c, id, (record) => {
    for (const s of record.sessions) { s.live = false; s.status = 'stopped'; }
    record.cards.push({ id: 'old-pl-need', kind: 'needs', title: 'Old PL need', answered: false });
  });
  t.mock.method(balancer, 'choose', async () => ({
    wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
    signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
  }));
  await hub.restartLead(id);
  const stored = await savedLead(c, id);
  assert.equal(stored.cards.find(x => x.id === 'old-pl-need').retracted_at, undefined);
  const req = stored.sessions.at(-1).sign_in_request;
  assert.ok(req?.card_id);
  const newCard = stored.cards.find(x => x.id === req.card_id);
  assert.equal(newCard.retracted_at, undefined);
  assert.equal(newCard.answered, false);
  assert.equal((stored._assistant_notices || []).length, 0);
});

test('consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 2000);
  target.sessions[0].ready = true;
  await hub.save(target);
  const leadInputPath = path.resolve(__dirname, '../app/lead-input.js');
  const hadPrevious = Object.hasOwn(require.cache, leadInputPath);
  const previous = require.cache[leadInputPath];
  // The polling projection (read by the consultation caller lookup) needs this list.
  const { PRIVATE_THREAD_FIELDS } = require(leadInputPath);
  require.cache[leadInputPath] = {
    id: leadInputPath,
    filename: leadInputPath,
    loaded: true,
    exports: {
      PRIVATE_THREAD_FIELDS,
      canDispatchConsultation: () => ({ ok: true }),
      consultationSubmitRoute: (thread, session, payload) => ({
        path: `/v1/lead-input/${encodeURIComponent(session.name)}/consultation`,
        body: {
          request_id: payload.request_id,
          deadline: payload.deadline,
          text: payload.text,
          machine: thread.machine,
          session: session.name,
        },
        enrolled: true,
      }),
    },
  };
  t.after(() => {
    if (hadPrevious) require.cache[leadInputPath] = previous;
    else delete require.cache[leadInputPath];
  });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'Private enrolled question' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/lead-input/lead-test/consultation')) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const call = machine.calls.find(c => c.path.endsWith('/lead-input/lead-test/consultation'));
  assert.ok(call);
  assert.equal(call.body.session, 'lead-test');
  assert.equal(call.body.machine, 'hub');
  assert.ok(typeof call.body.request_id === 'string' && call.body.request_id.length > 0);
  assert.ok(typeof call.body.deadline === 'number' && call.body.deadline > Date.now() - 5000);
  assert.match(call.body.text, /Private enrolled question/);
  assert.equal(machine.calls.some(c => c.path.endsWith('/lead-test/submit')), false);

  await require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id: call.body.request_id, text: 'Private enrolled answer' }, 'hub');
  assert.deepEqual(await pending, { status: 'answered', answer: 'Private enrolled answer' });
  const stored = await hub.thread(target.id);
  assert.equal((stored.sent || []).length, 0);
});

test('consultation: canDispatchConsultation refusal blocks dispatch without calling machine', async (t) => {
  const { hub, target, machine } = await consultationFixture(t, 2000);
  const leadInputPath = path.resolve(__dirname, '../app/lead-input.js');
  const hadPrevious = Object.hasOwn(require.cache, leadInputPath);
  const previous = require.cache[leadInputPath];
  // The polling projection (read by the consultation caller lookup) needs this list.
  const { PRIVATE_THREAD_FIELDS } = require(leadInputPath);
  require.cache[leadInputPath] = {
    id: leadInputPath,
    filename: leadInputPath,
    loaded: true,
    exports: {
      PRIVATE_THREAD_FIELDS,
      canDispatchConsultation: () => ({ ok: false, reason: 'enrolled receipt owns the pane' }),
      consultationSubmitRoute: () => { throw new Error('should not build route'); },
    },
  };
  t.after(() => {
    if (hadPrevious) require.cache[leadInputPath] = previous;
    else delete require.cache[leadInputPath];
  });
  await assert.rejects(
    require('../app/consultation.js').submit(hub, target, target.sessions[0], { request_id: 'req-1', deadline: Date.now() + 2000 }, { text: 'private' }),
    (err) => err.status === 409 && /enrolled receipt owns the pane/.test(err.message),
  );
  assert.equal(machine.calls.some(c => c.path.includes('/consultation') || c.path.endsWith('/submit')), false);
});

test('settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue', async (t) => {
  const { startMachine } = require('./helpers/app-machine.js');
  const routes = require('../app/routes.js');
  const pl = require('../app/project-lead.js');
  const machine = await startMachine();
  const state = await makeDir('pl-settings-off-');
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const hub = new Hub({ stateDir: state });
  await hub.init();
  t.after(async () => { await hub.close(); await machine.stop(); });

  await settings.update(hub, (value) => { value.project_leads = 'on'; });
  const leadThread = {
    ...emptyThread({ machine: 'hub', project }),
    project_lead: true,
    sessions: [{
      name: 'wc-pl-stop-lead',
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      status: 'ready',
      ready: true,
      turn_ended: true,
      queue: [{ text: 'Queued task after stop', source: 'user', at: new Date().toISOString() }],
    }],
  };
  await hub.save(leadThread);
  machine.sessions.set('wc-pl-stop-lead', { name: 'wc-pl-stop-lead', running: true });
  const historical = {
    ...emptyThread({ machine: 'hub', project: path.join(project, 'historical') }),
    project_lead: true,
    cards: [{ id: 'answered-permission', kind: 'needs', reason: 'permission_prompt', session: 'wc-historical-lead', answered: true }],
    sessions: [{ name: 'wc-historical-lead', role: 'lead', live: false, status: 'stopped', needs_card: 'answered-permission', queue: [] }],
  };
  await hub.save(historical);
  machine.sessions.set('wc-historical-lead', { name: 'wc-historical-lead', running: false });

  machine.stopOk = false;

  async function putSettings(payload) {
    let status = 200;
    let body = null;
    const res = {
      setHeader() {},
      writeHead(code) { status = code; },
      end(text) { body = text ? JSON.parse(text) : null; },
    };
    const req = {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)); },
    };
    await routes.handle(hub, req, res, new URL('http://localhost/wheelchair/api/settings/preferences'), false);
    return { status, body };
  }

  // 1. Actual Settings Off response while stop is pending keeps session live and queue retained.
  const offRes = await putSettings({ project_leads: 'off' });
  assert.equal(offRes.status, 200);
  assert.equal(offRes.body.project_leads, 'off');
  let stored = await hub.thread(leadThread.id);
  assert.equal(stored.stop_pending, true);
  assert.equal(stored.sessions[0].live, true);
  assert.equal(stored.sessions[0].queue.length, 1);
  assert.equal(stored.sessions[0].queue[0].text, 'Queued task after stop');
  const agents = () => require('../app/agents.js').agents(hub);
  const assertStopCheck = async (confirmed) => {
    const view = await agents();
    assert.equal(view.leads.some((item) => item.thread_id === leadThread.id), false);
    assert.deepEqual(view.stop_checks, [{ name: `Project lead for ${path.basename(project)}`, machine: 'hub', confirmed }]);
  };
  await assertStopCheck(false);

  // 2. Confirm stopping before re-enable; eligible queue remains retained.
  machine.stopOk = true;
  pl.machineSeen(hub, 'hub');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    stored = await hub.thread(leadThread.id);
    if (!stored.stop_pending && stored.sessions[0].live === false) break;
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(stored.stop_pending, undefined);
  assert.equal(stored.sessions[0].live, false);
  assert.equal(stored.sessions[0].queue.length, 1);
  assert.equal(stored.sessions[0].queue[0].text, 'Queued task after stop');
  await assertStopCheck(true);
  // A missing row cannot confirm the physical pane loss.
  const stopped = machine.sessions.get('wc-pl-stop-lead');
  machine.sessions.delete('wc-pl-stop-lead');
  await assertStopCheck(false);
  machine.sessions.set('wc-pl-stop-lead', stopped);

  // 3. Re-enable project leads; retained eligible queue stays intact for normal recovery.
  const onRes = await putSettings({ project_leads: 'on' });
  assert.equal(onRes.status, 200);
  assert.equal(onRes.body.project_leads, 'on');
  assert.equal((await agents()).stop_checks, undefined);
  stored = await hub.thread(leadThread.id);
  assert.equal(stored.stop_pending, undefined);
  assert.equal(stored.sessions[0].queue.length, 1);
  assert.equal(stored.sessions[0].queue[0].text, 'Queued task after stop');
  const permissionOnly = {
    ...emptyThread({ machine: 'hub', project: path.join(project, 'permission-only') }),
    project_lead: true,
    cards: [{ id: 'permission-only', kind: 'needs', reason: 'permission_prompt', session: 'wc-permission-only', system: true, answered: false }],
    sessions: [{
      name: 'wc-permission-only', role: 'lead', cli: 'codex', provider: 'gpt', live: true, status: 'ready',
      permission_open: true, needs_open: true, needs_card: 'permission-only', queue: [],
    }],
  };
  await hub.save(permissionOnly);
  machine.sessions.set('wc-permission-only', { name: 'wc-permission-only', running: true });
  assert.equal((await putSettings({ project_leads: 'off' })).status, 200);
  assert.deepEqual((await agents()).stop_checks.find((status) => status.name === 'Project lead for permission-only'),
    { name: 'Project lead for permission-only', machine: 'hub', confirmed: true });
  assert.equal((await hub.thread(permissionOnly.id)).cards.find((card) => card.id === 'permission-only').answered, false);
  assert.equal((await putSettings({ project_leads: 'on' })).status, 200);
  assert.equal((await putSettings({ project_leads: 'off' })).status, 200);
  assert.equal((await agents()).stop_checks.some((status) => status.name === 'Project lead for permission-only'), false);
});

test('project lead attachment admission binds ordered references and survives failed startup and take-back', async (t) => {
  const c = await freshSetup(); t.after(() => freshClose(c)); await seed(c);
  const id = await enableAndCreate(c);
  for (const bad of [['foreign'], ['__proto__'], ['toString'], Array.from({ length: 101 }, () => crypto.randomUUID())]) {
    const rejected = await post(c, `/threads/${id}/messages`, { text: '', attachment_refs: bad });
    assert.equal(rejected.status, 400);
  }
  assert.equal(starts(c, id).length, 0);

  // Isolated registry/cap/display-name validation checks without touching c.state concurrently.
  const unitHub = new Hub({ stateDir: await makeDir('pl-attach-unit-') });
  await unitHub.state.init();
  const attachments = require('../app/project-lead-attachments.js');
  const unitThread = { ...emptyThread({ machine: 'hub', project }), project_lead: true };
  await unitHub.save(unitThread);
  const uOne = await attachments.register(unitHub, unitThread, '/uploads/1-one.txt', 'Project Spec (Final v2).pdf');
  const uTwo = await attachments.register(unitHub, unitThread, '/uploads/2-two.txt', '../dir\\sub/\x00\nNotes\x1b [1].txt');
  const uDot = await attachments.register(unitHub, unitThread, '/uploads/3-file', '../\x00..');
  assert.equal(uOne.name, 'Project Spec (Final v2).pdf');
  assert.equal(uOne.file, '1-one.txt');
  assert.equal(uTwo.name, 'Notes [1].txt');
  assert.equal(uTwo.file, '2-two.txt');
  assert.equal(uDot.name, 'file');
  const requests = [];
  unitHub.client.passThrough = async (machine, route, method, body) => {
    requests.push({ machine, route, method, body });
    return { status: 200, body: { files: body.files.map(file => ({ file, path: `/uploads/${file}` })) } };
  };
  const protoRef = crypto.randomUUID();
  const protoRegistry = Object.assign(Object.create({ [protoRef]: { ref: protoRef, file: '9-proto.txt', name: 'proto.txt', path: '/uploads/9-proto.txt' } }), { [uOne.ref]: uOne, [uTwo.ref]: uTwo });
  const unitRecord = { ...unitThread, _project_lead_uploads: protoRegistry };
  for (const invalid of [[uOne.ref, 'foreign'], [uOne.ref, '__proto__'], [uOne.ref, 'toString'], [protoRef], Array.from({ length: 101 }, () => uOne.ref)]) {
    await assert.rejects(attachments.resolve(unitHub, unitRecord, invalid), { status: 400 });
  }
  assert.equal(requests.length, 0);
  const hundred = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? uTwo.ref : uOne.ref));
  const resolvedHundred = await attachments.resolve(unitHub, unitRecord, hundred);
  assert.equal(resolvedHundred.length, 100);
  assert.equal(requests.length, 1);
  assert.deepEqual(await attachments.resolve(unitHub, unitRecord, [uTwo.ref, uOne.ref, uTwo.ref]), [uTwo, uOne, uTwo]);

  const uploadBase = `${c.server.url}/api/threads/${id}`;
  const uploadHeaders = { 'x-graph-token': c.server.token, origin: new URL(uploadBase).origin, 'content-type': 'application/octet-stream' };
  const upA = await fetch(`${uploadBase}/uploads?name=${encodeURIComponent('one.txt')}`, { method: 'POST', headers: uploadHeaders, body: 'one' });
  assert.equal(upA.status, 201);
  const a = await upA.json();
  const upB = await fetch(`${uploadBase}/uploads?name=${encodeURIComponent('../sub/\x00\ntwo (final).txt')}`, { method: 'POST', headers: uploadHeaders, body: 'two' });
  assert.equal(upB.status, 201);
  const b = await upB.json();
  assert.equal(b.name, 'two (final).txt');
  const ordered = [b, a];

  c.machine.startOk = false;
  await c.server.stop();
  const hub = new Hub({ stateDir: c.state });
  await hub.state.init();
  const result = await hub.withThread(id, async () => require('../app/project-lead.js').message(hub, await hub.thread(id), 'exact\nbody', ordered));
  assert.match(result.start_error, /start refused/);
  const saved = await hub.thread(id);
  const row = saved.sessions.at(-1).queue.find(item => item.id === result.id);
  assert.equal(row.text, 'exact\nbody'); assert.deepEqual(row.attachments, ordered);
  row.submit_id = 'uncertain'; await hub.save(saved);
  await hub.close();

  const restartEnv = { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: c.models, WHEELCHAIR_MODELS_CACHE: c.modelsCache };
  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  assert.equal((await post(c, `/threads/${id}/take-back`, { id: result.id })).status, 409);
  assert.equal((await post(c, `/threads/${id}/take-back`, { id: '__proto__' })).body.disposition, 'missing');

  await c.server.stop();
  const capHub = new Hub({ stateDir: c.state });
  await capHub.state.init();
  const capThread = await capHub.thread(id);
  const capRow = capThread.sessions.at(-1).queue.find(item => item.id === result.id);
  delete capRow.submit_id;
  capThread.taken_back = Array.from({ length: 60 }, (_, i) => ({ id: `old-${i}` }));
  await capHub.save(capThread);
  await capHub.close();

  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  const firstTakeBack = await post(c, `/threads/${id}/take-back`, { id: result.id });
  assert.equal(firstTakeBack.status, 200);
  // Drop/ignore first successful response and verify malformed IDs never 500.
  assert.equal((await post(c, `/threads/${id}/take-back`, { id: '__proto__' })).body.disposition, 'missing');
  assert.equal((await post(c, `/threads/${id}/take-back`, { id: 'toString' })).body.disposition, 'missing');
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: '__proto__', ack: true })).body, { acknowledged: true });

  await c.server.stop();
  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  const expected = { taken_back: true, text: 'exact\nbody', attachments: [b, a].map(({ ref, file, name }) => ({ ref, file, name })) };
  await c.server.stop();
  const guardHub = new Hub({ stateDir: c.state }); await guardHub.state.init();
  await require('../app/settings.js').update(guardHub, value => { value.disconnected_projects = [{ machine: 'hub', path: project }]; });
  await guardHub.close();
  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  assert.equal((await post(c, `/threads/${id}/take-back`, { id: result.id })).status, 409);
  await c.server.stop();
  const reconnectHub = new Hub({ stateDir: c.state }); await reconnectHub.state.init();
  await require('../app/settings.js').update(reconnectHub, value => { value.disconnected_projects = []; });
  await reconnectHub.close();
  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  const replayed = await post(c, `/threads/${id}/take-back`, { id: result.id });
  assert.equal(replayed.status, 200);
  assert.deepEqual(replayed.body, expected);
  const projected = await api(c, `/threads/${id}/chat`);
  assert.doesNotMatch(JSON.stringify(projected.body), /\/fake\/uploads\/|_take_back_recovery|_project_lead_uploads/);
  assert.equal(projected.body.taken_back.length, 50);
  const listed = await api(c, '/threads');
  assert.doesNotMatch(JSON.stringify(listed.body), /\/fake\/uploads\/|_take_back_recovery|_project_lead_uploads/);
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: result.id, ack: true })).body, { acknowledged: true });
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: result.id, ack: true })).body, { acknowledged: true });
  const settled = await post(c, `/threads/${id}/take-back`, { id: result.id });
  assert.equal(settled.status, 200);
  assert.equal(settled.body.disposition, 'already_taken_back');
  assert.equal(Object.hasOwn(settled.body, 'text'), false);
  assert.equal(Object.hasOwn(settled.body, 'attachments'), false);
  await c.server.stop();
  const evictHub = new Hub({ stateDir: c.state }); await evictHub.state.init();
  const evicted = await evictHub.thread(id); evicted.taken_back = Array.from({ length: 50 }, (_, i) => ({ id: `new-${i}` }));
  await evictHub.save(evicted); await evictHub.close();
  c.server = await startServer({ cacheRoot: c.server.root, stateDir: c.state, env: restartEnv });
  assert.deepEqual((await post(c, `/threads/${id}/take-back`, { id: result.id })).body, { disposition: 'missing' });
});

test('project lead attachment admission, safe display names and take-back recovery survive HTTP hub restart with real machine', { timeout: 60000 }, async (t) => {
  const context = await setupRealMachine();
  let restartedServer = null;
  t.after(async () => {
    try { await restartedServer?.stop(); } finally { await context.close(); }
  });
  await thread(context, { project: context.project, cli: 'claude' });
  assert.equal((await preferences(context, { project_leads: 'on' })).status, 200);
  const made = await create(context, 'hub', context.project);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const id = made.body.thread;

  const base = `${context.server.url}/api/threads/${id}`;
  const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
  const upA = await fetch(`${base}/uploads?name=${encodeURIComponent('one.txt')}`, { method: 'POST', headers, body: 'first bytes' });
  assert.equal(upA.status, 201);
  const a = await upA.json();
  const upB = await fetch(`${base}/uploads?name=${encodeURIComponent('C:\\Users\\collin\\sub/\x00\nMy Report (2).txt')}`, { method: 'POST', headers, body: 'second bytes' });
  assert.equal(upB.status, 201);
  const b = await upB.json();
  assert.equal(b.name, 'My Report (2).txt');
  assert.equal(b.file, path.basename(b.path));
  assert.match(b.file, /^2-.*My-Report--2-\.txt$/);

  for (const bad of [['__proto__'], ['toString'], [crypto.randomUUID()], Array.from({ length: 101 }, () => a.ref)]) {
    assert.equal((await post(context, `/threads/${id}/messages`, { text: '', attachment_refs: bad })).status, 400);
  }

  // Start the lead with an initial message so the next attachment-bearing message stays queued.
  const first = await post(context, `/threads/${id}/messages`, { text: 'warm up' });
  assert.equal(first.status, 202, JSON.stringify(first.body));

  const queued = await post(context, `/threads/${id}/messages`, { text: '[wc:project-lead] exact\nbody', attachment_refs: [b.ref, a.ref, b.ref] });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  const msgId = queued.body.id;
  assert.ok(msgId);

  const firstTakeBack = await post(context, `/threads/${id}/take-back`, { id: msgId });
  assert.equal(firstTakeBack.status, 200);
  // Intentionally ignore the first successful take-back response to simulate a dropped HTTP reply.

  assert.equal((await post(context, `/threads/${id}/take-back`, { id: '__proto__' })).body.disposition, 'missing');
  assert.equal((await post(context, `/threads/${id}/take-back`, { id: 'constructor' })).body.disposition, 'missing');

  const cacheRoot = context.server.root;
  const restartEnv = { WHEELCHAIR_MODELS: path.join(context.root, 'models'), WHEELCHAIR_MODELS_CACHE: path.join(context.root, 'models-cache.json') };
  await context.server.stop();
  restartedServer = await startServer({ cacheRoot, stateDir: context.state, env: restartEnv });
  context.server = restartedServer;

  const expected = {
    taken_back: true,
    text: '[wc:project-lead] exact\nbody',
    attachments: [b, a, b].map(({ ref, file, name }) => ({ ref, file, name })),
  };
  const replay = await post(context, `/threads/${id}/take-back`, { id: msgId });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, expected);

  const uploadRootPattern = new RegExp(path.join(context.machineState, 'uploads').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const chat = await api(context, `/threads/${id}/chat`);
  assert.equal(chat.status, 200);
  assert.doesNotMatch(JSON.stringify(chat.body), uploadRootPattern);
  assert.doesNotMatch(JSON.stringify(chat.body), /_take_back_recovery|_project_lead_uploads/);
  const listed = await api(context, '/threads');
  assert.equal(listed.status, 200);
  assert.doesNotMatch(JSON.stringify(listed.body), uploadRootPattern);
  assert.doesNotMatch(JSON.stringify(listed.body), /_take_back_recovery|_project_lead_uploads/);

  const ack1 = await post(context, `/threads/${id}/take-back`, { id: msgId, ack: true });
  assert.equal(ack1.status, 200); assert.deepEqual(ack1.body, { acknowledged: true });
  const ack2 = await post(context, `/threads/${id}/take-back`, { id: msgId, ack: true });
  assert.equal(ack2.status, 200); assert.deepEqual(ack2.body, { acknowledged: true });

  const afterAck = await post(context, `/threads/${id}/take-back`, { id: msgId });
  assert.equal(afterAck.status, 200);
  assert.equal(afterAck.body.disposition, 'already_taken_back');
  assert.equal(Object.hasOwn(afterAck.body, 'text'), false);
  assert.equal(Object.hasOwn(afterAck.body, 'attachments'), false);

  const resent = await post(context, `/threads/${id}/messages`, { text: '[wc:project-lead] exact\nbody', attachment_refs: replay.body.attachments.slice(0, 2).map(item => item.ref) });
  assert.equal(resent.status, 202, JSON.stringify(resent.body));
});

test('project lead delivers ordered attachment trailers initially and after restart without prompt replay', { timeout: 60000 }, async (t) => {
  const c = await setupRealMachine();
  t.after(() => c.close());
  await thread(c, { project: c.project, cli: 'claude' });
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  const made = await create(c, 'hub', c.project);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const id = made.body.thread;

  const base = `${c.server.url}/api/threads/${id}`;
  const headers = { 'x-graph-token': c.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
  const upA = await fetch(`${base}/uploads?name=${encodeURIComponent('alpha.txt')}`, { method: 'POST', headers, body: 'alpha' });
  const a = await upA.json();
  const upB = await fetch(`${base}/uploads?name=${encodeURIComponent('beta.txt')}`, { method: 'POST', headers, body: 'beta' });
  const b = await upB.json();

  const initialBody = 'literal\n\n[attached: /fake/path.txt]';
  const sent1 = await post(c, `/threads/${id}/messages`, { text: initialBody, attachment_refs: [b.ref, a.ref] });
  assert.equal(sent1.status, 202, JSON.stringify(sent1.body));

  let stored = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${id}.json`), 'utf8'));
  const firstLead = stored.sessions.find(s => s.role === 'lead');
  assert.ok(firstLead);
  assert.equal(await fs.readFile(b.path, 'utf8'), 'beta');
  assert.equal(await fs.readFile(a.path, 'utf8'), 'alpha');

  // Queue a file-only message while the first lead is busy, then verify public queue/polling projection.
  await edit(c, id, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.ready = false;
    lead.turn_ended = false;
  });
  const sent2 = await post(c, `/threads/${id}/messages`, { text: '', attachment_refs: [a.ref] });
  assert.equal(sent2.status, 202, JSON.stringify(sent2.body));

  const hub = new Hub({ stateDir: c.state });
  await hub.state.init();
  const pollingSnap = await hub.state.pollingThread(id);
  const queuedPublic = pollingSnap.sessions.find(s => s.role === 'lead').queue.find(q => q.id === sent2.body.id);
  assert.deepEqual(queuedPublic.attachments, [{ file: a.file, name: 'alpha.txt' }]);
  assert.equal(Object.hasOwn(pollingSnap, '_project_lead_uploads'), false);
  assert.equal(Object.hasOwn(pollingSnap, '_take_back_recovery'), false);

  // Also verify dispatch payload builder and restart queue preservation without prompt replay.
  const { deliveryText } = require('../app/project-lead-attachments.js');
  assert.equal(deliveryText(initialBody, [b, a]), `${initialBody}\n\n[attached: ${b.path}]\n[attached: ${a.path}]`);
  assert.equal(deliveryText('', [a]), `[attached: ${a.path}]`);

  await edit(c, id, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.live = false;
    lead.status = 'ended';
    lead.ended_at = new Date().toISOString();
  });
  const { buildRestartContext } = require('../app/threads.js');
  stored = await hub.thread(id);
  const restartPrompt = buildRestartContext(stored, null, stored.sessions.find(s => s.role === 'lead').queue);
  assert.doesNotMatch(restartPrompt, /\[attached:/);
  assert.doesNotMatch(restartPrompt, new RegExp(a.ref));
  assert.doesNotMatch(restartPrompt, /alpha/);

  // Verify both full and compact chat render literal text + [{file, name}] and keep file-only rows visible.
  await edit(c, id, (rec) => {
    rec.sent = [
      { to: firstLead.name, text: `${initialBody}\n\n[attached: ${b.path}]\n[attached: ${a.path}]`, raw_text: initialBody, attachments: [b, a], source: 'user', submit_id: 's1', queue_id: sent1.body.id, at: '2026-01-01T00:00:01.000Z' },
      { to: firstLead.name, text: `[attached: ${a.path}]`, raw_text: '', attachments: [a], source: 'user', submit_id: 's2', queue_id: sent2.body.id, at: '2026-01-01T00:00:02.000Z' },
    ];
  });
  const fullChat = await api(c, `/threads/${id}/chat`);
  assert.equal(fullChat.status, 200);
  const compactChat = await api(c, `/threads/${id}/chat?compact=1`);
  assert.equal(compactChat.status, 200);
  for (const rows of [
    fullChat.body.items.filter(i => i.type === 'human'),
    compactChat.body.page.rows.map(r => r.item).filter(i => i?.type === 'human'),
  ]) {
    assert.equal(rows.length, 2);
    assert.equal(rows[0].text, initialBody);
    assert.deepEqual(rows[0].attachments, [{ file: b.file, name: 'beta.txt' }, { file: a.file, name: 'alpha.txt' }]);
    assert.equal(rows[1].text, '');
    assert.deepEqual(rows[1].attachments, [{ file: a.file, name: 'alpha.txt' }]);
  }
  assert.doesNotMatch(JSON.stringify(fullChat.body), new RegExp(`${a.ref}|${b.ref}`));
  assert.doesNotMatch(JSON.stringify(compactChat.body), new RegExp(`${a.ref}|${b.ref}`));
});

test('spilled structured sent items, handoff attribution, exact reconciliation, and legacy rows render once in full and compact chat', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const ordinary = await seed(c, {
    title: 'Ordinary',
    sessions: [{ name: 'wc-ord-lead', role: 'lead', cli: 'claude', live: true, ready: true, created_at: '2026-01-01T00:00:00.000Z', queue: [] }],
  });
  const plId = await enableAndCreate(c);

  // Test lead-input settleAcceptedEntry + lead-recovery markSubmittedSent + spill on project-lead thread.
  await post(c, `/threads/${plId}/messages`, { text: 'init' });
  const hub = new Hub({ stateDir: c.state });
  await hub.state.init();
  const plLead = (await hub.thread(plId)).sessions.find(s => s.role === 'lead');
  const filler = Array.from({ length: 500 }, (_, i) => ({
    to: plLead.name,
    text: `filler-${i}`,
    source: 'user',
    submit_id: `sub-filler-${i}`,
    at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
  }));
  const plSubmitId = 'sub-pl-spilled';
  const plEntry = {
    id: 'q-pl-spilled',
    text: 'spilled literal\n\n[attached: /fake/ignore.txt]',
    attachments: [{ ref: crypto.randomUUID(), file: '1-real.txt', name: 'real.txt', path: '/tmp/uploads/1-real.txt' }],
    source: 'user',
    submit_id: plSubmitId,
    at: '2026-01-02T00:00:00.000Z',
  };
  await hub.withThread(plId, async () => {
    const rec = await hub.thread(plId);
    rec.sent = filler;
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.queue = [plEntry];
    await require('../app/lead-input.js').settleAcceptedEntry(hub, rec, lead, plEntry, {
      submitted: 'spilled literal\n\n[attached: /fake/ignore.txt]\n\n[attached: /tmp/uploads/1-real.txt]',
      transcriptRecord: { uuid: 'uuid-pl-1' },
      at: plEntry.at,
    });
    await hub.save(rec);
  });

  // Seed transcript with matching uuid AND an unmatched legacy project-lead human turn.
  const transcriptPath = path.join(c.state, 'pl-transcript.jsonl');
  await fs.writeFile(transcriptPath, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-pl-1', timestamp: plEntry.at, message: { content: 'spilled literal\n\n[attached: /fake/ignore.txt]\n\n[attached: /tmp/uploads/1-real.txt]' } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-pl-legacy', timestamp: '2026-01-01T12:00:00.000Z', message: { content: 'legacy\n\n[attached: /tmp/legacy.txt]' } }),
  ].join('\n') + '\n');
  await edit(c, plId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.cli = 'claude';
    lead.transcript_path = transcriptPath;
  });

  const plFull = await api(c, `/threads/${plId}/chat`);
  const plCompact = await api(c, `/threads/${plId}/chat?compact=1`);
  const plSearch = await api(c, `/threads/${plId}/chat?compact=1&search=legacy.txt`);
  assert.equal(plFull.status, 200);
  assert.equal(plCompact.status, 200);
  assert.equal(plSearch.status, 200);
  const plSpilledRows = plFull.body.items.filter(i => i.submit_id === plSubmitId);
  assert.equal(plSpilledRows.length, 1);
  assert.equal(plSpilledRows[0].text, 'spilled literal\n\n[attached: /fake/ignore.txt]');
  assert.deepEqual(plSpilledRows[0].attachments, [{ file: '1-real.txt', name: 'real.txt' }]);
  const legacyRow = plFull.body.items.find(i => i.text === 'legacy\n\n[attached: /tmp/legacy.txt]');
  assert.deepEqual(legacyRow.attachments, []);
  assert.equal(plSearch.body.hits.length, 1);
  assert.equal(plSearch.body.hits[0].author, 'You');

  // Test ordinary-target file handoff via markSubmittedSent + spill + exact reconciliation + ordinary unrelated human parser preservation.
  const handoffSubmitId = 'sub-handoff-1';
  const handoffEntry = {
    id: 'q-handoff-1',
    text: '[wc:project-lead] handoff\n\n[attached: /fake/lit.txt]',
    raw_text: 'handoff\n\n[attached: /fake/lit.txt]',
    attribution: 'project-lead',
    handoff_operation_id: 'op-secret-123',
    attachments: [{ file: '2-handoff.pdf', name: 'handoff.pdf', path: '/tmp/target/2-handoff.pdf' }],
    source: 'user',
    submit_id: handoffSubmitId,
    _lead_input: { text: '[wc:project-lead] handoff\n\n[attached: /fake/lit.txt]\n\n[attached: /tmp/target/2-handoff.pdf]' },
    at: '2026-01-02T01:00:00.000Z',
  };
  await hub.withThread(ordinary.id, async () => {
    const rec = await hub.thread(ordinary.id);
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.queue = [handoffEntry];
    const origCall = hub.call.bind(hub);
    hub.call = async () => ({ state: 'running', transcript_record: { uuid: 'uuid-handoff-1' } });
    try {
      await require('../app/lead-recovery.js').reconcileLegacySubmit(hub, rec, lead, handoffEntry);
    } finally {
      hub.call = origCall;
    }
    await hub.save(rec);
  });

  const ordTranscriptPath = path.join(c.state, 'ord-transcript.jsonl');
  await fs.writeFile(ordTranscriptPath, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-handoff-1', timestamp: handoffEntry.at, message: { content: handoffEntry._lead_input.text } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-ordinary-1', timestamp: '2026-01-02T02:00:00.000Z', message: { content: 'ordinary msg\n\n[attached: /tmp/ord/1-note.txt]' } }),
  ].join('\n') + '\n');
  await edit(c, ordinary.id, (rec) => {
    rec.sessions.find(s => s.role === 'lead').transcript_path = ordTranscriptPath;
  });

  const ordFull = await api(c, `/threads/${ordinary.id}/chat`);
  const ordCompact = await api(c, `/threads/${ordinary.id}/chat?compact=1`);
  const ordSearch = await api(c, `/threads/${ordinary.id}/chat?compact=1&search=lit.txt`);
  assert.equal(ordFull.status, 200);
  assert.equal(ordCompact.status, 200);
  assert.equal(ordSearch.status, 200);

  const handoffRows = ordFull.body.items.filter(i => i.submit_id === handoffSubmitId);
  assert.equal(handoffRows.length, 1);
  assert.equal(handoffRows[0].text, 'handoff\n\n[attached: /fake/lit.txt]');
  assert.equal(handoffRows[0].by, 'project-lead');
  assert.deepEqual(handoffRows[0].attachments, [{ file: '2-handoff.pdf', name: 'handoff.pdf' }]);
  assert.doesNotMatch(JSON.stringify(ordFull.body), /op-secret-123|\/tmp\/target\/2-handoff\.pdf/);
  assert.doesNotMatch(JSON.stringify(ordCompact.body), /op-secret-123|\/tmp\/target\/2-handoff\.pdf/);

  // Ordinary unrelated human row preserves original parser behavior (no attachments property added).
  const unrelatedRow = ordFull.body.items.find(i => i.text === 'ordinary msg\n\n[attached: /tmp/ord/1-note.txt]');
  assert.ok(unrelatedRow);
  assert.equal(Object.hasOwn(unrelatedRow, 'attachments'), false);

  assert.equal(ordSearch.body.hits.length, 1);
  assert.equal(ordSearch.body.hits[0].author, 'Project lead');
});

test('POST /api/machine/project-lead passes authenticatedMachine to project-lead-actions.dispatch and requires the caller machine', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  await seed(c);
  const id = await enableAndCreate(c);
  await post(c, `/threads/${id}/messages`, { text: 'warm up' });
  const hub = new Hub({ stateDir: c.state });
  t.after(() => hub.close());
  await hub.state.init();
  const leadName = (await hub.thread(id)).sessions.find(s => s.role === 'lead').name;

  // Verify routes.js passes authenticatedMachine as 3rd argument to project-lead-actions.dispatch.
  const routes = require('../app/routes.js');
  const actionsModule = require('../app/project-lead-actions.js');
  const origDispatch = actionsModule.dispatch;
  const seen = [];
  actionsModule.dispatch = async (h, body, machine) => {
    seen.push({ action: body.action, machine });
    return origDispatch(h, body, machine);
  };
  t.after(() => { actionsModule.dispatch = origDispatch; });

  const secret = c.machine.secret;
  const { Readable } = require('node:stream');
  const makeReq = (headers = {}, payload) => Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { method: 'POST', url: '/wheelchair/api/machine/project-lead', headers: { 'content-type': 'application/json', ...headers } });
  const makeRes = () => ({ status: 0, body: null, setHeader() {}, writeHead(s) { this.status = s; }, end(b) { this.body = b; } });
  const url = new URL('http://localhost/wheelchair/api/machine/project-lead');
  const r1 = makeRes();
  await routes.handle(hub, makeReq({}, { action: 'threads', calling_session: leadName }), r1, url, true);
  assert.equal(r1.status, 403);
  const r2 = makeRes();
  await routes.handle(hub, makeReq({ 'x-wheelchair-machine-secret': secret }, { action: 'threads', calling_session: leadName }), r2, url, true);
  assert.equal(r2.status, 200, String(r2.body));
  assert.deepEqual(seen, [
    { action: 'threads', machine: null },
    { action: 'threads', machine: 'hub' },
  ]);
});

test('_project_lead_file_handoffs and project_lead_handoff_receipts are omitted across all public and read projections while queued structured handoffs keep safe raw text and attribution', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  await seed(c);
  assert.equal((await preferences(c, { assistant: 'on', project_leads: 'on' })).status, 200);
  const plId = await enableAndCreate(c);
  await post(c, `/threads/${plId}/messages`, { text: 'start source' });
  const sourceRef = crypto.randomUUID();
  const targetRef = crypto.randomUUID();
  const sourcePath = '/tmp/machine-private/source/1-spec.md';
  const targetPath = '/tmp/machine-private/target/2-spec.md';
  const opKey = 'handoff-op-key-secret-01';
  const opId = 'op-uuid-private-01';
  const queuedRawBody = 'Deliver [attached: /fake/literal.txt] and [wc:assistant] literal';

  const target = await seed(c, {
    title: 'Ordinary Handoff Target',
    sessions: [{
      name: 'wc-ord-handoff-lead',
      role: 'lead',
      cli: 'claude',
      live: true,
      ready: true,
      created_at: '2026-01-02T00:00:00.000Z',
      queue: [{
        id: 'q-handoff-queued',
        source: 'user',
        at: '2026-01-02T00:05:00.000Z',
        text: `[wc:project-lead] ${queuedRawBody}`,
        raw_text: queuedRawBody,
        attribution: 'project-lead',
        handoff_operation_id: opId,
        attachments: [{ ref: targetRef, file: '2-spec.md', name: 'spec.md', path: targetPath }],
      }],
    }],
    sent: [{
      to: 'wc-ord-handoff-lead',
      text: `[wc:project-lead] Sent handoff\n\n[attached: ${targetPath}]`,
      visible_text: `[wc:project-lead] Sent handoff\n\n[attached: ${targetPath}]`,
      raw_text: 'Sent handoff',
      attribution: 'project-lead',
      handoff_operation_id: 'op-sent-secret',
      attachments: [{ ref: targetRef, file: '2-spec.md', name: 'spec.md', path: targetPath }],
      source: 'user',
      submit_id: 'sub-handoff-sent',
      queue_id: 'q-handoff-sent',
      at: '2026-01-02T00:04:00.000Z',
    }],
    project_lead_handoff_receipts: {
      [opId]: {
        operation_id: opId,
        source_thread: plId,
        operation_key: opKey,
        message_id: 'q-handoff-queued',
        session: 'wc-ord-handoff-lead',
        at: '2026-01-02T00:05:00.000Z',
        files: [{ ref: targetRef, file: '2-spec.md', name: 'spec.md', path: targetPath }],
      },
    },
  });
  await edit(c, target.id, (rec) => {
    rec.queues = { 'wc-ord-handoff-lead': rec.sessions[0].queue };
  });

  await edit(c, plId, (rec) => {
    rec.project_lead_handoffs = [{
      operation_key: opKey,
      operation_id: opId,
      thread: target.id,
      text: queuedRawBody,
      attachment_refs: [sourceRef],
      resolved_files: [{ ref: sourceRef, file: '1-spec.md', name: 'spec.md', path: sourcePath }],
      created_at: '2026-01-02T00:05:00.000Z',
      status: 'accepted',
      receipt: {
        queued: true,
        operation_key: opKey,
        operation_id: opId,
        message_id: 'q-handoff-queued',
        at: '2026-01-02T00:05:00.000Z',
        files: [{ ref: targetRef, file: '2-spec.md', name: 'spec.md', path: targetPath }],
      },
    }];
  });

  const asst = await seed(c, {
    assistant: true,
    project: null,
    sessions: [{ name: 'wc-asst-lead', role: 'lead', cli: 'claude', live: true, ready: true, created_at: '2026-01-01T00:00:00.000Z', queue: [] }],
  });
  const stub = await seed(c, {
    stub: true,
    context: 'Stub task',
    uploaded_files: ['/tmp/stub-upload/1-note.txt'],
    sessions: [],
  });

  const secretPattern = new RegExp([
    '_project_lead_file_handoffs',
    'project_lead_handoffs',
    'project_lead_handoff_receipts',
    opKey,
    opId,
    'op-sent-secret',
    sourceRef,
    targetRef,
    sourcePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    targetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  ].join('|'));

  const hub = new Hub({ stateDir: c.state });
  await hub.state.init();
  const { projectThread } = require('../app/polling.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  const { publicEntries } = require('../app/follow-through-publication.js');
  const { publicQueues, publicSession } = require('../app/sessions.js');

  for (const id of [plId, target.id]) {
    const rawSnap = await hub.threadSnapshot(id);
    if (id === plId) {
      assert.equal(rawSnap._project_lead_file_handoffs[0].operation_key, opKey);
      assert.equal(Object.hasOwn(rawSnap, 'project_lead_handoffs'), false);
    }
    const polled = await hub.state.pollingThread(id);
    const projected = projectThread(rawSnap);
    for (const view of [polled, projected]) {
      assert.equal(Object.hasOwn(view, '_project_lead_file_handoffs'), false);
      assert.equal(Object.hasOwn(view, 'project_lead_handoff_receipts'), false);
      assert.doesNotMatch(JSON.stringify(view), secretPattern);
    }

    const serialized = serializeChatJson(rawSnap);
    assert.doesNotMatch(serialized, secretPattern);

    const chatRes = await api(c, `/threads/${id}/chat`);
    assert.equal(chatRes.status, 200);
    assert.doesNotMatch(JSON.stringify(chatRes.body), secretPattern);

    const compactRes = await api(c, `/threads/${id}/chat?compact=1`);
    assert.equal(compactRes.status, 200);
    assert.doesNotMatch(JSON.stringify(compactRes.body), secretPattern);
  }

  // Browser list (lean and full) omit private handoff journals and format queued/sent structured rows safely.
  const leanList = await api(c, '/threads?view=list');
  const fullList = await api(c, '/threads');
  assert.equal(leanList.status, 200);
  assert.equal(fullList.status, 200);
  assert.doesNotMatch(JSON.stringify(leanList.body), secretPattern);
  assert.doesNotMatch(JSON.stringify(fullList.body), secretPattern);

  const fullTarget = fullList.body.threads.find(item => item.id === target.id);
  assert.ok(fullTarget);
  assert.deepEqual(fullTarget.queues['wc-ord-handoff-lead'][0].attachments, [{ file: '2-spec.md', name: 'spec.md' }]);
  assert.equal(fullTarget.queues['wc-ord-handoff-lead'][0].text, queuedRawBody);
  assert.equal(fullTarget.queues['wc-ord-handoff-lead'][0].by, 'project-lead');
  assert.equal(Object.hasOwn(fullTarget.queues['wc-ord-handoff-lead'][0], 'raw_text'), false);
  assert.equal(Object.hasOwn(fullTarget.queues['wc-ord-handoff-lead'][0], 'attribution'), false);
  assert.equal(Object.hasOwn(fullTarget.queues['wc-ord-handoff-lead'][0], 'handoff_operation_id'), false);
  assert.equal(fullTarget.sent[0].text, 'Sent handoff');
  assert.equal(fullTarget.sent[0].by, 'project-lead');
  assert.deepEqual(fullTarget.sent[0].attachments, [{ file: '2-spec.md', name: 'spec.md' }]);

  // Check queued handoff projection across polling, chat, publicQueueEntry, and publicEntries.
  const rawTarget = await hub.threadSnapshot(target.id);
  const rawQueued = rawTarget.sessions[0].queue[0];
  for (const queuedView of [
    publicQueues({ 'wc-ord-handoff-lead': [rawQueued] })['wc-ord-handoff-lead'][0],
    publicSession({ name: 'wc-ord-handoff-lead', role: 'lead', live: true, queue: [rawQueued] }).queue[0],
    publicEntries([rawQueued], rawTarget)[0],
    projectThread(rawTarget).sessions[0].queue[0],
    (await api(c, `/threads/${target.id}/chat`)).body.thread.queues['wc-ord-handoff-lead'][0],
  ]) {
    assert.equal(queuedView.text, queuedRawBody);
    assert.equal(queuedView.by, 'project-lead');
    assert.deepEqual(queuedView.attachments, [{ file: '2-spec.md', name: 'spec.md' }]);
    assert.equal(Object.hasOwn(queuedView, 'raw_text'), false);
    assert.equal(Object.hasOwn(queuedView, 'attribution'), false);
    assert.equal(Object.hasOwn(queuedView, 'handoff_operation_id'), false);
    assert.doesNotMatch(JSON.stringify(queuedView), secretPattern);
  }

  // Search compact also omits private handoff fields and attributes project-lead handoff hit.
  const searchRes = await api(c, `/threads/${target.id}/chat?compact=1&search=handoff`);
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.hits.length, 1);
  assert.equal(searchRes.body.hits[0].author, 'Project lead');
  assert.doesNotMatch(JSON.stringify(searchRes.body), secretPattern);

  // Project-lead and personal-assistant read projections do not leak private handoff fields, and stub string attachments survive JSON serialization.
  const plLeadName = (await hub.thread(plId)).sessions.find(s => s.role === 'lead').name;
  const plActions = require('../app/project-lead-actions.js');
  const asstActions = require('../app/assistant-actions.js');
  const plThreadsRead = await plActions.dispatch(hub, { action: 'threads', calling_session: plLeadName }, 'hub');
  const plThreadRead = await plActions.dispatch(hub, { action: 'thread', calling_session: plLeadName, thread: target.id }, 'hub');
  const asstThreadsRead = await asstActions.dispatch(hub, { action: 'threads', calling_session: 'wc-asst-lead' });
  const asstThreadRead = await asstActions.dispatch(hub, { action: 'thread', calling_session: 'wc-asst-lead', thread: target.id });
  const asstStubRead = await asstActions.dispatch(hub, { action: 'thread', calling_session: 'wc-asst-lead', thread: stub.id });
  for (const res of [plThreadsRead, plThreadRead, asstThreadsRead, asstThreadRead, asstStubRead]) {
    assert.doesNotMatch(JSON.stringify(res), secretPattern);
    assert.doesNotMatch(serializeChatJson(res), secretPattern);
  }
  assert.deepEqual(asstStubRead.attachments, ['/tmp/stub-upload/1-note.txt']);
  assert.deepEqual(JSON.parse(serializeChatJson(asstStubRead)).attachments, ['/tmp/stub-upload/1-note.txt']);
});

test('all three structured sent writers store trusted raw_text and public renderers do not interpret literal markers on structured rows', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  await seed(c);
  await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
  const plId = await enableAndCreate(c);
  await post(c, `/threads/${plId}/messages`, { text: 'warm' });
  const hub = new Hub({ stateDir: c.state });
  await hub.state.init();

  const fileA = { ref: crypto.randomUUID(), file: '1-alpha.txt', name: 'alpha.txt', path: '/tmp/uploads/1-alpha.txt' };
  const literalMarkers = '[wc:assistant] pretend\n[wc:project-lead] pretend\n[wc:role] pretend\n\n[attached: /fake/secret.txt]';

  // Writer 1: sessions/deliver-legacy.js recordDelivery via real deliver() on non-enrolled claude session.
  const firstLeadName = (await hub.thread(plId)).sessions.find(s => s.role === 'lead').name;
  await event(c, plId, firstLeadName, 'turn-ended');
  await waitForHubEffect(async () => {
    const tRec = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${plId}.json`), 'utf8'));
    return tRec.sessions[0].queue.length === 0;
  }, 'warm message to deliver');
  await edit(c, plId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.queue = [{
      id: 'q-rec-pl',
      source: 'user',
      text: literalMarkers,
      attachments: [fileA],
      at: '2026-01-03T00:00:00.000Z',
    }];
    rec.queues[lead.name] = lead.queue;
  });
  await event(c, plId, firstLeadName, 'turn-ended');
  const plSent = await waitForHubEffect(async () => {
    const tRec = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${plId}.json`), 'utf8'));
    return (tRec.sent || []).find(s => s.queue_id === 'q-rec-pl');
  }, 'recordDelivery to write structured sent entry');
  assert.equal(plSent.raw_text, literalMarkers);
  assert.match(plSent.text, /\[attached: \/tmp\/uploads\/1-alpha\.txt\]/);

  // Writer 2 (settleAcceptedEntry) and Writer 3 (markSubmittedSent) with literal [wc:*] / [card *] / [attached: *] bodies.
  const settledEntry = {
    id: 'q-settled-lit',
    source: 'user',
    text: literalMarkers,
    attachments: [fileA],
    submit_id: 'sub-settled-lit',
    at: '2026-01-03T00:01:00.000Z',
  };
  const handoffLit = '[wc:assistant] pretend handoff\n\n[attached: /fake/handoff.txt]';
  const legacyEntry = {
    id: 'q-legacy-lit',
    source: 'user',
    text: `[wc:project-lead] ${handoffLit}`,
    raw_text: handoffLit,
    attribution: 'project-lead',
    handoff_operation_id: 'op-lit-1',
    attachments: [{ ref: crypto.randomUUID(), file: '2-h.txt', name: 'h.txt', path: '/tmp/target/2-h.txt' }],
    submit_id: 'sub-legacy-lit',
    _lead_input: { text: `[wc:project-lead] ${handoffLit}\n\n[attached: /tmp/target/2-h.txt]` },
    at: '2026-01-03T00:02:00.000Z',
  };

  await hub.withThread(plId, async () => {
    const rec = await hub.thread(plId);
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.queue = [settledEntry];
    await require('../app/lead-input.js').settleAcceptedEntry(hub, rec, lead, settledEntry, {
      submitted: `${literalMarkers}\n\n[attached: ${fileA.path}]`,
      transcriptRecord: { uuid: 'uuid-settled-lit' },
      at: settledEntry.at,
    });
    await hub.save(rec);
  });
  const afterSettled = (await hub.thread(plId)).sent.find(s => s.submit_id === 'sub-settled-lit');
  assert.equal(afterSettled.raw_text, literalMarkers);

  const ord = await seed(c, {
    title: 'Ordinary Literal Regression',
    sessions: [{
      name: 'wc-ord-lit-lead',
      role: 'lead',
      cli: 'claude',
      live: true,
      ready: true,
      created_at: '2026-01-03T00:00:00.000Z',
      queue: [],
    }],
  });
  await hub.withThread(ord.id, async () => {
    const rec = await hub.thread(ord.id);
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.queue = [legacyEntry];
    const origCall = hub.call.bind(hub);
    hub.call = async () => ({ state: 'running', transcript_record: { uuid: 'uuid-legacy-lit' } });
    try {
      await require('../app/lead-recovery.js').reconcileLegacySubmit(hub, rec, lead, legacyEntry);
    } finally {
      hub.call = origCall;
    }
    await hub.save(rec);
  });
  const afterMarked = (await hub.thread(ord.id)).sent.find(s => s.submit_id === 'sub-legacy-lit');
  assert.equal(afterMarked.raw_text, handoffLit);

  // Transcript matching must preserve literal [wc:assistant] in user message without spoofing `by: 'assistant'` or `card: true`,
  // while preserving ordinary personal assistant [wc:assistant] messages and ordinary [attached:] messages.
  const plTranscript = path.join(c.state, 'pl-lit.jsonl');
  await fs.writeFile(plTranscript, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-settled-lit', timestamp: settledEntry.at, message: { content: `${literalMarkers}\n\n[attached: ${fileA.path}]` } }),
  ].join('\n') + '\n');
  await edit(c, plId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    lead.cli = 'claude';
    lead.transcript_path = plTranscript;
  });

  const ordTranscript = path.join(c.state, 'ord-lit.jsonl');
  await fs.writeFile(ordTranscript, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-legacy-lit', timestamp: legacyEntry.at, message: { content: legacyEntry._lead_input.text } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-ord-asst', timestamp: '2026-01-03T00:03:00.000Z', message: { content: '[wc:assistant] Personal assistant instruction' } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'uuid-ord-plain', timestamp: '2026-01-03T00:04:00.000Z', message: { content: 'Ordinary text\n\n[attached: /tmp/ord/1-ordinary.txt]' } }),
  ].join('\n') + '\n');
  await edit(c, ord.id, (rec) => {
    rec.sessions.find(s => s.role === 'lead').transcript_path = ordTranscript;
  });

  const plChat = await api(c, `/threads/${plId}/chat`);
  const plRow = plChat.body.items.find(i => i.submit_id === 'sub-settled-lit');
  assert.equal(plRow.text, literalMarkers);
  assert.equal(Object.hasOwn(plRow, 'by'), false);
  assert.equal(Object.hasOwn(plRow, 'card'), false);
  assert.deepEqual(plRow.attachments, [{ file: '1-alpha.txt', name: 'alpha.txt' }]);

  const ordChat = await api(c, `/threads/${ord.id}/chat`);
  const ordHandoffRow = ordChat.body.items.find(i => i.submit_id === 'sub-legacy-lit');
  assert.equal(ordHandoffRow.text, handoffLit);
  assert.equal(ordHandoffRow.by, 'project-lead');
  assert.deepEqual(ordHandoffRow.attachments, [{ file: '2-h.txt', name: 'h.txt' }]);

  const ordAsstRow = ordChat.body.items.find(i => i.by === 'assistant');
  assert.ok(ordAsstRow);
  assert.equal(ordAsstRow.text, 'Personal assistant instruction');

  const ordPlainRow = ordChat.body.items.find(i => i.text === 'Ordinary text\n\n[attached: /tmp/ord/1-ordinary.txt]');
  assert.ok(ordPlainRow);
  assert.equal(Object.hasOwn(ordPlainRow, 'attachments'), false);

  // Also verify POST /api/machine/project-lead action: 'attachments' preserves ref and path over HTTP.
  const routes = require('../app/routes.js');
  const actionsModule = require('../app/project-lead-actions.js');
  const origDispatch = actionsModule.dispatch;
  const attPayload = { ok: true, messages: [{ id: 'm1', text: 'raw', attachments: [{ ref: fileA.ref, file: fileA.file, name: fileA.name, path: fileA.path }] }], next_cursor: null };
  actionsModule.dispatch = async () => attPayload;
  t.after(() => { actionsModule.dispatch = origDispatch; });
  const { Readable } = require('node:stream');
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action: 'attachments', calling_session: 'wc-pl-lead' }))]), {
    method: 'POST',
    url: '/wheelchair/api/machine/project-lead',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': c.machine.secret },
  });
  const res = { status: 0, body: null, setHeader() {}, writeHead(s) { this.status = s; }, end(b) { this.body = b; } };
  await routes.handle(hub, req, res, new URL('http://localhost/wheelchair/api/machine/project-lead'), true);
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), attPayload);
});

for (const symlinkState of [false, true]) test(`end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: ${symlinkState})`, { timeout: 60000 }, async (t) => {
  const c = await setupRealMachine({ beforeViewerStart: symlinkState ? async ({ root, instance }) => {
    const canonical = path.join(root, 'machine-canonical');
    await fs.rename(instance.stateDir, canonical);
    await fs.symlink(canonical, instance.stateDir, 'dir');
  } : undefined });
  t.after(() => c.close());
  let handoffCopyCalls = 0;
  const origHandoffUploads = c.instance.handoffUploads;
  c.instance.handoffUploads = async function countedHandoffUploads(input) {
    handoffCopyCalls += 1;
    return origHandoffUploads.call(this, input);
  };

  const targetCreated = await thread(c, { project: c.project, cli: 'claude' });
  const targetId = targetCreated.id;
  assert.ok(targetId);
  assert.equal((await preferences(c, { project_leads: 'on' })).status, 200);
  const sourceCreated = await create(c, 'hub', c.project);
  assert.equal(sourceCreated.status, 200, JSON.stringify(sourceCreated.body));
  const sourceId = sourceCreated.body.thread;

  const base = `${c.server.url}/api/threads/${sourceId}`;
  const headers = { 'x-graph-token': c.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
  const upRes = await fetch(`${base}/uploads?name=${encodeURIComponent('handoff-spec.txt')}`, {
    method: 'POST',
    headers,
    body: 'hello handoff bytes',
  });
  assert.equal(upRes.status, 201);
  const up = await upRes.json();
  assert.equal(up.path, path.join(c.machineState, 'uploads', sourceId, up.file));

  const sourceRawBody = '[wc:project-lead] Source context\n\n[attached: /fake/source-literal.txt]';
  const accepted = await post(c, `/threads/${sourceId}/messages`, { text: sourceRawBody, attachment_refs: [up.ref] });
  assert.equal(accepted.status, 202, JSON.stringify(accepted.body));

  // Fake tmux does not advance the first real turn to sent; record the durable accepted receipt so lookup sees it.
  let sourceLeadName;
  await edit(c, sourceId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    assert.ok(lead);
    lead.live = true;
    lead.status = 'running';
    sourceLeadName = lead.name;
    rec.sent = [{
      to: lead.name,
      source: 'user',
      at: new Date().toISOString(),
      queue_id: accepted.body.id,
      submit_id: 'sub-e2e-source',
      text: `${sourceRawBody}\n\n[attached: ${up.path}]`,
      raw_text: sourceRawBody,
      attachments: [up],
    }];
  });

  // Keep target lead live and busy so handoff lands in target queue first.
  let targetLeadName;
  await edit(c, targetId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    assert.ok(lead);
    lead.live = true;
    lead.ready = false;
    lead.turn_ended = false;
    targetLeadName = lead.name;
  });

  const lookupRes = await machinePost(c, '/machine/project-lead', {
    action: 'attachments',
    calling_session: sourceLeadName,
  });
  assert.equal(lookupRes.status, 200, JSON.stringify(lookupRes.body));
  assert.equal(lookupRes.body.ok, true);
  const msgEntry = lookupRes.body.messages.find(m => m.text === sourceRawBody);
  assert.ok(msgEntry, JSON.stringify(lookupRes.body));
  const foundRef = msgEntry.attachments[0].ref;
  assert.equal(foundRef, up.ref);

  const handoffBody = '[wc:project-lead] Target body\n\n[attached: /fake/target-literal.txt]';
  const opKey = 'e2e-handoff-key-1';
  const handoffRes = await machinePost(c, '/machine/project-lead', {
    action: 'message',
    calling_session: sourceLeadName,
    thread: targetId,
    text: handoffBody,
    attachment_refs: [foundRef],
    operation_key: opKey,
  });
  assert.equal(handoffRes.status, 200, JSON.stringify(handoffRes.body));
  assert.equal(handoffRes.body.ok, true);
  assert.equal(handoffRes.body.queued, true);
  assert.equal(handoffRes.body.operation_key, opKey);

  const uploadRootPattern = new RegExp(path.join(c.machineState, 'uploads').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const targetChatQueued = await api(c, `/threads/${targetId}/chat`);
  assert.equal(targetChatQueued.status, 200);
  const targetQueue = targetChatQueued.body.thread.sessions.flatMap(s => s.queue || []);
  assert.equal(targetQueue.length, 1);
  assert.equal(targetQueue[0].text, handoffBody);
  assert.equal(targetQueue[0].by, 'project-lead');
  assert.equal(targetQueue[0].attachments.length, 1);
  assert.equal(targetQueue[0].attachments[0].name, 'handoff-spec.txt');
  const targetFile = targetQueue[0].attachments[0].file;
  const targetStored = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${targetId}.json`), 'utf8'));
  assert.equal(targetStored.sessions.flatMap(s => s.queue || [])[0].attachments[0].path, path.join(c.machineState, 'uploads', targetId, targetFile));
  assert.match(targetFile, /^[0-9]+-/);

  const sourceChat = await api(c, `/threads/${sourceId}/chat`);
  const allThreads = await api(c, '/threads');
  for (const res of [targetChatQueued, sourceChat, allThreads]) {
    assert.equal(res.status, 200);
    const serialized = JSON.stringify(res.body);
    assert.doesNotMatch(serialized, uploadRootPattern);
    assert.doesNotMatch(serialized, /_project_lead_file_handoffs|project_lead_handoff_receipts|_project_lead_uploads|_take_back_recovery/);
  }

  // Remove source file and verify target stored file still serves exact bytes via remembered browser auth.
  await fs.unlink(up.path);
  const authRes = await fetch(`${c.server.url}/?token=${encodeURIComponent(c.server.token)}`, { redirect: 'manual' });
  assert.equal(authRes.status, 303);
  const setCookie = authRes.headers.get('set-cookie');
  assert.ok(setCookie, 'expected set-cookie header');
  const cookie = setCookie.split(';', 1)[0];
  assert.ok(/^wheelchair_remember=[0-9a-f]{64}$/.test(cookie), 'expected remember cookie format');
  const fileRes = await fetch(`${c.server.url}/api/threads/${targetId}/files/${encodeURIComponent(targetFile)}`, {
    headers: { cookie },
  });
  assert.equal(fileRes.status, 200);
  assert.equal(await fileRes.text(), 'hello handoff bytes');

  const targetUploadsDir = path.join(c.machineState, 'uploads', targetId);
  const targetUploadsBefore = (await fs.readdir(targetUploadsDir)).sort();
  assert.deepEqual(targetUploadsBefore, [targetFile]);
  const targetStatBefore = await fs.lstat(path.join(targetUploadsDir, targetFile));
  assert.equal(targetStatBefore.isFile(), true);
  assert.equal(targetStatBefore.isSymbolicLink(), false);
  const handoffJournalsBefore = (await fs.readdir(path.join(c.machineState, 'upload-handoffs'))).sort();
  assert.equal(handoffJournalsBefore.length, 1);
  assert.equal(handoffCopyCalls, 1);

  // Fake tmux does not drive the provider to advance queued turns to sent; seed target.sent (existing T5 tests cover actual accepted writer/restart reconciliation) and verify chat & compact projections.
  await edit(c, targetId, (rec) => {
    const lead = rec.sessions.find(s => s.role === 'lead');
    const queuedEntry = lead.queue[0];
    lead.queue = [];
    if (rec.queues) rec.queues[lead.name] = [];
    rec.sent = [{
      to: targetLeadName,
      source: 'user',
      at: queuedEntry.at,
      queue_id: queuedEntry.id,
      submit_id: 'sub-e2e-target',
      text: queuedEntry.text,
      raw_text: queuedEntry.raw_text,
      attribution: queuedEntry.attribution,
      handoff_operation_id: queuedEntry.handoff_operation_id,
      attachments: queuedEntry.attachments,
    }];
  });
  for (const route of [`/threads/${targetId}/chat`, `/threads/${targetId}/chat?compact=1`]) {
    const chatRes = await api(c, route);
    assert.equal(chatRes.status, 200);
    const rows = route.includes('compact=1')
      ? chatRes.body.page.rows.map(r => r.item).filter(i => i?.type === 'human')
      : chatRes.body.items.filter(i => i.type === 'human');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, handoffBody);
    assert.equal(rows[0].by, 'project-lead');
    assert.deepEqual(rows[0].attachments, [{ file: targetFile, name: 'handoff-spec.txt' }]);
    assert.doesNotMatch(JSON.stringify(chatRes.body), uploadRootPattern);
    assert.doesNotMatch(JSON.stringify(chatRes.body), /_project_lead_file_handoffs|project_lead_handoff_receipts|_project_lead_uploads|_take_back_recovery/);
  }

  // Start a real replacement session in the fixture so hub polling sees it on the machine.
  assert.equal((await preferences(c, { project_leads: 'off' })).body.project_leads, 'off');
  assert.equal((await preferences(c, { project_leads: 'on' })).body.project_leads, 'on');
  const restarted = await post(c, `/threads/${sourceId}/restart`);
  assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
  const replacementLeadName = restarted.body.name;
  assert.ok(replacementLeadName);
  assert.notEqual(replacementLeadName, sourceLeadName);

  const handoffsList = await machinePost(c, '/machine/project-lead', {
    action: 'handoffs',
    calling_session: replacementLeadName,
  });
  assert.equal(handoffsList.status, 200, JSON.stringify(handoffsList.body));
  const opRecord = handoffsList.body.handoffs.find(h => h.operation_key === opKey);
  assert.ok(opRecord, JSON.stringify(handoffsList.body));
  assert.equal(opRecord.status, 'accepted');
  assert.equal(opRecord.text, handoffBody);
  assert.equal(opRecord.receipt?.message_id, handoffRes.body.message_id);

  const replayRes = await machinePost(c, '/machine/project-lead', {
    action: 'message',
    calling_session: replacementLeadName,
    thread: targetId,
    text: handoffBody,
    attachment_refs: [foundRef],
    operation_key: opKey,
  });
  assert.equal(replayRes.status, 200, JSON.stringify(replayRes.body));
  assert.equal(replayRes.body.ok, true);
  assert.equal(replayRes.body.queued, true);
  assert.equal(replayRes.body.operation_key, opKey);
  assert.equal(replayRes.body.message_id, handoffRes.body.message_id);

  assert.equal(handoffCopyCalls, 1);
  const targetUploadsAfter = (await fs.readdir(targetUploadsDir)).sort();
  assert.deepEqual(targetUploadsAfter, targetUploadsBefore);
  const targetStatAfter = await fs.lstat(path.join(targetUploadsDir, targetFile));
  assert.equal(targetStatAfter.isFile(), true);
  assert.equal(targetStatAfter.isSymbolicLink(), false);
  assert.equal(targetStatAfter.ino, targetStatBefore.ino);
  assert.equal(await fs.readFile(path.join(targetUploadsDir, targetFile), 'utf8'), 'hello handoff bytes');
  const handoffJournalsAfter = (await fs.readdir(path.join(c.machineState, 'upload-handoffs'))).sort();
  assert.deepEqual(handoffJournalsAfter, handoffJournalsBefore);

  const targetStoredAfter = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${targetId}.json`), 'utf8'));
  assert.equal(targetStoredAfter.sessions.flatMap(s => s.queue || []).length, 0);
  assert.equal((targetStoredAfter.sent || []).length, 1);
  assert.equal(targetStoredAfter.sent[0].raw_text, handoffBody);
  const targetChatAfter = await api(c, `/threads/${targetId}/chat`);
  assert.equal(targetChatAfter.status, 200);
  const humanAfter = targetChatAfter.body.items.filter(i => i.type === 'human');
  assert.equal(humanAfter.length, 1);
  assert.equal(humanAfter[0].text, handoffBody);
  assert.equal(humanAfter[0].by, 'project-lead');
  assert.doesNotMatch(JSON.stringify(targetChatAfter.body), uploadRootPattern);
  assert.doesNotMatch(JSON.stringify(targetChatAfter.body), /_project_lead_file_handoffs|project_lead_handoff_receipts|_project_lead_uploads|_take_back_recovery/);
});

test('receipt-bound file turns interpret reserved prefixes literally on both chat routes', async (t) => {
  const { deliveryText, sentMetadata } = require('../app/project-lead-attachments.js');
  const ctx = await setup();
  t.after(() => close(ctx));
  const ordinary = await thread(ctx);
  await preferences(ctx, { project_leads: 'on' });
  const created = await create(ctx, 'hub', ordinary.project);
  assert.equal(created.status, 200);
  const id = created.body.thread, statePath = path.join(ctx.state, 'threads', id + '.json');
  const initial = JSON.parse(await fs.readFile(statePath, 'utf8'));
  const name = `wc-${id}-lead`, at = '2026-01-05T00:00:00.000Z';
  const prefixes = ['[wc:role]', '[wc:from worker]', '[wc:context follow-through]', '[wc:context switch]', '[wc:context succession]', '[wc:context stub]', '[wc:context import]', '[wc:context restart]', '[wc:assistant] ', '[wc:project-lead] ', '[card abc] picked: ', '[wc:init]\n'];
  for (const [i, prefix] of prefixes.entries()) {
    const source = { source: 'user', text: prefix + ' literal', attachments: [{ file: '1-sample.txt', name: 'sample.txt', ref: 'ref', path: '/private/sample.txt' }] };
    const submitted = deliveryText(source.text, source.attachments);
    const rows = [], receipt = [];
    function turn(text, reply, turnId) {
      rows.push({ type: 'turn_context', timestamp: at, payload: { turn_id: turnId } });
      const offset = Buffer.byteLength(rows.map(row => JSON.stringify(row) + '\n').join(''));
      rows.push({ type: 'response_item', timestamp: at, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
      rows.push({ type: 'response_item', timestamp: at, payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] } });
      return offset;
    }
    turn('[wc:role] real control', 'hidden reply', 'hidden');
    const offset = turn(submitted, 'visible reply', `literal-${i}`);
    turn('[wc:context restart]\n{}', 'restart reply', 'restart');
    const transcript = path.join(ctx.state, `literal-${i}.jsonl`);
    await fs.writeFile(transcript, rows.map(row => JSON.stringify(row) + '\n').join(''));
    const state = structuredClone(initial);
    state.sessions = [{ name, role: 'lead', live: false, cli: 'codex', status: 'ended', queue: [], transcript_path: transcript }];
    state.sent = receipt;
    await fs.writeFile(statePath, JSON.stringify(state));
    for (const suffix of ['/chat', '/chat?compact=1']) assert.equal((await api(ctx, `/threads/${id}${suffix}`)).status, 200);
    receipt.push({ to: name, text: submitted, source: 'user', submit_id: `submit-${i}`, at, transcript_record: { turn_id: `literal-${i}`, offset }, ...sentMetadata(source) });
    await fs.writeFile(statePath, JSON.stringify(state));
    for (const suffix of ['/chat', '/chat?compact=1']) {
      const response = await api(ctx, `/threads/${id}${suffix}`);
      assert.equal(response.status, 200);
      const items = response.body.items || response.body.page.rows.map(row => row.item).filter(Boolean);
      const humans = items.filter(row => row.type === 'human');
      assert.deepEqual(humans.map(row => [row.text, row.attachments, row.by]), [[source.text, [{ file: '1-sample.txt', name: 'sample.txt' }], undefined]], prefix);
      assert.equal(items.some(row => row.text === 'hidden reply'), false, prefix);
      assert.equal(items.some(row => row.text === 'visible reply'), true, prefix);
      assert.equal(items.some(row => row.text === 'restart reply'), true, prefix);
      assert.equal(items.filter(row => row.context === 'restart').length, 1, prefix);
    }
  }
});

test('Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes', async (t) => {
  const { deliveryText, sentMetadata } = require('../app/project-lead-attachments.js');
  const ctx = await setup();
  t.after(() => close(ctx));
  const ordinary = await thread(ctx);
  await preferences(ctx, { project_leads: 'on' });
  const id = (await create(ctx, 'hub', ordinary.project)).body.thread;
  const statePath = path.join(ctx.state, 'threads', id + '.json');
  const initial = JSON.parse(await fs.readFile(statePath, 'utf8'));
  const name = `wc-${id}-lead`, at = '2026-01-05T00:00:00.000Z';
  for (const [i, prefix] of ['# AGENTS.md', '<environment_context>'].entries()) {
    const source = { source: 'user', text: `${prefix}\nfile question`, attachments: [{ file: '1-sample.txt', name: 'sample.txt', ref: 'ref', path: '/private/sample.txt' }] };
    const submitted = deliveryText(source.text, source.attachments);
    const line = row => JSON.stringify(row) + '\n';
    const msg = text => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
    const start = [ { type: 'event_msg', payload: { type: 'task_started', turn_id: 'file' } }, { type: 'turn_context', payload: { turn_id: 'file' } }, msg(`${prefix}\ninternal wrapper`), msg(submitted), { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'actual reply' }] } } ].map(line).join('');
    const evidence = line({ type: 'event_msg', payload: { type: 'item_completed', turn_id: 'file', item: { type: 'UserMessage', content: [{ type: 'input_text', text: submitted }] } } });
    const transcript = path.join(ctx.state, `codex-wrapper-${i}.jsonl`);
    await fs.writeFile(transcript, start);
    const state = structuredClone(initial);
    state.sessions = [{ name, role: 'lead', live: false, cli: 'codex', status: 'ended', queue: [], transcript_path: transcript }];
    state.sent = [{ to: name, text: submitted, source: 'user', submit_id: `wrapper-${i}`, at, transcript_record: { turn_id: 'file', offset: Buffer.byteLength(start) }, ...sentMetadata(source) }];
    await fs.writeFile(statePath, JSON.stringify(state));
    for (const suffix of ['/chat', '/chat?compact=1']) await api(ctx, `/threads/${id}${suffix}`);
    await fs.appendFile(transcript, evidence);
    for (const suffix of ['/chat', '/chat?compact=1', '/chat', '/chat?compact=1']) {
      const response = await api(ctx, `/threads/${id}${suffix}`);
      assert.equal(response.status, 200);
      const items = response.body.items || response.body.page.rows.map(row => row.item).filter(Boolean);
      assert.deepEqual(items.map(row => [row.type, row.text, row.attachments || null]), [['human', source.text, [{ file: '1-sample.txt', name: 'sample.txt' }]], ['assistant', 'actual reply', null]]);
    }
  }
});

test('regression: special restart keeps open cards and silent wake keeps card answers', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  await seed(c);
  const id = await enableAndCreate(c);

  const hub = new Hub({ stateDir: c.state });
  t.after(() => hub.close());

  await edit(c, id, (record) => {
    record.sessions = [{ name: `wc-${id}-lead`, role: 'lead', cli: 'codex', provider: 'gpt', live: false, status: 'ended', queue: [{ id: 'answer', source: 'card', text: '[card answered] picked: A', at: new Date().toISOString() }] }];
    record.cards.push({ id: 'answered', kind: 'question', question: 'Saved choice?', answered: true, answered_action: 'picked', answered_value: 'A' });
    record.cards.push({ id: 'q-normal', kind: 'question', title: 'Normal card', options: [{ id: 'a', label: 'A' }], answered: false });
    record.cards.push({ id: 'n-normal', kind: 'needs', title: 'Normal needs', answered: false });
  });

  // 1. Ordinary silent:true wake still sets silent_wake and keeps open cards (no user messages).
  const silentLead = await hub.withThread(id, () => require('../app/threads.js').restartLead(hub, id, undefined, { silent: true }));
  assert.equal(silentLead.silent_wake, true);
  let record = await hub.thread(id);
  assert.equal(record.cards.find((cardItem) => cardItem.id === 'q-normal').retracted_at, undefined);

  assert.match(record.sessions.at(-1).queue.find((entry) => entry.id === 'answer').text, /decision:.*Saved choice/);

  // 2. Manual restart keeps open cards and enqueues restart context.
  await edit(c, id, (th) => {
    for (const s of th.sessions) { s.live = false; s.status = 'stopped'; delete s.silent_wake; }
  });
  await hub.restartLead(id);
  record = await hub.thread(id);
  assert.equal(record.cards.find((cardItem) => cardItem.id === 'q-normal').retracted_at, undefined);
  assert.equal(record.cards.find((cardItem) => cardItem.id === 'n-normal').retracted_at, undefined);
  assert.equal(record.sessions.at(-1).silent_wake, undefined);
  const manualEntries = [...(record.sessions.at(-1).queue || []), ...(record.sent || [])];
  assert.equal(manualEntries.some((m) => m.restart_context === true || (m.source === 'context' && /\[wc:context restart\]/.test(m.text || ''))), true);
});

test('deterministic machine project-lead route rejects a caller without its current copy', async t => {
  const c = await setup(); t.after(() => close(c));
  await preferences(c, { project_leads: 'on' });
  const source = await seed(c, { project_lead: true });
  await edit(c, source.id, readyCopy);
  const body = { calling_session: 'project-lead-session', action: 'threads' };
  assert.equal((await machinePost(c, '/machine/project-lead', body)).status, 200);
  await edit(c, source.id, record => { record.sessions[0].worktree = '/machine/old-project-copy'; });
  refused(await machinePost(c, '/machine/project-lead', body), 403, /current ready project lead with its project copy/);
});

test('deterministic project-lead dispatcher fences refresh through downstream completion', async () => {
  const { hub, source, call } = await actionFixture();
  const fence = require('../app/project-lead-fence.js');
  let entered, release;
  const started = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  hub.call = async () => {
    await hub.withThread(source.id, async () => {});
    entered();
    await held;
    return { commit: 'after-fence' };
  };
  await assert.rejects(call('refresh', {}, 'remote'), /machine does not match/);
  await assert.rejects(call('board', {}, null), /machine does not match/);
  const refresh = call('refresh');
  await started;
  let removed = false;
  const removal = fence.withActionFence(hub, source.machine, source.project, async () => {
    removed = true;
    hub.removingProjects.add(settings.projectKey('hub', source.project));
  });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(removed, false);
  } finally { release(); }
  assert.deepEqual(await refresh, { ok: true, commit: 'after-fence' });
  await removal;
  await assert.rejects(call('board'), /being removed/);
});

test('protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid', async (t) => {
  const { c, id, hub } = await fixture(t);
  const projectDelegation = require('../app/project-delegation.js');
  const followDelivery = require('../app/project-follow-delivery.js');
  const src = await seed(c, { title: 'Delegated target' });
  await projectDelegation.delegate(hub, id, src.id, { target_finish: 'pr_built' });
  await hub.withThread(id, async () => {
    const doc = await hub.thread(id);
    doc._project_follow_pending[`${src.id}:1:f1`] = {
      key: `${src.id}:1:f1`,
      source_thread_id: src.id,
      generation: 1,
      fact_id: 'f1',
      seq: 1,
      category: 'decision',
      at: new Date().toISOString(),
      label: 'Decision',
      delegation_only: true,
      delegation_id: doc._project_delegations[src.id].delegation_id,
      status: 'pending',
      retry_count: 0,
    };
    require('../app/project-follow.js').authorizeFollowWrite(doc);
    await hub.save(doc);
  });

  assert.equal((await savedLead(c, id))._project_follow_pending[`${src.id}:1:f1`].status, 'pending');

  let startProto = 2;
  const origCall = hub.call.bind(hub);
  hub.call = async (machine, route, method, body) => {
    const out = await origCall(machine, route, method, body);
    if (route === '/v1/status') return { ...out, follow_update_protocol: 2 };
    if (route === '/v1/sessions' && method === 'POST' && out) {
      const next = { ...out };
      if (startProto === undefined) delete next.follow_update_protocol;
      else next.follow_update_protocol = startProto;
      return next;
    }
    return out;
  };

  // 1. Real normal start path with follow_update_protocol: 2
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start v2');
  });
  let saved = await savedLead(c, id);
  let lead = leadsOf(saved).at(-1);
  assert.equal(lead.follow_update_protocol, 2);
  assert.equal(await followDelivery.deliveryStatus(hub, saved), null);
  // The rest checks only what each start records; with no update waiting, nothing else writes this thread.
  await projectDelegation.stopFromUi(hub, id, src.id);
  assert.deepEqual(Object.values((await savedLead(c, id))._project_follow_pending || {}).filter((e) => e.status === 'pending'), []);

  // 2. Real normal start path with follow_update_protocol: 1
  kill(c, lead.name);
  await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'ended'; });
  startProto = 1;
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start v1');
  });
  saved = await savedLead(c, id);
  lead = leadsOf(saved).at(-1);
  assert.equal(lead.follow_update_protocol, 1);

  // 3. Real normal start path with no follow_update_protocol
  kill(c, lead.name);
  await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'ended'; });
  startProto = undefined;
  await hub.withThread(id, async () => {
    await projectLead.message(hub, await hub.thread(id), 'Start none');
  });
  saved = await savedLead(c, id);
  lead = leadsOf(saved).at(-1);
  assert.equal(Object.hasOwn(lead, 'follow_update_protocol'), false);

  // 4. Real pending/waiting start path (adoptUnanswered via retryWaiting) with 2, 1, and none (even when record had one)
  for (const [proto, expected] of [[2, 2], [1, 1], [undefined, undefined]]) {
    kill(c, leadsOf(await savedLead(c, id)).at(-1).name);
    await edit(c, id, (r) => { const s = leadsOf(r).at(-1); s.live = false; s.status = 'stopped'; });
    await pauseAccounts(hub, true);
    await hub.withThread(id, async () => {
      await projectLead.message(hub, await hub.thread(id), `Wait ${String(proto)}`);
    });
    if (proto === undefined) {
      await edit(c, id, (r) => { leadsOf(r).at(-1).follow_update_protocol = 2; });
    }
    startProto = proto;
    await pauseAccounts(hub, false);
    await sessions.retryWaiting(hub);
    const afterWait = await savedLead(c, id);
    const adopted = leadsOf(afterWait).at(-1);
    assert.notEqual(adopted.status, 'waiting');
    if (expected === undefined) {
      assert.equal(Object.hasOwn(adopted, 'follow_update_protocol'), false);
    } else {
      assert.equal(adopted.follow_update_protocol, expected);
    }
    if (expected === 2) {
      assert.equal(await followDelivery.deliveryStatus(hub, afterWait), null);
    }
  }
});

test('a project lead saves the first receipt before startup and publishes a later failure once', async t => {
  const c = await setup(); t.after(() => close(c)); await seed(c);
  const id = await enableAndCreate(c);
  c.machine.startOk = false;
  const send = () => post(c, `/threads/${id}/messages`, { text: 'First', client_id: 'lost-reply' });
  const response = await send();
  assert.equal(response.status, 202);
  assert.equal(response.body.start_error, undefined);
  await waitForHubEffect(async () => (await savedLead(c, id)).lead_start_error?.message?.includes('start refused'), 'publish start error');
  assert.deepEqual((await send()).body, response.body);
  assert.equal(starts(c, id).length, 1);
  const record = await savedLead(c, id);
  assert.deepEqual(record.sessions.at(-1).queue.map(item => item.id), [response.body.id]);
  assert.equal(record._queued_start, undefined);
});

test('schedule conflict responses include only cleaned schedule and handoff fields', async t => {
  const c = await setup(); t.after(() => close(c));
  await seed(c);
  const outside = await seed(c, { project: '/tmp/other-private-project', title: 'Outside' });
  const id = await enableAndCreate(c);
  await post(c, `/threads/${id}/messages`, { text: 'warm up' });
  const hub = new Hub({ stateDir: c.state }); t.after(() => hub.close()); await hub.state.init();
  const leadName = (await hub.thread(id)).sessions.find(s => s.role === 'lead').name;
  const routes = require('../app/routes.js'); const actions = require('../app/project-lead-actions.js');
  const original = actions.dispatch;
  actions.dispatch = async (_hub, body) => { throw Object.assign(new Error('changed'), { status: body.test_status || 409, schedule: { schedule_id: 'safe-id', instruction: `private ${outside.id}` }, handoffs: [{ thread_id: outside.id, title: '/tmp/other-private-project' }, { thread_id: 'safe-thread', title: 'Safe' }], hidden: 'must not escape' }); };
  t.after(() => { actions.dispatch = original; });
  const { Readable } = require('node:stream');
  const send = async body => {
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify({ ...body, calling_session: leadName }))]), { method: 'POST', url: '/wheelchair/api/machine/project-lead', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': c.machine.secret } });
    const response = { status: 0, body: null, setHeader() {}, writeHead(status) { this.status = status; }, end(raw) { this.body = JSON.parse(raw); } };
    await routes.handle(hub, request, response, new URL('http://localhost/wheelchair/api/machine/project-lead'), true); return response;
  };
  for (const action of ['schedule-change', 'schedule-cancel']) {
    const result = await send({ action }); assert.equal(result.status, 409);
    assert.deepEqual(result.body, { error: 'changed', schedule: { schedule_id: 'safe-id' }, handoffs: [{ thread_id: 'safe-thread', title: 'Safe' }] });
  }
  assert.deepEqual((await send({ action: 'schedule-change', test_status: 400 })).body, { error: 'changed' });
  assert.deepEqual((await send({ action: 'delegate' })).body, { error: 'changed' });
});

test('Restart lead 4: automatic project lead recovery goes first and a failure exposes the card', async t => {
  for (const fail of [false, true]) await t.test(fail ? 'failed recovery' : 'successful recovery', async t => {
    const { c, id, hub } = await fixture(t);
    const lead = await leadWithQueue(c, id, ['Recover this work']);
    const quiet = require('../app/quiet.js');
    // Start the poll with the old lead live and a queued message. The real roster
    // confirmation reports its exit and schedules the existing recovery.
    kill(c, lead.name);
    if (fail) hub.failStarts = 'automatic launch refused';
    await settle(hub);
    await quiet.checkQuiet(hub);
    const saved = await hub.thread(id);
    assert.equal(hub.startAttempts, 1);
    assert.equal(saved.sessions.find(s => s.name === lead.name).live, false);
    const card = saved.cards.find(item => item.reason === 'lead_restart' && !item.answered);
    assert.equal(Boolean(card), fail);
    const latest = leadsOf(saved).at(-1);
    if (fail) {
      assert.notEqual(latest.name, lead.name);
      assert.equal(latest.status, 'failed');
      assert.equal(card.session, latest.name);
      assert.equal(latest._stall.reason, 'startup');
      assert.equal(latest._stall.detail.error, 'automatic launch refused');
    }
    assert.deepEqual(userTexts(latest), ['Recover this work']);
  });
});

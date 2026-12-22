'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, card, close, event, machinePost, setup, thread, waitForHubEffect } = require('./helpers/app.js');
const { makeDir, startServer } = require('./helpers/server.js');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const { emptyThread } = require('../app/threads.js');
const { project, projectStatus, preferences, post, create, refused, seed, edit, enableAndCreate, savedLead, sendMessage, starts, finishQueuedProjectLeadTurns } = require('./helpers/project-lead.js');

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
  const c = await setup(); t.after(() => close(c)); await seed(c);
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

  // Writer 1: sessions.js recordDelivery via real deliver() on non-enrolled claude session.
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

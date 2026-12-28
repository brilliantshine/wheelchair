'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, card, machinePost, setup: freshSetup, sharedSetup, thread } = require('./helpers/app.js');
const { setup, close } = sharedSetup();

test('assistant lifecycle, visibility, refusals and fresh context', async () => {
  const c = await setup();
  try {
    const normal = await thread(c);
    assert.equal((await api(c, '/settings')).body.assistant, 'off');
    assert.deepEqual((await api(c, '/assistant')).body, { on: false });
    const toggle = (assistant) => api(c, '/settings/preferences', { method: 'PUT', body: { assistant } });
    assert.equal((await toggle('on')).status, 200);
    const status = (await api(c, '/assistant')).body;
    assert.equal(status.on, true); assert.equal(status.lead_live, true);
    const id = status.thread;
    let listed = (await api(c, '/threads')).body.threads;
    assert.equal(listed.filter((t) => t.assistant).length, 1);
    const assistant = listed.find((t) => t.id === id);
    assert.equal(assistant.project, null); assert.equal(assistant.title, 'Personal assistant');
    const lead = assistant.sessions[0];
    const file = path.join(c.state, 'threads', `${id}.json`);
    const restartBefore = await api(c, `/threads/${id}/restart`);
    assert.equal(restartBefore.status, 200);
    assert.deepEqual(Object.keys(restartBefore.body).sort(), ['restart', 'restart_eligible']);
    assert.equal(typeof restartBefore.body.restart_eligible, 'boolean');
    assert.equal(restartBefore.body.restart, null);
    const withOutcome = JSON.parse(await fs.readFile(file, 'utf8'));
    withOutcome._live_restart = { attempt_id: 'test-fresh-outcome', expected_lead: lead.name, state: 'failed', error: 'Test failure', private_marker: 'never public' };
    await fs.writeFile(file, JSON.stringify(withOutcome));
    const restartAfter = await api(c, `/threads/${id}/restart`);
    assert.equal(restartAfter.status, 200);
    assert.deepEqual(Object.keys(restartAfter.body).sort(), ['restart', 'restart_eligible']);
    assert.deepEqual(restartAfter.body.restart, { attempt_id: 'test-fresh-outcome', expected_lead: lead.name, state: 'failed', error: 'Test failure' });
    delete withOutcome._live_restart;
    await fs.writeFile(file, JSON.stringify(withOutcome));
    const start = c.machine.calls.find((x) => x.path === '/v1/sessions' && x.body.thread_id === id).body;
    assert.equal(start.assistant, true); assert.equal(start.prompt_role, 'assistant');
    for (const key of ['project', 'project_dir', 'worktree']) assert.equal(Object.hasOwn(start, key), false);
    assert.equal((await toggle('on')).status, 200);
    assert.equal((await api(c, '/threads')).body.threads.filter((t) => t.assistant).length, 1);
    assert.match(JSON.stringify((await api(c, `/threads/${id}/archive`, { method: 'POST', body: {} })).body), /assistant can't be archived/);
    assert.match(JSON.stringify((await api(c, `/threads/${id}/asides`, { method: 'POST', body: {} })).body), /no asides in the assistant thread/);
    assert.match(JSON.stringify((await card(c, id, lead.name, { kind: 'offer', summary: 'No' })).body), /assistant doesn't post offer/);
    assert.match(JSON.stringify((await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'worker', attempt_id: 'x' })).body), /assistant starts threads, not helpers/);
    const peers = await machinePost(c, '/machine/session', { calling_session: normal.sessions[0].name, action: 'leads', all_projects: true });
    assert.equal(peers.status, 200); assert.equal(JSON.stringify(peers.body).includes(id), false);
    assert.equal(JSON.stringify((await api(c, '/agents')).body).includes(id), true);
    assert.equal((await api(c, '/new-thread')).body.previous.includes(null), false);
    assert.equal(JSON.stringify((await api(c, '/features')).body).includes(id), false);
    assert.equal((await toggle('off')).status, 200);
    assert.equal(c.machine.sessions.get(lead.name).running, false);
    assert.deepEqual((await api(c, '/assistant')).body, { on: false });
    for (const route of [`/threads/${id}`, `/threads/${id}/chat`]) {
      const response = await api(c, route); assert.equal(response.status, 404); assert.match(JSON.stringify(response.body), /the assistant is off/);
    }
    assert.equal((await api(c, `/threads/${id}/restart`, { method: 'POST', body: {} })).status, 404);
    const liveRefusal = await api(c, `/threads/${id}/restart`, { method: 'POST', body: { expected_lead: lead.name, attempt_id: 'test-off-attempt' } });
    assert.equal(liveRefusal.status, 409);
    assert.equal(liveRefusal.body.error, 'app-error');
    assert.equal(liveRefusal.body.detail, 'The assistant is off');
    assert.equal((await api(c, '/threads')).body.threads.some((t) => t.id === id), false);
    assert.equal(JSON.stringify((await api(c, '/features')).body).includes(id), false);
    assert.equal(JSON.stringify((await api(c, '/agents')).body).includes(id), false);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.sessions[0].queue = [{ text: 'still waiting', source: 'user' }, { text: '[card q] picked: yes', source: 'card' }];
    stored.cards.push({ id: 'q', kind: 'question', question: 'Old?', answered: true, answered_action: 'picked', answered_value: 'yes' }, { id: 'open-q', kind: 'question', question: 'Still open?', answered: false }, { id: 'n', kind: 'needs', title: 'Old need', answered: false });
    stored.sent.push({ text: 'secret history', source: 'user' });
    await fs.writeFile(file, JSON.stringify(stored));
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { provider_orders: { assistant: ['gpt'] } } })).status, 200);
    assert.equal((await toggle('on')).status, 200);
    const after = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(after.provider, 'gpt'); assert.equal(after.cli, 'codex');
    const next = after.sessions.at(-1);
    const context = next.queue.find((m) => m.source === 'context').text;
    assert.equal(context, `[wc:context restart] Thread state:\n${JSON.stringify({ thread: id, title: 'Personal assistant', assistant: true })}`);
    assert.ok(next.queue.some((m) => m.text === 'still waiting'));
    const answer = next.queue.find((m) => m.source === 'card');
    assert.ok(answer);
    assert.match(answer.text, /\[card q\] picked: yes/);
    assert.match(answer.text, /decision:.*"card_id":"q".*"question":"Old\?".*"action":"picked".*"answer":"yes"/);
    for (const id of ['open-q', 'n']) {
      const old = after.cards.find((x) => x.id === id);
      assert.equal(old.answered, false);
      assert.equal(old.retracted_at, undefined);
      assert.equal(old.retracted_note, undefined);
    }
    const restartStart = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.body.thread_id === id).at(-1).body;
    assert.equal(Object.hasOwn(restartStart, 'worktree'), false);
  } finally { await close(c); }
});

test('consultation startup distinguishes a reservation from a launched lead', async (t) => {
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const settings = require('../app/settings.js');
  const projectLead = require('../app/project-lead.js');
  const { makeDir } = require('./helpers/server.js');
  const c = await setup(); t.after(() => close(c));
  const hub = new Hub({ stateDir: await makeDir('consult-start-') }); await hub.state.init();
  await fs.copyFile(path.join(c.state, 'machines.json'), path.join(hub.stateDir, 'machines.json'));
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const record = { id: 'consult-start', project_lead: true, project: '/tmp/project', machine: 'hub', sessions: [
    { name: 'old-lead', role: 'lead', live: true, status: 'ready', worktree: '/old', consultation_supported: true, created_at: '2020' },
  ], cards: [], queues: {}, sent: [] };
  await hub.save(record);
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const machineEntered = new Promise(resolve => { entered = resolve; });
  const call = hub.call.bind(hub);
  hub.call = async (machine, route, method, body, ...rest) => {
    if (route === '/v1/sessions' && method === 'POST') {
      entered(); await gate;
      return { ...(await call(machine, route, method, body, ...rest)), status: 'starting', project_lead_consultation: true };
    }
    return call(machine, route, method, body, ...rest);
  };
  const starting = sessions.startSession(hub, record, { role: 'lead', brief: '', tier: 'top' });
  const discover = async () => projectLead.discoverExisting(hub, { machine: 'hub', project: '/tmp/project' }, await settings.load(hub), await hub.machines(), [await hub.thread(record.id)]);
  try {
    await Promise.race([machineEntered, new Promise((_, reject) => setTimeout(() => reject(new Error('machine start did not begin')), 5000))]);
    const reserved = (await hub.thread(record.id)).sessions.at(-1);
    assert.equal(reserved.status, 'starting');
    assert.equal(Object.hasOwn(reserved, 'consultation_supported'), false);
    assert.deepEqual(await discover(), { status: 'unavailable' });
  } finally { release(); await starting; }
  assert.equal((await discover()).session, record.sessions.at(-1).name);
  const launched = await hub.thread(record.id);
  launched.sessions.at(-1).consultation_supported = false;
  await hub.save(launched);
  assert.deepEqual(await discover(), { status: 'restart_required' });
  delete launched.sessions.at(-1).consultation_supported;
  await hub.save(launched);
  assert.deepEqual(await discover(), { status: 'restart_required' });
});

test('account switching sends assistant identity without a project', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const sessions = require('../app/sessions.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('assistant-switch-') }); await hub.state.init();
  const calls = [];
  hub.machines = async () => ({ hub: { name: 'hub' } });
  hub.call = async (machine, path, method, body) => {
    calls.push({ path, body });
    if (path === '/v1/status') return { claude: { installed: true }, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }, { id: 'second', cli: 'claude', logged_in: true }] };
    return { accepted: true };
  };
  await settings.update(hub, (s) => { s.accounts.push({ id: 'second', provider: 'claude', name: 'Second', plan: 'unknown', weight: 1, paused: false }); s.held_back.worker = false; });
  await hub.save({ id: 'assistant-switch', assistant: true, title: 'Personal assistant', project: null, machine: 'hub', sessions: [{ name: 'agent', role: 'lead', provider: 'claude', account: 'default-claude', model: 'saved', live: true, ready: true, turn_ended: false, queue: [] }], cards: [], queues: {}, sent: [] });
  await sessions.event(hub, { thread_id: 'assistant-switch', session: 'agent', type: 'limit-hit', limited_until: new Date(Date.now() + 3600000).toISOString() });
  for (let i = 0; i < 100 && !calls.some((c) => c.path.endsWith('/switch')); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  const request = calls.find((c) => c.path.endsWith('/switch'));
  assert.ok(request); assert.equal(request.body.assistant, true);
  assert.equal(Object.hasOwn(request.body, 'project'), false); assert.equal(Object.hasOwn(request.body, 'project_dir'), false);
});

test('assistant actions authenticate, list, send, press, restart and archive', async () => {
  const c = await setup();
  try {
    const normal = await thread(c);
    const call = (calling_session, body) => machinePost(c, '/machine/assistant', { calling_session, ...body });
    assert.match((await call(normal.sessions[0].name, { action: 'threads' })).body.error, /assistant is off/);
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const status = (await api(c, '/assistant')).body;
    const assistant = (await api(c, `/threads/${status.thread}/chat`)).body.thread.sessions[0].name;
    assert.equal((await call(normal.sessions[0].name, { action: 'threads' })).status, 403);
    assert.equal((await call(assistant, { action: 'thread', thread: status.thread })).status, 403);
    const question = await card(c, normal.id, normal.sessions[0].name, { kind: 'question', fits: 'Fits', question: 'Choose?', options: [{ id: 'a', label: 'Yes', consequence: 'Yes' }, { id: 'b', label: 'No', consequence: 'No' }], leaning: 'a', why: 'Why' });
    assert.equal(question.status, 202);
    const listed = await call(assistant, { action: 'threads' });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.threads.some((t) => t.id === status.thread), false);
    assert.equal(listed.body.threads.find((t) => t.id === normal.id).waiting[0].text, 'Choose?');
    const msg = await call(assistant, { action: 'message', thread: normal.id, text: 'Please proceed' });
    assert.deepEqual(msg.body, { ok: true, queued: true });
    const detail = await call(assistant, { action: 'thread', thread: normal.id });
    assert.ok(detail.body.queued.includes('[wc:assistant] Please proceed'));
    assert.ok(Array.isArray(detail.body.recent));
    const pressed = await call(assistant, { action: 'press', thread: normal.id, card: question.body.id, press_action: 'picked', value: 'Yes' });
    assert.equal(pressed.body.ok, true);
    assert.equal(pressed.body.result.queued, true);
    const after = (await api(c, `/threads/${normal.id}/chat`)).body;
    assert.equal(after.cards.find((x) => x.id === question.body.id).answered_by, 'assistant');
    const cardQueue = after.thread.sessions[0].queue.filter((x) => x.source === 'card');
    assert.equal(cardQueue.length, 1);
    assert.equal(cardQueue[0].text, `[wc:assistant] [card ${question.body.id}] picked: Yes`);
    assert.equal(after.thread.sessions[0].queue.some((x) => x.source === 'user' && x.text.includes(`[card ${question.body.id}]`)), false);
    assert.ok((await call(assistant, { action: 'thread', thread: normal.id })).body.queued.some((s) => s.startsWith(`[wc:assistant] [card ${question.body.id}]`)));
    const created = await call(assistant, { action: 'start', project: '/tmp/project', machine: 'hub', message: 'A useful title\nDetails' });
    assert.equal(created.body.ok, true);
    const createdThread = (await api(c, `/threads/${created.body.thread}/chat`)).body.thread;
    assert.equal(createdThread.title, 'A useful title');
    assert.ok(createdThread.sessions[0].queue.some((x) => x.text === '[wc:assistant] A useful title\nDetails'));
    assert.equal(JSON.stringify(created.body).includes('token'), false);
    const savedPath = path.join(c.state, 'threads', `${created.body.thread}.json`);
    let saved = JSON.parse(await fs.readFile(savedPath, 'utf8'));
    saved.sessions[0].live = false;
    await fs.writeFile(savedPath, JSON.stringify(saved));
    const noLead = await call(assistant, { action: 'message', thread: created.body.thread, text: 'hello' });
    assert.match(noLead.body.error, /no live lead; restart it first/);
    const restarted = await call(assistant, { action: 'restart', thread: created.body.thread });
    assert.equal(restarted.body.ok, true);
    assert.equal(JSON.stringify(restarted.body).includes('token'), false);
    saved = JSON.parse(await fs.readFile(savedPath, 'utf8'));
    assert.match(saved.sessions.at(-1).queue.find((x) => x.source === 'context').text, /"by":"assistant"/);
    saved.handed_off = { at: new Date().toISOString() };
    saved.cards.push({ id: 'sudo-test', kind: 'sudo', answered: false });
    await fs.writeFile(savedPath, JSON.stringify(saved));
    assert.match((await call(assistant, { action: 'message', thread: created.body.thread, text: 'hello' })).body.error, /handed off/);
    saved.handed_off = null;
    await fs.writeFile(savedPath, JSON.stringify(saved));
    assert.match((await call(assistant, { action: 'press', thread: created.body.thread, card: 'sudo-test', press_action: 'decline' })).body.error, /a root command needs you/);
    const assistantPath = path.join(c.state, 'threads', `${status.thread}.json`);
    const source = JSON.parse(await fs.readFile(assistantPath, 'utf8'));
    source.peer_log = Array.from({ length: 20 }, () => ({ direction: 'sent', thread: created.body.thread, at: new Date(Date.now() + 1000).toISOString() }));
    await fs.writeFile(assistantPath, JSON.stringify(source));
    assert.match((await call(assistant, { action: 'message', thread: created.body.thread, text: 'overflow' })).body.error, /message limit/);
    const archived = await call(assistant, { action: 'archive', thread: created.body.thread });
    assert.equal(archived.body.ok, true);
    assert.equal((await api(c, `/threads/${created.body.thread}/chat`)).body.thread.archived_by, 'assistant');
  } finally { await close(c); }
});

test('assistant command retries reads but not writes and reports failures as JSON', async () => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  let calls = 0, alwaysFail = false;
  const server = http.createServer((request, response) => {
    calls++;
    response.writeHead(alwaysFail || calls === 1 ? 503 : 200, { 'content-type': 'application/json' });
    response.end(alwaysFail || calls === 1 ? '{"error":"hub unavailable"}' : '{"threads":[]}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const run = (...args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'assistant', ...args], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}` } });
    let stdout = '', stderr = ''; child.stdout.on('data', (x) => { stdout += x; }); child.stderr.on('data', (x) => { stderr += x; }); child.on('error', reject); child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  try {
    const write = await run('archive', 'some-thread');
    assert.equal(write.code, 0); assert.equal(calls, 1); assert.deepEqual(JSON.parse(write.stdout), { ok: false, error: 'hub unavailable' });
    calls = 0; alwaysFail = false;
    const read = await run('threads');
    assert.equal(read.code, 0); assert.equal(calls, 2); assert.deepEqual(JSON.parse(read.stdout), { threads: [] });
    const invalid = await run('message'); assert.equal(invalid.code, 0); assert.equal(JSON.parse(invalid.stdout).ok, false);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

async function assistantFixture() {
  const c = await setup();
  await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
  const id = (await api(c, '/assistant')).body.thread;
  const name = (await api(c, `/threads/${id}/chat`)).body.thread.sessions[0].name;
  return { c, id, call: (body) => machinePost(c, '/machine/assistant', { calling_session: name, ...body }) };
}

async function editThread(c, id, edit) {
  const file = path.join(c.state, 'threads', `${id}.json`);
  const value = JSON.parse(await fs.readFile(file, 'utf8'));
  edit(value);
  await fs.writeFile(file, JSON.stringify(value));
}

test('browser thread creation ignores the private assistant title', async () => {
  const c = await setup();
  try {
    const made = await thread(c, { message: 'Browser title', _assistant_title: 'Injected title' });
    assert.equal(made.title, 'Browser title');
  } finally { await close(c); }
});

test('threads lists both registered machines and includes archives only on request', async () => {
  const { c, id, call } = await assistantFixture();
  try {
    const file = path.join(c.state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(file, 'utf8'));
    machines.second = { ...machines.hub, name: 'second' };
    await fs.writeFile(file, JSON.stringify(machines));
    const local = await thread(c), remote = await thread(c, { machine: 'second' }), archived = await thread(c);
    await editThread(c, archived.id, (t) => { t.archived = true; });
    const normal = (await call({ action: 'threads' })).body.threads;
    assert.ok(normal.some((t) => t.id === local.id && t.machine === 'hub'));
    assert.ok(normal.some((t) => t.id === remote.id && t.machine === 'second'));
    assert.ok(!normal.some((t) => t.id === archived.id || t.id === id));
    const all = (await call({ action: 'threads', archived: true })).body.threads;
    assert.ok(all.some((t) => t.id === archived.id));
    assert.ok(!all.some((t) => t.id === id));
  } finally { await close(c); }
});

test('start reports the saved thread and URL when lead launch fails', async () => {
  const { c, call } = await assistantFixture();
  try {
    c.machine.startOk = false;
    const result = (await call({ action: 'start', project: '/tmp/project', machine: 'hub', message: 'Saved before failure' })).body;
    assert.equal(result.ok, false); assert.match(result.error, /start refused/);
    assert.ok(result.thread); assert.equal(result.url, `/wheelchair/app/thread?id=${result.thread}`);
    assert.equal((await api(c, `/threads/${result.thread}/chat`)).body.thread.title, 'Saved before failure');
    const saved = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${result.thread}.json`), 'utf8'));
    assert.equal(saved.sessions.length, 1);
    assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['[wc:assistant] Saved before failure']);
  } finally { await close(c); }
});

test('assistant press attribution is cleared by a later browser press on the same idea', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c);
    const idea = await card(c, t.id, t.sessions[0].name, { kind: 'idea', bullets: [{ id: 'a', text: 'First' }] });
    assert.equal((await call({ action: 'press', thread: t.id, card: idea.body.id, press_action: 'picked', value: 'First' })).body.ok, true);
    let cards = (await api(c, `/threads/${t.id}/chat`)).body.cards;
    assert.equal(cards.find((x) => x.id === idea.body.id).answered_by, 'assistant');
    const response = await api(c, `/threads/${t.id}/cards/${idea.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'First' } });
    assert.equal(response.status, 202);
    cards = (await api(c, `/threads/${t.id}/chat`)).body.cards;
    assert.equal(Object.hasOwn(cards.find((x) => x.id === idea.body.id), 'answered_by'), false);
  } finally { await close(c); }
});

test('approval recheck refreshes Ready without attributing an answer', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c);
    await editThread(c, t.id, (v) => v.cards.push({ id: 'refresh', kind: 'approval', answered: false, ready: { ok: false, missing: ['stale'] } }));
    const result = await call({ action: 'press', thread: t.id, card: 'refresh', press_action: 'recheck' });
    assert.equal(result.body.ok, true); assert.equal(result.body.result.queued, false);
    const refreshed = (await api(c, `/threads/${t.id}/chat`)).body.cards.find((x) => x.id === 'refresh');
    assert.notDeepEqual(refreshed.ready, { ok: false, missing: ['stale'] });
    assert.equal(refreshed.answered, false); assert.equal(Object.hasOwn(refreshed, 'answered_by'), false);
  } finally { await close(c); }
});

test('press and archive results do not expose session tokens', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c); const token = 'sensitive-session-token-123';
    await editThread(c, t.id, (v) => { v.sessions[0].token = token; v.cards.push({ id: 'token-card', kind: 'idea', bullets: [] }); });
    const pressed = await call({ action: 'press', thread: t.id, card: 'token-card', press_action: 'picked', value: 'yes' });
    assert.equal(pressed.body.ok, true); assert.ok(!JSON.stringify(pressed.body).includes(token));
    const archived = await call({ action: 'archive', thread: t.id });
    assert.equal(archived.body.ok, true); assert.ok(!JSON.stringify(archived.body).includes(token));
  } finally { await close(c); }
});

test('message and restart refuse archived threads and restart refuses handed-off threads', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c);
    await editThread(c, t.id, (v) => { v.archived = true; });
    for (const action of ['message', 'restart']) assert.match((await call({ action, thread: t.id, text: 'hello' })).body.error, /archived/);
    await editThread(c, t.id, (v) => { v.archived = false; v.handed_off = { at: new Date().toISOString() }; });
    assert.match((await call({ action: 'restart', thread: t.id })).body.error, /handed off/);
  } finally { await close(c); }
});

test('every assistant action refuses the assistant thread as a target', async () => {
  const { c, id, call } = await assistantFixture();
  try {
    for (const action of ['projects', 'threads', 'thread', 'start', 'message', 'press', 'restart', 'archive']) {
      const response = await call({ action, thread: id, project: '/tmp/project', machine: 'hub', message: 'hello', text: 'hello', card: 'x', press_action: 'picked', value: 'yes' });
      assert.equal(response.status, 403, action); assert.match(response.body.error, /assistant thread cannot be a target/, action);
    }
  } finally { await close(c); }
});

test('assistant CLI sends the contents of message and text files', async () => {
  const http = require('node:http'); const { spawn } = require('node:child_process');
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    received.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { makeDir } = require('./helpers/server.js'); const dir = await makeDir('assistant-files-');
  const file = path.join(dir, 'message.txt'); await fs.writeFile(file, 'First line\nSecond line\n');
  const run = (...args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../app/wc.js'), 'assistant', ...args], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}` } });
    let out = ''; child.stdout.on('data', (x) => { out += x; }); child.on('error', reject); child.on('close', (code) => resolve({ code, out }));
  });
  try {
    assert.equal((await run('start', '--project', '/tmp/project', '--machine', 'hub', '--message-file', file)).code, 0);
    await fs.writeFile(file, 'Different message\n');
    assert.equal((await run('message', 'target', '--text-file', file)).code, 0);
    assert.equal(received[0].message, 'First line\nSecond line\n'); assert.equal(received[1].text, 'Different message\n');
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('the thread guard reads without writing, so it cannot overwrite a concurrent change', async () => {
  const { Hub } = require('../app/hub.js');
  const assistant = require('../app/assistant.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('assistant-guard-') }); await hub.state.init();
  // An older thread with a cli and a session but no provider: hub.thread() would migrate it and save.
  const old = { ...require('../app/threads.js').emptyThread({ project: '/tmp/x', machine: 'hub' }), cli: 'claude', sessions: [{ name: 's', role: 'lead', live: true }] };
  delete old.provider;
  await hub.save(old);
  const saves = []; const save = hub.state.save.bind(hub.state);
  hub.state.save = (t) => { saves.push(t.id); return save(t); };
  await assistant.guard(hub, old.id);
  assert.deepEqual(saves, []);
});


test('assistant reads omit aside conversations', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c);
    const secret = 'unique-private-aside-987';
    await editThread(c, t.id, (v) => { v.asides = [{ id: 'a', history: [{ reply: secret, graph: secret }] }]; });
    const listed = (await call({ action: 'threads' })).body;
    const detail = (await call({ action: 'thread', thread: t.id })).body;
    assert.ok(!JSON.stringify(listed).includes(secret));
    assert.ok(!JSON.stringify(detail).includes(secret));
  } finally { await close(c); }
});

test('assistant reads refresh local plan status like features', async () => {
  const { c, call } = await assistantFixture();
  try {
    const t = await thread(c);
    const { makeDir } = require('./helpers/server.js');
    const worktree = await makeDir('assistant-plan-');
    const dir = path.join(worktree, 'docs/plans/example');
    await fs.mkdir(dir, { recursive: true });
    const plan = path.join(dir, 'PLAN.md');
    await fs.writeFile(plan, 'status: planning\n');
    await editThread(c, t.id, (v) => { v.worktree = worktree; v.slug = 'example'; v.last_status = 'planning'; });
    assert.equal((await call({ action: 'thread', thread: t.id })).body.last_status, 'planning');
    await fs.writeFile(plan, 'status: implementing\n');
    assert.equal((await call({ action: 'threads' })).body.threads.find((v) => v.id === t.id).last_status, 'implementing');
    await editThread(c, t.id, (v) => { v.last_status = 'planning'; });
    assert.equal((await call({ action: 'thread', thread: t.id })).body.last_status, 'implementing');
    assert.equal((await api(c, '/features')).body.building.find((v) => v.id === t.id).status, 'building');
  } finally { await close(c); }
});


test('assistant recent filters before applying the 30 item limit', async () => {
  const routes = require('../app/routes.js');
  const helpers = require('../app/assistant.js');
  const originalList = routes.listThreads, originalOn = helpers.isOn;
  const target = { id: 'target', sessions: [], cards: [], queues: {} };
  routes.listThreads = async () => [target]; helpers.isOn = async () => true;
  const hub = {
    allThreads: async () => [{ assistant: true, id: 'assistant', sessions: [{ role: 'lead', live: true, name: 'lead' }] }],
    pollingThreads() { return this.allThreads(); },
    async threadSnapshot(id) { return id === target.id ? target : (await this.allThreads()).find((item) => item.id === id); },
    thread: async () => target,
    chat: async () => ({ items: [{ type: 'human', text: 'user' }, { type: 'assistant', text: 'reply' }, ...Array.from({ length: 31 }, () => ({ type: 'tool', text: 'tool' }))] }),
  };
  try {
    const result = await require('../app/assistant-actions.js').dispatch(hub, { calling_session: 'lead', action: 'thread', thread: 'target' });
    assert.deepEqual(result.recent.map((item) => item.text), ['user', 'reply']);
  } finally { routes.listThreads = originalList; helpers.isOn = originalOn; }
});

test('assistant recent filters at imported.at before the 30 item limit with timestamp fallbacks', async () => {
  const routes = require('../app/routes.js');
  const helpers = require('../app/assistant.js');
  const originalList = routes.listThreads, originalOn = helpers.isOn;
  const cutoff = '2026-04-01T12:00:00.000Z';
  const target = { id: 'target', sessions: [], cards: [], queues: {}, imported: { at: cutoff } };
  routes.listThreads = async () => [target]; helpers.isOn = async () => true;
  const older = Array.from({ length: 35 }, (_, i) => ({
    type: ['human', 'assistant', 'context'][i % 3],
    at: `2026-04-01T11:${String(i).padStart(2, '0')}:00.000Z`,
    text: `older-${i}`,
  }));
  let items = [
    ...older,
    { type: 'context', at: cutoff, text: 'exact' },
    { type: 'human', at: '2026-04-01T12:05:00.000Z', text: 'later' },
    { type: 'assistant', text: 'missing-at' },
    { type: 'human', at: 'not-a-date', text: 'invalid-at' },
    { type: 'tool', at: '2026-04-01T12:06:00.000Z', text: 'ignored-tool' },
  ];
  const hub = {
    allThreads: async () => [{ assistant: true, id: 'assistant', sessions: [{ role: 'lead', live: true, name: 'lead' }] }],
    pollingThreads() { return this.allThreads(); },
    async threadSnapshot(id) { return id === target.id ? target : (await this.allThreads()).find((item) => item.id === id); },
    thread: async () => target,
    chat: async () => ({ thread: target, items }),
  };
  try {
    const dispatch = require('../app/assistant-actions.js').dispatch;
    const filtered = await dispatch(hub, { calling_session: 'lead', action: 'thread', thread: 'target' });
    assert.deepEqual(filtered.recent.map((item) => item.text), ['exact', 'later', 'missing-at', 'invalid-at']);

    items = [
      ...older,
      { type: 'context', at: cutoff, text: 'exact' },
      ...Array.from({ length: 30 }, (_, i) => ({ type: 'human', at: `2026-04-01T13:${String(i).padStart(2, '0')}:00.000Z`, text: `later-${i}` })),
    ];
    const limited = await dispatch(hub, { calling_session: 'lead', action: 'thread', thread: 'target' });
    assert.equal(limited.recent.length, 30);
    assert.equal(limited.recent[0].text, 'later-0');
    assert.equal(limited.recent.at(-1).text, 'later-29');

    target.imported = { at: 'invalid-cutoff' };
    items = [...older, { type: 'human', at: '2026-04-01T12:05:00.000Z', text: 'later' }];
    const invalidCutoff = await dispatch(hub, { calling_session: 'lead', action: 'thread', thread: 'target' });
    assert.equal(invalidCutoff.recent.length, 30);
    assert.equal(invalidCutoff.recent[0].text, 'older-6');
    assert.equal(invalidCutoff.recent.at(-1).text, 'later');
  } finally { routes.listThreads = originalList; helpers.isOn = originalOn; }
});

test('restart starts a fresh assistant after first preflight fails', async () => {
  const c = await setup();
  try {
    await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    c.machine.preflightOk = false;
    const response = await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    assert.equal(response.status, 200);
    assert.equal(response.body.assistant, 'on');
    assert.ok(response.body.assistant_error);
    const id = (await api(c, '/assistant')).body.thread;
    const file = path.join(c.state, 'threads', `${id}.json`);
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).sessions.length, 0);
    c.machine.preflightOk = true;
    await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
    assert.equal((await api(c, `/threads/${id}/restart`, { method: 'POST', body: {} })).status, 201);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(saved.sessions.length, 1);
    assert.equal(saved.sent.find((m) => m.source === 'context').text, `[wc:context restart] Thread state:\n${JSON.stringify({ thread: id, title: 'Personal assistant', assistant: true })}`);
    assert.equal(c.machine.calls.filter((x) => x.path === '/v1/sessions').at(-1).body.prompt_role, 'assistant');
  } finally { await close(c); }
});

test('assistant actions exclude and refuse project lead threads', async () => {
  const { c, call } = await assistantFixture();
  try {
    const record = { ...require('../app/threads.js').emptyThread({ project: '/tmp/project', machine: 'hub' }), project_lead: true };
    await fs.writeFile(path.join(c.state, 'threads', `${record.id}.json`), JSON.stringify(record));
    for (const action of ['thread', 'message', 'press', 'restart', 'archive']) {
      const response = await call({ action, thread: record.id });
      assert.equal(response.status, 403); assert.match(response.body.error, /that's a project lead; talk to it directly/);
    }
    assert.equal((await call({ action: 'threads' })).body.threads.some((row) => row.id === record.id), false);
  } finally { await close(c); }
});

test('assistant settings reads, writes and authorization', async () => {
  const { c, call } = await assistantFixture();
  const set = (target, payload) => call({ action: 'setting', target, payload });
  const read = async () => (await api(c, '/settings')).body;
  try {
    const snapshot = await call({ action: 'settings' });
    assert.equal(snapshot.status, 200);
    for (const key of ['diagram_sensitivity', 'background', 'reserved_provider']) assert.ok(Object.hasOwn(snapshot.body, key));
    assert.equal(Object.hasOwn(snapshot.body, 'lesson_history'), false);
    assert.ok(Object.hasOwn((await call({ action: 'settings', include_history: true })).body, 'lesson_history'));
    for (const action of ['settings', 'setting']) await assert.rejects(() => require('../app/assistant-actions.js').run({}, { action }, {}), e => e.status === 403);
    for (const [target, payload, status] of [['preferences', { assistant: 'off' }, 403], ['preferences', { enter_to_send: true }, 400], ['preferences', {}, 400], ['unknown', {}, 400], ['', {}, 400], ['style', [], 400]]) assert.equal((await set(target, payload)).status, status);
    assert.equal((await set('preferences', { user_name: 'Test User' })).body.ok, true);
    assert.equal((await read()).user_name, 'Test User');
    const style = { ...(await read()).style, text: 'Use clear words.' };
    assert.equal((await set('style', style)).body.ok, true);
    assert.equal((await read()).style.text, style.text);
    assert.equal((await set('harness', { provider: 'claude', enabled: true })).body.ok, true);
    assert.equal((await read()).harnesses.claude, true);
    const added = await set('account-add', { provider: 'claude', name: 'Assistant test', plan: 'unknown' });
    assert.equal(added.body.ok, true); const id = added.body.result.id;
    assert.ok((await read()).accounts.some(a => a.id === id));
    assert.equal((await set('account-update', { id, name: 'Renamed' })).body.ok, true);
    assert.equal((await read()).accounts.find(a => a.id === id).name, 'Renamed');
    assert.equal((await set('account-remove', { id })).body.ok, true);
    assert.ok(!(await read()).accounts.some(a => a.id === id));
    assert.equal((await set('account-remove', { id: 'default-claude' })).body.ok, true);
    assert.equal((await set('account-restore', { id: 'default-claude' })).body.ok, true);
    assert.ok((await read()).accounts.some(a => a.id === 'default-claude'));
    assert.equal((await set('balancing', { lead_order: ['claude'] })).body.ok, true);
    assert.deepEqual((await read()).lead_order, ['claude']);
    const template = await set('template-create', { name: 'Test', role: 'worker', scope: 'all', switches: {}, text: 'Test text' });
    assert.equal(template.body.ok, true); const tid = template.body.result.id;
    assert.ok((await read()).templates.some(t => t.id === tid));
    assert.equal((await set('template-update', { id: tid, name: 'Changed' })).body.ok, true);
    assert.equal((await read()).templates.find(t => t.id === tid).name, 'Changed');
    assert.equal((await set('template-delete', { id: tid })).body.ok, true);
    assert.ok(!(await read()).templates.some(t => t.id === tid));
    const missing = await set('background', { action: 'opacity', opacity: 50 }); assert.equal(missing.status, 400);
    for (const revision of [undefined, -1, 1.2]) assert.equal((await set('background', { action: 'remove', revision })).status, 400);
    assert.equal((await set('background', { action: 'remove', revision: 9 })).status, 409);
    assert.equal((await api(c, '/settings/background')).body.revision, 0);
  } finally { await close(c); }
});

test('assistant diagram failure preserves machine results', async () => {
  const { c, call } = await assistantFixture();
  try {
    const result = await call({ action: 'setting', target: 'diagram-sensitivity', payload: { level: 'high' } });
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error, 'one or more machines did not update diagram sensitivity');
    assert.ok(result.body.result.machines.hub);
    assert.ok((await api(c, '/settings/diagram-sensitivity')).body.machines.hub);
  } finally { await close(c); }
});

test('assistant changes models, lessons and background with browser read-back', async () => {
  const { c, call } = await assistantFixture();
  const set = (target, payload) => call({ action: 'setting', target, payload });
  const read = async () => (await api(c, '/settings')).body;
  try {
    await fs.writeFile(c.modelsCache, JSON.stringify({ models: [{ slug: 'gpt-99-astra', visibility: 'list' }] }));
    assert.ok((await read()).heads_up.some(x => x.model === 'gpt-99-astra'));
    assert.equal((await set('models-heads-up', { action: 'skip', model: 'gpt-99-astra' })).body.ok, true);
    assert.ok(!(await read()).heads_up.some(x => x.model === 'gpt-99-astra'));
    assert.equal((await set('model', { provider: 'gpt', slot: 'heavy', model: 'custom-heavy' })).body.ok, true);
    assert.equal((await read()).models.gpt.heavy.model, 'custom-heavy');
    const settingsFile = path.join(c.state, 'settings.json');
    const data = JSON.parse(await fs.readFile(settingsFile));
    const date = new Date().toISOString();
    data.lessons.worker.push({ id: 'L123456', text: 'Original', saved_by: 'agent', saved_at: date });
    data.lesson_waiting.push({ wid: 'w', role: 'worker', text: 'Waiting', saved_by: 'agent', saved_at: date, received_at: date, source: 'file' });
    await fs.writeFile(settingsFile, JSON.stringify(data));
    assert.equal((await set('lessons-update', { role: 'worker', edits: [{ id: 'L123456', text: 'Edited' }], removals: [] })).body.ok, true);
    let state = await read(); assert.equal(state.lessons.worker[0].text, 'Edited');
    const vid = state.lesson_history.L123456.versions[0].vid;
    assert.equal((await set('lesson-restore', { role: 'worker', id: 'L123456', vid })).body.ok, true);
    assert.equal((await read()).lessons.worker[0].text, 'Original');
    assert.equal((await set('lesson-keep', { role: 'worker', id: 'L123456' })).body.ok, true);
    assert.ok((await read()).lessons.worker[0].kept_at);
    assert.equal((await set('lesson-waiting', { role: 'worker', wid: 'w', action: 'discard' })).body.ok, true);
    assert.equal((await read()).lesson_waiting.length, 0);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    const url = `${c.server.url}/api/settings/background/upload?revision=0&opacity=35`;
    const uploaded = await fetch(url, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin, 'content-type': 'image/png' }, body: png });
    assert.equal(uploaded.status, 200);
    assert.equal((await set('background', { action: 'opacity', opacity: 72 })).body.ok, true);
    let bg = (await api(c, '/settings/background')).body; assert.equal(bg.opacity, 72);
    assert.equal((await set('background', { action: 'remove', revision: bg.revision - 1 })).status, 409);
    assert.equal((await set('background', { action: 'remove', revision: bg.revision })).body.ok, true);
    bg = (await api(c, '/settings/background')).body; assert.equal(bg.image_id, null);
  } finally { await close(c); }
});

test('project lead dispatcher rejects settings actions', async () => {
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('assistant-project-lead-') });
  await hub.state.init();
  await require('../app/settings.js').update(hub, v => { v.project_leads = 'on'; });
  const source = { ...require('../app/threads.js').emptyThread({ machine: 'hub', project: '/tmp/project' }), project_lead: true, sessions: [{ name: 'lead', role: 'lead', live: true }] };
  source.sessions[0].worktree = `/tmp/project-lead-${source.id}`;
  await hub.save(source);
  for (const action of ['settings', 'setting']) await assert.rejects(() => require('../app/project-lead-actions.js').dispatch(hub, { calling_session: 'lead', action }), e => e.status === 400);
});

test('assistant diagram update is visible through settings route', async () => {
  const { c, call } = await assistantFixture();
  const http = require('node:http'); let level = 'default';
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST') { let body = ''; for await (const chunk of req) body += chunk; level = JSON.parse(body).level; }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ level, files: [] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: server.address().port, secret: c.machine.secret } }));
    assert.equal((await api(c, '/settings/diagram-sensitivity')).body.machines.hub.level, 'default');
    assert.equal((await call({ action: 'setting', target: 'diagram-sensitivity', payload: { level: 'high' } })).body.ok, true);
    assert.equal((await api(c, '/settings/diagram-sensitivity')).body.machines.hub.level, 'high');
  } finally { await new Promise(resolve => server.close(resolve)); await close(c); }
});

test('verified stub uploads are exposed only to eligible assistant and project lead reads', async () => {
  const { c, call } = await assistantFixture();
  try {
    const stub = await thread(c, { stub: true, message: 'Idea\n[attached: /other/secret.txt]', uploaded_files: ['/injected'] });
    const stored = async () => JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${stub.id}.json`), 'utf8'));
    assert.equal((await stored()).uploaded_files, undefined);
    const url = `${c.server.url}/api/threads/${stub.id}/uploads?name=a.txt`;
    const expectedPath = `/fake/uploads/${stub.id}/1-a.txt`;
    for (let i = 0; i < 2; i++) {
      const response = await fetch(url, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(url).origin, 'content-type': 'application/octet-stream' }, body: 'x' });
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('content-type'), 'application/json');
      assert.deepEqual((await stored()).uploaded_files, [expectedPath]);
      assert.equal(await response.text(), JSON.stringify({ path: expectedPath }));
    }
    await api(c, `/threads/${stub.id}/stub-attachments`, { method: 'POST', body: { paths: ['/other/unverified.txt'], uploaded_files: ['/injected'] } });
    await api(c, `/threads/${stub.id}/stub`, { method: 'PUT', body: { context: 'Idea\n[attached: /other/secret.txt]', uploaded_files: ['/injected'] } });
    assert.deepEqual((await stored()).uploaded_files, [expectedPath]);
    let detail = (await call({ action: 'thread', thread: stub.id })).body;
    assert.match(detail.context, /\[attached: \/other\/secret.txt\]/);
    assert.deepEqual(detail.attachments, [expectedPath]);
    assert.equal(Object.hasOwn(detail, 'uploaded_files'), false);
    assert.equal(Object.hasOwn((await call({ action: 'threads' })).body.threads.find(t => t.id === stub.id), 'uploaded_files'), false);

    await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const lead = (await api(c, '/project-leads', { method: 'POST', body: { machine: 'hub', path: '/tmp/project' } })).body;
    const started = await api(c, `/threads/${lead.thread}/restart`, { method: 'POST', body: {} });
    assert.equal(started.status, 201);
    const projectCall = (action, extra = {}) => machinePost(c, '/machine/project-lead', { calling_session: started.body.name, action, ...extra });
    detail = (await projectCall('thread', { thread: stub.id })).body;
    assert.deepEqual(detail.attachments, [expectedPath]);
    assert.match(detail.context, /Idea/);
    assert.equal(Object.hasOwn(detail, 'uploaded_files'), false);
    assert.equal(Object.hasOwn((await projectCall('threads')).body.threads.find(t => t.id === stub.id), 'uploaded_files'), false);
    const outside = await thread(c, { project: '/tmp/outside-project', message: 'outside' });
    await editThread(c, outside.id, t => { t.pr_url = 'https://example.com/private/pull/123'; });
    await editThread(c, stub.id, t => { t.context = `secret ${outside.id} https://example.com/private/pull/123`; t.uploaded_files.push(`/tmp/outside-project/${outside.id}`, 'https://example.com/private/pull/123', '/safe/file'); });
    detail = (await projectCall('thread', { thread: stub.id })).body;
    assert.equal(Object.hasOwn(detail, 'context'), false);
    assert.deepEqual(detail.attachments, [expectedPath, '/safe/file']);
    const normal = await thread(c, { message: 'normal' });
    await editThread(c, normal.id, t => { t.uploaded_files = ['/normal']; t.context = 'private'; });
    await editThread(c, stub.id, t => { t.sessions = [{ name: 'old-lead', role: 'lead', live: false, queue: [] }]; });
    for (const id of [stub.id, normal.id]) {
      for (const read of [call({ action: 'thread', thread: id }), projectCall('thread', { thread: id })]) {
        const body = (await read).body;
        for (const field of ['context', 'attachments', 'uploaded_files']) assert.equal(Object.hasOwn(body, field), false, `${id}: ${field}`);
      }
      for (const list of [(await call({ action: 'threads' })).body.threads, (await projectCall('threads')).body.threads]) {
        const row = list.find(t => t.id === id);
        for (const field of ['context', 'attachments', 'uploaded_files']) assert.equal(Object.hasOwn(row, field), false, `${id}: ${field}`);
      }
    }
  } finally { await close(c); }
});

test('saved source transitions record durable assistant notices through both write paths', async () => {
  const { State } = require('../app/state.js');
  const dir = await require('./helpers/server.js').makeDir('assistant-notices-');
  const state = new State(dir, () => Date.parse('2026-01-01T00:00:00Z'));
  await state.init();
  await state.saveSettings({ assistant: 'on' });
  const source = { id: 'notice-source', title: 'Source', project: '/project', cards: [{ id: 'baseline', kind: 'done' }], sessions: [] };
  await state.save(source);
  assert.equal((await state.thread(source.id))._assistant_notices.length, 0);
  source.cards.push({ id: 'done-2', kind: 'done' });
  await state.save(source);
  await state.updateThread(source.id, t => { t.cards.push({ id: 'q1', kind: 'question', title: 'Choose' }, { id: 'q2', kind: 'needs', title: 'Help' }); });
  let saved = await state.thread(source.id);
  assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Lead posted Done', 'Choose and 1 more']);
  await state.updateThread(source.id, t => { t.cards[1].title = 'rewritten'; });
  await state.saveSettings({ assistant: 'off' });
  await state.updateThread(source.id, t => { t.cards.push({ id: 'off', kind: 'done' }); });
  await state.saveSettings({ assistant: 'on' });
  await state.updateThread(source.id, t => { t.cards.push({ id: 'done-3', kind: 'done' }); });
  saved = await state.thread(source.id);
  assert.equal(saved._assistant_notices.length, 3);
  assert.equal(new Set(saved._assistant_notices.map(n => n.id)).size, 3);
  await state.updateThread(source.id, t => { t.archived = true; });
  assert.equal((await new State(dir).thread(source.id))._assistant_notices.length, 3);
});

test('waiting categories, failures, replayed needs and pause episodes are recorded once', async () => {
  const { State } = require('../app/state.js');
  const dir = await require('./helpers/server.js').makeDir('assistant-notice-episodes-');
  const state = new State(dir, () => Date.parse('2026-01-01T00:00:00Z'));
  await state.init(); await state.saveSettings({ assistant: 'on' });
  await state.save({ id: 'episodes', title: 'Episodes', cards: [], sessions: [] });
  const edit = fn => state.updateThread('episodes', fn);
  await edit(t => { t.sessions.push({ name: 'lead', role: 'lead', live: true, status: 'waiting', waiting_reason: 'no account has room' }); });
  await edit(t => { t.sessions[0].waiting_reason = 'GPT is left out in Settings'; });
  await edit(t => { t.sessions[0].waiting_until = '2026-01-02'; });
  await edit(t => { t.sessions[0].waiting_reason = 'No enabled provider in this role’s provider ladder in Settings → Models'; });
  await edit(t => { Object.assign(t.sessions[0], { live: false, status: 'failed', unanswered_start: {} }); });
  await edit(t => { t.cards.push({ id: 'a', kind: 'needs', reason: 'startup_stuck', title: 'Stuck' }, { id: 'b', kind: 'question', title: 'Choose' }); });
  await edit(t => { t.cards = []; });
  await edit(t => { t.cards.push({ id: 'a', kind: 'needs', reason: 'startup_stuck', title: 'Stuck' }); });
  await edit(t => { Object.assign(t.sessions[0], { live: true, status: 'running', limited_until: '2026-01-02' }); });
  await edit(t => { t.sessions[0].limited_until = '2026-01-03'; });
  await edit(t => { delete t.sessions[0].limited_until; });
  await edit(t => { t.sessions[0].limited_until = '2026-01-04'; });
  assert.deepEqual((await state.thread('episodes'))._assistant_notices.map(n => n.text), [
    'Lead is waiting to start', 'Provider is left out in Settings', 'Check provider settings in Models', "Couldn't confirm the lead started", 'Choose',
  ]);
});

test('assistant chat projects archived source notices and public records hide storage', async () => {
  const c = await freshSetup();
  try {
    const source = await thread(c);
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistant = (await api(c, '/assistant')).body.thread;
    const file = path.join(c.state, 'threads', `${source.id}.json`);
    const { State } = require('../app/state.js');
    const { canonical, record } = require('../app/completion-merges.js');
    const pr_url = 'https://github.com/o/r/pull/42', head = 'a'.repeat(40);
    let now = Date.parse('2026-01-01T00:00:00Z');
    await c.server.stop();
    const state = new State(c.state, () => now++);
    await state.updateThread(source.id, t => { t.cards.push({ id: 'notice-done', kind: 'done', pr_url, head }); });
    const merged = await state.thread(source.id);
    record(merged, canonical(merged), [{ pr_url, state: 'MERGED', head }]);
    await state.save(merged);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(stored._assistant_notices.length, 2);
    assert.ok(stored._completion_evidence['done:notice-done'].merged);
    await state.updateThread(source.id, t => { t.archived = true; });
    c.server = await require('./helpers/server.js').startServer({ stateDir: c.state, env: { WHEELCHAIR_MODELS: c.models, WHEELCHAIR_MODELS_CACHE: c.modelsCache } });
    const chat = (await api(c, `/threads/${assistant}/chat`)).body;
    const notices = chat.items.filter(i => i.type === 'notice' && i.thread === source.id);
    assert.deepEqual(notices.map(n => n.text), ['Lead posted Done', 'Pull request merged']);
    assert.deepEqual(notices.map(n => n.id), stored._assistant_notices.map(n => n.id));
    for (const route of ['/threads', '/threads?view=list', `/threads/${source.id}/chat`]) {
      const response = await api(c, route);
      assert.equal(response.status, 200, route);
      assert.doesNotMatch(JSON.stringify(response.body), /_assistant_notice|_completion_/, route);
    }
  } finally { await close(c); }
});

test('settings lock orders admission and concurrent source saves retain both histories', async () => {
  const { State } = require('../app/state.js');
  const dir = await require('./helpers/server.js').makeDir('assistant-notice-lock-');
  const state = new State(dir);
  await state.init(); await state.saveSettings({ assistant: 'on' });
  for (const id of ['one', 'two']) await state.save({ id, title: id, cards: [], sessions: [] });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let entered;
  const acquired = new Promise(resolve => { entered = resolve; });
  const setting = state.updateSettings(async () => { entered(); await gate; return { assistant: 'off' }; });
  await acquired;
  const writes = ['one', 'two'].map(id => state.updateThread(id, t => { t.cards.push({ kind: 'done', id: `${id}-off` }); }));
  release(); await setting; await Promise.all(writes);
  assert.deepEqual((await state.thread('one'))._assistant_notices, []);
  await state.saveSettings({ assistant: 'on' });
  await Promise.all(['one', 'two'].map(id => state.updateThread(id, t => { t.cards.push({ kind: 'done', id: `${id}-on` }); })));
  for (const id of ['one', 'two']) assert.equal((await state.thread(id))._assistant_notices.length, 1);
});

test('notice boundaries exclude unopened stubs, coordinators and handoff imports', async () => {
  const { State } = require('../app/state.js');
  const dir = await require('./helpers/server.js').makeDir('assistant-boundaries-');
  let now = Date.parse('2026-01-01T00:00:00Z');
  const state = new State(dir, () => now);
  await state.init(); await state.saveSettings({ assistant: 'on' });
  await state.save({ id: 'stub', stub: true, cards: [], sessions: [] });
  await state.updateThread('stub', t => { t.cards.push({ id: 'stub-need', kind: 'needs', title: 'Old' }); });
  assert.deepEqual((await state.thread('stub'))._assistant_notices, []);
  await state.updateThread('stub', t => { t.sessions.push({ name: 'lead', role: 'lead', live: true }); t.cards.push({ id: 'opened', kind: 'needs', title: 'Opened' }); });
  assert.deepEqual((await state.thread('stub'))._assistant_notices.map(n => n.text), ['Opened']);
  await state.save({ id: 'coordinator', package: {}, cards: [], sessions: [] });
  await state.updateThread('coordinator', t => { t.cards.push({ id: 'coord-done', kind: 'done' }, { id: 'roadmap', kind: 'question', title: 'Roadmap' }); });
  assert.deepEqual((await state.thread('coordinator'))._assistant_notices.map(n => n.text), ['Roadmap']);
  await state.save({ id: 'member', package_of: 'coordinator', cards: [], sessions: [] });
  await state.updateThread('member', t => { t.cards.push({ id: 'done', kind: 'done', pr_url: 'https://example.com/pr' }); });
  await state.updateThread('member', t => { t.merge_noticed_url = 'https://example.com/pr'; t.cards.push({ id: 'merged', kind: 'merged' }); });
  assert.deepEqual((await state.thread('member'))._assistant_notices.map(n => n.text), ['Lead posted Done']);
  await state.save({ id: 'import', imported: { stage: 'done', at: '2026-01-01T00:00:00Z' }, cards: [{ id: 'old', kind: 'done', at: '2025-01-01T00:00:00Z' }], sessions: [] });
  await state.updateThread('import', t => { t.cards.push({ id: 'stale', kind: 'done', at: '2025-12-01T00:00:00Z' }); });
  await state.updateThread('import', t => { t.cards.push({ id: 'new', kind: 'done', at: '2026-01-02T00:00:00Z' }); });
  await state.updateThread('import', t => { t.handoff_op = { kind: 'advance' }; });
  await state.updateThread('import', t => { t.cards.push({ id: 'imported', kind: 'done', at: '2026-01-03T00:00:00Z' }); t.sessions.push({ name: 'imported-lead', role: 'lead', status: 'waiting' }); });
  await state.updateThread('import', t => { delete t.handoff_op; });
  assert.deepEqual((await state.thread('import'))._assistant_notices.map(n => n.text), ['Lead posted Done']);
  await state.updateThread('member', t => { t.sessions.push({ name: 'pause', role: 'lead', live: true, limited_until: '2026-01-02' }); });
  now = Date.parse('2026-01-03T00:00:00Z');
  await state.updateThread('member', t => { t.sessions[0].limited_until = '2026-01-04'; });
  await state.updateThread('member', t => { delete t.sessions[0].limited_until; });
  await state.updateThread('member', t => { t.sessions[0].limited_until = '2026-01-05'; });
  assert.equal((await state.thread('member'))._assistant_notices.filter(n => n.text.includes('usage limit')).length, 0);
});

test('assistant chat retains notices across hub restart while busy or stopped', async () => {
  const c = await freshSetup();
  try {
    const source = await thread(c);
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistant = (await api(c, '/assistant')).body.thread;
    const { State } = require('../app/state.js');
    const state = new State(c.state);
    await c.server.stop();
    await state.updateThread(assistant, t => { t.sessions[0].live = true; t.sessions[0].turn_ended = false; });
    await state.updateThread(source.id, t => { t.cards.push({ id: 'busy', kind: 'done' }); });
    c.server = await require('./helpers/server.js').startServer({ stateDir: c.state, env: { WHEELCHAIR_MODELS: c.models, WHEELCHAIR_MODELS_CACHE: c.modelsCache } });
    let chat = (await api(c, `/threads/${assistant}/chat`)).body;
    assert.equal(chat.items.filter(i => i.type === 'notice').length, 1);
    await c.server.stop();
    await state.updateThread(assistant, t => { t.sessions[0].live = false; t.sessions[0].status = 'stopped'; });
    await state.updateThread(source.id, t => { t.cards.push({ id: 'stopped', kind: 'done' }); });
    c.server = await require('./helpers/server.js').startServer({ stateDir: c.state, env: { WHEELCHAIR_MODELS: c.models, WHEELCHAIR_MODELS_CACHE: c.modelsCache } });
    chat = (await api(c, `/threads/${assistant}/chat`)).body;
    assert.equal(chat.items.filter(i => i.type === 'notice').length, 2);
  } finally { await close(c); }
});

test('sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy', async (t) => {
  const c = await setup();
  try {
    const balancer = require('../app/balancer.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const { Hub } = require('../app/hub.js');
    const hub = new Hub({ stateDir: c.state });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];

    let mode = 'initial-signin';
    t.mock.method(balancer, 'choose', async (_hub, _thread, role) => {
      if (role !== 'lead') return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
      if (mode === 'initial-signin' || mode === 'later-signin') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'generic-wait') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: null, disproved: false, signedIn: [] },
        };
      }
      return {
        provider: 'claude',
        account: { id: 'default-claude', provider: 'claude', name: 'default' },
        slot: 'heavy',
      };
    });

    // (13a) Assistant opt-out: assistant off emits no sign-in notice.
    const optedOut = threads.emptyThread({ project: '/tmp/signin-optout', machine: 'hub' });
    await hub.save(optedOut);
    await hub.withThread(optedOut.id, async () => {
      await sessions.startSession(hub, await hub.thread(optedOut.id), { role: 'lead', brief: '', tier: 'top' });
    });
    assert.equal(((await hub.thread(optedOut.id))._assistant_notices || []).length, 0);

    // Turn assistant on.
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistantId = (await api(c, '/assistant')).body.thread;

    // (3a) Initial diagnosis replaces generic waiting notice.
    const initialThread = threads.emptyThread({ project: '/tmp/signin-initial', machine: 'hub' });
    await hub.save(initialThread);
    await hub.withThread(initialThread.id, async () => {
      await sessions.startSession(hub, await hub.thread(initialThread.id), { role: 'lead', brief: '', tier: 'top' });
    });
    const initialNotices = (await hub.thread(initialThread.id))._assistant_notices;
    assert.equal(initialNotices.length, 1);
    assert.match(initialNotices[0].text, /Settings → AI providers → Accounts → Sign in/);
    assert.equal(initialNotices.some(n => n.text === 'Lead is waiting to start'), false);

    // (3b) Later diagnosis on already-waiting thread adds its own notice.
    mode = 'generic-wait';
    const laterThread = threads.emptyThread({ project: '/tmp/signin-later', machine: 'hub' });
    await hub.save(laterThread);
    await hub.withThread(laterThread.id, async () => {
      await sessions.startSession(hub, await hub.thread(laterThread.id), { role: 'lead', brief: '', tier: 'top' });
    });
    assert.deepEqual((await hub.thread(laterThread.id))._assistant_notices.map(n => n.text), ['Lead is waiting to start']);
    mode = 'later-signin';
    await sessions.retryWaiting(hub);
    const laterNotices = (await hub.thread(laterThread.id))._assistant_notices;
    assert.equal(laterNotices.length, 2);
    assert.equal(laterNotices[0].text, 'Lead is waiting to start');
    assert.match(laterNotices[1].text, /Settings → AI providers → Accounts → Sign in/);

    // (13b) Public payload privacy: waiting_for_sign_in true (including dismissed), private sign_in_request omitted.
    const cardId = (await hub.thread(initialThread.id)).sessions[0].sign_in_request.card_id;
    await hub.dismiss(initialThread.id, cardId);
    const chatRes = (await api(c, `/threads/${initialThread.id}/chat`)).body;
    assert.equal(chatRes.thread.sessions[0].waiting_for_sign_in, true);
    assert.equal(Object.hasOwn(chatRes.thread.sessions[0], 'sign_in_request'), false);
    const listRes = (await api(c, '/threads')).body.threads.find(t => t.id === initialThread.id);
    assert.equal(listRes.sessions[0].waiting_for_sign_in, true);
    assert.equal(Object.hasOwn(listRes.sessions[0], 'sign_in_request'), false);
    const leanRes = (await api(c, '/threads?view=list')).body.threads.find(t => t.id === initialThread.id);
    assert.equal(Object.hasOwn(leanRes.sessions[0], 'sign_in_request'), false);
    const agentsRes = (await api(c, '/agents')).body.leads.find(l => l.thread_id === initialThread.id);
    assert.equal(agentsRes.session.waiting_for_sign_in, true);
    assert.equal(Object.hasOwn(agentsRes.session, 'sign_in_request'), false);

    // (12) Assistant restart keeps old cards open, preserves the new sign-in request, and emits no assistant notice.
    await hub.withThread(assistantId, async () => {
      const current = await hub.thread(assistantId);
      for (const s of current.sessions.filter(s => s.live)) {
        s.live = false; s.status = 'stopped';
      }
      current.cards.push({ id: 'old-q', kind: 'question', question: 'Old?', answered: false });
      await hub.save(current);
    });
    mode = 'initial-signin';
    await hub.restartLead(assistantId);
    const afterAssistant = await hub.thread(assistantId);
    const oldQuestion = afterAssistant.cards.find(x => x.id === 'old-q');
    assert.equal(oldQuestion.answered, false);
    assert.equal(oldQuestion.retracted_at, undefined);
    assert.equal(oldQuestion.retracted_note, undefined);
    const newAssistantReq = afterAssistant.sessions.at(-1).sign_in_request;
    assert.ok(newAssistantReq?.card_id);
    assert.equal(afterAssistant.cards.find(x => x.id === newAssistantReq.card_id).retracted_at, undefined);
    assert.equal((afterAssistant._assistant_notices || []).length, 0);
  } finally { await close(c); }
});

test('sign-in notices: a sign-in card and another needs card in one save get their own notices, once', () => {
  const { derive } = require('../app/assistant-notices.js');
  const body = 'Sign in to Claude (work) on hearth in Settings → AI providers → Accounts → Sign in, then this lead starts on its own.';
  const before = { id: 'thr-1', title: 'T', cards: [], sessions: [] };
  const after = {
    id: 'thr-1', title: 'T',
    cards: [
      { id: 'c-signin', kind: 'needs', title: 'Sign in to Claude', body, waiting_session: 'lead-1', blocker_type: 'sign_in' },
      { id: 'c-perm', kind: 'needs', title: 'Permission needed', reason: 'permission_prompt' },
    ],
    sessions: [{ name: 'lead-1', role: 'lead', status: 'waiting', waiting_reason: 'no account has room' }],
  };
  derive(before, after, true, Date.now());
  const texts = after._assistant_notices.map((n) => n.text);
  assert.equal(texts.length, 2);
  assert.ok(texts.includes(body), 'sign-in notice carries the full card body');
  assert.ok(texts.includes('Permission needed'), 'other need has its own normal notice');
  assert.equal(texts.includes('Lead is waiting to start'), false);
  const first = JSON.stringify(after._assistant_notices);
  // Retry: the same cards are already stored, so a later save adds nothing.
  const retry = JSON.parse(JSON.stringify(after));
  derive(after, retry, true, Date.now() + 1000);
  assert.equal(JSON.stringify(retry._assistant_notices), first);
});

test('completion notices are scoped, ordered and do not backfill after opt-out', () => {
  const notices = require('../app/assistant-notices');
  const completions = require('../app/completion-merges');
  const url = 'https://github.com/o/r/pull/42';
  const base = { id: 'source', cards: [], sessions: [] };
  const first = structuredClone(base);
  first.cards.push({ kind: 'done', id: 'one', pr_url: url, head: 'a', at: '2026-01-01T00:00:00Z' });
  const snap = completions.canonical(first);
  completions.record(first, snap, [{ pr_url: url, state: 'OPEN', head: 'a' }]);
  notices.derive(base, first, true, 1);
  assert.deepEqual(first._assistant_notices.map(n => n.text), ['Lead posted Done']);
  const next = structuredClone(first);
  next.cards[0].replaced = true;
  next._completion_pending = [snap];
  next.cards.push({ kind: 'done', id: 'two', pr_url: url, head: 'b', at: '2026-01-02T00:00:00Z' });
  completions.record(next, snap, [{ pr_url: url, state: 'MERGED', head: 'a' }]);
  notices.derive(first, next, true, 2);
  assert.deepEqual(next._assistant_notices.map(n => n.text), ['Lead posted Done', 'Pull request merged for earlier work (o/r#42) · Done now', 'Lead posted Done']);
  const disabled = structuredClone(next);
  const current = completions.canonical(disabled);
  completions.record(disabled, current, [{ pr_url: url, state: 'MERGED', head: 'b' }]);
  notices.derive(next, disabled, false, 3);
  const enabled = structuredClone(disabled);
  notices.derive(disabled, enabled, true, 4);
  assert.deepEqual(enabled._assistant_notices, next._assistant_notices);
});

test('package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy', async () => {
  const { Hub } = require('../app/hub.js');
  const packages = require('../app/packages.js');
  const notices = require('../app/assistant-notices.js');
  const completions = require('../app/completion-merges.js');
  const dir = await require('./helpers/server.js').makeDir('assistant-package-notices-');

  const prUrl = 'https://github.com/o/r/pull/101';
  const head = 'a'.repeat(40);
  const makeMergedMember = (id, coordinatorId, itemId) => {
    const t = {
      id, title: `Member ${id}`, project: '/srv/proj', package_of: coordinatorId, package_item: itemId,
      cards: [{ id: `done-${id}`, kind: 'done', pr_url: prUrl, head, at: '2026-02-01T00:00:00.000Z' }],
      sessions: [],
    };
    const snap = completions.canonical(t);
    completions.record(t, snap, [{ pr_url: prUrl, state: 'MERGED', head }]);
    return t;
  };

  // (1) New finish & (7) existing member notice
  let now = Date.parse('2026-02-01T00:00:00.000Z');
  const hub1 = new Hub({ stateDir: dir, now: () => now });
  await hub1.init();
  await hub1.state.saveSettings({ assistant: 'on' });
  await hub1.save({
    id: 'coord-1', title: 'Package One', project: '/srv/proj',
    package: { created_at: '2026-02-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'Part A', scope: 's', needs: [], thread: 'mem-1' }], finished_at: null },
    cards: [], sessions: [],
  });
  await hub1.save({ id: 'mem-1', title: 'Part A', project: '/srv/proj', package_of: 'coord-1', package_item: 'a', cards: [], sessions: [] });
  await hub1.updateThread('mem-1', (t) => {
    t.cards.push({ id: 'done-1', kind: 'done', pr_url: prUrl, head, at: '2026-02-01T00:01:00.000Z' });
    completions.record(t, completions.canonical(t), [{ pr_url: prUrl, state: 'MERGED', head }]);
  });
  await packages.reconcileCoordinator(hub1, 'coord-1');
  const coord1 = await hub1.thread('coord-1');
  const firstFinishAt = coord1.package.finished_at;
  assert.ok(firstFinishAt);
  assert.deepEqual(coord1._assistant_notices.map(n => n.text), ['Package finished']);
  const mem1 = await hub1.thread('mem-1');
  assert.deepEqual(mem1._assistant_notices.map(n => n.text), ['Pull request merged']);

  // (3) Re-finish: reopen -> retract -> fresh timestamp & notice even within the same clock tick
  await hub1.updateThread('mem-1', (t) => {
    t.cards.push({ id: 'prog-1', kind: 'progress', stage: 'build', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-02-01T00:02:00.000Z' });
  });
  await packages.reconcileCoordinator(hub1, 'coord-1');
  assert.equal((await hub1.thread('coord-1')).package.finished_at, null);
  await hub1.updateThread('mem-1', (t) => {
    t.cards[1].retracted_at = '2026-02-01T00:03:00.000Z';
  });
  await packages.reconcileCoordinator(hub1, 'coord-1');
  const coord1Refinish = await hub1.thread('coord-1');
  assert.ok(coord1Refinish.package.finished_at && coord1Refinish.package.finished_at !== firstFinishAt);
  assert.deepEqual(coord1Refinish._assistant_notices.map(n => n.text), ['Package finished', 'Package finished']);

  // Non-reconciliation finished_at write (e.g. handoff import/advance) emits no package finish notice
  await hub1.save({
    id: 'coord-non-reconcile', title: 'Imported Pkg', project: '/srv/proj',
    package: { created_at: '2026-02-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, items: [], finished_at: null },
    cards: [], sessions: [],
  });
  await hub1.updateThread('coord-non-reconcile', (t) => {
    t.package.finished_at = '2026-02-01T00:04:00.000Z';
  });
  assert.deepEqual((await hub1.thread('coord-non-reconcile'))._assistant_notices, []);

  // (6) Closing replay leaves the existing package notices alone.
  await hub1.updateThread('coord-1', t => {
    t.sessions.push({ name: 'wc-coord-1-lead', role: 'lead', live: true });
  });
  const closing = {
    thread_id: 'coord-1', session: 'wc-coord-1-lead', delivery_id: 'close-1',
    kind: 'package_done', title: 'Done', shipped: ['A'],
  };
  await assert.rejects(() => hub1.acceptCard(closing), /finished_at is required/);
  await assert.rejects(() => hub1.acceptCard({ ...closing, finished_at: firstFinishAt }), /refresh package status/);
  closing.finished_at = coord1Refinish.package.finished_at;
  await hub1.acceptCard(closing);
  assert.equal((await hub1.acceptCard(closing)).duplicate, true);
  assert.equal((await hub1.thread('coord-1'))._assistant_notices.length, 2);
  assert.equal(packages.hasClosing(await hub1.thread('coord-1')), true);

  // (2) Stopped with unopened work -> no finish; then truly finished stopped package -> 'Package stopped'
  await hub1.save({
    id: 'coord-stopped', title: 'Stopped Pkg', project: '/srv/proj',
    package: {
      created_at: '2026-02-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, stopped_at: '2026-02-01T00:01:00.000Z',
      items: [{ id: 'a', title: 'A', scope: 's', needs: [], thread: 'mem-s1' }, { id: 'b', title: 'B', scope: 's', needs: [], thread: null }],
      finished_at: null,
    },
    cards: [], sessions: [],
  });
  await hub1.save(makeMergedMember('mem-s1', 'coord-stopped', 'a'));
  await packages.reconcileCoordinator(hub1, 'coord-stopped');
  const stoppedUnfinished = await hub1.thread('coord-stopped');
  assert.equal(stoppedUnfinished.package.finished_at, null);
  assert.deepEqual(stoppedUnfinished._assistant_notices, []);
  await hub1.updateThread('coord-stopped', (t) => {
    t.package.items = [{ id: 'a', title: 'A', scope: 's', needs: [], thread: 'mem-s1' }];
  });
  await packages.reconcileCoordinator(hub1, 'coord-stopped');
  const stoppedFinished = await hub1.thread('coord-stopped');
  assert.ok(stoppedFinished.package.finished_at);
  assert.deepEqual(stoppedFinished._assistant_notices.map(n => n.text), ['Package stopped']);

  // (4) Disabled interval: no backfill when assistant is turned back on
  await hub1.state.saveSettings({ assistant: 'off' });
  await hub1.save({
    id: 'coord-off', title: 'Off Pkg', project: '/srv/proj',
    package: { created_at: '2026-02-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 's', needs: [], thread: 'mem-off' }], finished_at: null },
    cards: [], sessions: [],
  });
  await hub1.save(makeMergedMember('mem-off', 'coord-off', 'a'));
  await packages.reconcileCoordinator(hub1, 'coord-off');
  assert.ok((await hub1.thread('coord-off')).package.finished_at);
  assert.deepEqual((await hub1.thread('coord-off'))._assistant_notices, []);
  await hub1.state.saveSettings({ assistant: 'on' });
  await hub1.updateThread('coord-off', (t) => { t.title = 'Off Pkg Updated'; });
  assert.deepEqual((await hub1.thread('coord-off'))._assistant_notices, []);

  // (8) Public privacy: privateFields includes _package_reconcile and package object has no private fields
  assert.equal(packages.privateFields.has('_package_reconcile'), true);
  assert.equal('_package_reconcile' in coord1Refinish.package, false);
  await hub1.close();

  // (5) Historical startup: valid historical finish kept with no notice; stale historical finish cleared
  const dir2 = await require('./helpers/server.js').makeDir('assistant-package-startup-');
  const hub2Pre = new Hub({ stateDir: dir2 });
  await hub2Pre.state.init();
  await hub2Pre.state.saveSettings({ assistant: 'on' });
  const writeLegacy = record => fs.writeFile(hub2Pre.state.threadPath(record.id), JSON.stringify(record));
  const historicalFinish = '2026-02-01T00:01:00.000Z';
  await writeLegacy({
    id: 'hist-valid', title: 'Valid Historical', project: '/srv/proj',
    package: { created_at: '2026-01-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 's', needs: [], thread: 'hist-m1' }], finished_at: historicalFinish },
    cards: [], sessions: [],
  });
  await writeLegacy(makeMergedMember('hist-m1', 'hist-valid', 'a'));
  await writeLegacy({
    id: 'hist-stale', title: 'Stale Historical', project: '/srv/proj',
    package: { created_at: '2026-01-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 's', needs: [], thread: 'hist-m2' }], finished_at: historicalFinish },
    cards: [], sessions: [],
  });
  const staleMember = makeMergedMember('hist-m2', 'hist-stale', 'a');
  staleMember.cards.push({ id: 'stale-pv', kind: 'post_verify', state: 'finished', at: '2026-02-02T00:00:00.000Z' });
  await writeLegacy(staleMember);
  for (const [id, finishedAt] of [['hist-pending', historicalFinish], ['hist-unstamped', null]]) {
    const member = makeMergedMember(`${id}-member`, id, 'a');
    if (finishedAt) delete member._completion_evidence;
    await writeLegacy(member);
    await writeLegacy({
      id, title: id, project: '/srv/proj', cards: [], sessions: [],
      package: { rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 's', needs: [], thread: member.id }], finished_at: finishedAt },
    });
  }
  await hub2Pre.close();

  const hub2 = new Hub({ stateDir: dir2 });
  hub2.pollMerged = async () => {};
  await hub2.init();
  const histValid = await hub2.thread('hist-valid');
  assert.equal(histValid.package.finished_at, historicalFinish);
  assert.deepEqual(histValid._assistant_notices, []);
  const histStale = await hub2.thread('hist-stale');
  assert.equal(histStale.package.finished_at, null);
  assert.deepEqual(histStale._assistant_notices, []);
  const staleStates = packages.itemStates(histStale, new Map((await hub2.allThreads()).map(t => [t.id, t])));
  assert.equal(staleStates[0].state, 'open');
  assert.equal(staleStates[0].stage, 'awaiting_done');
  const unstamped = await hub2.thread('hist-unstamped');
  assert.ok(unstamped.package.finished_at);
  assert.deepEqual(unstamped._assistant_notices, []);
  const pending = await hub2.thread('hist-pending');
  assert.equal(pending.package.finished_at, null);
  await hub2.updateThread('hist-pending-member', t => {
    completions.record(t, completions.canonical(t), [{ pr_url: prUrl, state: 'MERGED', head }]);
  });
  await packages.reconcileCoordinator(hub2, 'hist-pending');
  const recovered = await hub2.thread('hist-pending');
  assert.equal(recovered.package.finished_at, historicalFinish);
  assert.deepEqual(recovered._assistant_notices, []);
  // Ensure direct derive never creates a notice on restored finish
  const restored = structuredClone(histValid);
  restored._package_reconcile = { restored_finish_at: historicalFinish };
  notices.derive({ ...histValid, package: { ...histValid.package, finished_at: null } }, restored, true, Date.now());
  assert.deepEqual(restored._assistant_notices, []);
  await hub2.close();
});

test('assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback', async () => {
  const { createNoticeIndex } = require('../app/assistant-notices.js');
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const child of Object.values(value)) deepFreeze(child);
      Object.freeze(value);
    }
    return value;
  };
  const assistantThread = deepFreeze({ id: 'assistant-main', assistant: true, machine: 'hub', sessions: [], cards: [], pinned: {}, queues: {} });
  const sourceA = deepFreeze({
    id: 'source-a',
    machine: 'hub',
    _assistant_notices: [{ type: 'notice', id: 'n1', at: '2026-01-01T00:00:01.000Z', text: 'Lead posted Done', title: 'Alpha' }],
  });
  let allThreadsCalls = 0;
  const hub = {
    now: () => 1_000,
    transcripts: new Map(),
    threadSnapshot: async () => assistantThread,
    allThreads: async () => { allThreadsCalls++; return [assistantThread, sourceA]; },
    state: { settings: async () => null },
  };
  const cache = new ChatResponseCache();
  const noticeIndex = createNoticeIndex();

  // Unseeded fallback: scans allThreads and never returns 304
  const unseeded1 = await conditionalChat(hub, 'assistant-main', { cache, noticeIndex });
  assert.equal(unseeded1.status, 200);
  assert.equal(allThreadsCalls, 1);
  assert.deepEqual(JSON.parse(unseeded1.bodyBytes.toString('utf8')).items.map((n) => n.id), ['n1']);
  const unseeded2 = await conditionalChat(hub, 'assistant-main', { ifNoneMatch: unseeded1.etag, cache, noticeIndex });
  assert.equal(unseeded2.status, 200, 'unseeded notice index must use conservative no-304 fallback');
  assert.equal(allThreadsCalls, 2);

  // Seeded index: zero allThreads calls on miss or 304 hit
  noticeIndex.seed([assistantThread, sourceA]);
  allThreadsCalls = 0;
  const seeded1 = await conditionalChat(hub, 'assistant-main', { cache, noticeIndex });
  assert.equal(seeded1.status, 200);
  assert.equal(allThreadsCalls, 0);
  assert.deepEqual(JSON.parse(seeded1.bodyBytes.toString('utf8')).items.map((n) => n.id), ['n1']);
  const seededHit = await conditionalChat(hub, 'assistant-main', { ifNoneMatch: seeded1.etag, cache, noticeIndex });
  assert.equal(seededHit.status, 304);
  assert.equal(allThreadsCalls, 0);

  // Unrelated write with identical notices does not invalidate assistant 304
  assert.equal(noticeIndex.onThreadWrite({ ...sourceA, title: 'Renamed without notice change' }), false);
  assert.equal((await conditionalChat(hub, 'assistant-main', { ifNoneMatch: seeded1.etag, cache, noticeIndex })).status, 304);

  // Cross-thread write adding a notice invalidates assistant 304
  const sourceB = {
    id: 'source-b',
    _assistant_notices: [{ type: 'notice', id: 'n2', at: '2026-01-01T00:00:02.000Z', text: 'Pull request merged', title: 'Beta' }],
  };
  assert.equal(noticeIndex.onThreadWrite(sourceB), true);
  const afterAdd = await conditionalChat(hub, 'assistant-main', { ifNoneMatch: seeded1.etag, cache, noticeIndex });
  assert.equal(afterAdd.status, 200);
  assert.deepEqual(JSON.parse(afterAdd.bodyBytes.toString('utf8')).items.map((n) => n.id), ['n1', 'n2']);
  assert.equal((await conditionalChat(hub, 'assistant-main', { ifNoneMatch: afterAdd.etag, cache, noticeIndex })).status, 304);

  // Thread deletion removes its notices and invalidates assistant 304
  assert.equal(noticeIndex.onThreadDelete('source-a'), true);
  const afterDelete = await conditionalChat(hub, 'assistant-main', { ifNoneMatch: afterAdd.etag, cache, noticeIndex });
  assert.equal(afterDelete.status, 200);
  assert.deepEqual(JSON.parse(afterDelete.bodyBytes.toString('utf8')).items.map((n) => n.id), ['n2']);
  assert.equal(allThreadsCalls, 0);
});

test('assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive', async () => {
  const { createNoticeIndex } = require('../app/assistant-notices.js');
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const noticeIndex = createNoticeIndex();
  const cache = new ChatResponseCache();

  const assistantThread = Object.freeze({ id: 'assistant-main', assistant: true, machine: 'hub', sessions: [], cards: [], pinned: {}, queues: {} });
  let liveSnapshot = Object.freeze([
    { id: 't-keep', _assistant_notices: [{ type: 'notice', id: 'n-keep', at: '2026-01-01T00:00:01.000Z', text: 'Kept', title: 'Keep' }] },
    { id: 't-cleared', _assistant_notices: [] },
  ]);
  let allThreadsCalls = 0;
  const hub = {
    now: () => 1_000,
    transcripts: new Map(),
    threadSnapshot: async () => assistantThread,
    allThreads: async () => { allThreadsCalls++; return [assistantThread, ...liveSnapshot]; },
    state: { settings: async () => null },
  };

  async function* streamThreads() {
    // Yield first thread from disk
    yield { id: 't-keep', _assistant_notices: [{ type: 'notice', id: 'n-keep', at: '2026-01-01T00:00:01.000Z', text: 'Kept', title: 'Keep' }] };

    // While seeding is in progress, index is not ready yet -> conservative fallback
    assert.equal(noticeIndex.isReady(), false);
    const duringSeed = await conditionalChat(hub, 'assistant-main', { cache, noticeIndex });
    assert.equal(duringSeed.status, 200);
    assert.equal(allThreadsCalls, 1);

    // Concurrent write clears notices on t-cleared before stale disk snapshot is yielded
    noticeIndex.onThreadWrite({ id: 't-cleared', _assistant_notices: [] });
    // Concurrent write adds a new notice on t-added after t-added was absent/earlier
    noticeIndex.onThreadWrite({
      id: 't-added',
      _assistant_notices: [{ type: 'notice', id: 'n-added', at: '2026-01-01T00:00:02.000Z', text: 'Added', title: 'Added' }],
    });
    // Concurrent delete on t-deleted
    noticeIndex.onThreadDelete('t-deleted');

    // Now the stream yields stale disk snapshots for t-cleared and t-deleted, plus an unseeded thread t-plain
    yield { id: 't-cleared', _assistant_notices: [{ type: 'notice', id: 'n-stale-cleared', at: '2026-01-01T00:00:00.000Z', text: 'Stale', title: 'Stale' }] };
    yield { id: 't-deleted', _assistant_notices: [{ type: 'notice', id: 'n-stale-deleted', at: '2026-01-01T00:00:00.000Z', text: 'StaleDel', title: 'StaleDel' }] };
    yield { id: 't-plain', _assistant_notices: [] };
  }

  await noticeIndex.seedFrom(streamThreads());
  assert.equal(noticeIndex.isReady(), true);
  assert.deepEqual(noticeIndex.list().map((n) => n.id), ['n-keep', 'n-added']);

  // Seeded conditional polls avoid archive scans
  allThreadsCalls = 0;
  const r1 = await conditionalChat(hub, 'assistant-main', { cache, noticeIndex });
  assert.equal(r1.status, 200);
  assert.equal(allThreadsCalls, 0);
  assert.deepEqual(JSON.parse(r1.bodyBytes.toString('utf8')).items.map((n) => n.id), ['n-keep', 'n-added']);
  assert.equal((await conditionalChat(hub, 'assistant-main', { ifNoneMatch: r1.etag, cache, noticeIndex })).status, 304);
  assert.equal(allThreadsCalls, 0);

  // Mid-seed invalidate aborts seed cleanly
  const token = noticeIndex.beginSeed();
  assert.equal(noticeIndex.seedThread(token, { id: 't-keep', _assistant_notices: [] }), true);
  noticeIndex.invalidate();
  assert.equal(noticeIndex.finishSeed(token), false);
  assert.equal(noticeIndex.isReady(), false);
});

test('assistant start passes a chosen base to the thread and its lead, and none without one', async () => {
  const c = await setup();
  try {
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const status = (await api(c, '/assistant')).body;
    const lead = (await api(c, `/threads/${status.thread}/chat`)).body.thread.sessions[0].name;
    const start = async (extra) => {
      const created = await machinePost(c, '/machine/assistant', { calling_session: lead, action: 'start', project: '/tmp/project', machine: 'hub', message: 'Work', ...extra });
      assert.equal(created.body.ok, true, JSON.stringify(created.body));
      const saved = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${created.body.thread}.json`), 'utf8'));
      const sent = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.body?.thread_id === created.body.thread);
      return { saved, sent: sent.body };
    };
    const chosen = await start({ base: ['dev'] });
    assert.equal(chosen.saved.base_branch, 'dev'); assert.equal(chosen.sent.base_branch, 'dev');
    const plain = await start({});
    assert.equal(Object.hasOwn(plain.saved, 'base_branch'), false); assert.equal(Object.hasOwn(plain.sent, 'base_branch'), false);
  } finally { await close(c); }
});

test('assistant start takes alias:branch for several repositories and refuses bad bases before creating anything', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { run } = require('../app/assistant-actions.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('assistant-base-') });
  await hub.state.init();
  await settings.update(hub, (v) => { v.multi_repo_projects.push({ id: 'pair', name: 'Pair', machine: 'hub', primary: 'app', repos: [{ alias: 'app', path: '/tmp/app' }, { alias: 'lib', path: '/tmp/lib' }] }); });
  const created = [];
  hub.createThread = async (input) => { created.push(input); return { id: 'new' }; };
  const start = (project, base) => run(hub, { action: 'start', project, machine: 'hub', message: 'Work', ...(base ? { base } : {}) }, { source: {} });
  await start('multi:pair', ['app:dev', 'lib:release/2']);
  assert.deepEqual(created[0].base_choice, { app: 'dev', lib: 'release/2' });
  await start('multi:pair');
  assert.equal(Object.hasOwn(created[1], 'base_choice'), false);
  for (const [project, base, message] of [
    ['multi:pair', ['nope:dev'], /invalid base repository/],
    ['multi:pair', ['dev'], /invalid base repository/],
    ['multi:pair', ['app:wc/x'], /used by threads/],
    ['/tmp/app', ['wc-tools/x'], /used by threads/],
    ['/tmp/app', ['lib:dev'], /invalid base repository/],
    ['/tmp/app', 'dev', /base must be an array/],
  ]) await assert.rejects(start(project, base), (e) => e.status === 400 && message.test(e.message), String(base));
  assert.equal(created.length, 2);
});

test('assistant start sends every --base as an array and refuses one without a value', async () => {
  const wc = require('../app/wc.js');
  const file = path.join(await require('./helpers/server.js').makeDir('assistant-base-cli-'), 'message.txt');
  await fs.writeFile(file, 'Work');
  const args = ['--project', '/tmp/project', '--machine', 'hub', '--message-file', file];
  assert.deepEqual(wc.assistantRequest('start', [...args, '--base', 'app:dev', '--base', 'lib:main']).body.base, ['app:dev', 'lib:main']);
  assert.equal(Object.hasOwn(wc.assistantRequest('start', args).body, 'base'), false);
  assert.throws(() => wc.assistantRequest('start', [...args, '--base']), /--base requires a value/);
});


test('retired cards are silent and Restart lead remains a notice', () => {
  const { derive } = require('../app/assistant-notices.js');
  const { RETIRED_CARD_REASONS } = require('../app/stall-reasons.js');
  for (const reason of RETIRED_CARD_REASONS) {
    const before = { id: 'source', cards: [], sessions: [] };
    const after = { ...before, cards: [{ id: reason, kind: 'needs', reason, title: 'Old alert' }] };
    derive(before, after, true, Date.now());
    assert.deepEqual(after._assistant_notices, [], reason);
  }
  const before = { id: 'source', cards: [], sessions: [] };
  const after = { ...before, cards: [{ id: 'restart', kind: 'needs', reason: 'lead_restart', title: 'Restart lead' }] };
  derive(before, after, true, Date.now());
  assert.deepEqual(after._assistant_notices.map(n => n.text), ['Restart lead']);
});

test('only an unqueued first lead start failure retains its notice', () => {
  const { derive } = require('../app/assistant-notices.js');
  const queued = { name: 'lead', role: 'lead', status: 'starting', live: true, queue: [{ source: 'user' }] };
  const beforeQueued = { id: 'queued', cards: [], sessions: [queued] };
  const afterQueued = { ...beforeQueued, sessions: [{ ...queued, status: 'failed', live: false }] };
  derive(beforeQueued, afterQueued, true, Date.now());
  assert.deepEqual(afterQueued._assistant_notices, []);
  for (const unanswered of [false, true]) {
    const prior = { name: 'lead', role: 'lead', status: 'starting', live: true };
    const failed = { ...prior, status: 'failed', live: false, ...(unanswered ? { unanswered_start: {} } : {}) };
    for (const earlier of [false, true]) {
      const sessions = earlier ? [{ name: 'earlier', role: 'lead', status: 'ended' }, prior] : [prior];
      const before = { id: 'source', cards: [], sessions };
      const after = { ...before, sessions: [...sessions.slice(0, -1), failed] };
      derive(before, after, true, Date.now());
      assert.deepEqual(after._assistant_notices.map(n => n.text), earlier ? [] : [unanswered ? "Couldn't confirm the lead started" : "Lead couldn't start"]);
    }
  }
});

test('first start excludes saved ideas, imports, and sent user messages', () => {
  const { firstStart } = require('../app/assistant-notices.js');
  const lead = { name: 'lead', role: 'lead' };
  const thread = { sessions: [lead] };
  assert.equal(firstStart(thread, lead), true);
  for (const change of [{ stub: true }, { imported: true }, { sent: [{ source: 'user' }] }]) {
    assert.equal(firstStart({ ...thread, ...change }, lead), false);
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, card, close, machinePost, setup, thread } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const { emptyThread } = require('../app/threads.js');
const { project, preferences, post, create, refused, seed, edit, enableAndCreate, starts, readyCopy, actionFixture } = require('./helpers/project-lead.js');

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

test('project lead start places its new thread in up_next', async () => {
  const { hub, call } = await actionFixture();
  hub.call = async (machine, route) => { if (route.startsWith('/v1/projects?')) return { checked: { ok: true, path: project } }; throw new Error('launch unavailable'); };
  const result = await call('start', { message: 'start work' });
  assert.ok(result.thread);
  assert.equal((await call('board')).items.find(i => i.id === result.thread).lane, 'up_next');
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

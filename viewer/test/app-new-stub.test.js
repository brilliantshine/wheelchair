'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const { closeHttpServer } = require('../../test-support/http-teardown.js');
const { api, card, close, event, machinePost, setup, thread } = require('./helpers/app.js');

async function withContext(work, options = {}) {
  const context = await setup(options);
  try { await work(context); } finally { await close(context); }
}

const post = (context, route, body) => api(context, route, { method: 'POST', body });
const save = (context, input) => post(context, '/threads', { project: '/tmp/project', stub: true, ...input });
const attachments = (context, id, body) => post(context, `/threads/${id}/stub-attachments`, body);

async function upload(context, id) {
  const url = `${context.server.url}/api/threads/${id}/uploads?name=a.txt`;
  return fetch(url, { method: 'POST', headers: { 'x-graph-token': context.server.token, origin: new URL(url).origin, 'content-type': 'application/octet-stream' }, body: 'x' });
}

test('saved idea creation validates message and file count', async () => {
  await withContext(async (context) => {
    for (const input of [{ message: '' }, { message: '  ' }, { message: '', files: 0 }]) {
      const result = await save(context, input);
      assert.equal(result.status, 400);
      assert.equal(result.body.detail, 'a stub needs a message');
    }
    for (const files of [-1, 1.5, '1']) {
      assert.equal((await save(context, { message: 'x', files })).status, 400);
    }
  });
});

test('saving an idea persists its fields without starting a machine session', async () => {
  await withContext(async (context) => {
    const before = context.machine.sessions.size;
    const result = await save(context, { message: '  First line\nFull message  ', files: 1 });
    assert.equal(result.status, 201);
    const made = result.body;
    assert.deepEqual([made.stub, made.title, made.context, made.parent, made.depends_on_parent, made.commits, made.sessions, made.saving_files], [true, 'First line', 'First line\nFull message', null, false, [], [], true]);
    assert.equal(Object.hasOwn(made, 'parent_title'), false);
    assert.equal(context.machine.sessions.size, before);
    assert.equal((await api(context, '/threads?view=list')).body.threads.find(t => t.id === made.id).saving_files, true);
    assert.equal((await api(context, `/threads/${made.id}/chat`)).body.thread.saving_files, true);
    const noFiles = (await save(context, { message: 'No files' })).body;
    assert.equal(Object.hasOwn(noFiles, 'saving_files'), false);
  });
});

test('files-only saved idea uses its file name as title', async () => {
  await withContext(async (context) => {
    const result = await save(context, { message: '', files: 1, title: 'photo.png' });
    assert.equal(result.status, 201);
    assert.deepEqual([result.body.title, result.body.context, result.body.saving_files], ['photo.png', '', true]);
  });
});

test('unopened saved ideas accept uploads; archived ones refuse them', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: 'Idea', files: 1 })).body;
    assert.equal((await upload(context, made.id)).status, 201);
    assert.equal((await post(context, `/threads/${made.id}/archive`, {})).status, 200);
    assert.equal((await upload(context, made.id)).status, 409);
  });
});

test('an opened saved idea with a dead lead refuses uploads', async () => {
  await withContext(async (context) => {
    const stub = (await save(context, { message: 'Idea' })).body;
    const made = (await post(context, `/threads/${stub.id}/open`, {})).body;
    const hub = new Hub({ stateDir: context.state });
    context.machine.sessions.get(made.sessions[0].name).running = false;
    await hub.init();
    try {
      await hub.pollDead();
      assert.equal((await upload(context, made.id)).status, 409);
    } finally { await hub.close(); }
  });
});

test('stub attachments append to text and only done clears saving_files', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: 'text', files: 1 })).body;
    const appended = await attachments(context, made.id, { paths: ['/a'] });
    assert.equal(appended.status, 200);
    assert.equal(appended.body.context, 'text\n\n[attached: /a]');
    assert.equal((await api(context, `/threads/${made.id}/chat`)).body.thread.saving_files, true);
    assert.equal((await attachments(context, made.id, { paths: [], done: true })).status, 200);
    assert.equal(Object.hasOwn((await api(context, `/threads/${made.id}/chat`)).body.thread, 'saving_files'), false);
  });
});

test('stub attachments append to empty context and after an addition', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: '', files: 1, title: 'photo.png' })).body;
    assert.equal((await attachments(context, made.id, { paths: ['/b', '/c'] })).body.context, '[attached: /b]\n[attached: /c]');
    const parent = await thread(context);
    const added = await card(context, parent.id, parent.sessions[0].name, { kind: 'stub', title: 'Addition', summary: 'Extra', depends_on_parent: false, adds_to: made.id });
    assert.equal(added.status, 202);
    const afterAddition = (await api(context, `/threads/${made.id}/chat`)).body.thread.context;
    assert.match(afterAddition, /Added from[\s\S]*Extra$/);
    assert.equal((await attachments(context, made.id, { paths: ['/d'] })).body.context, `${afterAddition}\n\n[attached: /d]`);
  });
});

test('stub attachments reject invalid bodies and threads that are not unopened stubs', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: 'Idea' })).body;
    for (const bad of [{}, { paths: 'a' }, { paths: [''] }, { paths: [1] }, { paths: [], done: false }]) {
      assert.equal((await attachments(context, made.id, bad)).status, 400);
    }
    const normal = await thread(context);
    assert.equal((await attachments(context, normal.id, { paths: [] })).status, 409);
    await post(context, `/threads/${made.id}/open`, {});
    assert.equal((await attachments(context, made.id, { paths: [] })).status, 409);
  });
});

test('opening a saved idea sends its exact context and clears saving_files', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: 'First line\nFull message', files: 1 })).body;
    await attachments(context, made.id, { paths: ['/a'] });
    const opened = (await post(context, `/threads/${made.id}/open`, {})).body;
    assert.equal(Object.hasOwn(opened, 'saving_files'), false);
    await event(context, made.id, opened.sessions[0].name, 'turn-ended');
    assert.deepEqual(context.machine.sessions.get(opened.sessions[0].name).submits, ['[wc:context stub] (saved from the New thread screen)\nFirst line\nFull message\n\n[attached: /a]']);
  });
});

test('restart retains a possibly delivered saved idea as information', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const stub = (await save(context, { message: 'Restart idea' })).body;
    const made = (await post(context, `/threads/${stub.id}/open`, {})).body;
    const oldLead = made.sessions[0];
    const hub = new Hub({ stateDir: context.state });
    await event(context, made.id, oldLead.name, 'turn-ended');
    const deadline = Date.now() + 3000;
    let first;
    do {
      first = (await hub.thread(made.id)).follow_through?.find((record) => record.kind === 'first');
      if (first?.delivered_at) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    assert.ok(first?.delivered_at, 'restart after the first message was submitted');
    assert.equal(first.state, 'pending');
    context.machine.sessions.get(oldLead.name).running = false;
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      const after = await hub.thread(made.id);
      const message = after.sessions.find((s) => s.name === restarted.body.name).queue.find((m) => m.source === 'context').text;
      const state = JSON.parse(message.replace(/^\[wc:context restart] Thread state:\n/, ''));
      assert.equal(state.stub_summary, undefined);
      assert.equal(state.uncertain_first_message.request, 'Restart idea');
      assert.match(state.uncertain_first_message.note, /Look read-only.*ask with a question card/);
      assert.ok(!after.sessions.find((s) => s.name === restarted.body.name).queue.some((entry) =>
        entry.follow?.kind === 'first' || entry.source === 'follow-through'));
    } finally { await hub.close(); }
  });
});

test('session leads offers a saved idea for additions', async () => {
  await withContext(async (context) => {
    const made = (await save(context, { message: 'Idea' })).body;
    const parent = await thread(context);
    const hub = new Hub({ stateDir: context.state });
    const peers = await hub.sessionRequest({ action: 'leads', calling_session: parent.sessions[0].name });
    const candidate = peers.leads.find(t => t.thread === made.id);
    assert.deepEqual([candidate.takes_additions, candidate.waits_on_parent], [true, false]);
    const added = await card(context, parent.id, parent.sessions[0].name, { kind: 'stub', title: 'Addition', summary: 'Extra', depends_on_parent: false, adds_to: made.id });
    assert.equal(added.status, 202);
  });
});

test('saved idea placement survives opening and auto ideas stay eligible', async () => {
  await withContext(async context => {
    const boards = require('../app/boards.js');
    const hub = new Hub({ stateDir: context.state }); await hub.init();
    try {
      const placement = async id => boards.getThreadGroup(hub, await hub.thread(id));
      const pinned = (await save(context, { message: 'Pinned', group: 'none' })).body;
      let state = await placement(pinned.id); assert.deepEqual([state.group, state.group_explicit], [null, true]);
      assert.equal((await post(context, `/threads/${pinned.id}/open`, {})).status, 200);
      state = await placement(pinned.id); assert.deepEqual([state.group, state.group_explicit], [null, true]);
      for (const files of [0, 1]) {
        const made = (await save(context, { message: 'Auto', files })).body;
        if (files) assert.equal((await attachments(context, made.id, { paths: ['/a'], done: true })).status, 200);
        state = await placement(made.id); assert.deepEqual([state.group, state.group_explicit], [null, false]);
      }
    } finally { await hub.close(); }
  });
});

test('agent stub groups are validated and suggested without pinning', async () => {
  await withContext(async context => {
    const boards = require('../app/boards.js');
    const hub = new Hub({ stateDir: context.state }); await hub.init();
    try {
      const parent = await thread(context);
      const group = (await boards.createGroup(hub, { machine: parent.machine, project: parent.project, name: 'Ideas' })).group;
      const base = { kind: 'stub', title: 'Child', summary: 'Details', depends_on_parent: false };
      for (const [ref, expected] of [['Ideas', group.id], [undefined, null]]) {
        const result = await card(context, parent.id, parent.sessions[0].name, { ...base, ...(ref ? { group: ref } : {}) });
        assert.equal(result.status, 202);
        const board = await boards.getBoard(hub, { machine: parent.machine, project: parent.project });
        const item = board.items.find(i => i.id === result.body.thread_id);
        assert.ok(item); assert.deepEqual([item.lane, item.group, item.group_explicit], ['up_next', expected, false]);
      }
      const before = (await hub.allThreads()).length;
      const missing = await card(context, parent.id, parent.sessions[0].name, { ...base, group: 'missing' });
      assert.equal(missing.status, 422); assert.match(JSON.stringify(missing.body), /no such group/);
      assert.equal((await hub.allThreads()).length, before);
      const validate = require('../app/card.js').validate;
      assert.equal(validate('stub', { ...base, group: 'Ideas', adds_to: parent.id }, 'lead').reason, 'group cannot be used with adds_to');
      for (const group of ['none', 'UNGROUPED', 'x'.repeat(61)]) assert.equal(validate('stub', { ...base, group }, 'lead').ok, false);
    } finally { await hub.close(); }
  });
});

test('file finalization schedules grouping once, while no-file saves schedule immediately', async () => {
  await withContext(async (c) => {
    const hub = new Hub({ stateDir: c.state });
    await thread(c);
    await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    await require('../app/boards.js').createGroup(hub, { machine: 'hub', project: '/tmp/project', name: 'Ideas' });
    const first = await save(c, { message: 'first', _skip_auto_group: true });
    assert.equal(first.status, 201);
    const waitFor = async (predicate) => {
      for (let i = 0; i < 100; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 20)); }
      assert.fail('background grouping did not finish');
    };
    await waitFor(() => c.machine.calls.some(call => call.path === '/v1/sessions' && call.body?.project_lead));
    const state = await api(c, '/project-lead?thread=' + first.body.id);
    const id = state.body.thread;
    const before = (await hub.thread(id)).sessions.at(-1).queue.length;
    const second = await save(c, { files: 1, title: 'notes.txt' });
    assert.equal(second.status, 201);
    assert.equal((await hub.thread(id)).sessions.at(-1).queue.length, before);
    assert.equal((await attachments(c, second.body.id, { paths: [], done: true })).status, 200);
    await waitFor(async () => (await hub.thread(id)).sessions.at(-1).queue.some(item => item.auto_group && item.text.includes(second.body.id)));
    assert.equal((await attachments(c, second.body.id, { paths: [], done: true })).status, 200);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal((await hub.thread(id)).sessions.at(-1).queue.filter(item => item.auto_group && item.text.includes(second.body.id)).length, 1);
  });
});

test('explicit named group does not start auto-grouping', async () => {
  await withContext(async c => {
    await thread(c);
    await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const hub = new Hub({ stateDir: c.state });
    await require('../app/boards.js').createGroup(hub, { machine: 'hub', project: '/tmp/project', name: 'Ideas' });
    const before = c.machine.calls.filter(call => call.path === '/v1/sessions').length;
    const result = await save(c, { message: 'A named idea', group: 'Ideas' });
    assert.equal(result.status, 201);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(c.machine.calls.filter(call => call.path === '/v1/sessions').length, before);
    const board = await require('../app/boards.js').getThreadGroup(hub, await hub.thread(result.body.id));
    assert.equal(board.group_explicit, true); assert.notEqual(board.group, null);
  });
});


test('attachment-only saved idea exposes verified upload to the project lead and groups once', async () => {
  await withContext(async c => {
    const hub = new Hub({ stateDir: c.state }); await thread(c);
    await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    await require('../app/boards.js').createGroup(hub, { machine: 'hub', project: '/tmp/project', name: 'Ideas' });
    const made = await save(c, { message: '', files: 1, title: 'notes.txt' }); assert.equal(made.status, 201);
    const url = `${c.server.url}/api/threads/${made.body.id}/uploads?name=notes.txt`;
    const uploaded = await fetch(url, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(url).origin, 'content-type': 'application/octet-stream' }, body: 'notes' });
    assert.equal(uploaded.status, 201); const file = await uploaded.json();
    assert.equal((await attachments(c, made.body.id, { paths: [file.path], done: true })).status, 200);
    const deadline = Date.now() + 5000; let lead;
    while (Date.now() < deadline) {
      const status = await api(c, '/project-lead?thread=' + made.body.id);
      if (status.body.thread) { const record = await hub.thread(status.body.thread); lead = record.sessions.at(-1); if (lead?.live) break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(lead?.live);
    const result = await machinePost(c, '/machine/project-lead', { calling_session: lead.name, action: 'thread', thread: made.body.id });
    assert.equal(result.status, 200); assert.deepEqual(result.body.attachments, [file.path]);
    assert.equal((await attachments(c, made.body.id, { paths: [], done: true })).status, 200);
    await new Promise(resolve => setTimeout(resolve, 100));
    const record = await hub.thread((await api(c, '/project-lead?thread=' + made.body.id)).body.thread);
    const count = [...record.sessions.flatMap(s => s.queue || []), ...(record.sent || [])].filter(item => item.text.includes(made.body.id)).length;
    assert.equal(count, 1);
  });
});

// Intercept only session starts; all other machine requests reach the usual fake.
async function startProxy(c, mode) {
  const http = require('node:http');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  let release; const gate = new Promise(resolve => { release = resolve; });
  let arrived; const entered = new Promise(resolve => { arrived = resolve; });
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/v1/sessions') {
      arrived();
      if (mode === 'hold') await gate;
      if (mode === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"start failed"}'); return; }
    }
    const upstream = http.request({ host: '127.0.0.1', port: c.machine.port, path: req.url, method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers); reply.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: server.address().port, secret: c.machine.secret } }));
  return { entered, release, close: () => closeHttpServer(server) };
}

async function waitUntil(predicate) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 20)); }
  assert.fail('timed out waiting for background start');
}

async function autoGroupFixture(c) {
  await thread(c);
  await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
  const hub = new Hub({ stateDir: c.state });
  await require('../app/boards.js').createGroup(hub, { machine: 'hub', project: '/tmp/project', name: 'Ideas' });
  return hub;
}

test('saving and finalizing respond while project lead HTTP startup is held', async () => {
  for (const files of [0, 1]) await withContext(async c => {
    const hub = await autoGroupFixture(c);
    const stub = files ? (await save(c, { message: 'attachment idea', files })).body : null;
    const proxy = await startProxy(c, 'hold');
    try {
      let settled = false;
      const response = (files ? attachments(c, stub.id, { paths: ['/a'], done: true }) : save(c, { message: 'no-file idea', files })).then(value => { settled = true; return value; });
      await Promise.race([proxy.entered, new Promise((_, reject) => setTimeout(() => reject(new Error('start not reached')), 5000))]);
      const result = await Promise.race([response, new Promise((_, reject) => setTimeout(() => reject(new Error('HTTP response blocked on startup')), 5000))]);
      assert.equal(settled, true); assert.equal(result.status, files ? 200 : 201);
      const id = files ? stub.id : result.body.id;
      assert.equal(c.machine.calls.some(call => call.method === 'POST' && call.path === '/v1/sessions' && call.body?.prompt_role === 'project-lead'), false);
      proxy.release();
      const leadId = (await api(c, '/project-lead?thread=' + id)).body.thread;
      let lead;
      await waitUntil(async () => { lead = (await hub.thread(leadId)).sessions.at(-1); return lead?.live && lead.status === 'ready'; });
      await event(c, leadId, lead.name, 'turn-ended');
      await waitUntil(() => c.machine.sessions.get(lead.name)?.submits?.some(text => text.startsWith('[wc:from app]') && text.includes(id)));
      assert.ok((await hub.thread(leadId)).sessions.at(-1).live);
    } finally { proxy.release(); await proxy.close(); }
  });
});

test('failed background HTTP startup does not fail saving or finalizing a stub', async () => {
  for (const files of [0, 1]) await withContext(async c => {
    await autoGroupFixture(c);
    const stub = files ? (await save(c, { message: 'attachment idea', files })).body : null;
    const proxy = await startProxy(c, 'fail');
    try {
      const result = files ? await attachments(c, stub.id, { paths: ['/a'], done: true }) : await save(c, { message: 'no-file idea', files });
      assert.equal(result.status, files ? 200 : 201);
      await Promise.race([proxy.entered, new Promise((_, reject) => setTimeout(() => reject(new Error('failed start not reached')), 5000))]);
    } finally { proxy.release(); await proxy.close(); }
  });
});

test('held active HTTP request is disposed during machine and proxy fixture close', async () => {
  await withContext(async (c) => {
    const proxy = await startProxy(c, 'hold');
    try {
      let usageArrived;
      const usageEntered = new Promise((resolve) => { usageArrived = resolve; });
      c.machine.usageReply = async () => {
        usageArrived();
        return { status: 200, delay: 10_000 };
      };
      const heldReq = fetch(`http://127.0.0.1:${c.machine.port}/v1/usage`, {
        method: 'POST',
        headers: {
          'x-wheelchair-machine-secret': c.machine.secret,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ account: 'a', cli: 'claude' }),
      }).catch((error) => error);

      const heldProxyReq = fetch(`http://127.0.0.1:${JSON.parse(await require('node:fs/promises').readFile(require('node:path').join(c.state, 'machines.json'), 'utf8')).hub.port}/v1/sessions`, {
        method: 'POST',
        headers: {
          'x-wheelchair-machine-secret': c.machine.secret,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'wc-held-lead', role: 'lead', cli: 'claude', thread_id: 'held' }),
      }).catch((error) => error);
      await Promise.race([
        Promise.all([usageEntered, proxy.entered]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('held requests did not reach servers')), 5000)),
      ]);

      const start = Date.now();
      await proxy.close();
      await c.machine.stop();
      assert.ok(Date.now() - start < 2000, 'fixture close should dispose held active HTTP requests promptly');
      const [machineOutcome, proxyOutcome] = await Promise.all([heldReq, heldProxyReq]);
      assert.ok(machineOutcome instanceof Error, 'held machine request should be disposed');
      assert.ok(proxyOutcome instanceof Error, 'held proxy request should be disposed');
    } finally {
      proxy.release();
      await proxy.close().catch(() => {});
    }
  });
});

test('a saved idea keeps its pick, else takes the setting at opening', async () => {
  await withContext(async (context) => {
    const setBase = branch => api(context, '/settings/project-base-branch', { method: 'PUT', body: { project: '/tmp/project', branch } });
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    await setBase('old');
    const picked = (await save(context, { message: 'one', cli: 'codex', base_choice: { primary: 'picked' } })).body;
    const edited = (await save(context, { message: 'two', cli: 'codex' })).body;
    const plain = (await save(context, { message: 'three', cli: 'codex' })).body;
    await api(context, `/threads/${edited.id}/stub`, { method: 'PUT', body: { title: 'two', context: 'two', base_choice: { primary: 'edited' } } });
    await setBase('new');
    for (const [saved, expected] of [[picked, 'picked'], [edited, 'edited'], [plain, 'new']]) {
      const opened = await post(context, `/threads/${saved.id}/open`, {});
      assert.equal(opened.status, 200);
      assert.equal(opened.body.base_branch, expected);
    }
  });
});

test('an opened saved idea whose branch is gone keeps its context, and another pick starts it once', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = input => input.base_branch === 'gone'
      && { status: 422, body: { error: 'gone no longer exists on GitHub. Pick another branch or create it again.', code: 'base_missing', branch: 'gone' } };
    const saved = (await save(context, { message: 'the idea', base_choice: { primary: 'gone' } })).body;
    const failed = await post(context, `/threads/${saved.id}/open`, {});
    assert.equal(failed.status, 422);
    const chat = async () => (await api(context, `/threads/${saved.id}/chat`)).body.thread;
    const waiting = await chat();
    const hub = new Hub({ stateDir: context.state });
    const disk = await hub.thread(saved.id);
    assert.equal(disk.sessions.length, 1);
    assert.equal(disk._base_held.filter(item => item.text.includes('the idea')).length, 1);
    await hub.close();
    assert.deepEqual(waiting.base_problem, { code: 'base_missing', message: failed.body.detail, branch: 'gone' });
    assert.equal(Object.hasOwn(waiting, '_base_held'), false);
    const retried = await post(context, `/threads/${saved.id}/base`, { base_choice: { primary: 'dev' } });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.id, saved.id);
    assert.equal(retried.body.base_branch, 'dev');
    assert.equal((await chat()).base_problem, undefined);
    const lead = retried.body.sessions.at(-1).name;
    for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
      await event(context, saved.id, lead, 'turn-ended');
      const row = (await api(context, '/threads')).body.threads.find(item => item.id === saved.id);
      if (!row.sessions.find(session => session.name === lead).queue?.length) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.deepEqual(context.machine.sessions.get(lead).submits, ['[wc:context stub] (saved from the New thread screen)\nthe idea']);
  });
});

test('a saved idea keeps its first context when the lead fails and restarts', async () => {
  await withContext(async context => {
    const made = await save(context, { message: 'Remember this idea' });
    assert.equal(made.status, 201);
    context.machine.startFailure = () => ({ status: 422, body: { error: 'start refused' } });
    const opened = await post(context, `/threads/${made.body.id}/open`, {});
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const hub = new Hub({ stateDir: context.state });
    try {
      const failed = await hub.thread(made.body.id);
      assert.equal(failed.sessions.length, 1);
      assert.equal(failed.sessions[0].status, 'failed');
      assert.match(failed.sessions[0].error, /start refused/);
      assert.equal(failed.sessions[0].queue.filter(item => item.text.includes('Remember this idea')).length, 1);
      const first = failed.sessions[0].queue.find(item => item.text.includes('Remember this idea'));
      assert.equal(first.follow.kind, 'first');
      assert.ok(first.follow_id);
      context.machine.startFailure = null;
      const restarted = await post(context, `/threads/${made.body.id}/restart`, {});
      assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
      const name = restarted.body.name;
      const { waitForHubEffect } = require('./helpers/app.js');
      await waitForHubEffect(async () => {
        await event(context, made.body.id, name, 'turn-ended');
        return context.machine.sessions.get(name).submits.some(text => text.startsWith('[wc:context stub]') && text.includes('Remember this idea'));
      }, 'saved idea delivery', 1000);
      const messages = context.machine.sessions.get(name).submits;
      assert.equal(messages.filter(text => text.startsWith('[wc:context stub]') && text.includes('Remember this idea')).length, 1);
      const delivered = await waitForHubEffect(async () => {
        const current = await hub.thread(made.body.id);
        return current.follow_through?.some(item => item.id === first.follow_id) && current;
      }, 'saved idea tracking', 1000);
      assert.equal(delivered.follow_through.filter(item => item.id === first.follow_id && item.input_id === first.id && item.kind === 'first').length, 1);
    } finally { await hub.close(); }
  });
});


test('the browser cannot request an agent-style saved idea error', async () => {
  await withContext(async context => {
    const made = await save(context, { message: 'Idea from browser' });
    context.machine.startFailure = () => ({ status: 422, body: { error: 'start refused' } });
    const opened = await post(context, `/threads/${made.body.id}/open`, { _throw_start_error: true });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.sessions[0].status, 'failed');
    assert.equal(opened.body.sessions[0].queue.filter(item => item.text.includes('Idea from browser')).length, 1);
  });
});

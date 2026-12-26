'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { historyText, buildHandoffFile, validateHandoffFile, handoffFileName } = require('../app/handoff.js');
const at = '2026-11-17T12:00:00.000Z';
const id = 'abcdef123456';
function sample() { return buildHandoffFile({ id, title: 'A'.repeat(120), slug: 'a-plan', sent: [], cards: [] }, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' }); }
test('handoff excludes saved stall state and placement requests', () => {
  const file = buildHandoffFile({ id, title: 'Title', slug: 'plan', sent: [], cards: [], _stall_log: [{ outcome: 'private' }], sessions: [{ _stall: { detail: 'private' }, _placement: { provider: 'private-placement' } }] }, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.doesNotMatch(JSON.stringify(file), /_stall|_placement|private/);
});
function valid(value) { return validateHandoffFile(JSON.stringify(value)).ok; }
test('handoff validator checks schema, limits and unknown fields', () => {
  const file = sample();
  assert.equal(valid(file), true);
  assert.equal(validateHandoffFile('{').ok, false);
  for (const edit of [
    (f) => { f.thread.id = 'bad'; }, (f) => { f.version = 7; }, (f) => { f.extra = 1; },
    (f) => { f.thread.extra = 1; }, (f) => { f.history = [{ at, who: 'lead', kind: 'question', text: 'x', extra: 1 }]; },
    (f) => { f.history = [{ at, who: 'nobody', kind: 'question', text: 'x' }]; },
    (f) => { f.branch = 'wc/other'; }, (f) => { f.pr_url = 'url'; }, (f) => { f.stage = 'done'; },
  ]) { const changed = structuredClone(file); edit(changed); assert.equal(valid(changed), false); }
  assert.equal(validateHandoffFile(' '.repeat(10 * 1024 * 1024 + 1)).ok, false);
  file.stage = 'done'; file.pr_url = 'https://github.com/owner/repo/pull/1'; assert.equal(valid(file), true);
});
test('history renders shown cards and skips hidden and progress cards', () => {
  const cases = [
    [{ kind: 'question', question: 'Why?', options: [{ label: 'Yes' }], answered_value: 'Yes' }, ['Why?', 'Yes']],
    [{ kind: 'idea', bullets: [{ text: 'A' }] }, ['A']],
    [{ kind: 'approval', objections: [{ finding: 'F', reason: 'R' }], answered_action: 'start-building' }, ['F', 'R', 'start-building']],
    [{ kind: 'done', title: 'Done', can_do: ['C'], left_as_is: ['L'], pr_url: 'P' }, ['Done', 'C', 'L', 'P']],
    [{ kind: 'needs', title: 'N', body: 'B' }, ['N', 'B']],
    [{ kind: 'needs', title: 'N', body: 'B', items: ['_tool_: x', 'and 3 more'] }, ['N', 'B', '_tool_: x', 'and 3 more']],
    [{ kind: 'offer', summary: 'S', retracted_at: at }, ['S', 'withdrawn']],
    ...['stub', 'artifact', 'diagram', 'image'].map((kind) => [{ kind, title: 'T' }, ['T']]),
    [{ kind: 'sudo', command: 'cmd', state: 'ran', exit_code: 0 }, ['cmd', 'ran', 'exit 0']],
  ];
  for (const [card, parts] of cases) for (const part of parts) assert.match(historyText(card), new RegExp(part));
  assert.match(historyText({ kind: 'question', question: 'Open?', options: [] }), /withdrawn/);
  assert.equal(historyText({ kind: 'progress' }), null); assert.equal(historyText({ kind: 'result' }), null);
});
test('history accumulates, orders and trims entries, and names downloads', () => {
  const old = '2026-11-16T12:00:00.000Z';
  const thread = { id, title: 'A title!', slug: 'plan', imported: { at: old, history: [{ at: old, who: 'lead', kind: 'message', text: 'prior' }] }, sent: [{ at: old, source: 'user', text: 'excluded' }, { at, source: 'card', text: 'pressed' }], cards: [{ at, kind: 'needs', title: 'Notice', body: 'X'.repeat(21000) }, { at, kind: 'progress' }] };
  let file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.equal(file.history.length, 3); assert.equal(file.history[0].text, 'prior'); assert.equal(file.history[1].kind, 'press'); assert.match(file.history[2].text, /… \(cut\)$/); assert.ok(valid(file));
  thread.sent = Array.from({ length: 2100 }, (_, i) => ({ at, source: 'user', text: String(i) })); thread.cards = [];
  file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.equal(file.history.length, 2000); assert.match(file.history[0].text, /102 earlier entries/); assert.ok(valid(file));
  thread.sent = Array.from({ length: 600 }, () => ({ at, source: 'user', text: '😀'.repeat(10000) }));
  file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.ok(Buffer.byteLength(JSON.stringify(file)) <= 10 * 1024 * 1024); assert.match(file.history[0].text, /earlier entries/); assert.ok(valid(file));
  assert.equal(handoffFileName('Hello, WORLD!'), 'hello-world.wheelchair.json'); assert.equal(handoffFileName('!!!'), 'thread.wheelchair.json'); assert.equal(handoffFileName('a'.repeat(120)), `${'a'.repeat(60)}.wheelchair.json`);
});

test('machine client sends scripted handoff actions and times out', async (t) => {
  const { startMachine } = require('./helpers/app-machine.js');
  const { MachineClient } = require('../app/machine-client.js');
  const machine = await startMachine();
  t.after(() => machine.stop());
  const client = new MachineClient({ machine: async () => ({ port: machine.port, secret: machine.secret }) });
  machine.handoffReplies.status = [(input) => ({ head: input.thread_id }), { head: 'second' }];
  assert.deepEqual(await client.handoff('hub', { action: 'status', thread_id: id, project: '/repo' }), { head: id });
  assert.deepEqual(await client.handoff('hub', { action: 'status', thread_id: id }), { head: 'second' });
  assert.equal(machine.calls.filter((call) => call.path === '/v1/handoff').length, 2);
  machine.handoffReplies.inspect = async () => { await new Promise((resolve) => setTimeout(resolve, 50)); return { remote_tip: 'x' }; };
  client.handoffTimeout = 10;
  await assert.rejects(client.handoff('hub', { action: 'inspect', thread_id: id }), /The machine didn't answer in time/);
});

test('export reasons follow their order and committed stopping points', () => {
  const { exportReason, quietReason, stageFor } = require('../app/handoff.js');
  const hub = { runningHandoffOps: new Set(), uploadsInFlight: new Map() };
  const thread = { id, sessions: [{ name: 'lead', role: 'lead', live: false, queue: [] }], cards: [], asides: [] };
  const status = { repository: 'github.com/owner/repo', branch: `wc/${id}`, idea_status: 'confirmed', plan_status: null, map_committed: true, head: 'a', remote_tip: 'a' };
  const reason = () => exportReason(hub, thread, status, { pressed: true });
  assert.equal(reason(), null);
  thread.archived = true; assert.equal(reason(), "Archived threads can't be exported"); delete thread.archived;
  thread.handed_off = {}; assert.equal(reason(), 'Already handed off'); delete thread.handed_off;
  thread.handoff_op = {}; assert.equal(reason(), "An import or undo didn't finish"); delete thread.handoff_op;
  thread.cards.push({ kind: 'merged' }); assert.match(reason(), /merged or closed/); thread.cards = [];
  status.repository = null; assert.match(reason(), /origin isn't on GitHub/); status.repository = 'github.com/owner/repo';
  thread.asides.push({ status: 'open' }); assert.equal(reason(), 'Agents are still working'); thread.asides = [];
  thread.sessions.push({ role: 'worker', live: true }); assert.equal(reason(), 'Agents are still working'); thread.sessions.pop();
  thread.sessions[0].queue.push({}); assert.equal(reason(), 'The lead is busy'); thread.sessions[0].queue = [];
  thread.sessions.push({ role: 'worker', live: false, queue: [{}] }); assert.equal(reason(), null); thread.sessions.pop();
  thread.sessions[0].live = true; thread.sessions[0].turn_ended = false; assert.equal(quietReason(hub, thread), 'The lead is busy'); thread.sessions[0].turn_ended = true;
  thread.cards.push({ kind: 'sudo', state: 'running' }); assert.equal(reason(), 'A root command is waiting'); thread.cards = [];
  hub.uploadsInFlight.set(id, 1); assert.equal(reason(), 'A file is still uploading'); hub.uploadsInFlight.clear();
  status.dirty = true; assert.equal(reason(), "Some changes aren't committed yet"); status.dirty = false;
  status.map_committed = false; assert.match(reason(), /Not at a stopping point/); status.map_committed = true;
  thread.cards.push({ id: 'a', kind: 'question', doc: 'IDEA.md', answered: true, at });
  thread.cards.push({ id: 'b', kind: 'question', answered: true, at: '2026-11-18T12:00:00.000Z' });
  assert.equal(stageFor(thread, status), null); thread.cards[1].retracted_at = at; assert.equal(stageFor(thread, status), 'idea-confirmed');
  status.plan_status = 'done'; status.pr_state = 'OPEN'; thread.cards.push({ kind: 'done', pr_url: 'url' }); status.remote_tip = 'b'; assert.equal(reason(), 'A fix is still being checked');
  status.remote_tip = 'a'; status.pr_state = 'CLOSED'; assert.equal(reason(), 'The pull request is merged or closed; nothing left to hand off');
  status.pr_state = null; status.pr_error = 'gh: not authenticated'; assert.equal(reason(), "Couldn't check the pull request");
  delete status.pr_error; assert.equal(reason(), "Couldn't check the pull request");
  status.pr_state = 'OPEN'; status.pr_error = 'gh: not authenticated'; assert.equal(reason(), "Couldn't check the pull request");
});

test('frozen threads refuse mutation entry points and never deliver queued work', async () => {
  const { setup, close, api, machinePost, thread: makeThread } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = await makeThread(c); const lead = made.sessions[0];
    const hub = new Hub({ stateDir: c.state });
    for (const field of ['handed_off', 'handoff_op']) {
      const current = await hub.thread(made.id);
      current.cards.push({ id: 'real-question', kind: 'question', question: 'Ready?', options: [], answered: false, at });
      current.cards.push({ id: 'real-needs', kind: 'needs', title: 'Help', body: 'Help', answered: false, at });
      current[field] = {}; current.sessions[0].queue = [{ text: 'waiting', source: 'user', at }]; current.sessions[0].ready = true; current.sessions[0].turn_ended = true;
      await hub.save(current);
      const expected = field === 'handed_off' ? 'handed off' : 'Retry the unfinished import first';
      for (const [route, body] of [
        [`/threads/${made.id}/messages`, { text: 'hi' }], [`/threads/${made.id}/send-now`, { at }],
        [`/threads/${made.id}/cards/real-question/press`, { action: 'picked', value: 'x' }], [`/threads/${made.id}/cards/real-needs/dismiss`, {}],
        [`/threads/${made.id}/restart`, {}], [`/threads/${made.id}/open`, {}], [`/threads/${made.id}/asides`, {}], [`/threads/${made.id}/asides/no/messages`, { text: 'hi' }],
        ...['close', 'retry', 'think-harder', 'summary'].map((action) => [`/threads/${made.id}/asides/no/${action}`, {}]),
        [`/sessions/${lead.name}/keys`, { keys: 'Enter' }],
      ]) { const response = await api(c, route, { method: 'POST', body }); assert.equal(response.status, 409, route); assert.equal(response.body.detail, expected); }
      const posted = await machinePost(c, '/machine/cards', { thread_id: made.id, session: lead.name, kind: 'title', title: 'x' }); assert.equal(posted.status, 409); assert.equal(posted.body.detail, expected);
      const start = await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'worker', attempt_id: 'frozen', brief: 'x' }); assert.equal(start.status, 409); assert.equal(start.body.detail, expected);
      const upload = await fetch(`${c.server.url}/api/threads/${made.id}/uploads?name=x`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin }, body: 'hi' }); assert.equal(upload.status, 409);
      if (field === 'handoff_op') { const archived = await api(c, `/threads/${made.id}/archive`, { method: 'POST', body: {} }); assert.equal(archived.status, 409); assert.equal(archived.body.detail, expected); }
      const frozen = await hub.thread(made.id); const target = frozen.sessions[0];
      const before = target.queue.length; await hub.enqueue(frozen, target.name, 'discarded', 'app'); assert.equal(target.queue.length, before); assert.equal(await hub.deliver(frozen, target.name), false);
      frozen.sessions[0].limited_until = '2000-01-01T00:00:00.000Z'; await hub.save(frozen);
      await require('../app/sessions.js').releaseLimits(hub);
      assert.equal((await hub.thread(made.id)).sessions[0].queue.length, before);
      assert.equal((await hub.thread(made.id)).sessions[0].limited_until, '2000-01-01T00:00:00.000Z');
      await hub.event({ thread_id: made.id, session: target.name, type: 'limit-hit', limited_until: '2000-01-01T00:00:00.000Z' });
      assert.equal((await hub.thread(made.id)).sessions[0].queue.length, before);
      delete frozen[field]; await hub.save(frozen);
    }
    const archivedThread = await hub.thread(made.id); archivedThread.handed_off = {}; await hub.save(archivedThread);
    assert.equal((await api(c, `/threads/${made.id}/archive`, { method: 'POST', body: {} })).status, 200);
  } finally { await close(c); }
});

async function exportFixture(stage = 'approved') {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-'), codeVersion: '' }); await hub.state.init();
  const thread = { id, title: 'A'.repeat(120), slug: 'plan', project: '/repo', machine: 'hub', worktree: '/work', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [] }], cards: [], asides: [], queues: {}, pinned: {}, sent: [] };
  const status = { dirty: false, branch: `wc/${id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', idea_status: 'confirmed', map_committed: true, plan_status: stage === 'idea-confirmed' ? null : stage, remote_tip: 'a'.repeat(40), pr_state: 'OPEN' };
  if (stage === 'done') thread.cards.push({ kind: 'done', title: 'done', can_do: [], left_as_is: [], pr_url: 'https://github.com/owner/repo/pull/1', at, created_at: at });
  const calls = [];
  hub.client.prepareHandoff = async (...args) => () => hub.client.handoff(...args);
  hub.client.handoff = async (machine, request) => { calls.push(request); return request.action === 'status' ? status : { head: status.head, repository: status.repository }; };
  hub.call = async (machine, route) => { calls.push({ route }); return { ok: true }; };
  hub.prepareCall = async (machine, route, ...args) => () => hub.call(machine, route.split('?')[0], ...args);
  await hub.save(thread);
  return { hub, thread, status, calls };
}
test('exports each stopping point, validates before pushing and freezes the thread', async () => {
  for (const stage of ['idea-confirmed', 'approved', 'done']) {
    const { hub, calls } = await exportFixture(stage);
    const result = await hub.exportThread(id);
    const checked = validateHandoffFile(result.bytes); assert.equal(checked.ok, true); assert.equal(checked.file.stage, stage);
    assert.equal(result.filename, `${'a'.repeat(60)}.wheelchair.json`);
    assert.equal((await hub.thread(id)).handed_off.head, checked.file.head);
    assert.equal((await hub.thread(id)).sessions[0].live, false);
    assert.deepEqual(calls.filter((call) => call.action).map((call) => call.action), ['status', 'push']);
    assert.ok(calls.some((call) => call.route?.endsWith('/lead')));
  }
  const { hub, calls } = await exportFixture(); const thread = await hub.thread(id); thread.title = 'x'.repeat(121); await hub.save(thread);
  await assert.rejects(hub.exportThread(id), /Could not build/); assert.deepEqual(calls.map((call) => call.action), ['status']);
});
test('push and save failures preserve retryability; a saved handoff survives lost save reply', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  for (const mode of ['push', 'before', 'after', 'stop']) {
    const { hub, status } = await exportFixture(); const originalSave = hub.save.bind(hub);
    if (mode === 'push') hub.client.handoff = async (machine, request) => request.action === 'status' ? status : { export_id: request.export_id, drained: true, result: 'rejected', remote_tip: status.remote_tip };
    if (mode === 'before') hub.save = async (thread) => { if (thread.handed_off) throw new Error('before'); return originalSave(thread); };
    if (mode === 'after') { let once = true; hub.save = async (thread) => { if (thread.handed_off && once) { once = false; await originalSave(thread); throw new Error('after'); } return originalSave(thread); }; }
    if (mode === 'stop') hub.call = async () => { throw new Error('stop failed'); };
    if (mode === 'push' || mode === 'before') {
      await assert.rejects(hub.exportThread(id), mode === 'push' ? /Couldn't push/ : /export didn't finish/);
      assert.equal((await hub.thread(id)).handed_off, undefined);
      await assert.rejects(fs.stat(path.join(hub.stateDir, 'handoffs', `${id}.json.new`)), { code: 'ENOENT' });
      hub.save = originalSave; hub.client.handoff = async (machine, request) => request.action === 'status' ? status : { head: status.head, repository: status.repository };
      assert.ok((await hub.exportThread(id)).bytes.length);
    } else {
      assert.ok((await hub.exportThread(id)).bytes.length); assert.ok((await hub.thread(id)).handed_off);
    }
  }
});

test('export route returns a downloadable JSON file', async () => {
  const { setup, close, thread: makeThread } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); const thread = await hub.thread(made.id);
    thread.slug = 'plan'; thread.title = 'My plan'; thread.sessions[0].turn_ended = true; thread.sessions[0].queue = []; await hub.save(thread);
    c.machine.handoffReplies.status = { dirty: false, branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', plan_status: 'approved' };
    c.machine.handoffReplies.push = { head: 'a'.repeat(40), repository: 'github.com/owner/repo' };
    const response = await fetch(`${c.server.url}/api/threads/${made.id}/export`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'application/json'); assert.equal(response.headers.get('content-disposition'), 'attachment; filename="my-plan.wheelchair.json"'); assert.equal(validateHandoffFile(await response.text()).ok, true);
  } finally { await close(c); }
});

test('export route reports a failed PR check without pushing', async () => {
  const { setup, close, api, thread: makeThread } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); const thread = await hub.thread(made.id);
    thread.cards.push({ kind: 'done', pr_url: 'https://github.com/owner/repo/pull/1', at }); await hub.save(thread);
    c.machine.handoffReplies.status = { branch: `wc/${made.id}`, repository: 'github.com/owner/repo', plan_status: 'done', pr_state: null, pr_error: 'gh: not authenticated' };
    const response = await api(c, `/threads/${made.id}/export`, { method: 'POST', body: {} });
    assert.equal(response.status, 409); assert.equal(response.body.detail, "Couldn't check the pull request");
    assert.equal(c.machine.calls.some((call) => call.path === '/v1/handoff' && call.body?.action === 'push'), false);
  } finally { await close(c); }
});

test('banner reports remote states and caches inspection', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { hub } = await exportFixture(); await hub.exportThread(id); const thread = await hub.thread(id); let calls = 0;
  hub.client.handoff = async () => { calls++; return { remote_tip: thread.handed_off.head }; };
  assert.equal((await hub.handoffBanner(id)).state, 'unchanged'); assert.equal((await hub.handoffBanner(id)).state, 'unchanged'); assert.equal(calls, 1);
  hub.handoffInspect.clear(); hub.client.handoff = async () => ({ remote_tip: 'b'.repeat(40), picked_up_at: at });
  assert.deepEqual(await hub.handoffBanner(id), { state: 'moved', at: thread.handed_off.at, picked_up_at: at });
  await fs.writeFile(path.join(hub.stateDir, 'revoke.json'), JSON.stringify([{ thread_id: id, sha: 'b'.repeat(40) }]));
  hub.handoffInspect.clear(); assert.equal((await hub.handoffBanner(id)).state, 'own-cancelled');
  hub.handoffInspect.clear(); hub.client.handoff = async () => { throw new Error('offline'); }; assert.equal((await hub.handoffBanner(id)).state, 'inspect-failed');
});
test('download recovery selects matching head, and startup sweeps stray files', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { hub } = await exportFixture(); const result = await hub.exportThread(id); const dir = path.join(hub.stateDir, 'handoffs'); const base = path.join(dir, `${id}.json`);
  const old = JSON.parse(result.bytes); old.head = 'b'.repeat(40); await fs.writeFile(base, JSON.stringify(old)); await fs.writeFile(`${base}.new`, result.bytes);
  assert.equal(JSON.parse((await hub.handoffFile(id)).bytes).head, 'a'.repeat(40));
  await fs.writeFile(`${base}.new`, result.bytes); await fs.writeFile(path.join(dir, 'stray.json'), '{}'); await fs.writeFile(path.join(dir, 'stray.json.new'), '{}');
  const op = await hub.thread(id); op.id = '123456abcdef'; delete op.handed_off; op.handoff_op = {}; await hub.save(op); await fs.writeFile(path.join(dir, `${op.id}.json`), '{}');
  await hub.init();
  assert.equal(JSON.parse(await fs.readFile(base)).head, 'a'.repeat(40));
  await assert.rejects(fs.stat(`${base}.new`), { code: 'ENOENT' }); await assert.rejects(fs.stat(path.join(dir, 'stray.json')), { code: 'ENOENT' }); await assert.rejects(fs.stat(path.join(dir, 'stray.json.new')), { code: 'ENOENT' }); assert.ok(await fs.stat(path.join(dir, `${op.id}.json`)));
});
test('download waits for export to finish its rename', async () => {
  const { hub, status } = await exportFixture(); let release; let pushed;
  const started = new Promise((resolve) => { pushed = resolve; }); const gate = new Promise((resolve) => { release = resolve; });
  hub.client.handoff = async (machine, request) => { if (request.action === 'status') return status; pushed(); await gate; return { head: status.head, repository: status.repository }; };
  const exporting = hub.exportThread(id); await started; const downloading = hub.handoffFile(id); release();
  const [exported, downloaded] = await Promise.all([exporting, downloading]); assert.ok(exported.bytes.equals(downloaded.bytes));
});

test('an admitted upload blocks export until its stream completes', async () => {
  const http = require('node:http'); const { setup, close, api, thread: makeThread } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); const thread = await hub.thread(made.id);
    thread.slug = 'plan'; thread.sessions[0].turn_ended = true; thread.sessions[0].queue = []; await hub.save(thread);
    c.machine.handoffReplies.status = { dirty: false, branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', plan_status: 'approved' };
    const target = new URL(`${c.server.url}/api/threads/${made.id}/uploads?name=part`);
    let finish; const completed = new Promise((resolve, reject) => { finish = http.request(target, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin, 'content-length': 4 } }, (response) => { response.resume(); response.on('end', resolve); }); finish.on('error', reject); });
    finish.write('ab');
    let view;
    for (let i = 0; i < 100; i++) { view = await api(c, `/threads/${made.id}/chat`); if (view.body.thread.export.reason === 'A file is still uploading') break; await new Promise((resolve) => setTimeout(resolve, 10)); }
    assert.equal(view.body.thread.export.reason, 'A file is still uploading'); finish.end('cd'); await completed;
  } finally { await close(c); }
});

test('page status refresh is background, cached, skips archived and handed-off threads and retains prior results', async () => {
  const { hub, status } = await exportFixture('done'); const calls = []; let release;
  const gate = new Promise((resolve) => { release = resolve; });
  hub.client.handoff = async (machine, input) => { calls.push(input); await gate; return status; };
  const first = await hub.chat(id); assert.equal(first.thread.export.ok, false);
  assert.equal(calls.length, 1); assert.equal(Object.hasOwn(calls[0], 'pr_url'), false);
  await hub.withThread(id, async () => {}); // status is still waiting, without owning the lock
  await hub.chat(id); assert.equal(calls.length, 1);
  release();
  for (let i = 0; i < 100 && !hub.handoffStatus.has(id); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(hub.handoffStatus.get(id), status);
  hub.handoffStatusAt.set(id, Date.now() - 61_000);
  hub.client.handoff = async () => { calls.push({ failed: true }); throw new Error('offline'); };
  const view = await hub.chat(id); assert.equal(view.thread.export.ok, true); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(hub.handoffStatus.get(id), status); await hub.chat(id); assert.equal(calls.length, 2);
  for (const field of ['archived', 'handed_off']) {
    const thread = await hub.thread(id); thread[field] = field === 'archived' ? true : { head: status.head, at }; await hub.save(thread);
    hub.handoffStatusAt.delete(id); await hub.chat(id); assert.equal(calls.length, 2);
    delete thread[field]; await hub.save(thread);
  }
});

test('export cancels asides found after the quiet check', async () => {
  const { hub, status, calls } = await exportFixture();
  const originalThread = hub.thread.bind(hub); const shared = await originalThread(id);
  hub.thread = async () => shared;
  hub.client.handoff = async (machine, request) => {
    if (request.action === 'status') return status;
    shared.asides.push({ status: 'open', turn: { id: 'aside-turn' }, pending: [{ text: 'queued' }] });
    return { head: status.head, repository: status.repository };
  };
  await hub.exportThread(id);
  assert.equal(shared.asides[0].status, 'closed'); assert.equal(shared.asides[0].turn, null); assert.deepEqual(shared.asides[0].pending, []);
  assert.ok(calls.some((call) => call.route === '/v1/aside-turns/aside-turn'));
});

test('handoff banner HTTP route reports each state and the thread list marks handoff', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { setup, close, api, thread: makeThread } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const made = await makeThread(c); const hub = new Hub({ stateDir: c.state });
    for (const [index, state] of ['unchanged', 'moved', 'inspect-failed', 'own-cancelled'].entries()) {
      const current = await hub.thread(made.id); const head = String(index + 1).repeat(40);
      current.slug = 'plan'; current.handed_off = { at, head, stage: 'approved' }; await hub.save(current);
      const tip = state === 'unchanged' ? head : 'f'.repeat(40);
      c.machine.handoffReplies.inspect = state === 'inspect-failed' ? { result: 'failed', error: 'offline' } : { remote_tip: tip, picked_up_at: at };
      if (state === 'own-cancelled') await fs.writeFile(path.join(c.state, 'revoke.json'), JSON.stringify([{ thread_id: made.id, sha: tip }]));
      const response = await api(c, `/threads/${made.id}/handoff`); assert.equal(response.status, 200); assert.equal(response.body.state, state);
    }
    const list = await api(c, '/threads?view=list'); assert.ok(list.body.threads.find((thread) => thread.id === made.id).handed_off);
  } finally { await close(c); }
});

test('validator rejects each malformed scalar and history limit', () => {
  const file = sample();
  const entry = { at, who: 'lead', kind: 'question', text: 'text' };
  for (const change of [
    (f) => { f.format = 'other'; }, (f) => { f.exported_at = 'yesterday'; },
    (f) => { f.thread.title = 'x'.repeat(121); }, (f) => { f.thread.slug = '../bad'; },
    (f) => { f.repository = 'gitlab.com/owner/repo'; }, (f) => { f.head = 'f'.repeat(39); },
    (f) => { f.stage = 'planning'; }, (f) => { f.history = 'bad'; },
    (f) => { f.history = Array(2001).fill(entry); },
    (f) => { f.history = [{ ...entry, at: 'bad' }]; }, (f) => { f.history = [{ ...entry, kind: 'unknown' }]; },
    (f) => { f.history = [{ ...entry, text: 'x'.repeat(20001) }]; },
  ]) { const changed = structuredClone(file); change(changed); assert.equal(valid(changed), false); }
});

test('export uses session stop lifecycle and preserves recovery on rename failure', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { hub } = await exportFixture(); const thread = await hub.thread(id);
  thread.sessions[0].turn_started_at = '2026-11-17T12:00:00.000Z'; thread.sessions[0].quiet_check_at = at;
  await hub.save(thread);
  hub.renameHandoff = async () => { throw new Error('injected rename failure'); };
  const result = await hub.exportThread(id); const stored = await hub.thread(id);
  assert.equal(stored.sessions[0].live, false); assert.equal(stored.sessions[0].quiet_check_at, undefined);
  assert.ok(stored.sessions[0].turns[0].ended_at); assert.ok(await fs.stat(path.join(hub.stateDir, 'handoffs', `${id}.json.new`)));
  assert.ok((await hub.handoffFile(id)).bytes.equals(result.bytes));
});

test('slow banner inspection does not hold the thread lock', async () => {
  const { hub } = await exportFixture(); await hub.exportThread(id); let release, started;
  const gate = new Promise((resolve) => { release = resolve; });
  const called = new Promise((resolve) => { started = resolve; });
  hub.client.handoff = async () => { started(); await gate; return { remote_tip: 'a'.repeat(40) }; };
  const pending = hub.handoffBanner(id); await called;
  const lock = await Promise.race([hub.withThread(id, async () => 'free'), new Promise((resolve) => setTimeout(() => resolve('blocked'), 500))]);
  release(); assert.equal(lock, 'free'); assert.equal((await pending).state, 'unchanged');
});

test('idea answers, retractions, imported anchor, approvals and sudo waiting set export eligibility', () => {
  const { stageFor, exportReason } = require('../app/handoff.js');
  const hub = { runningHandoffOps: new Set(), uploadsInFlight: new Map() };
  const thread = { id, sessions: [], cards: [], sent: [], asides: [] };
  const status = { branch: `wc/${id}`, repository: 'github.com/owner/repo', idea_status: 'confirmed', map_committed: true, plan_status: null };
  thread.cards = [{ kind: 'sudo', state: 'waiting' }]; assert.equal(exportReason(hub, thread, status), 'A root command is waiting');
  const idea = { id: 'idea', kind: 'question', doc: 'IDEA.md', answered: true, at: '2026-11-01T00:00:00.000Z' };
  const planning = { id: 'plan', kind: 'question', answered: true, answered_action: 'answered', at: '2026-11-02T00:00:00.000Z' };
  thread.cards = [idea, planning]; thread.sent = [{ source: 'card', text: '[card idea] answered: yes', at: '2026-11-04T00:00:00.000Z' }, { source: 'card', text: '[card plan] answered: answer', at: '2026-11-05T00:00:00.000Z' }];
  assert.equal(stageFor(thread, status), null);
  thread.sent[1].at = '2026-11-03T00:00:00.000Z'; assert.equal(stageFor(thread, status), 'idea-confirmed');
  thread.sent = []; idea.resolved_at = '2026-11-06T00:00:00.000Z'; planning.resolved_at = '2026-11-07T00:00:00.000Z'; assert.equal(stageFor(thread, status), null);
  planning.retracted_at = '2026-11-08T00:00:00.000Z'; assert.equal(stageFor(thread, status), 'idea-confirmed');
  thread.cards = [planning]; delete planning.retracted_at; thread.imported = { at: '2026-11-08T00:00:00.000Z' }; assert.equal(stageFor(thread, status), 'idea-confirmed');
  thread.imported.at = '2026-11-06T00:00:00.000Z'; assert.equal(stageFor(thread, status), null);
  delete thread.imported; assert.equal(stageFor(thread, status), null);
  status.plan_status = 'approved'; thread.cards = [{ kind: 'approval', answered: true, answered_action: 'start-building' }]; assert.equal(stageFor(thread, status), null);
  thread.cards[0].retracted_at = at; assert.equal(stageFor(thread, status), 'approved');
});

test('done export supplies its PR URL and rejects a non-open PR', async () => {
  const { hub, calls, status } = await exportFixture('done'); status.pr_state = 'CLOSED';
  await assert.rejects(hub.exportThread(id), /merged or closed/);
  assert.equal(calls[0].pr_url, 'https://github.com/owner/repo/pull/1'); assert.equal(calls.length, 1);
});

test('chat permits concurrent mutation and uses one snapshot for handoff projection', async () => {
  const { hub } = await exportFixture(); let release, started;
  const gate = new Promise(r => { release = r; }); const called = new Promise(r => { started = r; });
  hub.call = async (_, route) => { if (route.split('?')[0].endsWith('/transcript')) { started(); await gate; } return {}; };
  const reading = hub.chat(id);
  try {
    await called;
    await Promise.race([hub.withThread(id, async () => { const thread = await hub.thread(id); thread.handed_off = { at, head: 'a'.repeat(40), stage: 'approved' }; await hub.save(thread); }), new Promise((_, reject) => setTimeout(() => reject(new Error('mutation blocked')), 1000))]);
  } finally { release(); }
  const result = await reading;
  assert.equal(result.thread.handed_off, undefined); assert.equal(result.thread.handoff_op, null);
  assert.deepEqual(result.thread.export, { ok: !hub.exportReason({ ...(await hub.thread(id)), handed_off: undefined }, hub.handoffStatus.get(id)), reason: hub.exportReason({ ...(await hub.thread(id)), handed_off: undefined }, hub.handoffStatus.get(id)) });
});

for (const mode of ['start', 'finish', 'cancel']) test(`chat reassembles when handoff ${mode} occurs during transcript read`, async () => {
  const { hub } = await exportFixture(); let release, started, serialized;
  const gate = new Promise(r => { release = r; }); const called = new Promise(r => { started = r; });
  const entered = new Promise(r => { serialized = r; });
  const original = hub.withChatThread.bind(hub); hub.withChatThread = (key, fn) => { serialized(); return original(key, fn); };
  const thread = await hub.thread(id);
  if (mode !== 'start') { thread.handoff_op = { kind: 'advance', last_error: 'failed', claim_landed: false }; await hub.save(thread); }
  let calls = 0; hub.call = async (_, route) => { if (route.split('?')[0].endsWith('/transcript') && ++calls === 1) { started(); await gate; } return {}; };
  let refreshed = 0; hub.refreshHandoffStatus = async () => { refreshed++; };
  const reading = hub.chat(id); let unlock; let op;
  try {
    await called;
    if (mode === 'start') {
      let acquired; const locked = new Promise(r => { acquired = r; }); const held = new Promise(r => { unlock = r; });
      op = hub.withThread(id, async () => { acquired(); await held; }); await locked; hub.runningHandoffOps.add(id); release(); await entered;
      assert.equal(hub.handoffStatusAt.has(id), false); hub.runningHandoffOps.delete(id); unlock(); await op;
    } else {
      await hub.withThread(id, async () => { const current = await hub.thread(id); delete current.handoff_op; if (mode === 'finish') current.handed_off = { at, head: 'a'.repeat(40), stage: 'approved' }; await hub.save(current); });
      assert.equal(hub.handoffStatusAt.has(id), false); release();
    }
    const result = await reading;
    assert.equal(result.thread.handoff_op, null);
    assert.equal(Boolean(result.thread.handed_off), mode === 'finish');
    assert.equal(result.thread.export.reason, hub.exportReason(await hub.thread(id), hub.handoffStatus.get(id)));
    assert.equal(refreshed, mode === 'finish' ? 0 : 1);
    assert.ok(calls >= 2);
  } finally { hub.runningHandoffOps.delete(id); if (unlock) unlock(); release(); if (op) await op; }
});

test('handoff versions translate v1 and enforce their history labels', () => {
  const file = sample();
  file.history = [{ at, who: 'user', kind: 'message', text: 'hello' }];
  assert.equal(file.version, 4);
  assert.equal(validateHandoffFile(JSON.stringify(file)).file.history[0].who, 'user');
  const old = { format: 'wheelchair-handoff', version: 1, exported_at: at, thread: { id, title: 'Title', slug: 'plan' }, repository: 'github.com/owner/repo', branch: `wc/${id}`, head: 'a'.repeat(40), stage: 'approved', history: [{ at, who: 'collin', kind: 'message', text: 'hello' }] };
  const v2 = { format: 'wheelchair-handoff', version: 2, exported_at: at, thread: { id, title: 'Title', slug: 'plan' }, repository: 'github.com/owner/repo', branch: `wc/${id}`, head: 'a'.repeat(40), stage: 'approved', history: [{ at, who: 'user', kind: 'message', text: 'hello' }] };
  assert.equal(validateHandoffFile(JSON.stringify(v2)).ok, true);
  const translated = validateHandoffFile(JSON.stringify(old));
  assert.equal(translated.file.history[0].who, 'user');
  for (const [version, who, what] of [[1, 'user', 'invalid history'], [2, 'collin', 'invalid history'], [7, 'user', 'unknown format or version']]) {
    const bad = structuredClone(version === 1 ? old : v2); bad.version = version; bad.history[0].who = who;
    assert.equal(validateHandoffFile(JSON.stringify(bad)).what, what);
  }
  const reexport = buildHandoffFile({ id, title: 'Title', slug: 'plan', imported: { at, history: translated.file.history }, sent: [], cards: [] }, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.equal(reexport.version, 4); assert.equal(reexport.history[0].who, 'user');
});

test('v3 exports only this thread’s lessons in transferable scope', () => {
  const lesson = { text: 'Remember', saved_by: 'agent', saved_at: '2026-01-01T00:00:00Z', thread: id };
  const thread = { id, title: 'Title', slug: 'plan', project: '/source' };
  const result = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo', lessons: {
    worker: [lesson, { ...lesson, text: 'Scoped', project: '/source', provider: 'gpt' }, { ...lesson, project: '/else' }, { ...lesson, thread: 'other' }],
  } });
  assert.deepEqual(result.lessons, [
    { role: 'worker', text: 'Remember', saved_by: 'agent', saved_at: lesson.saved_at },
    { role: 'worker', text: 'Scoped', provider: 'gpt', project: true, saved_by: 'agent', saved_at: lesson.saved_at },
  ]);
  assert.equal(validateHandoffFile(JSON.stringify({ ...result, lessons: null })).what, 'invalid lessons');
  assert.equal(validateHandoffFile(JSON.stringify({ ...result, lessons: [null] })).ok, true);
  assert.equal(validateHandoffFile(JSON.stringify({ ...result, version: 2 })).what, 'invalid fields');
  const { lessons, ...withoutLessons } = result;
  assert.equal(validateHandoffFile(JSON.stringify(withoutLessons)).ok, true);
});


test('export download includes exactly the saved lessons for the thread', async () => {
  const { hub } = await exportFixture();
  const settings = require('../app/settings.js');
  const base = { saved_by: 'agent', saved_at: at };
  await settings.update(hub, (value) => { value.lessons.worker = [
    { id: 'L000001', text: 'Thread lesson', thread: id, ...base },
    { id: 'L000002', text: 'Other thread', thread: 'other', ...base },
    { id: 'L000003', text: 'Project lesson', project: '/repo', ...base },
    { id: 'L000004', text: 'Other project', project: '/other', ...base },
    { id: 'L000005', text: 'Thread project', project: '/repo', thread: id, ...base },
  ]; });
  const result = await hub.exportThread(id);
  const downloaded = await hub.handoffFile(id);
  assert.deepEqual(JSON.parse(downloaded.bytes).lessons, [
    { role: 'worker', text: 'Thread lesson', ...base },
    { role: 'worker', text: 'Thread project', project: true, ...base },
  ]);
  assert.deepEqual(downloaded.bytes, result.bytes);
});

test('handoff exports and validates artifact and legacy diagram history', () => {
  const thread = { id, title: 'Title', slug: 'plan', sent: [], cards: [{ at, kind: 'artifact', title: 'New' }, { at, kind: 'diagram', title: 'Old' }] };
  const file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.deepEqual(file.history.map(({ kind, text }) => [kind, text]), [['artifact', 'New'], ['diagram', 'Old']]);
  assert.ok(valid(file));
});

test('handoff carries only explicit valid verification overrides', () => {
  const options = { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' };
  const thread = { id, title: 'Title', slug: 'plan' };
  for (const value of [undefined, null, 'full', 'quick', 'skip']) {
    const file = buildHandoffFile({ ...thread, verification: value }, options);
    assert.equal(Object.hasOwn(file.thread, 'verification'), value != null);
    if (value != null) assert.equal(file.thread.verification, value);
    assert.equal(valid(file), true);
  }
  const file = sample(); file.thread.verification = null; assert.equal(valid(file), true);
  for (const value of ['other', '', 1, true, {}, []]) { file.thread.verification = value; assert.equal(valid(file), false); }
});

test('v4 package exports refresh owned outcomes and preserve away outcomes and member links', () => {
  const { stageFor, exportReason } = require('../app/handoff.js');
  const merged = '111111111111', archived = '222222222222', away = '333333333333';
  const item = (name, thread) => ({ id: name, title: name, scope: `${name} scope`, needs: [], thread });
  const coordinator = { id, title: 'Coordinator', slug: null, cards: [], sessions: [], package: { created_at: at, rev: 1, confirmed_rev: 1, finished_at: null, items: [item('one', merged), item('two', archived), { ...item('three', away), merged_url: 'carried' }] } };
  const members = new Map([[merged, { id: merged, merge_noticed_url: 'merged' }], [archived, { id: archived, archived: true }], [away, { id: away, archived: true, handed_off: {} }], [id, coordinator]]);
  const options = { head: 'a'.repeat(40), stage: 'package', repository: 'github.com/owner/repo', threadsById: members };
  const result = buildHandoffFile(coordinator, options);
  assert.equal(result.version, 4); assert.ok(valid(result));
  assert.equal(result.package.items[0].merged_url, 'merged'); assert.equal(result.package.items[1].archived, true);
  assert.equal(result.package.items[2].merged_url, 'carried'); assert.equal(result.package.items[2].archived, undefined);
  const status = { branch: `wc/${id}`, repository: options.repository };
  assert.equal(stageFor(coordinator, status), 'package'); assert.equal(exportReason({}, coordinator, status), null);
  coordinator.cards.push({ kind: 'merged' }); assert.equal(exportReason({}, coordinator, status), null);
  const member = { id: merged, title: 'Member', slug: 'part', package_of: id, package_item: 'one' };
  assert.deepEqual(buildHandoffFile(member, { ...options, stage: 'approved' }).package_of, { id, title: 'Coordinator', item: 'one', item_title: 'one', scope: 'one scope' });
  member.package_of_info = { title: 'Carried', item_title: 'Part', scope: 'Scope' };
  assert.deepEqual(buildHandoffFile(member, { ...options, stage: 'approved', threadsById: new Map() }).package_of, { id, title: 'Carried', item: 'one', item_title: 'Part', scope: 'Scope' });
  const bad = structuredClone(result); bad.package.items[0].archived = false; assert.equal(valid(bad), false);
});

test('slugless coordinator exports and member export records repository on coordinator', async () => {
  const f = await exportFixture();
  const pkg = { created_at: at, rev: 0, confirmed_rev: null, items: [], finished_at: null };
  f.thread.slug = null; f.thread.package = pkg; await f.hub.save(f.thread);
  const out = await f.hub.exportThread(id); assert.equal(JSON.parse(out.bytes).stage, 'package');
  assert.equal(Object.hasOwn(f.calls.find(c => c.action === 'status'), 'slug'), false);
  const g = await exportFixture(); const coordinator = { id: '111111111111', title: 'Coordinator', package: { ...pkg, items: [{ id: 'part', title: 'Part', scope: 'Scope', needs: [], thread: id }] } };
  await g.hub.save(coordinator); g.thread.package_of = coordinator.id; g.thread.package_item = 'part'; await g.hub.save(g.thread);
  const member = JSON.parse((await g.hub.exportThread(id)).bytes);
  assert.equal(member.package_of.title, 'Coordinator'); await g.hub.withThread(coordinator.id, async () => {}); assert.equal((await g.hub.thread(coordinator.id)).package.repository, 'github.com/owner/repo');
});

test('member export resolves before a held coordinator lock and stamps its repository after release', async () => {
  const f = await exportFixture();
  const coordinatorId = '111111111111';
  const coordinator = { id: coordinatorId, title: 'Coordinator', package: { created_at: at, rev: 0, confirmed_rev: null, items: [{ id: 'part', title: 'Part', scope: 'Scope', needs: [], thread: id }], finished_at: null } };
  f.thread.package_of = coordinatorId; f.thread.package_item = 'part'; await f.hub.save(f.thread); await f.hub.save(coordinator);
  let release, entered;
  const enteredLock = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  const locking = f.hub.withThread(coordinatorId, async () => { entered(); await held; });
  await enteredLock;
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('member export waited on coordinator lock')), 3000); });
  let exported;
  try {
    exported = await Promise.race([f.hub.exportThread(id), deadline]);
  } finally {
    clearTimeout(timer);
    release();
  }
  await locking;
  await f.hub.withThread(coordinatorId, async () => {});
  assert.deepEqual(Object.keys(exported).sort(), ['bytes', 'filename']);
  assert.equal((await f.hub.thread(coordinatorId)).package.repository, 'github.com/owner/repo');
});

function galleryFixture() {
  const member = (id) => ({id, kind:'artifact', plan:'plan', artifact:id, title:id, format:'mockup', width:800, height:600, at});
  const a = member('a'), b = member('b');
  const version = {id:'A', label:null, origin:'publication', created_at:at, members:['a']};
  const thread = {id, title:'Gallery', slug:'plan', cards:[a,b], gallery:{versions:[version], current:'A'}};
  return {thread, a, b, version};
}
test('gallery export includes published and standalone members only when eligible', () => {
  const {thread} = galleryFixture();
  const file = buildHandoffFile(thread, {head:'a'.repeat(40),stage:'approved',repository:'github.com/owner/repo'});
  assert.deepEqual(file.gallery.members.map(m => m.id), ['a','b']);
  assert.deepEqual(file.gallery.versions.map(v => v.id), ['A']); assert.equal(file.gallery.current, 'A'); assert.ok(valid(file));
  assert.equal(Object.hasOwn(sample(), 'gallery'), false);
});
test('malformed gallery payloads are refused', () => {
  const {thread} = galleryFixture();
  const file = buildHandoffFile(thread, {head:'a'.repeat(40),stage:'approved',repository:'github.com/owner/repo'});
  const edits = [g => g.versions[0].members = ['missing'], g => g.members.push({...g.members[0]}), g => g.members = Array.from({length:501}, (_,i) => ({...g.members[0], id:String(i)})), g => g.members[0].artifact = 'a..b', g => g.members[0].format = 'graph', g => g.current = 'missing', g => {g.members = Array.from({length:51}, (_,i) => ({...g.members[0], id:String(i)})); g.versions[0].members = g.members.map(m => m.id);}];
  for (const edit of edits) { const changed = structuredClone(file); edit(changed.gallery); assert.equal(valid(changed), false); }
});

// Mockup replies and approvals (handoff version 5), as the gallery stores them.
const T = (n) => new Date(Date.parse(at) + n * 1000).toISOString();
function groupThread() {
  const member = (name) => ({id:name, kind:'artifact', plan:'plan', artifact:name, title:name, format:'mockup', width:390, height:844, at});
  const versions = [
    {id:'A', label:null, origin:'publication', created_at:T(1), members:['a', 'b'], prev_version_id:null, baseline:'initial', delta:{added:['a', 'b'], removed:[], reordered:false, order:['a', 'b']}, reply_id:'r1', result_id:'secret-result', publication_meta:{caption:'x', reply_to:null, notes:{}}},
    {id:'B', label:null, origin:'publication', created_at:T(2), members:['b', 'c'], prev_version_id:'A', baseline:'known', delta:{added:['c'], removed:['a'], reordered:false, order:['b', 'c']}, reply_id:'r2'},
    {id:'G', label:'Agreed mockups', origin:'agreement', created_at:T(32), members:['c', 'a'], question_id:'q1', prev_version_id:'B'},
  ];
  const replies = [
    {id:'r2', version_id:'B', result_id:'secret-2', accepted_at:T(20), seq:2, kind:'revision', caption:'Second', reply_to:null, notes:{c:'Wider'}},
    {id:'r1', version_id:'A', result_id:'secret-1', accepted_at:T(10), seq:1, kind:'initial', caption:null, reply_to:'queue-7', notes:{}},
  ];
  const question = {id:'q1', kind:'question', created_at:T(30), at:T(30), question:'Agree?', options:[{id:'ok', label:'Approve'}, {id:'swap', label:'Swap a screen'}], answered:true, answered_action:'picked', answered_value:'Approve', answered_at:T(31),
    mockups:{group_id:'ga-1', retry_key:'secret-key', mode:'members', version_id:null, current_at:'B', approve:'ok', swap:'swap', members:[{id:'c', version_id:'B'}, {id:'a', version_id:'A'}], proposed_at:T(30), request:{secret:true}}};
  const thread = {id, title:'Gallery', slug:'plan', sent:[{at:T(9), source:'user', text:'make it wider', queue_id:'queue-7', to:'lead'}], cards:[...['a', 'b', 'c'].map(member), question],
    gallery:{versions, current:'G', replies, seq:2, agreements:{q1:{question_id:'q1', group_id:'ga-1', version_id:'G', decision:'Use these', evidence:{type:'press', message_id:null}, at:T(32), promoted:true}}}};
  return {thread};
}
const build = (thread, extra = {}) => buildHandoffFile(thread, {head:'a'.repeat(40), stage:'approved', repository:'github.com/owner/repo', ...extra});
test('v5 export projects replies, agreements, approvals and version provenance without private fields', () => {
  const file = build(groupThread().thread);
  assert.equal(file.version, 5);
  const g = file.gallery.groups;
  assert.deepEqual(g.replies.map(r => r.id), ['r1', 'r2']);
  assert.equal(g.replies[0].reply_to, 'queue-7'); assert.equal(file.history.find(e => e.id === 'queue-7').text, 'make it wider');
  assert.deepEqual(g.approvals[0].members, [{id:'c', version_id:'B'}, {id:'a', version_id:'A'}]);
  assert.deepEqual([g.approvals[0].state, g.approvals[0].answered_value], ['answered', 'Approve']);
  assert.deepEqual(g.agreements, [{question_id:'q1', group_id:'ga-1', version_id:'G', at:T(32)}]);
  assert.deepEqual(Object.keys(g.approvals[0]).sort(), ['answered_value', 'at', 'group_id', 'id', 'members', 'mode', 'options', 'proposed_at', 'question', 'settled_version_id', 'state', 'version_id']);
  assert.deepEqual(file.gallery.versions[1].delta, {added:['c'], removed:['a'], reordered:false, order:['b', 'c']});
  assert.equal(file.gallery.versions[2].origin, 'agreement');
  const text = JSON.stringify(file);
  for (const secret of ['secret-result', 'secret-1', 'secret-key', 'publication_meta', 'retry_key', 'Use these', 'evidence', 'decision', 'promoted', 'answered_action']) assert.equal(text.includes(secret), false, secret);
  assert.equal(validateHandoffFile(text).ok, true);
  const plain = groupThread().thread; plain.gallery = {versions:[{id:'A', label:null, origin:'publication', created_at:T(1), members:['a']}], current:'A'}; plain.cards = plain.cards.filter(c => c.kind !== 'question'); plain.sent = [{at:T(9), source:'user', text:'hi', queue_id:'x', to:'lead'}];
  const legacy = build(plain); assert.equal(legacy.version, 4); assert.equal(legacy.history.some(e => 'id' in e), false);
});
test('a pending approval keeps its state, and imported read-only approvals re-export unchanged', () => {
  const {thread} = groupThread();
  const q = thread.cards.find(c => c.id === 'q1'); q.answered = false; delete q.answered_action; delete q.answered_value;
  assert.equal(build(thread).gallery.groups.approvals[0].state, 'pending');
  Object.assign(q, {retracted_at:T(35)});
  assert.deepEqual([build(thread).gallery.groups.approvals[0].state, build(thread).gallery.groups.approvals[0].answered_value], ['withdrawn', null]);
  const first = build(groupThread().thread), again = groupThread().thread;
  Object.assign(again.cards.find(c => c.id === 'q1'), {answered:true, replaced:true, mockups:{...again.cards.find(c => c.id === 'q1').mockups, read_only:true, original_state:'pending', original_at:null}});
  assert.equal(build(again).gallery.groups.approvals[0].state, 'pending'); assert.equal(first.gallery.groups.approvals[0].state, 'answered');
});
test('reply target keeps its exact public id, comes from public history when the receipt lacks it, and is omitted when unavailable', () => {
  const {thread} = groupThread();
  thread.sent = [{at:T(9), source:'user', text:'make it wider'}]; // no exact id on the receipt
  assert.equal(build(thread).gallery.groups.replies[0].reply_to, null);
  const found = build(thread, {publicUsers:new Map([['queue-7', {at:T(9), text:'make it wider'}], ['other', {at:T(9), text:'make it wider'}]])});
  assert.equal(found.gallery.groups.replies[0].reply_to, 'queue-7');
  assert.deepEqual(found.history.filter(e => e.id).map(e => e.id), ['queue-7']);
  // The same time and text with another id never counts.
  thread.sent = [{at:T(9), source:'user', text:'make it wider', queue_id:'queue-8'}];
  assert.equal(build(thread).gallery.groups.replies[0].reply_to, null);
  // Trimming the entry that bore the id drops the link instead of guessing another.
  const many = Array.from({length:2100}, (_, i) => ({at:T(100 + i), who:'user', kind:'message', text:String(i)}));
  const trimmed = groupThread().thread; trimmed.imported = {at:T(0), history:[{at:T(9), who:'user', kind:'message', text:'make it wider', id:'queue-7'}, ...many]}; trimmed.sent = [];
  const out = build(trimmed);
  assert.ok(out.history.length <= 2000); assert.equal(out.gallery.groups.replies[0].reply_to, null); assert.equal(valid(out), true);
  trimmed.imported.history = [{at:T(9), who:'user', kind:'message', text:'make it wider', id:'queue-7'}];
  assert.equal(build(trimmed).gallery.groups.replies[0].reply_to, 'queue-7');
});
test('malformed groups, ids, versions and envelope are refused', () => {
  const file = build(groupThread().thread);
  const bad = [
    f => { f.gallery.groups.extra = 1; }, f => { delete f.gallery.groups; }, f => { delete f.gallery.groups.agreements; }, f => { f.gallery.groups.replies = {}; },
    f => { f.gallery.groups.replies[0].extra = 1; }, f => { f.gallery.groups.replies[1].id = f.gallery.groups.replies[0].id; },
    f => { f.gallery.groups.replies[0].id = 'other'; }, f => { f.gallery.groups.replies[0].version_id = 'B'; },
    f => { f.gallery.groups.replies[0].seq = 2; }, f => { f.gallery.groups.replies[0].kind = 'sideways'; },
    f => { f.gallery.groups.replies[0].accepted_at = 'yesterday'; }, f => { f.gallery.groups.replies[1].caption = 'x\ny'; }, f => { f.gallery.groups.replies[1].caption = 'x'.repeat(141); },
    f => { f.gallery.groups.replies[0].reply_to = ''; }, f => { f.gallery.groups.replies[1].notes = {a:'not an added preview'}; }, f => { f.gallery.groups.replies[1].notes = {c:'x\ny'}; },
    f => { f.gallery.groups.approvals[0].group_id = f.gallery.groups.replies[0].id; }, f => { f.gallery.groups.approvals[0].approve = 'ok'; }, f => { f.gallery.groups.agreements[0].decision = 'x'; },
    f => { f.gallery.groups.approvals[0].state = 'maybe'; }, f => { f.gallery.groups.approvals[0].mode = 'version'; },
    f => { f.gallery.groups.approvals[0].members = [{id:'c', version_id:'A'}, {id:'a', version_id:'A'}]; }, f => { f.gallery.groups.approvals[0].members = [{id:'c', version_id:null}, {id:'c', version_id:null}]; },
    f => { f.gallery.groups.approvals[0].members = [{id:'missing', version_id:null}]; }, f => { f.gallery.groups.approvals[0].members = []; },
    f => { f.gallery.groups.agreements[0].question_id = 'nope'; }, f => { f.gallery.groups.agreements[0].version_id = 'nope'; }, f => { f.gallery.groups.agreements[0].evidence = {type:'press'}; },
    f => { f.gallery.groups.agreements.push({...f.gallery.groups.agreements[0]}); },
    f => { f.gallery.versions[1].delta.order = ['c', 'b']; }, f => { f.gallery.versions[1].delta.added = ['a']; }, f => { f.gallery.versions[1].delta.removed = ['b']; },
    f => { f.gallery.versions[1].baseline = 'guess'; }, f => { f.gallery.versions[1].prev_version_id = 'B'; }, f => { f.gallery.versions[1].reply_id = 'missing'; }, f => { f.gallery.versions[0].reply_id = null; },
    f => { f.gallery.versions[2].origin = 'other'; }, f => { f.gallery.versions[0].result_id = 'leak'; },
    f => { f.history[0].id = 'dup'; f.history.push({...f.history[0]}); }, f => { f.history.push({at, who:'lead', kind:'message', text:'x', id:'lead-id'}); }, f => { f.history[0].id = ''; },
    f => { f.gallery.groups.replies = Array.from({length:201}, (_, i) => ({...f.gallery.groups.replies[0], id:`g${i}`, seq:i + 10})); },
  ];
  for (const [i, edit] of bad.entries()) { const changed = structuredClone(file); edit(changed); assert.equal(valid(changed), false, `edit ${i}`); }
  const v4 = structuredClone(file); v4.version = 4; assert.equal(validateHandoffFile(JSON.stringify(v4)).what, 'invalid gallery');
  const v4plain = structuredClone(file); v4plain.version = 4; delete v4plain.gallery.groups; v4plain.history = v4plain.history.map(({id: _id, ...rest}) => rest);
  v4plain.gallery.versions = v4plain.gallery.versions.map(({id, label, origin, created_at, members}) => ({id, label, origin: origin === 'agreement' ? 'recovery' : origin, created_at, members}));
  assert.equal(valid(v4plain), true);
  v4plain.version = 3; assert.equal(valid(v4plain), false);
  const noGallery = structuredClone(file); delete noGallery.gallery; assert.equal(valid(noGallery), false);
});
test('structured group data that cannot fit is refused visibly instead of being cut', () => {
  const {thread} = groupThread();
  const ids = Array.from({length:50}, (_, i) => `m${i}`.padEnd(100, 'x'));
  thread.cards = ids.map((mid, i) => ({id:mid, kind:'artifact', plan:'plan', artifact:`s${i}`, title:`s${i}`, format:'mockup', width:390, height:844, at}));
  thread.gallery = {versions:[{id:'V', label:null, origin:'publication', created_at:T(1), members:ids}], current:'V', replies:[], agreements:{}, seq:0};
  for (let i = 0; i < 199; i++) {
    thread.gallery.versions.push({id:`V${i}`, label:null, origin:'publication', created_at:T(2 + i), members:ids, prev_version_id:null, baseline:'initial', delta:{added:ids, removed:[], reordered:false, order:ids}, reply_id:`r${i}`});
    thread.gallery.replies.push({id:`r${i}`, version_id:`V${i}`, accepted_at:T(2 + i), seq:i + 1, kind:'initial', caption:null, reply_to:null, notes:Object.fromEntries(ids.map(m => [m, 'n'.repeat(200)]))});
  }
  for (let i = 0; i < 200; i++) thread.cards.push({id:`q${i}`, kind:'question', created_at:T(i), at:T(i), question:'q'.repeat(20000), options:[{id:'ok', label:'Approve'}, {id:'swap', label:'Swap'}], answered:false,
    mockups:{group_id:`ga-${i}`, mode:'members', version_id:null, approve:'ok', swap:'swap', members:ids.map(m => ({id:m, version_id:'V'})), proposed_at:T(i)}});
  assert.throws(() => build(thread), (error) => error.status === 422 && /too large or invalid to hand off/.test(error.message));
  thread.cards = thread.cards.filter(c => c.kind !== 'question' || Number(c.id.slice(1)) < 5);
  assert.equal(valid(build(thread)), true);
});
test('a provisional recovered set keeps its marker in v5 and only recoveries may carry it', () => {
  const thread = {id, title:'Gallery', slug:'plan', sent:[], cards:[{id:'a', kind:'artifact', plan:'plan', artifact:'a', title:'a', format:'mockup', width:390, height:844, at}],
    gallery:{versions:[{id:'R', label:'Agreed mockups', origin:'recovery', provisional:true, created_at:T(1), members:['a']}], current:'R'}};
  const file = build(thread);
  assert.equal(file.version, 5); assert.equal(file.gallery.versions[0].provisional, true); assert.equal(valid(file), true);
  delete thread.gallery.versions[0].provisional;
  assert.equal(build(thread).version, 4);
  const bad = structuredClone(file); bad.gallery.versions[0].origin = 'publication'; assert.equal(valid(bad), false);
  const falsy = structuredClone(file); falsy.gallery.versions[0].provisional = false; assert.equal(valid(falsy), false);
});
test('a typed approval answer is never copied, while settled status and version are carried', () => {
  const {thread} = groupThread();
  const q = thread.cards.find(c => c.id === 'q1'); Object.assign(q, {answered_action:'answered', answered_value:'my private typed words'});
  const file = build(thread), a = file.gallery.groups.approvals[0];
  assert.deepEqual([a.state, a.answered_value, a.settled_version_id], ['answered', null, 'G']);
  assert.equal(JSON.stringify(file.gallery).includes('private typed words'), false);
  q.answered_value = 'Approve'; assert.equal(build(thread).gallery.groups.approvals[0].answered_value, 'Approve');
  const bad = structuredClone(file); bad.gallery.groups.approvals[0].answered_value = 'free text'; assert.equal(valid(bad), false);
  const missing = structuredClone(file); missing.gallery.groups.approvals[0].settled_version_id = 'nope'; assert.equal(valid(missing), false);
});
test('a v5 file can carry package fields', () => {
  const file = build(groupThread().thread);
  file.package = {created_at:at, rev:0, confirmed_rev:null, items:[], finished_at:null};
  assert.equal(valid(file), true);
});
test('only the exact reply target keeps its message id; a proof-only message keeps its text without an id', () => {
  const {thread} = groupThread();
  thread.sent = [{at:T(8), source:'user', text:'yes, approve these', queue_id:'proof-9', to:'lead'}, {at:T(9), source:'user', text:'make it wider', queue_id:'queue-7', to:'lead'}];
  const file = build(thread);
  assert.deepEqual(file.history.filter(e => 'id' in e).map(e => [e.id, e.text]), [['queue-7', 'make it wider']]);
  assert.ok(file.history.some(e => e.text === 'yes, approve these' && !('id' in e)));
  assert.equal(JSON.stringify(file).includes('proof-9'), false);
  assert.equal(valid(file), true);
  const extra = structuredClone(file); extra.history.find(e => e.text === 'yes, approve these').id = 'proof-9'; assert.equal(valid(extra), false);
  const missing = structuredClone(file); delete missing.history.find(e => e.id === 'queue-7').id; assert.equal(valid(missing), false);
  // An id inherited from an earlier import is dropped unless a retained reply still targets it.
  const again = groupThread().thread; again.sent = [];
  again.imported = {at:T(0), history:[{at:T(8), who:'user', kind:'message', text:'old proof', id:'proof-9'}, {at:T(9), who:'user', kind:'message', text:'make it wider', id:'queue-7'}]};
  assert.deepEqual(build(again).history.filter(e => 'id' in e).map(e => e.id), ['queue-7']);
  again.gallery.replies.forEach(r => { r.reply_to = null; });
  const none = build(again); assert.equal(none.history.some(e => 'id' in e), false); assert.equal(valid(none), true);
});
test('an agreement must name exactly the proposed screens, in order, and settle the same version', () => {
  const file = build(groupThread().thread);
  assert.equal(valid(file), true);
  const bad = [
    ['wrong order of identical ids', f => { f.gallery.versions.find(v => v.id === 'G').members = ['a', 'c']; f.gallery.versions.find(v => v.id === 'G').delta = undefined; delete f.gallery.versions.find(v => v.id === 'G').delta; }],
    ['proposal reordered', f => { f.gallery.groups.approvals[0].members.reverse(); }],
    ['other version of other screens', f => { f.gallery.groups.agreements[0].version_id = 'B'; f.gallery.groups.approvals[0].settled_version_id = 'B'; }],
    ['settled version differs', f => { f.gallery.groups.approvals[0].settled_version_id = 'B'; }],
    ['settled version missing', f => { f.gallery.groups.approvals[0].settled_version_id = null; }],
    ['settled without an agreement', f => { f.gallery.groups.agreements = []; }],
  ];
  for (const [name, edit] of bad) { const changed = structuredClone(file); edit(changed); assert.equal(valid(changed), false, name); }
});

// --- Archive: durable exact export bytes and per-attempt markers ---------------------------------
const PRE = 'c'.repeat(40);
// The incarnation a confirmed Archive of this active record carries (the hub's rule, enforced by its State guard); a fixed
// string only while the hub's Archive module is absent from this tree.
function archiveIncarnation(record) { try { return require('../app/archive-confirmed.js').incarnationOf(record); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; return 'i'; } }
async function stagedFixture() {
  const f = await exportFixture(); f.status.remote_has_branch = true; f.status.remote_tip = PRE;
  const pushes = [];
  f.reply = (input) => ({ head: f.status.head, repository: f.status.repository });
  f.hub.client.handoff = async (machine, request) => {
    f.calls.push(request);
    if (request.action === 'status') return f.status;
    pushes.push(request); return f.reply(request);
  };
  f.pushes = pushes;
  return f;
}
const staging = (hub) => require('node:path').join(hub.stateDir, 'handoffs', 'staging', id);
async function stagedFiles(hub) { return (await require('node:fs/promises').readdir(staging(hub)).catch(() => [])).filter((n) => !n.endsWith('.tmp')).sort(); }
const markers = async (hub) => Object.values((await hub.thread(id))._handoff_exports || {});

test('a lost push reply keeps its exact staged bytes and marker through restart and the startup sweep', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const { Hub } = require('../app/hub.js'); const { sweepFiles, ownershipUnresolved } = require('../app/handoff.js');
  const f = await stagedFixture(); f.reply = () => { throw new Error('connection reset'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm the push/);
  const [marker] = await markers(f.hub);
  assert.equal(f.pushes[0].export_id, marker.id); assert.equal(f.pushes[0].pre_push_remote_tip, PRE);
  const dir = staging(f.hub), kept = await fs.readFile(path.join(dir, marker.file));
  assert.equal(marker.head, 'a'.repeat(40)); assert.equal(marker.pre_push_remote_tip, PRE); assert.equal(require('node:crypto').createHash('sha256').update(kept).digest('hex'), marker.sha256);
  assert.equal(validateHandoffFile(kept).ok, true); assert.equal((await fs.stat(dir)).mode & 0o077, 0);
  assert.equal(ownershipUnresolved(await f.hub.thread(id)), true); assert.equal((await f.hub.thread(id)).handed_off, undefined);
  // An unreferenced staged file is an orphan; the marked one is not.
  await fs.writeFile(path.join(dir, 'orphan.json'), '{}');
  const restarted = new Hub({ stateDir: f.hub.stateDir, codeVersion: '' }); await restarted.state.init(); await sweepFiles(restarted);
  assert.deepEqual(await stagedFiles(restarted), [marker.file]); assert.ok((await fs.readFile(path.join(dir, marker.file))).equals(kept));
  assert.equal((await markers(restarted)).length, 1);
});

test('each admitted retry keeps separate staging and a rejected retry settles only its own attempt', async () => {
  const f = await stagedFixture(); f.reply = () => { throw new Error('timeout'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [first] = await markers(f.hub);
  f.reply = (input) => ({ export_id: input.export_id, drained: true, result: 'rejected', remote_tip: PRE });
  await assert.rejects(f.hub.exportThread(id), /Couldn't push the branch to GitHub/);
  const left = await markers(f.hub);
  assert.deepEqual(left.map((m) => m.id), [first.id]); assert.deepEqual(await stagedFiles(f.hub), [first.file]);
  assert.equal(require('../app/handoff.js').ownershipUnresolved(await f.hub.thread(id)), true);
});

test('only an exact drained receipt with a verified unchanged remote tip settles a rejection', async () => {
  const cases = [
    ['unchanged tip', (i) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: PRE }), 0],
    ['tip moved', (i) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: 'd'.repeat(40) }), 1],
    ['tip unreadable', (i) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: null }), 1],
    ['other export receipt', (i) => ({ export_id: 'other', drained: true, result: 'rejected', remote_tip: PRE }), 1],
    ['not drained', (i) => ({ export_id: i.export_id, drained: false, result: 'rejected', remote_tip: PRE }), 1],
    ['unknown result', (i) => ({ export_id: i.export_id, drained: true, result: 'unknown', remote_tip: PRE }), 1],
    ['legacy failure', () => ({ result: 'failed', error: 'rejected' }), 1],
  ];
  for (const [label, reply, left] of cases) {
    const f = await stagedFixture(); f.reply = reply;
    await assert.rejects(f.hub.exportThread(id), label === 'unchanged tip' ? /Couldn't push/ : /Couldn't confirm/, label);
    assert.equal((await markers(f.hub)).length, left, label); assert.equal((await stagedFiles(f.hub)).length, left, label);
    assert.equal((await f.hub.thread(id)).handed_off, undefined, label);
  }
  // A remote that had no branch is verified absent as null, and stays absent after a rejection.
  const f = await stagedFixture(); f.status.remote_has_branch = false; f.status.remote_tip = null;
  f.reply = (i) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: null });
  await assert.rejects(f.hub.exportThread(id), /Couldn't push/); assert.equal(f.pushes[0].pre_push_remote_tip, null); assert.equal((await markers(f.hub)).length, 0);
  // Without a verified starting tip nothing is provably unchanged.
  const g = await stagedFixture(); delete g.status.remote_tip; g.reply = (i) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: null });
  await assert.rejects(g.hub.exportThread(id), /Couldn't confirm/); assert.equal('pre_push_remote_tip' in g.pushes[0], false); assert.equal((await markers(g.hub)).length, 1);
});

test('a refusal from the machine before the push settles, a lost network reply does not', async () => {
  const f = await stagedFixture(); f.reply = () => { throw Object.assign(new Error('bad request'), { status: 422 }); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't push/); assert.equal((await markers(f.hub)).length, 0);
  const g = await stagedFixture(); g.reply = () => { throw Object.assign(new Error('bad gateway'), { status: 502 }); };
  await assert.rejects(g.hub.exportThread(id), /Couldn't confirm/); assert.equal((await markers(g.hub)).length, 1);
});

test('a versioned success publishes its own bytes and retires drained earlier attempts; a legacy success keeps them', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  for (const versioned of [true, false]) {
    const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
    await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
    assert.equal((await markers(f.hub)).length, 2);
    f.reply = versioned ? (i) => ({ export_id: i.export_id, drained: true, result: 'pushed', remote_tip: f.status.head, head: f.status.head, repository: f.status.repository }) : undefined;
    if (!versioned) f.reply = () => ({ head: f.status.head, repository: f.status.repository });
    const result = await f.hub.exportThread(id);
    assert.ok((await f.hub.handoffFile(id)).bytes.equals(result.bytes));
    const stored = await f.hub.thread(id); assert.ok(stored.handed_off);
    assert.equal((await markers(f.hub)).length, versioned ? 0 : 2, `versioned=${versioned}`);
    assert.equal((await stagedFiles(f.hub)).length, versioned ? 0 : 2);
    // A legacy success cannot prove the earlier attempts drained, so the hybrid copy stays unresolved.
    assert.equal(require('../app/handoff.js').ownershipUnresolved(stored), !versioned);
  }
});

test('a versioned success that is not drained publishes and retires only its own attempt; earlier markers and bytes stay unresolved', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { Hub } = require('../app/hub.js');
  const { sweepFiles, ownershipUnresolved } = require('../app/handoff.js');
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const earlier = await markers(f.hub); assert.equal(earlier.length, 2);
  const staged = await Promise.all(earlier.map((m) => fs.readFile(path.join(staging(f.hub), m.file))));
  // This attempt names its own push exactly, but an earlier handler may still survive a restart.
  f.reply = (i) => ({ export_id: i.export_id, drained: false, result: 'pushed', remote_tip: f.status.head, head: f.status.head, repository: f.status.repository });
  const result = await f.hub.exportThread(id);
  assert.ok((await f.hub.handoffFile(id)).bytes.equals(result.bytes));
  const stored = await f.hub.thread(id); assert.ok(stored.handed_off); assert.equal(stored._handed_off_export.sha256, require('node:crypto').createHash('sha256').update(result.bytes).digest('hex'));
  assert.deepEqual((await markers(f.hub)).map((m) => m.id).sort(), earlier.map((m) => m.id).sort());
  assert.equal((await stagedFiles(f.hub)).length, 2); assert.equal(ownershipUnresolved(stored), true);
  // A restart and sweep supersede nothing without a drain.
  const restarted = new Hub({ stateDir: f.hub.stateDir, codeVersion: '' }); await restarted.state.init(); await sweepFiles(restarted);
  assert.equal((await markers(restarted)).length, 2); assert.equal(ownershipUnresolved(await restarted.thread(id)), true);
  for (const [i, m] of earlier.entries()) assert.ok((await fs.readFile(path.join(staging(restarted), m.file))).equals(staged[i]));
  assert.ok((await restarted.handoffFile(id)).bytes.equals(result.bytes));
  // Anything short of a boolean receipt for this exact push settles nothing: no handed-off record, every marker kept.
  for (const [label, reply] of [
    ['drained missing on a versioned reply', (i) => ({ export_id: i.export_id, result: 'pushed', head: f.status.head, repository: f.status.repository })],
    ['drained not a boolean', (i) => ({ export_id: i.export_id, drained: 'yes', result: 'pushed', head: f.status.head, repository: f.status.repository })],
    ['other head', (i) => ({ export_id: i.export_id, drained: false, result: 'pushed', head: 'd'.repeat(40), repository: f.status.repository })],
    ['other export', () => ({ export_id: 'other', drained: false, result: 'pushed', head: f.status.head, repository: f.status.repository })],
  ]) {
    const g = await stagedFixture(); g.reply = reply;
    await assert.rejects(g.hub.exportThread(id), /Couldn't confirm/, label); assert.equal((await markers(g.hub)).length, 1, label); assert.equal((await g.hub.thread(id)).handed_off, undefined, label);
  }
});

test('same-head retry with other bytes and failed publication leaves the first staging until its exact bytes are served', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [first] = await markers(f.hub); const firstBytes = await fs.readFile(path.join(staging(f.hub), first.file));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const versioned = (i) => ({ export_id: i.export_id, drained: true, result: 'pushed', remote_tip: f.status.head, head: f.status.head, repository: f.status.repository });
  f.reply = versioned;
  // Publication fails outright: the download target cannot be written.
  const next = path.join(f.hub.stateDir, 'handoffs', `${id}.json.new`); await fs.mkdir(next, { recursive: true });
  await assert.rejects(f.hub.exportThread(id), /export didn't finish/);
  assert.equal((await f.hub.thread(id)).handed_off, undefined);
  assert.ok((await fs.readFile(path.join(staging(f.hub), first.file))).equals(firstBytes));
  assert.equal((await markers(f.hub)).length, 2);
  // Publication appears to succeed but Download would not serve these bytes: the thread stays active and nothing retires.
  await fs.rmdir(next);
  f.hub.renameHandoff = async (from) => { await fs.writeFile(from, 'tampered'); throw new Error('injected'); };
  await assert.rejects(f.hub.exportThread(id), /export didn't finish/);
  assert.equal((await f.hub.thread(id)).handed_off, undefined); await assert.rejects(f.hub.handoffFile(id), /not found/);
  assert.equal((await markers(f.hub)).length, 3); assert.equal((await stagedFiles(f.hub)).length, 3);
  // Verified exact bytes later retire every earlier attempt.
  const third = await stagedFixture(); third.reply = () => { throw new Error('lost'); };
  await assert.rejects(third.hub.exportThread(id), /Couldn't confirm/);
  await new Promise((resolve) => setTimeout(resolve, 5)); third.reply = (i) => ({ export_id: i.export_id, drained: true, result: 'pushed', remote_tip: third.status.head, head: third.status.head, repository: third.status.repository });
  const done = await third.hub.exportThread(id);
  assert.ok((await third.hub.handoffFile(id)).bytes.equals(done.bytes));
  assert.deepEqual(await stagedFiles(third.hub), []); assert.equal((await markers(third.hub)).length, 0);
});

test('Archive admission wins: an archived or fenced record refuses a new export before anything is pushed', async () => {
  for (const mutate of [(t) => { t.archived = true; }, (t) => { t._archive_operation = { operation_id: 'op', incarnation: archiveIncarnation(t) }; }]) {
    const f = await stagedFixture();
    // The record turns archived after the quiet check, before the guarded reservation.
    f.hub.client.handoff = async (m, r) => {
      f.calls.push(r);
      if (r.action !== 'status') throw new Error('must not push');
      const current = await f.hub.thread(id); mutate(current); await f.hub.save(current);
      return f.status;
    };
    await assert.rejects(f.hub.exportThread(id), /Archived threads can't be exported|Archive is already in progress/);
    assert.equal(f.calls.some((c) => c.action === 'push'), false); assert.deepEqual(await stagedFiles(f.hub), []);
  }
});

test('an Archive admitted while a push is in flight keeps custody; a later definitive rejection settles locally', async () => {
  const { ownershipUnresolved } = require('../app/handoff.js');
  const f = await stagedFixture(); let release; const gate = new Promise((resolve) => { release = resolve; }); let sent;
  const dispatched = new Promise((resolve) => { sent = resolve; });
  f.hub.client.handoff = async (m, r) => { if (r.action === 'status') return f.status; sent(r); await gate; return { export_id: r.export_id, drained: true, result: 'rejected', remote_tip: PRE }; };
  const exporting = f.hub.exportThread(id).catch((e) => e); await dispatched;
  const archiving = await f.hub.thread(id); archiving.archived = true; archiving.archived_at = at; await f.hub.save(archiving);
  assert.equal(ownershipUnresolved(await f.hub.thread(id)), true);
  release(); assert.match((await exporting).message, /Couldn't push/);
  const settled = await f.hub.thread(id); assert.equal(settled.archived, true); assert.equal(ownershipUnresolved(settled), false); assert.deepEqual(await stagedFiles(f.hub), []);
});

test('a successful export that returns after Archive applies local handoff metadata without reopening', async () => {
  const f = await stagedFixture(); let release; const gate = new Promise((resolve) => { release = resolve; }); let sent;
  const dispatched = new Promise((resolve) => { sent = resolve; });
  f.hub.client.handoff = async (m, r) => { if (r.action === 'status') return f.status; sent(r); await gate; return { export_id: r.export_id, drained: true, result: 'pushed', remote_tip: f.status.head, head: f.status.head, repository: f.status.repository }; };
  const exporting = f.hub.exportThread(id).catch(error => error); await dispatched;
  const archiving = await f.hub.thread(id); const fence = { operation_id: 'op', incarnation: archiveIncarnation(archiving) }; archiving.archived = true; archiving.archived_at = at; archiving._archive_operation = fence;
  archiving.asides = [{ id: 'a1', status: 'open', turn: { id: 't1' } }]; await f.hub.save(archiving);
  release(); assert.match((await exporting).message, /Archive is already in progress/);
  const stored = await f.hub.thread(id);
  assert.equal(stored.archived, true); assert.equal(stored.archived_at, at); assert.deepEqual(stored._archive_operation, fence);
  assert.equal(stored.handed_off.head, 'a'.repeat(40)); assert.deepEqual(await markers(f.hub), []);
  // Only local archived metadata changes: the open aside, its turn and the live session are Archive's to close, not the export's.
  assert.equal(stored.asides[0].status, 'open'); assert.deepEqual(stored.asides[0].turn, { id: 't1' }); assert.equal(stored.pending_cancels, undefined); assert.equal(stored.sessions[0].live, true);
  assert.equal(f.calls.some((c) => c.route), false);
  const downloaded = await f.hub.handoffFile(id);
  assert.equal(JSON.parse(downloaded.bytes).head, f.status.head);
  assert.equal(require('node:crypto').createHash('sha256').update(downloaded.bytes).digest('hex'), stored._handed_off_export.sha256);
});

test('staged export evidence is never part of the public chat or handoff file', async () => {
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const { privateFields } = require('../app/packages.js'); assert.equal(privateFields.has('_handoff_exports'), true);
  const thread = await f.hub.thread(id); const file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.equal(JSON.stringify(file).includes('staging'), false); assert.equal(JSON.stringify(file).includes(Object.keys(thread._handoff_exports)[0]), false);
});

// --- Archive, second attempt: exact classification, revision guard, publication binding ----------
const exactReject = (i, tip = PRE) => ({ export_id: i.export_id, drained: true, result: 'rejected', remote_tip: tip });
const exactPush = (f) => (i) => ({ export_id: i.export_id, drained: true, result: 'pushed', remote_tip: f.status.head, head: f.status.head, repository: f.status.repository });
// A test-local double of the State write boundary that enforces `protectExports` on every save.
function guardExports(hub) {
  const save = hub.save.bind(hub);
  hub.save = async (thread) => { const previous = await hub.thread(thread.id).catch(() => null); require('../app/handoff.js').protectExports(previous, thread); return save(thread); };
}

test('classifyPush settles only on a typed exact rejection or an explicit pre-dispatch refusal', () => {
  const { classifyPush } = require('../app/handoff.js');
  const expected = { head: 'a'.repeat(40), repository: 'github.com/o/r' };
  const kind = (reply, tip = PRE) => classifyPush(reply, 'e1', tip, expected).kind;
  assert.equal(kind({ result: 'failed', error: 'x' }), 'unknown');
  assert.equal(kind(undefined), 'unknown'); assert.equal(kind('ok'), 'unknown');
  assert.equal(kind({ head: expected.head, repository: expected.repository }), 'pushed');
  assert.equal(kind({ head: 'b'.repeat(40), repository: expected.repository }), 'unknown');
  assert.equal(kind({ head: expected.head, repository: 'github.com/o/other' }), 'unknown');
  assert.equal(kind({}), 'unknown'); assert.equal(kind({ ok: true }), 'unknown');
  assert.equal(kind({ export_id: 'e1', drained: true, result: 'pushed', head: expected.head, repository: expected.repository }), 'pushed');
  assert.equal(kind({ export_id: 'e1', drained: true, result: 'pushed' }), 'unknown');
  assert.equal(kind({ export_id: 'e1', drained: true, result: 'rejected', remote_tip: PRE }), 'refused');
  assert.equal(classifyPush({ export_id: 'e1', drained: true, result: 'rejected', remote_tip: PRE }, 'e1', undefined, expected).kind, 'unknown');
  assert.equal(kind({ export_id: 'e1', drained: true, result: 'rejected', remote_tip: null }, null), 'refused');
  assert.equal(kind({ export_id: 'e1', drained: true, result: 'failed', remote_tip: PRE }), 'unknown');
});

test('only explicit machine auth or validation statuses settle a thrown push error', async () => {
  const cases = [[400, 0], [401, 0], [403, 0], [422, 0], [404, 1], [409, 1], [429, 1], [500, 1], [502, 1], [undefined, 1]];
  for (const [status, left] of cases) {
    const f = await stagedFixture(); f.reply = () => { throw Object.assign(new Error('x'), status ? { status } : {}); };
    await assert.rejects(f.hub.exportThread(id), left ? /Couldn't confirm/ : /Couldn't push/, String(status));
    assert.equal((await markers(f.hub)).length, left, String(status)); assert.equal((await stagedFiles(f.hub)).length, left, String(status));
  }
});

test('a legacy success needs the exact head and repository, and never retires earlier staging', async () => {
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  f.reply = () => ({ head: 'd'.repeat(40), repository: f.status.repository });
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); assert.equal((await f.hub.thread(id)).handed_off, undefined);
  f.reply = () => ({ head: f.status.head, repository: 'github.com/owner/other' });
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); assert.equal((await markers(f.hub)).length, 3);
  f.reply = () => ({ head: f.status.head, repository: f.status.repository });
  const result = await f.hub.exportThread(id);
  assert.ok((await f.hub.handoffFile(id)).bytes.equals(result.bytes));
  assert.equal((await markers(f.hub)).length, 3 + 1 - 1); // the verified own marker retires, the three earlier attempts stay
  assert.equal(require('../app/handoff.js').ownershipUnresolved(await f.hub.thread(id)), true);
});

test('a failed marker retirement never deletes the staged bytes', async () => {
  const f = await stagedFixture(); f.reply = (i) => exactReject(i);
  const save = f.hub.save.bind(f.hub); let failing = false;
  f.hub.save = async (thread) => { if (failing && !thread._handoff_exports) throw new Error('disk full'); return save(thread); };
  const original = f.hub.client.handoff;
  f.hub.client.handoff = async (m, r) => { if (r.action === 'push') failing = true; return original(m, r); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't push/);
  assert.equal((await markers(f.hub)).length, 1); assert.equal((await stagedFiles(f.hub)).length, 1);
  const [marker] = await markers(f.hub);
  assert.equal(require('node:crypto').createHash('sha256').update(await require('node:fs/promises').readFile(require('node:path').join(staging(f.hub), marker.file))).digest('hex'), marker.sha256);
});

test('every keyed marker change bumps a monotonic revision that stale whole-record saves cannot undo', async () => {
  const { exportRevision, protectExports } = require('../app/handoff.js');
  const f = await stagedFixture(); guardExports(f.hub);
  const revisions = []; const note = async () => revisions.push(exportRevision(await f.hub.thread(id)));
  f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); await note();
  const stale = await f.hub.thread(id);
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/); await note();
  assert.equal((await markers(f.hub)).length, 2);
  // A save of the record read before the second attempt cannot drop its marker.
  await f.hub.save(stale);
  assert.equal((await markers(f.hub)).length, 2); assert.equal(exportRevision(await f.hub.thread(id)), revisions.at(-1));
  // A later rejection settles only its own attempt: a put and a removal, two bumps.
  const beforeReject = await f.hub.thread(id); let midflight;
  f.reply = async (i) => { midflight = structuredClone(await f.hub.thread(id)); return exactReject(i); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't push/); await note();
  assert.equal((await markers(f.hub)).length, 2); assert.equal(Object.keys(midflight._handoff_exports).length, 3);
  // A copy read while the attempt was in flight still carries its marker; saved afterwards it cannot bring it back.
  const stored = await f.hub.thread(id);
  await f.hub.save(midflight); assert.deepEqual(Object.keys((await f.hub.thread(id))._handoff_exports).sort(), Object.keys(stored._handoff_exports).sort());
  const old = structuredClone(beforeReject); old._handoff_exports.ghost = { id: 'ghost', file: 'ghost.json' };
  await f.hub.save(old); assert.equal(Object.hasOwn((await f.hub.thread(id))._handoff_exports, 'ghost'), false);
  // A versioned success retires the rest; stale copies cannot revive any of them.
  f.reply = exactPush(f); await f.hub.exportThread(id); await note();
  assert.deepEqual(await markers(f.hub), []);
  const revived = structuredClone(beforeReject); revived.handed_off = undefined; await f.hub.save(revived);
  assert.deepEqual(await markers(f.hub), []);
  assert.deepEqual(revisions, [...revisions].sort((a, b) => a - b)); assert.equal(new Set(revisions).size, revisions.length);
  // The pure guard: equal or newer revisions are deliberate, older ones are stale.
  const previous = { _handoff_exports: { a: { id: 'a' } }, _handoff_export_revision: 5 };
  const newer = { _handoff_export_revision: 6 }; protectExports(previous, newer); assert.equal(newer._handoff_exports, undefined);
  const older = { _handoff_exports: { b: { id: 'b' } }, _handoff_export_revision: 4 }; protectExports(previous, older); assert.deepEqual(Object.keys(older._handoff_exports), ['a']); assert.equal(older._handoff_export_revision, 5);
  const unversioned = { _handoff_exports: { b: { id: 'b' } } }; protectExports(previous, unversioned); assert.deepEqual(Object.keys(unversioned._handoff_exports), ['a']);
});

test('Archive ownership reports an in-flight or unresolved export at once, without waiting for the thread lock', async () => {
  const ops = require('../app/handoff-ops.js');
  const settled = async (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('waited'), 1500))]);
  // 1. A push is in flight and holds the thread lock for its whole call.
  const f = await stagedFixture(); let release, sent;
  const gate = new Promise((resolve) => { release = resolve; }); const dispatched = new Promise((resolve) => { sent = resolve; });
  f.hub.client.handoff = async (m, r) => { if (r.action === 'status') return f.status; sent(r); await gate; return exactReject(r); };
  const exporting = f.hub.exportThread(id).catch((e) => e); await dispatched;
  const archiving = await f.hub.thread(id); archiving.archived = true; archiving.archived_at = at; archiving._archive_operation = { operation_id: 'op', incarnation: archiveIncarnation(archiving) }; await f.hub.save(archiving);
  const early = await settled(ops.archiveOwnership(f.hub, await f.hub.thread(id)));
  assert.notEqual(early, 'waited'); assert.equal(early.resolved, false); assert.equal(early.local, false); assert.equal(early.reasons[0].code, 'handoff_unresolved'); assert.equal(early.reasons[0].location, '/work');
  release(); assert.match((await exporting).message, /Archive is already in progress/);
  assert.equal((await ops.archiveOwnership(f.hub, await f.hub.thread(id))).resolved, true);
  // 2. An attempt with no result is reported while something else holds the lock.
  const g = await stagedFixture(); g.reply = () => { throw new Error('lost'); };
  await assert.rejects(g.hub.exportThread(id), /Couldn't confirm/);
  const held = await g.hub.thread(id); held.archived = true; held.archived_at = at; held._archive_operation = { operation_id: 'op', incarnation: 'i' }; await g.hub.save(held);
  let free; const lock = g.hub.withThread(id, () => new Promise((resolve) => { free = resolve; }));
  const quick = await settled(ops.archiveOwnership(g.hub, await g.hub.thread(id)));
  assert.notEqual(quick, 'waited'); assert.equal(quick.resolved, false); assert.match(quick.reasons[0].message, /recovery is pending/);
  free(); await lock;
});

test('a hybrid copy (handed off, earlier attempt unsettled) keeps its package member pending and still downloads', async () => {
  const { itemStates } = require('../app/packages.js'); const { ownershipUnresolved } = require('../app/handoff.js');
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  f.reply = (i) => ({ head: f.status.head, repository: f.status.repository });
  const result = await f.hub.exportThread(id);
  const hybrid = await f.hub.thread(id); assert.ok(hybrid.handed_off); assert.equal(ownershipUnresolved(hybrid), true);
  const coordinator = { package: { items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: id, archived: true }] } };
  assert.equal(itemStates(coordinator, new Map([[id, hybrid]]))[0].state, 'open');
  hybrid.archived = true; hybrid.archived_at = at;
  assert.equal(itemStates(coordinator, new Map([[id, hybrid]]))[0].state, 'open');
  assert.ok((await f.hub.handoffFile(id)).bytes.equals(result.bytes));
});

// Check Once Built #3, one fixture end to end. (a) The first response is lost. (b) A same-head retry with other bytes gets a
// drained success but its publication fails: a corrupted pending copy, a refused rename, and a distinct prior published file.
// The original staged bytes and both markers survive, restart and the sweep keep them, and nothing new is published.
// (c) A later ordinary retry on the still-active thread publishes its exact bytes; only then does the earlier evidence retire.
test('Check #3: a same-head retry with other bytes keeps earlier evidence until a later retry serves its exact bytes', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const crypto = require('node:crypto');
  const { Hub } = require('../app/hub.js'); const ops = require('../app/handoff-ops.js');
  const { itemStates } = require('../app/packages.js'); const { ownershipUnresolved, sweepFiles, exportReason } = require('../app/handoff.js');
  const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
  const f = await stagedFixture(); guardExports(f.hub);
  const retitle = async (title) => { const t = await f.hub.thread(id); t.title = title; await f.hub.save(t); };
  const dir = path.join(f.hub.stateDir, 'handoffs'); const dest = path.join(dir, `${id}.json`), next = `${dest}.new`;
  // A distinct prior published file: valid, same head, other bytes. Head alone must never bind or serve it.
  await retitle('Prior title'); await fs.mkdir(dir, { recursive: true });
  const prior = Buffer.from(JSON.stringify(buildHandoffFile(await f.hub.thread(id), { head: f.status.head, stage: 'approved', repository: f.status.repository })));
  assert.equal(validateHandoffFile(prior).ok, true); await fs.writeFile(dest, prior);
  // (a) The first response is lost.
  await retitle('First title'); f.reply = () => { throw new Error('connection reset'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [a] = await markers(f.hub); const aBytes = await fs.readFile(path.join(staging(f.hub), a.file));
  // (b) Same head, other bytes. The push is drained and definitive, the thread is active, and publication fails.
  await retitle('Second title'); await new Promise((r) => setTimeout(r, 5));
  f.reply = exactPush(f); f.hub.renameHandoff = async (from) => { await fs.writeFile(from, 'corrupted'); throw new Error('injected'); };
  await assert.rejects(f.hub.exportThread(id), /export didn't finish/);
  assert.equal(f.pushes.length, 2); assert.equal(f.pushes[0].sha, f.pushes[1].sha);
  let thread = await f.hub.thread(id);
  assert.equal(thread.handed_off, undefined); assert.equal(thread._handed_off_export, undefined);
  assert.equal(exportReason(f.hub, thread, f.status, { pressed: true }), null, 'Export stays available on the active thread');
  const held = await markers(f.hub); assert.equal(held.length, 2); const b = held.find((m) => m.id !== a.id);
  const bBytes = await fs.readFile(path.join(staging(f.hub), b.file));
  assert.ok((await fs.readFile(path.join(staging(f.hub), a.file))).equals(aBytes)); assert.equal(aBytes.equals(bBytes), false); assert.equal(digest(bBytes), b.sha256);
  assert.deepEqual(await stagedFiles(f.hub), [a.file, b.file].sort());
  // No new published handoff: the prior file is untouched, the pending copy is corrupt, and Download serves nothing.
  assert.ok((await fs.readFile(dest)).equals(prior)); assert.equal((await fs.readFile(next)).toString(), 'corrupted');
  await assert.rejects(f.hub.handoffFile(id), /not found/);
  assert.equal(ownershipUnresolved(thread), true);
  const coordinator = { package: { items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: id }] } };
  assert.equal(itemStates(coordinator, new Map([[id, thread]]))[0].state, 'open');
  // Nothing recovers it automatically: restart and the sweep keep markers, staged bytes and the unpublished files, and
  // neither Download nor the sweep rebuilds a file from staging. An archived copy stays in custody.
  const restarted = new Hub({ stateDir: f.hub.stateDir, codeVersion: '' }); await restarted.state.init(); await sweepFiles(restarted);
  assert.deepEqual((await markers(restarted)).map((m) => m.id).sort(), [a.id, b.id].sort());
  assert.ok((await fs.readFile(path.join(staging(restarted), a.file))).equals(aBytes)); assert.ok((await fs.readFile(path.join(staging(restarted), b.file))).equals(bBytes));
  assert.ok((await fs.readFile(dest)).equals(prior)); assert.equal((await fs.readFile(next)).toString(), 'corrupted');
  await assert.rejects(restarted.handoffFile(id), /not found/); assert.equal((await restarted.thread(id)).handed_off, undefined);
  const archivedCopy = await restarted.thread(id); archivedCopy.archived = true; archivedCopy.archived_at = at; archivedCopy._archive_operation = { operation_id: 'op', incarnation: 'i' }; await restarted.save(archivedCopy);
  const owned = await ops.archiveOwnership(restarted, await restarted.thread(id));
  assert.equal(owned.resolved, false); assert.equal(owned.reasons[0].code, 'handoff_unresolved'); assert.equal((await markers(restarted)).length, 2);
  const unarchive = await restarted.thread(id); unarchive.archived = false; delete unarchive.archived_at; delete unarchive._archive_operation; await restarted.save(unarchive);
  // (c) A later ordinary retry on the active thread, with a positively drained matching reply.
  await retitle('Third title'); await new Promise((r) => setTimeout(r, 5));
  f.hub.renameHandoff = undefined; f.reply = exactPush(f);
  const delivered = await f.hub.exportThread(id);
  assert.equal(f.pushes.length, 3);
  thread = await f.hub.thread(id);
  assert.ok(thread.handed_off); assert.deepEqual(thread._handed_off_export, { id: f.pushes[2].export_id, sha256: digest(delivered.bytes) });
  // What Download really serves is exactly this attempt's bytes: not the prior same-head file, not the corrupted copy, not an earlier staged attempt.
  const served = (await f.hub.handoffFile(id)).bytes;
  assert.ok(served.equals(delivered.bytes)); assert.equal(JSON.parse(served).thread.title, 'Third title');
  for (const other of [prior, aBytes, bBytes, Buffer.from('corrupted')]) assert.equal(served.equals(other), false);
  assert.ok((await fs.readFile(dest)).equals(delivered.bytes)); await assert.rejects(fs.stat(next), { code: 'ENOENT' });
  // Only now does the earlier evidence retire.
  assert.deepEqual(await markers(f.hub), []); assert.deepEqual(await stagedFiles(f.hub), []);
  assert.equal(ownershipUnresolved(thread), false); assert.equal(itemStates(coordinator, new Map([[id, thread]]))[0].state, 'away');
});

// If writing, renaming, verification or the save fails without proof, the thread stays active with every marker and its bytes.
test('a failed save after verified publication holds markers and staged bytes, and Export stays available', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { exportReason, ownershipUnresolved } = require('../app/handoff.js');
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [a] = await markers(f.hub); const aBytes = await fs.readFile(path.join(staging(f.hub), a.file));
  await new Promise((r) => setTimeout(r, 5));
  const save = f.hub.save.bind(f.hub); f.hub.save = async (thread) => { if (thread.handed_off) throw new Error('disk full'); return save(thread); };
  f.reply = exactPush(f);
  await assert.rejects(f.hub.exportThread(id), /export didn't finish/);
  const held = await f.hub.thread(id); assert.equal(held.handed_off, undefined); assert.equal(held._handed_off_export, undefined);
  assert.equal((await markers(f.hub)).length, 2); assert.equal((await stagedFiles(f.hub)).length, 2); assert.ok((await fs.readFile(path.join(staging(f.hub), a.file))).equals(aBytes));
  assert.equal(ownershipUnresolved(held), true); assert.equal(exportReason(f.hub, held, f.status, { pressed: true }), null);
  await assert.rejects(f.hub.handoffFile(id), /not found/);
  // The retry is the ordinary one: it publishes, binds, and only then retires both.
  f.hub.save = save; await new Promise((r) => setTimeout(r, 5));
  const done = await f.hub.exportThread(id); assert.ok((await f.hub.handoffFile(id)).bytes.equals(done.bytes));
  assert.deepEqual(await markers(f.hub), []); assert.deepEqual(await stagedFiles(f.hub), []);
});

test('a refused rename is fine only while the exact pending copy is what Download reads', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const dir = (f) => path.join(f.hub.stateDir, 'handoffs');
  // The pending copy stays exact: published, bound, and the earlier attempt retires once Download is proven to serve it.
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  f.hub.renameHandoff = async () => { throw new Error('injected'); }; f.reply = exactPush(f);
  const done = await f.hub.exportThread(id);
  assert.ok(await fs.stat(path.join(dir(f), `${id}.json.new`))); await assert.rejects(fs.stat(path.join(dir(f), `${id}.json`)), { code: 'ENOENT' });
  assert.deepEqual(await markers(f.hub), []); assert.ok((await f.hub.handoffFile(id)).bytes.equals(done.bytes));
  assert.ok((await fs.readFile(path.join(dir(f), `${id}.json.new`))).equals(done.bytes));
  // A valid same-head file with other bytes in its place is not the export: nothing is bound by head alone.
  const g = await stagedFixture(); g.reply = exactPush(g);
  const other = Buffer.from(JSON.stringify({ ...buildHandoffFile(await g.hub.thread(id), { head: g.status.head, stage: 'approved', repository: g.status.repository }), exported_at: '2026-01-01T00:00:00.000Z' }));
  assert.equal(validateHandoffFile(other).ok, true);
  g.hub.renameHandoff = async (from) => { await fs.writeFile(from, other); throw new Error('injected'); };
  await assert.rejects(g.hub.exportThread(id), /export didn't finish/);
  assert.equal((await g.hub.thread(id)).handed_off, undefined); assert.equal((await markers(g.hub)).length, 1); assert.equal((await stagedFiles(g.hub)).length, 1);
  // The same holds for Download of a record bound to a digest: a same-head file with other bytes is never served.
  const [m] = await markers(g.hub); const bound = await g.hub.thread(id);
  bound.handed_off = { at, head: m.head, stage: 'approved' }; bound._handed_off_export = { id: m.id, sha256: m.sha256 }; await g.hub.save(bound);
  await assert.rejects(g.hub.handoffFile(id), /not found/);
  // A record that predates export binding still goes by head, as before.
  const legacy = await g.hub.thread(id); delete legacy._handed_off_export; await g.hub.save(legacy);
  assert.ok((await g.hub.handoffFile(id)).bytes.equals(other));
});

test('Download and the startup sweep never rebuild a download from export staging; unpublished files stay while a marker is unsettled', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path'); const { Hub } = require('../app/hub.js');
  const { sweepFiles, ownershipUnresolved, retireExports } = require('../app/handoff.js');
  const f = await stagedFixture(); f.reply = () => { throw new Error('lost'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [a] = await markers(f.hub); const staged = await fs.readFile(path.join(staging(f.hub), a.file));
  const dir = path.join(f.hub.stateDir, 'handoffs'); const dest = path.join(dir, `${id}.json`), next = `${dest}.new`;
  // A record bound to the staged export whose publication never happened.
  const bound = await f.hub.thread(id); bound.handed_off = { at, head: a.head, stage: 'approved' }; bound._handed_off_export = { id: a.id, sha256: a.sha256 }; await f.hub.save(bound);
  await assert.rejects(f.hub.handoffFile(id), /not found/);
  await assert.rejects(fs.stat(next), { code: 'ENOENT' }); await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
  const restarted = new Hub({ stateDir: f.hub.stateDir, codeVersion: '' }); await restarted.state.init(); await sweepFiles(restarted);
  await assert.rejects(fs.stat(next), { code: 'ENOENT' }); await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
  assert.equal((await markers(restarted)).length, 1); assert.ok((await fs.readFile(path.join(staging(restarted), a.file))).equals(staged));
  assert.equal(ownershipUnresolved(await restarted.thread(id)), true); assert.ok((await restarted.thread(id)).handed_off);
  // Unpublished candidate files: kept while the marker is unsettled, removed once none is left.
  const active = await restarted.thread(id); delete active.handed_off; delete active._handed_off_export; await restarted.save(active);
  await fs.writeFile(dest, 'candidate'); await fs.writeFile(next, 'candidate');
  await sweepFiles(restarted); assert.equal((await fs.readFile(dest)).toString(), 'candidate'); assert.equal((await fs.readFile(next)).toString(), 'candidate');
  assert.equal((await markers(restarted)).length, 1); assert.ok((await fs.readFile(path.join(staging(restarted), a.file))).equals(staged));
  await retireExports(restarted, id, [a.id]);
  await fs.writeFile(dest, 'candidate'); await fs.writeFile(next, 'candidate'); await sweepFiles(restarted);
  await assert.rejects(fs.stat(dest), { code: 'ENOENT' }); await assert.rejects(fs.stat(next), { code: 'ENOENT' });
});

// Mandatory coordinated scenario: a rejected retry at the same head leaves the earlier attempt, and a confirmed Archive
// must neither release the preserve step nor count the package member while that attempt is unresolved.
test('coordinated: a same-head rejected retry then a confirmed Archive releases nothing and keeps the package pending', async () => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const ops = require('../app/handoff-ops.js'); const packages = require('../app/packages.js'); const { ownershipUnresolved, sweepFiles } = require('../app/handoff.js');
  const COORD = '0123456789ab';
  const f = await stagedFixture(); guardExports(f.hub);
  const member = await f.hub.thread(id); member.package_of = COORD; member.package_item = 'a'; member.title = 'First title'; await f.hub.save(member);
  await f.hub.save({ id: COORD, title: 'Package', machine: 'hub', project: '/repo', sessions: [], cards: [], asides: [], queues: {}, pinned: {}, sent: [], package: { created_at: at, rev: 1, confirmed_rev: 1, finished_at: null, items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: id }] } });
  f.reply = () => { throw new Error('connection reset'); };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm/);
  const [earlier] = await markers(f.hub); const earlierBytes = await fs.readFile(path.join(staging(f.hub), earlier.file));
  const changed = await f.hub.thread(id); changed.title = 'Second title'; await f.hub.save(changed); await new Promise((r) => setTimeout(r, 5));
  f.reply = (i) => exactReject(i);
  await assert.rejects(f.hub.exportThread(id), /Couldn't push/);
  assert.equal(f.pushes.length, 2); assert.equal(f.pushes[0].sha, f.pushes[1].sha);
  assert.deepEqual((await markers(f.hub)).map((m) => m.id), [earlier.id]);
  // The confirmed Archive: stop reports complete, then ownership decides whether preserve is released.
  const steps = [];
  const receipt = (body, n) => ({ protocol: 1, thread_id: id, operation_id: body.operation_id, incarnation: body.incarnation, revision: n, legacy_drained: true, stopped: true, complete: body.step === 'preserve', pending: [], attention: [], stopped_sessions: ['lead'], kept_files: [], worktrees: [] });
  f.hub.call = async (machine, route, method, body) => {
    if (route === '/v1/status') return { archive_confirmed_protocol: 1 };
    if (route === '/v1/archive-confirmed') { steps.push(body.step); return receipt(body, steps.length); }
    return {};
  };
  let owned;
  let real = null; try { real = require('../app/archive-confirmed.js'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  const withheld = [];
  const memberEvent = packages.memberEvent; packages.memberEvent = async (hub, key, event) => { withheld.push(event); return memberEvent(hub, key, event); };
  try {
    if (real) {
      const t = await f.hub.thread(id);
      await real.confirm(f.hub, id, { confirmation_id: 'confirm-0000001', incarnation: real.incarnationOf(t) });
      await real.advance(f.hub, id, { force: true });
      owned = await ops.archiveOwnership(f.hub, await f.hub.thread(id));
    } else {
      // A compatible local fake of the hub's release decision: commit, stop, then preserve only if ownership resolved.
      const t = await f.hub.thread(id); t.archived = true; t.archived_at = at; t._archive_operation = { operation_id: 'op-1', incarnation: 'inc-1', rev: 1, stopped: false, legacy_drained: false, released: false, complete: false, stopped_sessions: [], worktrees: [] };
      await f.hub.save(t);
      const stop = await f.hub.call('hub', '/v1/archive-confirmed', 'POST', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'stop' });
      assert.equal(stop.stopped && stop.legacy_drained, true);
      owned = await ops.archiveOwnership(f.hub, await f.hub.thread(id), { legacyDrained: stop.legacy_drained });
      if (owned.resolved) { await f.hub.call('hub', '/v1/archive-confirmed', 'POST', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }); await packages.memberEvent(f.hub, id, 'archived'); }
    }
  } finally { packages.memberEvent = memberEvent; }
  assert.equal(owned.resolved, false); assert.equal(owned.local, false); assert.equal(owned.reasons[0].code, 'handoff_unresolved'); assert.equal(owned.reasons[0].location, '/work');
  // No preserve release or cleanup, no member Archive outcome, the package still counts the member as open.
  assert.equal(steps.includes('preserve'), false); assert.equal(withheld.includes('archived'), false);
  const stored = await f.hub.thread(id); assert.equal(stored.archived, true); assert.equal(ownershipUnresolved(stored), true);
  assert.equal(stored.package_noticed?.archived, undefined);
  assert.equal(packages.itemStates(await f.hub.thread(COORD), new Map([[id, stored]]))[0].state, 'open');
  // The earlier attempt's exact bytes are intact, also across a hub restart.
  assert.ok((await fs.readFile(path.join(staging(f.hub), earlier.file))).equals(earlierBytes));
  const restarted = new (require('../app/hub.js').Hub)({ stateDir: f.hub.stateDir, codeVersion: '' }); await restarted.state.init(); await sweepFiles(restarted);
  assert.ok((await fs.readFile(path.join(staging(restarted), earlier.file))).equals(earlierBytes));
  assert.equal((await ops.archiveOwnership(restarted, await restarted.thread(id))).resolved, false);
  assert.equal(packages.itemStates(await restarted.thread(COORD), new Map([[id, await restarted.thread(id)]]))[0].state, 'open');
});

test('handoff branches validate and exports carry the saved branch', async () => {
  for (const branch of [`wc/${id}`, `wc/readable/${id}`]) {
    const file = { ...sample(), branch };
    assert.equal(valid(file), true);
    const f = await stagedFixture();
    const thread = await f.hub.thread(id); thread.branch = branch; await f.hub.save(thread);
    f.status.branch = branch;
    const result = await f.hub.exportThread(id);
    const status = f.calls.find(c => c.action === 'status');
    if (branch === `wc/${id}`) assert.equal(Object.hasOwn(status, 'branch'), false);
    else assert.equal(status.branch, branch);
    assert.equal(f.pushes[0].branch, branch);
    assert.equal(JSON.parse(result.bytes).branch, branch);
  }
  assert.equal(valid({ ...sample(), branch: 'wc/readable/0123456789ab' }), false);
  assert.equal(valid({ ...sample(), branch: `wc/bad--name/${id}` }), false);
});

test('export refuses a branch changed before dispatch', async () => {
  const f = await stagedFixture();
  f.hub.client.prepareHandoff = async (...args) => {
    const fresh = await f.hub.thread(id); fresh.branch = `wc/readable/${id}`; await f.hub.save(fresh);
    return () => f.hub.client.handoff(...args);
  };
  await assert.rejects(f.hub.exportThread(id), /checkout changed before export/);
  assert.equal(f.pushes.length, 0);
});

test('export settles uncertainty and permanently clears an ID-only naming decision before dispatch', async () => {
  const f = await stagedFixture();
  const target = `wc/readable/${id}`;
  let thread = await f.hub.thread(id);
  Object.assign(thread, { branch_unnamed: true, branch_wanted: target });
  await f.hub.save(thread);
  let attempts = 0;
  f.hub.call = async () => { if (!attempts++) throw new Error('offline'); f.status.branch = target; return { result: 'named', branch: target }; };
  await assert.rejects(f.hub.exportThread(id), /Couldn't confirm this thread's branch/);
  assert.equal(f.calls.filter(c => c.action === 'status').length, 0);
  assert.equal(f.pushes.length, 0);
  await f.hub.exportThread(id);
  assert.equal(f.pushes[0].branch, target);

  const g = await stagedFixture();
  thread = await g.hub.thread(id);
  Object.assign(thread, { branch_unnamed: true, branch_wanted: target });
  await g.hub.save(thread);
  g.hub.call = async () => ({ result: 'later' });
  await g.hub.exportThread(id);
  thread = await g.hub.thread(id);
  assert.equal(thread.branch_unnamed, undefined);
  assert.equal(thread.branch_wanted, undefined);
  assert.equal(require('../app/branch-name.js').decide(thread, 'Later'), false);
  assert.equal(g.pushes[0].branch, `wc/${id}`);
});

test('handoff eligibility is scoped to the current round and names saved work', () => {
  const t = require('./helpers/finished-round.js').finishedRound({ imported: true });
  const handoff = require('../app/handoff.js');
  assert.equal(handoff.donePr(t), null);
  assert.notEqual(handoff.exportReason({}, t, null), 'The pull request is merged or closed; nothing left to hand off');
  t.cards.find(c => c.id === 'deferred').saved = 'open';
  assert.equal(handoff.exportReason({}, t, null), `The saved list "${t.cards.find(c => c.id === 'deferred').bullets.length} things" is still open: start it, move it or leave it first`);
  t.cards.find(c => c.id === 'deferred').saved = 'left';
  t.next_round = { title: 'Next' };
  assert.equal(handoff.exportReason({}, t, null), 'The next round "Next" is saved: remove it first');
});

test('round two export carries its own stage, branch, slug and PR with earlier history', () => {
  const handoff = require('../app/handoff.js');
  const t = require('./helpers/finished-round.js').finishedRound({ imported: true });
  t.slug = 'second';
  t.sent = [{ at: '2026-01-01T01:00:00.000Z', source: 'user', text: 'first round message' }, { at: '2026-01-03T01:00:00.000Z', source: 'user', text: 'second round message' }];
  t.cards.push({ id: 'done-2', kind: 'done', title: 'Second shipped', pr_url: 'https://github.com/example/repo/pull/2', at: '2026-01-03T00:00:00.000Z' });
  const stage = handoff.stageFor(t, { plan_status: 'done' });
  const pr_url = handoff.donePr(t);
  const file = buildHandoffFile(t, { head: 'c'.repeat(40), stage, pr_url, repository: 'github.com/example/repo' });
  assert.equal(file.stage, 'done'); assert.equal(file.pr_url, 'https://github.com/example/repo/pull/2');
  assert.equal(file.thread.slug, 'second'); assert.equal(file.branch, t.branch);
  assert.ok(file.history.some(e => e.text.includes('first round message')));
  assert.ok(file.history.some(e => e.text.includes('second round message')));
  assert.ok(file.history.some(e => e.kind === 'done' && e.text.includes('Shipped')));
  // The divider sits between the rounds, as a message, the kind every app version accepts.
  const place = (text) => file.history.findIndex(e => e.text.includes(text));
  const divider = file.history[place('Round 2')];
  assert.deepEqual([divider.who, divider.kind, divider.text], ['app', 'message', `Round 2: ${t.round.title}`]);
  assert.ok(place('first round message') < place('Round 2') && place('Round 2') < place('second round message'));
});

const baseOptions = { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' };

test('a handoff without a chosen base keeps the earlier version and shape, plain and with a gallery', () => {
  // The effective base is known, but nobody chose it.
  const plain = buildHandoffFile({ id, title: 'Title', slug: 'plan', default_branch: 'main', sent: [], cards: [] }, baseOptions);
  const head = { format: 'wheelchair-handoff', version: 4, exported_at: at };
  const rest = { repository: baseOptions.repository, branch: `wc/${id}`, head: baseOptions.head, stage: 'approved', history: [], lessons: [] };
  assert.equal(JSON.stringify({ ...plain, exported_at: at }), JSON.stringify({ ...head, thread: { id, title: 'Title', slug: 'plan' }, ...rest }));
  const { thread, a, b, version } = galleryFixture();
  const file = buildHandoffFile({ ...thread, default_branch: 'main' }, baseOptions);
  const member = ({ id: card, kind, plan, artifact, title, width, height }) => ({ id: card, kind, plan, artifact, title, format: 'mockup', width, height, at });
  const shown = ['a', 'b'].map(text => ({ at, who: 'lead', kind: 'artifact', text }));
  assert.equal(JSON.stringify({ ...file, exported_at: at }), JSON.stringify({ ...head, thread: { id, title: 'Gallery', slug: 'plan' }, ...rest, history: shown, gallery: { members: [member(a), member(b)], versions: [version], current: 'A' } }));
});

test('a chosen base travels in a new handoff version that only that version may carry', () => {
  const plain = buildHandoffFile({ id, title: 'Title', slug: 'plan', base_branch: 'dev', default_branch: 'dev', sent: [], cards: [] }, baseOptions);
  assert.equal(plain.version, 6); assert.equal(plain.thread.base_branch, 'dev'); assert.equal(Object.hasOwn(plain, 'gallery'), false); assert.ok(valid(plain));
  const withGallery = buildHandoffFile({ ...galleryFixture().thread, base_branch: 'dev' }, baseOptions);
  assert.equal(withGallery.version, 6); assert.ok(withGallery.gallery.groups); assert.ok(valid(withGallery));
  for (const [change, what] of [
    [f => { f.version = 4; }, 'invalid thread'],
    [f => { f.version = 7; }, 'unknown format or version'],
    [f => { delete f.thread.base_branch; }, 'invalid base branch'],
    [f => { f.thread.base_branch = 'wc/other'; }, 'invalid base branch'],
  ]) {
    const changed = structuredClone(plain); change(changed);
    assert.equal(validateHandoffFile(JSON.stringify(changed)).what, what);
  }
});

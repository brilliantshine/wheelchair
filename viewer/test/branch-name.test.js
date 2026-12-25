'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const { adoptLeadReceipt } = require('../app/sessions.js');

test('only a fresh ordinary lead checkout is marked for naming', () => {
  const id = 'abcdef123456';
  const receipt = { worktree: '/worktree', branch: `wc/${id}` };
  for (const extra of [{ branch: `wc/${id}` }, { imported: {} }, { checkout_sha: 'abc' }, { assistant: true }, { project_lead: true }]) {
    const thread = { id, ...extra };
    adoptLeadReceipt(thread, 'lead', receipt);
    assert.equal(thread.branch_unnamed, undefined);
  }
  const remote = { id };
  adoptLeadReceipt(remote, 'lead', receipt, { from_remote_branch: { sha: 'abc' } });
  assert.equal(remote.branch_unnamed, undefined);
  const fresh = { id, stub: true };
  adoptLeadReceipt(fresh, 'lead', receipt);
  assert.equal(fresh.branch_unnamed, true);
});

test('the first title decides once, and an unusable title ends naming', () => {
  const names = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456' };
  names.markFresh(thread);
  assert.equal(names.decide(thread, 'First title'), true);
  assert.equal(thread.branch_wanted, 'wc/first-title/abcdef123456');
  assert.equal(names.decide(thread, 'Second title'), false);
  assert.equal(thread.branch_wanted, 'wc/first-title/abcdef123456');
  const empty = { id: thread.id }; names.markFresh(empty);
  assert.equal(names.decide(empty, '猫'), false);
  assert.equal(empty.branch_unnamed, undefined);
  assert.equal(names.decide(empty, 'Later'), false);
});

test('settling persists the uncertainty before calling and applies each machine reply', async () => {
  const { settleLocked } = require('../app/branch-name.js');
  const id = 'abcdef123456', target = `wc/title/${id}`;
  const cases = [
    [{ result: 'named', branch: target }, target, false, false],
    [{ result: 'named', branch: `wc/wrong/${id}` }, `wc/${id}`, true, true],
    [{ result: 'keep', reason: 'published' }, `wc/${id}`, false, false],
    [{ result: 'later', reason: 'busy' }, `wc/${id}`, true, false],
    [{ result: 'partial' }, `wc/${id}`, true, true],
    [Object.assign(new Error('not found'), { status: 404 }), `wc/${id}`, false, false],
    [Object.assign(new Error('missing thread'), { status: 404 }), `wc/${id}`, true, true],
    [new Error('connection dropped'), `wc/${id}`, true, true],
  ];
  for (const [reply, branch, wanted, unsure] of cases) {
    const thread = { id, machine: 'm', project: '/p', branch: `wc/${id}`, branch_unnamed: true, branch_wanted: target };
    const saves = [];
    const hub = { save: async t => saves.push(structuredClone(t)), call: async (machine, path, method, body, timeout) => {
      assert.equal(saves.at(-1).branch_unsure, true);
      assert.deepEqual([machine, path, method, body, timeout], ['m', '/v1/thread-branch', 'POST', { thread_id: id, project: '/p', from: `wc/${id}`, to: target }, 10000]);
      if (reply instanceof Error) throw reply; return reply;
    } };
    await settleLocked(hub, thread);
    assert.equal(thread.branch, branch);
    assert.equal(Boolean(thread.branch_wanted), wanted);
    assert.equal(Boolean(thread.branch_unnamed), wanted);
    assert.equal(Boolean(thread.branch_unsure), unsure);
  }
});

test('settle reads the thread inside its lock', async () => {
  const { settle } = require('../app/branch-name.js');
  let locked = false;
  const hub = { withThread: async (id, run) => { assert.equal(id, 'abcdef123456'); locked = true; return run(); }, thread: async id => { assert.ok(locked); return { id }; } };
  await settle(hub, 'abcdef123456');
});

test('an unconfirmed rename refuses its caller', async () => {
  const { requireSettled } = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456' };
  const hub = { save: async () => {}, call: async () => { throw new Error('offline'); } };
  await assert.rejects(requireSettled(hub, thread), error => error.status === 409 && error.message === "Couldn't confirm this thread's branch yet; try again in a minute");
});

test('export clears a safe ID-only decision and keeps uncertain or named branches', () => {
  const { clearForExport } = require('../app/branch-name.js');
  const id = 'abcdef123456';
  const fresh = () => ({ id, branch: `wc/${id}`, branch_unnamed: true, branch_wanted: `wc/title/${id}` });
  const safe = fresh(); clearForExport(safe); assert.equal(safe.branch_wanted, undefined); assert.equal(safe.branch_unnamed, undefined);
  const unsure = { ...fresh(), branch_unsure: true }; clearForExport(unsure); assert.ok(unsure.branch_wanted);
  const named = { ...fresh(), branch: `wc/title/${id}` }; clearForExport(named); assert.ok(named.branch_wanted);
});

test('open switch records defer calls, finished records allow them', async () => {
  const { settleLocked } = require('../app/branch-name.js');
  for (const record of [{ _succession: { state: 'pending' } }, { _succession: { state: 'promoted' } }, { _gated_restart: { phase: 'stopping' } }, { _live_restart: { state: 'pending' } }]) {
    const thread = { id: 'abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456', ...record };
    let calls = 0; await settleLocked({ save: async () => {}, call: async () => { calls++; } }, thread);
    assert.equal(calls, 0); assert.equal(thread.branch_wanted, 'wc/title/abcdef123456');
  }
  const thread = { id: 'abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456', _succession: { state: 'promoted', predecessor_stopped_at: '2026-01-01' } };
  let calls = 0; await settleLocked({ save: async () => {}, call: async () => { calls++; return { result: 'later' }; } }, thread);
  assert.equal(calls, 1); assert.ok(thread.branch_wanted);
});

test('title reply returns while naming hangs and a later title cannot retarget it', async () => {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('branch-title-');
  const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 }); await hub.state.init();
  const id = 'abcdef123456';
  await hub.save({ id, machine: 'hub', project: '/p', branch: `wc/${id}`, branch_unnamed: true, title: '', sessions: [{ name: 'lead', role: 'lead' }], cards: [], pinned: {}, queues: {}, asides: [] });
  let release, notify;
  const entered = new Promise(resolve => { notify = resolve; });
  hub.call = async () => { notify(); return new Promise(resolve => { release = resolve; }); };
  try {
    const title = await hub.acceptCard({ thread_id: id, session: 'lead', kind: 'title', title: 'First title' });
    assert.equal(title.title, 'First title');
    await entered;
    const saved = await hub.state.thread(id); assert.equal(saved.branch_wanted, `wc/first-title/${id}`); assert.equal(saved.branch_unsure, true);
    release({ result: 'later', reason: 'busy' });
    await Promise.all([...hub.deliveryJobs]);
    await hub.acceptCard({ thread_id: id, session: 'lead', kind: 'title', title: 'Second title' });
    const after = await hub.state.thread(id); assert.equal(after.title, 'Second title'); assert.equal(after.branch_wanted, `wc/first-title/${id}`);
    hub.call = async () => ({ result: 'named', branch: `wc/first-title/${id}` });
    await require('../app/branch-name.js').settle(hub, id);
    await hub.acceptCard({ thread_id: id, session: 'lead', kind: 'title', title: 'Third title' });
    const named = await hub.state.thread(id); assert.equal(named.title, 'Third title'); assert.equal(named.branch, `wc/first-title/${id}`); assert.equal(named.branch_wanted, undefined);
  } finally { if (release) release({ result: 'later' }); await hub.close(); }
});

test('Done retries an uncertain rename before looking up the named pull request', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('branch-done-'), bin = path.join(dir, 'bin'), calls = path.join(dir, 'calls');
  await fs.mkdir(bin);
  const id = 'abcdef123456', target = `wc/title/${id}`, head = 'a'.repeat(40);
  const pr = { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefName: target, baseRefName: 'main', headRefOid: head, statusCheckRollup: [] };
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\necho call >> '${calls}'\nprintf '%s' '${JSON.stringify(pr)}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
  await hub.save({ id, machine: 'hub', project: '/p', branch: `wc/${id}`, branch_unnamed: true, branch_wanted: target, default_branch: 'main', sessions: [{ name: 'lead', role: 'lead' }], cards: [], pinned: {}, queues: {}, asides: [], archived: false });
  let attempt = 0; hub.call = async () => { if (!attempt++) throw new Error('offline'); return { result: 'named', branch: target }; };
  const payload = { thread_id: id, session: 'lead', kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head };
  try {
    await assert.rejects(hub.acceptCard(payload), error => error.status === 409 && error.message.includes("Couldn't confirm"));
    await assert.rejects(fs.stat(calls));
    assert.equal((await hub.state.thread(id)).branch_unsure, true);
    await hub.acceptCard(payload);
    const saved = await hub.state.thread(id); assert.equal(saved.branch, target); assert.equal(saved.branch_unsure, undefined); assert.equal(saved.cards[0].kind, 'done');
    assert.equal((await fs.readFile(calls, 'utf8')).trim(), 'call');
  } finally { process.env.PATH = oldPath; await hub.close(); }
});

test('public projection removes all internal naming state', () => {
  const { publicThread } = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456', branch: 'wc/abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456', branch_unsure: true };
  assert.deepEqual(publicThread(thread), { id: thread.id, branch: thread.branch });
  assert.equal(thread.branch_unsure, true);
});

test('a child start retries a lost rename and dispatches on the named branch', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { makeTemp } = require('../../test-support/run-dir');
  const { startMachine, REPO_HEAD } = require('./helpers/app-machine.js');
  const { Hub } = require('../app/hub.js');
  const machine = await startMachine(); const dir = await makeTemp('branch-start-');
  let hub = new Hub({ stateDir: dir, codeVersion: REPO_HEAD, updateCheckInterval: 0 });
  try {
    await hub.state.init();
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
    const made = await hub.createThread({ project: '/tmp/project', cli: 'codex' });
    const id = made.id, target = `wc/title/${id}`, lead = made.sessions[0];
    const record = await hub.thread(id); record.branch_wanted = target; record.branch_unsure = true; await hub.save(record);
    const originalCall = hub.call.bind(hub); let attempt = 0;
    hub.call = async (name, endpoint, ...args) => {
      if (endpoint === '/v1/thread-branch') { assert.equal(args[1].to, target); if (!attempt++) throw new Error('offline'); return { result: 'named', branch: target }; }
      return originalCall(name, endpoint, ...args);
    };
    const input = { calling_session: lead.name, action: 'start', role: 'verifier', cli: 'codex', attempt_id: 'verify-branch' };
    await assert.rejects(hub.sessionRequest(input), error => error.status === 409 && error.message.includes("Couldn't confirm"));
    await hub.close();
    hub = new Hub({ stateDir: dir, codeVersion: REPO_HEAD, updateCheckInterval: 0 }); await hub.state.init();
    const nextCall = hub.call.bind(hub);
    hub.call = async (name, endpoint, ...args) => {
      if (endpoint === '/v1/thread-branch') { assert.equal(args[1].to, target); return { result: 'named', branch: target }; }
      return nextCall(name, endpoint, ...args);
    };
    const started = await hub.sessionRequest(input);
    assert.equal(machine.sessions.get(started.session.name).verify_ref, target);
    assert.equal((await hub.state.thread(id)).branch, target);
  } finally { await hub.close(); await machine.stop(); }
});

test('a new hub retries the persisted target after an uncertain outcome', async () => {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('branch-reopen-'), id = 'abcdef123456', target = `wc/title/${id}`;
  const first = new Hub({ stateDir: dir, updateCheckInterval: 0 }); await first.state.init();
  await first.save({ id, branch: `wc/${id}`, branch_unnamed: true, branch_wanted: target, branch_unsure: true, machine: 'hub', project: '/p', sessions: [], cards: [] });
  await first.close();
  const next = new Hub({ stateDir: dir, updateCheckInterval: 0 }); await next.state.init();
  try {
    next.call = async (_machine, _path, _method, body) => { assert.equal(body.to, target); return { result: 'named', branch: target }; };
    await require('../app/branch-name.js').settle(next, id);
    const saved = await next.state.thread(id); assert.equal(saved.branch, target); assert.equal(saved.branch_unsure, undefined);
  } finally { await next.close(); }
});

test('lead restart refuses uncertainty and then starts on the settled branch', async () => {
  const fs = require('node:fs/promises');
  const { makeTemp } = require('../../test-support/run-dir');
  const { startMachine, REPO_HEAD } = require('./helpers/app-machine.js');
  const { Hub } = require('../app/hub.js');
  const machine = await startMachine(), dir = await makeTemp('branch-restart-');
  const hub = new Hub({ stateDir: dir, codeVersion: REPO_HEAD, updateCheckInterval: 0 });
  try {
    await hub.state.init();
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
    const made = await hub.createThread({ project: '/tmp/project', cli: 'codex' });
    const id = made.id, target = `wc/title/${id}`, old = made.sessions[0];
    machine.sessions.get(old.name).running = false;
    const thread = await hub.thread(id); Object.assign(thread.sessions[0], { live: false, status: 'stopped' }); thread.branch_wanted = target; await hub.save(thread);
    const original = hub.call.bind(hub); let calls = 0;
    hub.call = async (name, endpoint, ...args) => {
      if (endpoint === '/v1/thread-branch') { if (!calls++) throw new Error('offline'); return { result: 'named', branch: target }; }
      return original(name, endpoint, ...args);
    };
    await assert.rejects(hub.restartLead(id), error => error.status === 409 && error.message.includes("Couldn't confirm"));
    const restarted = await hub.restartLead(id);
    assert.equal(machine.sessions.get(restarted.name).branch, target);
    assert.equal((await hub.state.thread(id)).branch, target);
  } finally { await hub.close(); await machine.stop(); }
});

test('a timed-out machine keeps its original target and uncertainty', async () => {
  const { settleLocked } = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456', branch: 'wc/abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456' };
  let saves = 0;
  await settleLocked({ save: async () => { saves++; }, call: async () => new Promise(() => {}) }, thread, 10);
  assert.equal(saves, 1); assert.equal(thread.branch_unsure, true); assert.equal(thread.branch_wanted, 'wc/title/abcdef123456');
});

test('a retry saves the caller’s other changes before the machine call', async () => {
  const { settleLocked } = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456', branch_unnamed: true, branch_wanted: 'wc/title/abcdef123456', branch_unsure: true, title: 'unsaved title' };
  let disk = { title: 'old title' }, saves = 0;
  const hub = { save: async t => { disk = structuredClone(t); saves++; }, call: async () => { assert.equal(disk.title, 'unsaved title'); throw new Error('offline'); } };
  await settleLocked(hub, thread);
  assert.equal(disk.title, 'unsaved title'); assert.equal(saves, 1);
});

test('a title without ASCII letters or digits ends naming without a machine call', async () => {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('branch-no-name-'), id = 'abcdef123456';
  const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 }); await hub.state.init();
  await hub.save({ id, branch: `wc/${id}`, branch_unnamed: true, machine: 'hub', project: '/p', sessions: [{ name: 'lead', role: 'lead' }], cards: [], pinned: {}, queues: {}, asides: [] });
  let calls = 0; hub.call = async () => { calls++; };
  try {
    await hub.acceptCard({ thread_id: id, session: 'lead', kind: 'title', title: '猫' });
    await hub.acceptCard({ thread_id: id, session: 'lead', kind: 'title', title: 'Later' });
    const saved = await hub.state.thread(id); assert.equal(saved.branch_unnamed, undefined); assert.equal(saved.branch_wanted, undefined); assert.equal(calls, 0); assert.equal(saved.title, 'Later');
  } finally { await hub.close(); }
});

test('browser list, thread and chat responses omit internal branch naming fields', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { setup, close, thread, api } = require('./helpers/app.js');
  const context = await setup();
  try {
    const made = await thread(context, { project: '/tmp/project', cli: 'codex', title: 'Branch privacy' });
    assert.ok(made.id);
    const fields = ['branch_unnamed', 'branch_wanted', 'branch_unsure'];
    for (const key of fields) assert.equal(Object.hasOwn(made, key), false, `create: ${key}`);
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    Object.assign(stored, { branch_unnamed: true, branch_wanted: `wc/title/${made.id}`, branch_unsure: true });
    await fs.writeFile(file, JSON.stringify(stored));
    const loaded = JSON.parse(await fs.readFile(file, 'utf8'));
    for (const key of fields) assert.ok(Object.hasOwn(loaded, key), `fixture: ${key}`);
    const results = [
      ['list', (await api(context, '/threads?view=list')).body.threads.find(item => item.id === made.id)],
      ['thread', (await api(context, '/threads')).body.threads.find(item => item.id === made.id)],
      ['chat', (await api(context, `/threads/${made.id}/chat`)).body.thread],
      ['compact chat', (await api(context, `/threads/${made.id}/chat?compact=1`)).body.thread],
    ];
    for (const [label, row] of results) {
      assert.ok(row, `${label} contains thread`);
      assert.equal(row.id, made.id);
      assert.equal(row.branch, stored.branch);
      for (const key of fields) assert.equal(Object.hasOwn(row, key), false, `${label}: ${key}`);
    }
    const after = JSON.parse(await fs.readFile(file, 'utf8'));
    for (const key of fields) assert.equal(after[key], stored[key], `stored: ${key}`);
  } finally { await close(context); }
});

test('a waiting child is retained on uncertainty and starts with the settled ref', async () => {
  const fs = require('node:fs/promises');
  const { makeTemp } = require('../../test-support/run-dir');
  const { startMachine, REPO_HEAD } = require('./helpers/app-machine.js');
  const { Hub } = require('../app/hub.js');
  const { startSession } = require('../app/sessions.js');
  const machine = await startMachine(), dir = await makeTemp('branch-waiting-');
  const hub = new Hub({ stateDir: dir, codeVersion: REPO_HEAD, updateCheckInterval: 0 });
  try {
    await hub.state.init();
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
    const made = await hub.createThread({ project: '/tmp/project', cli: 'codex' });
    const id = made.id, target = `wc/title/${id}`, oldBranch = `wc/${id}`;
    const row = await hub.thread(id);
    row.branch_wanted = target;
    row.sessions.push({ name: `wc-${id}-verifier-wait`, role: 'verifier', started_by: made.sessions[0].name, token: 'token', queue: [], live: true, status: 'waiting', ready: false, created_at: new Date().toISOString(), pending_start: { role: 'verifier', cli: 'codex', started_by: made.sessions[0].name, verify_ref: oldBranch } });
    await hub.save(row);
    const original = hub.call.bind(hub); let calls = 0;
    hub.call = async (name, endpoint, ...args) => {
      if (endpoint === '/v1/thread-branch') { if (!calls++) throw new Error('offline'); return { result: 'named', branch: target }; }
      return original(name, endpoint, ...args);
    };
    const dispatch = () => hub.withThread(id, async () => {
      const current = await hub.thread(id), waiting = current.sessions.find(s => s.name.endsWith('-verifier-wait'));
      return startSession(hub, current, { ...waiting.pending_start, _waiting: waiting });
    });
    await assert.rejects(dispatch(), error => error.status === 409 && error.message.includes("Couldn't confirm"));
    const held = (await hub.state.thread(id)).sessions.find(s => s.name.endsWith('-verifier-wait'));
    assert.equal(held.status, 'waiting'); assert.equal(held.pending_start.verify_ref, oldBranch);
    const started = await dispatch();
    assert.equal(machine.sessions.get(started.name).verify_ref, target);
    assert.equal((await hub.state.thread(id)).branch, target);
    const current = await hub.thread(id);
    const workerBranch = `wc-${id}-w1`;
    const worker = { name: `wc-${id}-worker-wait`, role: 'worker', started_by: made.sessions[0].name, token: 'worker-token', queue: [], live: true, status: 'waiting', ready: false, created_at: new Date().toISOString(), pending_start: { role: 'worker', cli: 'codex', started_by: made.sessions[0].name, branch: workerBranch, base: oldBranch } };
    current.sessions.push(worker);
    await hub.save(current);
    const replacement = await hub.withThread(id, async () => {
      const fresh = await hub.thread(id), waiting = fresh.sessions.find(s => s.name === worker.name);
      return startSession(hub, fresh, { ...waiting.pending_start, _waiting: waiting });
    });
    assert.equal(machine.sessions.get(replacement.name).branch, workerBranch);
    assert.equal(machine.sessions.get(replacement.name).base, target);
  } finally { await hub.close(); await machine.stop(); }
});

test('multi-repo Done checks each pull request on the settled branch', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { Hub } = require('../app/hub.js'), { emptyThread } = require('../app/threads.js');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('branch-multi-done-'), bin = path.join(dir, 'bin'), calls = path.join(dir, 'calls');
  await fs.mkdir(bin);
  const id = 'abcdef123456', target = `wc/title/${id}`, a = 'a'.repeat(40), b = 'b'.repeat(40);
  const repos = [{ alias: 'one', path: '/one', default_branch: 'main', worktree: '/w/one', origin_slug: 'o/one' }, { alias: 'two', path: '/two', default_branch: 'main', worktree: '/w/two', origin_slug: 'o/two' }];
  const prs = [{ repo: 'one', pr_url: 'https://github.com/o/one/pull/1', head: a }, { repo: 'two', pr_url: 'https://github.com/o/two/pull/2', head: b }];
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\necho call >> '${calls}'\ncase "$3" in */1) head=${a};; *) head=${b};; esac\nprintf '{"state":"OPEN","headRefName":"${target}","baseRefName":"main","headRefOid":"%s","mergeStateStatus":"CLEAN","statusCheckRollup":[]}' "$head"\n`, { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
  const row = { ...emptyThread({ project: 'multi:g', machine: 'hub' }), id, branch: `wc/${id}`, branch_unnamed: true, branch_wanted: target, worktree: '/w', multi_repo: { id: 'g', primary: 'two', repos }, sessions: [{ name: 'lead', role: 'lead', live: true, queue: [] }] };
  await hub.save(row); let count = 0;
  hub.call = async (_machine, endpoint, _method, body) => {
    if (endpoint === '/v1/thread-branch') {
      assert.deepEqual(body.multi_repo, { id: 'g', primary: 'two', repos: [{ alias: 'one', path: '/one' }, { alias: 'two', path: '/two' }] });
      if (!count++) throw new Error('offline'); return { result: 'named', branch: target };
    }
    assert.equal(endpoint, '/v1/threads/changed-repos'); return { changed: ['one', 'two'] };
  };
  const payload = { thread_id: id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs };
  try {
    await assert.rejects(hub.acceptCard(payload), error => error.status === 409 && error.message.includes("Couldn't confirm"));
    await assert.rejects(fs.stat(calls));
    await hub.acceptCard(payload);
    assert.equal((await fs.readFile(calls, 'utf8')).trim().split('\n').length, 2);
    const saved = await hub.state.thread(id); assert.equal(saved.branch, target); assert.deepEqual(saved.cards.find(card => card.kind === 'done').prs, prs);
  } finally { process.env.PATH = oldPath; await hub.close(); }
});

test('a confirmed rename updates saved session and member branches without touching other branches', async () => {
  const names = require('../app/branch-name.js');
  const id = 'abcdef123456', old = `wc/${id}`, target = `wc/title/${id}`;
  const thread = { id, branch: old, branch_wanted: target, sessions: [{ branch: old, repos: { one: { branch: old }, two: { branch: 'main' } } }, { branch: 'other' }] };
  await names.settleLocked({ save: async () => {}, call: async () => ({ result: 'named', branch: target }) }, thread);
  assert.deepEqual(thread.sessions.map(s => s.branch), [target, 'other']);
  assert.deepEqual(Object.values(thread.sessions[0].repos).map(r => r.branch), [target, 'main']);
});

test('real machine lost rename reply is reconciled before Done checks the named PR', { timeout: 30000 }, async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const { createHarness, startBoundCodexThread, waitFor } = require('./helpers/hub-machine');
  const h = await createHarness();
  try {
    const { threadId, leadName } = await startBoundCodexThread(h);
    const target = `wc/lost-reply/${threadId}`;
    const state = async () => JSON.parse(await fs.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
    const initial = await state();
    assert.equal(initial.branch, `wc/${threadId}`);
    let dropped = false;
    await h.installProxy(async ({ req, res, forward }) => {
      if (req.url === '/v1/thread-branch' && !dropped) {
        const result = await forward();
        assert.deepEqual(JSON.parse(result.body), { result: 'named', branch: target });
        dropped = true;
        res.destroy();
        return true;
      }
      return false;
    });
    const title = await h.api('/machine/cards', { method: 'POST', secret: h.secret,
      body: { thread_id: threadId, session: leadName, kind: 'title', title: 'Lost reply' } });
    assert.equal(title.status, 202, JSON.stringify(title.body));
    const unsure = await waitFor(async () => { const row = await state(); return dropped && row.branch_unsure && row; }, { timeoutMs: 5000, label: 'lost rename' });
    assert.equal(unsure.branch, `wc/${threadId}`);
    assert.equal(execFileSync('git', ['-C', unsure.worktree, 'branch', '--show-current'], { encoding: 'utf8' }).trim(), target);
    const head = execFileSync('git', ['-C', unsure.worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const gh = path.join(process.env.PATH.split(path.delimiter)[0], 'gh');
    const oldGh = await fs.readFile(gh);
    const pr = { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefName: target, baseRefName: 'main', headRefOid: head, statusCheckRollup: [] };
    await fs.writeFile(gh, `#!/bin/sh\nprintf '%s' '${JSON.stringify(pr)}'\n`, { mode: 0o755 });
    try {
      const done = await h.api('/machine/cards', { method: 'POST', secret: h.secret,
        body: { thread_id: threadId, session: leadName, kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head } });
      assert.equal(done.status, 202, JSON.stringify(done.body));
      const saved = await state();
      assert.equal(saved.branch, target);
      assert.equal(saved.branch_unsure, undefined);
      assert.ok(saved.cards.some(card => card.kind === 'done'));
      assert.equal(h.proxy.calls.filter(call => call.path === '/v1/thread-branch').length, 2);
    } finally { await fs.writeFile(gh, oldGh, { mode: 0o755 }); }
  } finally { await h.close(); }
});

async function integrationPlan(h, id) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const read = async () => JSON.parse(await fs.readFile(path.join(h.hubStateDir, 'threads', `${id}.json`), 'utf8'));
  const row = await read();
  const dir = path.join(row.worktree, 'docs/plans/fixture');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'PLAN.md'), '---\nstatus: approved\n---\n');
  const git = (...args) => execFileSync('git', ['-C', row.worktree, ...args], { stdio: 'pipe' }).toString().trim();
  git('add', 'docs/plans/fixture/PLAN.md');
  git('commit', '-m', 'fixture plan');
  await h.runWithStoppedHub(async hub => { const thread = await hub.thread(id); thread.slug = 'fixture'; await hub.save(thread); });
  return { read, git };
}

async function integrationGithubOrigin(h) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const ssh = path.join(h.root, 'local-ssh');
  const origin = path.join(h.root, 'origin.git');
  await fs.writeFile(ssh, `#!/bin/sh\ncase "$*" in\n  *git-upload-pack*) exec git-upload-pack '${origin}' ;;\n  *git-receive-pack*) exec git-receive-pack '${origin}' ;;\n  *) exit 1 ;;\nesac\n`, { mode: 0o755 });
  const git = (...args) => execFileSync('git', ['-C', h.worktree, ...args], { stdio: 'pipe' });
  git('config', 'core.sshCommand', ssh);
  git('remote', 'set-url', 'origin', 'git@github.com:owner/fixture.git');
}

for (const action of ['child', 'export']) test(`real ${action} waits for the real title rename and uses its reply`, { timeout: 30000 }, async () => {
  const { createHarness, startBoundCodexThread } = require('./helpers/hub-machine');
  const h = await createHarness();
  let release;
  try {
    await integrationGithubOrigin(h);
    const { threadId, leadName } = await startBoundCodexThread(h);
    const { read } = await integrationPlan(h, threadId);
    assert.equal((await read()).branch, `wc/${threadId}`);
    let reply;
    const entered = new Promise(resolve => { reply = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    await h.installProxy(async ({ req, res, forward }) => {
      if (req.url !== '/v1/thread-branch') return false;
      const result = await forward();
      const body = JSON.parse(result.body);
      reply(body);
      await held;
      res.writeHead(result.status, result.headers); res.end(result.body);
      return true;
    });
    const title = await h.api('/machine/cards', { method: 'POST', secret: h.secret,
      body: { thread_id: threadId, session: leadName, kind: 'title', title: 'Held rename' } });
    assert.equal(title.status, 202, JSON.stringify(title.body));
    const named = await entered;
    assert.deepEqual(named, { result: 'named', branch: `wc/held-rename/${threadId}` });
    let finished = false;
    const pending = (action === 'child'
      ? h.api('/machine/session', { method: 'POST', secret: h.secret, body: { calling_session: leadName, action: 'start', role: 'verifier', cli: 'codex', attempt_id: 'held-rename' } })
      : h.api(`/threads/${threadId}/export`, { method: 'POST', body: {} })).finally(() => { finished = true; });
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(finished, false);
    release();
    let timer;
    const result = await Promise.race([pending, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${action} hung`)), 5000); })]).finally(() => clearTimeout(timer));
    assert.equal(result.status, 200, JSON.stringify(result.body));
    if (action === 'child') {
      const child = h.machine.sessions[result.body.session.name];
      assert.ok(child);
      const { execFileSync } = require('node:child_process');
      assert.equal(execFileSync('git', ['-C', child.worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), execFileSync('git', ['-C', h.worktree, 'rev-parse', named.branch], { encoding: 'utf8' }).trim());
      assert.ok(h.proxy.calls.some(call => call.path === '/v1/sessions' && call.body.verify_ref === named.branch));
    } else assert.equal(result.body.branch, named.branch);
  } finally { release?.(); await h.close(); }
});

async function integrationNamedThread(h, title) {
  const { startBoundCodexThread, waitFor } = require('./helpers/hub-machine');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { threadId, leadName } = await startBoundCodexThread(h);
  const read = async () => JSON.parse(await fs.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
  assert.equal((await read()).branch, `wc/${threadId}`);
  const posted = await h.api('/machine/cards', { method: 'POST', secret: h.secret, body: { thread_id: threadId, session: leadName, kind: 'title', title } });
  assert.equal(posted.status, 202, JSON.stringify(posted.body));
  const target = require('../../machine/lib/thread-branch').named(title, threadId);
  await waitFor(async () => (await read()).branch === target, { timeoutMs: 5000, label: 'real rename' });
  return { threadId, leadName, target, read };
}

test('remote plan discovery follows a real renamed branch', { timeout: 30000 }, async () => {
  const { createHarness } = require('./helpers/hub-machine');
  const h = await createHarness();
  try {
    const { threadId, target } = await integrationNamedThread(h, 'Remote plan');
    const { git } = await integrationPlan(h, threadId);
    assert.throws(() => git('rev-parse', '--verify', `wc/${threadId}`));
    assert.ok(git('show', `${target}:docs/plans/fixture/PLAN.md`).includes('status: approved'));
    await h.runWithStoppedHub(async hub => {
      const result = await require('../app/remote-plan').call(hub, await hub.thread(threadId), 'discover');
      assert.deepEqual(result, { slug: 'fixture', slugs: ['fixture'] });
    });
    const request = h.proxy.calls.find(call => call.path === '/v1/plan-files' && call.body.action === 'discover');
    assert.equal(request.body.branch, target);
  } finally { await h.close(); }
});

test('Try switches to the tip of a real renamed branch', { timeout: 30000 }, async () => {
  const { createHarness, waitFor } = require('./helpers/hub-machine');
  const { execFileSync } = require('node:child_process');
  const h = await createHarness();
  try {
    const { threadId, target } = await integrationNamedThread(h, 'Try named');
    const { git } = await integrationPlan(h, threadId);
    const tip = git('rev-parse', 'HEAD');
    const current = () => execFileSync('git', ['-C', h.worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.notEqual(current(), tip);
    const status = await h.api(`/threads/${threadId}/try`);
    assert.equal(status.status, 200, JSON.stringify(status.body));
    assert.equal(status.body.target_available, true);
    const started = await h.api(`/threads/${threadId}/try`, { method: 'POST', body: { action: 'try' } });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.accepted, true, JSON.stringify(started.body));
    const settled = await waitFor(async () => { const r = await h.api(`/threads/${threadId}/try`); return r.body.state === 'trying-this' && r.body; }, { timeoutMs: 5000, label: 'Try switch' });
    assert.equal(settled.active_commit, tip);
    assert.equal(current(), tip);
    assert.ok(h.proxy.calls.some(call => call.path === '/v1/try' && call.body.action === 'try' && call.body.branch === target));
  } finally { await h.close(); }
});

test('a real exported named branch imports into the ID-only worktree folder', { timeout: 30000 }, async () => {
  const { createHarness, waitFor } = require('./helpers/hub-machine');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const source = await createHarness();
  let destination;
  try {
    await integrationGithubOrigin(source);
    const { threadId, target } = await integrationNamedThread(source, 'Import named');
    await integrationPlan(source, threadId);
    const exported = await source.api(`/threads/${threadId}/export`, { method: 'POST', body: {} });
    assert.equal(exported.status, 200, JSON.stringify(exported.body));
    assert.equal(exported.body.branch, target);
    destination = await createHarness();
    const project = path.join(destination.root, 'import-project');
    const git = (...args) => execFileSync('git', args, { stdio: 'pipe' }).toString().trim();
    git('clone', path.join(source.root, 'origin.git'), project);
    git('-C', project, 'config', 'user.name', 'Integration test');
    git('-C', project, 'config', 'user.email', 'test@example.com');
    git('-C', project, 'config', 'core.sshCommand', path.join(source.root, 'local-ssh'));
    git('-C', project, 'remote', 'set-url', 'origin', 'git@github.com:owner/fixture.git');
    await destination.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const url = `${destination.server.url}/api/threads/import?machine=hub&project=${encodeURIComponent(project)}`;
    const response = await fetch(url, { method: 'POST', headers: { 'x-graph-token': destination.server.token, origin: new URL(destination.server.url).origin }, body: JSON.stringify(exported.body) });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.outcome, 'created', JSON.stringify(result));
    const thread = await waitFor(async () => {
      const row = JSON.parse(await fs.readFile(path.join(destination.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
      return row.worktree && row;
    }, { timeoutMs: 5000, label: 'imported checkout' });
    assert.equal(thread.branch, target);
    assert.equal(thread.worktree, path.join(destination.machineStateDir, 'worktrees', path.basename(project), 'wc', threadId));
    assert.equal(git('-C', thread.worktree, 'branch', '--show-current'), target);
    assert.ok(destination.proxy.calls.some(call => call.path === '/v1/handoff' && call.body.action === 'known' && call.body.branch === target));
  } finally { if (destination) await destination.close(); await source.close(); }
});

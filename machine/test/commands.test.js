'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { makeTemp, trackChild } = require('../../test-support/run-dir');
const { CommandRequests, signalGroup } = require('../lib/commands');
const { MachineService } = require('../service');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { const end = Date.now() + 5000; while (Date.now() < end) { const value = await fn(); if (value) return value; await sleep(20); } assert.fail('deadline expired'); }
async function setup(options = {}) {
  const dir = await makeTemp('commands-');
  const service = { stateDir: dir, config: { hub_url: '' }, secret: async () => 'secret', log: e => { throw e; } };
  const write = async (file, body, mode) => { const tmp = file + '.tmp'; await fs.writeFile(tmp, body, { mode }); await fs.rename(tmp, file); };
  const read = async (file, fallback) => { try { return JSON.parse(await fs.readFile(file)); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
  const request = async (url, method, headers, body) => { const res = await fetch(url, { method, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: res.status }; };
  const runner = new CommandRequests(service, write, read, request, { timeoutMs: 3000, killGraceMs: 40, drainWaitMs: 100, ...options }); await runner.load();
  const start = (id, command, cwd = dir) => runner.start({ id, thread_id: 'thread', command, cwd });
  const done = id => until(() => runner.entries[id]?.state !== 'running' && runner.entries[id]);
  return { dir, runner, service, start, done, write, read, request };
}
test('1 runs in cwd and captures output', async () => { const x = await setup(); await x.start('1', 'pwd; echo hi'); const r = await x.done('1'); assert.equal(r.state, 'ran'); assert.equal(r.exit_code, 0); assert.equal(r.output, `${x.dir}\nhi\n`); });
test('2 finished ids prevent another spawn', async () => { const x = await setup(); await x.start('2', 'echo yes >> marker'); await x.done('2'); x.service.config.hub_url = 'http://hub'; x.runner.requestJson = async () => ({ status: 200 }); await x.runner.tick(); assert.deepEqual(await x.start('2', 'echo again >> marker'), { state: 'ran', exit_code: 0 }); assert.equal(await fs.readFile(path.join(x.dir, 'marker'), 'utf8'), 'yes\n'); });
test('3 running ids prevent another spawn', async () => { const x = await setup(); await x.start('3', 'sleep 0.3; echo yes >> marker'); assert.deepEqual(await x.start('3', 'echo again >> marker'), { state: 'running' }); await x.done('3'); assert.equal(await fs.readFile(path.join(x.dir, 'marker'), 'utf8'), 'yes\n'); });
test('3a dedupe precedes validation for finished and running ids', async () => { const x = await setup(); await x.start('finished', 'true'); await x.done('finished'); assert.equal((await x.runner.start({ id: 'finished', cwd: '/no/such/directory' })).state, 'ran'); await x.start('running', 'sleep 0.3'); assert.deepEqual(await x.runner.start({ id: 'running' }), { state: 'running' }); await x.done('running'); });
test('4 invalid inputs and cwd refuse without spawning', async () => { const x = await setup(); await assert.rejects(x.start('4', 'touch marker', '/no/such/directory'), { status: 422 }); await assert.rejects(x.runner.start({ id: '4', command: 'touch marker', cwd: x.dir }), { status: 400 }); await assert.rejects(fs.stat(path.join(x.dir, 'marker')), { code: 'ENOENT' }); });
test('4a rejects oversized, NUL-containing, and empty-id requests without tracking', async () => { const x = await setup(); for (const input of [{ id: 'large', thread_id: 'thread', command: 'x'.repeat(4097), cwd: x.dir }, { id: 'nul', thread_id: 'thread', command: 'echo a\0b', cwd: x.dir }, { id: '', thread_id: 'thread', command: 'true', cwd: x.dir }]) { await assert.rejects(x.runner.start(input), { status: 400 }); assert.equal(x.runner.entries[input.id], undefined); } });
test('4b missing process group does not throw', () => { assert.equal(signalGroup(2147483647, 'SIGTERM'), false); });
test('5 stdin is closed', async () => { const x = await setup(); await x.start('5', 'read x; echo "rc=$?"'); assert.match((await x.done('5')).output, /rc=[1-9]/); });
test('6 filters wheelchair environment', async () => { const x = await setup(); process.env.WHEELCHAIR_SECRET_TEST = 'x'; const old = process.env.XDG_RUNTIME_DIR; process.env.XDG_RUNTIME_DIR = '/some/path'; try { await x.start('6', 'env'); const r = await x.done('6'); assert.doesNotMatch(r.output, /WHEELCHAIR_SECRET_TEST/); assert.match(r.output, /XDG_RUNTIME_DIR=\/some\/path/); assert.match(r.output, /TERM=dumb/); } finally { delete process.env.WHEELCHAIR_SECRET_TEST; if (old === undefined) delete process.env.XDG_RUNTIME_DIR; else process.env.XDG_RUNTIME_DIR = old; } });
test('7 output retains first and last 32 KiB', async () => { const x = await setup(); await x.start('7', "head -c 32768 /dev/zero | tr '\\0' A; head -c 100 /dev/zero | tr '\\0' B; head -c 32768 /dev/zero | tr '\\0' C"); const r = await x.done('7'); assert.equal(r.output, 'A'.repeat(32768) + 'C'.repeat(32768)); assert.equal(r.truncated, true); await x.start('7b', 'echo short'); assert.equal((await x.done('7b')).truncated, false); });
test('8 timeout reports partial output', async () => { const x = await setup({ timeoutMs: 100 }); await x.start('8', 'echo partial; sleep 30'); const r = await x.done('8'); assert.equal(r.state, 'failed'); assert.equal(r.reason, 'timed out after 10 minutes'); assert.match(r.output, /partial/); });
test('9 shell exit cleans background process before recording', async () => { const x = await setup(); const began = Date.now(); await x.start('9', 'sleep 30 & echo $! > child; echo done'); const r = await x.done('9'); assert.ok(Date.now() - began < 2000); assert.match(r.output, /done/); const pid = Number(await fs.readFile(path.join(x.dir, 'child'), 'utf8')); const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(() => ''); assert.ok(!stat || /\) Z /.test(stat)); });
test('10 reload kills group and records restart failure', async () => { const x = await setup(); const child = spawn('/bin/sh', ['-c', 'exec sleep 30'], { detached: true, stdio: 'ignore' }); trackChild(child, { group: true }); try { await x.write(path.join(x.dir, 'command-requests.json'), JSON.stringify({ entries: { ten: { thread_id: 'thread', pgid: child.pid, state: 'running', acked: false } }, finished: [] }), 0o600); const r = new CommandRequests(x.service, x.write, x.read, x.request, { killGraceMs: 40 }); await r.load(); const entry = await until(() => r.entries.ten.state === 'failed' && r.entries.ten); assert.equal(entry.reason, 'the machine service restarted while it ran'); assert.throws(() => process.kill(child.pid, 0), { code: 'ESRCH' }); } finally { try { process.kill(-child.pid, 'SIGKILL'); } catch {} } });
test('11 delivery retries 500 and completes on 200 or 409', async () => { const x = await setup(); const calls = []; let status = 500; const hub = http.createServer((req, res) => { let body = ''; req.on('data', c => body += c); req.on('end', () => { calls.push({ body: JSON.parse(body), secret: req.headers['x-wheelchair-machine-secret'], url: req.url }); res.writeHead(status); res.end('{}'); }); }); await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve)); try { x.service.config.hub_url = `http://127.0.0.1:${hub.address().port}`; await x.start('11', 'true'); await x.done('11'); await x.runner.tick(); await x.runner.tick(); assert.ok(x.runner.entries['11']); status = 200; await x.runner.tick(); assert.equal(x.runner.entries['11'], undefined); assert.equal(calls.length, 3); assert.equal(calls[0].secret, 'secret'); assert.equal(calls[0].url, '/api/machine/command-outcome'); assert.equal(calls[0].body.delivery_id, calls[2].body.delivery_id); assert.equal(x.runner.finished[0].id, '11'); await x.start('11b', 'true'); await x.done('11b'); status = 409; await x.runner.tick(); assert.equal(x.runner.entries['11b'], undefined); } finally { await new Promise(resolve => hub.close(resolve)); } });
test('12 tracking file has mode 600', async () => { const x = await setup(); await x.start('12', 'true'); await x.done('12'); assert.equal((await fs.stat(path.join(x.dir, 'command-requests.json'))).mode & 0o777, 0o600); });
test('13 records a non-zero shell exit', async () => { const x = await setup(); await x.start('13', 'exit 3'); const r = await x.done('13'); assert.equal(r.state, 'ran'); assert.equal(r.exit_code, 3); });
test('14 records a signal exit as 128 plus the signal number', async () => { const x = await setup(); await x.start('14', 'kill -TERM $$'); const r = await x.done('14'); assert.equal(r.state, 'ran'); assert.equal(r.exit_code, 143); });

test('live output advances only after delivery and terminal output cleans up', async () => {
  const x = await setup(); const calls = [];
  x.service.config.hub_url = 'http://hub/';
  x.runner.requestJson = async (...args) => { calls.push(args); return { status: 200 }; };
  await x.start('live', 'printf first; while [ ! -f next ]; do sleep 0.02; done; printf second; while [ ! -f finish ]; do sleep 0.02; done');
  try {
    const active = x.runner.active.get('live');
    await until(() => active.snapshot().bytes === 5);
    await x.runner.tick(); await x.runner.tick();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'http://hub/api/machine/command-outcome');
    assert.equal(calls[0][2]['x-wheelchair-machine-secret'], 'secret');
    assert.deepEqual(calls[0][3], { id: 'live', thread_id: 'thread', state: 'running', output: 'first', truncated: false, delivery_id: 'live:running:5' });
    assert.equal(active.lastSentBytes, 5); assert.ok(x.runner.entries.live);
    assert.equal(JSON.parse(await fs.readFile(path.join(x.dir, 'command-requests.json'))).entries.live.output, undefined);
    await fs.writeFile(path.join(x.dir, 'next'), '');
    await until(() => active.snapshot().bytes === 11);
    await x.runner.tick();
    assert.equal(calls[1][3].output, 'firstsecond'); assert.equal(calls[1][3].delivery_id, 'live:running:11');
    await fs.writeFile(path.join(x.dir, 'finish'), ''); await x.done('live');
    assert.equal(x.runner.active.has('live'), false);
    await x.runner.tick();
    assert.equal(calls[2][3].state, 'ran');
    assert.equal(calls[2][3].delivery_id, require('node:crypto').createHash('sha256').update('live:ran').digest('hex'));
    assert.equal(x.runner.entries.live, undefined);
  } finally { await fs.writeFile(path.join(x.dir, 'next'), ''); await fs.writeFile(path.join(x.dir, 'finish'), ''); }
});

test('live output retains only the first and last 32 KiB', async () => {
  const x = await setup(); const calls = [];
  x.service.config.hub_url = 'http://hub'; x.runner.requestJson = async (...args) => { calls.push(args[3]); return { status: 200 }; };
  await x.start('cap', "head -c 32768 /dev/zero | tr '\\0' A; head -c 100 /dev/zero | tr '\\0' B; head -c 32768 /dev/zero | tr '\\0' C; while [ ! -f finish ]; do sleep 0.02; done");
  try {
    await until(() => x.runner.active.get('cap').snapshot().bytes === 65636);
    await x.runner.tick();
    assert.equal(calls[0].output, 'A'.repeat(32768) + 'C'.repeat(32768));
    assert.equal(calls[0].truncated, true); assert.equal(calls[0].delivery_id, 'cap:running:65636');
  } finally { await fs.writeFile(path.join(x.dir, 'finish'), ''); await x.done('cap'); }
});

test('live output retries errors and 409 with the latest snapshot', async () => {
  const x = await setup(); const calls = []; let response = 500;
  x.service.config.hub_url = 'http://hub';
  x.runner.requestJson = async (...args) => { calls.push(args[3]); if (response === 'network') throw new Error('offline'); return { status: response }; };
  await x.start('retry-live', 'printf one; while [ ! -f next ]; do sleep 0.02; done; printf two; while [ ! -f finish ]; do sleep 0.02; done');
  try {
    const active = x.runner.active.get('retry-live'); await until(() => active.snapshot().bytes === 3);
    await x.runner.tick(); response = 'network'; await x.runner.tick(); response = 409; await x.runner.tick();
    assert.ok(x.runner.entries['retry-live']); assert.equal(active.lastSentBytes, 0);
    await fs.writeFile(path.join(x.dir, 'next'), ''); await until(() => active.snapshot().bytes === 6);
    response = 200; await x.runner.tick();
    assert.equal(calls.length, 4); assert.equal(calls[3].output, 'onetwo'); assert.equal(calls[3].delivery_id, 'retry-live:running:6');
    assert.equal(active.lastSentBytes, 6); assert.ok(x.runner.entries['retry-live']);
  } finally { await fs.writeFile(path.join(x.dir, 'next'), ''); await fs.writeFile(path.join(x.dir, 'finish'), ''); await x.done('retry-live'); }
});
test('service route uses hub authorization and reports validation', async () => { const dir = await makeTemp('commands-service-'); const secretFile = path.join(dir, 'secret'); await fs.writeFile(secretFile, 'secret'); const service = new MachineService({ stateDir: path.join(dir, 'state'), host: '127.0.0.1', port: 0, secretFile, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } }); service.tmux = () => ({ ok: true, stdout: '', stderr: '' }); await service.listen(); try { const url = `http://127.0.0.1:${service.server.address().port}/v1/commands/start`; const post = headers => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ id: 'a', thread_id: 't', command: 'true', cwd: dir }) }); assert.equal((await post({})).status, 401); assert.equal((await post({ 'x-wheelchair-machine-secret': 'secret' })).status, 200); await until(() => service.commands.entries.a?.state === 'ran'); } finally { service.server.closeAllConnections?.(); await new Promise(resolve => service.server.close(resolve)); } });

test('interrupted response rejects and the next command delivery succeeds', async () => {
  const x = await setup();
  const service = new MachineService({ stateDir: x.dir, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  const requestJson = service.commands.requestJson;
  let drop = true;
  const hub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (!drop) { res.writeHead(200); res.end('{}'); return; }
      res.writeHead(200, { 'content-length': '100' }); res.write('{');
      setTimeout(() => res.socket?.destroy(), 30);
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const bounded = async promise => {
    let timer;
    try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request deadline expired')), 1500); })]); }
    finally { clearTimeout(timer); }
  };
  try {
    const url = `http://127.0.0.1:${hub.address().port}`;
    await assert.rejects(bounded(requestJson(url, 'POST', {}, {})), /response (aborted|closed)|aborted/i);
    x.service.config.hub_url = url; x.runner.requestJson = requestJson;
    await x.start('dropped', 'true'); await x.done('dropped');
    await bounded(x.runner.tick());
    assert.ok(x.runner.entries.dropped);
    drop = false;
    await bounded(x.runner.tick());
    assert.equal(x.runner.entries.dropped, undefined);
  } finally { await new Promise(resolve => hub.close(resolve)); }
});

test('stdout and stderr retain write order', async () => {
  const x = await setup();
  await x.start('ordered', 'for i in 1 2 3 4 5 6; do if [ $((i % 2)) = 1 ]; then echo $i; else echo $i >&2; fi; done');
  assert.equal((await x.done('ordered')).output, '1\n2\n3\n4\n5\n6\n');
});

test('timeout retains the original SIGKILL deadline when cleanup is delayed', async () => {
  const x = await setup({ timeoutMs: 200, killGraceMs: 1500, drainWaitMs: 100 });
  const cleanup = x.runner.cleanup.bind(x.runner);
  x.runner.cleanup = async (...args) => { await sleep(1200); return cleanup(...args); };
  const began = Date.now();
  await x.start('deadline', `trap 'exit 0' TERM; sh -c 'trap "" TERM; sleep 30' & echo $! > child; wait`);
  const pid = Number(await until(async () => fs.readFile(path.join(x.dir, 'child'), 'utf8').catch(() => '')));
  try {
    const end = began + 2700;
    while (Date.now() < end && x.runner.entries.deadline?.state === 'running') await sleep(20);
    assert.equal(x.runner.entries.deadline?.state, 'failed', 'result missed original deadline');
    const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(() => '');
    assert.ok(!stat || /\) Z /.test(stat), 'child survived SIGKILL');
  } finally { try { process.kill(-x.runner.entries.deadline.pgid, 'SIGKILL'); } catch {} }
});

test('a dropped response releases tick for a later delivery', async () => {
  const x = await setup();
  const service = new MachineService({ stateDir: x.dir, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  let drop = true;
  const hub = http.createServer((req, res) => {
    req.resume(); req.on('end', () => {
      if (!drop) { res.writeHead(200); res.end('{}'); return; }
      res.writeHead(200, { 'content-length': '100' }); res.write('{');
      setTimeout(() => res.socket?.destroy(), 30);
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    x.service.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    x.runner.requestJson = service.commands.requestJson;
    await x.start('retry', 'true'); await x.done('retry');
    x.runner.tick();
    await until(() => !x.runner.ticking);
    assert.ok(x.runner.entries.retry);
    drop = false;
    await x.runner.tick();
    assert.equal(x.runner.entries.retry, undefined);
  } finally { await new Promise(resolve => hub.close(resolve)); }
});

async function commandService() {
  const dir = await makeTemp('command-gate-'); const secretFile = path.join(dir, 'secret');
  await fs.writeFile(secretFile, 'secret');
  const service = new MachineService({ stateDir: path.join(dir, 'state'), host: '127.0.0.1', port: 0, secretFile, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  service.tmux = () => ({ ok: true, stdout: '', stderr: '' }); await service.listen();
  const post = async (route, body, secret = 'secret') => { const response = await fetch(`http://127.0.0.1:${service.server.address().port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': secret }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json() }; };
  return { dir, service, post, close: () => { service.server.closeAllConnections?.(); return new Promise(resolve => service.server.close(resolve)); } };
}

test('decline persists an unseen id and prevents a later start', async () => {
  const x = await commandService(); try {
    const input = { id: 'declined', thread_id: 'thread' };
    assert.equal((await x.post('/v1/commands/decline', input, 'wrong')).status, 401);
    assert.deepEqual(await x.post('/v1/commands/decline', input), { status: 200, body: { state: 'declined' } });
    const saved = JSON.parse(await fs.readFile(path.join(x.service.stateDir, 'command-requests.json'), 'utf8'));
    assert.deepEqual(saved.finished, [{ id: 'declined', state: 'declined' }]);
    assert.deepEqual(await x.post('/v1/commands/start', { ...input, command: 'touch marker', cwd: x.dir }), { status: 200, body: { state: 'declined' } });
    await assert.rejects(fs.stat(path.join(x.dir, 'marker')), { code: 'ENOENT' });
  } finally { await x.close(); }
});

test('decline preserves running and finished results', async () => {
  const x = await commandService(); try {
    const input = { id: 'running', thread_id: 'thread' };
    await x.post('/v1/commands/start', { ...input, command: 'sleep 0.3; exit 7', cwd: x.dir });
    assert.deepEqual(await x.post('/v1/commands/decline', input), { status: 200, body: { state: 'running' } });
    await until(() => x.service.commands.entries.running?.state === 'ran');
    const result = await x.post('/v1/commands/decline', input);
    assert.equal(result.status, 200); assert.equal(result.body.state, 'ran'); assert.equal(result.body.exit_code, 7);
    assert.equal(x.service.commands.entries.running.state, 'ran');
    delete x.service.commands.entries.running;
    assert.deepEqual((await x.post('/v1/commands/decline', input)).body, { state: 'ran', exit_code: 7 });
  } finally { await x.close(); }
});

test('decline validates id and thread id', async () => {
  const x = await commandService(); try {
    for (const input of [{}, { id: '', thread_id: 't' }, { id: 'a' }, { id: 'a', thread_id: '' }]) assert.equal((await x.post('/v1/commands/decline', input)).status, 400);
  } finally { await x.close(); }
});

test('archive refuses a running command without mutation, then succeeds without a command write', async () => {
  const x = await commandService(); try {
    const thread = 'thread'; const worktree = path.join(x.dir, 'checkout'); await fs.mkdir(worktree);
    const marker = path.join(worktree, 'marker'); await fs.writeFile(marker, 'untouched');
    let destroyed = false; const upload = { destroy() { destroyed = true; } }; const uploads = new Set([upload]); x.service.uploadRequests.set(thread, uploads);
    await x.post('/v1/commands/start', { id: 'archive-running', thread_id: thread, command: 'sleep 0.4', cwd: worktree });
    const beforeSessions = structuredClone(x.service.sessions);
    const refused = await x.post('/v1/archive', { thread_id: thread });
    assert.equal(refused.status, 409); assert.match(JSON.stringify(refused.body), /a command is still running in this thread/);
    assert.equal(x.service.closingThreads.has(thread), false); assert.equal(x.service.uploadRequests.get(thread), uploads); assert.equal(destroyed, false);
    assert.equal(x.service.archivingThreads.has(thread), false); assert.equal(x.service.archivedThreads.has(thread), false);
    assert.deepEqual(x.service.sessions, beforeSessions); assert.equal(await fs.readFile(marker, 'utf8'), 'untouched');
    await until(() => x.service.commands.entries['archive-running']?.state === 'ran');
    let writes = 0; const write = x.service.commands.atomicWrite; x.service.commands.atomicWrite = async (...args) => { writes++; return write(...args); };
    const archived = await x.post('/v1/archive', { thread_id: thread }); assert.equal(archived.status, 200); assert.equal(writes, 0); assert.equal(destroyed, true);
  } finally { await x.close(); }
});

test('completed archive with a retained checkout refuses a later start', async () => {
  const x = await commandService(); try {
    const thread = 'retained'; const worktree = path.join(x.dir, 'checkout'); await fs.mkdir(worktree);
    x.service.sessions['wc-retained-worker'] = { name: 'wc-retained-worker', thread_id: thread, worktree, created_worktree: true, role: 'worker' };
    x.service.stop = async () => ({});
    const archived = await x.post('/v1/archive', { thread_id: thread });
    assert.equal(archived.status, 200); assert.equal(archived.body.kept[0].worktree, worktree); assert.equal(x.service.archivedThreads.has(thread), true);
    const started = await x.post('/v1/commands/start', { id: 'late', thread_id: thread, command: 'touch marker', cwd: worktree });
    assert.equal(started.status, 409); assert.match(JSON.stringify(started.body), /thread is archived/);
    await assert.rejects(fs.stat(path.join(worktree, 'marker')), { code: 'ENOENT' });
  } finally { await x.close(); }
});

test('archive stops aside turns only after command check passes and before touching sessions', async () => {
  const x = await commandService(); try {
    const thread = 'aside-order'; const worktree = path.join(x.dir, 'checkout'); await fs.mkdir(worktree);
    const turnId = require('node:crypto').randomUUID();
    const order = [];
    x.service.asideTurns.turns[turnId] = { input: { cwd: worktree }, state: 'running', pid: null, pid_start: null, started_at: new Date().toISOString(), finished_at: null, reply: null, conversation_id: null, error: null, limit: false };
    const realStopAside = x.service.asideTurns.stop.bind(x.service.asideTurns);
    x.service.asideTurns.stop = async (id) => { order.push(`aside:${id}`); return realStopAside(id); };
    x.service.sessions['wc-aside-order-lead'] = { name: 'wc-aside-order-lead', thread_id: thread, worktree, created_worktree: false, role: 'lead' };
    x.service.stop = async (name) => { order.push(`session:${name}`); return {}; };
    await x.post('/v1/commands/start', { id: 'running-cmd', thread_id: thread, command: 'sleep 0.4', cwd: worktree });
    const refused = await x.post('/v1/archive', { thread_id: thread, aside_turn_ids: [turnId] });
    assert.equal(refused.status, 409);
    assert.deepEqual(order, []);
    assert.equal(x.service.asideTurns.turns[turnId].state, 'running');
    await until(() => x.service.commands.entries['running-cmd']?.state === 'ran');
    const archived = await x.post('/v1/archive', { thread_id: thread, aside_turn_ids: [turnId] });
    assert.equal(archived.status, 200);
    assert.deepEqual(archived.body.aside_turns_stopped, [turnId]);
    assert.deepEqual(order, [`aside:${turnId}`, 'session:wc-aside-order-lead']);
    assert.equal(x.service.asideTurns.turns[turnId].state, 'failed');
    assert.equal(x.service.asideTurns.turns[turnId].error, 'stopped');
  } finally { await x.close(); }
});

test('aside turn stopped while initial save is pending does not launch run', async () => {
  const x = await commandService(); try {
    const worktree = path.join(x.dir, 'checkout'); await fs.mkdir(worktree);
    const turnId = require('node:crypto').randomUUID();
    let releaseSave, saveEntered;
    const saved = new Promise(resolve => { releaseSave = resolve; });
    const entered = new Promise(resolve => { saveEntered = resolve; });
    const realWrite = x.service.asideTurns.atomicWrite;
    let blocked = false;
    x.service.asideTurns.atomicWrite = async (...args) => {
      if (!blocked) { blocked = true; saveEntered(); await saved; }
      return realWrite(...args);
    };
    let ran = false;
    x.service.asideTurns.run = async () => { ran = true; };
    const starting = x.service.asideTurns.start({ turn_id: turnId, provider: 'gpt', mode: 'resume', from: 'parent', model: 'gpt-5.4', cwd: worktree, prompt: 'hello' });
    await entered;
    const stopping = x.service.asideTurns.stop(turnId);
    releaseSave();
    const [started] = await Promise.all([starting, stopping]);
    assert.equal(started.body.state, 'failed');
    assert.equal(ran, false);
    assert.equal(x.service.asideTurns.turns[turnId].error, 'stopped');
  } finally { await x.close(); }
});

test('cancel kills the process group once and retains truncated partial output', async () => {
  const x = await setup({ killGraceMs: 180 });
  const script = `const fs=require('fs'),{spawn}=require('child_process'); const child=spawn(process.execPath,['-e',"const fs=require('fs'); process.on('SIGTERM',()=>fs.appendFileSync('signals','T')); fs.writeFileSync('ready',''); setInterval(()=>{},1000)"]); fs.writeFileSync('child',String(child.pid)); process.stdout.write('A'.repeat(70000)); process.on('SIGTERM',()=>process.exit(0)); setInterval(()=>{},1000);`;
  await x.start('cancel-group', `exec node -e ${JSON.stringify(script)}`);
  try {
    await until(async () => (await fs.stat(path.join(x.dir, 'ready')).catch(() => null)) && x.runner.active.get('cancel-group').snapshot().bytes === 70000);
    assert.deepEqual(await x.runner.cancel({ id: 'cancel-group', thread_id: 'thread' }), { state: 'running', cancelling: true });
    const r = await x.done('cancel-group');
    assert.equal(r.state, 'cancelled'); assert.equal(r.output.length, 65536); assert.equal(r.truncated, true); assert.equal('cancelling' in r, false);
    assert.equal(await fs.readFile(path.join(x.dir, 'signals'), 'utf8'), 'T');
    const pid = Number(await fs.readFile(path.join(x.dir, 'child'), 'utf8'));
    // The shell's exit and delivery of SIGKILL to its surviving child
    // can precede the kernel exposing the child's final state in /proc.
    await until(async () => {
      const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return '';
      });
      return !stat || /\) Z /.test(stat);
    });
  } finally { const pid = x.runner.entries['cancel-group']?.pgid; if (pid) try { process.kill(-pid, 'SIGKILL'); } catch {} }
});

test('cancel wins even when SIGTERM handler exits zero', async () => {
  const x = await setup();
  await x.start('exit-zero', `exec node -e "process.on('SIGTERM',()=>process.exit(0)); console.log('ready'); setInterval(()=>{},1000)"`);
  await until(() => x.runner.active.get('exit-zero').snapshot().output.includes('ready'));
  await x.runner.cancel({ id: 'exit-zero', thread_id: 'thread' });
  assert.equal((await x.done('exit-zero')).state, 'cancelled');
});

test('cancel before timeout wins and clears the timeout', async () => {
  const x = await setup({ timeoutMs: 2000, killGraceMs: 450 });
  await x.start('cancel-first', `exec node -e "process.on('SIGTERM',()=>{}); console.log('ready'); setInterval(()=>{},1000)"`);
  await until(() => x.runner.active.get('cancel-first').snapshot().output.includes('ready'));
  await x.runner.cancel({ id: 'cancel-first', thread_id: 'thread' });
  assert.equal((await x.done('cancel-first')).state, 'cancelled');
});

test('timeout before cancel wins and rejects cancellation', async () => {
  const x = await setup({ timeoutMs: 1500, killGraceMs: 2000 });
  await x.start('timeout-first', `exec node -e "process.on('SIGTERM',()=>console.log('term')); console.log('ready'); setInterval(()=>{},1000)"`);
  await until(() => x.runner.active.get('timeout-first').snapshot().output.includes('term'));
  await assert.rejects(x.runner.cancel({ id: 'timeout-first', thread_id: 'thread' }), { status: 409, message: 'this command is already finishing' });
  assert.equal(x.runner.entries['timeout-first'].cancelling, undefined);
  const r = await x.done('timeout-first'); assert.equal(r.state, 'failed'); assert.equal(r.reason, 'timed out after 10 minutes');
});

test('silent cancellation delivers a running tick without new bytes', async () => {
  const x = await setup({ killGraceMs: 300 }); const calls = [];
  x.service.config.hub_url = 'http://hub'; x.runner.requestJson = async (...args) => { calls.push(args[3]); return { status: 200 }; };
  await x.start('silent-stop', `exec node -e "process.on('SIGTERM',()=>{}); console.log('ready'); setInterval(()=>{},1000)"`);
  await until(() => x.runner.active.get('silent-stop').snapshot().output.includes('ready'));
  await x.runner.tick(); await x.runner.cancel({ id: 'silent-stop', thread_id: 'thread' }); await x.runner.tick(); await x.runner.tick();
  assert.equal(calls.length, 2); assert.equal(calls[1].cancelling, true); assert.match(calls[1].delivery_id, /:cancelling$/); assert.equal(calls[1].output, calls[0].output);
  await x.done('silent-stop'); assert.equal(x.runner.cancellingSent.has('silent-stop'), false);
});

test('restart with persisted cancellation delivers tick and recovers cancelled', async () => {
  const x = await setup(); let release, entered; const waiting = new Promise(r => { release = r; }); const started = new Promise(r => { entered = r; });
  await x.write(path.join(x.dir, 'command-requests.json'), JSON.stringify({ entries: { restart: { thread_id: 'thread', pgid: null, state: 'running', cancelling: true } }, finished: [] }), 0o600);
  const r = new CommandRequests(x.service, x.write, x.read, x.request); r.cleanup = async () => { entered(); await waiting; }; const calls = [];
  x.service.config.hub_url = 'http://hub'; r.requestJson = async (...args) => { calls.push(args[3]); return { status: 200 }; };
  await r.load(); await started; await r.tick(); await r.tick();
  assert.deepEqual(calls, [{ id: 'restart', thread_id: 'thread', state: 'running', cancelling: true, delivery_id: 'restart:running:cancelling' }]);
  release(); await until(() => r.entries.restart.state === 'cancelled');
  assert.equal('output' in r.entries.restart, false); assert.equal('truncated' in r.entries.restart, false); assert.equal('cancelling' in r.entries.restart, false); assert.equal(r.cancellingSent.has('restart'), false);
});

test('cancel during restart cleanup persists and recovers cancelled', async () => {
  const x = await setup(); let release, entered; const waiting = new Promise(r => { release = r; }); const started = new Promise(r => { entered = r; });
  await x.write(path.join(x.dir, 'command-requests.json'), JSON.stringify({ entries: { restart: { thread_id: 'thread', pgid: null, state: 'running' } }, finished: [] }), 0o600);
  const r = new CommandRequests(x.service, x.write, x.read, x.request); r.cleanup = async () => { entered(); await waiting; };
  await r.load(); await started; assert.deepEqual(await r.cancel({ id: 'restart', thread_id: 'thread' }), { state: 'running', cancelling: true });
  assert.equal((await x.read(r.file, {})).entries.restart.cancelling, true); release(); await until(() => r.entries.restart.state === 'cancelled');
});

test('cancel validates requests and reconciles terminal entries and history', async () => {
  const x = await setup();
  for (const input of [{}, { id: '', thread_id: 't' }, { id: 'a' }, { id: 'a', thread_id: '' }]) await assert.rejects(x.runner.cancel(input), { status: 400, message: 'invalid command cancel request' });
  await assert.rejects(x.runner.cancel({ id: 'unknown', thread_id: 'thread' }), { status: 409, message: 'unknown command request' });
  await x.start('terminal-cancel', 'sleep 0.2; exit 7');
  await assert.rejects(x.runner.cancel({ id: 'terminal-cancel', thread_id: 'other' }), { status: 409, message: 'command belongs to another thread' });
  await x.done('terminal-cancel'); assert.deepEqual(await x.runner.cancel({ id: 'terminal-cancel', thread_id: 'thread' }), { state: 'ran', exit_code: 7, output: '', truncated: false });
  x.service.config.hub_url = 'http://hub'; x.runner.requestJson = async () => ({ status: 200 }); await x.runner.tick();
  assert.deepEqual(await x.runner.cancel({ id: 'terminal-cancel', thread_id: 'other' }), { state: 'ran', exit_code: 7 });
});

test('cancel HTTP route requires hub authorization and returns 200 400 and 409', async () => {
  const x = await commandService(); x.service.commands.grace = 40; try {
    const input = { id: 'route-stop', thread_id: 'thread' };
    assert.equal((await x.post('/v1/commands/cancel', input, 'wrong')).status, 401);
    assert.equal((await x.post('/v1/commands/cancel', {})).status, 400);
    assert.equal((await x.post('/v1/commands/cancel', input)).status, 409);
    await x.post('/v1/commands/start', { ...input, command: 'sleep 30', cwd: x.dir });
    assert.equal((await x.post('/v1/commands/cancel', { ...input, thread_id: 'other' })).status, 409);
    assert.deepEqual(await x.post('/v1/commands/cancel', input), { status: 200, body: { state: 'running', cancelling: true } });
    await until(() => x.service.commands.entries['route-stop']?.state === 'cancelled');
  } finally { await x.close(); }
});

test('a confirmed Archive fence serializes behind admitted starts, cancels by ledger and group, and refuses later starts', async () => {
  const x = await setup(); x.service.closingThreads = new Map(); x.service.archivingThreads = new Set();
  await x.start('admitted', 'echo $$ > pid; exec sleep 30'); await until(async () => fs.stat(path.join(x.dir, 'pid')).then(() => true, () => false));
  const pid = Number((await fs.readFile(path.join(x.dir, 'pid'), 'utf8')).trim());
  // The fence closes admission, then drains the ledger queue so no start is half-admitted.
  x.service.closingThreads.set('thread', 1); x.service.archivingThreads.add('thread');
  await x.runner.change(() => {});
  await assert.rejects(x.start('late', 'touch late'), { status: 409 }); assert.equal(x.runner.entries.late, undefined); await assert.rejects(fs.stat(path.join(x.dir, 'late')), { code: 'ENOENT' });
  // An unfamiliar receipt or a foreign thread settles nothing.
  await assert.rejects(x.runner.cancel({ id: 'nope', thread_id: 'thread' }), { status: 409 }); await assert.rejects(x.runner.cancel({ id: 'admitted', thread_id: 'other' }), { status: 409 });
  assert.equal(x.runner.entries.admitted.state, 'running');
  assert.equal((await x.runner.cancel({ id: 'admitted', thread_id: 'thread' })).state, 'running');
  const ended = await x.done('admitted'); assert.equal(ended.state, 'cancelled'); assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  // A cancel after the terminal outcome returns that outcome (replayable), never a second cancel.
  assert.equal((await x.runner.cancel({ id: 'admitted', thread_id: 'thread' })).state, 'cancelled');
});

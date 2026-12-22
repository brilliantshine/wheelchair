'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

const password = 'hunter2-TESTPW-9f3a';
const hubHeader = { 'x-wheelchair-machine-secret': 'secret' };
const card = { kind: 'sudo', command: 'id', does: 'Identify user', why: 'Inspect access', request_id: 'forged', url: 'forged', editable: ['forged'] };
const listen = (server, ...args) => new Promise(resolve => server.listen(...args, resolve));
const close = server => new Promise(resolve => server.close(resolve));
async function files(dir) {
  const all = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) all.push(...await files(file));
    else if (entry.isFile()) all.push(await fs.readFile(file, 'utf8'));
  }
  return all;
}

test('sudo registration, delivery, recovery and cancel preserve outcomes', async () => {
  const root = await makeTemp('sudo-machine-');
  const socket = path.join(root, 'intake.sock');
  const stateDir = path.join(root, 'state');
  const secretFile = path.join(root, 'secret');
  await fs.writeFile(secretFile, 'secret');
  const calls = [], responses = [], logs = [];
  let current = { state: 'waiting' }, intakeCode = 201, cardCode = 503, outcomeCode = 409, cancelCalls = 0;
  const id = 'a'.repeat(32);
  const helper = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => {
      calls.push({ path: req.url, method: req.method, body });
      let answer;
      if (req.url === '/requests') { answer = intakeCode === 201 ? { request_id: id, url: `https://example.test/r/${id}`, editable: ['/writable'] } : { error: 'refused by helper' }; res.statusCode = intakeCode; }
      else { if (req.url.endsWith('/cancel')) cancelCalls++; answer = current; }
      res.end(JSON.stringify(answer));
    });
  });
  await listen(helper, socket);
  const hub = http.createServer((req, res) => { let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => {
    assert.equal(req.headers['x-wheelchair-machine-secret'], 'secret');
    const payload = JSON.parse(body); responses.push({ path: req.url, payload });
    res.statusCode = req.url.endsWith('/cards') ? cardCode : outcomeCode;
    res.end('{}');
  }); });
  await listen(hub, 0, '127.0.0.1');
  const probe = http.createServer(); await listen(probe, 0, '127.0.0.1'); const port = probe.address().port; await close(probe);
  const options = { stateDir, host: '127.0.0.1', port, secretFile, hubUrl: `http://127.0.0.1:${hub.address().port}`, sudoIntake: socket };
  let service;
  async function start() {
    service = new MachineService({ ...options, win: noWsl }); service.log = value => logs.push(String(value));
    service.tmux = () => ({ ok: true, stdout: '', stderr: '' });
    await service.listen();
    service.sessions = { lead: { name: 'wc-t-lead', thread_id: 't', role: 'lead', token: 'lead' }, worker: { name: 'wc-t-worker', thread_id: 't', role: 'worker', token: 'worker' } };
  }
  async function api(endpoint, payload, headers) {
    const response = await fetch(`http://127.0.0.1:${service.server.address().port}${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload) });
    const body = await response.json(); logs.push(JSON.stringify(body)); return { status: response.status, body };
  }
  const post = (token = 'lead') => api('/v1/agent/cards', card, { 'x-wheelchair-session-token': token });
  const cancel = () => api(`/v1/sudo/${id}/cancel`, {}, hubHeader);
  try {
    await start();
    assert.equal((await post('worker')).status, 403); assert.equal(calls.length, 0);
    intakeCode = 422; assert.deepEqual(await post(), { status: 422, body: { error: 'refused by helper' } });
    intakeCode = 201; assert.equal((await post()).status, 202);
    const queued = responses.find(c => c.path.endsWith('/cards')).payload;
    assert.equal(queued.request_id, id); assert.equal(queued.url, `https://example.test/r/${id}`); assert.deepEqual(queued.editable, ['/writable']);
    assert.deepEqual(JSON.parse(calls.at(-1).body), { command: 'id', does: 'Identify user', why: 'Inspect access' });
    current = { state: 'ran', exit_code: 0, output: 'different output marker', truncated: false };
    await service.sudo.tick(); assert.equal(responses.filter(c => c.path.endsWith('sudo-outcome')).length, 0);
    assert.equal((await fs.stat(path.join(stateDir, 'sudo-requests.json'))).mode & 0o777, 0o600);
    current = { state: 'expired' }; assert.deepEqual((await cancel()).body, { state: 'ran', exit_code: 0, output: 'different output marker', truncated: false }); assert.equal(cancelCalls, 0);
    await close(service.server);
    cardCode = 200; await start();
    assert.equal(service.sudo.entries[id].result.state, 'ran');
    await service.sudo.tick(); await service.sudo.tick();
    const outcomes = responses.filter(c => c.path.endsWith('sudo-outcome'));
    assert.equal(outcomes.length, 2); assert.equal(outcomes[0].payload.state, 'ran'); assert.equal(outcomes[0].payload.delivery_id, outcomes[1].payload.delivery_id);
    outcomeCode = 200; await service.sudo.tick(); assert.equal(service.sudo.entries[id], undefined);
    current = { state: 'waiting' }; await post(); current = { state: 'declined' };
    assert.deepEqual((await cancel()).body, { state: 'declined' }); assert.equal(cancelCalls, 1); assert.equal(service.sudo.entries[id].result.state, 'declined');
    assert.deepEqual((await cancel()).body, { state: 'declined' }); assert.equal(cancelCalls, 1);
    assert.equal((await api(`/v1/sudo/${'b'.repeat(32)}/cancel`, {}, hubHeader)).status, 404);
    await close(helper);
    assert.deepEqual(await post(), { status: 503, body: { error: `sudo helper not installed on ${os.hostname()}; the user installs it once with: sudo ${path.resolve(__dirname, '../..')}/sudo-helper/install.sh` } });
    for (const text of [...await files(stateDir), ...logs, JSON.stringify(calls), JSON.stringify(responses)]) assert.equal(text.includes(password), false);
  } finally { if (service?.server.listening) await close(service.server); if (helper.listening) await close(helper); await close(hub); }
});

test('confirmed archive cancels sudo requests by thread ownership, never by guess, and waits for a running one', async () => {
  const root = await makeTemp('sudo-archive-');
  const socket = path.join(root, 'intake.sock'); const stateDir = path.join(root, 'state'); const secretFile = path.join(root, 'secret');
  await fs.writeFile(secretFile, 'secret');
  const [a, b, c, d, f, g] = ['a', 'b', 'c', 'd', 'f', '9'].map(x => x.repeat(32)); const e = 'e'.repeat(32);
  const helperState = { [a]: 'waiting', [b]: 'waiting', [c]: 'waiting', [d]: 'waiting', [f]: 'running', [g]: 'waiting' }; const cancelled = []; let registered = 0;
  const helper = http.createServer((req, res) => { let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => {
    const match = /^\/requests\/([0-9a-f]{32})(\/cancel)?$/.exec(req.url); res.setHeader('content-type', 'application/json');
    if (req.url === '/requests') { registered++; helperState[g] = 'waiting'; res.statusCode = 201; return res.end(JSON.stringify({ request_id: g, url: 'https://example.test/r', editable: [] })); }
    if (match?.[2]) { cancelled.push(match[1]); if (helperState[match[1]] === 'waiting') helperState[match[1]] = 'declined'; }
    res.end(JSON.stringify({ state: helperState[match?.[1]] || 'expired' }));
  }); });
  await listen(helper, socket);
  const probe = http.createServer(); await listen(probe, 0, '127.0.0.1'); const port = probe.address().port; await close(probe);
  const service = new MachineService({ stateDir, host: '127.0.0.1', port, secretFile, sudoIntake: socket, win: noWsl });
  service.tmux = () => ({ ok: true, stdout: '', stderr: '' }); service.log = () => {};
  await service.listen(); service.archiveConfirmed.drainWaitMs = 20;
  const api = async (endpoint, payload, headers = hubHeader) => { const response = await fetch(`http://127.0.0.1:${service.server.address().port}${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload) }); return { status: response.status, body: await response.json() }; };
  const entry = (extra = {}) => ({ accepted: true, result: { state: 'waiting' }, acknowledged: null, ...extra });
  try {
    await service.sudo.change(entries => { Object.assign(entries, { [a]: entry({ thread_id: 't' }), [b]: entry(), [c]: entry(), [d]: entry({ thread_id: 'other' }), [f]: entry({ thread_id: 't' }) }); });
    // The route scopes a cancel by the owning thread.
    assert.equal((await api(`/v1/sudo/${d}/cancel`, { thread_id: 't' })).status, 409); assert.equal(cancelled.length, 0);
    const request = { thread_id: 't', operation_id: 'op', incarnation: 'inc', step: 'stop', sudo_requests: [{ request_id: b, card_id: 'card-b', session: 'wc-t-lead' }, { request_id: d }, { request_id: e }] };
    const first = await api('/v1/archive-confirmed', request); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(cancelled.sort(), [a, b, f].sort(), 'only entries owned by the thread, directly or through the hub index, are cancelled');
    assert.equal(service.sudo.entries[b].thread_id, 't'); assert.equal(service.sudo.entries[c].thread_id, undefined); assert.equal(service.sudo.entries[d].thread_id, 'other');
    const attention = Object.fromEntries(first.body.attention.map(item => [item.location, item.code]));
    assert.deepEqual(attention, { [e]: 'sudo_request_unknown', [d]: 'sudo_request_occupied' }, JSON.stringify(first.body));
    assert.equal(first.body.pending.filter(p => p.code === 'sudo_running').length, 1); assert.equal(first.body.pending[0].location, f); assert.equal(first.body.stopped, false);
    // The running one is awaited, then its normal outcome is preserved; unattributed entries stay in custody as attention.
    helperState[f] = 'ran'; const second = await api('/v1/archive-confirmed', request); assert.equal(second.body.stopped, true, JSON.stringify(second.body)); assert.equal(second.body.complete, false);
    assert.equal(service.sudo.entries[f].result.state, 'ran'); assert.deepEqual(second.body.pending, []);
    // A helper request accepted just as the fence landed stays on the ledger for cancellation and the card is refused.
    service.sessions['wc-t-lead'] = { name: 'wc-t-lead', thread_id: 't', role: 'lead', token: 'lead', session_instance: 'x' };
    const refused = await api('/v1/agent/cards', card, { 'x-wheelchair-session-token': 'lead' }); assert.equal(refused.status, 409); assert.equal(registered, 0, 'a fenced thread never reaches the helper');
    delete service.sessions['wc-t-lead'];
    // A helper that cannot be reached is pending, never treated as expiry.
    helperState[g] = 'waiting'; await service.sudo.change(entries => { entries[g] = entry({ thread_id: 't' }); });
    await close(helper); const down = await api('/v1/archive-confirmed', request); assert.equal(down.status, 202);
    assert.deepEqual(down.body.pending.map(p => [p.code, p.location]), [['sudo_helper_unreachable', g]]); assert.equal(service.sudo.entries[g].result.state, 'waiting');
  } finally { if (service.server.listening) await close(service.server); if (helper.listening) await close(helper); }
});

test('confirmed archive links old sudo requests through the hub index and the unsent card spool, keeps custody while a known one is unconfirmed, and never guesses', async () => {
  const root = await makeTemp('sudo-spool-');
  const socket = path.join(root, 'intake.sock'); const stateDir = path.join(root, 'state'); const secretFile = path.join(root, 'secret');
  await fs.writeFile(secretFile, 'secret');
  const [spooled, refused, foreign, hubOnly, stranger] = ['1', '2', '3', '4', '5'].map(x => x.repeat(32));
  const helperState = { [spooled]: 'waiting', [refused]: 'waiting', [foreign]: 'waiting', [hubOnly]: 'waiting', [stranger]: 'waiting' }; const cancelled = []; let refusing = true;
  const helper = http.createServer((req, res) => { req.resume(); req.on('end', () => {
    const match = /^\/requests\/([0-9a-f]{32})(\/cancel)?$/.exec(req.url); res.setHeader('content-type', 'application/json');
    if (match?.[2]) {
      cancelled.push(match[1]);
      if (match[1] === refused && refusing) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'unknown request' })); }
      if (helperState[match[1]] === 'waiting') helperState[match[1]] = 'declined';
    }
    res.end(JSON.stringify({ state: helperState[match?.[1]] || 'expired' }));
  }); });
  await listen(helper, socket);
  const probe = http.createServer(); await listen(probe, 0, '127.0.0.1'); const port = probe.address().port; await close(probe);
  const service = new MachineService({ stateDir, host: '127.0.0.1', port, secretFile, sudoIntake: socket, win: noWsl });
  service.tmux = () => ({ ok: true, stdout: '', stderr: '' }); service.log = () => {};
  await service.listen(); service.archiveConfirmed.drainWaitMs = 20;
  const api = async payload => { const response = await fetch(`http://127.0.0.1:${service.server.address().port}/v1/archive-confirmed`, { method: 'POST', headers: { 'content-type': 'application/json', ...hubHeader }, body: JSON.stringify(payload) }); return { status: response.status, body: await response.json() }; };
  const entry = (extra = {}) => ({ accepted: true, result: { state: 'waiting' }, acknowledged: null, ...extra });
  const card = (request_id, thread_id, name) => fs.writeFile(path.join(stateDir, 'spool', 'cards', `${name}.json`), JSON.stringify({ kind: 'sudo', request_id, thread_id, session: `wc-${thread_id}-lead`, delivery_id: `card-${name}` }));
  try {
    await fs.mkdir(path.join(stateDir, 'spool', 'cards'), { recursive: true });
    // Pre-upgrade entries: none carries a thread. One is linked by its unsent card, one by a card whose
    // request the helper no longer knows, one is named by the hub but its card says another thread, one is
    // named only by the hub for a session of this thread, and one is named by nothing at all.
    await service.sudo.change(entries => { Object.assign(entries, { [spooled]: entry(), [refused]: entry(), [foreign]: entry(), [hubOnly]: entry(), [stranger]: entry() }); });
    await card(spooled, 't', 'a'); await card(refused, 't', 'b'); await card(foreign, 'other', 'c');
    const uploads = path.join(stateDir, 'uploads', 't'); await fs.mkdir(uploads, { recursive: true }); await fs.writeFile(path.join(uploads, '1-a.txt'), 'a');
    const stop = { thread_id: 't', operation_id: 'op', incarnation: 'inc', step: 'stop', sudo_requests: [{ request_id: foreign, session: 'wc-t-lead' }, { request_id: hubOnly, session: 'wc-t-lead' }] };
    const first = await api(stop); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(cancelled.sort(), [spooled, refused, hubOnly].sort(), 'only requests this machine or the hub can tie to the thread are cancelled');
    assert.equal(service.sudo.entries[spooled].thread_id, 't'); assert.equal(service.sudo.entries[hubOnly].thread_id, 't'); assert.equal(service.sudo.entries[stranger].thread_id, undefined); assert.equal(service.sudo.entries[foreign].thread_id, undefined);
    const codes = Object.fromEntries(first.body.attention.map(item => [item.location, item.code]));
    assert.deepEqual(codes, { [refused]: 'sudo_request_unknown', [foreign]: 'sudo_request_occupied' }, JSON.stringify(first.body));
    assert.equal(first.body.stopped, true, 'local stops are proven; custody is what stays');
    // Released, but the unconfirmed known requests keep the thread's data in custody.
    const held = await api({ ...stop, step: 'preserve', keep: ['1-a.txt'] }); assert.equal(held.status, 202, JSON.stringify(held.body)); assert.equal(held.body.complete, false);
    assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a', 'nothing is removed while a known helper request is unconfirmed');
    assert.deepEqual([...service.archiveConfirmed.record('t').holds].sort(), [refused, foreign].sort());
    // The helper answers later: the request is closed, the one the card links to another thread stays.
    refusing = false; await api(stop); const settled = await api({ ...stop, step: 'preserve' });
    assert.deepEqual(service.archiveConfirmed.record('t').holds, [foreign]); assert.equal(settled.body.complete, false);
    assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a');
    assert.equal(cancelled.includes(foreign), false); assert.equal(cancelled.includes(stranger), false);
  } finally { if (service.server.listening) await close(service.server); if (helper.listening) await close(helper); }
});

test('archive releases custody for previously recorded sudo requests once hub reports them settled', async () => {
  const dir = await makeTemp('sudo-settled-'); const stateDir = path.join(dir, 'state');
  const secretFile = path.join(dir, 'secret'); await fs.writeFile(secretFile, 'secret');
  const settledId = '0123456789abcdef0123456789abcdef';
  const activeMissing = 'fedcba9876543210fedcba9876543210';
  const probe = http.createServer(); await listen(probe, 0, '127.0.0.1'); const port = probe.address().port; await close(probe);
  const service = new MachineService({ stateDir, host: '127.0.0.1', port, secretFile, win: noWsl });
  service.tmux = () => ({ ok: true, stdout: '', stderr: '' }); service.log = () => {};
  await service.listen(); service.archiveConfirmed.drainWaitMs = 20;
  const api = async payload => { const response = await fetch(`http://127.0.0.1:${service.server.address().port}/v1/archive-confirmed`, { method: 'POST', headers: { 'content-type': 'application/json', ...hubHeader }, body: JSON.stringify(payload) }); return { status: response.status, body: await response.json() }; };
  try {
    // First attempt recorded settledId before the hub filtered settled cards, causing a custody hold.
    const held = await api({ thread_id: 't', operation_id: 'op', incarnation: 'inc', step: 'stop', sudo_requests: [{ request_id: settledId }, { request_id: activeMissing }] });
    assert.equal(held.status, 202, JSON.stringify(held.body));
    assert.deepEqual(held.body.attention.map(i => i.location).sort(), [settledId, activeMissing].sort());
    // Retry reports settledId in settled_sudo_requests: settledId clears, activeMissing stays held.
    const retried = await api({ thread_id: 't', operation_id: 'op', incarnation: 'inc', step: 'stop', sudo_requests: [{ request_id: activeMissing }], settled_sudo_requests: [settledId] });
    assert.equal(retried.status, 202, JSON.stringify(retried.body));
    assert.deepEqual(retried.body.attention.map(i => i.location), [activeMissing]);
    assert.equal(service.archiveConfirmed.record('t').manifest.sudo[settledId], 'settled');
  } finally { if (service.server.listening) await close(service.server); }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture() {
  const root = await makeTemp('message-start-route-');
  const state = path.join(root, 'state'), secret = path.join(root, 'secret');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const transcript = path.join(root, 'transcript.jsonl');
  await fs.writeFile(transcript, JSON.stringify({ type: 'prior' }) + '\n');
  const service = new MachineService({ stateDir: state, host: '127.0.0.1', port: 0, pasteSettleMs: 0, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  const session = { name: 'wc-t-worker', role: 'worker', cli: 'claude', account: 'default-claude', thread_id: 't', token: 'token', status: 'ready', pane_generation: 1, session_instance: 'instance-1', worktree: root, source_transcript: transcript, cli_session_id: 'session', created_at: new Date().toISOString() };
  let pane = 'auto mode on\n❯ \n';
  const calls = [];
  service.liveTmux = () => new Set([session.name]);
  service.pane = () => pane;
  service.tmux = (args, opts) => { calls.push({ args, input: opts?.input }); if (args[0] === 'paste-buffer') pane = 'auto mode on\n❯ hello\n'; return { ok: true, status: 0, stdout: '', stderr: '' }; };
  await service.listen();
  service.sessions[session.name] = session;
  const base = `http://127.0.0.1:${service.server.address().port}`;
  async function api(method, route, body, auth = true) {
    const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...(auth ? { 'x-wheelchair-machine-secret': 'correct-secret' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  return { service, session, transcript, calls, api, close: async () => { service.server.closeAllConnections?.(); await new Promise(resolve => service.server.close(resolve)); } };
}
const prefix = '/v1/sessions/wc-t-worker/message-start/v1';
const input = { version: 1, session_instance: 'instance-1', chain_id: 'attempt-1', attempt_id: 'attempt-1', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
const status = scan => `${prefix}/status?version=1&session_instance=instance-1&chain_id=attempt-1&attempt_id=attempt-1${scan ? '&scan=1' : ''}`;
const enters = h => h.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;

test('authenticated watch opens matching evidence, survives transport receipts and retires idempotently', async () => {
  const h = await fixture();
  let hub;
  try {
    assert.equal((await h.api('GET', `${prefix}/capability`, undefined, false)).status, 401);
    assert.deepEqual((await h.api('GET', `${prefix}/capability`)).body, { version: 1, supported: true, session_instance: 'instance-1', pane_generation: 1 });
    const submitted = await h.api('POST', `${prefix}/submit`, input);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.state, 'watching');
    assert.equal(enters(h), 1);
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    assert.equal(enters(h), 1);
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    await fs.appendFile(h.transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'turn', message: { role: 'user', content: 'hello' } }) + '\n');
    const opened = await h.api('GET', status(true));
    assert.equal(opened.body.state, 'started');
    assert.equal(opened.body.verdicts.length, 1);
    const delivery = opened.body.verdicts[0].delivery_id;
    hub = http.createServer((req, res) => { req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, duplicate: true })); });
    await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
    h.service.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await h.service.drainSpool('events');
    const retained = await h.api('GET', status(false));
    assert.equal(retained.body.state, 'started');
    assert.equal(retained.body.verdicts[0].delivery_id, delivery);
    const ack = { version: 1, session_instance: 'instance-1', chain_id: 'attempt-1' };
    assert.equal((await h.api('POST', `${prefix}/ack`, ack)).body.acknowledged, true);
    assert.equal((await h.api('POST', `${prefix}/ack`, ack)).body.acknowledged, true);
    assert.equal((await h.api('GET', status(false))).body.state, 'retired');
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    assert.equal(enters(h), 1);
  } finally { if (hub) await new Promise(resolve => hub.close(resolve)); await h.close(); }
});

test('stopped instance lookup is read-only and a successor generation receives no keys', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    await h.service.messageStartController().stop('instance-1');
    delete h.service.sessions[h.session.name];
    const before = await fs.readFile(h.service.messageStartFile('instance-1'), 'utf8');
    assert.equal((await h.api('GET', status(false))).body.state, 'stopped');
    assert.equal(await fs.readFile(h.service.messageStartFile('instance-1'), 'utf8'), before);
    h.service.sessions[h.session.name] = { ...h.session, session_instance: 'instance-2', pane_generation: 2 };
    assert.equal((await h.api('POST', `${prefix}/submit`, { ...input, chain_id: 'attempt-2', attempt_id: 'attempt-2' })).status, 409);
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { MachineService } = require('../service.js');
const { makeTemp } = require('../../test-support/run-dir.js');

test('board relay authenticates, fences special agents, and relays once', async () => {
  const stateDir = await makeTemp('board-relay-');
  const service = new MachineService({ stateDir });
  let status = 200; const calls = [];
  const hub = http.createServer(async (req, res) => { let text = ''; for await (const c of req) text += c; calls.push({ path: req.url, secret: req.headers['x-wheelchair-machine-secret'], body: JSON.parse(text) }); res.statusCode = status; res.end(JSON.stringify({ answer: status })); });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  service.config = { hub_url: `http://127.0.0.1:${hub.address().port}` }; service.secret = async () => 'secret';
  service.sessions = { a: { name: 'wc-lead', token: 'good' }, b: { name: 'wc-project', token: 'project', project_lead: true }, c: { name: 'wc-assistant', token: 'assistant', assistant: true } };
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async token => { const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/agent/board`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-wheelchair-session-token': token } : {}) }, body: JSON.stringify({ action: 'groups', calling_session: 'spoof' }) }); return { status: response.status, body: await response.json() }; };
  try {
    for (const token of [null, 'invalid']) assert.equal((await post(token)).status, 401);
    for (const token of ['project', 'assistant']) assert.equal((await post(token)).status, 403);
    for (const code of [200, 201, 400, 403, 404, 502, 503, 504]) { status = code; const r = await post('good'); assert.equal(r.status, code >= 502 ? 503 : code); assert.deepEqual(r.body, code >= 502 ? { error: 'hub unavailable' } : { answer: code }); }
    assert.equal(calls.length, 8); assert.deepEqual(calls[0], { path: '/api/machine/board', secret: 'secret', body: { action: 'groups', calling_session: 'wc-lead' } });
    service.config.hub_url = ''; assert.deepEqual(await post('good'), { status: 503, body: { error: 'hub unavailable' } });
    service.config.hub_url = 'http://127.0.0.1:1'; assert.deepEqual(await post('good'), { status: 503, body: { error: 'hub unavailable' } });
  } finally { await new Promise(resolve => server.close(resolve)); await new Promise(resolve => hub.close(resolve)); }
});

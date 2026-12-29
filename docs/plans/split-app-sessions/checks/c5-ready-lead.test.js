'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { setup, close, api, thread, waitForHubEffect } = require('../../../../viewer/test/helpers/app.js');
const { startServer } = require('../../../../viewer/test/helpers/server.js');
const { Hub } = require('../../../../viewer/app/hub.js');
const { handle } = require('../../../../viewer/app/routes.js');

test('retry readiness accepts only the original launch and sends the waiting message', { timeout: 40000 }, async t => {
  const ctx = await setup({ machine: { identityRoles: ['lead'] } });
  // Simulate a launch still starting; later roster replies are the machine's ready observation.
  const proxy = http.createServer((req, res) => {
    const up = http.request({ hostname: '127.0.0.1', port: ctx.machine.port, path: req.url, method: req.method, headers: req.headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        let body = Buffer.concat(chunks);
        if (req.method === 'POST' && req.url === '/v1/sessions' && response.statusCode === 201) {
          body = Buffer.from(JSON.stringify({ ...JSON.parse(body), status: 'starting' }));
        }
        res.writeHead(response.statusCode, { 'content-type': 'application/json' });
        res.end(body);
      });
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  let hub, routeServer;
  t.after(async () => {
    if (routeServer) { routeServer.closeAllConnections(); await new Promise(resolve => routeServer.close(resolve)); }
    if (hub) await hub.close();
    proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve));
    await close(ctx);
  });
  await ctx.server.stop();
  await fsp.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
  ctx.server = await startServer({ stateDir: ctx.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: ctx.models, WHEELCHAIR_MODELS_CACHE: ctx.modelsCache } });
  const made = await thread(ctx, { cli: 'claude' });
  const lead = made.sessions[0];
  assert.equal(lead.status, 'starting');
  const launch = JSON.parse(await fsp.readFile(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8')).sessions[0];
  assert.equal(launch.first_message, false);
  assert.equal(launch.turn_ended, undefined);
  const fake = ctx.machine.sessions.get(lead.name);
  assert.equal((await api(ctx, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'waiting message' } })).status, 202);
  assert.equal(fake.submits, undefined);
  await ctx.server.stop();
  hub = new Hub({ stateDir: ctx.state, queueRetryInterval: 600000 });
  await hub.init();
  clearInterval(hub.pollTimer);
  // The actual roster has these launch and readiness fields: machine/lib/service/status.js:20-28.
  const originalInstance = fake.session_instance;
  const originalPane = fake.pane_generation;
  const created = Date.parse((await hub.thread(made.id)).sessions[0].created_at);
  await waitForHubEffect(() => Date.now() - created >= 21000, 'startup grace', 25000);
  let release, locked;
  const holding = new Promise(resolve => { release = resolve; });
  const acquired = new Promise(resolve => { locked = resolve; });
  const lock = hub.withThread(made.id, async () => { locked(); await holding; });
  await acquired;
  try { await hub.pollDead(); } finally { release(); await lock; }
  routeServer = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    Promise.resolve(handle(hub, req, res, url)).catch(error => { res.writeHead(error.status || 500); res.end(JSON.stringify({ error: error.message })); });
  });
  await new Promise(resolve => routeServer.listen(0, '127.0.0.1', resolve));
  const chat = await fetch(`http://127.0.0.1:${routeServer.address().port}/wheelchair/api/threads/${made.id}/chat`);
  assert.equal(chat.status, 200);
  const delivery = (await chat.json()).thread.sessions.find(item => item.name === lead.name).delivery;
  assert.ok(delivery?.retry_token);
  const retry = async () => {
    const response = await fetch(`http://127.0.0.1:${routeServer.address().port}/wheelchair/api/threads/${made.id}/retry-delivery`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ retry_token: delivery.retry_token }),
    });
    assert.equal(response.status, 200, await response.text());
  };
  fake.session_instance = 'different-launch';
  fake.pane_generation = originalPane + 1;
  await retry();
  assert.equal((await hub.thread(made.id)).sessions[0].ready, false);
  assert.equal(fake.submits, undefined);
  fake.session_instance = originalInstance;
  fake.pane_generation = originalPane;
  let savedReady;
  const submissions = [];
  submissions.push = function (...values) {
    savedReady = JSON.parse(fs.readFileSync(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8')).sessions[0].ready;
    return Array.prototype.push.apply(this, values);
  };
  fake.submits = submissions;
  await retry();
  await waitForHubEffect(() => submissions.length === 1, 'waiting message');
  assert.equal(savedReady, true);
  assert.deepEqual(Array.from(submissions), ['waiting message']);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(submissions.length, 1);
});

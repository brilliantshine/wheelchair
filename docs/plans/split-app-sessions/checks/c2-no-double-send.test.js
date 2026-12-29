'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setup, close, api, event, thread, waitForHubEffect } = require('../../../../viewer/test/helpers/app.js');
const { startServer } = require('../../../../viewer/test/helpers/server.js');

test('restart reconciles an accepted send whose answer was held', async t => {
  const ctx = await setup({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '50' } });
  let heldResponse;
  let restarting = false;
  let receiptLookups = 0;
  const proxy = http.createServer((req, res) => {
    if (restarting && req.method === 'GET' && req.url.includes('/lead-input/') && req.url.includes('/receipts/')) receiptLookups++;
    const upstream = http.request({ hostname: '127.0.0.1', port: ctx.machine.port, path: req.url, method: req.method, headers: req.headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        if (!restarting && heldResponse && req.url.includes('/lead-input/') && req.url.includes('/receipts/')) return;
        if (req.url.endsWith('/submit') && req.url.includes('/lead-input/') && !heldResponse) {
          heldResponse = res;
          return;
        }
        res.writeHead(response.statusCode, response.headers);
        res.end(Buffer.concat(chunks));
      });
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => { heldResponse?.destroy(); proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); await close(ctx); });
  const created = await thread(ctx, { cli: 'claude' });
  const lead = created.sessions[0];
  const fake = ctx.machine.sessions.get(lead.name);
  assert.equal((await api(ctx, `/threads/${created.id}/messages`, { method: 'POST', body: { text: 'original' } })).status, 202);
  await waitForHubEffect(() => fake.submits?.length === 1, 'original turn');
  for (const text of ['first', 'second']) {
    assert.equal((await api(ctx, `/threads/${created.id}/messages`, { method: 'POST', body: { text } })).status, 202);
  }
  // Machine status: machine/lib/lead-input.js:653-662; completion: machine/lib/service/hooks.js:349-354.
  const input = { status: { protocol: 1, enrolled: true, enrollment_id: 'fixture', session_instance: 'fixture-pane', pane_generation: 1, account: lead.account, turn_id: null, idle_boundary: 'idle-0' }, receipts: new Map() };
  ctx.machine.leadInputs.set(lead.name, input);
  await ctx.server.stop();
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
  const reopen = () => startServer({ stateDir: ctx.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: ctx.models, WHEELCHAIR_MODELS_CACHE: ctx.modelsCache, WHEELCHAIR_QUEUE_RETRY_MS: '50' } });
  ctx.server = await reopen();
  assert.equal((await event(ctx, created.id, lead.name, 'turn-ended', { delivery_id: 'c2-original-end' })).status, 202);
  await waitForHubEffect(() => heldResponse && input.receipts.size === 1, 'accepted first send with held answer');
  assert.deepEqual(fake.submits, ['original', 'first']);
  const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${created.id}.json`), 'utf8'));
  const reserved = saved.sessions.find(item => item.name === lead.name).queue[0];
  assert.ok(reserved._lead_input);
  assert.ok(reserved.submit_id);
  await ctx.server.stop();
  restarting = true;
  ctx.server = await reopen();
  assert.equal((await api(ctx, `/threads/${created.id}/chat`)).status, 200);
  await waitForHubEffect(async () => {
    const data = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${created.id}.json`), 'utf8'));
    return receiptLookups > 0 && data.sent?.some(item => item.submit_id === reserved.submit_id)
      && !data.sessions.find(item => item.name === lead.name).queue.some(item => item.text === 'first');
  }, 'first receipt reconciliation');
  assert.deepEqual(fake.submits, ['original', 'first']);
  const turn = input.status.turn_id;
  input.status.turn_id = null;
  input.status.idle_boundary = 'idle-1';
  assert.equal((await event(ctx, created.id, lead.name, 'turn-ended', { receipt_turn_id: turn, delivery_id: 'c2-end' })).status, 202);
  await waitForHubEffect(() => fake.submits.length === 3, 'second send');
  assert.deepEqual(fake.submits, ['original', 'first', 'second']);
});

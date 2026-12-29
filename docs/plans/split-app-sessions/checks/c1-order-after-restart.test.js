'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, close, api, event, thread, waitForHubEffect } = require('../../../../viewer/test/helpers/app.js');
const { startServer } = require('../../../../viewer/test/helpers/server.js');

test('queued messages leave one at a time after a hub restart', async t => {
  const ctx = await setup();
  t.after(() => close(ctx));
  const created = await thread(ctx, { cli: 'claude' });
  const lead = created.sessions[0].name;
  const fake = ctx.machine.sessions.get(lead);
  assert.ok(fake);
  let busy = false;
  const busySubmissions = [];
  const submitted = [];
  submitted.push = function (...values) {
    if (busy) busySubmissions.push(...values);
    busy = true;
    return Array.prototype.push.apply(this, values);
  };
  fake.submits = submitted;
  // The original submission makes the hub record the lead's active turn.
  const original = await api(ctx, `/threads/${created.id}/messages`, { method: 'POST', body: { text: 'original' } });
  assert.equal(original.status, 202);
  await waitForHubEffect(() => (fake.submits || []).length === 1, 'original submission');
  for (const text of ['one', 'two', 'three']) {
    const response = await api(ctx, `/threads/${created.id}/messages`, { method: 'POST', body: { text } });
    assert.equal(response.status, 202, JSON.stringify(response.body));
  }
  assert.deepEqual(Array.from(fake.submits), ['original']);
  await ctx.server.stop();
  ctx.server = await startServer({ stateDir: ctx.state, env: {
    WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: ctx.models,
    WHEELCHAIR_MODELS_CACHE: ctx.modelsCache,
  } });
  for (let i = 0; i < 3; i++) {
    busy = false;
    const response = await event(ctx, created.id, lead, 'turn-ended', { delivery_id: `c1-end-${i}` });
    assert.equal(response.status, 202, JSON.stringify(response.body));
    await waitForHubEffect(() => (fake.submits || []).length >= i + 2, `message ${i + 1}`);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(Array.from(fake.submits), ['original', ...['one', 'two', 'three'].slice(0, i + 1)]);
    assert.deepEqual(busySubmissions, []);
  }
});

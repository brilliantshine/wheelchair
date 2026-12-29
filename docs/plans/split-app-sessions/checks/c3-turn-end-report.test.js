'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup, close, api, card, event, machinePost, thread, waitForHubEffect } = require('../../../../viewer/test/helpers/app.js');

test('turn end is saved before its report and queued message are sent, including replay', async t => {
  const ctx = await setup();
  t.after(() => close(ctx));
  const created = await thread(ctx, { cli: 'claude' });
  const lead = created.sessions[0].name;
  const started = await machinePost(ctx, '/machine/session', { calling_session: lead, action: 'start', role: 'reviewer', cli: 'claude', attempt_id: 'c3-review' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const helper = started.body.session.name;
  assert.equal((await event(ctx, created.id, lead, 'turn-ended', { delivery_id: 'c3-lead-ready' })).status, 202);
  assert.equal((await card(ctx, created.id, lead, { kind: 'message', to: helper, text: 'queued for helper' })).status, 202);
  const observations = [];
  for (const name of [lead, helper]) {
    const fake = ctx.machine.sessions.get(name);
    const submissions = [];
    submissions.push = function (...values) {
      const saved = JSON.parse(fs.readFileSync(path.join(ctx.state, 'threads', `${created.id}.json`), 'utf8'));
      observations.push({ name, values, delivered: saved.delivered_ids.includes('c3-end') });
      return Array.prototype.push.apply(this, values);
    };
    fake.submits = submissions;
  }
  // The machine forwards the hook fields in machine/lib/service/hooks.js:349-354;
  // native report text is emitted as last-assistant-message in machine/lib/native/lead.js:96.
  const payload = { delivery_id: 'c3-end', 'last-assistant-message': 'C3 report' };
  assert.equal((await event(ctx, created.id, helper, 'turn-ended', payload)).status, 202);
  await waitForHubEffect(() => observations.length >= 2, 'report and queued message');
  assert.deepEqual(observations.map(row => row.name), [lead, helper]);
  assert.ok(observations.every(row => row.delivered));
  assert.match(observations[0].values[0], /C3 report/);
  assert.match(observations[1].values[0], /queued for helper/);
  assert.equal((await event(ctx, created.id, helper, 'turn-ended', payload)).status, 200);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(observations.length, 2);
  assert.equal((await api(ctx, `/threads/${created.id}/chat`)).status, 200);
});

'use strict';

const { makeTemp } = require('../../test-support/run-dir');

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { validate } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const { api, card, close, event, thread, waitForHubEffect } = require('./helpers/app.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');
const { startServer } = require('./helpers/server.js');

// --- Background planning assignments (responsive-lead-planning S1-S3) -----------------

const { withPlanning, INPUT } = require('./helpers/app-planning.js');
const { sessionRequest: cliSession } = require('../app/wc.js');
const APPROVAL = { kind: 'approval', objections: [], ready: { ok: true, missing: [] } };

test('planning CLI sends the purpose, input commit and result actions', () => {
  const brief = path.join(__dirname, 'helpers', 'app.js');
  const start = cliSession('start', ['--role', 'sub-lead', '--purpose', 'planning', '--input-commit', INPUT, '--brief-file', brief, '--attempt', 'a1', '--title', 'Draft']);
  assert.equal(start.body.purpose, 'planning');
  assert.equal(start.body.input_commit, INPUT);
  assert.deepEqual(cliSession('planning-result', ['r1']).body, { action: 'planning-result', id: 'r1' });
  assert.deepEqual(cliSession('planning-close', ['r1', '--as', 'adopted']).body, { action: 'planning-close', id: 'r1', as: 'adopted' });
  assert.deepEqual(cliSession('planning-supersede', ['sub-1']).body, { action: 'planning-supersede', id: 'sub-1' });
  assert.throws(() => cliSession('planning-supersede', []), /planning-supersede <name>/);
});

test('the card CLI bounds a planning result', () => {
  const base = { task: 'planning', outcome: 'done', summary: 'Ready.', report: 'Text.' };
  assert.equal(validate('result', base, 'sub-lead').ok, true);
  assert.equal(validate('result', { ...base, report: 'é'.repeat(12 * 1024) }, 'sub-lead').ok, true);
  for (const bad of [{ report: `é${'é'.repeat(12 * 1024)}` }, { report: undefined }, { summary: 'two\nlines' }, { summary: 'x'.repeat(301) }, { commit: INPUT }]) {
    assert.equal(validate('result', { ...base, ...bad }, 'sub-lead').ok, false, JSON.stringify(Object.keys(bad)));
  }
  assert.equal(validate('result', { task: 'planning', outcome: 'blocked', summary: 'No input.' }, 'sub-lead').ok, true);
});

test('planning admission refuses unsupported machines and plans past review before launching', async () => {
  await withPlanning(async (f) => {
    const launches = () => f.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.purpose === 'planning').length;
    f.machine.supported = false;
    const unsupported = await f.start('plan-old');
    assert.equal(unsupported.status, 409);
    assert.match(JSON.stringify(unsupported.body), /cannot run planning/);
    f.machine.supported = true;
    for (const status of ['approved', 'implementing']) {
      await f.status(status);
      assert.equal((await f.start(`plan-${status}`)).status, 409, status);
    }
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-bad', { input_commit: 'abc' })).status, 400);
    assert.equal((await f.start('plan-role', { role: 'worker' })).status, 403);
    assert.equal(launches(), 0);
    assert.equal((await f.read()).sessions.length, 1);
    await f.drafter('plan-review');
    assert.equal(launches(), 1);
    const body = f.machine.calls.find((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.purpose === 'planning').body;
    assert.equal(body.input_commit, INPUT);
    assert.equal(Object.hasOwn(body, 'worktree'), false);
  });
});

test('a planning sub-lead cannot act as a build and holds the slot until stopped', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    for (const value of [
      { kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false },
      { kind: 'message', to: f.lead, text: 'A question.', asks: true },
      { kind: 'lesson', action: 'add', for: 'sub-lead', text: 'Check first.', why: 'A check failed twice.' },
      { kind: 'result', task: 'build', outcome: 'done', summary: 'Built.', commit: INPUT },
    ]) assert.equal((await f.post(name, value)).status, 422, value.kind);
    for (const action of [{ action: 'start', role: 'worker', attempt_id: 'w1' }, { action: 'stop', name }]) {
      assert.equal((await f.request(action, name)).status, 403, action.action);
    }
    assert.equal((await f.result(name)).status, 202);
    // A saved result alone does not release the slot.
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' })).status, 409);
    assert.equal((await f.post(f.lead, APPROVAL)).status, 422);
    // Reusing the planning attempt for a build is not a duplicate of it.
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'plan-1' })).status, 409);
    assert.equal((await f.request({ action: 'stop', name })).status, 200);
    // A retired drafter frees the slot, but only the press accepts a build.
    const early = await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' });
    assert.equal(early.status, 409, 'before any approval');
    assert.match(JSON.stringify(early.body), /Start building/);
    await f.status('approved');
    const approval = await f.post(f.lead, APPROVAL);
    assert.equal(approval.status, 202);
    assert.equal((await f.start('plan-2')).status, 409, 'an open approval keeps the slot for the build');
    assert.equal((await f.record(name)).planning.closed.as, 'superseded');
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' })).status, 409, 'an unanswered approval');
    assert.equal((await f.read()).sessions.filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning').length, 0);
    await f.press(approval.body.id);
    const build = await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' });
    assert.equal(build.status, 200, JSON.stringify(build.body));
    assert.equal(build.body.session.purpose, undefined);
    assert.equal((await f.post(build.body.session.name, { kind: 'result', task: 'planning', outcome: 'done', summary: 'x', report: 'x' })).status, 422);
  });
});

test('C1: the lead answers a question while planning is still being provisioned', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const started = await f.start('plan-held');
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.session.status, 'starting');
    const name = started.body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    assert.equal(f.context.machine.sessions.has(name), false, 'no pane yet');
    assert.equal((await f.say('What are you drafting?')).status, 202);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('What are you drafting?')), 'question delivery');
    assert.equal((await f.end(f.lead)).status, 202);
    assert.equal((await f.read()).sessions[0].turn_ended, true, 'the reply turn finished');
    assert.equal(f.machine.held.length, 1, 'provisioning is still held');
    // The omitted in-flight session neither dies nor frees the slot.
    await f.sweep();
    assert.equal((await f.record(name)).live, true);
    assert.equal((await f.start('plan-other')).status, 409);
    const replay = await f.start('plan-held');
    assert.equal(replay.body.duplicate, true);
    assert.equal(replay.body.session.name, name);
    f.machine.release();
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
  });
});

test('C2: a hub restart during provisioning keeps one attempt until its exact retirement', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-restart')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    assert.equal(f.context.machine.sessions.has(name), false, 'the start is not registered');
    const first = (await f.record(name)).unanswered_start.body;
    await f.restartHub();
    await f.until(() => f.machine.held.length === 2, 'the retried start');
    const sent = f.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === name);
    assert.equal(sent.length, 2);
    assert.deepEqual([sent[1].body.name, sent[1].body.token, sent[1].body.attempt_id], [first.name, first.token, first.attempt_id]);
    assert.equal((await f.start('plan-restart')).body.session.name, name);
    f.machine.retirePending = true;
    const superseded = await f.request({ action: 'planning-supersede', id: name });
    assert.equal(superseded.status, 200, JSON.stringify(superseded.body));
    assert.deepEqual([superseded.body.pending, superseded.body.state], [true, 'superseded']);
    assert.equal((await f.start('plan-replacement')).status, 409, 'a pending retirement holds the slot');
    f.machine.release();
    // The start has ended; the machine still answers 202 for the retirement.
    const exact = `/v1/sessions/${name}?thread_id=${f.id}&attempt_id=plan-restart`;
    const asked = f.machine.retirements().length;
    await f.until(() => f.machine.retirements().length >= asked + 2, 'repeated retirement');
    assert.equal((await f.record(name)).live, true);
    assert.equal((await f.start('plan-replacement')).status, 409);
    f.machine.retirePending = false;
    await f.until(async () => !(await f.record(name)).live, 'retirement');
    assert.deepEqual([...new Set(f.machine.retirements().map((call) => call.path))], [exact]);
    assert.equal(f.machine.calls.some((call) => call.path === '/v1/handoff' && call.body.action === 'kill'), false);
    const next = await f.start('plan-replacement');
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.notEqual(next.body.session.name, name);
    await f.until(async () => (await f.record(next.body.session.name)).planning.launch === 'launched', 'launch');
    assert.equal((await f.start('plan-third')).status, 409, 'one replacement');
    assert.equal([...f.context.machine.sessions.keys()].filter((key) => key.includes('sub-lead')).length, 1);
  });
});

test('only an explicit retirement frees the slot of a sent planning attempt', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter('plan-exact');
    for (const [status, body] of [[404, { error: 'unknown managed session' }], [409, { error: 'session identity mismatch' }], [200, { ok: true }], [202, { pending: true, state: 'unknown' }]]) {
      f.machine.retireReply = { status, body };
      const stopped = await f.request({ action: 'stop', name });
      assert.deepEqual(stopped.body, { pending: true }, `${status} ${JSON.stringify(body)}`);
      assert.equal((await f.record(name)).live, true);
      assert.equal((await f.start('plan-next')).status, 409);
    }
    f.machine.retireReply = null;
    await f.until(async () => !(await f.record(name)).live, 'the retried retirement');
    assert.equal((await f.record(name)).status, 'stopped');
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('a vanished drafter pane is retired before the slot frees and the lead is told', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter('plan-dead');
    f.machine.retirePending = true;
    f.context.machine.sessions.get(name).running = false;
    await f.sweep();
    await f.until(() => f.machine.retirements().length >= 1, 'retirement request');
    assert.equal((await f.record(name)).live, true);
    const exitText = `your session ${name} ended`;
    assert.equal(f.submits(f.lead).some(text => text.includes(exitText)), false);
    assert.equal((await f.start('plan-next')).status, 409);
    f.machine.retirePending = false;
    await f.sweep();
    await f.until(async () => !(await f.record(name)).live, 'retirement');
    assert.equal((await f.record(name)).status, 'ended');
    assert.equal(f.machine.retirements().at(-1).path, `/v1/sessions/${name}?thread_id=${f.id}&attempt_id=plan-dead`);
    await f.until(() => f.submits(f.lead).some(text => text.startsWith('[wc:from app]') && text.includes(exitText)), 'the private lead notice');
    const chat = await api(f.context, `/threads/${f.id}/chat`);
    assert.equal(chat.status, 200);
    assert.equal(JSON.stringify(chat.body).includes(exitText), false);
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('superseding invalidates a saved result, while a normal stop keeps it', async () => {
  await withPlanning(async (f) => {
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    const kept = await f.drafter('plan-kept');
    const keptId = (await f.result(kept, { report: 'KEPT' })).body.id;
    // One result per assignment: a replay is acknowledged, a different one is refused.
    assert.equal((await f.result(kept, { report: 'KEPT' })).body.duplicate, true);
    assert.equal((await f.result(kept, { report: 'DIFFERENT' })).status, 422);
    assert.equal((await f.request({ action: 'stop', name: kept })).status, 200);
    const read = await f.request({ action: 'planning-result', id: keptId });
    assert.deepEqual([read.body.report, read.body.current], ['KEPT', true]);
    const stale = await f.drafter('plan-stale');
    const staleId = (await f.result(stale)).body.id;
    assert.equal((await f.request({ action: 'planning-supersede', id: stale }, stale)).status, 403);
    const superseded = await f.request({ action: 'planning-supersede', id: stale });
    assert.deepEqual([superseded.body.state, superseded.body.live, superseded.body.pending], ['superseded', false, undefined], JSON.stringify(superseded.body));
    assert.equal(f.machine.retirements().at(-1).path, `/v1/sessions/${stale}?thread_id=${f.id}&attempt_id=plan-stale`);
    assert.equal((await f.request({ action: 'planning-result', id: staleId })).body.current, false);
    assert.equal((await f.read()).queues[f.lead].some((entry) => entry.text.includes(staleId)), false, 'its unsent notice is withdrawn');
    assert.equal((await f.request({ action: 'planning-supersede', id: kept })).body.state, 'superseded');
    assert.equal((await f.request({ action: 'planning-result', id: keptId })).body.current, false);
  });
});

test('slow placement for a saved reservation leaves chat free and a stop wins over it', async () => {
  await withPlanning(async (f) => {
    f.machine.holdStatus = true;
    const name = (await f.start('plan-slow')).body.session.name;
    await f.until(() => f.machine.statusHeld.length >= 1, 'held preflight');
    assert.equal((await f.record(name)).planning.launch, 'reserved');
    assert.equal((await f.say('Still there?')).status, 202);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('Still there?')), 'question delivery', 3000);
    assert.ok(f.machine.statusHeld.length >= 1, 'preparation is still held');
    assert.deepEqual((await f.request({ action: 'stop', name })).body, { ok: true });
    f.machine.releaseStatus();
    const next = await f.drafter('plan-after-slow');
    assert.equal(f.machine.calls.some((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === name), false, 'the stale preparation is dropped');
    assert.equal((await f.record(name)).live, false);
    assert.notEqual(next, name);
  });
});

test('a first planning start on a remote machine discovers the plan itself', async () => {
  await withPlanning(async (f) => {
    f.context.machine.planReplies.discover = { slug: 'draft' };
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'planning', plan_head: 'a'.repeat(40), plan_revision: 'b'.repeat(40) };
    await f.remote();
    assert.equal((await f.read()).slug, undefined);
    const name = await f.drafter('plan-remote');
    assert.equal((await f.read()).slug, 'draft');
    const asked = f.machine.calls.find((call) => call.path === '/v1/planning-input').body;
    assert.equal(asked.plan_slug, 'draft');
    const discover = f.machine.calls.findIndex((call) => call.path === '/v1/plan-files' && call.body.action === 'discover');
    assert.ok(discover >= 0 && discover < f.machine.calls.findIndex((call) => call.path === '/v1/planning-input'));
    assert.equal((await f.record(name)).planning.plan_slug, 'draft');
  });
});

test('a planning snapshot must pin the requested commit and every member', async () => {
  await withPlanning(async (f) => {
    const other = 'd'.repeat(40);
    const refused = async (label, answer) => {
      f.machine.snapshot = () => answer;
      const started = await f.start(`plan-${label}`);
      assert.equal(started.status, 409, label);
      assert.match(JSON.stringify(started.body), /invalid planning snapshot/, label);
    };
    await refused('other-commit', { input_commit: other, input_members: {} });
    await refused('unwanted-members', { input_commit: INPUT, input_members: { one: INPUT } });
    await f.multiRepo();
    await refused('missing-member', { input_commit: INPUT, input_members: { one: INPUT } });
    await refused('wrong-member', { input_commit: INPUT, input_members: { one: INPUT, three: other } });
    await refused('extra-member', { input_commit: INPUT, input_members: { one: INPUT, two: other, three: other } });
    await refused('moved-primary', { input_commit: INPUT, input_members: { one: other, two: other } });
    assert.equal((await f.read()).sessions.length, 1);
  });
});

test('a stop during provisioning retires that attempt before freeing the slot', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-stop')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    const stopped = await f.request({ action: 'stop', name });
    assert.equal(stopped.body.pending, true, JSON.stringify(stopped.body));
    assert.equal((await f.start('plan-next')).status, 409);
    assert.equal((await f.result(name)).status, 422, 'a superseded assignment takes no result');
    f.machine.release();
    await f.until(async () => !(await f.record(name)).live, 'settlement');
    assert.equal((await f.record(name)).status, 'stopped');
    assert.equal(f.context.machine.sessions.has(name), false);
    assert.equal(f.submits(f.lead).some((text) => text.includes('did not start')), false);
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('a refused launch tells the lead once and a replay does not start again', async () => {
  await withPlanning(async (f) => {
    f.machine.refuse = 'snapshot checkout failed';
    const name = (await f.start('plan-fail')).body.session.name;
    await f.until(() => f.submits(f.lead).some((text) => text.includes('snapshot checkout failed')), 'failure notice');
    assert.equal((await f.record(name)).status, 'failed');
    const replay = await f.start('plan-fail');
    assert.equal(replay.body.session.assignment.state, 'failed');
    assert.equal(f.submits(f.lead).filter((text) => text.includes('did not start')).length, 1);
    assert.doesNotMatch(await f.public(), /snapshot checkout failed.{0,80}plan directly|planning-notice/);
    f.machine.refuse = null;
    assert.equal((await f.start('plan-fail-2')).status, 200);
  });
});

test('a result is saved privately, queued behind waiting input and noticed once', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-early')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    await f.say('first');
    await f.until(() => f.submits(f.lead).length === 1, 'first message');
    await f.say('second');
    // The result arrives before the machine acknowledges the start.
    const value = { delivery_id: 'planning-delivery-1', summary: 'SUMMARY-ZEBRA', report: 'REPORT-QUOKKA' };
    const accepted = await f.result(name, value);
    assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    assert.equal(accepted.body.id, 'planning-delivery-1');
    assert.equal((await f.result(name, value)).status, 200);
    assert.equal((await f.result(name, { ...value, delivery_id: 'planning-delivery-2' })).body.duplicate, true);
    const queued = (await f.read()).queues[f.lead];
    assert.deepEqual(queued.map((entry) => entry.source), ['user', 'result']);
    assert.doesNotMatch(queued[1].text, /SUMMARY-ZEBRA|REPORT-QUOKKA/);
    assert.doesNotMatch(await f.public(), /SUMMARY-ZEBRA|REPORT-QUOKKA|planning-notice/);
    f.machine.release();
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
    const record = await f.record(name);
    assert.equal(record.finished, true);
    assert.notEqual(record.owes_reply, true);
    await f.end(f.lead);
    await f.until(() => f.submits(f.lead).some((text) => text === 'second'), 'the waiting message');
    await f.end(f.lead);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('planning-delivery-1')), 'the notice');
    await f.end(f.lead);
    await f.end(f.lead);
    assert.equal(f.submits(f.lead).filter((text) => text.includes('planning-delivery-1')).length, 1);
    assert.doesNotMatch(await f.public(), /SUMMARY-ZEBRA|REPORT-QUOKKA|planning-notice/);
    const read = await f.request({ action: 'planning-result', id: 'planning-delivery-1' });
    assert.equal(read.body.report, 'REPORT-QUOKKA');
    assert.equal(read.body.input_commit, INPUT);
    assert.equal(read.body.attempt_id, 'plan-early');
    assert.equal(read.body.current, true);
    assert.equal((await f.request({ action: 'planning-result', id: 'planning-delivery-1' }, name)).status, 403);
  });
});

test('a correction supersedes a draft before or after its result', async () => {
  await withPlanning(async (f) => {
    const early = await f.drafter('plan-before');
    assert.equal((await f.request({ action: 'planning-close', id: early, as: 'set-aside' })).status, 409);
    await f.request({ action: 'stop', name: early });
    const late = await f.result(early);
    assert.equal(late.status, 422);
    assert.match(JSON.stringify(late.body), /cancelled/);
    const after = await f.drafter('plan-after');
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    const id = (await f.result(after)).body.id;
    const closed = await f.request({ action: 'planning-close', id, as: 'set-aside' });
    assert.equal(closed.body.state, 'set-aside', JSON.stringify(closed.body));
    assert.deepEqual((await f.read()).queues[f.lead], [], 'its unsent notice is withdrawn');
    assert.equal((await f.request({ action: 'planning-result', id })).body.current, false);
    assert.equal((await f.result(after, { report: 'A later revision.' })).status, 422);
  });
});

test('C3: a replacement lead reads a stopped drafter\'s report after inherited input, privately', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    await f.say('CORRECTION: keep the old name');
    const id = (await f.result(name, { report: 'DRAFT-PLATYPUS', summary: 'SUMMARY-ZEBRA' })).body.id;
    assert.equal((await f.request({ action: 'stop', name })).status, 200);
    // The lead's pane dies with the correction and the notice still queued.
    f.context.machine.sessions.get(f.lead).running = false;
    await f.sweep();
    assert.equal((await f.record(f.lead)).live, false);
    const restarted = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    const next = restarted.body.name;
    await f.until(() => f.submits(next).length === 1, 'restart context');
    const context = f.submits(next)[0];
    assert.match(context, /^\[wc:context restart\]/);
    assert.match(context, new RegExp(id));
    assert.doesNotMatch(context, /DRAFT-PLATYPUS|SUMMARY-ZEBRA|planning-notice/);
    await f.end(next);
    await f.until(() => f.submits(next).length === 2, 'inherited correction');
    assert.equal(f.submits(next)[1], 'CORRECTION: keep the old name');
    await f.end(next);
    await f.until(() => f.submits(next).length === 3, 'adoption notice');
    assert.match(f.submits(next)[2], new RegExp(`planning-notice\\] planning result ${id}`));
    await f.end(next);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(f.submits(next).length, 3, 'one notice per replacement lead');
    const read = await f.request({ action: 'planning-result', id }, next);
    assert.equal(read.body.report, 'DRAFT-PLATYPUS');
    assert.equal(read.body.current, true);
    assert.doesNotMatch(await f.public(), /DRAFT-PLATYPUS|SUMMARY-ZEBRA|planning-notice/);
    const history = await f.request({ action: 'history' }, next);
    assert.doesNotMatch(JSON.stringify(history.body), /DRAFT-PLATYPUS|planning-notice/);
  });
});

test('archiving waits for an in-flight planning start to be gone', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-archive')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    const refused = await api(f.context, `/threads/${f.id}/archive`, { method: 'POST', body: {} });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    f.machine.release();
    await f.until(async () => !(await f.record(name)).live, 'settlement');
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a planning assignment waiting for room keeps its purpose and input until it launches', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = { account: 'default-claude', at: new Date(Date.now() - 1000).toISOString(), five_hour: null, week: { used: 100, resets_at: reset } };
    await event(f.context, f.id, f.lead, 'usage', { reading });
    const name = (await f.start('plan-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    assert.equal((await f.start('plan-second')).status, 409);
    await event(f.context, f.id, f.lead, 'usage', { reading: { ...reading, at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: reset } } });
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
    const sent = f.context.machine.sessions.get(name);
    assert.deepEqual([sent.purpose, sent.input_commit, sent.attempt_id], ['planning', INPUT, 'plan-wait']);
  });
});

test('a multi-repo planning start records every member revision and sends it to the machine', async () => {
  await withPlanning(async (f) => {
    await f.multiRepo();
    assert.equal((await f.start('plan-missing')).status, 409, 'a snapshot without members is refused');
    f.machine.members = { one: INPUT, two: 'd'.repeat(40) };
    const name = await f.drafter('plan-multi');
    const asked = f.machine.calls.find((call) => call.path === '/v1/planning-input').body;
    assert.deepEqual(asked.multi_repo.repos.map((repo) => repo.alias), ['one', 'two']);
    assert.equal(asked.plan_slug, 'draft');
    assert.deepEqual(f.context.machine.sessions.get(name).input_members, f.machine.members);
    assert.deepEqual((await f.record(name)).planning.input_members, f.machine.members);
  });
});

test('a press accepts only the plan it was pressed on, and threads without planning keep the old start', async () => {
  await withPlanning(async (f) => {
    const build = (attempt) => f.request({ action: 'start', role: 'sub-lead', attempt_id: attempt });
    const legacy = await build('legacy');
    assert.equal(legacy.status, 200, JSON.stringify(legacy.body));
    assert.equal((await f.request({ action: 'stop', name: legacy.body.session.name })).status, 200);
    await f.request({ action: 'stop', name: await f.drafter() });
    await f.status('approved');
    const approval = await f.post(f.lead, APPROVAL);
    await f.press(approval.body.id);
    // The plan went back to planning and was delegated again: the old press does not carry over.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('planning');
    await f.request({ action: 'stop', name: await f.drafter('plan-again') });
    await f.status('approved');
    assert.equal((await build('stale-press')).status, 409);
    const fresh = await f.post(f.lead, APPROVAL);
    assert.equal((await build('stale-press')).status, 409);
    await f.press(fresh.body.id);
    assert.equal((await build('stale-press')).status, 200);
  });
});

// A delegated thread whose drafter is stopped and whose approved plan has an approval card.
async function approvable(f) {
  await f.request({ action: 'stop', name: await f.drafter() });
  await f.status('approved');
  const approval = await f.post(f.lead, APPROVAL);
  assert.equal(approval.status, 202, JSON.stringify(approval.body));
  return approval.body.id;
}
const buildStart = (f, attempt) => f.request({ action: 'start', role: 'sub-lead', attempt_id: attempt });
const builders = async (f) => (await f.read()).sessions.filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning');
async function refused(f, attempt, why) {
  const before = (await builders(f)).length;
  const answer = await buildStart(f, attempt);
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.match(answer.body.detail, why);
  assert.equal((await builders(f)).length, before);
}

test('a press that follows an unhandled correction starts no build once the plan returns to review', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.say('Correction: use the synthetic path instead.');
    await f.until(() => f.submits(f.lead).some((text) => text.includes('Correction:')), 'the correction');
    await f.press(approval);
    // The lead handles the correction first and delegates nothing again.
    for (const status of ['ready-for-review', 'planning']) {
      await f.status(status);
      await refused(f, 'build-1', new RegExp(`no longer approved \\(${status}\\)`));
    }
    // Acceptance bookkeeping committed to an approved plan is not a change of plan.
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    // The lead's cap receipt and acceptance audit live in IDEA.md, so the approved PLAN revision is unchanged.
    await fs.writeFile(path.join(path.dirname(f.plan), 'IDEA.md'), `- Build accepted: approval ${fresh.body.id}\n`);
    await f.commit('record the acceptance');
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
  });
});

test('any PLAN change after the press, even an audit line or a restore after a correction, invalidates it', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    const original = await fs.readFile(f.plan, 'utf8');
    await f.edit('\n## Log\n\n- Build accepted: approval anything\n');
    await refused(f, 'build-1', /changed after the approval/);
    await fs.writeFile(f.plan, original);
    await f.commit('restore the approved text');
    await refused(f, 'build-1', /changed after the approval/);
  });
});

test('a delegated build is refused when the committed plan is gone, and a fresh approval starts it', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    await fs.rm(f.plan);
    await f.commit('remove the plan');
    await f.cacheStatus('approved');
    await refused(f, 'build-1', /could not be read/);
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    assert.equal((await buildStart(f, 'build-1')).status, 200);
  });
});

test('a delegated build on a remote machine reads the committed plan from that machine, and an unreachable one is retried', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    // The hub's own cache says approved while the machine's committed plan has moved on.
    await f.cacheStatus('approved');
    await f.status('ready-for-review');
    await refused(f, 'build-1', /ready-for-review/);
    // A machine that does not answer is not a confirmed change: the start is retried, not refused for good.
    remote.fail = true;
    const down = await buildStart(f, 'build-1');
    assert.equal(down.status, 503, JSON.stringify(down.body));
    assert.equal((await builders(f)).length, 0);
    remote.fail = false;
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
  });
});

test('a builder waiting for capacity is stopped if a correction sends its plan back to review', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    const approval = await approvable(f);
    await f.press(approval);
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const first = await buildStart(f, 'build-wait');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const name = first.body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    // A committed correction returns the plan to review before capacity comes back.
    await f.status('ready-for-review');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(async () => !(await f.record(name)).live, 'stale reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false, 'no machine start without a fresh approval');
    assert.equal((await f.record(name)).pending_start, undefined);
    // The stopped reservation provides no build to recover under that press.
    await f.status('implementing');
    await refused(f, 'unstarted-recovery', /implementing/);
    // A fresh press then starts a fresh request, not the old one.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const again = await buildStart(f, 'build-fresh');
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.notEqual(again.body.session.name, name);
    assert.equal(f.context.machine.sessions.has(again.body.session.name), true);
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a builder waiting for capacity under an older press does not start when a newer press arrives', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    await f.press(await approvable(f));
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(async () => !(await f.record(name)).live, 'superseded reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a replacement builder waiting for capacity still launches once the build it replaces had started', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    await f.press(await approvable(f));
    const first = await buildStart(f, 'build-1');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal((await f.request({ action: 'stop', name: first.body.session.name })).status, 200);
    await f.status('implementing');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const name = (await buildStart(f, 'build-2')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(() => f.context.machine.sessions.has(name), 'replacement launched');
  });
});

test('a builder replacement under the same press may find the build under way', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    await f.status('implementing');
    await refused(f, 'build-1', /implementing/);
    // Setting the plan back changes its revision: the old press no longer applies.
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const again = await f.post(f.lead, APPROVAL);
    await f.press(again.body.id);
    let build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
    for (const [attempt, status] of [['build-2', 'implementing'], ['build-3', 'verifying']]) {
      assert.equal((await f.request({ action: 'stop', name: build.body.session.name })).status, 200);
      await f.status(status);
      build = await buildStart(f, attempt);
      assert.equal(build.status, 200, JSON.stringify(build.body));
    }
    assert.equal((await f.request({ action: 'stop', name: build.body.session.name })).status, 200);
    for (const status of ['ready-for-review', 'done']) {
      await f.status(status);
      await refused(f, 'build-4', new RegExp(status));
    }
    // An earlier press's builder does not carry over to a newer approval.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    await f.status('implementing');
    await refused(f, 'build-4', /implementing/);
  });
});

const capacity = (f) => {
  const reset = new Date(Date.now() + 3_600_000).toISOString();
  const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
  return { out: () => event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) }), back: (offset = 1000) => event(f.context, f.id, f.lead, 'usage', { reading: reading(0, offset) }) };
};
const cardOf = async (f, id) => (await f.read()).cards.find((card) => card.id === id);

test('a press on an approval card is refused once the committed plan has moved past the revision the card was posted on', async () => {
  await withPlanning(async (f) => {
    const stale = await approvable(f);
    // A substantive correction is committed, then the corrected plan is saved as approved, before any new card.
    await f.edit('\n## Spec\n\n- The corrected requirement.\n');
    await f.status('approved', '\n## Spec\n\n- The corrected requirement.\n');
    const pressed = await api(f.context, `/threads/${f.id}/cards/${stale}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
    assert.match(pressed.body.detail, /plan changed after this approval card/);
    assert.equal((await cardOf(f, stale)).answered, false, 'the press was not consumed');
    await refused(f, 'build-1', /Start building/);
    // The card that was posted on the corrected plan is the one that can be pressed.
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    assert.equal((await buildStart(f, 'build-1')).status, 200);
    // The revision is private: no public projection carries it.
    assert.doesNotMatch(await f.public(), new RegExp(await f.revision()));
  });
});

test('an unrelated commit does not move the plan revision, and a card posted before delegation proof is not pressable', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.unrelated();
    await f.press(approval);
    await f.unrelated();
    assert.equal((await buildStart(f, 'build-1')).status, 200);
    // An approval card with no recorded revision on a delegated thread needs a new card.
    await f.request({ action: 'stop', name: (await builders(f))[0].name });
    await f.status('approved');
    const old = await f.post(f.lead, APPROVAL);
    const record = await f.read();
    delete record.cards.find((card) => card.id === old.body.id)._plan_revision;
    const hub = new Hub({ stateDir: f.context.state });
    await hub.state.save(record);
    const pressed = await api(f.context, `/threads/${f.id}/cards/${old.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
    assert.match(pressed.body.detail, /not bound to a plan revision/);
  });
});

test('a builder waiting for capacity does not start when the corrected plan was saved as approved before a new card', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await f.status('ready-for-review');
    await f.status('approved', '\n## Spec\n\n- Corrected after the press.\n');
    await room.back();
    await f.until(async () => !(await f.record(name)).live, 'stale reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false, 'the old press launched nothing');
    assert.match((await f.record(name)).error, /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const again = await buildStart(f, 'build-fresh');
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(f.context.machine.sessions.has(again.body.session.name), true);
  });
});

test('a builder with direct capacity is also checked against the committed revision right before its first start', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    // The plan moves on while the hub checks the machine, after the admission check has passed.
    f.machine.holdStatus = true;
    const pending = buildStart(f, 'build-race');
    await f.until(() => f.machine.statusHeld.length > 0, 'the machine check');
    await f.edit('\n- Changed under the start.\n');
    f.machine.releaseStatus();
    const answer = await pending;
    assert.equal(answer.status, 409, JSON.stringify(answer.body));
    assert.match(answer.body.detail, /changed after the approval/);
    assert.equal((await builders(f)).length, 0);
    assert.equal([...f.context.machine.sessions.values()].filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning').length, 0);
  });
});

test('a waiting builder whose remote plan cannot be read stays one waiting reservation and starts when it can', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    remote.fail = true;
    await room.back();
    await f.until(() => f.machine.calls.some((call) => call.path === '/v1/plan-files' && call.body.action === 'list' && call.body.revision), 'a read attempt');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const held = await f.record(name);
    assert.equal(held.live, true);
    assert.equal(held.status, 'waiting');
    assert.ok(held.pending_start, 'the reservation keeps its pending start');
    assert.equal(f.context.machine.sessions.has(name), false, 'nothing launched while the plan could not be read');
    assert.equal((await builders(f)).length, 1, 'still the one reservation');
    remote.fail = false;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the same reservation launches');
    assert.equal((await builders(f)).length, 1);
  });
});

test('a multi-repo remote waiting builder whose primary plan cannot be read is also retried', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    await f.multiRepo();
    const remote = f.remoteReads();
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    remote.fail = true;
    await room.back();
    await f.until(() => f.machine.calls.some((call) => call.path === '/v1/plan-files' && call.body.action === 'list' && call.body.revision === true), 'a read attempt');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await f.record(name)).status, 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    remote.fail = false;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the same reservation launches');
    assert.equal((await builders(f)).length, 1);
  });
});

test('a reopened review releases the old answered approval for planning, and an open approval or a started build still holds it', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.press(approval);
    await f.status('ready-for-review');
    const named = await f.start('plan-review');
    assert.equal(named.status, 200, JSON.stringify(named.body));
    await f.request({ action: 'stop', name: named.body.session.name });
    // The planning assignment is newer than the press, so only a new card and press can build.
    await refused(f, 'build-1', /Start building/);
    // An unanswered approval keeps the slot for the build.
    await f.status('approved');
    const open = await f.post(f.lead, APPROVAL);
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-open')).status, 409);
    assert.equal((await cardOf(f, open.body.id)).answered, false);
  });
});

test('a build that started under a press keeps holding planning even when its plan reads ready-for-review', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
    await f.request({ action: 'stop', name: build.body.session.name });
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-after-build')).status, 409);
  });
});

test('a start already sent to the machine is replayed after the plan changed, and a replacement under the press is recovered', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    f.context.machine.dropNextStart = 1;
    const first = await buildStart(f, 'build-sent');
    assert.equal(first.status, 503, JSON.stringify(first.body));
    // The request was sent and unanswered; a later change of the plan does not take it back.
    await f.status('ready-for-review');
    const replay = await buildStart(f, 'build-sent');
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    assert.equal(replay.body.duplicate, true);
    const name = replay.body.session.name;
    assert.equal(f.context.machine.sessions.has(name), true);
    assert.equal(f.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions'
      && call.body.name === name).length, 1, 'receipt recovery does not replay the POST');
    assert.ok(f.machine.calls.some(call => call.method === 'GET' && call.path.startsWith(`/v1/sessions/${name}/start-receipt?`)));
    // A replacement for that build under the same press, once its plan reads implementing.
    await f.request({ action: 'stop', name });
    await f.status('implementing');
    const replacement = await buildStart(f, 'build-replacement');
    assert.equal(replacement.status, 200, JSON.stringify(replacement.body));
  });
});

test('a guarded builder launched from the account wait recovers its lost receipt on the next queue retry', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    const approval = await approvable(f);
    await f.press(approval);
    await room.out();
    const waiting = await buildStart(f, 'build-wait-lost');
    assert.equal(waiting.status, 200, JSON.stringify(waiting.body));
    const name = waiting.body.session.name;
    const reservation = await f.record(name);
    assert.equal(reservation.status, 'waiting');
    assert.deepEqual(reservation.comparison_build, { run_id: reservation.local_run_id, approval_id: approval, mode: 'comparison' });
    f.context.machine.dropNextStart = 1;
    await room.back();
    const unanswered = await waitForHubEffect(async () => {
      const current = await f.record(name);
      return current.unanswered_start && current;
    }, 'the saved unanswered launch');
    assert.equal(unanswered.unanswered_start.body.name, name);
    assert.equal(unanswered.unanswered_start.body.attempt_id, 'build-wait-lost');
    assert.deepEqual(unanswered.unanswered_start.body.comparison_build, reservation.comparison_build);
    await room.back(3000);
    const recovered = await waitForHubEffect(async () => {
      const current = await f.record(name);
      return current.status === 'ready' && current;
    }, 'the adopted launch receipt');
    assert.equal(recovered.status, 'ready');
    assert.equal(recovered.unanswered_start, undefined);
    assert.equal(f.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions'
      && call.body.name === name).length, 1);
  });
});

test('an older answered approval cannot be pressed again, and an approval needs a committed approved plan', async () => {
  await withPlanning(async (f) => {
    const old = await approvable(f);
    await f.press(old);
    await f.status('ready-for-review');
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    const again = await api(f.context, `/threads/${f.id}/cards/${old}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(again.status, 409, JSON.stringify(again.body));
    assert.match(again.body.detail, /not the current approval/);
    await f.status('ready-for-review');
    const early = await f.post(f.lead, APPROVAL);
    assert.equal(early.status, 409, JSON.stringify(early.body));
    assert.match(early.body.detail, /not approved/);
    assert.ok(fresh.body.id);
  });
});

test('a remote machine that reports no plan revision fails closed, keeping a waiting build retryable', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    const real = f.context.machine.planReplies.list;
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'approved' };
    const direct = await buildStart(f, 'build-direct');
    assert.equal(direct.status, 503, JSON.stringify(direct.body));
    assert.match(direct.body.detail, /update the machine service/);
    f.context.machine.planReplies.list = real;
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'approved' };
    await room.back();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await f.record(name)).status, 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    f.context.machine.planReplies.list = real;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the wait launches once reporting works');
    assert.ok(remote);
  });
});

// A lead that died and was replaced, with its restart context turn still running.
async function replaced(f) {
  f.context.machine.sessions.get(f.lead).running = false;
  await f.sweep();
  const restarted = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
  assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
  const next = restarted.body.name;
  await f.until(() => f.submits(next).length === 1, 'restart context');
  return next;
}
const waiting = async (f, name) => ((await f.read()).queues[name] || []).map((entry) => (/planning-notice/.test(entry.text) ? 'notice' : entry.text));

test('once a replacement lead has finished what it inherited, a result keeps its place between new messages', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    const next = await replaced(f);
    await f.end(next);
    await f.say('first new');
    await f.until(() => f.submits(next).length === 2, 'first new message');
    const id = (await f.result(name)).body.id;
    await f.say('second new');
    assert.deepEqual(await waiting(f, next), ['notice', 'second new']);
    await f.end(next);
    await f.until(() => f.submits(next).length === 3, 'the notice');
    assert.match(f.submits(next)[2], new RegExp(id));
    await f.end(next);
    await f.until(() => f.submits(next).length === 4, 'second new message');
    assert.equal(f.submits(next)[3], 'second new');
  });
});

test('a result received during inherited input waits for its last turn, not for newer messages', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    await f.say('inherited');
    const next = await replaced(f);
    await f.say('newer');
    await f.end(next);
    await f.until(() => f.submits(next).length === 2, 'inherited message');
    assert.equal(f.submits(next)[1], 'inherited');
    const id = (await f.result(name)).body.id;
    assert.deepEqual(await waiting(f, next), ['newer'], 'pending while the inherited turn runs');
    await f.end(next);
    await f.until(async () => f.submits(next).length === 3 && (await waiting(f, next)).length === 1, 'newer message settlement');
    assert.equal(f.submits(next)[2], 'newer');
    assert.deepEqual(await waiting(f, next), ['notice'], 'released at the last inherited boundary');
    assert.doesNotMatch(await f.public(), /"inherit(ed|ing)":/);
    await f.end(next);
    await f.until(() => f.submits(next).length === 4, 'the notice');
    assert.match(f.submits(next)[3], new RegExp(id));
  });
});

test('typing batch admission bounds text, entries and identity', () => {
  const { validate } = require('../app/typing.js');
  const batch = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'generation', revision: 0, seq: 1, entries: [{ text: '-;\\🙂' }, { key: 'Enter' }] };
  assert.doesNotThrow(() => validate(batch));
  assert.doesNotThrow(() => validate({ ...batch, op: 'release', cancel: true }));
  assert.throws(() => validate({ ...batch, cancel: true }), { status: 400 });
  assert.throws(() => validate({ ...batch, op: 'release', cancel: false }), { status: 400 });
  for (const bad of [
    { entries: [{ text: 'a\nb' }] }, { entries: [{ text: 'x'.repeat(4097) }] },
    { entries: Array.from({ length: 65 }, () => ({ key: 'Enter' })) },
    { entries: [{ key: ';' }] }, { seq: 0 }, { view: '../bad' },
  ]) assert.throws(() => validate({ ...batch, ...bad }), { status: 400 });
});

test('typing dispatch starts without waiting for the thread lock and rechecks membership', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
  const reached = [];
  const hub = {
    threadBySession: async () => structuredClone(record),
    threadSnapshot: async () => structuredClone(record),
    withThread: () => { throw new Error('thread lock taken'); },
    client: { preparePassThrough: async (_machine, _route, _method, input) => () => { reached.push(input); return Promise.resolve({ status: 200, body: { ok: true } }); } },
  };
  const start = performance.now();
  assert.equal((await dispatch(hub, 'wc-test-lead', body)).status, 200);
  const cancellation = { ...body, op: 'release', cancel: true };
  assert.equal((await dispatch(hub, 'wc-test-lead', cancellation)).status, 200);
  assert.deepEqual(reached, [body, cancellation]);
  assert.ok(performance.now() - start < 1000);
  record.sessions[0].pane_generation = 2;
  await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
});

test('typing rechecks lifecycle after machine credentials are prepared', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'status', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  for (const mutate of [r => { r.archived = true; }, r => { r.handed_off = true; }, r => { r.sessions[0].live = false; }, r => { r.sessions[0].session_instance = 'replacement'; }]) {
    const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
    let sent = false;
    const hub = { threadBySession: async () => structuredClone(record), threadSnapshot: async () => structuredClone(record),
      client: { preparePassThrough: async () => { mutate(record); return () => { sent = true; return Promise.resolve({ status: 200, body: {} }); }; } } };
    await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
    assert.equal(sent, false);
  }
});

test('exact transferred receipt preserves the original outside dispatch and refuses stale actions', async () => {
  const transfers = require('../app/typing-transfers.js');
  const sessions = require('../app/sessions.js');
  const leadInput = require('../app/lead-input.js');
  const first = { id: 'first', at: '2026-01-01T00:00:00Z', text: 'same', source: 'user', submit_id: 'submit-first', _lead_input: { id: 'submit-first', protocol: 'enrolled', state: 'possible_dispatch', session_instance: 'instance', pane_generation: 1 } };
  const second = { id: 'second', at: '2026-01-01T00:00:01Z', text: 'same', source: 'user' };
  const lead = { name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [first, second] };
  const thread = { id: 'test', machine: 'hub', sessions: [lead], queues: { [lead.name]: lead.queue } };
  const hub = { call: async () => ({ id: 'submit-first', disposition: 'accepted', terminal_transferred: true }) };
  const result = await leadInput.reconcileSessionReceipts(hub, thread, lead);
  assert.equal(result.changed, true);
  assert.deepEqual(lead.queue.map(item => item.id), ['second']);
  assert.equal(thread._typing_transferred[0].entry._lead_input.id, 'submit-first');
  assert.deepEqual(transfers.rows(thread, lead.name), [{ id: 'first', at: first.at, text: 'same', source: 'user', terminal_transferred: true }]);
  await assert.rejects(sessions.takeBack(hub, thread, { id: 'first' }), { status: 409 });
  await assert.rejects(sessions.sendNow(hub, thread, first.at), { status: 409 });
  assert.equal(second.send_now_priority, undefined);
});

test('legacy running state cannot settle an exact transferred submission', async () => {
  const recovery = require('../app/lead-recovery.js');
  const entry = { id: 'old', source: 'user', text: 'same', submit_id: 'submit-old', _lead_input: { id: 'submit-old', protocol: 'legacy' } };
  const target = { name: 'wc-test-lead', role: 'lead', queue: [entry] };
  const thread = { machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const hub = { call: async () => ({ submission: { id: 'submit-old', state: 'running', terminal_transferred: true } }) };
  assert.deepEqual(await recovery.reconcileLegacySubmit(hub, thread, target, entry), { changed: true, unresolved: false });
  assert.equal(target.queue.length, 0);
  assert.equal(thread._typing_transferred[0].entry.text, 'same');
  assert.equal(thread.sent, undefined);
});

test('a stale thread save cannot revive a transferred attempt or expose its receipt', () => {
  const transfers = require('../app/typing-transfers.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  const entry = { id: 'old', submit_id: 'private-submit', text: 'retained', source: 'user', _lead_input: { id: 'private-submit' } };
  const previous = { _typing_transferred: [{ session: 'lead', entry }] };
  const stale = { sessions: [{ name: 'lead', queue: [structuredClone(entry)] }], queues: { lead: [structuredClone(entry)] } };
  transfers.protect(previous, stale);
  assert.equal(stale.sessions[0].queue.length, 0);
  assert.equal(stale.queues.lead.length, 0);
  assert.equal(stale._typing_transferred[0].entry.text, 'retained');
  assert.doesNotMatch(serializeChatJson(stale), /private-submit|_typing_transferred/);
});

test('first typing batch reaches the machine while an unrelated hub thread lock is held', async t => {
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-contention-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-lead', id = 'typing-fixture';
  await hub.save({ id, machine: 'hub', cards: [], pinned: {}, sent: [], queues: {}, sessions: [
    { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [] },
  ] });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let locked;
  const entered = new Promise(resolve => { locked = resolve; });
  const work = hub.withThread(id, async () => { locked(); await held; });
  await entered;
  const update = hub.updateThread.bind(hub);
  let admissionWrites = 0, reachedAt;
  hub.updateThread = (...args) => { admissionWrites++; return update(...args); };
  hub.client.preparePassThrough = async () => () => { reachedAt = performance.now(); return Promise.resolve({ status: 200, body: { ok: true } }); };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 0, seq: 1, entries: [{ key: 'Enter' }] };
  let deadline;
  try {
    for (const risk of [false, true]) {
      if (risk) await update(id, thread => {
        thread.sessions[0].queue = [{ id: 'at-risk', submit_id: 'contended-attempt', source: 'user', text: 'original' }];
      });
      const started = performance.now();
      const result = await Promise.race([
        dispatch(hub, name, { ...body, seq: risk ? 2 : 1 }),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('typing waited for lock')), 1000); }),
      ]);
      clearTimeout(deadline);
      assert.equal(result.status, 200);
      assert.ok(hub.isThreadLocked(id));
      assert.equal(admissionWrites, risk ? 1 : 0);
      assert.equal((await hub.threadSnapshot(id))._typing_admissions?.[0]?.submit_id, risk ? 'contended-attempt' : undefined);
      t.diagnostic(`first key while thread lock held: risk=${risk}, admission writes=${admissionWrites}, machine arrival=${(reachedAt - started).toFixed(2)} ms`);
    }
  } finally { clearTimeout(deadline); hub.closed = true; release(); await work; }
});

test('archive retains only the admitted exact attempt while a manual reply is held', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-archive-'), codeVersion: '' });
  await hub.state.init(); hub.archiveAutoSchedule = false;
  const entry = { id: 'entry', at: '2026-01-01T00:00:00Z', source: 'user', text: 'original', submit_id: 'submit', _lead_input: { id: 'submit', protocol: 'enrolled', state: 'possible_dispatch', session: 'wc-archive-lead', session_instance: 'instance', pane_generation: 1, machine: 'hub' } };
  const paused = { ...entry, id: 'paused', submit_id: 'paused-submit', text: 'waiting', _lead_input: { ...entry._lead_input, id: 'paused-submit', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-archive-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, paused] };
  const thread = { id: 'archive-test', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await hub.save(thread);
  let finish, keyArrived, replied = false;
  const arrived = new Promise(resolve => { keyArrived = resolve; });
  const reply = new Promise(resolve => { finish = resolve; }).then(() => { replied = true; return { status: 200 }; });
  hub.client.preparePassThrough = async () => () => { keyArrived(); return reply; };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const key = dispatch(hub, target.name, body);
  try {
    await Promise.race([arrived, key.then(() => assert.fail('manual request returned before the held reply'))]);
    const started = performance.now();
    await archive.confirm(hub, thread.id, { confirmation_id: 'confirmation-1', incarnation: archive.incarnationOf(thread) });
    assert.equal(replied, false);
    const saved = await hub.thread(thread.id);
    assert.deepEqual(saved._typing_admissions.map(attempt => attempt.submit_id), ['submit']);
    assert.equal(saved._typing_transferred[0].entry.text, 'original');
    assert.equal(saved._typing_transferred[0].entry._lead_input.session_instance, 'instance');
    assert.equal(archive.lateEvidence(saved, { type: 'turn-ended', session: target.name, submission: { id: 'submit', state: 'done' } }), false);
    assert.deepEqual(saved._archived_queue.map(item => [item.id, item.state, Boolean(item._typing_admission)]), [['paused', 'unsent', false]]);
    await assert.rejects(dispatch(hub, target.name, { ...body, seq: 2 }), { status: 409 });
    t.diagnostic(`Archive committed in ${(performance.now() - started).toFixed(2)} ms while manual reply was held; exact submit retained, paused-submit outside fence`);
  } finally { hub.closed = true; finish(); await key; }
});

test('a transferred in-flight receipt frees the slot for later identical chat', async () => {
  const sessions = require('../app/sessions.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-receipt-order-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-order-lead', id = 'order-fixture';
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1,
    _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 },
    queue: [{ id: 'old', source: 'user', text: 'identical', at: '2026-01-01T00:00:00Z' }, { id: 'later', source: 'user', text: 'identical', at: '2026-01-01T00:00:01Z' }] };
  await hub.save({ id, machine: 'hub', active_lead: name, sessions: [lead], queues: { [name]: lead.queue }, cards: [], pinned: {}, sent: [] });
  let releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const receipts = new Map(), writes = [];
  let draft = false, owned = false;
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.includes('/receipts/')) return receipts.get(decodeURIComponent(route.split('/').pop()));
    if (method === 'GET' && route.startsWith('/v1/lead-input/')) return { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: lead.account, idle_boundary: 'idle' };
    if (method === 'POST' && route.endsWith('/submit')) {
      if (owned || draft) { const error = new Error('typing pauses delivery'); error.status = 409; error.code = owned ? 'typing_paused' : 'typing_draft'; throw error; }
      writes.push({ id: body.id, text: body.text });
      const receipt = { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'ended' };
      receipts.set(body.id, receipt);
      if (writes.length === 1) { draft = true; await verification; }
      return structuredClone(receipt);
    }
    throw new Error(`unexpected machine route ${method} ${route}`);
  };
  hub.client.preparePassThrough = async (_machine, _route, _method, body) => async () => {
    if (body.op === 'batch') { owned = true; receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
    if (body.op === 'release') owned = false;
    return { status: 200, body: { ok: true } };
  };
  const oldWake = sessions.wakeOrdinary(hub, id, name);
  const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  const started = performance.now();
  try {
    await waitForHubEffect(() => writes.length === 1, 'first receipt verification held');
    await dispatch(hub, name, { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] });
    await waitForHubEffect(async () => (await hub.thread(id))._typing_transferred?.length === 1, 'transferred receipt retained');
    await dispatch(hub, name, { ...identity, op: 'release' });
    await waitForHubEffect(() => writes.length === 2, 'later identical input reaches machine');
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    assert.notEqual(writes[0].id, writes[1].id);
    assert.ok(performance.now() - started < 10000);
    releaseVerification();
    await oldWake;
    const saved = await hub.thread(id);
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(writes.length, 2);
  } finally { releaseVerification(); await oldWake.catch(() => {}); hub.closed = true; }
});

test('live hub keeps transferred receipt uncertain while later identical chat is delivered', async t => {
  const http = require('node:http');
  const dir = await makeTemp('typing-live-hub-');
  const receipts = new Map(), writes = [], calls = [];
  let oldReturned = false;
  let draft = false, owned = false, releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const secret = 'typing-fixture-secret';
  const machine = http.createServer(async (req, res) => {
    const answer = (status, body) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
    if (req.headers['x-wheelchair-machine-secret'] !== secret) return answer(401, { error: 'unauthorized' });
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url, 'http://fixture');
    calls.push({ method: req.method, path: url.pathname, op: input.op, id: input.id });
    if (req.method === 'GET' && url.pathname.includes('/receipts/')) return answer(200, receipts.get(decodeURIComponent(url.pathname.split('/').pop())) || { disposition: 'absent' });
    if (req.method === 'GET' && url.pathname.startsWith('/v1/lead-input/')) return answer(200, { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: 'default-gpt', idle_boundary: 'idle' });
    if (req.method === 'POST' && url.pathname.endsWith('/typing')) {
      assert.equal(input.session_instance, 'instance'); assert.equal(input.pane_generation, 1);
      assert.equal(input.epoch, 'boot'); assert.equal(input.view, 'view'); assert.equal(input.generation, 'gen');
      if (input.op === 'acquire') { assert.equal(input.revision, 0); owned = true; }
      if (input.op === 'batch') { assert.equal(owned, true); assert.equal(input.revision, 1); receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
      if (input.op === 'release') { assert.equal(owned, true); assert.equal(input.revision, 1); owned = false; }
      return answer(200, { ok: true, typing: { session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owned ? 'owned' : 'idle' } });
    }
    if (req.method === 'POST' && url.pathname.endsWith('/submit')) {
      if (owned || draft) { calls.at(-1).declined = owned ? 'typing_paused' : 'typing_draft'; return answer(409, { error: 'typing holds delivery', code: calls.at(-1).declined }); }
      writes.push({ id: input.id, text: input.text });
      const receipt = { id: input.id, disposition: 'accepted', turn_id: `turn-${input.id}`, turn_state: 'ended' };
      receipts.set(input.id, receipt);
      if (writes.length === 1) { draft = true; const stale = structuredClone(receipt); await verification; oldReturned = true; return answer(200, stale); }
      return answer(200, receipt);
    }
    if (url.pathname === '/v1/sessions') return answer(200, [{ name: 'wc-aaaaaaaaaaaa-lead', thread_id: 'aaaaaaaaaaaa', managed: true, running: true, status: 'ready', session_instance: 'instance', pane_generation: 1 }]);
    if (url.pathname === '/v1/status') return answer(200, { accounts: [] });
    return answer(404, { error: 'not found' });
  });
  await new Promise(resolve => machine.listen(0, '127.0.0.1', resolve));
  const name = 'wc-aaaaaaaaaaaa-lead', id = 'aaaaaaaaaaaa';
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret } }));
  const seed = new Hub({ stateDir: dir, codeVersion: '' }); await seed.state.init();
  await seed.state.saveSettings({ assistant: 'on', agy_order_split: true });
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1, queue: [], _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 } };
  await seed.save({ id, machine: 'hub', assistant: true, active_lead: name, sessions: [lead], queues: { [name]: [] }, cards: [], pinned: {}, sent: [] });
  let server;
  const started = performance.now();
  try {
    server = await startServer({ stateDir: dir });
    const context = { server };
    const first = api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    await waitForHubEffect(() => writes.length === 1, 'live hub first submission');
    const second = await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    assert.equal(second.status, 202);
    const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, revision: 0, op: 'acquire' } })).status, 200);
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] } })).status, 200);
    const file = path.join(dir, 'threads', `${id}.json`);
    await waitForHubEffect(async () => JSON.parse(await fs.readFile(file, 'utf8'))._typing_transferred?.length === 1, 'live hub transfer persisted');
    await waitForHubEffect(() => calls.some(call => call.declined === 'typing_paused'), 'live hub pause refusal');
    const pausedId = calls.find(call => call.declined === 'typing_paused').id;
    const beforeRelease = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(beforeRelease.sessions[0].queue[0].submit_id, pausedId);
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      return chat.thread?.queues?.[name]?.some(row => row.text === 'identical' && row.terminal_transferred === true);
    }, 'public retained original');
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'release' } })).status, 200);
    await waitForHubEffect(() => writes.length === 2, 'live hub later identical submission');
    assert.notEqual(writes[0].id, writes[1].id);
    assert.equal(writes[1].id, pausedId, 'retry keeps its refused reservation');
    assert.equal(oldReturned, false, 'later dispatch precedes old verdict');
    await waitForHubEffect(async () => {
      const state = JSON.parse(await fs.readFile(file, 'utf8'));
      return state.sent?.some(item => item.submit_id === writes[1].id) && !state.sessions[0].queue.length;
    }, 'live hub later receipt settled');
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      const rows = chat.thread?.queues?.[name] || [];
      return rows.length === 1 && rows[0].text === 'identical' && rows[0].terminal_transferred === true;
    }, 'public original held and later queue removed');
    const laterSettledAt = performance.now();
    releaseVerification();
    assert.equal((await first).status, 202);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved._typing_transferred[0].session, name);
    assert.equal(saved._typing_transferred[0].machine, 'hub');
    assert.equal(saved._typing_transferred[0].session_instance, 'instance');
    assert.equal(saved._typing_transferred[0].pane_generation, 1);
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    const ops = calls.filter(call => call.op).map(call => call.op);
    assert.deepEqual(ops, ['acquire', 'batch', 'release']);
    const refused = calls.findIndex(call => call.declined === 'typing_paused');
    const released = calls.findIndex(call => call.op === 'release');
    const retried = calls.findIndex((call, index) => index > released && call.path.endsWith('/submit') && call.id === pausedId);
    assert.ok(refused < released && released < retried, 'release wakes the same refused reservation');
    assert.ok(performance.now() - started < 15000);
    t.diagnostic(JSON.stringify({
      manual_ops: ops, first_submit: writes[0].id, pause_refused: pausedId, later_settled: writes[1].id,
      later_settled_ms: Number((laterSettledAt - started).toFixed(2)),
      old_reply_ms: Number((performance.now() - started).toFixed(2)), old_held: saved._typing_transferred[0].entry.submit_id,
    }));
  } finally {
    releaseVerification();
    if (server) await server.stop();
    await new Promise(resolve => machine.close(resolve));
  }
});

test('legacy worker retries a typing refusal using the same reservation', async () => {
  const sessions = require('../app/sessions.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-legacy-retry-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-worker', id = 'legacy-retry';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'entry', source: 'user', text: 'hello', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  const calls = [];
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    assert.equal(method, 'POST'); assert.ok(route.endsWith('/submit'));
    calls.push(body);
    if (calls.length === 1) throw Object.assign(new Error('manual draft remains'), { status: 409, code: 'typing_draft' });
    return { ok: true };
  };
  try {
    await sessions.wakeOrdinary(hub, id, name);
    const held = await hub.thread(id);
    assert.equal(held.sessions[0].queue[0]._lead_input.typing_refusal, true);
    assert.equal(held.sessions[0].delivery_error.code, 'typing_draft');
    await sessions.wakeOrdinary(hub, id, name);
    const saved = await hub.thread(id);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].submit_id, calls[1].submit_id);
    assert.equal(saved.sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('manual transfer reconciliation does not reserve a later queue entry', async () => {
  const sessions = require('../app/sessions.js');
  const transfers = require('../app/typing-transfers.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-reconcile-reservation-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-reconcile-worker', id = 'reconcile-reservation';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'later', source: 'user', text: 'later', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  let calls = 0;
  hub.call = async (_machine, route, method) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    calls++;
    return { ok: true };
  };
  const finish = transfers.begin(hub, id, name);
  try {
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 0);
    assert.equal((await hub.thread(id)).sessions[0].queue[0].submit_id, undefined);
    finish();
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 1);
    assert.equal((await hub.thread(id)).sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('a proven no-effect typing refusal can migrate when its lead ends', async () => {
  const leadInput = require('../app/lead-input.js');
  const entry = { id: 'waiting', submit_id: 'refused', source: 'user', text: 'keep waiting', _lead_input: { id: 'refused', protocol: 'enrolled', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-ended-lead', role: 'lead', live: false, queue: [entry] };
  const thread = { id: 'ended-refusal', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const result = await leadInput.reconcileSessionReceipts({}, thread, target);
  assert.equal(result.changed, true);
  assert.equal(result.unresolved, false);
  assert.equal(entry.text, 'keep waiting');
  assert.equal(entry.submit_id, undefined);
  assert.equal(entry._lead_input, undefined);
});

test('after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const dir = await makeTemp('typing-archive-restart-');
  const first = new Hub({ stateDir: dir, codeVersion: '' }); await first.state.init();
  const id = 'archive-restart', name = 'wc-archive-lead';
  const entry = { id: 'old', submit_id: 'submit-old', text: 'original', source: 'user', at: '2026-01-01T00:00:00Z', _lead_input: { id: 'submit-old', protocol: 'enrolled', state: 'possible_dispatch', session: name, machine: 'hub', session_instance: 'instance', pane_generation: 1 } };
  const otherPane = { ...entry, id: 'other-pane', submit_id: 'submit-other-pane', _lead_input: { ...entry._lead_input, id: 'submit-other-pane', pane_generation: 0 } };
  const target = { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, otherPane] };
  const thread = { id, machine: 'hub', sessions: [target], queues: { [name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await first.save(thread);
  const stale = await first.thread(id);
  let finish, mutationReached;
  const reply = new Promise(resolve => { finish = resolve; });
  const reached = new Promise(resolve => { mutationReached = resolve; });
  first.client.preparePassThrough = async () => () => { mutationReached(); return reply; };
  const key = dispatch(first, name, { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'C-u' }] });
  const hub = new Hub({ stateDir: dir, codeVersion: '' });
  try {
    await Promise.race([reached, key.then(() => assert.fail('manual request returned before the hub restart'))]);
    // A still-running operation can publish a copy read before the typing admission.
    await first.save(stale);
    await first.close();
    await hub.state.init(); hub.archiveAutoSchedule = false;
    const later = { ...entry, id: 'later', submit_id: 'submit-later', text: 'ordinary later', _lead_input: { ...entry._lead_input, id: 'submit-later' } };
    await hub.updateThread(id, current => { current.sessions[0].queue.push(later); });
    const reads = [];
    let transferred = false;
    hub.call = async (machine, route, method, body) => {
      assert.equal(machine, 'hub');
      if (route === '/v1/status') return { archive_confirmed_protocol: 1 };
      if (route === '/v1/archive-confirmed') {
        const { thread_id, operation_id, incarnation, step } = body;
        return { protocol: 1, thread_id, operation_id, incarnation, revision: step === 'stop' ? 1 : 2,
          stopped: true, legacy_drained: true, complete: step === 'preserve',
          pending: [], attention: [], stopped_sessions: [name], kept_files: [], worktrees: [] };
      }
      assert.equal(method, 'GET');
      const submitId = route.split('/').at(-1);
      assert.equal(route, `/v1/lead-input/${name}/receipts/${submitId}`);
      reads.push(submitId);
      if (submitId !== 'submit-old') return { disposition: 'unknown' };
      return { id: submitId, disposition: transferred ? 'accepted' : 'absent', terminal_transferred: transferred, session_instance: 'instance', pane_generation: 1 };
    };
    const started = performance.now();
    await archive.confirm(hub, id, { confirmation_id: 'confirmation-restart', incarnation: archive.incarnationOf(thread) });
    let saved = await hub.thread(id);
    assert.deepEqual(saved._typing_admissions, [{
      thread: id, machine: 'hub', session: name, session_instance: 'instance', pane_generation: 1,
      owner_session: name, entry_id: 'old', submit_id: 'submit-old', protocol: 'enrolled',
    }]);
    assert.deepEqual(saved._archived_queue.map(row => [row.id, row.state, Boolean(row._typing_admission)]),
      [['old', 'uncertain', true], ['other-pane', 'uncertain', false], ['later', 'uncertain', false]]);
    const complete = (submit, delivery) => hub.event({ thread_id: id, session: name, type: 'turn-ended', delivery_id: delivery, submission: { id: submit, state: 'done' } });
    await complete('submit-old', 'late-old');
    await complete('submit-later', 'late-later');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].text, 'original');
    assert.equal(saved._archived_queue[0].terminal_transferred, undefined);
    const states = saved._archived_queue.map(row => [row.id, row.state]);
    assert.deepEqual(states, [['old', 'uncertain'], ['other-pane', 'uncertain'], ['later', 'delivered']]);
    assert.deepEqual(reads, ['submit-old']);
    t.diagnostic(`restart Archive and callbacks: ${JSON.stringify(states)}, receipt lookups=${JSON.stringify(reads)}, ${(performance.now() - started).toFixed(2)} ms`);
    await archive.advance(hub, id, { force: true });
    saved = await hub.thread(id);
    assert.equal(saved._archive_operation.complete, true);
    assert.equal(saved._archived_queue[0].state, 'uncertain', 'final Archive cleanup cannot treat a missing exact receipt as unsent');
    assert.deepEqual(reads, ['submit-old', 'submit-old', 'submit-other-pane']);
    transferred = true;
    await complete('submit-old', 'late-confirmed-transfer');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].state, 'uncertain');
    assert.equal(saved._archived_queue[0].terminal_transferred, true);
    assert.equal(saved._archived_queue[0].receipt.session_instance, 'instance');
  } finally { hub.closed = true; finish({ status: 200 }); await key; }
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { validate } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const { api, card, event, waitForHubEffect } = require('./helpers/app.js');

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
    assert.equal((await f.start('plan-next')).status, 409);
    f.machine.retirePending = false;
    await f.sweep();
    await f.until(async () => !(await f.record(name)).live, 'retirement');
    assert.equal((await f.record(name)).status, 'ended');
    await f.until(() => f.submits(f.lead).some((text) => text.includes(`your session ${name} ended`)), 'the lead notice');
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

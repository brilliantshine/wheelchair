'use strict';

// Regression tests for the second round of confirmed-Archive hub work (plan archive-queued-messages,
// task T2 replacement): legacy admission and dispatch races, stale-save priority at the state
// boundary, late evidence, retained-checkout reads, reachability warnings and the real disconnect route.
// Each test holds a real race (a held call or a pre-commit copy) rather than asserting source text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Readable } = require('node:stream');
const { Hub, handle } = require('../app/hub.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const helpers = require('./helpers/app.js');
const archive = require('../app/archive-confirmed.js');
require('./helpers/isolate-models.js');

const ID = 'a4c0010f8e33';
const now = () => new Date().toISOString();

async function until(check, label = 'condition') {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  assert.fail(`${label} was not reached in time`);
}

function lead(over = {}) {
  return { name: 'wc-gap-lead', role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', created_at: now(), queue: [], ...over };
}

async function fixture(t, { thread: extra = {}, sessions } = {}) {
  const machine = await startMachine('machine-test-secret', { archiveConfirmed: true });
  t.after(() => machine.stop());
  const dir = await makeTemp('archive-gaps-');
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version });
  hub.archiveAutoSchedule = false;
  await hub.state.init();
  t.after(() => hub.close());
  const l = lead();
  machine.sessions.set(l.name, { ...l, thread_id: ID, running: true });
  await hub.save({
    id: ID, title: 'Gap me', machine: 'hub', project: dir, worktree: dir, branch: `wc/${ID}`, cli: 'claude', provider: 'claude',
    created_at: now(), user_at: now(), cards: [], pinned: {}, sessions: sessions || [l], queues: {}, sent: [], asides: [], ...extra,
  });
  const f = { machine, dir, hub };
  f.thread = () => hub.thread(ID);
  f.confirm = async (body) => {
    const current = await f.thread();
    return post(hub, `threads/${ID}/archive-confirmed`, { confirmation_id: 'confirm-gap-0001', incarnation: archive.incarnationOf(current), ...body });
  };
  f.drain = async () => { await until(async () => { await archive.advance(hub, ID, { force: true }); return (await f.thread())._archive_operation.complete; }, 'archive complete'); };
  return f;
}

async function post(hub, route, body) {
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: { 'content-type': 'application/json' } });
  let status = 200; let text = '';
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(chunk) { text += chunk ? String(chunk) : ''; } };
  try { await handle(hub, request, response, url); } catch (error) { if (!error.status) throw error; status = error.status; text = JSON.stringify({ error: error.message }); }
  return { status, body: text ? JSON.parse(text) : {} };
}

async function get(hub, route, headers = {}) {
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const request = Object.assign(Readable.from([]), { method: 'GET', url: url.pathname + url.search, headers });
  let status = 200; let text = ''; let sent = {};
  const response = { setHeader(name, value) { sent[name.toLowerCase()] = value; }, writeHead(code, extra = {}) { status = code; for (const [k, v] of Object.entries(extra)) sent[k.toLowerCase()] = v; }, end(chunk) { text += chunk ? String(chunk) : ''; } };
  await handle(hub, request, response, url);
  return { status, headers: sent, body: text ? JSON.parse(text) : null };
}

const archiveCalls = (machine) => machine.calls.filter((c) => c.path === '/v1/archive');

// Holds the first hub.call (or prepareCall) whose route matches, until released.
function hold(hub, method, route) {
  let release; let reached = false;
  const gate = new Promise((resolve) => { release = resolve; });
  const original = hub[method].bind(hub);
  hub[method] = async (machine, suffix, ...rest) => {
    if (suffix === route && !reached) { reached = true; await gate; }
    return original(machine, suffix, ...rest);
  };
  return { release, reached: () => reached };
}

// ---- (1) Legacy admission and dispatch -----------------------------------------------------------

test('a confirm that lands while the legacy status probe is held keeps cleanup off the machine', async (t) => {
  const f = await fixture(t);
  const probe = hold(f.hub, 'call', '/v1/status');
  const legacy = f.hub.archive(ID).then(() => 'ok', (error) => error);
  await until(() => probe.reached(), 'held status probe');
  f.machine.archiveConfirmed.override = () => 'drop';
  assert.equal((await f.confirm()).status, 202);
  probe.release();
  const outcome = await legacy;
  assert.equal(outcome.status, 409, 'the legacy caller gets the pending conflict');
  assert.equal(archiveCalls(f.machine).length, 0, 'no legacy cleanup reached the machine after the commit');
  assert.equal((await f.thread())._archive_input_hold, undefined, 'no legacy hold was created');
});

for (const coordinator of [false, true]) test(`${coordinator ? 'a package coordinator' : 'an ordinary thread'}: a confirm between prepare and dispatch refuses the legacy call`, async (t) => {
  const f = await fixture(t, { thread: coordinator ? { package: { title: 'Pack', items: [], rev: 1, confirmed_rev: 1 } } : {} });
  const prepared = hold(f.hub, 'prepareCall', '/v1/archive');
  const legacy = f.hub.archive(ID).then(() => 'ok', (error) => error);
  await until(() => prepared.reached(), 'held prepare call');
  f.machine.archiveConfirmed.override = () => 'drop';
  assert.equal((await f.confirm()).status, 202);
  prepared.release();
  const outcome = await legacy;
  assert.equal(outcome.status, 409);
  assert.equal(archiveCalls(f.machine).length, 0);
  assert.equal((await f.thread())._archive_input_hold, undefined);
});

test('the legacy dispatch primitive starts inside the admission lane and is refused after a commit', async (t) => {
  const f = await fixture(t);
  let started = 0;
  const first = await archive.dispatchPrepared(f.hub, ID, () => { started += 1; return Promise.resolve('sent'); });
  assert.equal(await first.promise, 'sent');
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  await assert.rejects(archive.dispatchPrepared(f.hub, ID, () => { started += 1; return Promise.resolve('late'); }), { status: 409 });
  assert.equal(started, 1, 'a dispatch after the commit never starts');
  const settled = await archive.dispatchPrepared(f.hub, ID, () => { started += 1; }).catch((error) => error);
  assert.equal(settled.status, 409);
});

test('confirmed Archive fences a planning retirement held during transport preparation', async (t) => {
  const drafter = { name: 'wc-gap-drafter', role: 'sub-lead', purpose: 'planning', live: true, ready: true,
    cli: 'claude', provider: 'claude', status: 'ready', attempt_id: 'draft-attempt', created_at: now(), queue: [], planning: { launch: 'sent' } };
  const f = await fixture(t, { sessions: [lead(), drafter] });
  const route = `/v1/sessions/${drafter.name}?thread_id=${ID}&attempt_id=draft-attempt&cleanup_thread_id=${ID}`;
  const prepared = hold(f.hub.client, 'prepareCall', route);
  const legacy = f.hub.archive(ID).catch(error => error);
  try {
    await until(() => prepared.reached(), 'planning retirement preparation');
    assert.equal((await f.confirm()).status, 202);
  } finally { prepared.release(); }
  const response = await legacy;
  assert.match(response.message, /Archive is already in progress/);
  assert.equal(f.machine.calls.some(call => call.method === 'DELETE' && call.path.includes(drafter.name)), false);
  assert.equal(archiveCalls(f.machine).length, 0);
});

for (const complete of [false, true]) test(`a late legacy machine refusal returns the ${complete ? 'complete' : 'pending'} confirmed outcome`, async (t) => {
  const f = await fixture(t);
  const original = f.hub.prepareCall.bind(f.hub);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let sent = false;
  f.hub.prepareCall = async (...args) => {
    const send = await original(...args);
    if (args[1] !== '/v1/archive') return send;
    return async () => {
      await send();
      sent = true;
      await gate;
      throw Object.assign(Error('old legacy refusal'), { status: 422 });
    };
  };
  const legacy = f.hub.archive(ID).catch(error => error);
  try {
    await until(() => sent, 'held legacy result');
    assert.equal((await f.confirm()).status, 202);
    if (complete) {
      // Stand in for reconciliation committing completion while delivery of this reply is held.
      await f.hub.updateThread(ID, thread => {
        thread._archive_operation.complete = true;
        thread._archive_operation.rev++;
      });
    }
  } finally { release(); }
  const result = await legacy;
  if (complete) assert.equal(result.phase, 'complete');
  else { assert.equal(result.status, 409); assert.match(result.message, /Archive is already in progress/); }
});

test('confirmed Archive wins while the export push is preparing its actual transport', async (t) => {
  const f = await fixture(t, { thread: { slug: 'plan' }, sessions: [lead({ turn_ended: true })] });
  const head = 'a'.repeat(40);
  f.machine.handoffReplies.status = { dirty: false, branch: `wc/${ID}`, head, repository: 'github.com/a/b', plan_status: 'approved' };
  const original = f.hub.client.prepareCall.bind(f.hub.client);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let preparing = false;
  f.hub.client.prepareCall = async (...args) => {
    if (args[1] === '/v1/handoff' && args[3]?.action === 'push') { preparing = true; await gate; }
    return original(...args);
  };
  const exporting = f.hub.exportThread(ID).catch(error => error);
  try {
    await until(() => preparing, 'export preparation');
    assert.equal((await f.confirm()).status, 202);
    assert.equal(f.machine.calls.some(call => call.path === '/v1/handoff' && call.body.action === 'push'), false);
  } finally { release(); }
  const refused = await exporting;
  assert.match(refused.message, /Archive is already in progress/);
  assert.equal(f.machine.calls.some(call => call.path === '/v1/handoff' && call.body.action === 'push'), false);
  const saved = await f.thread();
  assert.equal(saved.handed_off, undefined);
  assert.equal(saved._handoff_exports, undefined);
  await assert.rejects(fs.stat(path.join(f.dir, 'handoffs', 'staging', ID)), { code: 'ENOENT' });
});

for (const [kind, mode] of [['aside', 'preparing'], ['aside', 'replied'], ['aside', 'lost'], ['session', 'preparing'], ['session', 'replied']]) {
  test(`confirmed Archive takes over successful export ${kind} cleanup with the first request ${mode}`, async (t) => {
    const holdReply = mode !== 'preparing';
    const turns = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
    const firstLead = lead({ turn_ended: true });
    const secondLead = lead({ name: 'wc-other-lead', turn_ended: true });
    const f = await fixture(t, { thread: { slug: 'plan', pending_cancels: kind === 'aside' ? turns : [] }, sessions: [firstLead, secondLead] });
    const repository = 'github.com/a/b', head = 'a'.repeat(40);
    f.machine.handoffReplies.status = { dirty: false, branch: `wc/${ID}`, head, repository, plan_status: 'approved' };
    f.machine.handoffReplies.push = { head, repository };
    const target = kind === 'aside' ? turns[0] : firstLead.name;
    const prefix = kind === 'aside' ? '/v1/aside-turns/' : '/v1/sessions/';
    const first = `${prefix}${target}`;
    const original = f.hub.prepareCall.bind(f.hub);
    const sent = () => f.machine.calls.filter(call => call.method === 'DELETE' && (call.path.startsWith(prefix)));
    let reached = false, release;
    const gate = new Promise(resolve => { release = resolve; });
    f.hub.prepareCall = async (machine, route, ...args) => {
      const send = await original(machine, route, ...args);
      if (route.split('?')[0] !== first) return send;
      if (!holdReply) { reached = true; await gate; return send; }
      return async () => {
        try { return await send(); }
        finally {
          reached = true;
          await gate;
          // eslint-disable-next-line no-unsafe-finally -- The fixture deliberately replaces the request outcome.
          if (mode === 'lost') throw Error('the request result was lost');
        }
      };
    };
    const exporting = f.hub.exportThread(ID).catch(error => error);
    try {
      await until(() => reached, 'first cleanup transport');
      if (kind === 'aside') {
        await require('../app/asides.js').sweepCancels(f.hub, ID);
        assert.deepEqual(sent().map(call => call.path), holdReply ? [first] : []);
      }
      const confirmation = await f.confirm();
      assert.equal(confirmation.status, 202);
      const committed = (await f.thread())._archive_operation;
      assert.equal(committed.operation_id, confirmation.body.operation_id);
      assert.deepEqual(committed.cleanup_dispatches.map(entry => [entry.kind, entry.target]), holdReply ? [[kind, target]] : []);
      if (holdReply) {
        await archive.advance(f.hub, ID, { force: true });
        assert.equal(f.machine.archiveConfirmed.calls.length, 0, 'confirmed cleanup waits for the admitted transport');
      }
      release();
      assert.equal((await exporting).status, 409);
      await require('../app/asides.js').sweepCancels(f.hub, ID);
      assert.deepEqual(sent().map(call => call.path), holdReply ? [first] : []);
      const saved = await f.thread();
      assert.equal(saved._archive_operation.operation_id, committed.operation_id);
      if (holdReply) assert.equal(Boolean(saved._archive_operation.cleanup_dispatches[0].confirmed_at), mode === 'replied');
      if (kind === 'aside') assert.deepEqual(saved.pending_cancels, mode === 'replied' ? [turns[1]] : turns);
      assert.equal(JSON.parse((await f.hub.handoffFile(ID)).bytes).head, head);
      await f.drain();
      assert.deepEqual((await f.thread()).pending_cancels, []);
    } finally { release(); await exporting; }
  });
}

test('ordinary successful export drains its aside and managed-session obligations', async (t) => {
  const target = lead({ turn_ended: true });
  const turn = '33333333-3333-4333-8333-333333333333';
  const f = await fixture(t, { thread: { slug: 'plan', pending_cancels: [turn] }, sessions: [target] });
  const repository = 'github.com/a/b', head = 'a'.repeat(40);
  f.machine.handoffReplies.status = { dirty: false, branch: `wc/${ID}`, head, repository, plan_status: 'approved' };
  f.machine.handoffReplies.push = { head, repository };
  const result = await f.hub.exportThread(ID);
  assert.deepEqual((await f.hub.handoffFile(ID)).bytes, result.bytes);
  const thread = await f.thread();
  assert.deepEqual(thread.pending_cancels, []);
  assert.equal(thread.sessions[0].live, false);
  assert.deepEqual(f.machine.calls.filter(call => call.method === 'DELETE').map(call => call.path),
    [`/v1/aside-turns/${turn}`, `/v1/sessions/${target.name}`]);
});

test('an unanswered status probe is not evidence: no legacy hold is made, and a lost call strands none', async (t) => {
  const f = await fixture(t);
  const original = f.hub.call.bind(f.hub);
  let holdDuringDispatch;
  f.hub.call = async (machine, suffix, ...rest) => {
    if (suffix === '/v1/status') throw new Error('connect ECONNREFUSED');
    return original(machine, suffix, ...rest);
  };
  f.hub.prepareCall = async () => async () => {
    holdDuringDispatch = (await f.thread())._archive_input_hold;
    throw new Error('connect ECONNREFUSED');
  };
  await assert.rejects(f.hub.archive(ID), /ECONNREFUSED/);
  assert.equal(holdDuringDispatch, undefined, 'no hold while the probe was unanswered');
  const saved = await f.thread();
  assert.equal(saved._archive_input_hold, undefined, 'nothing is left behind to refuse every later try');
  assert.ok(!saved.archived);
  assert.equal(archiveCalls(f.machine).length, 0);
});

test('a lost legacy reply keeps sessions and evidence; the confirmed stop proves the rest, before and after the fence', async (t) => {
  const f = await fixture(t, { sessions: [lead({ turns: [{ id: 't1', state: 'ended' }], last_turn_id: 7 })] });
  const original = f.hub.prepareCall.bind(f.hub);
  f.hub.prepareCall = async (...args) => {
    const send = await original(...args);
    return async () => { await send(); throw new Error('socket hang up'); };
  };
  await assert.rejects(f.hub.archive(ID), /socket hang up/);
  const lost = await f.thread();
  assert.ok(!lost.archived, 'a lost reply is not a completed Archive');
  assert.ok(lost._archive_input_hold, 'the legacy hold stays: the reply was lost, not refused');
  assert.equal(lost.sessions[0].live, true, 'the session is not marked ended from a lost reply');
  f.hub.prepareCall = original;
  const reply = await f.confirm();
  assert.equal(reply.status, 202);
  const committed = await f.thread();
  assert.equal(committed._archive_operation.superseded_hold.id, lost._archive_input_hold.id);
  assert.equal(committed._archive_input_hold, undefined);
  await f.drain();
  const done = await f.thread();
  assert.equal(done.sessions[0].last_turn_id, 7);
  assert.deepEqual(done.sessions[0].turns, [{ id: 't1', state: 'ended' }]);
  assert.equal(done.sessions[0].live, false);
  assert.ok(done.sessions[0].ended_at);
  assert.equal(f.machine.archiveConfirmed.calls.filter((c) => c.step === 'stop').length >= 1, true);
});

for (const hasAnotherTurn of [false, true]) test(`confirmed Archive owns the result when a legacy aside reply is held ${hasAnotherTurn ? 'with another turn' : 'on the last turn'}`, async (t) => {
  const first = '1699034b-d537-42b1-829a-057d46781c29';
  const second = '29bd5339-ddd4-46c6-bb9f-ba1227533577';
  const turns = hasAnotherTurn ? [first, second] : [first];
  const f = await fixture(t, { thread: { pending_cancels: turns } });
  const original = f.hub.prepareCall.bind(f.hub);
  // Give the test the same observable hook when checking an older direct-call implementation.
  const originalCall = f.hub.call.bind(f.hub);
  let held = false;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  async function holdReply(send) {
    try { return await send(); }
    finally { held = true; await gate; }
  }
  f.hub.prepareCall = async (machine, route, ...rest) => {
    const send = await original(machine, route, ...rest);
    return route.split('?')[0].endsWith(first) ? () => holdReply(send) : send;
  };
  f.hub.call = (machine, route, ...rest) => route.endsWith(first)
    ? holdReply(() => originalCall(machine, route, ...rest))
    : originalCall(machine, route, ...rest);
  const legacy = f.hub.archive(ID).catch(error => error);
  try {
    await until(() => held, 'first aside cancellation reply');
    const confirmation = await f.confirm();
    assert.equal(confirmation.status, 202);
    release();
    const result = await legacy;
    const cancellations = f.machine.calls.filter(call => call.method === 'DELETE' && call.path.startsWith('/v1/aside-turns/'));
    assert.deepEqual(cancellations.map(call => call.path), [`/v1/aside-turns/${first}`]);
    assert.equal(result.status, 409);
    assert.match(result.message, /Archive is already in progress/);
    const saved = await f.thread();
    assert.equal(saved._archive_operation.operation_id, confirmation.body.operation_id);
    assert.deepEqual(saved._archive_operation.aside_turn_ids, turns);
    assert.equal(saved._archive_operation.complete, false);
  } finally { release(); await legacy; }
});

test('the real authenticated disconnect route reports unfinished confirmed cleanup and leaves the project connected', async (t) => {
  const c = await helpers.setup();
  t.after(() => helpers.close(c));
  c.machine.archiveConfirmed.enabled = true;
  c.machine.archiveConfirmed.override = () => 'drop';
  const made = await helpers.thread(c, { project: '/srv/a' });
  await helpers.api(c, '/settings/saved-dirs', { method: 'POST', body: { name: 'a', machine: 'hub', path: '/srv/a' } });
  const stored = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${made.id}.json`), 'utf8'));
  const body = { confirmation_id: 'confirm-route-0001', incarnation: archive.incarnationOf(stored) };
  // Unauthenticated callers are refused by the same boundary as every browser write.
  const bare = await fetch(`${c.server.url}/api/threads/${made.id}/archive-confirmed`, { method: 'POST', headers: { 'content-type': 'application/json', origin: new URL(c.server.url).origin }, body: JSON.stringify(body) });
  assert.ok([401, 403, 404].includes(bare.status), `unauthenticated confirm got ${bare.status}`);
  const confirmed = await helpers.api(c, `/threads/${made.id}/archive-confirmed`, { method: 'POST', body });
  assert.equal(confirmed.status, 202, JSON.stringify(confirmed.body));
  const removed = await helpers.api(c, '/projects/remove', { method: 'POST', body: { path: '/srv/a' } });
  assert.equal(removed.status, 409, JSON.stringify(removed.body));
  assert.equal(removed.body.failed[0].id, made.id);
  assert.match(removed.body.failed[0].reason, /archive cleanup is still pending/);
  const prefs = (await helpers.api(c, '/settings')).body;
  assert.equal(prefs.saved_dirs.length, 1);
  assert.deepEqual(prefs.disconnected_projects, []);
  assert.equal(JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${made.id}.json`), 'utf8')).archived, true);
});

// ---- (2) Stale-save priority at the state boundary -------------------------------------------------

function queued(extra) {
  return { source: 'user', at: now(), ...extra };
}

test('a pre-commit copy cannot undo stops, resolved cards, the coordinator stop, evidence or the queue history', async (t) => {
  const history = lead({ queue: [queued({ id: 'q1', text: 'first' }), queued({ id: 'q2', text: 'second', submit_id: 's2', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } })] });
  const f = await fixture(t, {
    sessions: [history],
    thread: {
      package: { title: 'Pack', items: [], rev: 1, confirmed_rev: 1 },
      cards: [{ id: 'm1', kind: 'merged', created_at: now() }, { id: 'pv1', kind: 'post_verify', state: 'running', created_at: now() }],
    },
  });
  const stale = await f.thread();
  stale.sessions[0].init_gate = { state: 'pending', submit_id: 'init-1' };
  await f.hub.save(stale);
  const copy = await f.thread();
  await f.confirm();
  const mid = await f.thread(); // read after the commit, before the late receipt below
  await f.drain();
  // A late receipt proves q2 was delivered.
  await f.hub.updateThread(ID, (th) => { assert.equal(archive.lateEvidence(th, { type: 'turn-ended', session: 'wc-gap-lead', submission: { id: 's2', state: 'done' } }), true); });
  const before = await f.thread();
  assert.equal(before._archived_queue.find((e) => e.id === 'q2').state, 'delivered');
  assert.equal(before._archived_queue.find((e) => e.id === 'q1').state, 'unsent');
  // The stale copy: live session, open gate, unresolved cards, no stop, no evidence, old queue.
  copy.sessions[0].live = true;
  copy.sessions[0].init_gate.state = 'open';
  copy.sessions.push(lead({ name: 'wc-gap-late', live: true }));
  copy.cards.forEach((card) => { delete card.answered; delete card.retracted_at; });
  delete copy.package.stopped_at;
  copy.kept_files = [];
  delete copy.archive;
  copy.archived = false;
  await f.hub.save(mid);
  await f.hub.save(copy);
  const after = await f.thread();
  assert.equal(after.archived, true);
  assert.equal(after.sessions.find((s) => s.name === 'wc-gap-lead').live, false, 'the achieved stop stays');
  assert.equal(after.sessions.find((s) => s.name === 'wc-gap-lead').init_gate.state, 'pending', 'the gate is not released');
  assert.equal(after.sessions.find((s) => s.name === 'wc-gap-late').live, false, 'a late launch is never live');
  assert.ok(after.cards.find((c) => c.id === 'm1').answered, 'the resolved merged card stays resolved');
  assert.ok(after.cards.find((c) => c.id === 'pv1').retracted_at, 'post-verification stays cancelled');
  assert.ok(after.package.stopped_at, 'the coordinator stop stays');
  assert.deepEqual(after.kept_files, before.kept_files);
  assert.deepEqual(after.archive, before.archive);
  assert.equal(after._archived_queue.length, 2, 'no duplicated rows');
  assert.equal(after._archived_queue.find((e) => e.id === 'q2').state, 'delivered', 'the latest exact status wins over the stale copy');
  assert.deepEqual(after.sessions[0].queue, []);
  assert.deepEqual(archive.publicQueue(after).map((row) => row.text), ['first'], 'a proven delivered row is not shown again');
});

test('an updateThread callback and a save carrying a launch callback cannot resurrect work on a closed thread', async (t) => {
  const f = await fixture(t);
  await f.confirm();
  await f.hub.updateThread(ID, (thread) => {
    thread.sessions[0].live = true;
    thread.sessions[0].queue.push(queued({ id: 'late-1', text: 'typed after' }));
    thread.cards.push({ id: 'pv2', kind: 'post_verify', state: 'running', created_at: now() });
  });
  const saved = await f.thread();
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.equal(saved._archived_queue.some((e) => e.id === 'late-1' && e.state === 'unsent'), true, 'late text lands in the private history as unsent');
  const stale = await f.thread();
  let ran = false;
  const result = await f.hub.state.save(stale, { afterDurable: () => { ran = true; } });
  assert.equal(result, null, 'a write that carries a launch callback is refused');
  assert.equal(ran, false);
});

test('handoff export evidence survives a stale save and moves only on a newer revision', async (t) => {
  const f = await fixture(t);
  const thread = await f.thread();
  thread._handoff_exports = { e1: { resolved: false, staged: 'a.json' } };
  thread._handoff_export_revision = 2;
  await f.hub.save(thread);
  const stale = await f.thread();
  stale._handoff_exports = {};
  stale._handoff_export_revision = 2;
  await f.hub.save(stale);
  assert.deepEqual((await f.thread())._handoff_exports, { e1: { resolved: false, staged: 'a.json' } });
  const older = await f.thread();
  older._handoff_exports = { e1: { resolved: true } };
  older._handoff_export_revision = 1;
  await f.hub.save(older);
  assert.equal((await f.thread())._handoff_exports.e1.resolved, false);
  const explicit = await f.thread();
  explicit._handoff_exports = { e1: { resolved: true, staged: 'a.json' } };
  explicit._handoff_export_revision = 3;
  await f.hub.save(explicit);
  const final = await f.thread();
  assert.equal(final._handoff_exports.e1.resolved, true);
  assert.equal(final._handoff_export_revision, 3);
});

test('only an explicit exact new incarnation reopens a closed thread; the old confirmation is replay-rejected', async (t) => {
  const f = await fixture(t);
  const first = await f.thread();
  const oldIncarnation = archive.incarnationOf(first);
  await f.confirm();
  await f.drain();
  // Unarchiving without the new incarnation is a stale copy.
  const bare = await f.thread();
  bare.archived = false; delete bare._archive_operation;
  await f.hub.save(bare);
  assert.equal((await f.thread()).archived, true);
  // The same incarnation is not new.
  const same = await f.thread();
  same.archived = false; delete same._archive_operation; same._archive_incarnation = oldIncarnation;
  await f.hub.save(same);
  assert.equal((await f.thread()).archived, true);
  // The explicit reopen: a fresh opaque incarnation, no operation, not archived.
  const reopened = await f.thread();
  const retire = archive.reopen(reopened);
  assert.equal(retire.archive_operation_id, (await f.thread())._archive_operation.operation_id);
  assert.equal(retire.archive_incarnation, oldIncarnation);
  assert.notEqual(retire.next_incarnation, oldIncarnation);
  reopened.archived = false; delete reopened.archived_at;
  await f.hub.save(reopened);
  const now2 = await f.thread();
  assert.equal(now2.archived, false);
  assert.equal(archive.incarnationOf(now2), retire.next_incarnation);
  assert.deepEqual(archive.publicQueue(now2), [], 'the private history is not shown on an active thread');
  const replay = await f.confirm({ incarnation: oldIncarnation });
  assert.equal(replay.status, 409, 'the old confirmation cannot close the reopened thread');
});

// ---- (3) Late evidence and dispatch fences ----------------------------------------------------------

test('late receipt evidence matches the exact admitted identity and delivers nothing', async (t) => {
  const f = await fixture(t, { sessions: [lead({ queue: [queued({ id: 'qa', text: 'sent A', submit_id: 'sa', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } }), queued({ id: 'qb', text: 'sent B', submit_id: 'sb', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } })] })] });
  await f.confirm();
  let thread = await f.thread();
  assert.deepEqual(thread._archived_queue.map((e) => e.state), ['uncertain', 'uncertain']);
  const calls = f.machine.calls.length;
  // A foreign identity changes nothing.
  assert.deepEqual(await f.hub.event({ thread_id: ID, session: 'wc-gap-lead', type: 'turn-ended', delivery_id: 'd1', submission: { id: 'unknown', state: 'done' } }).then((r) => Boolean(r)), true);
  assert.deepEqual((await f.thread())._archived_queue.map((e) => e.state), ['uncertain', 'uncertain']);
  await f.hub.event({ thread_id: ID, session: 'wc-gap-lead', type: 'turn-ended', delivery_id: 'd2', submission: { id: 'sa', state: 'done' } });
  thread = await f.thread();
  assert.equal(thread._archived_queue.find((e) => e.id === 'qa').state, 'delivered');
  assert.equal(thread._archived_queue.find((e) => e.id === 'qb').state, 'uncertain');
  assert.deepEqual(archive.publicQueue(thread).map((row) => [row.text, row.state]), [['sent B', 'uncertain']]);
  assert.equal(f.machine.calls.slice(calls).some((c) => /submit|lead-input/.test(c.path)), false, 'nothing was delivered');
});

test('the final machine receipts turn uncertain rows into proven delivered or proven unsent', async (t) => {
  const f = await fixture(t, { sessions: [lead({ queue: [queued({ id: 'qa', text: 'A', submit_id: 'sa', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } }), queued({ id: 'qb', text: 'B', submit_id: 'sb', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } }), queued({ id: 'qc', text: 'C', submit_id: 'sc', _lead_input: { state: 'possible_dispatch', session: 'wc-gap-lead', protocol: 'enrolled' } })] })] });
  const original = f.hub.call.bind(f.hub);
  f.hub.call = async (machine, suffix, ...rest) => {
    const match = /\/v1\/lead-input\/[^/]+\/receipts\/([^/]+)$/.exec(suffix);
    if (match) return { s_a: null, sa: { disposition: 'accepted' }, sb: { disposition: 'absent' } }[match[1]] || { disposition: 'buffered' };
    return original(machine, suffix, ...rest);
  };
  await f.confirm();
  await f.drain();
  const thread = await f.thread();
  assert.deepEqual(Object.fromEntries(thread._archived_queue.map((e) => [e.id, e.state])), { qa: 'delivered', qb: 'unsent', qc: 'uncertain' });
  assert.deepEqual(archive.publicQueue(thread).map((row) => [row.text, row.state]), [['B', 'unsent'], ['C', 'uncertain']]);
});

test('input is refused at its own fence when Archive commits after the awaited setup', async (t) => {
  const f = await fixture(t, { sessions: [lead({ turn_ended: true, pane_generation: 1, session_instance: 'wc-gap-lead', account: null, _lead_input_enrollment: { state: 'committed' }, queue: [queued({ id: 'qs', text: 'hello' })] })] });
  f.machine.leadInputs.set('wc-gap-lead', { receipts: new Map(), status: { protocol: 1, enrolled: true, account: null, pane_generation: 1, session_instance: 'wc-gap-lead', turn_id: null, idle_boundary: 'b1' } });
  const stale = await f.thread();
  await f.confirm();
  const sessions = require('../app/sessions.js');
  const before = f.machine.calls.length;
  await sessions.deliver(f.hub, stale, stale.sessions[0]);
  assert.equal(f.machine.calls.slice(before).some((c) => /submit/.test(c.path)), false, 'the held copy sent nothing');
  const saved = await f.thread();
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.equal(saved._archived_queue.find((e) => e.id === 'qs').state, 'unsent');
});

test('a command start held across the commit is closed from evidence and never reaches the machine', async (t) => {
  const f = await fixture(t, { thread: { cards: [{ id: 'cmd-1', kind: 'command', state: 'waiting', command: 'echo hi', does: 'x', why: 'y', session: 'wc-gap-lead', created_at: now() }] } });
  const original = f.hub.save.bind(f.hub);
  let release; let reached = false;
  const gate = new Promise((resolve) => { release = resolve; });
  f.hub.save = async (thread, ...rest) => {
    if (!reached && thread.cards?.some((c) => c.id === 'cmd-1' && c.state === 'starting')) { reached = true; await gate; }
    return original(thread, ...rest);
  };
  const press = f.hub.press(ID, 'cmd-1', { action: 'run' }).then(() => 'ok', (error) => error);
  await until(() => reached, 'held start save');
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  release();
  const outcome = await press;
  assert.equal(outcome.status, 409);
  assert.equal(f.machine.calls.some((c) => c.path === '/v1/commands/start'), false);
  const saved = await f.thread();
  assert.equal(saved.cards.find((c) => c.id === 'cmd-1').state, 'declined');
  assert.equal(saved._archived_queue.length, 0, 'no card message was queued after Archive');
});

test('a late sudo outcome is evidence on the card and sends nothing to the lead', async (t) => {
  const request = 'a'.repeat(32);
  const f = await fixture(t, { thread: { sudo_index: { [request]: 'sudo-1' }, cards: [{ id: 'sudo-1', kind: 'sudo', request_id: request, state: 'waiting', session: 'wc-gap-lead', created_at: now() }] } });
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  await require('../app/cards.js').sudoOutcome(f.hub, { request_id: request, delivery_id: 'late-sudo', state: 'ran', exit_code: 0, output: 'ok' });
  const saved = await f.thread();
  const card = saved.cards.find((c) => c.id === 'sudo-1');
  assert.equal(card.state, 'ran');
  assert.equal(card.output, 'ok');
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.equal(saved._archived_queue.length, 0);
});

test('the reusable fence refuses an irreversible send only after the commit', async (t) => {
  const f = await fixture(t);
  await archive.refuse(f.hub, ID, 'the key press');
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  await assert.rejects(archive.refuse(f.hub, ID, 'the key press'), { status: 409 });
  await assert.rejects(require('../app/sessions.js').startSession(f.hub, await f.thread(), { role: 'lead', cli: 'claude', brief: '', tier: 'top' }), { status: 409 });
});

test('preserve stays gated while an admitted private request is still being cancelled, then releases once it settles', async (t) => {
  const admission = { admission_id: 'adm-1', card_id: 'sec-1', state: 'registering', local_run_id: 'run-1', created_at: now() };
  const f = await fixture(t, { thread: { local_run_id: 'run-1', private_secret_admissions: { 'adm-1': admission }, cards: [{ id: 'sec-1', kind: 'private_secret', created_at: now() }] } });
  const secrets = require('../app/private-secrets.js');
  const original = secrets.reconcileAdmission;
  let settled = false;
  // The broker has not yet confirmed the cancellation of a request that was already registering.
  secrets.reconcileAdmission = async (hub, id, admId) => {
    if (!settled) return null;
    await hub.updateThread(id, (th) => { th.private_secret_admissions[admId].state = 'cancelled'; });
    return { state: 'cancelled' };
  };
  t.after(() => { secrets.reconcileAdmission = original; });
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  let saved = await f.thread();
  assert.equal(saved.private_secret_admissions['adm-1'].cancel_requested, true, 'the cancellation intent is saved first');
  assert.equal(f.machine.archiveConfirmed.calls.some((c) => c.step === 'preserve'), false, 'nothing is released while the broker has not answered');
  assert.ok(saved._archive_operation.pending.some((p) => p.code === 'private_secret'));
  assert.equal(saved._archive_operation.complete, false);
  settled = true;
  await archive.advance(f.hub, ID, { force: true });
  saved = await f.thread();
  assert.equal(saved._archive_operation.complete, true);
  assert.equal(f.machine.archiveConfirmed.calls.filter((c) => c.step === 'preserve').length, 1);
});

// ---- (4) Warnings from reachability, archived reads --------------------------------------------------

test('the offline warning follows the hub reachability state and the chat cache does not hide a change', async (t) => {
  const f = await fixture(t);
  const warningsOf = async () => archive.warnings(await f.thread(), { machine: f.hub.machineReachability('hub') });
  await f.hub.call('hub', '/v1/status', 'GET');
  assert.equal(f.hub.machineReachability('hub'), 'online');
  assert.equal((await warningsOf()).some((w) => /offline|not answering/.test(w)), false);
  // The conditional chat response is validated against the reachability state, not just the thread file.
  const first = await get(f.hub, `threads/${ID}/chat`);
  assert.equal(first.status, 200);
  assert.equal(first.body.thread.archive_warnings.some((w) => /offline/.test(w)), false);
  const etag = first.headers.etag;
  assert.ok(etag, 'the chat response carries a validator');
  assert.equal((await get(f.hub, `threads/${ID}/chat`, { 'if-none-match': etag })).status, 304, 'unchanged state still revalidates');
  // The machine is genuinely up here, so pin the hub's reachability answer to simulate an outage.
  const realReachability = f.hub.machineReachability.bind(f.hub);
  f.hub.machineReachability = () => 'offline';
  const flipped = await get(f.hub, `threads/${ID}/chat`, { 'if-none-match': etag });
  assert.equal(flipped.status, 200, 'a reachability change is never answered 304');
  assert.equal(flipped.body.thread.archive_warnings.some((w) => /offline or not answering/.test(w)), true);
  f.hub.machineReachability = realReachability;
  f.hub.noteMachine('hub', new Error('connect ECONNREFUSED'));
  assert.equal(f.hub.machineReachability('hub'), 'offline');
  assert.equal((await warningsOf()).some((w) => /offline or not answering/.test(w)), true);
  f.hub.noteMachine('hub', Object.assign(new Error('bad request'), { status: 400 }));
  assert.equal(f.hub.machineReachability('hub'), 'online', 'any answer means the machine is up');
  const unknown = new Hub({ stateDir: f.dir });
  assert.equal(unknown.machineReachability('elsewhere'), 'unknown');
  assert.ok(archive.warnings(await f.thread(), { machine: 'unknown' }).some((w) => /has not answered yet/.test(w)));
});

test('archived plan files read from the thread checkout while it is kept, else from the saved ref', async (t) => {
  const project = await makeTemp('archive-gaps-repo-');
  const worktree = await makeTemp('archive-gaps-wt-');
  const outside = await makeTemp('archive-gaps-out-');
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  await fs.mkdir(path.join(project, 'docs/plans/gap'), { recursive: true });
  await fs.writeFile(path.join(project, 'docs/plans/gap/PLAN.md'), 'saved ref plan');
  await fs.writeFile(path.join(project, 'docs/plans/gap/MAP.md'), 'saved ref map');
  git('add', '.'); git('commit', '-m', 'init');
  git('branch', `wc/${ID}`);
  await fs.mkdir(path.join(worktree, 'docs/plans/gap'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs/plans/gap/PLAN.md'), 'retained checkout plan');
  await fs.writeFile(path.join(outside, 'secret.md'), 'outside the checkout');
  await fs.symlink(path.join(outside, 'secret.md'), path.join(worktree, 'docs/plans/gap/MAP.md'));
  const f = await fixture(t, { thread: { project, worktree, slug: 'gap', branch: `wc/${ID}` } });
  await f.confirm();
  // Preserve has not run: the checkout is still the thread's own, so it is read first.
  assert.equal(await f.hub.archivedDocument(ID, 'PLAN.md'), 'retained checkout plan');
  assert.equal(archive.checkoutState(await f.thread()).state, 'retained');
  assert.deepEqual(await require('../app/documents.js').list(await f.thread(), f.hub), ['PLAN.md']);
  // An unsafe retained path (a symlink out of the checkout) is never read; the saved ref answers.
  assert.equal(await f.hub.archivedDocument(ID, 'MAP.md'), 'saved ref map');
  // Once the machine has removed the checkout (known removed), the saved ref is the source.
  await f.drain();
  const removed = await f.thread();
  assert.equal(archive.checkoutState(removed).state, 'removed');
  assert.equal(await f.hub.archivedDocument(ID, 'PLAN.md'), 'saved ref plan');
  // A kept checkout (reported by the machine) is read from again.
  await f.hub.updateThread(ID, (thread) => { thread._archive_operation.worktrees = [{ worktree, reason: 'dirty detached' }]; thread._archive_operation.rev += 1; });
  assert.equal(archive.checkoutState(await f.thread()).state, 'retained');
  assert.equal(await f.hub.archivedDocument(ID, 'PLAN.md'), 'retained checkout plan');
});

test('pending attachments stay readable as references in the private queue through every phase', async (t) => {
  const file = `/uploads/${ID}/123-notes.txt`;
  const f = await fixture(t, { sessions: [lead({ queue: [queued({ id: 'qf', text: `see this\n[attached: ${file}]` })] })] });
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  const pending = archive.publicQueue(await f.thread());
  assert.deepEqual(pending, [{ text: 'see this', at: pending[0].at, state: 'unsent', files: [file] }]);
  f.machine.archiveConfirmed.override = null;
  await f.drain();
  assert.deepEqual(archive.publicQueue(await f.thread())[0].files, [file]);
});

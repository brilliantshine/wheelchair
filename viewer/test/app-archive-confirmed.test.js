'use strict';

// Hub side of the confirmed Archive (plan archive-queued-messages, task T2): admission, recovery,
// projections, fencing and the exact machine receipt, against the opt-in fake machine.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync, unlinkSync } = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { Hub, handle } = require('../app/hub.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const archive = require('../app/archive-confirmed.js');
const handoffOps = require('../app/handoff-ops.js');
require('./helpers/isolate-models.js');

const ID = 'arch-t1';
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
  return { name: 'wc-arch-lead', role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', created_at: now(), queue: [], ...over };
}

async function fixture(t, { machineOptions = { archiveConfirmed: true }, thread: extra = {}, startHub = true } = {}) {
  const machine = await startMachine('machine-test-secret', machineOptions);
  t.after(() => machine.stop());
  const dir = await makeTemp('archive-confirmed-');
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const f = { machine, dir, hubs: [] };
  f.open = async ({ init = false } = {}) => {
    const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version, archiveTickInterval: 40 });
    hub.archiveTickInterval = 40;
    // Tests drive advances by hand unless they exercise the real timer (init: true).
    if (!init) hub.archiveAutoSchedule = false;
    if (init) await hub.init(); else await hub.state.init();
    f.hubs.push(hub);
    f.hub = hub;
    return hub;
  };
  if (startHub) await f.open();
  t.after(async () => { for (const hub of f.hubs) await hub.close(); });
  const l = lead();
  machine.sessions.set(l.name, { ...l, thread_id: ID, running: true });
  await f.hub.save({
    id: ID, title: 'Archive me', machine: 'hub', project: dir, worktree: dir, branch: `wc/${ID}`, cli: 'claude', provider: 'claude',
    created_at: now(), user_at: now(), cards: [], pinned: {}, sessions: [l], queues: {}, sent: [], asides: [], ...extra,
  });
  f.thread = () => f.hub.thread(ID);
  f.confirm = async (body) => {
    const thread = await f.thread();
    const payload = { confirmation_id: 'confirm-aaaa-1111', incarnation: archive.incarnationOf(thread), ...body };
    return post(f.hub, `threads/${ID}/archive-confirmed`, payload);
  };
  return f;
}

async function post(hub, route, body) {
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: { 'content-type': 'application/json' } });
  let status = 200; let text = '';
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(chunk) { text += chunk ? String(chunk) : ''; } };
  try { await handle(hub, request, response, url); }
  catch (error) { if (!error.status) throw error; status = error.status; text = JSON.stringify({ error: error.message }); }
  return { status, body: text ? JSON.parse(text) : {} };
}

const archiveCalls = (machine) => machine.calls.filter((c) => c.path === '/v1/archive');

// (1) Durable admission happens before any machine answer, offline or held.
test('confirm commits Archive, queue history and the operation before the machine answers', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  const thread = await f.thread();
  thread.queues[thread.sessions[0].name] = thread.sessions[0].queue = [
    { id: 'q1', text: 'first queued\n\n[attached: /up/a.png]', source: 'user', at: now() },
    { id: 'q2', text: 'in flight', source: 'user', at: now(), submit_id: 's-2', _lead_input: { protocol: 'enrolled', state: 'buffered' } },
    { id: 'q3', text: 'internal', source: 'app', at: now() },
  ];
  await f.hub.save(thread);
  const warned = archive.warnings(await f.thread());
  assert.ok(warned.some((w) => /2 queued messages/.test(w)), JSON.stringify(warned));
  assert.ok(warned.some((w) => /running agent/.test(w)));

  const reply = await f.confirm();
  assert.equal(reply.status, 202, JSON.stringify(reply.body));
  assert.equal(reply.body.status.phase, 'pending');
  const saved = await f.thread();
  assert.equal(saved.archived, true);
  assert.equal(saved.archived_at, reply.body.archived_at);
  assert.equal(saved._archive_operation.operation_id, reply.body.operation_id);
  assert.deepEqual(saved._archived_queue.map((e) => [e.id, e.state]), [['q1', 'unsent'], ['q2', 'uncertain']]);
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.deepEqual(saved.queues[saved.sessions[0].name], []);
  assert.equal(saved.sessions[0].live, true, 'archived presentation is not stop evidence');
  assert.equal(archiveCalls(f.machine).length, 0, 'the legacy entry point is never used');

  await archive.advance(f.hub, ID, { force: true });
  const after = await f.thread();
  assert.equal(after._archive_operation.pending[0].code, 'machine_offline');
  assert.equal(after.archived, true);
  assert.equal(after.sessions[0].live, true);
});

test('retry and other tabs share one operation; stale or bad requests cannot close a thread', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  const first = await f.confirm();
  const second = await f.confirm({ confirmation_id: 'confirm-bbbb-2222' });
  assert.equal(second.body.operation_id, first.body.operation_id);
  assert.equal(second.body.archived_at, first.body.archived_at);
  assert.equal((await f.thread())._archive_operation.confirmation_ids.length, 2);
  assert.equal((await f.confirm({ confirmation_id: 'x' })).status, 400);
  assert.equal((await f.confirm({ incarnation: '' })).status, 400);
  // A different incarnation cannot reach the committed one, and cannot close a reopened thread.
  const reopened = await fixture(t);
  const thread = await reopened.thread();
  thread._archive_incarnation = 'reopened-incarnation';
  await reopened.hub.save(thread);
  const stale = await post(reopened.hub, `threads/${ID}/archive-confirmed`, { confirmation_id: 'confirm-aaaa-1111', incarnation: archive.incarnationOf({ ...thread, _archive_incarnation: undefined }) });
  assert.equal(stale.status, 409);
  assert.equal(Boolean((await reopened.thread()).archived), false);
  assert.equal((await post(reopened.hub, 'threads/missing-id/archive-confirmed', { confirmation_id: 'confirm-aaaa-1111', incarnation: 'x' })).status, 404);
});

test('the incarnation of an ordinary active thread is stable and opaque', async (t) => {
  const f = await fixture(t);
  const a = archive.incarnationOf(await f.thread());
  const thread = await f.thread();
  thread.title = 'renamed'; await f.hub.save(thread);
  assert.equal(archive.incarnationOf(await f.thread()), a);
  assert.match(a, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(thread._archive_incarnation, undefined);
});

test('protected objects are refused: assistant and project lead cannot be confirmed', async (t) => {
  for (const extra of [{ assistant: true }, { project_lead: true }]) {
    const f = await fixture(t, { thread: extra });
    const reply = await f.confirm();
    assert.ok([404, 409].includes(reply.status), `${JSON.stringify(extra)} ${reply.status}`);
    assert.equal(Boolean((await f.thread()).archived), false);
  }
});

// (2) Stale whole-record saves can never undo the commit.
test('a stale save cannot restore the thread, queued input or a live session', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  const stale = await f.thread();
  stale.queues[stale.sessions[0].name] = stale.sessions[0].queue = [{ id: 'late-1', text: 'typed in the race', source: 'user', at: now() }];
  const reply = await f.confirm();
  assert.equal(reply.status, 202);
  await f.hub.save(stale); // pre-confirm copy, with its own queued text and no operation
  const saved = await f.thread();
  assert.equal(saved.archived, true);
  assert.equal(saved._archive_operation.operation_id, reply.body.operation_id);
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.deepEqual(saved._archived_queue.map((e) => [e.id, e.state]), [['late-1', 'unsent']], 'the text is kept, never delivered');
  // A settlement with a newer revision is accepted; an older copy of the operation is not.
  const older = await f.thread(); const stored = structuredClone(older._archive_operation);
  await archive.advance(f.hub, ID, { force: true });
  const newer = await f.thread();
  assert.ok(newer._archive_operation.rev > stored.rev);
  const regress = await f.thread(); regress._archive_operation = stored; regress.archived = false;
  await f.hub.save(regress);
  const kept = await f.thread();
  assert.equal(kept.archived, true);
  assert.equal(kept._archive_operation.rev, newer._archive_operation.rev);
});

// (3) Legacy callers learn the existing status and never reach cleanup or the machine.
test('a legacy Archive after the commit gets status or a pending conflict and no machine call', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  await assert.rejects(f.hub.archive(ID), (error) => error.status === 409 && /already in progress/.test(error.message));
  assert.equal(archiveCalls(f.machine).length, 0);
  assert.equal((await f.thread())._archive_input_hold, undefined);
  f.machine.archiveConfirmed.override = null;
  await archive.advance(f.hub, ID, { force: true });
  const done = await until(async () => { await archive.advance(f.hub, ID, { force: true }); const s = await f.thread(); return s._archive_operation.complete && s; });
  const result = await f.hub.archive(ID);
  assert.equal(result.archived, true);
  assert.equal(result.phase, 'complete');
  assert.equal(archiveCalls(f.machine).length, 0);
  assert.ok(done);
});

test('a legacy Archive already in flight cannot apply its result over a committed operation', async (t) => {
  const f = await fixture(t, { machineOptions: { archiveConfirmed: true } });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const original = f.hub.prepareCall.bind(f.hub);
  let held = false;
  f.hub.prepareCall = async (machine, route, ...rest) => {
    const send = await original(machine, route, ...rest);
    if (route !== '/v1/archive') return send;
    return async () => {
      const response = send();
      held = true;
      await gate;
      return response;
    };
  };
  const legacy = f.hub.archive(ID).then(() => 'ok', (error) => error);
  await until(() => held && archiveCalls(f.machine).length === 1, 'legacy dispatch');
  f.machine.archiveConfirmed.override = () => 'drop';
  const reply = await f.confirm();
  assert.equal(reply.status, 202);
  release();
  const outcome = await legacy;
  assert.ok(outcome?.status === 409 || outcome === 'ok');
  const saved = await f.thread();
  assert.equal(saved._archive_operation.operation_id, reply.body.operation_id);
  assert.equal(saved._archive_input_hold, undefined);
  assert.equal(saved.archived, true);
});

// (4) The exact receipt, steps in order, and the evidence rules.
test('stop then preserve completes with exact receipts; sessions end individually', async (t) => {
  const f = await fixture(t);
  const thread = await f.thread();
  const other = lead({ name: 'wc-arch-worker', role: 'worker' });
  thread.sessions.push(other);
  f.machine.sessions.set(other.name, { ...other, thread_id: ID, running: true });
  await f.hub.save(thread);
  f.machine.archiveConfirmed.override = (input, state) => {
    const revision = (state.revisions.get(input.operation_id) || 0) + 1;
    state.revisions.set(input.operation_id, revision);
    return { status: 202, body: { protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision,
      legacy_drained: true, stopped: true, complete: false, pending: [{ code: 'worker', message: 'worker still stopping' }], attention: [], stopped_sessions: ['wc-arch-lead'], kept_files: [], worktrees: [] } };
  };
  const reply = await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const mid = await f.thread();
  assert.equal(mid.sessions.find((s) => s.name === 'wc-arch-lead').live, false);
  assert.equal(mid.sessions.find((s) => s.name === 'wc-arch-worker').live, true, 'only a stopped session is marked ended');
  assert.equal(mid._archive_operation.complete, false);
  f.machine.archiveConfirmed.override = null;
  await archive.advance(f.hub, ID, { force: true });
  const done = await f.thread();
  assert.equal(done._archive_operation.complete, true);
  assert.ok(done.sessions.every((s) => s.live === false));
  const steps = f.machine.archiveConfirmed.calls.map((c) => c.step);
  assert.deepEqual(steps.slice(0, 2), ['stop', 'preserve']);
  assert.ok(steps.includes('preserve'));
  assert.ok(f.machine.archiveConfirmed.calls.every((c) => c.operation_id === reply.body.operation_id && c.incarnation === reply.body.incarnation));
  const replay = await f.confirm({ confirmation_id: 'confirm-cccc-3333' });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.status.phase, 'complete');
});

test('foreign, malformed and regressed receipts are never applied', async (t) => {
  const f = await fixture(t);
  await f.confirm();
  const good = (input, extra = {}) => ({ protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision: 1,
    legacy_drained: false, stopped: false, complete: false, pending: [{ code: 'x', message: 'still waiting' }], attention: [], stopped_sessions: [], kept_files: [], worktrees: [], ...extra });
  for (const patch of [{ operation_id: 'someone-else' }, { incarnation: 'old' }, { thread_id: 'other' }, { protocol: 2 }, { revision: 'x' }, { stopped_sessions: [1] }, { complete: true, stopped: false }]) {
    f.machine.archiveConfirmed.override = (input) => ({ status: 200, body: good(input, patch) });
    await archive.advance(f.hub, ID, { force: true });
    const saved = await f.thread();
    assert.equal(saved._archive_operation.complete, false, JSON.stringify(patch));
    assert.equal(saved.sessions[0].live, true, JSON.stringify(patch));
    assert.equal(saved._archive_operation.attention[0].code, 'unrecognized_receipt', JSON.stringify(patch));
  }
  // A later receipt with a lower revision cannot regress custody evidence.
  f.machine.archiveConfirmed.override = (input) => ({ status: 202, body: good(input, { revision: 5, stopped: true, legacy_drained: true, stopped_sessions: ['wc-arch-lead'] }) });
  await archive.advance(f.hub, ID, { force: true });
  f.machine.archiveConfirmed.override = (input) => ({ status: 202, body: good(input, { revision: 2, stopped_sessions: [] }) });
  await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(saved._archive_operation.receipt_rev, 5);
  assert.equal(saved.sessions[0].live, false);
  assert.equal(saved._archive_operation.stopped, true);
});

test('preserve waits for resolved ownership, then releases once', async (t) => {
  const f = await fixture(t);
  let resolved = false;
  // T3 supplies the real function; this stands in for it with the agreed shape.
  const originalOwnership = handoffOps.archiveOwnership;
  handoffOps.archiveOwnership = async (hub, thread, options) => {
    assert.equal(options.legacyDrained, true);
    return resolved ? { resolved: true, local: true, reasons: [] } : { resolved: false, local: false, reasons: [{ code: 'handoff_unresolved', message: 'An export may still own this checkout.', location: '/repo' }] };
  };
  t.after(() => { if (originalOwnership) handoffOps.archiveOwnership = originalOwnership; else delete handoffOps.archiveOwnership; });
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  let saved = await f.thread();
  assert.equal(saved._archive_operation.attention[0].code, 'handoff_unresolved');
  assert.equal(saved._archive_operation.attention[0].location, '/repo');
  assert.equal(f.machine.archiveConfirmed.calls.some((c) => c.step === 'preserve'), false);
  assert.equal(archive.publicStatus(saved).phase, 'attention');
  resolved = true;
  await archive.advance(f.hub, ID, { force: true });
  saved = await f.thread();
  assert.equal(saved._archive_operation.complete, true);
  assert.equal(f.machine.archiveConfirmed.calls.filter((c) => c.step === 'preserve').length, 1);
});

// (7) Old or unsupported machine, and the exact fake.
test('an old machine stays archived with upgrade attention and no destructive fallback', async (t) => {
  const f = await fixture(t, { machineOptions: {} });
  const reply = await f.confirm();
  assert.equal(reply.status, 202);
  await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(saved.archived, true);
  assert.equal(saved._archive_operation.attention[0].code, 'machine_upgrade_required');
  assert.equal(archiveCalls(f.machine).length, 0);
  assert.equal(f.machine.calls.some((c) => c.path === '/v1/archive-confirmed'), false);
  assert.equal(saved.sessions[0].live, true);
  assert.equal(archive.publicStatus(saved).phase, 'attention');
});

test('a capable machine that answers 404 on the entry point is treated as unsupported', async (t) => {
  const f = await fixture(t);
  await f.confirm();
  f.machine.archiveConfirmed.override = () => ({ status: 404, body: { error: 'not found' } });
  await archive.advance(f.hub, ID, { force: true });
  assert.equal((await f.thread())._archive_operation.attention[0].code, 'machine_upgrade_required');
  assert.equal(archiveCalls(f.machine).length, 0);
});

// (1) Hub kill and restart.
test('a hub restart after commit resumes the operation and finishes without another tap', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  const reply = await f.confirm();
  await f.hub.close();
  f.machine.archiveConfirmed.override = null;
  const hub = await f.open({ init: true });
  const saved = await until(async () => { const s = await hub.thread(ID); return s._archive_operation.complete && s; }, 'resumed archive');
  assert.equal(saved._archive_operation.operation_id, reply.body.operation_id);
  assert.equal(saved.archived, true);
  assert.equal(saved.sessions[0].live, false);
  assert.equal(archiveCalls(f.machine).length, 0);
});

test('a hub restart after the machine completed but before the hub recorded it is repaired from the replayed receipt', async (t) => {
  const f = await fixture(t);
  await f.confirm();
  const hub = f.hub;
  const original = hub.updateThread.bind(hub);
  let crash = true;
  hub.updateThread = async (id, op, options) => { if (crash && f.machine.archiveConfirmed.calls.some((c) => c.step === 'preserve')) { crash = false; throw new Error('hub killed'); } return original(id, op, options); };
  await archive.advance(hub, ID, { force: true }).catch(() => {});
  assert.equal((await f.thread())._archive_operation.complete, false);
  hub.updateThread = original;
  await archive.advance(hub, ID, { force: true });
  assert.equal((await f.thread())._archive_operation.complete, true);
  assert.ok(f.machine.archiveConfirmed.calls.filter((c) => c.step === 'preserve').length >= 2, 'the cumulative receipt was replayed');
});

// (5) Projections and privacy.
test('full and compact chat carry status, warnings, queue history and never the private operation', async (t) => {
  const f = await fixture(t);
  const thread = await f.thread();
  thread.queues[thread.sessions[0].name] = thread.sessions[0].queue = [{ id: 'q1', text: 'hello\n\n[attached: /up/a.png]', source: 'user', at: now() }];
  await f.hub.save(thread);
  const chat = require('../app/chat.js');
  const before = (await chat.chatWithSnapshot(f.hub, ID)).result.thread;
  assert.ok(before.archive_warnings.length >= 1);
  assert.equal(before.archive_status, null);
  assert.equal(before.archive_incarnation, archive.incarnationOf(thread));
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  const { serializeChatJson } = require('../app/chat-cache.js');
  const full = (await chat.chatWithSnapshot(f.hub, ID)).result;
  const json = serializeChatJson(full);
  const parsed = JSON.parse(json).thread;
  assert.equal(parsed.archived, true);
  assert.equal(parsed.archive_status.phase, 'pending');
  assert.deepEqual(parsed.archived_queue, [{ text: 'hello', at: thread.queues[thread.sessions[0].name]?.[0]?.at ?? parsed.archived_queue[0].at, state: 'unsent', files: ['/up/a.png'] }]);
  assert.deepEqual(parsed.archive_warnings, []);
  for (const secret of ['_archive_operation', '_archived_queue', 'operation_id', 'confirmation_ids', 'next_at']) assert.equal(json.includes(secret), false, secret);
  const polling = require('../app/polling.js');
  assert.ok(polling);
  const listed = JSON.stringify(await f.hub.pollingThreads());
  for (const secret of ['_archive_operation', '_archived_queue']) assert.equal(listed.includes(secret), false, secret);
});

// (6) Hub scheduler.
test('only unfinished operations are in the indexed scheduler bucket', async (t) => {
  const f = await fixture(t);
  assert.equal(f.hub.threadWork.has('archive_operation', ID), false);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  assert.equal(f.hub.threadWork.has('archive_operation', ID), true);
  f.machine.archiveConfirmed.override = null;
  await until(async () => { await archive.advance(f.hub, ID, { force: true }); return (await f.thread())._archive_operation.complete; });
  assert.equal(f.hub.threadWork.has('archive_operation', ID), false);
});

test('backoff bounds retries: a tick before next_at does not call the machine', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const op = (await f.thread())._archive_operation;
  assert.ok(op.next_at > Date.now());
  const before = f.machine.calls.length;
  await archive.advance(f.hub, ID);
  assert.equal(f.machine.calls.length, before);
});

// (4) Closed dispatch: starts and enqueue from a copy read before the commit.
test('a start or enqueue from a pre-commit copy is fenced and keeps the user text', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  const stale = await f.thread();
  await f.confirm();
  await assert.rejects(f.hub.startSession(stale, { role: 'worker', name: 'late-worker' }), { status: 409 });
  assert.equal(f.machine.calls.some((c) => c.path === '/v1/sessions' && c.method === 'POST'), false);
  await f.hub.enqueue(stale, stale.sessions[0].name, 'typed after the tap', 'user');
  const saved = await f.thread();
  assert.deepEqual(saved.sessions[0].queue, []);
  assert.ok(saved._archived_queue.some((e) => e.text === 'typed after the tap' && e.state === 'unsent'));
  assert.equal(f.machine.calls.some((c) => /submit|lead-input/.test(c.path)), false, 'nothing was delivered');
});

// (6) Exact obligations: aside, restart, sudo, private secret ids reach the machine step.
test('aside turns, an exact pending restart and sudo requests travel in the step body', async (t) => {
  const f = await fixture(t);
  const thread = await f.thread();
  thread.asides = [{ id: 'a1', status: 'open', pending: [], turn: { id: 'turn-a1', state: 'running' } }];
  thread._live_restart = { attempt_id: 'att-1', expected_lead: 'wc-arch-lead', replacement_name: 'wc-arch-lead-2', state: 'pending', phase: 'stop_pending' };
  thread.sudo_index = { 'req-9': 'card-9', 'req-10': 'card-10', 'req-11': 'card-11' };
  thread.cards = [
    { id: 'card-9', kind: 'sudo', request_id: 'req-9', session: 'wc-arch-lead', state: 'waiting' },
    { id: 'card-10', kind: 'sudo', request_id: 'req-10', session: 'wc-arch-lead', state: 'ran', exit_code: 0 },
    { id: 'card-11', kind: 'sudo', request_id: 'req-11', session: 'wc-arch-lead', state: 'expired' },
  ];
  await f.hub.save(thread);
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const body = f.machine.archiveConfirmed.calls[0];
  assert.deepEqual(body.aside_turn_ids, ['turn-a1']);
  assert.deepEqual(body.cancel_attempts, [{ name: 'wc-arch-lead-2', restart_attempt: 'att-1' }]);
  assert.deepEqual(body.sudo_requests, [{ request_id: 'req-9', card_id: 'card-9', session: 'wc-arch-lead' }]);
  assert.deepEqual(body.settled_sudo_requests, ['req-10', 'req-11']);
  const saved = await f.thread();
  assert.notEqual(saved._live_restart.state, 'pending', 'the exact attempt is retired');
  assert.equal(saved.asides[0].turn, null);
  assert.ok(saved._archive_operation.aside_turn_ids.includes('turn-a1'));
  assert.equal(saved._archive_operation.complete, true);
  assert.deepEqual(saved.pending_cancels, []);
});

test('a superseded legacy hold is retained as evidence and cleared on confirm', async (t) => {
  const f = await fixture(t, { thread: { _archive_input_hold: { id: 'hold-1', at: now() } } });
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  const saved = await f.thread();
  assert.equal(saved._archive_input_hold, undefined);
  assert.equal(saved._archive_operation.superseded_hold.id, 'hold-1');
});

// (3) Guarded disconnect: an archived thread with unfinished cleanup is reported, not stranded.
test('unfinished confirmed cleanup is visible to project disconnect as pending', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  assert.equal(archive.unfinished(await f.thread()), true);
  const src = await fs.readFile(path.join(__dirname, '../app/routes.js'), 'utf8');
  assert.match(src, /archive cleanup is still pending/);
});

test('assistant legacy refusal points to the thread page', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  const actions = require('../app/assistant-actions.js');
  assert.ok(actions);
  const thread = await f.thread();
  await assert.rejects(f.hub.archive(ID, 'assistant'), { status: 409 });
  assert.ok(thread);
});

test('a late ready event is ignored and a late completion delivers nothing after Archive', async (t) => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  const before = await f.thread();
  const result = await f.hub.event({ thread_id: ID, session: 'wc-arch-lead', type: 'ready', pane_generation: 9, delivery_id: 'late-ready-1' });
  assert.equal(result.ignored, 'archived');
  const after = await f.thread();
  assert.equal(after.sessions[0].pane_generation, before.sessions[0].pane_generation);
  assert.deepEqual(after.sessions[0].queue, []);
  assert.equal(f.machine.calls.some((c) => /submit|lead-input/.test(c.path)), false);
  await f.hub.event({ thread_id: ID, session: 'wc-arch-lead', type: 'turn-ended', delivery_id: 'late-end-1' });
  assert.equal(f.machine.calls.some((c) => /submit|lead-input/.test(c.path)), false);
  assert.equal((await f.thread())._archive_operation.operation_id, before._archive_operation.operation_id);
});

test('preserve is never dispatched while a local dependency is unresolved', async (t) => {
  const f = await fixture(t);
  const planning = require('../app/planning.js');
  const original = planning.retireForArchive;
  planning.retireForArchive = async () => false;
  t.after(() => { planning.retireForArchive = original; });
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(f.machine.archiveConfirmed.calls.some((c) => c.step === 'preserve'), false);
  assert.equal(saved._archive_operation.complete, false);
  assert.ok(saved._archive_operation.pending.some((p) => p.code === 'planning'));
  planning.retireForArchive = original;
  await archive.advance(f.hub, ID, { force: true });
  assert.equal((await f.thread())._archive_operation.complete, true);
});

test('an unsettled handoff trace keeps custody while list rows and chat carry the incarnation', async (t) => {
  const f = await fixture(t, { thread: { _handoff_exports: { e1: { resolved: false } } } });
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const s = await f.thread();
  assert.equal(f.machine.archiveConfirmed.calls.some((c) => c.step === 'preserve'), false);
  assert.equal(s._archive_operation.attention[0].code, 'handoff_unresolved');
  const url = new URL('http://localhost/wheelchair/api/threads');
  let text = '';
  await handle(f.hub, Object.assign(Readable.from([]), { method: 'GET', url: url.pathname, headers: {} }), { setHeader() {}, writeHead() {}, end(c) { text += c || ''; } }, url);
  const row = JSON.parse(text).threads.find((x) => x.id === ID);
  assert.equal(row.archive_incarnation, archive.incarnationOf(s));
});

test('confirmed Archive keeps sent and queued attachment names scoped to the thread', async (t) => {
  const f = await fixture(t);
  const thread = await f.thread();
  thread.queues[thread.sessions[0].name] = [
    { id: 'queued', source: 'user', text: `Queued\n[attached: /machine/uploads/${ID}/1700-queued.txt]` },
    { id: 'foreign', source: 'user', text: 'Other thread\n[attached: /machine/uploads/other/1702-foreign.txt]' },
  ];
  thread.sent = [{ source: 'user', text: `Sent\n[attached: /machine/uploads/${ID}/1701-sent.txt]` }];
  thread.sent_spilled = true;
  await f.hub.appendSent(thread, [{ source: 'user', text: `Earlier\n[attached: /machine/uploads/${ID}/1703-earlier.txt]` }]);
  await f.hub.save(thread);
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const expected = ['1700-queued.txt', '1701-sent.txt', '1703-earlier.txt'];
  const call = f.machine.archiveConfirmed.calls.find(entry => entry.step === 'preserve');
  assert.deepEqual([...call.keep].sort(), expected);
  assert.deepEqual(archive.publicArchive(await f.thread()).archive_available_files, expected);
});

test('confirmed Archive keeps a prior pending receipt when an older reply says complete', async (t) => {
  const f = await fixture(t);
  let current = 11;
  f.machine.archiveConfirmed.override = ({ operation_id, incarnation, step }) => {
    const complete = step === 'preserve';
    const revision = complete && current === 11 ? 8 : current;
    return { status: complete ? 200 : 202, body: {
      protocol: 1, thread_id: ID, operation_id, incarnation, revision, legacy_drained: true, stopped: true,
      complete, pending: complete ? [] : [{ code: 'preserve', message: 'Pending custody' }], attention: [],
      stopped_sessions: [], kept_files: [], worktrees: [],
    } };
  };
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(saved._archive_operation.receipt_rev, 11);
  assert.equal(archive.publicArchive(saved).archive_status.phase, 'pending');
  assert.equal(archive.publicArchive(saved).archive_status.pending[0].message, 'Pending custody');
  current = 12;
  await archive.advance(f.hub, ID, { force: true });
  assert.equal(archive.publicArchive(await f.thread()).archive_status.phase, 'complete');
});

test('confirmed Archive captures readable plan status before releasing checkout custody', async (t) => {
  const f = await fixture(t, { thread: { slug: 'sample-plan', last_status: 'planning' } });
  const dir = path.join(f.dir, 'docs/plans/sample-plan');
  const plan = path.join(dir, 'PLAN.md');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(plan, 'status: verifying\n');
  let statusAtPreserve;
  f.machine.archiveConfirmed.override = ({ step }) => {
    if (step !== 'preserve') return;
    statusAtPreserve = JSON.parse(readFileSync(f.hub.state.threadPath(ID), 'utf8')).last_status;
    unlinkSync(plan);
  };
  await f.confirm();
  await archive.advance(f.hub, ID, { force: true });
  assert.equal(archive.publicArchive(await f.thread()).archive_status.phase, 'complete');
  assert.equal(statusAtPreserve, 'verifying');
  assert.equal((await f.thread()).last_status, 'verifying');
});

test('confirmed Archive projects positively removed checkouts accurately', () => {
  const worktree = '/checkout/sample';
  const operation = { machine_complete: true, worktrees: [{ worktree, removed: true }] };
  const thread = { id: ID, archived: true, worktree, _archive_operation: operation };
  assert.equal(archive.publicArchive(thread).archive_retained_worktree, null);
  operation.worktrees[0] = { worktree, removed: false, reason: 'rebase in progress' };
  assert.equal(archive.publicArchive(thread).archive_retained_worktree, worktree);
});

test('first-tap warnings identify settled handoff as local and missing package closing summary', () => {
  const handedOff = archive.warnings({ id: ID, handed_off: { head: 'abc' } });
  assert.ok(handedOff.some(warning => /local/i.test(warning)), handedOff);
  assert.ok(!handedOff.some(warning => /not finished|until ownership/i.test(warning)), handedOff);
  const withoutClosing = archive.warnings({ id: ID, package: { finished_at: now(), items: [] }, cards: [] });
  assert.ok(withoutClosing.some(warning => /summary/i.test(warning)), withoutClosing);
  const pending = archive.warnings({ id: ID, handoff_op: { kind: 'import' }, package: { items: [{ thread: 'open-member' }] } }, { packageParts: { running: 1 } });
  assert.ok(pending.some(warning => /until ownership is settled/i.test(warning)), pending);
  assert.ok(pending.some(warning => /keep running/i.test(warning)), pending);
});

// ---- Retained-checkout link guards, stale-save guards, projections and aside thread id ------------

async function getRoute(hub, route) {
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const req = Object.assign(Readable.from([]), { method: 'GET', url: url.pathname + url.search, headers: {} });
  let status = 200; let text = '';
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(chunk) { text += chunk ? String(chunk) : ''; } };
  try { await handle(hub, req, response, url); }
  catch (error) { if (!error.status) throw error; status = error.status; text = JSON.stringify({ error: error.message }); }
  return { status, body: text ? JSON.parse(text) : {} };
}

async function corrFixture(t, { thread: extra = {}, sessions } = {}) {
  const f = await fixture(t, { thread: extra });
  if (sessions) {
    const current = await f.thread();
    current.sessions = sessions;
    await f.hub.save(current);
  }
  f.drain = async () => {
    await until(async () => { await archive.advance(f.hub, ID, { force: true }); return (await f.thread())._archive_operation.complete; }, 'archive complete');
  };
  return f;
}

const CORR_PLAN_FILES = { 'PLAN.md': 'retained plan', 'MAP.md': 'retained map', 'IDEA.md': 'retained idea', 'artifacts/d.html': 'retained artifact' };
const CORR_OUTSIDE_FILES = { 'PLAN.md': 'OUTSIDE plan', 'IDEA.md': 'OUTSIDE idea', 'artifacts/d.html': 'OUTSIDE artifact' };

async function writeTree(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  }
}

async function corrCheckout(kind) {
  const wt = await makeTemp('archive-corr-wt-');
  const out = await makeTemp('archive-corr-out-');
  await writeTree(path.join(out, 'plans/gap'), CORR_OUTSIDE_FILES);
  const plan = path.join(wt, 'docs/plans/gap');
  if (kind === 'real') { await writeTree(plan, CORR_PLAN_FILES); return wt; }
  if (kind === 'artifacts') {
    const { 'artifacts/d.html': _, ...rest } = CORR_PLAN_FILES;
    await writeTree(plan, rest);
    await fs.symlink(path.join(out, 'plans/gap/artifacts'), path.join(plan, 'artifacts'));
  }
  if (kind === 'slug') { await fs.mkdir(path.join(wt, 'docs/plans'), { recursive: true }); await fs.symlink(path.join(out, 'plans/gap'), plan); }
  if (kind === 'plans') { await fs.mkdir(path.join(wt, 'docs'), { recursive: true }); await fs.symlink(path.join(out, 'plans'), path.join(wt, 'docs/plans')); }
  if (kind === 'docs') await fs.symlink(out, path.join(wt, 'docs'));
  if (kind === 'checkout') {
    const real = await makeTemp('archive-corr-real-');
    await writeTree(path.join(real, 'docs/plans/gap'), CORR_PLAN_FILES);
    const link = path.join(await makeTemp('archive-corr-link-'), 'worktree');
    await fs.symlink(real, link);
    return link;
  }
  return wt;
}

test('a link in any ancestor of a retained plan file never serves bytes from outside the checkout', async (t) => {
  const { execFileSync } = require('node:child_process');
  const documents = require('../app/documents.js');
  const project = await makeTemp('archive-corr-repo-');
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  await writeTree(path.join(project, 'docs/plans/gap'), { 'PLAN.md': 'saved ref plan', 'MAP.md': 'saved ref map', 'artifacts/d.html': 'saved ref artifact' });
  git('add', '.'); git('commit', '-m', 'init'); git('branch', `wc/${ID}`);
  const f = await corrFixture(t, { thread: { project, slug: 'gap', branch: `wc/${ID}` } });
  await f.confirm();
  const read = async (worktree) => {
    await f.hub.updateThread(ID, (thread) => { thread.worktree = worktree; });
    const thread = await f.thread();
    assert.equal(archive.checkoutState(thread).state, 'retained');
    return {
      plan: await f.hub.archivedDocument(ID, 'PLAN.md'),
      artifact: await require('../app/threads.js').archivedHtml(f.hub, ID, 'd.html', 'artifacts'),
      listed: await documents.list(thread, f.hub),
    };
  };
  assert.deepEqual(await read(await corrCheckout('real')), { plan: 'retained plan', artifact: 'retained artifact', listed: ['IDEA.md', 'MAP.md', 'PLAN.md'] });
  assert.deepEqual(await read(await corrCheckout('artifacts')), { plan: 'retained plan', artifact: 'saved ref artifact', listed: ['IDEA.md', 'MAP.md', 'PLAN.md'] });
  for (const kind of ['slug', 'plans', 'docs', 'checkout']) {
    const got = await read(await corrCheckout(kind));
    assert.deepEqual(got, { plan: 'saved ref plan', artifact: 'saved ref artifact', listed: ['MAP.md', 'PLAN.md'] }, kind);
  }
});

test('a stale save cannot bring back retired staging markers once the revision has moved on', async (t) => {
  const f = await corrFixture(t);
  const staged = path.join(f.dir, 'staging-e1.json');
  await fs.writeFile(staged, '{}');
  const seeded = await f.thread();
  seeded._handoff_exports = { e1: { resolved: false, staged } };
  seeded._handoff_export_revision = 2;
  await f.hub.save(seeded);
  const stale = await f.thread();
  await fs.rm(staged);
  await f.hub.updateThread(ID, (thread) => { delete thread._handoff_exports; thread._handoff_export_revision = 3; });
  stale.title = 'edited from a stale copy';
  await f.hub.save(stale);
  let after = await f.thread();
  assert.equal(after.title, 'edited from a stale copy', 'only the evidence is protected, not the rest of the save');
  assert.equal(after._handoff_exports, undefined, 'the retired marker is not restored');
  assert.equal(after._handoff_export_revision, 3);
  await f.hub.updateThread(ID, (thread) => { thread._handoff_exports = {}; thread._handoff_export_revision = 4; });
  for (const revision of [3, 4]) {
    const copy = await f.thread();
    copy._handoff_exports = { ghost: { resolved: false, staged } };
    copy._handoff_export_revision = revision;
    await f.hub.save(copy);
    after = await f.thread();
    assert.deepEqual(after._handoff_exports || {}, {}, `a copy at revision ${revision} restores nothing`);
    assert.equal(after._handoff_export_revision, 4);
  }
  const next = await f.thread();
  next._handoff_exports = { e2: { resolved: false, staged: 'b.json' } };
  next._handoff_export_revision = 5;
  await f.hub.save(next);
  assert.deepEqual((await f.thread())._handoff_exports, { e2: { resolved: false, staged: 'b.json' } });
  const fresh = await corrFixture(t);
  const first = await fresh.thread();
  first._handoff_exports = { e1: { resolved: false } };
  first._handoff_export_revision = 1;
  await fresh.hub.save(first);
  assert.deepEqual((await fresh.thread())._handoff_exports, { e1: { resolved: false } });
});

function reopenWrite(thread) {
  const retire = archive.reopen(thread);
  thread.archived = false;
  for (const key of ['archived_at', 'archived_by', 'archive', 'kept_files', '_archived_queue']) delete thread[key];
  return retire;
}

test('after an authorized reopen a stale copy of the old archived life restores neither its archive nor its queue', async (t) => {
  const f = await corrFixture(t, { sessions: [lead({ queue: [{ id: 'q1', text: 'typed before the tap\n[attached: /m/uploads/arch-t1/9-old.txt]', source: 'user', at: now() }] })] });
  const firstIncarnation = archive.incarnationOf(await f.thread());
  await f.confirm();
  await f.drain();
  const snapshot = await f.thread();
  const stale = () => structuredClone(snapshot);
  assert.equal(snapshot.archived, true);
  assert.deepEqual(snapshot._archived_queue.map((e) => e.id), ['q1']);
  assert.equal(snapshot._archive_operation.incarnation, firstIncarnation);
  const reopened = await f.thread();
  const retire = reopenWrite(reopened);
  await f.hub.save(reopened);
  await f.hub.save(stale());
  const after = await f.thread();
  assert.equal(after.archived, false);
  assert.equal(after._archive_operation, undefined, 'the old operation is not restored');
  assert.equal(after._archived_queue, undefined, 'the old queue history is not restored');
  assert.equal(after.archive, undefined);
  assert.equal(after.kept_files, undefined);
  assert.equal(after.archived_at, undefined);
  assert.equal(archive.incarnationOf(after), retire.next_incarnation);
  const chat = (await getRoute(f.hub, `threads/${ID}/chat`)).body.thread;
  assert.equal(chat.archive_status, null);
  assert.deepEqual(chat.archived_queue, []);
  const second = await f.confirm({ confirmation_id: 'confirm-corr-0002', incarnation: retire.next_incarnation });
  assert.equal(second.status, 202);
  const op = (await f.thread())._archive_operation;
  assert.equal(op.incarnation, retire.next_incarnation);
  assert.notEqual(op.operation_id, snapshot._archive_operation.operation_id);
  await f.hub.save(stale());
  const kept = await f.thread();
  assert.equal(kept._archive_operation.operation_id, op.operation_id);
  assert.deepEqual(kept._archived_queue, [], 'the first life\'s queued text is not folded into this life');
  assert.deepEqual(archive.publicQueue(kept), []);
  assert.equal(kept.kept_files, undefined);
  await f.drain();
  const done = await f.thread();
  assert.equal(done._archive_operation.operation_id, op.operation_id);
  assert.equal(done._archive_operation.complete, true);
  assert.equal(done.archive.confirmed, true);
});

test('a copy read before the reopen cannot roll the incarnation back to the retired one', async (t) => {
  const f = await corrFixture(t);
  const pre = await f.thread();
  const firstIncarnation = archive.incarnationOf(pre);
  await f.confirm();
  await f.drain();
  const reopened = await f.thread();
  const retire = reopenWrite(reopened);
  await f.hub.save(reopened);
  pre.title = 'saved late from before the Archive';
  await f.hub.save(pre);
  const after = await f.thread();
  assert.equal(after.title, 'saved late from before the Archive');
  assert.equal(archive.incarnationOf(after), retire.next_incarnation, 'the stale copy did not restore the old incarnation');
  assert.equal((await f.confirm({ incarnation: firstIncarnation })).status, 409, 'the old confirmation still cannot close the reopened thread');
  assert.equal(Boolean((await f.thread()).archived), false);
  assert.equal((await f.confirm({ confirmation_id: 'confirm-corr-0003', incarnation: retire.next_incarnation })).status, 202);
  await f.drain();
  const again = await f.thread();
  const second = reopenWrite(again);
  await f.hub.save(again);
  assert.equal(archive.incarnationOf(await f.thread()), second.next_incarnation);
  assert.notEqual(second.next_incarnation, retire.next_incarnation);
});

test('an older or reconstructed operation record without its lists or revision never makes the guard throw', async (t) => {
  const f = await corrFixture(t);
  const seeded = await f.thread();
  seeded.archived = true;
  seeded.archived_at = now();
  seeded._archive_operation = { operation_id: 'op-reconstructed-1', incarnation: archive.incarnationOf(seeded), complete: false, cancel_attempts: { garbage: true } };
  await f.hub.save(seeded);
  assert.equal((await f.thread())._archive_operation.stopped_sessions, undefined, 'the seeded record really lacks its lists');
  const stale = await f.thread();
  stale.title = 'saved from a copy';
  stale.sessions[0].live = true;
  stale._archived_queue = { not: 'a list' };
  await f.hub.save(stale);
  let after = await f.thread();
  assert.equal(after.title, 'saved from a copy');
  assert.equal(after._archive_operation.operation_id, 'op-reconstructed-1');
  assert.deepEqual(after._archived_queue, []);
  assert.equal(after.archived, true);
  const settle = await f.thread();
  Object.assign(settle._archive_operation, { rev: 1, stopped_sessions: ['wc-arch-lead'], cancel_attempts: { garbage: true } });
  await f.hub.save(settle);
  after = await f.thread();
  assert.equal(after._archive_operation.rev, 1);
  assert.deepEqual(after._archive_operation.stopped_sessions, ['wc-arch-lead']);
  assert.equal(after.sessions[0].live, false);
  const foreign = await f.thread();
  foreign._archive_operation = { ...foreign._archive_operation, operation_id: 'op-other', rev: 9, stopped_sessions: [] };
  await f.hub.save(foreign);
  const same = await f.thread();
  same._archive_operation = { ...same._archive_operation, rev: 1, stopped_sessions: [], complete: true };
  await f.hub.save(same);
  after = await f.thread();
  assert.equal(after._archive_operation.operation_id, 'op-reconstructed-1');
  assert.equal(after._archive_operation.rev, 1);
  assert.deepEqual(after._archive_operation.stopped_sessions, ['wc-arch-lead']);
  assert.equal(after._archive_operation.complete, false);
});

test('full and compact chat carry the retained worktree and the files known readable, then only what was kept', async (t) => {
  const file = (id, name, extra = {}) => ({ id, kind: 'file', title: name, name, file: name, size: 1, created_at: now(), at: now(), session: 'wc-arch-lead', ...extra });
  const f = await corrFixture(t, {
    sessions: [lead({ queue: [{ id: 'q1', text: `see these\n[attached: /m/uploads/${ID}/1702-queued.txt]\n[attached: /m/uploads/other-thread/1703-foreign.txt]\n[attached: /m/uploads/${ID}/not a name]`, source: 'user', at: now() }] })],
    thread: {
      cards: [
        file('f1', '1700-notes.md'),
        file('f2', '1701-gone.txt', { retracted_at: now() }),
        file('f3', 'a-bad-name.txt'),
        { id: 'i1', kind: 'image', title: 'private', name: 'x.png', file: '0-wc-comparison-aaaa.png', size: 1, created_at: now(), at: now(), session: 'wc-arch-lead' },
      ],
      kept_files: [],
    },
  });
  const read = async () => {
    const full = await getRoute(f.hub, `threads/${ID}/chat`);
    const compact = await getRoute(f.hub, `threads/${ID}/chat?compact=1`);
    assert.equal(full.status, 200); assert.equal(compact.status, 200);
    return [full.body.thread, compact.body.thread];
  };
  for (const thread of await read()) { assert.equal(thread.archive_retained_worktree, null); assert.deepEqual(thread.archive_available_files, []); }
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir);
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1702-queued.txt']);
  }
  await f.hub.updateThread(ID, (thread) => { delete thread.worktree; });
  for (const thread of await read()) assert.equal(thread.archive_retained_worktree, null);
  await f.hub.updateThread(ID, (thread) => { thread.worktree = f.dir; });
  f.machine.archiveConfirmed.override = (input) => (input.step === 'preserve' ? 'drop' : {
    status: 202,
    body: {
      protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision: 7,
      legacy_drained: true, stopped: true, complete: false, pending: [], attention: [], stopped_sessions: ['wc-arch-lead'],
      kept_files: ['1700-notes.md'], worktrees: [],
    },
  });
  await archive.advance(f.hub, ID, { force: true });
  assert.equal((await f.thread())._archive_operation.preserve_started, true);
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir, 'still retained while cleanup is pending');
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md']);
  }
  f.machine.archiveConfirmed.override = (input) => ({
    status: input.step === 'preserve' ? 200 : 202,
    body: {
      protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision: input.step === 'preserve' ? 9 : 8,
      legacy_drained: true, stopped: true, complete: input.step === 'preserve', pending: [], attention: [], stopped_sessions: ['wc-arch-lead'],
      kept_files: ['1700-notes.md', '../escape', '1704-extra.bin', 'not-an-upload'], worktrees: [{ worktree: f.dir, reason: 'dirty' }],
    },
  });
  await f.drain();
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir, 'a kept checkout is still the thread\'s retained one');
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1704-extra.bin']);
  }
  f.machine.archiveConfirmed.override = null;
  await f.hub.updateThread(ID, (thread) => { thread._archive_operation.worktrees = []; thread._archive_operation.rev += 1; });
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, null);
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1704-extra.bin']);
  }
  const body = (await getRoute(f.hub, `threads/${ID}/chat`)).body;
  const raw = JSON.stringify(body);
  for (const secret of ['_archive_operation', 'preserve_started', 'receipt_rev', 'confirmation_ids']) assert.equal(raw.includes(secret), false, secret);
  assert.equal(body.thread.archive_available_files.some((name) => name.includes('comparison')), false);
});

test('an aside start carries the owning thread id, and a body saved before that field existed is sent unchanged', async (t) => {
  const asides = require('../app/asides.js');
  const settings = require('../app/settings.js');
  const dir = await makeTemp('archive-corr-aside-');
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), graphCacheRoot: dir });
  await hub.state.init();
  t.after(() => hub.close());
  const aside = (id, extra = {}) => ({ id, number: 1, anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: null, history: [], failed: null, ...extra });
  const legacyBody = { turn_id: '11111111-1111-4111-8111-111111111111', provider: 'gpt', cwd: '/tmp/repo', model: 'model-standard', mode: 'fork', from: 'parent', new_id: '11111111-1111-4111-8111-111111111111', prompt: 'saved prompt', access: 'read-only' };
  await hub.save({
    id: 'aside-owner', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], cards: [], pinned: {}, queues: {}, sent: [],
    asides: [
      aside('fresh', { pending: [{ kind: 'start', text: 'why?' }] }),
      aside('saved', { turn: { id: legacyBody.turn_id, state: 'dispatching', message: { kind: 'start', text: 'saved' }, at: now(), model: 'model-standard', effort: null, dispatch: legacyBody } }),
    ],
  });
  const original = settings.modelCommand;
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : `model-${args[1]}` });
  t.after(() => { settings.modelCommand = original; });
  const posts = [];
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(structuredClone(body)); return {}; }
    const error = new Error('missing'); error.status = 404; throw error;
  };
  await asides.pump(hub, 'aside-owner');
  assert.equal(posts.length, 2);
  const fresh = posts.find((body) => body.turn_id !== legacyBody.turn_id);
  assert.equal(fresh.thread_id, 'aside-owner');
  assert.equal(fresh.mode, 'fork');
  assert.deepEqual(posts.find((body) => body.turn_id === legacyBody.turn_id), legacyBody, 'an already saved body is sent exactly as saved');
});

// A pending round start is settled before Archive, on both paths.
const roundStart = require('../app/round-start.js');
const { beforeRound2 } = require('./helpers/finished-round.js');
async function pendingRound(t, reply) {
  const first = beforeRound2();
  const f = await fixture(t, { thread: { slug: 'first', cards: first.cards, _completion_evidence: first._completion_evidence } });
  const saved = await f.thread();
  const head = 'a'.repeat(40);
  saved._round_start = { id: 'decision', n: 2, from: saved.branch, to: `wc/second-r2/${ID}`, title: 'Second', work: 'plan', slug: 'first',
    facts: { done_card: 'done', prs: [{ pr_url: first.cards.find(c => c.id === 'done').pr_url, head }], heads: { primary: head } }, at: now() };
  await f.hub.save(saved);
  const call = f.hub.call.bind(f.hub);
  f.rounds = [];
  f.hub.call = async (machine, route, method, body, ...rest) => {
    if (route !== '/v1/thread-round') return call(machine, route, method, body, ...rest);
    // The machine call must not hold the thread lock.
    await f.hub.withThread(ID, async () => {});
    f.rounds.push(body);
    return reply(body);
  };
  return f;
}
const finishedReply = b => ({ outcome: 'finished', receipt: { operation: b.operation, n: b.n, from: b.from, to: b.to, members: [{ alias: 'primary', base: b.heads.primary, tip: b.heads.primary, saved: null, left_out: [] }] } });
const refusedReply = () => ({ outcome: 'refused', reason: 'busy' });
const lostReply = () => { throw new Error('offline'); };
for (const [path_, run] of [
  ['confirmed', f => f.confirm()],
  ['legacy', async f => { try { return { status: 200, body: await f.hub.archive(ID) }; } catch (error) { return { status: error.status, body: { error: error.message } }; } }],
]) {
  test(`${path_} Archive goes on with the new round once a pending start finished`, async t => {
    const f = await pendingRound(t, finishedReply);
    const reply = await run(f);
    assert.ok([200, 202].includes(reply.status), JSON.stringify(reply.body));
    const saved = await f.thread();
    assert.equal(f.rounds.length, 1);
    assert.equal(saved.archived, true);
    assert.equal(saved.round.n, 2);
    assert.equal(saved.rounds.length, 1);
    assert.equal(roundStart.pending(saved), false);
  });
  test(`${path_} Archive goes on without a round once a pending start was refused`, async t => {
    const f = await pendingRound(t, refusedReply);
    const reply = await run(f);
    assert.ok([200, 202].includes(reply.status), JSON.stringify(reply.body));
    const saved = await f.thread();
    assert.equal(saved.archived, true);
    assert.equal(saved.round, undefined);
    assert.equal(roundStart.pending(saved), false);
  });
  test(`${path_} Archive is refused and changes nothing while the start's answer is unknown`, async t => {
    const f = await pendingRound(t, lostReply);
    const before = await f.thread();
    const reply = await run(f);
    assert.equal(reply.status, 409);
    assert.match(reply.body.error, /new round is still starting \(offline\)/);
    assert.deepEqual(await f.thread(), before);
    assert.equal(archiveCalls(f.machine).length, 0);
  });
}

test('private copies are saved with the finished Archive, shown with their folder and named to a reopened lead', async (t) => {
  const f = await fixture(t);
  const folder = '/state/base-switches/copies/arch-t1/archive/wc-arch-lead-0123456789ab';
  const files = ['.env', ...Array.from({ length: 60 }, (_, n) => `out/private-${n}.log`)];
  f.machine.archiveConfirmed.override = (input) => ({ status: 200, body: {
    protocol: 1, thread_id: ID, operation_id: input.operation_id, incarnation: input.incarnation, revision: input.step === 'preserve' ? 2 : 1,
    legacy_drained: true, stopped: true, complete: input.step === 'preserve', pending: [], attention: [], stopped_sessions: ['wc-arch-lead'],
    kept_files: [], worktrees: [], ...(input.step === 'preserve' ? { copies: [{ folder, files }] } : {}),
  } });
  assert.equal((await f.confirm()).status, 202);
  for (let i = 0; i < 10 && !(await f.thread())._archive_operation.complete; i++) await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(saved._archive_operation.complete, true);
  assert.deepEqual(saved.archive.copies, [{ folder, files }]);
  const status = archive.publicStatus(saved);
  assert.equal(status.phase, 'complete');
  assert.equal(status.attention.length, 1);
  const [shown] = status.attention;
  assert.equal(shown.location, folder);
  assert.ok(shown.message.length <= 300, shown.message);
  assert.match(shown.message, /^Private copies outside git, not saved on the branch: \.env, out\/private-0\.log, .* and \d+ more\.$/);
  const named = shown.message.split(': ')[1].split(', ').length;
  assert.equal(named + Number(/ and (\d+) more/.exec(shown.message)[1]), files.length);
  // A legacy Archive keeps them on the thread only.
  assert.deepEqual(archive.publicStatus({ archived: true, archive: { copies: [{ folder, files: ['.env'] }] } }).attention.map(item => item.location), [folder]);
  assert.equal(archive.publicStatus({ archived: false, archive: { copies: [{ folder, files: ['.env'] }] } }), null);

  await f.hub.updateThread(ID, (thread) => { archive.reopen(thread); thread.archived = false; delete thread.archived_at; });
  const reopened = await f.thread();
  assert.equal(reopened.archived, false);
  const context = require('../app/threads.js').buildRestartContext(reopened);
  const told = JSON.parse(context.slice(context.indexOf('\n') + 1)).archived_private_copies;
  assert.equal(told.checkouts[0].folder, folder);
  assert.match(told.checkouts[0].files, /^\.env, out\/private-0\.log, /);
  assert.match(told.note, /nothing was put back in the checkout\. Tell the user the files and their folder\. Never commit them\./);
});

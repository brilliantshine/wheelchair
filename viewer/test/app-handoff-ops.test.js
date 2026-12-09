'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../app/handoff-ops.js');
const id = 'abcdef123456';
const parent = 'a'.repeat(40);
const sha = 'b'.repeat(40);
function fixture(replies = {}) {
  const calls = [], saves = [];
  const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, handoff_op: ops.operation('advance', parent, { stage: 'approved', exported_at: 'date', history: [] }) };
  const hub = { client: { handoff: async (_, input) => { calls.push(input); const value = replies[input.action]; return typeof value === 'function' ? value(input) : value || ({ inspect: { worktree_exists: false }, known: { checked_out: [], local_branch: false }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' } }[input.action]); } }, save: async (value) => saves.push(structuredClone(value)), stateDir: '/nonexistent' };
  return { hub, thread, calls, saves };
}
test('claim persists the commit before pushing and retries the same commit', async () => {
  let pushes = 0;
  const f = fixture({ 'claim-push': () => ++pushes === 1 ? { result: 'unknown', error: 'network' } : { result: 'landed' } });
  await assert.rejects(ops.claim(f.hub, f.thread, false), /network/);
  assert.equal(f.saves[0].handoff_op.claim_sha, sha);
  await ops.claim(f.hub, f.thread, false);
  assert.equal(f.calls.filter((x) => x.action === 'claim-commit').length, 1);
  assert.equal(f.thread.handoff_op.claim_landed, true);
});
test('preclaim refuses unsafe local branches and worktrees', async () => {
  for (const [replies, message] of [
    [{ inspect: { worktree_exists: true, relation: 'same' }, status: { branch: null } }, /isn't on its branch/],
    [{ inspect: { worktree_exists: true, relation: 'same' }, status: { branch: `wc/${id}`, dirty: true } }, /uncommitted/],
    [{ inspect: { worktree_exists: true, relation: 'behind' }, status: { branch: `wc/${id}` } }, /commits that aren't/],
    [{ known: { checked_out: ['/other'] } }, /checked out in \/other/],
    [{ known: { checked_out: [], local_branch: true, local_ancestor: false } }, /differs from the file/],
  ]) {
    const f = fixture(replies); f.thread.worktree = '/work';
    await assert.rejects(ops.claim(f.hub, f.thread, false), message);
    assert.equal(f.calls.some((x) => x.action === 'claim-commit'), false);
  }
});

test('operation applies carried state after reopening, and restarts after completion', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const dir = await makeTemp('handoff-ops-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const file = { thread: { id, title: 'Title', slug: 'plan', verification: 'full' }, head: parent, stage: 'approved', exported_at: 'date', history: [] };
  const calls = [];
  hub.client.handoff = async (_, input) => {
    calls.push(input.action);
    return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
  };
  let started = false;
  hub.restartLead = async () => { const thread = await hub.thread(id); assert.equal(thread.handoff_op, undefined); started = true; };
  await fs.mkdir(path.join(dir, 'handoffs'));
  await fs.writeFile(path.join(dir, 'handoffs', `${id}.json`), '{}');
  assert.deepEqual(await hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' })), { outcome: 'created', id });
  assert.equal(started, false); await hub.restartLead(id);
  const thread = await hub.thread(id);
  assert.equal(thread.checkout_sha, sha); assert.equal(thread.verification, 'full'); assert.equal(thread.imported.stage, 'approved'); assert.equal(started, true);
  assert.ok(calls.indexOf('reopen') > calls.indexOf('set-branch'));
  await assert.rejects(fs.stat(path.join(dir, 'handoffs', `${id}.json`)), { code: 'ENOENT' });
});

test('failed reopen preserves operation and retry uses the original imported cutoff', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-retry-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const file = { thread: { verification: 'quick' }, stage: 'approved', exported_at: 'date', history: [{ text: 'old' }] };
  const op = ops.operation('advance', parent, file);
  const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', verification: 'skip', handoff_op: op, sessions: [], cards: [{ id: 'a' }], pinned: { question: {} }, handed_off: { head: parent }, archived: true };
  await hub.save(thread);
  let reopen = 0, commits = 0, starts = 0;
  hub.client.handoff = async (_, input) => {
    if (input.action === 'claim-commit') { commits++; return { sha }; }
    if (input.action === 'reopen') return ++reopen === 1 ? { result: 'failed', error: 'reopen failed' } : { ok: true };
    return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' } })[input.action];
  };
  hub.restartLead = async () => { starts++; };
  await assert.rejects(ops.runOperation(hub, id), /reopen failed/);
  let saved = await hub.thread(id); assert.equal(saved.imported, undefined); assert.equal(saved.verification, 'skip'); assert.equal(saved.handoff_op.carried.verification, 'quick'); assert.equal(saved.handed_off.head, parent); assert.equal(starts, 0);
  await ops.runOperation(hub, id);
  saved = await hub.thread(id); assert.equal(saved.verification, 'quick'); assert.equal(saved.imported.at, op.started_at); assert.equal(saved.cards[0].retracted_by, 'import'); assert.deepEqual(saved.pinned, {}); assert.equal(commits, 1); assert.equal(starts, 1);
});

test('cancelled claim is retained after revoke and dismissed only after failure', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-revoke-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const op = ops.operation('undo', parent, null); op.claim_sha = sha;
  await hub.save({ id, machine: 'hub', project: '/repo', sessions: [], handoff_op: op });
  await ops.cancel(hub, id);
  let entries = await ops.revokes(hub); assert.equal(entries.length, 1);
  hub.client.handoff = async () => ({ result: 'revoked' });
  await ops.sweep(hub); entries = await ops.revokes(hub); assert.equal(entries[0].last_result, 'revoked');
  hub.client.handoff = async () => ({ result: 'failed', error: 'lease rejected' });
  await ops.sweep(hub); entries = await ops.revokes(hub); assert.equal(entries[0].error, 'lease rejected');
  await ops.dismiss(hub, { thread_id: id, sha }); assert.deepEqual(await ops.revokes(hub), []);
});

test('each kind retries failed steps without creating a second claim', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  for (const kind of ['create', 'advance', 'undo']) for (const failure of ['claim-push', 'running', 'set-branch', 'reopen']) {
    const hub = new Hub({ stateDir: await makeTemp('handoff-matrix-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
    const op = ops.operation(kind, parent, kind === 'undo' ? null : { stage: 'approved', exported_at: 'date', history: [] });
    await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, archived: true, archived_at: '2026-01-01T00:00:00Z', handoff_op: op });
    let failed = false, commits = 0, starts = 0;
    hub.client.handoff = async (_, input) => {
      if (input.action === 'claim-commit') { commits++; return { sha }; }
      if (input.action === failure && !failed) { failed = true; return input.action === 'claim-push' ? { result: 'unknown', error: 'injected' } : { result: 'failed', error: 'injected' }; }
      return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
    };
    hub.restartLead = async () => { starts++; };
    await assert.rejects(ops.runOperation(hub, id), /injected/);
    assert.equal(starts, 0, `${kind}/${failure}`);
    const pending = await hub.thread(id); assert.equal(pending.handoff_op.last_error.includes('injected'), true);
    await ops.runOperation(hub, id);
    const done = await hub.thread(id); assert.equal(done.handoff_op, undefined); assert.equal(done.checkout_sha, sha); assert.equal(commits, 1); assert.equal(starts, 1);
  }
});

test('own cancelled claim schedules a revoke after releasing the thread lock', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-own-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const cancelled = 'c'.repeat(40), op = ops.operation('undo', parent, null);
  await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], handoff_op: op });
  await ops.writeRevokes(hub, [{ thread_id: id, machine: 'hub', project: '/repo', branch: `wc/${id}`, parent, sha: cancelled, until: new Date(Date.now() + 100000).toISOString() }]);
  let revoked; const completion = new Promise((resolve) => { revoked = resolve; });
  hub.client.handoff = async (_, input) => {
    if (input.action === 'claim-revoke') { revoked(); return { result: 'revoked' }; }
    return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'moved', remote_tip: cancelled } })[input.action];
  };
  await assert.rejects(ops.runOperation(hub, id), /still being taken back/);
  await Promise.race([completion, new Promise((_, reject) => setTimeout(() => reject(new Error('revoke deadlocked')), 1000))]);
  assert.match((await hub.thread(id)).handoff_op.last_error, /still being taken back/);
});

test('revocation writes for different threads are serialized and an operation wins', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-lock-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const other = 'abcdef123457';
  for (const threadId of [id, other]) { const op = ops.operation('undo', parent, null); op.claim_sha = sha; await hub.save({ id: threadId, machine: 'hub', project: '/repo', sessions: [], handoff_op: op }); }
  await Promise.all([ops.cancel(hub, id), ops.cancel(hub, other)]);
  let entries = await ops.revokes(hub); assert.equal(entries.length, 2);
  const thread = await hub.thread(id); thread.handoff_op = ops.operation('undo', parent, null); thread.handoff_op.claim_sha = sha; await hub.save(thread);
  hub.client.handoff = async () => ({ result: 'waiting' });
  await ops.sweep(hub); entries = await ops.revokes(hub); assert.deepEqual(entries.map((entry) => entry.thread_id), [other]);
});

test('stop accepts an unknown managed session and refuses surviving tmux sessions', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-stop-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const op = ops.operation('undo', parent, null); op.claim_sha = sha; op.claim_landed = true;
  await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [{ name: `wc-${id}-lead`, live: true, status: 'running' }], cards: [], pinned: {}, handoff_op: op });
  hub.call = async () => { const e = new Error('unknown managed session'); e.status = 404; throw e; };
  let left = true;
  hub.client.handoff = async (_, input) => ({ running: { names: left ? [`wc-${id}-lead`] : [] }, kill: { names: left ? [`wc-${id}-lead`] : [] }, inspect: { worktree_exists: false }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
  hub.restartLead = async () => {};
  await assert.rejects(ops.runOperation(hub, id), /Couldn't stop the agent working here/);
  assert.equal((await hub.thread(id)).sessions[0].live, false);
  left = false; await ops.runOperation(hub, id);
  assert.equal((await hub.thread(id)).checkout_sha, sha);
});

test('undo and cancel routes enforce saved operation and frozen archive', async () => {
  const { setup, close, api } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const c = await setup();
  try {
    const hub = new Hub({ stateDir: c.state });
    const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', branch: `wc/${id}`, title: 'test', sessions: [], cards: [], asides: [], pinned: {}, queues: {}, sent: [], handed_off: { head: parent, at: '2026-11-17T12:00:00Z' }, archived: true };
    await hub.save(thread);
    c.machine.handoffReplies.inspect = { worktree_exists: false };
    c.machine.handoffReplies.known = { checked_out: [] };
    c.machine.handoffReplies['claim-commit'] = { sha };
    c.machine.handoffReplies['claim-push'] = { result: 'unknown', error: 'network' };
    let response = await api(c, `/threads/${id}/undo-handoff`, { method: 'POST' });
    assert.equal(response.status, 409); assert.match(response.body.detail, /network/);
    response = await api(c, `/threads/${id}/handoff`); assert.equal(response.body.state, 'undo-unfinished');
    response = await api(c, `/threads/${id}/archive`, { method: 'POST' }); assert.equal(response.status, 409);
    response = await api(c, `/threads/${id}/cancel-handoff`, { method: 'POST' }); assert.equal(response.status, 200);
    assert.equal((await ops.revokes(hub))[0].sha, sha); assert.equal((await hub.thread(id)).handoff_op, undefined);
  } finally { await close(c); }
});

test('lost push response saves the claim and retries without another commit', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-lost-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, handoff_op: ops.operation('undo', parent, null) });
  let pushes = 0, commits = 0;
  hub.client.handoff = async (_, input) => {
    if (input.action === 'claim-commit') { commits++; return { sha }; }
    if (input.action === 'claim-push' && !pushes++) throw new Error('timeout');
    return ({ inspect: { worktree_exists: false, repository: 'github.com/o/r' }, known: { checked_out: [] }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
  }; hub.restartLead = async () => {};
  await assert.rejects(ops.runOperation(hub, id), /timeout/);
  const saved = await hub.thread(id); assert.equal(saved.handoff_op.claim_sha, sha); assert.match(saved.handoff_op.last_error, /timeout/); assert.equal(saved.handoff_op.repository, 'github.com/o/r');
  await ops.runOperation(hub, id); assert.equal(commits, 1);
});

test('moved claim abandons each kind and uses re-import wording', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  for (const kind of ['create', 'advance', 'undo']) {
    const hub = new Hub({ stateDir: await makeTemp('handoff-abandon-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
    await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, handoff_op: ops.operation(kind, parent, null), handed_off: { head: parent } });
    hub.client.handoff = async (_, input) => ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'moved', remote_tip: 'c'.repeat(40), picked_up_at: '2026-01-01' } })[input.action];
    await assert.rejects(ops.runOperation(hub, id, { reimport: true }), kind === 'undo' ? /picked up elsewhere on 2026-01-01/ : /import that file again/);
    if (kind === 'create') await assert.rejects(hub.thread(id), { status: 404 });
    else { const thread = await hub.thread(id); assert.equal(thread.handoff_op, undefined); assert.equal(thread.handed_off.head, parent); }
  }
});

test('checkout failure is saved and reopen is called on open threads', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-checkout-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const op = ops.operation('undo', parent, null); op.claim_sha = sha; op.claim_landed = true;
  await hub.save({ id, machine: 'hub', project: '/repo', worktree: '/work', slug: 'plan', sessions: [], cards: [], pinned: {}, archived: false, handoff_op: op });
  let fails = true, reopened = 0;
  hub.client.handoff = async (_, input) => {
    if (input.action === 'fast-forward') return fails ? { result: 'failed', error: 'HEAD past claim' } : { result: 'ok' };
    if (input.action === 'reopen') { reopened++; return { ok: true }; }
    return ({ running: { names: [] }, inspect: { worktree_exists: true } })[input.action];
  }; hub.restartLead = async () => {};
  await assert.rejects(ops.runOperation(hub, id), /HEAD past claim/); assert.match((await hub.thread(id)).handoff_op.last_error, /HEAD past claim/);
  fails = false; await ops.runOperation(hub, id); assert.equal(reopened, 1);
});

test('revoke expiry, machine exceptions, repeated revocation, and dismissal', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-expiry-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const entry = { thread_id: id, project: '/repo', machine: 'hub', repository: 'github.com/o/r', branch: `wc/${id}`, parent, sha, until: new Date(Date.now() + 100000).toISOString() };
  await ops.writeRevokes(hub, [entry]); let calls = 0;
  hub.client.handoff = async () => { calls++; return { result: 'revoked' }; };
  await ops.sweep(hub); let [saved] = await ops.revokes(hub); assert.ok(Date.parse(saved.until) > Date.now() + 80000000);
  await ops.sweep(hub); assert.equal(calls, 2);
  hub.client.handoff = async () => { throw new Error('offline'); }; await ops.sweep(hub);
  [saved] = await ops.revokes(hub); assert.equal(saved.last_result, 'waiting'); assert.equal(saved.error, 'offline');
  await ops.dismiss(hub, saved); assert.equal((await ops.revokes(hub)).length, 1);
  saved.until = new Date(0).toISOString(); await ops.writeRevokes(hub, [saved]); await ops.sweep(hub); assert.equal((await ops.revokes(hub)).length, 0);
  entry.until = new Date(0).toISOString(); entry.last_result = 'failed'; entry.error = 'lease'; await ops.writeRevokes(hub, [entry]);
  hub.client.handoff = async () => ({ result: 'failed', error: 'lease' }); await ops.sweep(hub); assert.equal((await ops.revokes(hub)).length, 1);
  await ops.dismiss(hub, entry); assert.equal((await ops.revokes(hub)).length, 0);
});

test('faults at every operation step converge to the uninterrupted record', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const initialRunId = '11111111-1111-4111-8111-111111111111';
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  async function run(kind, failure) {
    const hub = new Hub({ stateDir: await makeTemp('handoff-converge-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
    const op = ops.operation(kind, parent, kind === 'undo' ? null : { stage: 'approved', exported_at: 'date', history: [], repository: 'github.com/o/r' }); op.started_at = '2026-01-01T00:00:00.000Z';
    await hub.save({ id, local_run_id: initialRunId, private_secret_notice_keys: ['stale-key'], machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, archived: true, archived_at: '2026-01-01T00:00:00Z', handoff_op: op });
    let failed = false, commits = 0, starts = 0, calls = 0;
    hub.client.handoff = async (_, input) => {
      if (input.action === 'claim-commit') { commits++; return { sha }; }
      if (input.action === 'running' && failure === 'kill' && !failed) return { names: [`wc-${id}-lead`] };
      if (input.action === failure && !failed) { failed = true; return input.action === 'claim-push' ? { result: 'unknown', error: 'fault' } : { result: 'failed', error: 'fault' }; }
      return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
    };
    const save = hub.save.bind(hub);
    hub.save = async (thread) => { if (failure === 'done' && !failed && !thread.handoff_op) { failed = true; throw new Error('fault'); } return save(thread); };
    hub.restartLead = async () => { starts++; assert.equal((await hub.thread(id)).handoff_op, undefined); };
    let persistedRunId = null;
    if (failure) {
      await assert.rejects(ops.runOperation(hub, id), /fault/);
      assert.equal(starts, 0);
      const mid = await hub.thread(id);
      if (kind === 'advance' && failure === 'done') {
        assert.equal(mid.handoff_op.applied, true);
        assert.notEqual(mid.local_run_id, initialRunId);
        assert.match(mid.local_run_id, uuidPattern);
        persistedRunId = mid.local_run_id;
      } else {
        assert.equal(mid.local_run_id, initialRunId);
      }
    }
    await ops.runOperation(hub, id); const result = await hub.thread(id); assert.equal(result.archived, false); assert.equal(result.archived_at, undefined); delete result.updated_at; assert.equal(commits, 1); assert.equal(starts, 1);
    if (kind === 'advance') {
      assert.notEqual(result.local_run_id, initialRunId);
      assert.match(result.local_run_id, uuidPattern);
      assert.deepEqual(result.private_secret_notice_keys, []);
      if (persistedRunId) assert.equal(result.local_run_id, persistedRunId);
    } else {
      assert.equal(result.local_run_id, initialRunId);
    }
    return result;
  }
  const normalize = (kind, record) => (kind === 'advance' ? { ...record, local_run_id: '<rotated-uuid>' } : record);
  for (const kind of ['create', 'advance', 'undo']) {
    const baseline = normalize(kind, await run(kind, null));
    for (const failure of ['claim-push', 'running', 'kill', 'set-branch', 'reopen', 'done']) assert.deepEqual(normalize(kind, await run(kind, failure)), baseline, `${kind}/${failure}`);
  }
});

test('undo retry and cancellation routes report moved claims and enforce claim boundary', async () => {
  const { setup, close, api } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js'); const c = await setup();
  try {
    const hub = new Hub({ stateDir: c.state });
    const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', branch: `wc/${id}`, title: 'test', sessions: [], cards: [], asides: [], pinned: {}, queues: {}, sent: [], handed_off: { head: parent, at: '2026-11-17T12:00:00Z' }, archived: true };
    await hub.save(thread);
    Object.assign(c.machine.handoffReplies, { inspect: { worktree_exists: false, repository: 'github.com/o/r' }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'moved', remote_tip: 'c'.repeat(40), picked_up_at: '2026-01-01' } });
    let r = await api(c, `/threads/${id}/undo-handoff`, { method: 'POST' }); assert.equal(r.status, 409); assert.match(r.body.detail, /picked up elsewhere on 2026-01-01/);
    thread.handoff_op = ops.operation('undo', parent, null); thread.handoff_op.claim_sha = sha; thread.handoff_op.claim_landed = true; await hub.save(thread);
    r = await api(c, `/threads/${id}/cancel-handoff`, { method: 'POST' }); assert.equal(r.status, 409);
    Object.assign(c.machine.handoffReplies, { running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } });
    r = await api(c, `/threads/${id}/undo-handoff`, { method: 'POST' }); assert.equal(r.status, 200); assert.equal(r.body.outcome, 'undone');
    thread.handoff_op = ops.operation('undo', parent, null); thread.handoff_op.claim_sha = sha; thread.handoff_op.claim_landed = true; await hub.save(thread);
    r = await api(c, `/threads/${id}/retry-handoff`, { method: 'POST' }); assert.equal(r.status, 200);
    thread.handoff_op = ops.operation('undo', parent, null); thread.handoff_op.claim_sha = sha; thread.handoff_op.repository = 'github.com/o/r'; await hub.save(thread);
    r = await api(c, `/threads/${id}/cancel-handoff`, { method: 'POST' }); assert.equal(r.status, 200); assert.equal((await ops.revokes(hub))[0].repository, 'github.com/o/r');
  } finally { await close(c); }
});

test('failed revoke notice uses repository and survives handoff file sweep', async () => {
  const { setup, close, api } = require('./helpers/app.js'); const { Hub } = require('../app/hub.js'); const handoff = require('../app/handoff.js'); const c = await setup();
  try {
    const hub = new Hub({ stateDir: c.state }); const entry = { thread_id: id, project: '/repo', machine: 'hub', repository: 'github.com/o/r', branch: `wc/${id}`, parent, sha, until: new Date(0).toISOString(), last_result: 'failed', error: 'lease' };
    await ops.writeRevokes(hub, [entry]); await handoff.sweepFiles(hub); assert.equal((await ops.revokes(hub)).length, 1);
    let r = await api(c, '/threads?view=list'); assert.match(r.body.revoke_notices[0].text, /github.com\/o\/r wc\/abcdef123456: lease/);
    r = await api(c, '/handoff-revokes/dismiss', { method: 'POST', body: { thread_id: id, sha } }); assert.equal(r.status, 200); assert.deepEqual(await ops.revokes(hub), []);
  } finally { await close(c); }
});

test('first preclaim refusals do not save operations; retry retains its error', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const handoff = require('../app/handoff.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-first-check-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  hub.client.handoff = async (_, input) => input.action === 'inspect' ? { worktree_exists: true, relation: 'ahead', repository: 'github.com/o/r' } : input.action === 'status' ? { branch: `wc/${id}`, dirty: true } : { checked_out: ['/other'] };
  const file = { thread: { id, title: 'Title', slug: 'plan' }, head: parent, stage: 'approved', repository: 'github.com/o/r', history: [] };
  await assert.rejects(hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' })), { status: 409 });
  await assert.rejects(hub.thread(id), { status: 404 });
  const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', worktree: '/work', sessions: [], cards: [], pinned: {}, handed_off: { head: parent } };
  await hub.save(thread);
  await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), { status: 409, message: 'The thread here has uncommitted changes' });
  let saved = await hub.thread(id); assert.equal(saved.handoff_op, undefined); assert.equal(handoff.unfinished(hub, saved), false);
  await assert.rejects(ops.undo(hub, id), { status: 409, message: 'The thread here has uncommitted changes' });
  saved = await hub.thread(id); assert.equal(saved.handoff_op, undefined);
  saved.handoff_op = ops.operation('undo', parent, null); await hub.save(saved);
  await assert.rejects(ops.runOperation(hub, id), { status: 409, message: 'The thread here has uncommitted changes' });
  saved = await hub.thread(id); assert.equal(saved.handoff_op.kind, 'undo'); assert.equal(saved.handoff_op.last_error, 'The thread here has uncommitted changes');
});

test('first Undo saves inspect repository before its claim', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-undo-repo-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  await hub.save({ id, machine: 'hub', project: '/repo', slug: 'plan', sessions: [], cards: [], pinned: {}, handed_off: { head: parent } });
  hub.client.handoff = async (_, input) => ({ inspect: { worktree_exists: false, repository: 'github.com/o/r' }, known: { checked_out: [] }, 'claim-commit': { result: 'failed', error: 'offline' } })[input.action];
  await assert.rejects(ops.undo(hub, id), /offline/);
  assert.equal((await hub.thread(id)).handoff_op.repository, 'github.com/o/r');
});


test('cancelled advance keeps existing verification', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-cancel-verification-') }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const op = ops.operation('advance', parent, { thread: { verification: 'skip' }, stage: 'approved', history: [] });
  await hub.save({ id, machine: 'hub', project: '/repo', verification: 'full', handoff_op: op });
  await ops.cancel(hub, id);
  const saved = await hub.thread(id); assert.equal(saved.verification, 'full'); assert.equal(saved.handoff_op, undefined);
});

test('create rollback and cancel invoke State.deleteThread and remove relocated briefs and sent history', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-create-cleanup-') });
  await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();

  const op = ops.operation('create', parent, { stage: 'approved', exported_at: 'date', history: [] });
  await hub.save({
    id,
    machine: 'hub',
    project: '/repo',
    handoff_op: op,
    sessions: [{ name: `wc-${id}-w`, role: 'worker', live: false, status: 'ended', brief: 'Create brief to clean up' }],
  });
  await hub.state.appendSent(id, [{ at: new Date().toISOString(), source: 'user', text: 'sent entry' }]);
  const briefsDir = path.join(hub.stateDir, 'session-briefs', id);
  assert.equal((await fs.readdir(briefsDir)).length, 1);

  let deleteCalls = 0;
  const origDelete = hub.state.deleteThread.bind(hub.state);
  hub.state.deleteThread = async (threadId) => {
    deleteCalls += 1;
    return origDelete(threadId);
  };

  await ops.cancel(hub, id);
  assert.equal(deleteCalls, 1);
  await assert.rejects(hub.thread(id), { status: 404 });
  await assert.rejects(fs.stat(hub.state.sentPath(id)), { code: 'ENOENT' });
  await assert.rejects(fs.stat(briefsDir), { code: 'ENOENT' });
});

function galleryData() {
  const at = '2020-01-01T00:00:00.000Z';
  const member = id => ({id,kind:'artifact',plan:'plan',artifact:id,title:id,format:'mockup',width:800,height:600,at});
  const version = (id, member) => ({id,label:null,origin:'publication',created_at:at,members:[member]});
  return {members:['a','b','d'].map(member), versions:[version('A','a'),version('B','b'),version('D','d')]};
}
function incoming(data) { return {members:data.members.slice(0,2),versions:data.versions.slice(0,2),current:'B'}; }
test('fresh gallery install preserves ids and current view', () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), thread = {cards:[]};
  gallery.install(thread,incoming(data)); assert.deepEqual(thread.cards.map(c => c.id), ['a','b']); assert.equal(gallery.view(thread).current,'B');
});
test('gallery advance merges equal and new versions once', () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), thread = {cards:[]};
  gallery.install(thread,{members:[data.members[0]],versions:[data.versions[0]],current:'A'}); gallery.mergeIncoming(thread,incoming(data));
  assert.deepEqual(thread.gallery.versions.map(v => v.id), ['A','B']); assert.equal(thread.gallery.current,'B'); assert.deepEqual(thread.cards.map(c => c.id),['a','b']);
});
test('gallery advance orders destination-only versions first', () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), thread = {cards:[]};
  gallery.install(thread,{members:[data.members[2],data.members[0]],versions:[data.versions[0],data.versions[2]],current:'A'}); gallery.mergeIncoming(thread,incoming(data));
  assert.deepEqual(thread.gallery.versions.map(v => v.id), ['D','A','B']);
});
test('gallery conflict refuses advance before claim without mutation', async () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), f = fixture();
  delete f.thread.handoff_op; gallery.install(f.thread,{members:[data.members[0]],versions:[data.versions[0]],current:'A'});
  const before = structuredClone(f.thread), payload = incoming(data); payload.members[0].title = 'different';
  await assert.rejects(ops.advanceLocked(f.hub,f.thread,{head:parent,gallery:payload}), /handoff gallery conflicts/);
  assert.deepEqual(f.thread,before); assert.deepEqual(f.calls,[]);
});
test('gallery merge retry does not duplicate cards or versions', () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), thread = {cards:[]};
  gallery.mergeIncoming(thread,incoming(data)); assert.equal(thread.cards.length,2); assert.equal(thread.gallery.versions.length,2); const before = structuredClone(thread); gallery.mergeIncoming(thread,incoming(data)); assert.deepEqual(thread,before);
});
test('gallery advance with current clears warning', () => {
  const gallery = require('../app/gallery.js'), data = galleryData(), thread = {cards:[]};
  gallery.install(thread,{members:[data.members[0]],versions:[data.versions[0]],current:'A'}); thread.gallery.warning = {text:'old',at:data.members[0].at}; gallery.mergeIncoming(thread,incoming(data)); assert.equal(thread.gallery.warning,null);
});
test('fresh and advance operations rebase gallery anchor and preserve legacy gallery', async () => {
  const {makeTemp} = require('../../test-support/run-dir.js'); const {Hub} = require('../app/hub.js');
  const hub = new Hub({stateDir:await makeTemp('gallery-handoff-')}); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call(); const data = galleryData();
  hub.client.handoff = async (_, input) => ({inspect:{worktree_exists:false},known:{checked_out:[]},'claim-commit':{sha},'claim-push':{result:'landed'},running:{names:[]},'set-branch':{result:'ok'},reopen:{ok:true}})[input.action];
  const file = {thread:{id,title:'Title',slug:'plan'},head:parent,stage:'approved',exported_at:data.members[0].at,history:[],gallery:incoming(data)};
  await ops.createLocked(hub,{file,machine:'hub',project:'/repo'}); let thread = await hub.thread(id);
  assert.ok(thread.cards[0].gallery_at >= thread.imported.at); assert.equal(thread.gallery.current,'B');
  await ops.advanceLocked(hub,thread,file); thread = await hub.thread(id);
  assert.ok(thread.cards[0].gallery_at >= thread.imported.at);
  const legacy = {...file}; delete legacy.gallery; await ops.advanceLocked(hub,thread,legacy); thread = await hub.thread(id);
  assert.equal(thread.gallery.current,'B'); assert.equal(thread.cards.length,2); assert.ok(thread.cards.every(c => !c.retracted_at)); assert.ok(thread.cards[0].gallery_at >= thread.imported.at);
});
test('gallery advance retry after saved merge keeps member and version counts', async () => {
  const {makeTemp} = require('../../test-support/run-dir.js'); const {Hub} = require('../app/hub.js');
  const hub = new Hub({stateDir:await makeTemp('gallery-retry-')}); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call(); const data = galleryData();
  const file = {thread:{id,title:'Title',slug:'plan'},head:parent,stage:'approved',exported_at:data.members[0].at,history:[],gallery:incoming(data)};
  hub.client.handoff = async (_, input) => ({inspect:{worktree_exists:false},known:{checked_out:[]},'claim-commit':{sha},'claim-push':{result:'landed'},running:{names:[]},'set-branch':{result:'ok'},reopen:{ok:true}})[input.action];
  const thread = {id,machine:'hub',project:'/repo',slug:'plan',sessions:[],cards:[],pinned:{}}; await hub.save(thread);
  const save = hub.save.bind(hub); let failed = false;
  hub.save = async t => { await save(t); if (t.handoff_op?.applied && !failed) { failed = true; throw new Error('lost save reply'); } };
  await assert.rejects(ops.advanceLocked(hub,thread,file), /lost save reply/);
  const saved = await hub.thread(id); assert.equal(saved.cards.length,2); assert.equal(saved.gallery.versions.length,2);
  await ops.runOperation(hub,id); const retried = await hub.thread(id); assert.equal(retried.cards.length,2); assert.equal(retried.gallery.versions.length,2);
});

test('fresh import and advance project the restored gallery at the boundary', async () => {
  const {makeTemp} = require('../../test-support/run-dir.js'); const {Hub} = require('../app/hub.js');
  const {projectChat, normalizeQuery} = require('../app/compact.js');
  const hub = new Hub({stateDir:await makeTemp('gallery-projection-')}); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call(); const data = galleryData();
  hub.client.handoff = async (_, input) => ({inspect:{worktree_exists:false},known:{checked_out:[]},'claim-commit':{sha},'claim-push':{result:'landed'},running:{names:[]},'set-branch':{result:'ok'},reopen:{ok:true}})[input.action];
  const file = {thread:{id,title:'Title',slug:'plan'},head:parent,stage:'approved',exported_at:data.members[0].at,history:[],gallery:incoming(data)};
  await ops.createLocked(hub,{file,machine:'hub',project:'/repo'});
  for (const advance of [false, true]) {
    let thread = await hub.thread(id); if (advance) { await ops.advanceLocked(hub,thread,file); thread = await hub.thread(id); }
    const items = [{type:'assistant',id:'old',at:data.members[0].at}, {type:'assistant',id:'after',at:new Date(Date.parse(thread.imported.at)+1000).toISOString()}];
    const p = projectChat({thread,cards:thread.cards,items,pinned:[],asides:[],taken_back:[],documents:[],queued:0}, normalizeQuery(new URLSearchParams()));
    assert.deepEqual(p.page.rows.map(r => r.key), ['gallery','item:assistant:after:1']); assert.equal(p.gallery.anchor,'a');
  }
});

// Mockup reply and approval groups through Create, re-export, Advance and Undo.
const { buildHandoffFile, validateHandoffFile } = require('../app/handoff.js');
const stamp = (n) => new Date(Date.parse('2020-01-01T00:00:00.000Z') + n * 1000).toISOString();
function sourceThread({ extra = false } = {}) {
  const member = (name) => ({ id: name, kind: 'artifact', plan: 'plan', artifact: name, title: name, format: 'mockup', width: 390, height: 844, at: stamp(0) });
  const versions = [
    { id: 'L', label: null, origin: 'publication', created_at: stamp(1), members: ['d'] },
    { id: 'A', label: null, origin: 'publication', created_at: stamp(2), members: ['a', 'b'], changed_members: ['a', 'b'], previous: 'L' },
    { id: 'B', label: null, origin: 'publication', created_at: stamp(3), members: ['b', 'c'], changed_members: ['c'], previous: 'A' },
  ];
  const replies = [
    { id: 'r1', version_id: 'A', at: stamp(10), members: ['a', 'b'], caption: 'First', reply_to: { id: 'row-1', at: stamp(9) }, change: 'added' },
    { id: 'r2', version_id: 'B', at: stamp(20), members: ['c'], notes: { c: 'Wider' } },
  ];
  const approvals = [{ id: 'p1', question_id: 'q1', version_id: null, at: stamp(30), members: ['c', 'a'], sources: { c: { version_id: 'B', label: null }, a: { version_id: 'A', label: null } } }];
  if (extra) { versions.push({ id: 'C', label: null, origin: 'publication', created_at: stamp(60), members: ['c', 'a'], changed_members: ['a'], previous: 'B' }); replies.push({ id: 'r3', version_id: 'C', at: stamp(60), members: ['a'] }); }
  const question = { id: 'q1', kind: 'question', created_at: stamp(30), at: stamp(30), question: 'Agree?', options: [{ label: 'Approve' }], answered: true, answered_value: 'Approve', answered_at: stamp(31) };
  return { id, title: 'Title', slug: 'plan', sent: [{ at: stamp(9), source: 'user', text: 'wider' }], cards: ['a', 'b', 'c', 'd'].map(member).concat(question), gallery: { versions, current: extra ? 'C' : 'B', replies, approvals } };
}
const exportFile = (thread, head = parent) => validateHandoffFile(JSON.stringify(buildHandoffFile(thread, { head, stage: 'approved', repository: 'github.com/o/r' }))).file;
async function groupHub(prefix) {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp(prefix) }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const calls = [];
  hub.client.handoff = async (_, input) => { calls.push(input.action); return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action]; };
  hub.restartLead = async () => {};
  return { hub, calls };
}
const stripped = (list) => list.map(({ imported, ...rest }) => rest);

test('mixed legacy and new gallery keeps groups through Create, re-export and Advance', async () => {
  const { hub } = await groupHub('groups-flow-');
  const file1 = exportFile(sourceThread());
  assert.equal(file1.version, 5);
  await hub.withThread(id, () => ops.createLocked(hub, { file: file1, machine: 'hub', project: '/repo' }));
  let thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.versions.map(v => v.id), ['L', 'A', 'B']);
  assert.deepEqual(thread.gallery.replies.map(r => [r.id, r.imported]), [['r1', true], ['r2', true]]);
  assert.deepEqual(thread.gallery.approvals.map(a => [a.id, a.read_only, a.imported, a.settlement.state, a.settlement.value]), [['p1', true, true, 'answered', 'Approve']]);
  assert.equal(thread.gallery.current, 'B'); assert.equal(thread.cards.length, 4); assert.ok(thread.cards.every(c => !c.retracted_at));
  // A live reply at the destination follows the imported ones; the re-export carries all of them in order.
  thread.gallery.replies.push({ id: 'live', version_id: 'B', at: new Date(Date.parse(thread.imported.at) + 5000).toISOString(), members: ['b'] });
  await hub.save(thread);
  const reexport = exportFile(await hub.thread(id), 'c'.repeat(40));
  assert.deepEqual(reexport.gallery.groups.replies.map(r => r.id), ['r1', 'r2', 'live']);
  assert.deepEqual(reexport.gallery.groups.approvals, file1.gallery.groups.approvals);
  assert.deepEqual(reexport.gallery.groups.replies.slice(0, 2), file1.gallery.groups.replies);
  // Advance from the source machine's newer export merges each group once.
  const file2 = exportFile(sourceThread({ extra: true }), parent);
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file2));
  thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.replies.map(r => r.id), ['r1', 'r2', 'r3', 'live']);
  assert.deepEqual(thread.gallery.versions.map(v => v.id), ['L', 'A', 'B', 'C']);
  assert.equal(thread.gallery.current, 'C'); assert.equal(thread.gallery.approvals.length, 1);
  assert.equal(thread.gallery.replies.find(r => r.id === 'live').imported, undefined);
  assert.deepEqual(stripped(thread.gallery.replies.slice(0, 2)), file1.gallery.groups.replies);
});

test('retry after apply and Undo keep trusted cards, group order and ids', async () => {
  const { hub } = await groupHub('groups-retry-');
  const local = sourceThread(); local.machine = 'hub'; local.project = '/repo'; local.sessions = []; local.pinned = {};
  local.cards.push({ id: 'stale', kind: 'question', created_at: stamp(5), at: stamp(5), question: 'old', options: [], answered: false });
  await hub.save(structuredClone(local));
  const file = exportFile(sourceThread({ extra: true }));
  const save = hub.save.bind(hub); let failed = false;
  hub.save = async t => { await save(t); if (t.handoff_op?.applied && !failed) { failed = true; throw new Error('lost save reply'); } };
  await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), /lost save reply/);
  const once = await hub.thread(id);
  await ops.runOperation(hub, id);
  const retried = await hub.thread(id);
  assert.deepEqual(retried.gallery.replies, once.gallery.replies); assert.deepEqual(retried.gallery.approvals, once.gallery.approvals);
  assert.deepEqual(retried.gallery.replies.map(r => r.id), ['r1', 'r2', 'r3']);
  assert.equal(retried.cards.find(c => c.id === 'q1').retracted_at, undefined, 'trusted approval question stays');
  assert.ok(retried.cards.find(c => c.id === 'stale').retracted_at, 'other cards are still replaced');
  // Undo on the posting machine leaves groups and cards exactly as they were.
  hub.save = save;
  const posted = await hub.thread(id); posted.handed_off = { head: parent }; await hub.save(posted);
  const before = structuredClone((await hub.thread(id)).gallery), cards = structuredClone((await hub.thread(id)).cards);
  assert.equal((await ops.undo(hub, id)).outcome, 'undone');
  const after = await hub.thread(id);
  assert.deepEqual(after.gallery, before); assert.deepEqual(after.cards, cards);
});

test('imported approval settlement is read-only and survives a conflicting local card', async () => {
  const { hub } = await groupHub('groups-readonly-');
  const file = exportFile(sourceThread());
  await hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' }));
  const thread = await hub.thread(id);
  // A later local card with the same id as the approval question is not trusted to change what was imported.
  thread.cards.push({ id: 'q1', kind: 'question', created_at: stamp(900), at: stamp(900), question: 'Agree?', options: [], answered: false, retracted_at: stamp(901) });
  await hub.save(thread);
  const again = exportFile(await hub.thread(id), 'd'.repeat(40));
  assert.deepEqual(again.gallery.groups.approvals[0].settlement, { state: 'answered', value: 'Approve', at: stamp(31) });
  assert.equal(again.gallery.groups.approvals[0].read_only, true);
  const merged = await hub.thread(id);
  assert.equal(merged.gallery.approvals[0].settlement.state, 'answered');
});

test('a group id reused with different members is refused before the branch claim', async () => {
  const file = exportFile(sourceThread());
  const cases = [
    ['reply', (t) => { t.gallery.replies[0].members = ['a']; }],
    ['reply version', (t) => { t.gallery.replies[0].version_id = 'B'; t.gallery.replies[0].members = ['b', 'c']; }],
    ['approval', (t) => { t.gallery.approvals[0].members = ['a']; t.gallery.approvals[0].sources = { a: { version_id: 'A', label: null } }; }],
    ['reply id used by an approval', (t) => { t.gallery.approvals[0].id = 'r1'; }],
    ['approval id used by a reply', (t) => { t.gallery.replies[0].id = 'p1'; }],
    ['same members under the other kind', (t) => { t.gallery.replies = t.gallery.replies.filter(r => r.id !== 'r2'); Object.assign(t.gallery.approvals[0], { id: 'r2', question_id: null, members: ['c'], sources: { c: { version_id: 'B', label: null } } }); }],
  ];
  for (const [name, edit] of cases) {
    const { hub, calls } = await groupHub('groups-conflict-');
    const local = sourceThread(); local.machine = 'hub'; local.project = '/repo'; local.sessions = []; local.pinned = {}; edit(local);
    await hub.save(local);
    const before = structuredClone(await hub.thread(id));
    await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), /mockup groups conflict/, name);
    assert.deepEqual(await hub.thread(id), before, name); assert.deepEqual(calls, [], `${name}: no claim`);
  }
  // A thread that already holds the id with other members refuses it as an advance, never reaching the claim.
  const { hub, calls } = await groupHub('groups-conflict-create-');
  const live = sourceThread(); live.machine = 'hub'; live.project = '/repo'; live.sessions = []; live.pinned = {}; live.gallery.replies[0].members = ['b'];
  await hub.save(live);
  await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), /mockup groups conflict/);
  assert.deepEqual(calls, []);
});

test('member cards from an imported group resolve through the existing file resolver', async () => {
  const { hub } = await groupHub('groups-access-');
  const file = exportFile(sourceThread());
  await hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' }));
  const thread = await hub.thread(id);
  thread.machine = 'remote'; thread.worktree = null; thread.checkout_sha = sha;
  const requests = [];
  hub.client.call = async (_machine, _path, _method, input) => { requests.push(input); return { content: `<p>${input.file}</p>` }; };
  const { resolveMember } = require('../app/mockup-files.js');
  for (const group of [...thread.gallery.replies, ...thread.gallery.approvals]) for (const memberId of group.members) {
    const card = thread.cards.find(c => c.id === memberId);
    const resolved = await resolveMember(hub, thread, memberId);
    assert.deepEqual([resolved.name, resolved.width, resolved.height, resolved.title], [card.artifact, 390, 844, card.title]);
  }
  assert.ok(requests.every(r => r.slug === 'plan' && r.source === 'commit' && r.commit === sha && /^artifacts\/[abc]\.html$/.test(r.file)));
  // A member the file did not carry stays unavailable.
  await assert.rejects(resolveMember(hub, thread, 'not-carried'), { status: 404 });
});

test('a version 4 file without groups leaves existing groups and warns only through recovery', async () => {
  const { hub } = await groupHub('groups-v4-');
  const local = sourceThread(); local.machine = 'hub'; local.project = '/repo'; local.sessions = []; local.pinned = {};
  await hub.save(local);
  const legacy = exportFile(sourceThread());
  legacy.version = 4; delete legacy.gallery.groups; legacy.gallery.versions = legacy.gallery.versions.map(({ id, label, origin, created_at, members }) => ({ id, label, origin, created_at, members }));
  assert.equal(validateHandoffFile(JSON.stringify(legacy)).ok, true);
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), legacy));
  const thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.replies.map(r => r.id), ['r1', 'r2']); assert.deepEqual(thread.gallery.approvals.map(a => a.id), ['p1']);
  assert.equal(thread.gallery.warning, null);
});

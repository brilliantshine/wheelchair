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
  const hub = { thread: async () => thread, client: { handoff: async (_, input) => { calls.push(input); const value = replies[input.action]; return typeof value === 'function' ? value(input) : value || ({ inspect: { worktree_exists: false }, known: { checked_out: [], local_branch: false }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' } }[input.action]); } }, save: async (value) => saves.push(structuredClone(value)), stateDir: '/nonexistent' };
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


// Mockup replies and approvals through Create, re-export, Advance and Undo (T1 gallery storage).
const { buildHandoffFile, validateHandoffFile } = require('../app/handoff.js');
const stamp = (n) => new Date(Date.parse('2020-01-01T00:00:00.000Z') + n * 1000).toISOString();
function sourceThread({ extra = false } = {}) {
  const member = (name) => ({ id: name, kind: 'artifact', plan: 'plan', artifact: name, title: name, format: 'mockup', width: 390, height: 844, at: stamp(0) });
  const versions = [
    { id: 'L', label: null, origin: 'publication', created_at: stamp(1), members: ['d'] },
    { id: 'A', label: null, origin: 'publication', created_at: stamp(2), members: ['a', 'b'], prev_version_id: 'L', baseline: 'known', delta: { added: ['a', 'b'], removed: ['d'], reordered: false, order: ['a', 'b'] }, reply_id: 'r1' },
    { id: 'B', label: null, origin: 'publication', created_at: stamp(3), members: ['b', 'c'], prev_version_id: 'A', baseline: 'known', delta: { added: ['c'], removed: ['a'], reordered: false, order: ['b', 'c'] }, reply_id: 'r2' },
  ];
  const replies = [
    { id: 'r1', version_id: 'A', result_id: 'x1', accepted_at: stamp(10), seq: 1, kind: 'mixed', caption: 'First', reply_to: 'queue-1', notes: {} },
    { id: 'r2', version_id: 'B', result_id: 'x2', accepted_at: stamp(20), seq: 2, kind: 'revision', caption: null, reply_to: null, notes: { c: 'Wider' } },
  ];
  let current = 'B';
  if (extra) { versions.push({ id: 'C', label: null, origin: 'publication', created_at: stamp(60), members: ['c', 'a'], prev_version_id: 'B', baseline: 'known', delta: { added: ['a'], removed: ['b'], reordered: false, order: ['c', 'a'] }, reply_id: 'r3' }); replies.push({ id: 'r3', version_id: 'C', result_id: 'x3', accepted_at: stamp(60), seq: 3, kind: 'mixed', caption: null, reply_to: null, notes: {} }); current = 'C'; }
  const question = { id: 'q1', kind: 'question', created_at: stamp(30), at: stamp(30), question: 'Agree?', options: [{ id: 'ok', label: 'Approve' }, { id: 'swap', label: 'Swap' }], answered: true, answered_action: 'picked', answered_value: 'Approve', answered_at: stamp(31),
    mockups: { group_id: 'ga-1', retry_key: 'k', mode: 'members', version_id: null, current_at: 'B', approve: 'ok', swap: 'swap', members: [{ id: 'b', version_id: 'A' }, { id: 'c', version_id: 'B' }], proposed_at: stamp(30), request: {} } };
  return { id, title: 'Title', slug: 'plan', sent: [{ at: stamp(9), source: 'user', to: 'lead', text: 'wider', queue_id: 'queue-1' }], cards: ['a', 'b', 'c', 'd'].map(member).concat(question),
    gallery: { versions, current, replies, seq: replies.length, agreements: { q1: { question_id: 'q1', group_id: 'ga-1', version_id: 'B', decision: 'ok', evidence: { type: 'press', message_id: null }, at: stamp(32), promoted: false } } } };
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
const localThread = (edit = () => {}) => { const t = sourceThread(); t.machine = 'hub'; t.project = '/repo'; t.sessions = []; t.pinned = {}; edit(t); return t; };
const strip = (list) => list.map(({ imported, result_id, ...rest }) => rest);

test('mixed legacy and new gallery keeps replies and approvals through Create, re-export and Advance', async () => {
  const { hub } = await groupHub('groups-flow-');
  const file1 = exportFile(sourceThread());
  assert.equal(file1.version, 5);
  await hub.withThread(id, () => ops.createLocked(hub, { file: file1, machine: 'hub', project: '/repo' }));
  let thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.versions.map(v => v.id), ['L', 'A', 'B']);
  assert.equal(thread.gallery.versions[0].delta, undefined, 'the legacy version stays plain');
  assert.deepEqual(thread.gallery.versions[1].delta.removed, ['d']);
  assert.deepEqual(thread.gallery.replies.map(r => [r.id, r.imported, r.reply_to, r.seq]), [['r1', true, 'queue-1', 1], ['r2', true, null, 2]]);
  assert.equal(thread.gallery.seq, 2);
  const q = thread.cards.find(c => c.id === 'q1');
  assert.deepEqual([q.kind, q.mockups.read_only, q.mockups.group_id, q.answered_value, q.mockups.members.map(m => m.id)], ['question', true, 'ga-1', 'Approve', ['b', 'c']]);
  assert.equal(q.mockups.retry_key, undefined); assert.equal(thread.gallery.agreements.q1.version_id, 'B');
  assert.deepEqual(Object.keys(thread.gallery.agreements.q1).sort(), ['at', 'group_id', 'imported', 'question_id', 'read_only', 'version_id']);
  assert.deepEqual([q.mockups.approve, q.mockups.swap, q.mockups.request], [null, null, undefined]);
  assert.deepEqual(q.mockups.members.map(m => [m.id, m.version_id]), [['b', 'A'], ['c', 'B']]);
  assert.ok(thread.cards.filter(c => c.kind === 'artifact').every(c => !c.retracted_at));
  assert.equal(thread.imported.history.find(e => e.id === 'queue-1').who, 'user');
  // A live reply here follows the imported ones, and the re-export carries everything in native order.
  thread.gallery.replies.push({ id: 'live', version_id: 'B', accepted_at: new Date(Date.parse(thread.imported.at) + 5000).toISOString(), seq: 3, kind: 'revision', caption: null, reply_to: null, notes: {} });
  thread.gallery.versions.find(v => v.id === 'B').reply_id = 'r2';
  await hub.save(thread);
  const live = await hub.thread(id); live.gallery.versions.push({ id: 'LV', label: null, origin: 'publication', created_at: stamp(900), members: ['b'], prev_version_id: 'B', baseline: 'known', delta: { added: [], removed: ['c'], reordered: false, order: ['b'] }, reply_id: 'live' }); live.gallery.replies.find(r => r.id === 'live').version_id = 'LV'; await hub.save(live);
  const reexport = exportFile(await hub.thread(id), 'c'.repeat(40));
  assert.deepEqual(reexport.gallery.groups.replies.map(r => r.id), ['r1', 'r2', 'live']);
  assert.deepEqual(reexport.gallery.groups.approvals, file1.gallery.groups.approvals);
  assert.deepEqual(reexport.gallery.groups.replies.slice(0, 2), file1.gallery.groups.replies);
  assert.equal(reexport.history.find(e => e.id === 'queue-1').text, 'wider');
  // Advance from the source machine's newer export adds each group once.
  const file2 = exportFile(sourceThread({ extra: true }), parent);
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file2));
  thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.replies.map(r => r.id).sort(), ['live', 'r1', 'r2', 'r3']);
  assert.deepEqual(thread.gallery.replies.filter(r => r.imported).map(r => r.id), ['r1', 'r2', 'r3']); assert.equal(thread.gallery.current, 'C'); assert.equal(thread.cards.filter(c => c.id === 'q1').length, 1);
  assert.deepEqual(strip(thread.gallery.replies.filter(r => r.imported).slice(0, 2)), file1.gallery.groups.replies.map(r => ({ ...r })));
});

test('retry after apply and Undo keep trusted approval cards, group order and ids', async () => {
  const { hub } = await groupHub('groups-retry-');
  const local = localThread(t => { t.cards.push({ id: 'stale', kind: 'question', created_at: stamp(5), at: stamp(5), question: 'old', options: [], answered: false }); });
  await hub.save(structuredClone(local));
  const file = exportFile(sourceThread({ extra: true }));
  const save = hub.save.bind(hub); let failed = false;
  hub.save = async t => { await save(t); if (t.handoff_op?.applied && !failed) { failed = true; throw new Error('lost save reply'); } };
  await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), /lost save reply/);
  const once = await hub.thread(id);
  await ops.runOperation(hub, id);
  const retried = await hub.thread(id);
  assert.deepEqual(retried.gallery.replies, once.gallery.replies); assert.deepEqual(retried.gallery.agreements, once.gallery.agreements);
  assert.deepEqual(retried.gallery.replies.map(r => r.id), ['r1', 'r2', 'r3']); assert.equal(retried.cards.filter(c => c.id === 'q1').length, 1);
  assert.equal(retried.cards.find(c => c.id === 'q1').retracted_at, undefined, 'the matching approval question stays');
  assert.ok(retried.cards.find(c => c.id === 'stale').retracted_at, 'other cards are still replaced');
  hub.save = save;
  const posted = await hub.thread(id); posted.handed_off = { head: parent }; await hub.save(posted);
  const before = structuredClone(await hub.thread(id));
  assert.equal((await ops.undo(hub, id)).outcome, 'undone');
  const after = await hub.thread(id);
  assert.deepEqual(after.gallery, before.gallery); assert.deepEqual(after.cards, before.cards);
});

test('imported approvals are read-only whatever their original state, and keep it exactly', async () => {
  for (const [name, edit, state] of [
    ['pending', q => { q.answered = false; delete q.answered_action; delete q.answered_value; delete q.answered_at; }, 'pending'],
    ['withdrawn', q => { q.answered = false; q.retracted_at = stamp(35); }, 'withdrawn'],
    ['replaced', q => { q.answered = false; q.replaced = true; }, 'replaced'],
    ['answered', () => {}, 'answered'],
  ]) {
    const { hub } = await groupHub('groups-readonly-');
    const src = sourceThread(); edit(src.cards.find(c => c.id === 'q1'));
    const file = exportFile(src);
    assert.equal(file.gallery.groups.approvals[0].state, state, name);
    await hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' }));
    const thread = await hub.thread(id), q = thread.cards.find(c => c.id === 'q1');
    assert.equal(q.mockups.read_only, true, name);
    if (state === 'pending') assert.ok(q.answered || q.resolved_at || q.replaced, 'a pending import can never be pressed');
    if (state === 'answered') assert.equal(q.answered_value, 'Approve');
    // A later local change to the card cannot alter what the re-export says about the imported choice.
    Object.assign(q, { answered: true, retracted_at: stamp(901) }); await hub.save(thread);
    assert.equal(exportFile(await hub.thread(id), 'd'.repeat(40)).gallery.groups.approvals[0].state, state, name);
  }
});

test('a group id reused with different members is refused before the branch claim', async () => {
  const file = exportFile(sourceThread());
  const cases = [
    ['reply members', t => { t.gallery.versions[1].delta.added = ['b']; t.gallery.versions[1].delta.removed = ['d']; }],
    ['reply version', t => { t.gallery.replies[0].version_id = 'B'; t.gallery.versions[1].reply_id = 'r1'; t.gallery.versions[2].reply_id = 'r2'; }],
    ['reply caption', t => { t.gallery.replies[0].caption = 'Different'; }],
    ['reply target', t => { t.gallery.replies[0].reply_to = 'queue-2'; }],
    ['approval members', t => { t.cards.find(c => c.id === 'q1').mockups.members = [{ id: 'a', version_id: 'A' }, { id: 'c', version_id: 'B' }]; }],
    ['approval group id', t => { t.cards.find(c => c.id === 'q1').mockups.group_id = 'ga-other'; }],
    ['approval group under another question', t => { t.cards.find(c => c.id === 'q1').id = 'q9'; }],
    ['reply id used as an approval group', t => { t.cards.find(c => c.id === 'q1').mockups.group_id = 'r1'; }],
    ['approval group id used as a reply', t => { t.gallery.replies[0].id = 'ga-1'; t.gallery.versions[1].reply_id = 'ga-1'; }],
    ['agreement', t => { t.gallery.agreements.q1.version_id = 'A'; }],
  ];
  for (const [name, edit] of cases) {
    const { hub, calls } = await groupHub('groups-conflict-');
    await hub.save(localThread(edit));
    const before = structuredClone(await hub.thread(id));
    await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file)), /conflict/, name);
    assert.deepEqual(await hub.thread(id), before, name); assert.deepEqual(calls, [], `${name}: no claim`);
  }
});

test('member cards from imported groups resolve through the existing file resolver', async () => {
  const { hub } = await groupHub('groups-access-');
  const file = exportFile(sourceThread());
  await hub.withThread(id, () => ops.createLocked(hub, { file, machine: 'hub', project: '/repo' }));
  const thread = await hub.thread(id);
  thread.machine = 'remote'; thread.worktree = null; thread.checkout_sha = sha;
  const requests = [];
  hub.client.call = async (_machine, _path, _method, input) => { requests.push(input); return { content: `<p>${input.file}</p>` }; };
  const { resolveMember } = require('../app/mockup-files.js');
  const ids = new Set([...thread.cards.find(c => c.id === 'q1').mockups.members.map(m => m.id), ...thread.gallery.versions.flatMap(v => v.members)]);
  for (const memberId of ids) {
    const card = thread.cards.find(c => c.id === memberId), resolved = await resolveMember(hub, thread, memberId);
    assert.deepEqual([resolved.name, resolved.width, resolved.height, resolved.title], [card.artifact, 390, 844, card.title]);
  }
  assert.ok(requests.every(r => r.slug === 'plan' && r.source === 'commit' && r.commit === sha && /^artifacts\/[abcd]\.html$/.test(r.file)));
  await assert.rejects(resolveMember(hub, thread, 'not-carried'), { status: 404 });
});

test('a version 4 file leaves existing replies and approvals alone', async () => {
  const { hub } = await groupHub('groups-v4-');
  await hub.save(localThread());
  const legacy = exportFile(sourceThread());
  legacy.version = 4; delete legacy.gallery.groups; legacy.history = legacy.history.map(({ id: _id, ...rest }) => rest);
  legacy.gallery.versions = legacy.gallery.versions.map(({ id, label, origin, created_at, members }) => ({ id, label, origin, created_at, members }));
  assert.equal(validateHandoffFile(JSON.stringify(legacy)).ok, true);
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), legacy));
  const thread = await hub.thread(id);
  assert.deepEqual(thread.gallery.replies.map(r => r.id), ['r1', 'r2']); assert.equal(thread.cards.filter(c => c.id === 'q1').length, 1);
  assert.equal(thread.gallery.warning, null);
});

test('a v5 file keeps its package fields in the operation', () => {
  const file = exportFile(sourceThread());
  file.package = { created_at: stamp(0), rev: 1, confirmed_rev: null, items: [], finished_at: null };
  file.package_of = { id: 'abcdef123457', title: 'T', item: 'i', item_title: 'I', scope: 's' };
  const op = ops.operation('advance', parent, file);
  assert.equal(op.package_fields.package.rev, 1); assert.equal(op.package_fields.package_of.item, 'i');
  const v3 = { ...file, version: 3 }; assert.equal(ops.operation('advance', parent, v3).package_fields, null);
});
test('a trimmed reply target does not conflict, two different ones do', async () => {
  const file = exportFile(sourceThread());
  for (const [name, local, incoming, ok] of [['local has none', null, 'queue-1', true], ['incoming trimmed', 'queue-1', null, true], ['both set and different', 'queue-2', 'queue-1', false]]) {
    const { hub, calls } = await groupHub('groups-trim-');
    await hub.save(localThread(t => { t.gallery.replies[0].reply_to = local; }));
    const f = structuredClone(file); f.gallery.groups.replies[0].reply_to = incoming;
    const run = hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), f));
    if (ok) { await run; assert.equal((await hub.thread(id)).gallery.replies.find(r => r.id === 'r1').reply_to, local, name); }
    else { await assert.rejects(run, /conflict/, name); assert.deepEqual(calls, []); }
  }
});

test('Advance renumbers a colliding reply sequence, keeps each source order and exports once', async () => {
  const { hub } = await groupHub('groups-seq-');
  await hub.withThread(id, () => ops.createLocked(hub, { file: exportFile(sourceThread()), machine: 'hub', project: '/repo' }));
  const local = await hub.thread(id);
  // A live reply here shares seq 3 and the acceptance time with the other replica's r3.
  local.gallery.versions.push({ id: 'LV', label: null, origin: 'publication', created_at: stamp(60), members: ['b'], prev_version_id: 'B', baseline: 'known', delta: { added: [], removed: ['c'], reordered: false, order: ['b'] }, reply_id: 'live' });
  local.gallery.replies.push({ id: 'live', version_id: 'LV', accepted_at: stamp(60), seq: 3, kind: 'removal', caption: null, reply_to: null, notes: {} });
  local.gallery.seq = 3; await hub.save(local);
  const newer = exportFile(sourceThread({ extra: true }));
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), newer));
  let after = await hub.thread(id);
  const seqs = after.gallery.replies.map(r => r.seq);
  assert.equal(new Set(seqs).size, seqs.length); assert.equal(after.gallery.seq, Math.max(...seqs));
  assert.equal(after.gallery.replies.find(r => r.id === 'live').seq, 3, 'the local reply keeps its number');
  assert.equal(after.gallery.replies.find(r => r.id === 'r3').imported, true);
  const first = exportFile(after).gallery.groups.replies.map(r => r.id);
  assert.deepEqual(first, ['r1', 'r2', 'live', 'r3'], 'local first on equal time, then the imported one');
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), newer));
  after = await hub.thread(id);
  assert.equal(after.gallery.replies.filter(r => r.id === 'r3').length, 1);
  assert.deepEqual(exportFile(after).gallery.groups.replies.map(r => r.id), first);
});

test('Advance refreshes a matching imported approval to its newer settlement and never back', async () => {
  const { hub } = await groupHub('groups-settle-');
  const pending = sourceThread();
  const q = pending.cards.find(c => c.id === 'q1');
  q.answered = false; delete q.answered_action; delete q.answered_at; delete q.answered_value; delete pending.gallery.agreements.q1;
  const pendingFile = exportFile(pending);
  assert.equal(pendingFile.gallery.groups.approvals[0].state, 'pending');
  await hub.withThread(id, () => ops.createLocked(hub, { file: pendingFile, machine: 'hub', project: '/repo' }));
  const settledFile = exportFile(sourceThread());
  assert.equal(settledFile.gallery.groups.approvals[0].settled_version_id, 'B');
  for (let i = 0; i < 2; i++) await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), settledFile));
  let thread = await hub.thread(id);
  let card = thread.cards.find(c => c.id === 'q1');
  assert.deepEqual([thread.cards.filter(c => c.id === 'q1').length, card.mockups.read_only, card.mockups.group_id, card.mockups.approve, card.mockups.swap, card.mockups.settled_version_id, card.answered_value], [1, true, 'ga-1', null, null, 'B', 'Approve']);
  const out = exportFile(thread).gallery.groups;
  assert.deepEqual([out.approvals[0].state, out.approvals[0].settled_version_id, out.approvals[0].answered_value], ['answered', 'B', 'Approve']);
  assert.deepEqual(out.approvals, settledFile.gallery.groups.approvals);
  // An older matching snapshot cannot take it back to pending.
  await hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), pendingFile));
  thread = await hub.thread(id);
  assert.deepEqual(exportFile(thread).gallery.groups.approvals, settledFile.gallery.groups.approvals);
  assert.equal(thread.gallery.agreements.q1.version_id, 'B');
});

// --- Archive: ownership of unfinished and exported handoffs --------------------------------------
const FENCE = { operation_id: 'archive-op', incarnation: 'inc-1', rev: 1, stopped: true, legacy_drained: true, released: true, worktrees: [] };
// A confirmed Archive of an active record carries that record's own incarnation (the hub's rule, which its State guard
// enforces on a stale save); only while the hub's Archive module is absent from this tree is it the fixed string.
function incarnationOf(record) { try { return require('../app/archive-confirmed.js').incarnationOf(record); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; return FENCE.incarnation; } }
const fenceFor = (record) => ({ ...FENCE, incarnation: incarnationOf(record) });
// A typed double of the machine's Archive identity contract on the handoff actions (agreed with the machine lane): which
// actions take which of the three identity fields, their value shapes, and the exact fence they must name.
const WIRE = ['archive_operation_id', 'archive_incarnation', 'next_incarnation'];
const ACCEPTS = { 'reopen-check': [3], 'claim-commit': [0, 3], 'claim-push': [0, 3], reopen: [0, 3], 'fast-forward': [0, 2], 'set-branch': [0, 2] };
function typedIdentity(input, fence) {
  const refuse = (message, status) => { throw Object.assign(new Error(message), { status }); };
  const given = WIRE.filter((key) => input[key] !== undefined);
  if (!(ACCEPTS[input.action] || [0]).includes(given.length) || !WIRE.slice(0, given.length).every((key) => given.includes(key))
    || given.some((key) => typeof input[key] !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input[key]))) refuse(`invalid archive identity for ${input.action}`, 422);
  if (given.length && (!fence || fence.operation_id !== input.archive_operation_id || fence.incarnation !== input.archive_incarnation)) refuse('no archive fence matches this identity', 409);
  return given.length;
}
async function archived(extra = {}, replies = {}) {
  const { makeTemp } = require('../../test-support/run-dir.js'); const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-archive-'), codeVersion: '' }); await hub.state.init(); hub.client.call = require('./helpers/handoff-plan.js').call();
  const calls = [];
  hub.client.handoff = async (_, input) => {
    calls.push(input); typedIdentity(input, (await hub.thread(id).catch(() => null))?._archive_operation);
    if (Object.hasOwn(replies, input.action)) { const value = replies[input.action]; return typeof value === 'function' ? value(input) : value; }
    return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, 'fast-forward': { result: 'ok' }, 'reopen-check': { ok: true }, reopen: { ok: true } })[input.action];
  };
  let restarts = 0; hub.restartLead = async () => { restarts++; };
  const thread = { id, machine: 'hub', project: '/repo', slug: 'plan', worktree: '/work', sessions: [], cards: [], pinned: {}, queues: {}, sent: [], archived: true, archived_at: '2026-12-11T00:00:00.000Z', _archive_operation: { ...FENCE }, ...extra };
  await hub.save(thread);
  return { hub, calls, thread, restarts: () => restarts };
}
const op = (patch = {}) => ({ ...ops.operation('advance', parent, { stage: 'approved', exported_at: 'date', history: [], thread: { verification: 'full' } }), ...patch });
const claims = (f) => f.calls.filter((c) => c.action.startsWith('claim-')).map((c) => c.action);

test('Archive closes an undispatched claim as local history and keeps the thread record', async () => {
  for (const patch of [{}, { claim_sha: sha, push_state: 'committed' }]) {
    const f = await archived({ handoff_op: op({ ...patch, kind: 'create' }) });
    const result = await ops.archiveOwnership(f.hub, f.thread);
    assert.deepEqual(result, { resolved: true, local: true, reasons: [] });
    const saved = await f.hub.thread(id); assert.equal(saved.handoff_op, undefined); assert.equal(saved.archived, true);
    assert.deepEqual(claims(f), []); assert.deepEqual(saved._archive_operation, FENCE);
  }
});

test('a possible claim closes only once its parent state is proven drained', async () => {
  const sent = { claim_sha: sha, push_state: 'sent' };
  for (const [reply, resolved] of [
    [{ result: 'parent', remote_tip: parent }, false], [{ result: 'parent', remote_tip: parent, drained: false }, false],
    [{ result: 'unknown' , drained: true }, false], [{ result: 'moved', remote_tip: 'e'.repeat(40), drained: true }, true], [{ result: 'parent', remote_tip: parent, drained: true }, true],
  ]) {
    const f = await archived({ handoff_op: op(sent) }, { 'claim-state': reply });
    const result = await ops.archiveOwnership(f.hub, f.thread);
    assert.equal(result.resolved, resolved, JSON.stringify(reply));
    const saved = await f.hub.thread(id); assert.equal(Boolean(saved.handoff_op), !resolved);
    assert.deepEqual(claims(f), ['claim-state']); assert.equal(f.calls[0].sha, sha); assert.equal(f.calls[0].parent, parent);
    if (!resolved) { assert.equal(result.reasons[0].location, '/work'); assert.equal(saved.handoff_op.claim_sha, sha); }
  }
  const lost = await archived({ handoff_op: op(sent) }, { 'claim-state': () => { throw new Error('offline'); } });
  assert.equal((await ops.archiveOwnership(lost.hub, lost.thread)).resolved, false); assert.ok((await lost.hub.thread(id)).handoff_op);
  const wait = await archived({ handoff_op: op(sent) }); assert.equal((await ops.archiveOwnership(wait.hub, wait.thread, { legacyDrained: false })).resolved, false); assert.deepEqual(wait.calls, []);
});

test('a landed claim finishes its ref and metadata in archive mode, without reopening or restarting', async () => {
  const f = await archived({ handoff_op: op({ claim_sha: sha, push_state: 'sent' }), handed_off: { head: parent } }, { 'claim-state': { result: 'landed', remote_tip: sha } });
  const result = await ops.archiveOwnership(f.hub, f.thread);
  assert.deepEqual(result, { resolved: true, local: true, reasons: [] });
  const saved = await f.hub.thread(id);
  assert.equal(saved.archived, true); assert.equal(saved.archived_at, '2026-12-11T00:00:00.000Z'); assert.deepEqual(saved._archive_operation, FENCE);
  assert.equal(saved.handed_off, null); assert.equal(saved.checkout_sha, sha); assert.equal(saved.verification, 'full'); assert.equal(saved.imported.stage, 'approved'); assert.equal(saved.handoff_op, undefined);
  assert.equal(f.calls.some((c) => ['reopen', 'claim-push', 'claim-commit', 'claim-revoke', 'kill'].includes(c.action)), false); assert.equal(f.restarts(), 0);
  // A checkout failure keeps the whole operation and the thread archived.
  const blocked = await archived({ handoff_op: op({ claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': { result: 'landed' }, inspect: { worktree_exists: true }, 'fast-forward': { result: 'failed', error: 'The worktree has diverged.' } });
  const held = await ops.archiveOwnership(blocked.hub, blocked.thread);
  assert.equal(held.resolved, false); assert.match(held.reasons[0].message, /diverged/); const kept = await blocked.hub.thread(id);
  assert.equal(kept.handoff_op.claim_landed, true); assert.equal(kept.archived, true); assert.equal(kept.imported, undefined);
});

test('away, local and unresolved export ownership, each under the exact Archive identity', async () => {
  const marker = { id: 'x1', head: parent, file: 'x1.json' };
  const away = await archived({ handed_off: { head: parent } });
  assert.deepEqual(await ops.archiveOwnership(away.hub, away.thread), { resolved: true, local: false, reasons: [] });
  // A handed-off copy that still holds an export marker is a hybrid and keeps custody.
  const hybrid = await archived({ handed_off: { head: parent }, _handoff_exports: { x1: marker } });
  assert.equal((await ops.archiveOwnership(hybrid.hub, hybrid.thread)).resolved, false);
  const local = await archived({}); assert.deepEqual(await ops.archiveOwnership(local.hub, local.thread), { resolved: true, local: true, reasons: [] });
  const open = await archived({ _handoff_exports: { x1: marker } });
  const held = await ops.archiveOwnership(open.hub, open.thread);
  assert.equal(held.resolved, false); assert.equal(held.local, false); assert.equal(held.reasons[0].code, 'handoff_unresolved'); assert.equal(held.reasons[0].location, '/work'); assert.match(held.reasons[0].message, /recovery is pending/);
  assert.deepEqual((await open.hub.thread(id))._handoff_exports, { x1: marker });
  const stale = { ...open.thread, _archive_operation: { operation_id: 'older', incarnation: 'inc-0' } };
  assert.equal((await ops.archiveOwnership(open.hub, stale)).reasons[0].code, 'archive_superseded');
  // The same predicate backs package projection.
  const { ownershipUnresolved } = require('../app/handoff.js');
  assert.equal(ownershipUnresolved(await open.hub.thread(id)), true); assert.equal(ownershipUnresolved(await away.hub.thread(id)), false); assert.equal(ownershipUnresolved({ handed_off: {}, handoff_op: {} }), true);
});

test('Retry and Cancel of an operation Archive owns settle it instead of reopening or deleting', async () => {
  const f = await archived({ handoff_op: op({ kind: 'create', claim_sha: sha, push_state: 'sent', claim_landed: true }) });
  const retried = await ops.runOperation(f.hub, id);
  assert.deepEqual(retried, { outcome: 'archived', id });
  let saved = await f.hub.thread(id); assert.equal(saved.archived, true); assert.equal(saved.handoff_op, undefined); assert.equal(f.restarts(), 0);
  assert.equal(f.calls.some((c) => ['reopen', 'running', 'kill'].includes(c.action)), false);
  const undecided = await archived({ handoff_op: op({ kind: 'create', claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': { result: 'unknown' } });
  await assert.rejects(ops.cancel(undecided.hub, id), (e) => e.status === 409 && /archived/.test(e.message));
  saved = await undecided.hub.thread(id); assert.ok(saved.handoff_op); assert.equal(saved.archived, true);
  assert.deepEqual(await ops.revokes(undecided.hub), []);
  const unsent = await archived({ handoff_op: op({ kind: 'create' }) });
  assert.deepEqual(await ops.cancel(unsent.hub, id), { outcome: 'archived', id });
  assert.ok(await unsent.hub.thread(id)); assert.deepEqual(await ops.revokes(unsent.hub), []);
});

test('an Archive that lands while a claim is in flight settles the operation without undoing the Archive', async () => {
  const f = await archived({ archived: false, archived_at: undefined, _archive_operation: undefined, handoff_op: op({ kind: 'advance' }) });
  const stored = await f.hub.thread(id); delete stored.archived_at; delete stored._archive_operation; stored.archived = false; await f.hub.save(stored);
  // Test-local double of the state guard: a stale save never drops a committed Archive fence.
  const save = f.hub.save.bind(f.hub);
  f.hub.save = async (value) => { const current = await f.hub.thread(value.id).catch(() => null); if (current?._archive_operation && !value._archive_operation) { value._archive_operation = current._archive_operation; value.archived = true; value.archived_at = current.archived_at; } return save(value); };
  let landed;
  f.hub.client.handoff = async (_, input) => {
    f.calls.push(input);
    if (input.action === 'claim-push') { const current = await f.hub.thread(id); current.archived = true; current.archived_at = '2026-12-11T00:00:00.000Z'; current._archive_operation = landed = fenceFor(current); await save(current); return { result: 'landed' }; }
    return ({ inspect: { worktree_exists: false }, known: { checked_out: [] }, 'claim-commit': { sha }, 'claim-state': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { ok: true } })[input.action];
  };
  const result = await f.hub.withThread(id, async () => ops.runLocked(f.hub, await f.hub.thread(id)));
  assert.deepEqual(result, { outcome: 'archived', id });
  const saved = await f.hub.thread(id);
  assert.equal(saved.archived, true); assert.deepEqual(saved._archive_operation, landed); assert.equal(saved.checkout_sha, sha); assert.equal(saved.handoff_op, undefined);
  assert.equal(f.calls.some((c) => c.action === 'reopen'), false); assert.equal(f.calls.some((c) => c.action === 'kill'), false);
});

test('an explicit Undo after Archive reopens with the exact old fence and a new incarnation', async () => {
  const f = await archived({ handed_off: { head: parent, at: 'x', stage: 'approved' }, archived_queue: [{ text: 'old', at: 'x', state: 'unsent' }], _archive_incarnation: 'inc-1' });
  const result = await ops.undo(f.hub, id);
  assert.equal(result.outcome, 'undone');
  const reopen = f.calls.find((c) => c.action === 'reopen');
  assert.equal(reopen.archive_operation_id, 'archive-op'); assert.equal(reopen.archive_incarnation, 'inc-1'); assert.match(reopen.next_incarnation, /^[0-9a-f-]{36}$/);
  const saved = await f.hub.thread(id);
  assert.equal(saved.archived, false); assert.equal(saved._archive_operation, undefined); assert.equal(saved._archive_incarnation, reopen.next_incarnation);
  // Archived queued text stays read-only history: nothing is moved into a delivery queue.
  assert.deepEqual(saved.archived_queue, [{ text: 'old', at: 'x', state: 'unsent' }]); assert.deepEqual(saved.queues, {}); assert.deepEqual((saved.sessions || []).map((s) => s.queue || []), []);
  assert.equal(f.restarts(), 1);
});

test('reimport is refused while an earlier export or operation could still change ownership', async () => {
  const file = { thread: { id, title: 'T', slug: 'plan' }, head: sha, stage: 'approved', exported_at: 'date', history: [], repository: 'github.com/o/r' };
  const f = await archived({ _handoff_exports: { x1: { id: 'x1', head: parent, file: 'x1.json' } } });
  await assert.rejects(f.hub.withThread(id, async () => ops.advanceLocked(f.hub, await f.hub.thread(id), file)), (e) => e.status === 409 && /still being settled/.test(e.message));
  assert.equal(f.calls.some((c) => c.action === 'claim-commit'), false); assert.equal((await f.hub.thread(id)).handoff_op, undefined);
  const g = await archived({ handed_off: { head: parent }, handoff_op: op({ kind: 'undo', claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': { result: 'unknown' } });
  await assert.rejects(ops.undo(g.hub, id), /archived/); assert.equal(g.calls.some((c) => c.action === 'reopen'), false);
  assert.equal((await g.hub.thread(id)).archived, true);
});

test('a claim records its commit and dispatch boundary before the push leaves', async () => {
  const f = fixture({ 'claim-push': () => ({ result: 'unknown', error: 'network' }) });
  await assert.rejects(ops.claim(f.hub, f.thread, false), /network/);
  assert.deepEqual(f.saves.map((s) => s.handoff_op.push_state), ['committed', 'sent']);
});

// --- Archive, second attempt: admitted machine writes, reopen gate, cancel and revoke entries ------
// Uses the real admission module when the hub has one; otherwise a copy of its contract (a per-thread chain on
// `hub.archiveAdmissions`) so the same observations hold on both.
function fakeAdmission(t) {
  const Module = require('node:module'); const path = require('node:path');
  try { require('../app/archive-confirmed.js'); return; } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  const file = path.join(__dirname, '..', 'app', 'archive-confirmed.virtual.js');
  const fake = new Module(file); fake.filename = file; fake.loaded = true;
  fake.exports = { withAdmission(hub, key, fn) {
    const chains = hub.archiveAdmissions ||= new Map();
    const previous = chains.get(key) || Promise.resolve();
    const work = previous.catch(() => {}).then(fn);
    const retained = work.catch(() => {}).finally(() => { if (chains.get(key) === retained) chains.delete(key); });
    chains.set(key, retained);
    return work;
  } };
  require.cache[file] = fake;
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, ...rest) { return request === './archive-confirmed.js' && /viewer\/app\//.test(parent?.filename || '') ? file : resolve.call(this, request, parent, ...rest); };
  t.after(() => { Module._resolveFilename = resolve; delete require.cache[file]; });
}
function guardArchive(hub) {
  const save = hub.save.bind(hub);
  // Like the State guard: a stale save never drops the fence or an older revision of it; a newer revision is a settlement.
  hub.save = async (value) => {
    const current = await hub.thread(value.id).catch(() => null); const stored = current?._archive_operation;
    if (stored && !value._archive_incarnation && (!value._archive_operation || (value._archive_operation.rev || 0) < (stored.rev || 0))) { value._archive_operation = structuredClone(stored); value.archived = true; value.archived_at = current.archived_at; }
    return save(value);
  };
}
const active = (extra = {}) => ({ archived: false, archived_at: undefined, _archive_operation: undefined, ...extra });
const tick = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

test('claim, fast-forward, ref and reopen writes dispatch inside a short Archive admission and are awaited outside it', async (t) => {
  fakeAdmission(t);
  for (const worktree of [false, true]) {
    const f = await archived(active({ handoff_op: op({ kind: 'advance' }) }), { inspect: { worktree_exists: worktree, relation: 'same' }, status: { branch: `wc/${id}`, dirty: false } });
    const seen = [];
    const base = f.hub.client.handoff;
    f.hub.client.handoff = async (m, input) => {
      if (!['claim-commit', 'claim-push', 'fast-forward', 'set-branch', 'reopen'].includes(input.action)) return base(m, input);
      const entry = { action: input.action, inside: f.hub.archiveAdmissions?.has(id) === true };
      const reply = await base(m, input); await tick(); entry.after = f.hub.archiveAdmissions?.has(id) === true; seen.push(entry); return reply;
    };
    await f.hub.withThread(id, async () => ops.runLocked(f.hub, await f.hub.thread(id)));
    assert.deepEqual(seen.map((s) => s.action), ['claim-commit', 'claim-push', worktree ? 'fast-forward' : 'set-branch', 'reopen']);
    assert.deepEqual(seen.map((s) => s.inside), [true, true, true, true], 'dispatched inside the admission');
    assert.deepEqual(seen.map((s) => s.after), [false, false, false, false], 'the admission is not held across the reply');
  }
});

test('an Archive that lands between the claim commit and the push stops the dispatch and settles the claim as undispatched', async (t) => {
  fakeAdmission(t);
  const f = await archived(active({ handoff_op: op({ kind: 'create' }) })); guardArchive(f.hub); let landed;
  const base = f.hub.client.handoff;
  f.hub.client.handoff = async (m, input) => {
    const reply = await base(m, input);
    if (input.action === 'claim-commit') { const current = await f.hub.thread(id); current.archived = true; current.archived_at = '2026-12-11T00:00:00.000Z'; current._archive_operation = landed = fenceFor(current); await f.hub.save(current); }
    return reply;
  };
  const result = await f.hub.withThread(id, async () => ops.runLocked(f.hub, await f.hub.thread(id)));
  assert.deepEqual(result, { outcome: 'archived', id }); assert.deepEqual(claims(f), ['claim-commit']);
  const saved = await f.hub.thread(id); assert.equal(saved.archived, true); assert.equal(saved.handoff_op, undefined); assert.deepEqual(saved._archive_operation, landed); assert.equal(f.restarts(), 0);
  assert.equal(f.calls.some((c) => ['reopen', 'kill', 'fast-forward', 'set-branch'].includes(c.action)), false);
});

test('an explicit reopen dispatches its claim only after the Archive proved its stop and settled conflicting custody', async (t) => {
  fakeAdmission(t);
  const handed = { head: parent, at: 'x', stage: 'approved' };
  const refused = [
    ['agents not confirmed stopped', { stopped: false }],
    ['earlier work not drained', { legacy_drained: false }],
    ['checkout not settled yet', { released: false, complete: false }],
    ['retained checkout is this checkout', { worktrees: [{ path: '/work', reason: 'dirty detached' }] }],
    ['retained checkout inside this one', { worktrees: [{ path: '/work/sub', reason: 'rebase in progress' }] }],
    ['retained checkout holds this branch', { worktrees: [{ path: '/elsewhere/x', branch: `wc/${id}`, reason: 'dirty' }] }],
    ['retained entry with no location', { worktrees: [{ reason: 'unknown' }] }],
    ['attention at this checkout', { machine_attention: [{ code: 'kept', message: 'kept', location: '/work' }] }],
  ];
  for (const [label, patch] of refused) {
    const f = await archived({ handed_off: handed, _archive_operation: { ...FENCE, ...patch } });
    await assert.rejects(ops.undo(f.hub, id), (e) => e.status === 409 && /archived/.test(e.message), label);
    assert.deepEqual(claims(f), [], label); const saved = await f.hub.thread(id);
    assert.equal(saved.handoff_op, undefined, label); assert.equal(saved.archived, true, label); assert.ok(saved.handed_off, label);
  }
  const live = await archived({ handed_off: handed, sessions: [{ name: 'lead', role: 'lead', live: true, queue: [] }] });
  await assert.rejects(ops.undo(live.hub, id), /not confirmed stopped/); assert.deepEqual(claims(live), []);
  // Independent retained data elsewhere does not block the reopen, and neither does a completed Archive.
  for (const patch of [{ worktrees: [{ path: '/elsewhere/other', reason: 'dirty detached' }] }, { machine_attention: [{ code: 'kept', message: 'kept', location: '/elsewhere/other' }], released: true }, { released: false, complete: true }]) {
    const f = await archived({ handed_off: handed, _archive_operation: { ...FENCE, ...patch } });
    assert.equal((await ops.undo(f.hub, id)).outcome, 'undone'); assert.equal(f.calls.find((c) => c.action === 'reopen').archive_operation_id, 'archive-op');
    assert.deepEqual((await f.hub.thread(id))._archive_operation, undefined);
  }
});

test('the reopen gate is checked again at dispatch, so custody that appears after the commit stops the push', async (t) => {
  fakeAdmission(t);
  const f = await archived({ handed_off: { head: parent, at: 'x', stage: 'approved' } }); guardArchive(f.hub);
  const base = f.hub.client.handoff;
  f.hub.client.handoff = async (m, input) => {
    const reply = await base(m, input);
    if (input.action === 'claim-commit') { const current = await f.hub.thread(id); current._archive_operation.worktrees = [{ path: '/work', reason: 'dirty detached' }]; current._archive_operation.rev = 2; await f.hub.save(current); }
    return reply;
  };
  await assert.rejects(ops.undo(f.hub, id), /retained checkout still needs attention/);
  assert.deepEqual(claims(f), ['claim-commit']); const saved = await f.hub.thread(id);
  assert.equal(saved.archived, true); assert.equal(saved.handoff_op.claim_sha, sha); assert.equal(saved.handoff_op.push_state, 'committed'); assert.equal(f.calls.some((c) => c.action === 'reopen'), false);
});

test('a reopen leaves the delivery queues empty, keeps the archived history and unresolved export evidence out of the way', async (t) => {
  fakeAdmission(t);
  const staged = await require('../../test-support/run-dir.js').makeTemp('reopen-queues-');
  const f = await archived({ handed_off: { head: parent, at: 'x', stage: 'approved' }, archived_queue: [{ text: 'old', at: 'x', state: 'unsent' }], sessions: [{ name: 'lead', role: 'lead', live: false, queue: [{ text: 'stale' }] }], queues: { lead: [{ text: 'stale too' }] } });
  void staged;
  const result = await ops.undo(f.hub, id);
  assert.equal(result.outcome, 'undone'); const saved = await f.hub.thread(id);
  assert.deepEqual(saved.sessions[0].queue, []); assert.deepEqual(saved.queues, { lead: [] });
  assert.deepEqual(saved.archived_queue, [{ text: 'old', at: 'x', state: 'unsent' }]);
  assert.equal(saved._archive_incarnation, f.calls.find((c) => c.action === 'reopen').next_incarnation);
});

test('Cancel decides inside the Archive admission: an Archive that wins keeps the record and writes no revoke entry', async (t) => {
  fakeAdmission(t);
  const f = await archived(active({ handoff_op: op({ kind: 'create', claim_sha: sha, push_state: 'sent' }) }), { 'claim-state': { result: 'unknown' } }); guardArchive(f.hub);
  const { withAdmission } = require('../app/handoff.js').admit.length ? { withAdmission: (hub, key, fn) => require('../app/handoff.js').admit(hub, key, fn) } : {};
  let release; const held = withAdmission(f.hub, id, () => new Promise((resolve) => { release = resolve; }));
  let settled = false; const cancelling = ops.cancel(f.hub, id).then((value) => { settled = true; return value; }, (error) => { settled = true; throw error; });
  await tick(40); assert.equal(settled, false, 'cancel waits for the admission');
  const current = await f.hub.thread(id); current.archived = true; current.archived_at = '2026-12-11T00:00:00.000Z'; current._archive_operation = fenceFor(current); await f.hub.save(current);
  release(); await held;
  await assert.rejects(cancelling, (e) => e.status === 409 && /archived/.test(e.message));
  const saved = await f.hub.thread(id); assert.equal(saved.archived, true); assert.ok(saved.handoff_op); assert.deepEqual(await ops.revokes(f.hub), []);
});

test('a claim Archive settles retires its cancelled-claim revoke entry and is never revoked', async () => {
  for (const [reply, expectOp] of [[{ result: 'landed', remote_tip: sha }, undefined], [{ result: 'parent', remote_tip: parent, drained: true }, undefined]]) {
    const f = await archived({ handoff_op: op({ claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': reply });
    await ops.writeRevokes(f.hub, [{ thread_id: id, project: '/repo', machine: 'hub', branch: `wc/${id}`, parent, sha, until: new Date(Date.now() + 86400000).toISOString() }]);
    assert.equal((await ops.archiveOwnership(f.hub, f.thread)).resolved, true);
    assert.deepEqual(await ops.revokes(f.hub), []); await ops.sweep(f.hub);
    assert.equal(f.calls.some((c) => c.action === 'claim-revoke'), false); assert.equal((await f.hub.thread(id)).handoff_op, expectOp); assert.equal((await f.hub.thread(id)).archived, true);
  }  // An entry for a claim already applied to this checkout is dropped, not revoked, even when no operation is left.
  const applied = await archived({ checkout_sha: sha });
  await ops.writeRevokes(applied.hub, [{ thread_id: id, project: '/repo', machine: 'hub', branch: `wc/${id}`, parent, sha, until: new Date(Date.now() + 86400000).toISOString() }]);
  await ops.sweep(applied.hub); assert.equal(applied.calls.some((c) => c.action === 'claim-revoke'), false); assert.deepEqual(await ops.revokes(applied.hub), []);
});

test('a landed import never deletes unresolved export evidence; Undo keeps it and drops only the old download binding', async (t) => {
  fakeAdmission(t);
  const fsp = require('node:fs/promises'); const pathm = require('node:path');
  const marker = { id: 'x1', head: parent, file: 'x1.json', sha256: 'z', size: 1 };
  const stage = async (hub) => { const dir = pathm.join(hub.stateDir, 'handoffs', 'staging', id); await fsp.mkdir(dir, { recursive: true }); await fsp.writeFile(pathm.join(dir, 'x1.json'), 'bytes'); return dir; };
  // Landed claim of an archived thread.
  const landed = await archived({ handoff_op: op({ claim_sha: sha, push_state: 'sent' }), _handoff_exports: { x1: marker }, _handoff_export_revision: 3 }, { 'claim-state': { result: 'landed' } });
  const dir = await stage(landed.hub);
  const held = await ops.archiveOwnership(landed.hub, landed.thread);
  assert.equal(held.resolved, false); assert.match(held.reasons[0].message, /recovery is pending/);
  const kept = await landed.hub.thread(id); assert.equal(kept.handoff_op, undefined); assert.equal(kept.checkout_sha, sha); assert.deepEqual(Object.keys(kept._handoff_exports), ['x1']);
  assert.equal(await fsp.readFile(pathm.join(dir, 'x1.json'), 'utf8'), 'bytes');
  // Undo of a handed-off copy that holds an unsettled attempt.
  const undone = await archived(active({ handed_off: { head: parent, at: 'x', stage: 'approved' }, _handed_off_export: { id: 'x1', sha256: 'z' }, _handoff_exports: { x1: marker }, _handoff_export_revision: 3 }));
  const udir = await stage(undone.hub);
  assert.equal((await ops.undo(undone.hub, id)).outcome, 'undone');
  const after = await undone.hub.thread(id); assert.equal(after.handed_off, null); assert.equal(after._handed_off_export, undefined); assert.deepEqual(Object.keys(after._handoff_exports), ['x1']);
  assert.equal(await fsp.readFile(pathm.join(udir, 'x1.json'), 'utf8'), 'bytes');
  // A reimport (advance) behaves the same.
  const file = { thread: { id, title: 'T', slug: 'plan' }, head: sha, stage: 'approved', exported_at: 'date', history: [], repository: 'github.com/o/r' };
  const reimport = await archived(active({ _handoff_exports: { x1: marker }, _handoff_export_revision: 3 }), { inspect: { worktree_exists: false, repository: 'github.com/o/r' } });
  const rdir = await stage(reimport.hub);
  await reimport.hub.withThread(id, async () => ops.advanceLocked(reimport.hub, await reimport.hub.thread(id), file));
  assert.deepEqual(Object.keys((await reimport.hub.thread(id))._handoff_exports), ['x1']); assert.equal(await fsp.readFile(pathm.join(rdir, 'x1.json'), 'utf8'), 'bytes');
});

// --- Archive, third attempt: the machine's reopen preflight and the identity each write carries ---------------------
const handedOff = { head: parent, at: 'x', stage: 'approved' };
const identity = (call) => WIRE.filter((key) => call[key] !== undefined);
const reopenFile = { thread: { id, title: 'T', slug: 'plan' }, head: sha, stage: 'approved', exported_at: 'date', history: [], repository: 'github.com/o/r' };

test('an explicit reopen checks with the machine before any claim, then every scoped write names the exact Archive', async (t) => {
  fakeAdmission(t);
  for (const worktree of [false, true]) {
    const archive = { ...FENCE, worktrees: worktree ? [] : [{ worktree: '/work', removed: true }] };
    const f = await archived({ handed_off: handedOff, _archive_incarnation: 'inc-1', _archive_operation: archive }, { inspect: { worktree_exists: worktree, relation: 'same', repository: 'github.com/o/r' }, status: { branch: `wc/${id}`, dirty: false } });
    assert.equal((await ops.undo(f.hub, id)).outcome, 'undone');
    const scoped = f.calls.filter((c) => ACCEPTS[c.action]);
    assert.deepEqual(scoped.map((c) => c.action), ['reopen-check', 'claim-commit', 'claim-push', worktree ? 'fast-forward' : 'set-branch', 'reopen']);
    // The preflight is the first machine call of the whole operation: before preclaim reads, before any claim.
    assert.equal(f.calls[0].action, 'reopen-check');
    const check = f.calls[0]; assert.match(check.next_incarnation, /^[0-9a-f-]{36}$/); assert.equal(check.archive_operation_id, 'archive-op'); assert.equal(check.archive_incarnation, 'inc-1');
    const exact3 = { archive_operation_id: 'archive-op', archive_incarnation: 'inc-1', next_incarnation: check.next_incarnation };
    for (const call of scoped) {
      const expected = ['fast-forward', 'set-branch'].includes(call.action) ? 2 : 3;
      assert.deepEqual(identity(call), WIRE.slice(0, expected), call.action);
      for (const key of WIRE.slice(0, expected)) assert.equal(call[key], exact3[key], `${call.action} ${key}`);
    }
    // Reads and the kill/running calls never carry an identity.
    assert.deepEqual(f.calls.filter((c) => !ACCEPTS[c.action] && identity(c).length).map((c) => c.action), []);
    assert.equal(f.calls.find((c) => c.action === 'reopen').next_incarnation, (await f.hub.thread(id))._archive_incarnation);
  }
});

test('an ordinary Undo or reimport of an active thread carries no Archive identity and sends no preflight', async (t) => {
  fakeAdmission(t);
  const f = await archived(active({ handed_off: handedOff }));
  assert.equal((await ops.undo(f.hub, id)).outcome, 'undone');
  assert.deepEqual(f.calls.filter((c) => identity(c).length || c.action === 'reopen-check'), []);
  assert.ok(f.calls.some((c) => c.action === 'reopen'));
});

test('only an exact { ok: true } preflight lets an Undo or reimport mutate anything', async (t) => {
  fakeAdmission(t);
  const refused = [
    ['not ok', { ok: false }], ['empty', {}], ['truthy but not true', { ok: 'true' }], ['extra field', { ok: true, fence_retired: true }],
    ['no reply', undefined], ['not an object', 'ok'], ['failed result', { result: 'failed', error: 'a worktree is still retained' }],
    ['machine error', () => { throw Object.assign(new Error('machine is busy'), { status: 409 }); }], ['transport error', () => { throw new Error('socket hang up'); }],
  ];
  for (const [label, reply] of refused) {
    const u = await archived({ handed_off: handedOff, _archive_incarnation: 'inc-1' }, { 'reopen-check': reply });
    await assert.rejects(ops.undo(u.hub, id), (e) => e.status === 409 && /not confirmed that it can be reopened/.test(e.message), label);
    assert.deepEqual(u.calls.map((c) => c.action), ['reopen-check'], `undo ${label}`);
    const kept = await u.hub.thread(id); assert.equal(kept.archived, true); assert.equal(kept.handoff_op, undefined); assert.deepEqual(kept._archive_operation, FENCE); assert.equal(kept.handed_off.head, parent);
    const r = await archived({ _archive_incarnation: 'inc-1' }, { 'reopen-check': reply, inspect: { worktree_exists: false, repository: 'github.com/o/r' } });
    await assert.rejects(r.hub.withThread(id, async () => ops.advanceLocked(r.hub, await r.hub.thread(id), reopenFile)), (e) => e.status === 409, label);
    assert.deepEqual(r.calls.map((c) => c.action), ['reopen-check'], `reimport ${label}`);
    assert.equal((await r.hub.thread(id)).handoff_op, undefined);
  }
  assert.match((await (async () => { const u = await archived({ handed_off: handedOff }, { 'reopen-check': { result: 'failed', error: 'a worktree is still retained' } }); return ops.undo(u.hub, id).catch((e) => e); })()).message, /still retained/);
});

test('the Archive identity is read fresh before each dispatch and a changed one stops the write', async (t) => {
  fakeAdmission(t);
  // A different Archive appears only in the reads made after `swap()`; the stored record is not rewritten, so the check
  // holds whatever the State guard does with a stale save.
  const swapped = async (replies, patch) => {
    const f = await archived({ handed_off: handedOff }, replies); const original = f.hub.thread.bind(f.hub); let on = false;
    f.hub.thread = async (key) => { const record = await original(key); if (on && record._archive_operation) record._archive_operation = { ...record._archive_operation, rev: 2, ...patch }; return record; };
    f.swap = () => { on = true; }; return f;
  };
  // A different Archive replaces the fence while the preflight is in flight: the claim never leaves.
  const a = await swapped({ 'reopen-check': async () => { a.swap(); return { ok: true }; } }, { operation_id: 'archive-op-2', incarnation: 'inc-2' });
  assert.deepEqual(await ops.undo(a.hub, id), { outcome: 'archived', id });
  assert.deepEqual(claims(a), []); assert.equal(a.calls.some((c) => c.action === 'reopen'), false); assert.equal((await a.hub.thread(id)).archived, true); assert.equal((await a.hub.thread(id)).handoff_op, undefined);
  // The same happens between the claim commit and its push: no write names the Archive that is gone.
  const b = await swapped({ 'claim-commit': async () => { b.swap(); return { sha }; } }, { operation_id: 'archive-op-3', incarnation: 'inc-3' });
  assert.deepEqual(await ops.undo(b.hub, id), { outcome: 'archived', id });
  assert.deepEqual(b.calls.map((c) => c.action).filter((x) => ACCEPTS[x]), ['reopen-check', 'claim-commit']); assert.equal((await b.hub.thread(id)).handoff_op, undefined);
  // Custody that appears after the preflight stops the next scoped write. Same Archive, newer revision: an explicit settlement.
  const d = await archived({ handed_off: handedOff }, { 'claim-commit': async () => { const current = await d.hub.thread(id); current._archive_operation.rev = 2; current._archive_operation.worktrees = [{ path: '/work', reason: 'dirty detached' }]; await d.hub.save(current); return { sha }; } });
  guardArchive(d.hub);
  await assert.rejects(ops.undo(d.hub, id), /retained checkout still needs attention/);
  assert.deepEqual(d.calls.map((x) => x.action).filter((x) => ACCEPTS[x]), ['reopen-check', 'claim-commit']);
  // An operation that names an Archive the record no longer holds does not guess at an identity: nothing is sent.
  const named = { operation_id: 'archive-op', incarnation: 'inc-1', next_incarnation: 'next-1' };
  const c = await archived({ _archive_operation: undefined, archived: false, handed_off: handedOff, handoff_op: op({ kind: 'undo', reopen_archive: named }) });
  await assert.rejects(ops.runOperation(c.hub, id), (e) => e.status === 409 && /Archive changed/.test(e.message));
  assert.deepEqual(c.calls.map((x) => x.action).filter((x) => ACCEPTS[x]), []);
});

test('a retry that never reached its claim repeats the exact preflight; one that reached it does not', async (t) => {
  fakeAdmission(t);
  let commits = 0;
  const f = await archived({ handed_off: handedOff, _archive_incarnation: 'inc-1' }, { 'claim-commit': () => { if (++commits === 1) throw new Error('commit failed'); return { sha }; } });
  await assert.rejects(ops.undo(f.hub, id), /commit failed/);
  const first = f.calls.find((c) => c.action === 'reopen-check'); assert.equal((await f.hub.thread(id)).handoff_op.reopen_archive.next_incarnation, first.next_incarnation);
  await ops.runOperation(f.hub, id);
  const checks = f.calls.filter((c) => c.action === 'reopen-check');
  assert.equal(checks.length, 2); assert.deepEqual(identity(checks[1]), WIRE); for (const key of WIRE) assert.equal(checks[1][key], first[key]);
  assert.ok(f.calls.findIndex((c) => c.action === 'reopen-check' && c !== first) < f.calls.findLastIndex((c) => c.action === 'claim-commit'));
  assert.equal(f.calls.find((c) => c.action === 'reopen').next_incarnation, first.next_incarnation);
  // The retry's preflight is a gate too: a refusal writes nothing.
  let ok = true; commits = 0;
  const g = await archived({ handed_off: handedOff, _archive_incarnation: 'inc-1' }, { 'claim-commit': () => { if (++commits === 1) throw new Error('commit failed'); return { sha }; }, 'reopen-check': () => (ok ? { ok: true } : { ok: false }) });
  await assert.rejects(ops.undo(g.hub, id), /commit failed/); ok = false;
  await assert.rejects(ops.runOperation(g.hub, id), /not confirmed that it can be reopened/);
  assert.equal(g.calls.filter((c) => c.action === 'claim-commit').length, 1); assert.equal(g.calls.some((c) => c.action === 'reopen'), false);
  ok = true; commits = 5; await ops.runOperation(g.hub, id); assert.equal(g.calls.filter((c) => c.action === 'claim-commit').length, 2);
});

test('a settlement in archive mode names the Archive it runs under on its checkout write, from the fresh record', async (t) => {
  fakeAdmission(t);
  for (const worktree of [true, false]) {
    const f = await archived({ handoff_op: op({ claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': { result: 'landed' }, inspect: { worktree_exists: worktree } });
    assert.deepEqual(await ops.archiveOwnership(f.hub, f.thread), { resolved: true, local: true, reasons: [] });
    const write = f.calls.find((c) => c.action === (worktree ? 'fast-forward' : 'set-branch'));
    assert.deepEqual(identity(write), ['archive_operation_id', 'archive_incarnation']); assert.equal(write.archive_operation_id, 'archive-op'); assert.equal(write.archive_incarnation, 'inc-1');
    assert.equal(f.calls.some((c) => ['reopen', 'reopen-check', 'claim-commit', 'claim-push'].includes(c.action)), false);
  }
  // A record without a confirmed fence has no identity to name, so the legacy call carries none.
  const legacy = await archived({ _archive_operation: undefined, handoff_op: op({ claim_sha: sha, push_state: 'sent' }) }, { 'claim-state': { result: 'landed' }, inspect: { worktree_exists: false } });
  await ops.settleArchivedOp(legacy.hub, await legacy.hub.thread(id)); assert.deepEqual(identity(legacy.calls.find((c) => c.action === 'set-branch')), []);
});

test('the typed machine double refuses a wrong shape, so the tests above would notice one', () => {
  const run = (input, fence = { operation_id: 'archive-op', incarnation: 'inc-1' }) => { try { return typedIdentity(input, fence); } catch (e) { return e.status; } };
  assert.equal(run({ action: 'reopen-check' }), 422); assert.equal(run({ action: 'inspect', archive_operation_id: 'archive-op', archive_incarnation: 'inc-1' }), 422);
  assert.equal(run({ action: 'fast-forward', archive_operation_id: 'archive-op', archive_incarnation: 'inc-1', next_incarnation: 'n' }), 422);
  assert.equal(run({ action: 'claim-push', archive_operation_id: 'archive-op', archive_incarnation: 'inc-1' }), 422);
  assert.equal(run({ action: 'claim-push', archive_operation_id: 'other', archive_incarnation: 'inc-1', next_incarnation: 'n' }), 409);
  assert.equal(run({ action: 'reopen', archive_operation_id: 'archive-op', archive_incarnation: 'inc-1', next_incarnation: 'n' }, null), 409);
  assert.equal(run({ action: 'set-branch', archive_operation_id: 'archive-op', archive_incarnation: 'inc-1' }), 2); assert.equal(run({ action: 'claim-commit' }), 0);
});

test('saved operation and revocation retain their branch, with old records on the ID-only branch', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: await makeTemp('handoff-branch-') }); await hub.state.init();
  hub.client.call = require('./helpers/handoff-plan.js').call();
  const named = `wc/readable/${id}`, calls = [];
  hub.client.handoff = async (_, input) => {
    calls.push(input);
    return ({ inspect: { worktree_exists: true, relation: 'same' }, status: { branch: input.branch || `wc/${id}` }, 'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'fast-forward': { result: 'ok' }, reopen: { ok: true }, 'claim-revoke': { result: 'revoked' } })[input.action];
  };
  for (const branch of [named, undefined]) {
    const op = ops.operation('undo', parent, null); if (branch) op.branch = branch;
    await hub.save({ id, machine: 'hub', project: '/repo', worktree: '/work', branch: named, sessions: [], cards: [], pinned: {}, handoff_op: op });
    calls.length = 0;
    await hub.withThread(id, async () => ops.runLocked(hub, await hub.thread(id)));
    for (const action of ['inspect', 'status', 'claim-push', 'fast-forward']) {
      const input = calls.find(c => c.action === action); assert.ok(input, action);
      assert.equal(input.branch || `wc/${id}`, branch || `wc/${id}`, action);
    }
    op.claim_sha = sha; op.claim_landed = false;
    await hub.save({ id, machine: 'hub', project: '/repo', branch: named, sessions: [], handoff_op: op });
    await ops.cancel(hub, id);
    const [entry] = await ops.revokes(hub); assert.equal(entry.branch, branch || `wc/${id}`);
    if (!branch) { delete entry.branch; await ops.writeRevokes(hub, [entry]); }
    calls.length = 0; await ops.sweep(hub);
    assert.equal(calls.find(c => c.action === 'claim-revoke').branch, branch || `wc/${id}`);
    await ops.writeRevokes(hub, []);
  }
});

test('a retained checkout on the saved named branch blocks reopen', async (t) => {
  fakeAdmission(t);
  const branch = `wc/readable/${id}`;
  const f = await archived({ branch, handed_off: { head: parent, at: 'x', stage: 'approved' }, _archive_operation: { ...FENCE, worktrees: [{ path: '/elsewhere', branch, reason: 'dirty' }] } });
  await assert.rejects(ops.undo(f.hub, id), /retained checkout still needs attention/);
  assert.deepEqual(claims(f), []);
});

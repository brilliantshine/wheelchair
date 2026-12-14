'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, close, setup } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const projectFollow = require('../app/project-follow.js');
const projectDelegation = require('../app/project-delegation.js');

const PROJECT = '/tmp/delegation-project';
const OTHER_PROJECT = '/tmp/other-delegation-project';

async function seedThread(c, fields = {}) {
  const record = {
    ...emptyThread({ machine: 'hub', project: PROJECT }),
    sessions: [{ name: `wc-src-lead-${Math.random().toString(36).slice(2, 7)}`, role: 'lead', live: true, status: 'running', ready: true, created_at: '2026-12-14T00:00:00.000Z' }],
    ...fields,
  };
  const dir = path.join(c.state, 'threads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${record.id}.json`), JSON.stringify(record));
  return record;
}

async function createProjectLead(c, machine = 'hub', projectPath = PROJECT) {
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', assistant: 'off' } })).status, 200);
  const res = await api(c, '/project-leads', { method: 'POST', body: { machine, path: projectPath } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.thread;
}

function addReadyProjectLead(record, name = 'wc-pl-lead') {
  record.sessions.push({
    name, role: 'lead', live: true, ready: true, status: 'ready', machine: record.machine,
    worktree: `/tmp/project-lead-${record.id}`, created_at: '2026-12-14T00:00:00.000Z',
  });
}

async function makeHubFromSetup(c, existingStateDir = null) {
  const stateDir = existingStateDir || await makeDir('project-delegation-hub-');
  if (!existingStateDir) {
    await fs.mkdir(path.join(stateDir, 'threads'), { recursive: true });
    for (const name of ['machines.json', 'settings.json']) {
      await fs.copyFile(path.join(c.state, name), path.join(stateDir, name)).catch(() => {});
    }
    for (const name of await fs.readdir(path.join(c.state, 'threads'))) {
      await fs.copyFile(path.join(c.state, 'threads', name), path.join(stateDir, 'threads', name));
    }
  }
  const hub = new Hub({ stateDir });
  await hub.init();
  return { hub, stateDir };
}

test('1. delegate on an unfollowed thread creates an active follow generation and an active delegation in one save', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Unfollowed Source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  let saves = 0;
  const origSave = hub.save.bind(hub);
  hub.save = async (doc, ...rest) => {
    if (doc.id === pl) saves += 1;
    return origSave(doc, ...rest);
  };

  const res = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    nowIso: '2026-12-14T01:00:00.000Z',
  });

  assert.equal(res.ok, true);
  assert.equal(res.already_satisfied, false);
  assert.equal(saves, 1);
  assert.equal(res.follow.generation, 1);
  assert.equal(res.follow.status, 'active');
  assert.equal(res.delegation.status, 'active');
  assert.equal(res.delegation.target_finish, 'pr_built');
  assert.equal(res.delegation.target_finish_label, 'Built PR');
  assert.equal(res.delegation.follow_generation, 1);

  const savedPl = await hub.thread(pl);
  assert.equal(projectDelegation.isActive(savedPl, src.id), true);
  assert.equal(savedPl._project_follows[src.id].status, 'active');
});

test('2. delegate on a paused follow reactivates it in place; on an active follow keeps its generation', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Paused Source' });
  const src2 = await seedThread(c, { title: 'Active Source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, pl, src1.id);
  await projectFollow.follow(hub, pl, src2.id);

  // Pause src1 follow in place.
  await hub.updateThread(pl, (doc) => {
    doc._project_follows[src1.id].status = 'paused';
    doc._project_follows[src1.id].pause_reason = 'handoff_in_flight';
    projectFollow.authorizeFollowWrite(doc);
  });

  const res1 = await projectDelegation.delegate(hub, pl, src1.id, { target_finish: 'plan_ready' });
  assert.equal(res1.follow.generation, 1);
  assert.equal(res1.follow.status, 'active');
  assert.equal(res1.follow.pause_reason, undefined);

  const res2 = await projectDelegation.delegate(hub, pl, src2.id, { target_finish: 'pr_built' });
  assert.equal(res2.follow.generation, 1);
  assert.equal(res2.follow.status, 'active');
});

test('3. delegate on an unfollowed/retired follow creates a fresh generation with reset observed_through_seq', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Unfollowed Source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, pl, src.id);
  // Emit a journal fact so seq advances.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-1', kind: 'question', question: 'Q?', created_at: '2026-12-14T01:00:00.000Z' });
  });
  await projectFollow.reconcileSource(hub, src.id);
  await projectFollow.unfollow(hub, pl, src.id);

  // Add another fact while unfollowed so journal seq > 1.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-2', kind: 'question', question: 'Q2?', created_at: '2026-12-14T01:05:00.000Z' });
  });

  const res = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  assert.equal(res.follow.generation, 2);
  const savedPl = await hub.thread(pl);
  const srcDoc = await hub.thread(src.id);
  assert.equal(savedPl._project_follows[src.id].baseline_seq, srcDoc._project_follow_journal.seq);
  assert.equal(savedPl._project_follows[src.id].observed_through_seq, srcDoc._project_follow_journal.seq);
});

test('4. delegate on an unopened stub refuses 409 mentioning open-stub; cross-project target refused', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const stub = await seedThread(c, { title: 'Unopened Stub', stub: true, sessions: [] });
  const other = await seedThread(c, { title: 'Other Project', project: OTHER_PROJECT });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await assert.rejects(
    () => projectDelegation.delegate(hub, pl, stub.id, { target_finish: 'pr_built' }),
    (err) => err.status === 409 && /open-stub/i.test(err.message),
  );

  await assert.rejects(
    () => projectDelegation.delegate(hub, pl, other.id, { target_finish: 'pr_built' }),
    (err) => err.status === 403,
  );
});

test('5. re-delegate while active keeps delegation_id/activated_at, updates target, resets budget_reset_at, clears limit_paused_at and peer_pauses[source]', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const first = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'plan_ready',
    boundary_note: 'Keep it small',
    nowIso: '2026-12-14T01:00:00.000Z',
  });

  await hub.updateThread(pl, (doc) => {
    doc.peer_pauses = { [src.id]: '2026-12-14T01:30:00.000Z' };
    projectDelegation.markLimitPaused(doc, src.id, '2026-12-14T01:30:00.000Z');
    projectFollow.authorizeFollowWrite(doc);
  });

  const second = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'merged_done',
    boundary_note: 'Merge when green',
    nowIso: '2026-12-14T02:00:00.000Z',
  });

  assert.equal(second.delegation.delegation_id, first.delegation.delegation_id);
  assert.equal(second.delegation.activated_at, '2026-12-14T01:00:00.000Z');
  assert.equal(second.delegation.updated_at, '2026-12-14T02:00:00.000Z');
  assert.equal(second.delegation.target_finish, 'merged_done');
  assert.equal(second.delegation.target_finish_label, 'Merged / done');
  assert.equal(second.delegation.boundary_note, 'Merge when green');
  assert.equal(second.delegation.limit_paused_at, null);

  const savedPl = await hub.thread(pl);
  assert.equal(savedPl.peer_pauses?.[src.id], undefined);
  assert.equal(savedPl._project_delegations[src.id].budget_reset_at, '2026-12-14T02:00:00.000Z');
  assert.equal(projectDelegation.pairBudget(savedPl, src.id).resetAt, Date.parse('2026-12-14T02:00:00.000Z'));
});

test('6. Stop then delegate again gives a new delegation_id; isDelegationActive false for the old id', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const first = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  await projectDelegation.stop(hub, pl, src.id, { reason: 'user_stop' });

  let savedPl = await hub.thread(pl);
  assert.equal(projectDelegation.isActive(savedPl, src.id), false);
  assert.equal(projectDelegation.isDelegationActive(savedPl, src.id, first.delegation.delegation_id), false);

  const second = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  assert.notEqual(second.delegation.delegation_id, first.delegation.delegation_id);

  savedPl = await hub.thread(pl);
  assert.equal(projectDelegation.isDelegationActive(savedPl, src.id, first.delegation.delegation_id), false);
  assert.equal(projectDelegation.isDelegationActive(savedPl, src.id, second.delegation.delegation_id), true);
});

test('7. invalid finish / custom without label -> 400; default labels per finish', () => {
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'bogus' }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'custom' }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'custom', target_finish_label: '   ' }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'custom', target_finish_label: 'a\nb' }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'custom', target_finish_label: 'x'.repeat(121) }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'pr_built', boundary_note: 'line1\nline2' }), (err) => err.status === 400);
  assert.throws(() => projectDelegation.normalizeTarget({ target_finish: 'pr_built', boundary_note: 'y'.repeat(301) }), (err) => err.status === 400);

  assert.equal(projectDelegation.normalizeTarget({ target_finish: 'plan_ready' }).target_finish_label, 'Plan ready for review');
  assert.equal(projectDelegation.normalizeTarget({ target_finish: 'plan_approved' }).target_finish_label, 'Approved plan');
  assert.equal(projectDelegation.normalizeTarget({ target_finish: 'pr_built' }).target_finish_label, 'Built PR');
  assert.equal(projectDelegation.normalizeTarget({ target_finish: 'merged_done' }).target_finish_label, 'Merged / done');

  const custom = projectDelegation.normalizeTarget({
    target_finish: 'custom',
    target_finish_label: '  Deploy staging  ',
    boundary_note: '  No prod deploy  ',
  });
  assert.equal(custom.target_finish_label, 'Deploy staging');
  assert.equal(custom.boundary_note, 'No prod deploy');
});

test('8. isFinishSatisfied true/false table for all five finishes', () => {
  const base = { ...emptyThread({ machine: 'hub', project: PROJECT }), cards: [] };
  const openApproval = {
    ...base,
    cards: [{ id: 'app-1', kind: 'approval', created_at: '2026-12-14T00:00:00.000Z' }],
  };
  const answeredApproval = {
    ...base,
    cards: [{ id: 'app-1', kind: 'approval', answered: true, answered_action: 'start-building', created_at: '2026-12-14T00:00:00.000Z' }],
  };
  const doneCard = {
    ...base,
    cards: [{ id: 'done-1', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', created_at: '2026-12-14T00:00:00.000Z' }],
  };
  const retractedDone = {
    ...base,
    cards: [{ id: 'done-1', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', head: 'abc', retracted_at: '2026-12-14T00:05:00.000Z', created_at: '2026-12-14T00:00:00.000Z' }],
  };
  const merged = {
    ...doneCard,
    _completion_evidence: {
      'done:done-1': {
        merged: true,
        snapshot: { identity: 'done:done-1', prs: [{ pr_url: 'https://github.com/o/r/pull/1', head: 'abc' }] },
      },
    },
  };

  // plan_ready
  assert.equal(projectDelegation.isFinishSatisfied(base, 'planning', 'plan_ready'), false);
  assert.equal(projectDelegation.isFinishSatisfied(openApproval, 'ready-for-review', 'plan_ready'), true);
  assert.equal(projectDelegation.isFinishSatisfied(answeredApproval, 'implementing', 'plan_ready'), true);
  assert.equal(projectDelegation.isFinishSatisfied(doneCard, 'done', 'plan_ready'), true);
  assert.equal(projectDelegation.isFinishSatisfied(merged, 'done', 'plan_ready'), true);

  // plan_approved
  assert.equal(projectDelegation.isFinishSatisfied(openApproval, 'ready-for-review', 'plan_approved'), false);
  assert.equal(projectDelegation.isFinishSatisfied(answeredApproval, 'implementing', 'plan_approved'), true);
  assert.equal(projectDelegation.isFinishSatisfied(doneCard, 'done', 'plan_approved'), true);
  assert.equal(projectDelegation.isFinishSatisfied(merged, 'done', 'plan_approved'), true);

  // pr_built
  assert.equal(projectDelegation.isFinishSatisfied(answeredApproval, 'implementing', 'pr_built'), false);
  assert.equal(projectDelegation.isFinishSatisfied(retractedDone, 'implementing', 'pr_built'), false);
  assert.equal(projectDelegation.isFinishSatisfied(doneCard, 'done', 'pr_built'), true);
  assert.equal(projectDelegation.isFinishSatisfied(merged, 'done', 'pr_built'), true);

  // merged_done
  assert.equal(projectDelegation.isFinishSatisfied(doneCard, 'done', 'merged_done'), false);
  assert.equal(projectDelegation.isFinishSatisfied(retractedDone, 'done', 'merged_done'), false);
  assert.equal(projectDelegation.isFinishSatisfied(merged, 'done', 'merged_done'), true);

  // custom
  assert.equal(projectDelegation.isFinishSatisfied(merged, 'done', 'custom'), false);
});

test('9. already_satisfied returned; origin: schedule enqueues finish_already_met', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, {
    title: 'Already Done',
    cards: [{ id: 'done-1', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', created_at: '2026-12-14T00:00:00.000Z' }],
  });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const chatRes = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    origin: 'chat',
  });
  assert.equal(chatRes.already_satisfied, true);
  let savedPl = await hub.thread(pl);
  assert.equal(Object.values(savedPl._project_follow_pending || {}).some((p) => p.milestone === 'finish_already_met'), false);

  await projectDelegation.stop(hub, pl, src.id, { reason: 'user_stop' });

  const schedRes = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    origin: 'schedule',
    schedule_id: 'sched-1',
  });
  assert.equal(schedRes.already_satisfied, true);
  savedPl = await hub.thread(pl);
  const met = Object.values(savedPl._project_follow_pending || {}).find((p) => p.milestone === 'finish_already_met');
  assert.ok(met);
  assert.equal(met.delegation_only, true);
  assert.equal(met.delegation_id, schedRes.delegation.delegation_id);
});

test('10. baseline replay delivers an already-consumed open question again for a new delegation', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, {
    title: 'Open Question Source',
    cards: [{ id: 'q-open', kind: 'question', question: 'Which port?', created_at: '2026-12-14T00:00:00.000Z' }],
  });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => {
    addReadyProjectLead(doc, 'wc-pl-lead');
  });

  // Plain follow and consume the open question.
  await projectFollow.follow(hub, pl, src.id);
  await hub.withThread(pl, async () => {
    const doc = await hub.thread(pl);
    const res = await projectFollow.reserveNextPendingInPlace(hub, doc, { attempt_id: 'att-1', session_name: 'wc-pl-lead' });
    assert.equal(res.reserved, true);
    projectFollow.settleAttemptInPlace(doc, 'att-1', { outcome: 'delivered' });
    await hub.save(doc);
  });

  let savedPl = await hub.thread(pl);
  assert.equal(Object.keys(savedPl._project_follow_pending || {}).length, 0);

  // Now delegate: open question must be re-enqueued with delegation-scoped key.
  const delRes = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  savedPl = await hub.thread(pl);
  const pending = Object.values(savedPl._project_follow_pending || {});
  assert.equal(pending.length, 1);
  assert.equal(pending[0].card_id, 'q-open');
  assert.equal(pending[0].delegation_only, true);
  assert.equal(pending[0].delegation_id, delRes.delegation.delegation_id);
  assert.ok(pending[0].key.includes(`:del:${delRes.delegation.delegation_id}:`));
});

test('11. offer, broken check, private_secret, plan_approved facts reach pending only while a delegation is active; plain follow gets none of them', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const srcPlain = await seedThread(c, { title: 'Plain Source' });
  const srcDel = await seedThread(c, { title: 'Delegated Source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, pl, srcPlain.id);
  await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });

  const mutateCards = async (threadId) => {
    await hub.updateThread(threadId, (doc) => {
      doc.cards.push(
        { id: 'offer-1', kind: 'offer', title: 'Offer', created_at: '2026-12-14T01:00:00.000Z' },
        { id: 'done-1', kind: 'done', head: 'h1', pr_url: 'https://github.com/o/r/pull/1', created_at: '2026-12-14T01:01:00.000Z' },
        { id: 'chk-1', kind: 'check', head: 'h1', steps: [{ agent: 'broken', name: 'lint' }], created_at: '2026-12-14T01:02:00.000Z' },
        { id: 'ps-1', kind: 'private_secret', tool_id: 'gh', why: 'secret', operation_id: 'op-1', data: { code: 'XYZ', state: 'waiting' }, created_at: '2026-12-14T01:03:00.000Z' },
        { id: 'app-1', kind: 'approval', answered: true, answered_action: 'start-building', created_at: '2026-12-14T01:04:00.000Z' },
        { id: 'pv-1', kind: 'post_verify', state: 'running', created_at: '2026-12-14T01:05:00.000Z' },
      );
    });
    await projectFollow.reconcileSource(hub, threadId);
  };

  await mutateCards(srcPlain.id);
  await mutateCards(srcDel.id);

  const savedPl = await hub.thread(pl);
  const plainPending = Object.values(savedPl._project_follow_pending || {}).filter((p) => p.source_thread_id === srcPlain.id);
  const delPending = Object.values(savedPl._project_follow_pending || {}).filter((p) => p.source_thread_id === srcDel.id);

  // Plain follow only gets `done` (not offer, check, private_secret, plan_approved, post_verify).
  assert.deepEqual(plainPending.map((p) => p.milestone || p.card_kind), ['done']);

  // Delegated follow gets done + offer + check + private_secret + plan_approved (not post_verify).
  const delKinds = delPending.map((p) => p.kind || p.milestone || p.card_kind).sort();
  assert.deepEqual(delKinds, ['check', 'done', 'offer', 'plan_approved', 'private_secret']);
});

test('12. private_secret fact carries no code/tool_id/why/operation_id fields', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Secret Source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({
      id: 'ps-secret',
      kind: 'private_secret',
      tool_id: 'aws-prod',
      why: 'deploy key',
      operation_id: 'op-secret-1',
      data: { code: 'SECRET-CODE-999', state: 'waiting' },
      created_at: '2026-12-14T01:00:00.000Z',
    });
  });
  await projectFollow.reconcileSource(hub, src.id);

  const srcDoc = await hub.thread(src.id);
  const journalFact = srcDoc._project_follow_journal.facts.find((f) => f.card_kind === 'private_secret');
  assert.ok(journalFact);
  assert.equal(journalFact.label, 'Private credential needed (requires you)');
  for (const forbidden of ['code', 'tool_id', 'why', 'operation_id', 'data']) {
    assert.equal(Object.hasOwn(journalFact, forbidden), false);
  }

  const savedPl = await hub.thread(pl);
  const pendingFact = Object.values(savedPl._project_follow_pending || {}).find((p) => p.card_kind === 'private_secret');
  assert.ok(pendingFact);
  for (const forbidden of ['code', 'tool_id', 'why', 'operation_id', 'data']) {
    assert.equal(Object.hasOwn(pendingFact, forbidden), false);
  }
});

test('13. Stop deletes pending delegation_only records and marks reserved/uncertain ones cancelled_by_stop; ordinary follow facts stay', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  const delId = del.delegation.delegation_id;

  await hub.updateThread(pl, (doc) => {
    doc._project_follow_pending['plain-1'] = {
      key: 'plain-1', source_thread_id: src.id, generation: 1, fact_id: 'f-plain', seq: 1,
      category: 'decision', at: '2026-12-14T01:00:00.000Z', label: 'Question', status: 'pending', retry_count: 0,
    };
    doc._project_follow_pending['del-pend'] = {
      key: 'del-pend', source_thread_id: src.id, generation: 1, fact_id: 'f-dp', seq: 2,
      category: 'decision', at: '2026-12-14T01:01:00.000Z', label: 'Offer',
      delegation_only: true, delegation_id: delId, status: 'pending', retry_count: 0,
    };
    doc._project_follow_pending['del-res'] = {
      key: 'del-res', source_thread_id: src.id, generation: 1, fact_id: 'f-dr', seq: 3,
      category: 'decision', at: '2026-12-14T01:02:00.000Z', label: 'Check',
      delegation_only: true, delegation_id: delId, status: 'reserved', attempt_id: 'att-res', retry_count: 0,
    };
    doc._project_follow_pending['del-unc'] = {
      key: 'del-unc', source_thread_id: src.id, generation: 1, fact_id: 'f-du', seq: 4,
      category: 'decision', at: '2026-12-14T01:03:00.000Z', label: 'Secret',
      delegation_only: true, delegation_id: delId, status: 'uncertain', attempt_id: 'att-unc', retry_count: 0,
    };
    projectFollow.authorizeFollowWrite(doc);
  });

  await projectDelegation.stop(hub, pl, src.id, { reason: 'lead_stop' });

  const savedPl = await hub.thread(pl);
  assert.ok(savedPl._project_follow_pending['plain-1']);
  assert.equal(savedPl._project_follow_pending['del-pend'], undefined);
  assert.equal(savedPl._project_follow_pending['del-res'].cancelled_by_stop, true);
  assert.equal(savedPl._project_follow_pending['del-unc'].cancelled_by_stop, true);
});

test('14. a cancelled_by_stop record settled as unsent is deleted, not returned to pending', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  await hub.updateThread(pl, (doc) => {
    doc._project_follow_pending['del-res'] = {
      key: 'del-res', source_thread_id: src.id, generation: 1, fact_id: 'f-dr', seq: 1,
      category: 'decision', at: '2026-12-14T01:00:00.000Z', label: 'Offer',
      delegation_only: true, delegation_id: del.delegation.delegation_id,
      status: 'reserved', attempt_id: 'att-stop', retry_count: 0,
    };
    projectFollow.authorizeFollowWrite(doc);
  });

  await projectDelegation.stop(hub, pl, src.id, { reason: 'user_stop' });
  await projectFollow.settleAttempt(hub, pl, 'att-stop', { outcome: 'unsent' });

  const savedPl = await hub.thread(pl);
  assert.equal(savedPl._project_follow_pending['del-res'], undefined);
});

test('15. reserveNextPendingInPlace prunes records of an ended delegation and, with allowDelegated: false, skips a delegated head and reserves a plain candidate from another source', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const srcDel = await seedThread(c, { title: 'Delegated' });
  const srcPlain = await seedThread(c, { title: 'Plain' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => { addReadyProjectLead(doc, 'wc-pl-lead'); });

  const del = await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });
  await projectFollow.follow(hub, pl, srcPlain.id);

  await hub.updateThread(pl, (doc) => {
    // Stale ended-delegation pending record
    doc._project_follow_pending['stale-del'] = {
      key: 'stale-del', source_thread_id: srcDel.id, generation: 1, fact_id: 'f-stale', seq: 1,
      category: 'decision', at: '2026-12-14T00:01:00.000Z', label: 'Stale',
      delegation_only: true, delegation_id: 'ended-id', status: 'pending', retry_count: 0,
    };
    // Active delegated head (earlier timestamp)
    doc._project_follow_pending['active-del'] = {
      key: 'active-del', source_thread_id: srcDel.id, generation: 1, fact_id: 'f-act', seq: 2,
      category: 'decision', at: '2026-12-14T00:02:00.000Z', label: 'Delegated',
      delegation_only: true, delegation_id: del.delegation.delegation_id, status: 'pending', retry_count: 0,
    };
    // Plain candidate from srcPlain (later timestamp)
    doc._project_follow_pending['plain-cand'] = {
      key: 'plain-cand', source_thread_id: srcPlain.id, generation: 1, fact_id: 'f-plain', seq: 1,
      category: 'decision', at: '2026-12-14T00:03:00.000Z', label: 'Plain',
      status: 'pending', retry_count: 0,
    };
    projectFollow.authorizeFollowWrite(doc);
  });

  await hub.withThread(pl, async () => {
    const doc = await hub.thread(pl);
    const res = await projectFollow.reserveNextPendingInPlace(hub, doc, {
      attempt_id: 'att-v1',
      session_name: 'wc-pl-lead',
      allowDelegated: false,
    });
    assert.equal(doc._project_follow_pending['stale-del'], undefined);
    assert.equal(res.reserved, true);
    assert.equal(res.entry.key, 'plain-cand');
    assert.equal(res.delegated_waiting, true);
    assert.equal(doc._project_follow_pending['active-del'].status, 'pending');
  });
});

test('16. unfollow and archive of the source retire the delegation (end_reason) and clean pending', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Unfollow Me' });
  const src2 = await seedThread(c, { title: 'Archive Me' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const del1 = await projectDelegation.delegate(hub, pl, src1.id, { target_finish: 'pr_built' });
  const del2 = await projectDelegation.delegate(hub, pl, src2.id, { target_finish: 'pr_built' });

  await hub.updateThread(pl, (doc) => {
    doc._project_follow_pending['p1'] = {
      key: 'p1', source_thread_id: src1.id, generation: 1, fact_id: 'f1', seq: 1,
      category: 'decision', at: '2026-12-14T01:00:00.000Z', label: 'Offer',
      delegation_only: true, delegation_id: del1.delegation.delegation_id, status: 'pending', retry_count: 0,
    };
    doc._project_follow_pending['p2'] = {
      key: 'p2', source_thread_id: src2.id, generation: 1, fact_id: 'f2', seq: 1,
      category: 'decision', at: '2026-12-14T01:00:00.000Z', label: 'Offer',
      delegation_only: true, delegation_id: del2.delegation.delegation_id, status: 'pending', retry_count: 0,
    };
    projectFollow.authorizeFollowWrite(doc);
  });

  await projectFollow.unfollow(hub, pl, src1.id);
  await hub.updateThread(src2.id, (doc) => {
    doc.archived = true;
    doc.archived_at = '2026-12-14T01:10:00.000Z';
  });
  await projectFollow.reconcileSource(hub, src2.id);

  const savedPl = await hub.thread(pl);
  assert.equal(savedPl._project_delegations[src1.id].status, 'retired');
  assert.equal(savedPl._project_delegations[src1.id].end_reason, 'unfollow');
  assert.equal(savedPl._project_follow_pending['p1'], undefined);

  assert.equal(savedPl._project_delegations[src2.id].status, 'retired');
  assert.equal(savedPl._project_delegations[src2.id].end_reason, 'archived');
  assert.equal(savedPl._project_follow_pending['p2'], undefined);
});

test('17. finish_reached Stop with summary appends exactly one delegation_finished notice in the same save; without summary none', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Finished One' });
  const src2 = await seedThread(c, { title: 'Finished Two' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, src1.id, { target_finish: 'pr_built' });
  await projectDelegation.delegate(hub, pl, src2.id, { target_finish: 'plan_ready' });

  let saves = 0;
  const origSave = hub.save.bind(hub);
  hub.save = async (doc, ...rest) => {
    if (doc.id === pl) saves += 1;
    return origSave(doc, ...rest);
  };

  await projectDelegation.stop(hub, pl, src1.id, {
    reason: 'finish_reached',
    summary: 'PR #42 opened and CI passed.',
    nowIso: '2026-12-14T03:00:00.000Z',
  });
  assert.equal(saves, 1);

  await projectDelegation.stop(hub, pl, src2.id, {
    reason: 'finish_reached',
    summary: '   ',
    nowIso: '2026-12-14T03:05:00.000Z',
  });

  const savedPl = await hub.thread(pl);
  assert.equal(savedPl._project_lead_notices.length, 1);
  assert.equal(savedPl._project_lead_notices[0].kind, 'delegation_finished');
  assert.equal(savedPl._project_lead_notices[0].thread_id, src1.id);
  assert.equal(savedPl._project_lead_notices[0].summary, 'PR #42 opened and CI passed.');
  assert.equal(savedPl._project_lead_notices[0].target_finish_label, 'Built PR');
});

test('18. Stop is idempotent (already_stopped: true); authorize throwing leaves state unchanged', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });

  await assert.rejects(
    () => projectDelegation.stop(hub, pl, src.id, {
      reason: 'lead_stop',
      authorize: () => { throw Object.assign(new Error('stale turn'), { status: 403 }); },
    }),
    (err) => err.status === 403,
  );

  let savedPl = await hub.thread(pl);
  assert.equal(projectDelegation.isActive(savedPl, src.id), true);

  const first = await projectDelegation.stop(hub, pl, src.id, { reason: 'lead_stop' });
  assert.equal(first.already_stopped, false);
  assert.equal(first.delegation.status, 'stopped');

  const second = await projectDelegation.stop(hub, pl, src.id, { reason: 'lead_stop' });
  assert.equal(second.already_stopped, true);
  assert.equal(second.delegation.status, 'stopped');
});

test('19. delegation state survives a hub reload from disk, and a stale full-thread save without ALLOW_FOLLOW_WRITE cannot overwrite _project_delegations', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Persisted Target' });
  const pl = await createProjectLead(c);
  const { hub, stateDir } = await makeHubFromSetup(c);

  const stalePl = await hub.thread(pl);
  const delRes = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });

  // Stale full-thread save without ALLOW_FOLLOW_WRITE must not overwrite _project_delegations.
  stalePl.title = 'Updated PL Title';
  await hub.save(stalePl);

  let afterStale = await hub.thread(pl);
  assert.equal(afterStale.title, 'Updated PL Title');
  assert.equal(afterStale._project_delegations[src.id].delegation_id, delRes.delegation.delegation_id);

  await hub.close();

  // Reload from disk.
  const { hub: hub2 } = await makeHubFromSetup(c, stateDir);
  t.after(() => hub2.close());
  const reloadedPl = await hub2.thread(pl);
  assert.equal(projectDelegation.isDelegationActive(reloadedPl, src.id, delRes.delegation.delegation_id), true);
  assert.equal(projectDelegation.list(reloadedPl).length, 1);
});

test('20. publicForTarget / cacheKeyForTarget change on activate, target edit, stop', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Observed Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  assert.equal(await projectDelegation.publicForTarget(hub, src.id), null);
  assert.equal(await projectDelegation.cacheKeyForTarget(hub, src.id), '');

  const d1 = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'plan_ready',
    nowIso: '2026-12-14T01:00:00.000Z',
  });
  const pub1 = await projectDelegation.publicForTarget(hub, src.id);
  const key1 = await projectDelegation.cacheKeyForTarget(hub, src.id);
  assert.equal(pub1.project_lead_thread_id, pl);
  assert.equal(pub1.delegation_id, d1.delegation.delegation_id);
  assert.equal(pub1.target_finish, 'plan_ready');
  assert.ok(key1.length > 0);

  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    nowIso: '2026-12-14T01:05:00.000Z',
  });
  const pub2 = await projectDelegation.publicForTarget(hub, src.id);
  const key2 = await projectDelegation.cacheKeyForTarget(hub, src.id);
  assert.equal(pub2.target_finish, 'pr_built');
  assert.notEqual(key2, key1);

  await projectDelegation.stopFromUi(hub, pl, src.id, { nowIso: '2026-12-14T01:10:00.000Z' });
  assert.equal(await projectDelegation.publicForTarget(hub, src.id), null);
  assert.equal(await projectDelegation.cacheKeyForTarget(hub, src.id), '');
});

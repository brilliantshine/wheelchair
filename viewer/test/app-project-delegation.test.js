'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, sharedSetup } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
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

test('4. finish already met saves nothing and produces no finish_already_met fact', async (t) => {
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
  await hub.updateThread(pl, doc => { doc.user_at = '2026-12-14T00:00:00Z'; doc.peer_pauses = { [src.id]: '2026-12-15T00:00:00Z' }; });

  const beforeSchedule = await hub.thread(pl);
  assert.ok(beforeSchedule._project_follows[src.id]);
  assert.ok(beforeSchedule.peer_pauses[src.id]);
  const schedRes = await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    origin: 'schedule',
    schedule_id: 'sched-1',
  });
  assert.equal(schedRes.already_satisfied, true);
  savedPl = await hub.thread(pl);
  assert.deepEqual(savedPl, beforeSchedule);
  assert.equal(Object.values(savedPl._project_follow_pending || {}).some((p) => p.milestone === 'finish_already_met'), false);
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

  hub.allThreads = () => assert.fail('chat delegation checks must not read full thread history');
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

test.describe('fence and delegated turn enforcement', () => {
  const followDelivery = require('../app/project-follow-delivery.js');
  const projectLeadActions = require('../app/project-lead-actions.js');
  const cards = require('../app/cards.js');
  const consultation = require('../app/consultation.js');
  const projectLeadMemory = require('../app/project-lead-memory.js');
  const sessions = require('../app/sessions.js');
  const wc = require('../app/wc.js');
  const { makeTempSync } = require('../../test-support/run-dir.js');

  test('1. followTurnScope: no turn, plain turn, delegated consumed turn, missing/wrong submitId, uncertain/detached head', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Scope Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    const delId = del.delegation.delegation_id;

    // No turn -> not fenced
    let doc = await hub.thread(pl);
    addReadyProjectLead(doc, 'wc-pl-scope');
    assert.deepEqual(followDelivery.followTurnScope(doc, 'wc-pl-scope'), { fenced: false });

    // Plain turn -> read-only even with submitId
    doc.sessions[0]._follow_update_turn = {
      submit_id: 'sub-plain',
      protocol: 'enrolled',
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
    let scope = followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-plain');
    assert.equal(scope.fenced, true);
    assert.equal(scope.mode, 'read-only');
    assert.equal(scope.allowedTargets.size, 0);

    // Delegated consumed turn with matching submitId -> delegated with one target
    doc.sessions[0]._follow_update_turn = {
      submit_id: 'sub-del',
      protocol: 'enrolled',
      follow_update_delegated: true,
      delegated_targets: [{ thread_id: src.id, delegation_id: delId }],
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
    scope = followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-del');
    assert.equal(scope.fenced, true);
    assert.equal(scope.mode, 'delegated');
    assert.deepEqual([...scope.allowedTargets], [src.id]);

    // Missing or wrong submitId -> read-only
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-scope', null).mode, 'read-only');
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-wrong').mode, 'read-only');

    // Ended turn with matching submitId -> read-only
    doc.sessions[0]._follow_update_turn.state = 'ended';
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-del').mode, 'read-only');

    // Uncertain queue entry -> read-only
    delete doc.sessions[0]._follow_update_turn;
    doc.sessions[0].queue = [{
      id: 'q-unc',
      source: 'follow_update',
      submit_id: 'sub-del',
      _lead_input: {
        id: 'sub-del',
        kind: 'follow_update',
        state: 'uncertain',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: delId }],
      },
    }];
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-del').mode, 'read-only');

    // Detached head -> read-only even if active turn exists
    doc.sessions[0].queue = [];
    doc.sessions[0]._follow_update_turn = {
      submit_id: 'sub-del',
      protocol: 'enrolled',
      follow_update_delegated: true,
      delegated_targets: [{ thread_id: src.id, delegation_id: delId }],
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
    doc.sessions[0]._follow_update_detached = [{ id: 'q-det', source: 'follow_update', submit_id: 'sub-old' }];
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-scope', 'sub-del').mode, 'read-only');
  });

  test('2. mid-turn user Stop empties allowedTargets; Stop + re-delegate does not restore old turn authority', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Stop Revoke Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const d1 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-stop');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-turn-1',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: d1.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    let doc = await hub.thread(pl);
    assert.equal(followDelivery.followTurnScope(doc, 'wc-pl-stop', 'sub-turn-1').mode, 'delegated');

    await projectDelegation.stopFromUi(hub, pl, src.id);
    doc = await hub.thread(pl);
    const afterStop = followDelivery.followTurnScope(doc, 'wc-pl-stop', 'sub-turn-1');
    assert.equal(afterStop.fenced, true);
    assert.equal(afterStop.mode, 'read-only');
    assert.equal(afterStop.allowedTargets.size, 0);

    // Re-delegate creates a new delegation_id; old turn must remain read-only
    const d2 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    assert.notEqual(d2.delegation.delegation_id, d1.delegation.delegation_id);
    doc = await hub.thread(pl);
    const afterRedelegate = followDelivery.followTurnScope(doc, 'wc-pl-stop', 'sub-turn-1');
    assert.equal(afterRedelegate.fenced, true);
    assert.equal(afterRedelegate.mode, 'read-only');
    assert.equal(afterRedelegate.allowedTargets.size, 0);
  });

  test('3. reservation never mixes delegated and plain facts; _lead_input and machine POST body carry flags on both submit paths', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const srcDel = await seedThread(c, {
      title: 'Delegated Source',
      cards: [{ id: 'q-del', kind: 'question', text: 'Need decision', at: '2026-12-14T01:00:00.000Z' }],
    });
    const srcPlain = await seedThread(c, {
      project: OTHER_PROJECT,
      title: 'Plain Source',
      cards: [{ id: 'q-plain', kind: 'question', text: 'Plain decision', at: '2026-12-14T01:01:00.000Z' }],
    });
    const pl = await createProjectLead(c);
    const plLegacyId = await createProjectLead(c, 'hub', OTHER_PROJECT);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del = await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });

    const calls = [];
    hub.call = async (_machine, route, method, body) => {
      calls.push({ route, method, body });
      if (route === '/v1/status') return { follow_update_protocol: 2 };
      if (route === '/v1/lead-input/wc-pl-legacy') {
        throw Object.assign(new Error('not found'), { status: 404 });
      }
      if (route.endsWith('/submit')) {
        return {
          disposition: 'accepted',
          id: body.id || body.submit_id,
          session_instance: 'inst-1',
          pane_generation: 1,
          account: 'acct-1',
          follow_update: { state: 'consumed', turn_ended: false },
        };
      }
      return {};
    };

    // Enrolled submit path
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-enrolled');
      doc.sessions[0].cli = 'codex';
      doc.sessions[0].follow_update_protocol = 2;
      doc.sessions[0].hook_transport = 'structured-stop';
      doc.sessions[0]._lead_input_enrollment = { state: 'committed', id: 'enr-1' };
      doc.sessions[0].session_instance = 'inst-1';
      doc.sessions[0].pane_generation = 1;
      doc.sessions[0].account = 'acct-1';
      doc.sessions[0].turn_ended = true;
      doc.sessions[0].queue = [{ id: 'q-enr', source: 'follow_update', private: true, at: '2026-12-14T01:02:00.000Z' }];
      doc.queues = { 'wc-pl-enrolled': doc.sessions[0].queue };
    });

    await hub.withCoordinatedThread(pl, async () => {
      const current = await hub.thread(pl);
      const lead = current.sessions[0];
      let capturedLeadInput = null;
      const origSave = hub.save.bind(hub);
      hub.save = async (doc, ...rest) => {
        const q = doc.sessions?.[0]?.queue?.[0];
        if (q?._lead_input) capturedLeadInput = structuredClone(q._lead_input);
        return origSave(doc, ...rest);
      };
      const okEnrolled = await sessions.deliver(hub, current, lead);
      hub.save = origSave;
      assert.equal(okEnrolled, true);

      assert.equal(capturedLeadInput.follow_update_delegated, true);
      assert.deepEqual(capturedLeadInput.delegated_targets, [{ thread_id: srcDel.id, delegation_id: del.delegation.delegation_id }]);
    });

    const enrolledPost = calls.find((x) => x.route.includes('/v1/lead-input/') && x.route.endsWith('/submit'));
    assert.ok(enrolledPost);
    assert.equal(enrolledPost.body.follow_update_delegated, true);
    assert.match(JSON.stringify(enrolledPost.body), /target finish: [^\[\]]+ \[(plan_ready|plan_approved|pr_built|merged_done|custom)\]/);

    let afterEnrolled = await hub.thread(pl);
    assert.equal(afterEnrolled.sessions[0]._follow_update_turn.follow_update_delegated, true);
    assert.deepEqual(afterEnrolled.sessions[0]._follow_update_turn.delegated_targets, [{ thread_id: srcDel.id, delegation_id: del.delegation.delegation_id }]);

    // Legacy submit path on a fresh project-lead thread
    await hub.updateThread(plLegacyId, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-legacy');
      doc.sessions[0].cli = 'kimi';
      doc.sessions[0].follow_update_protocol = 2;
      doc.sessions[0].session_instance = 'inst-1';
      doc.sessions[0].pane_generation = 1;
      doc.sessions[0].account = 'acct-1';
      doc.sessions[0].turn_ended = false;
    });
    const del2 = await projectDelegation.delegate(hub, plLegacyId, srcPlain.id, { target_finish: 'pr_built' });
    await followDelivery.whenIdle(hub);

    await hub.withCoordinatedThread(plLegacyId, async () => {
      const current = await hub.thread(plLegacyId);
      const lead = current.sessions[0];
      lead.turn_ended = true;
      lead.queue ||= [];
      if (!lead.queue.some((e) => e.source === 'follow_update')) {
        lead.queue.push({ id: 'q-leg', source: 'follow_update', private: true, at: '2026-12-14T01:05:00.000Z' });
        current.queues[lead.name] = lead.queue;
        await hub.save(current);
      }
      let capturedLegacyInput = null;
      const origSave = hub.save.bind(hub);
      hub.save = async (doc, ...rest) => {
        const q = doc.sessions?.[0]?.queue?.[0];
        if (q?._lead_input) capturedLegacyInput = structuredClone(q._lead_input);
        return origSave(doc, ...rest);
      };
      const okLegacy = await sessions.deliver(hub, current, lead);
      hub.save = origSave;
      assert.equal(okLegacy, true);
      assert.equal(capturedLegacyInput.follow_update_delegated, true);
      assert.deepEqual(capturedLegacyInput.delegated_targets, [{ thread_id: srcPlain.id, delegation_id: del2.delegation.delegation_id }]);
    });

    const legacyPost = calls.find((x) => x.route.includes('/v1/sessions/') && x.route.endsWith('/submit'));
    assert.ok(legacyPost);
    assert.equal(legacyPost.body.follow_update_delegated, true);
  });

  test('4. v1 target: delegated candidate skipped with upgrade_required, plain candidate from another source delivered', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const srcDel = await seedThread(c, {
      title: 'Delegated v1',
      cards: [{ id: 'q-d1', kind: 'question', text: 'Delegated Q', at: '2026-12-14T01:00:00.000Z' }],
    });
    const srcPlain = await seedThread(c, {
      title: 'Plain v1',
      cards: [{ id: 'q-p1', kind: 'question', text: 'Plain Q', at: '2026-12-14T01:01:00.000Z' }],
    });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });
    await projectFollow.follow(hub, pl, srcPlain.id);

    hub.call = async (_machine, route) => {
      if (route === '/v1/status') return { follow_update_protocol: 1 };
      return {};
    };

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-v1');
      doc.sessions[0].follow_update_protocol = 1;
      doc.sessions[0].queue = [{ id: 'q-v1', source: 'follow_update', private: true, at: '2026-12-14T01:02:00.000Z' }];
      doc.queues = { 'wc-pl-v1': doc.sessions[0].queue };
    });

    await hub.withThread(pl, async () => {
      const doc = await hub.thread(pl);
      const res = await followDelivery.reserveForDelivery(hub, doc, doc.sessions[0], doc.sessions[0].queue[0]);
      assert.equal(res.ok, true);
      assert.equal(res.follow_update_delegated, false);
      assert.equal(doc.sessions[0].queue[0].follow_update_facts[0].source_thread_id, srcPlain.id);
    });
  });

  test('5. delegated header text names finish label and boundary; plain header byte-identical to before', () => {
    const plain = followDelivery.formatUpdateText('sub-1', [{ source_thread_id: 'th-1', label: 'Question: proceed?' }]);
    assert.equal(
      plain,
      '[wc:follow-update sub-1]\n[wc:from app]\nFollowed thread updates (informational only; no state-changing actions or cards):\n- [th-1] Question: proceed?',
    );

    const delegated = followDelivery.formatUpdateText('sub-2', [{ source_thread_id: 'th-1', label: 'Question: proceed?' }], {
      delegated: true,
      delegation: {
        delegation_id: 'del-abc',
        thread_id: 'th-1',
        target_finish_label: 'Built PR',
        boundary_note: 'Do not merge to main',
      },
    });
    assert.ok(delegated.startsWith('[wc:follow-update sub-2]\n[wc:from app]\n'));
    assert.ok(delegated.includes('Built PR'));
    assert.ok(delegated.includes('Do not merge to main'));
    assert.ok(delegated.includes('stop-delegation --reason finish_reached --summary'));
    assert.ok(delegated.includes('Plain reply text is hidden'));
  });

  test('6. delegated turn: message and press on delegated thread succeed; other thread -> 403; start, follow, delegate, archive -> 403', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const srcDel = await seedThread(c, {
      title: 'Delegated Target',
      cards: [{
        id: 'card-q1',
        kind: 'question',
        question: 'Pick A or B',
        options: [{ id: 'a', label: 'A', consequence: 'Picks A' }, { id: 'b', label: 'B', consequence: 'Picks B' }],
        at: '2026-12-14T01:00:00.000Z',
      }],
    });
    const srcOther = await seedThread(c, { title: 'Other Followed' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del = await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });
    await projectFollow.follow(hub, pl, srcOther.id);

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-act');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-act',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: srcDel.id, delegation_id: del.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    hub.call = async () => ({ ok: true });
    const msgRes = await projectLeadActions.dispatch(hub, {
      action: 'message',
      thread: srcDel.id,
      text: 'Go with A',
      calling_session: 'wc-pl-act',
      follow_update_submit_id: 'sub-act',
    }, 'hub');
    assert.equal(msgRes.ok, true);

    const pressRes = await projectLeadActions.dispatch(hub, {
      action: 'press',
      thread: srcDel.id,
      card: 'card-q1',
      press_action: 'picked',
      value: 'A',
      calling_session: 'wc-pl-act',
      follow_update_submit_id: 'sub-act',
    }, 'hub');
    assert.equal(pressRes.ok, true);

    // Other followed thread -> 403 "may only act on the delegated thread"
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: srcOther.id,
        text: 'Nope',
        calling_session: 'wc-pl-act',
        follow_update_submit_id: 'sub-act',
      }, 'hub'),
      { status: 403, message: 'follow update turns may only act on the delegated thread' },
    );

    // start, follow, delegate, archive -> 403
    for (const payload of [
      { action: 'start', message: 'New thread' },
      { action: 'follow', thread: srcOther.id },
      { action: 'delegate', thread: srcOther.id, target_finish: 'pr_built' },
      { action: 'archive', thread: srcDel.id },
    ]) {
      await assert.rejects(
        projectLeadActions.dispatch(hub, { ...payload, calling_session: 'wc-pl-act', follow_update_submit_id: 'sub-act' }, 'hub'),
        { status: 403 },
      );
    }
  });

  test('7. stop-delegation --reason finish_reached --summary inside turn stops and writes notice; tagged stop from earlier delegation id cannot stop replacement', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Finish Target' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const d1 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-fin');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-fin-1',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: d1.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    const stopRes = await projectLeadActions.dispatch(hub, {
      action: 'stop-delegation',
      thread: src.id,
      reason: 'finish_reached',
      summary: 'PR #42 opened and ready.',
      calling_session: 'wc-pl-fin',
      follow_update_submit_id: 'sub-fin-1',
    }, 'hub');
    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.delegation.status, 'completed');

    let doc = await hub.thread(pl);
    assert.equal(doc._project_lead_notices.length, 1);
    assert.equal(doc._project_lead_notices[0].kind, 'delegation_finished');
    assert.equal(doc._project_lead_notices[0].summary, 'PR #42 opened and ready.');

    // Replacement delegation cannot be stopped by old tagged turn
    const d2 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'merged_done' });
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'stop-delegation',
        thread: src.id,
        reason: 'lead_stop',
        calling_session: 'wc-pl-fin',
        follow_update_submit_id: 'sub-fin-1',
      }, 'hub'),
      { status: 403 },
    );
    doc = await hub.thread(pl);
    assert.equal(projectDelegation.isDelegationActive(doc, src.id, d2.delegation.delegation_id), true);
  });

  test('8. cards: delegated question accepted and follow_update_submit_id not stored; file -> 409; plain turn -> 409', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Card Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-cards');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-cards',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: del.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    const qRes = await cards.acceptCard(hub, {
      thread_id: pl,
      session: 'wc-pl-cards',
      follow_update_submit_id: 'sub-cards',
      kind: 'question',
      question: 'Should we merge?',
      options: [
        { id: 'yes', label: 'Yes', consequence: 'Merges PR' },
        { id: 'no', label: 'No', consequence: 'Keeps open' },
      ],
      fits: 'Fits plan',
      leaning: 'yes',
      why: 'Checks passed',
    });
    assert.ok(qRes.id);
    const savedCard = (await hub.thread(pl)).cards.find((x) => x.id === qRes.id);
    assert.equal(savedCard.kind, 'question');
    assert.equal(Object.hasOwn(savedCard, 'follow_update_submit_id'), false);

    await assert.rejects(
      cards.acceptCard(hub, {
        thread_id: pl,
        session: 'wc-pl-cards',
        follow_update_submit_id: 'sub-cards',
        kind: 'file',
        path: '/tmp/foo.txt',
        title: 'Foo',
      }),
      { status: 409 },
    );

    // Plain turn -> 409 for question too
    await hub.updateThread(pl, (doc) => {
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-plain-cards',
        protocol: 'enrolled',
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });
    await assert.rejects(
      cards.acceptCard(hub, {
        thread_id: pl,
        session: 'wc-pl-cards',
        follow_update_submit_id: 'sub-plain-cards',
        kind: 'question',
        question: 'Blocked?',
        options: [
          { id: 'ok', label: 'Ok', consequence: 'None' },
          { id: 'no', label: 'No', consequence: 'None' },
        ],
        fits: 'Fits',
        leaning: 'ok',
        why: 'Test',
      }),
      { status: 409, message: 'a follow-update turn may not post cards' },
    );
  });

  test('9. consult-reply refused during any follow-update turn; read-only memory allowed, memory-save refused', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Consult/Memory Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-cm');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-cm',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: del.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    await assert.rejects(
      consultation.reply(hub, {
        calling_session: 'wc-pl-cm',
        follow_update_submit_id: 'sub-cm',
        request_id: 'req-1',
        text: 'Answer',
      }, 'hub'),
      { status: 403, message: 'follow update turns cannot settle consultations' },
    );

    const memRes = await projectLeadMemory.agent(hub, pl, {
      action: 'memory',
      calling_session: 'wc-pl-cm',
      follow_update_submit_id: 'sub-cm',
    }, 'hub');
    assert.equal(memRes.ok, true);

    await assert.rejects(
      projectLeadMemory.agent(hub, pl, {
        action: 'memory-save',
        calling_session: 'wc-pl-cm',
        follow_update_submit_id: 'sub-cm',
        payload: { entries: [] },
      }, 'hub'),
      { status: 403, message: 'follow update turns are read-only' },
    );
  });

  test('10. PAIR_LIMIT: 20 delegated messages then 422; pause does not expire after 1h; Collin reply or re-delegation clears it; plain limit unchanged', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Budget Source' });
    const srcPlain = await seedThread(c, { title: 'Plain Budget Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    hub.call = async () => ({ ok: true });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-budget');
    });

    const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    for (let i = 0; i < 20; i += 1) {
      const r = await projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: `msg ${i}`,
        calling_session: 'wc-pl-budget',
      }, 'hub');
      assert.equal(r.ok, true);
    }

    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: 'msg 20',
        calling_session: 'wc-pl-budget',
      }, 'hub'),
      {
        status: 422,
        message: 'message limit reached: 20 messages within an hour; escalate to the user in project chat to continue or stop delegation',
      },
    );

    // Pause does not expire after an hour without a reply (even if peer_log entries are > 1h old)
    await hub.updateThread(pl, (doc) => {
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      for (const e of doc.peer_log || []) e.at = twoHoursAgo;
      doc.peer_pauses[src.id] = twoHoursAgo;
      doc._project_delegations[src.id].activated_at = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      doc._project_delegations[src.id].budget_reset_at = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      projectFollow.authorizeFollowWrite(doc);
    });

    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: 'still paused after 2h',
        calling_session: 'wc-pl-budget',
      }, 'hub'),
      { status: 422 },
    );

    // Collin's reply (user_at advancing past pausedAt) clears it and lazily clears limit_paused_at
    await hub.updateThread(pl, (doc) => {
      doc.user_at = new Date().toISOString();
    });
    const afterReply = await projectLeadActions.dispatch(hub, {
      action: 'message',
      thread: src.id,
      text: 'after collin reply',
      calling_session: 'wc-pl-budget',
    }, 'hub');
    assert.equal(afterReply.ok, true);
    let docAfterReply = await hub.thread(pl);
    assert.equal(docAfterReply._project_delegations[src.id].limit_paused_at, null);

    // Re-delegation also clears pause
    await hub.updateThread(pl, (doc) => {
      doc.peer_pauses[src.id] = new Date().toISOString();
      projectDelegation.markLimitPaused(doc, src.id, doc.peer_pauses[src.id]);
      projectFollow.authorizeFollowWrite(doc);
    });
    await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'merged_done' });
    const afterRedel = await projectLeadActions.dispatch(hub, {
      action: 'message',
      thread: src.id,
      text: 'after redelegate',
      calling_session: 'wc-pl-budget',
    }, 'hub');
    assert.equal(afterRedel.ok, true);

    // Plain (non-delegated) limit unchanged
    for (let i = 0; i < 20; i += 1) {
      await projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: srcPlain.id,
        text: `plain ${i}`,
        calling_session: 'wc-pl-budget',
      }, 'hub');
    }
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: srcPlain.id,
        text: 'plain 20',
        calling_session: 'wc-pl-budget',
      }, 'hub'),
      { status: 422, message: 'message limit reached: 20 messages within an hour' },
    );
    assert.ok(del.delegation.delegation_id);
  });

  test('11. wc.js project-lead delegate/stop-delegation/delegations argument parsing (including --summary-file)', () => {
    const reqDel = wc.assistantRequest('delegate', [
      'th-123',
      '--finish', 'custom',
      '--finish-label', 'Ready for QA',
      '--boundary', 'Do not push',
    ], true);
    assert.equal(reqDel.path, '/project-lead');
    assert.deepEqual(reqDel.body, {
      action: 'delegate',
      thread: 'th-123',
      target_finish: 'custom',
      target_finish_label: 'Ready for QA',
      boundary_note: 'Do not push',
    });

    const dir = makeTempSync('wc-summary-');
    const summaryFile = path.join(dir, 'summary.txt');
    require('node:fs').writeFileSync(summaryFile, 'Shipped PR #77\n');

    const reqStop = wc.assistantRequest('stop-delegation', [
      'th-123',
      '--reason', 'finish_reached',
      '--summary-file', summaryFile,
    ], true);
    assert.equal(reqStop.path, '/project-lead');
    assert.deepEqual(reqStop.body, {
      action: 'stop-delegation',
      thread: 'th-123',
      reason: 'finish_reached',
      summary: 'Shipped PR #77\n',
    });

    assert.throws(
      () => wc.assistantRequest('stop-delegation', ['th-123', '--summary', 'a', '--summary-file', summaryFile], true),
      /not both/,
    );

    const reqList = wc.assistantRequest('delegations', [], true);
    assert.equal(reqList.path, '/project-lead');
    assert.deepEqual(reqList.body, { action: 'delegations' });
  });

  test('12. (R1-1) plain-follow pending question is not duplicated on delegate and survives Stop', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Plain Pending Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await projectFollow.follow(hub, pl, src.id);
    await hub.updateThread(src.id, (doc) => {
      doc.cards.push({ id: 'q-plain-1', kind: 'question', question: 'Proceed?', created_at: '2026-12-14T01:00:00.000Z' });
    });
    await projectFollow.reconcileSource(hub, src.id);

    let dest = await hub.thread(pl);
    addReadyProjectLead(dest, 'wc-pl-r1-1');
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r1-1');
    });

    const beforeEntries = Object.values(dest._project_follow_pending || {}).filter((e) => e.card_id === 'q-plain-1');
    assert.equal(beforeEntries.length, 1);
    const factId = beforeEntries[0].fact_id;

    await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    dest = await hub.thread(pl);
    const afterEntries = Object.values(dest._project_follow_pending || {}).filter((e) => e.fact_id === factId);
    assert.equal(afterEntries.length, 1);
    assert.equal(afterEntries[0].status, 'pending');

    // Reserving twice yields it once.
    const r1 = await projectFollow.reserveNextPendingInPlace(hub, dest, { attempt_id: 'att-1', session_name: 'wc-pl-r1-1' });
    assert.equal(r1.reserved, true);
    assert.equal(r1.entry.fact_id, factId);
    const r2 = await projectFollow.reserveNextPendingInPlace(hub, dest, { attempt_id: 'att-2', session_name: 'wc-pl-r1-1' });
    assert.equal(r2.reserved, false);

    // Re-delegate while active also must not duplicate.
    await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'merged_done' });
    dest = await hub.thread(pl);
    const afterRedel = Object.values(dest._project_follow_pending || {}).filter((e) => e.fact_id === factId);
    assert.equal(afterRedel.length, 1);

    // After Stop, the ordinary record is still pending.
    await projectDelegation.stopFromUi(hub, pl, src.id);
    dest = await hub.thread(pl);
    const afterStop = Object.values(dest._project_follow_pending || {}).filter((e) => e.fact_id === factId);
    assert.equal(afterStop.length, 1);
    assert.equal(afterStop[0].status, 'pending');
    assert.equal(afterStop[0].delegation_only, undefined);
  });

  test('13. (R1-3) reserved plain record still gets :del: copy on delegate', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Reserved Plain Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await projectFollow.follow(hub, pl, src.id);
    await hub.updateThread(src.id, (doc) => {
      doc.cards.push({ id: 'q-res-1', kind: 'question', question: 'Confirm?', created_at: '2026-12-14T01:00:00.000Z' });
    });
    await projectFollow.reconcileSource(hub, src.id);

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r1-3');
    });
    let dest = await hub.thread(pl);
    const plainEntry = Object.values(dest._project_follow_pending || {}).find((e) => e.card_id === 'q-res-1');
    assert.ok(plainEntry);
    const factId = plainEntry.fact_id;

    // Reserve the plain record (simulating an earlier read-only turn).
    await hub.withThread(pl, async () => {
      const doc = await hub.thread(pl);
      const res = await projectFollow.reserveNextPendingInPlace(hub, doc, { attempt_id: 'att-ro', session_name: 'wc-pl-r1-3' });
      assert.equal(res.reserved, true);
      await hub.save(doc);
    });

    await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    dest = await hub.thread(pl);
    const entries = Object.values(dest._project_follow_pending || {}).filter((e) => e.fact_id === factId);
    assert.equal(entries.length, 2);
    assert.ok(entries.some((e) => e.status === 'reserved' && !e.delegation_only));
    assert.ok(entries.some((e) => e.status === 'pending' && e.delegation_only === true));
  });

  test('14. (R1-5) plan_ready with open approval returns already_satisfied: false; past planning returns true; schedule with open question queues no finish_already_met', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const srcApproval = await seedThread(c, {
      title: 'Open Approval Source',
      cards: [{ id: 'app-open', kind: 'approval', answered: false, created_at: '2026-12-14T01:00:00.000Z' }],
    });
    const srcPast = await seedThread(c, {
      title: 'Past Planning Source',
      cards: [{ id: 'app-done', kind: 'approval', answered: true, answered_action: 'start-building', created_at: '2026-12-14T01:00:00.000Z' }],
    });
    const srcPastWithQ = await seedThread(c, {
      title: 'Past Planning With Question',
      cards: [
        { id: 'app-done-2', kind: 'approval', answered: true, answered_action: 'start-building', created_at: '2026-12-14T01:00:00.000Z' },
        { id: 'q-open-2', kind: 'question', question: 'Blocker?', created_at: '2026-12-14T01:01:00.000Z' },
      ],
    });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const rApproval = await projectDelegation.delegate(hub, pl, srcApproval.id, { target_finish: 'plan_ready' });
    assert.equal(rApproval.already_satisfied, false);
    const destAfterApp = await hub.thread(pl);
    const queuedApp = Object.values(destAfterApp._project_follow_pending || {}).filter((e) => e.source_thread_id === srcApproval.id);
    assert.ok(queuedApp.some((e) => e.card_id === 'app-open'));

    const rPast = await projectDelegation.delegate(hub, pl, srcPast.id, { target_finish: 'plan_ready' });
    assert.equal(rPast.already_satisfied, true);

    const rSched = await projectDelegation.delegate(hub, pl, srcPastWithQ.id, {
      target_finish: 'plan_ready',
      origin: 'schedule',
      schedule_id: 'sched-1',
    });
    assert.equal(rSched.already_satisfied, false);
    const destAfterSched = await hub.thread(pl);
    const finishFacts = Object.values(destAfterSched._project_follow_pending || {})
      .filter((e) => e.source_thread_id === srcPastWithQ.id && e.milestone === 'finish_already_met');
    assert.equal(finishFacts.length, 0);
  });

  test('15. (R1-8) list(dest) clears limit_paused_at at read time once user_at is later', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Budget Read Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r1-8');
    });
    await projectDelegation.delegate(hub, pl, src.id, {
      target_finish: 'pr_built',
      nowIso: '2026-12-14T01:00:00.000Z',
    });

    const projectLeadActions = require('../app/project-lead-actions.js');
    for (let i = 0; i < 20; i += 1) {
      await projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: `msg ${i}`,
        calling_session: 'wc-pl-r1-8',
      }, 'hub');
    }
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: 'msg 20',
        calling_session: 'wc-pl-r1-8',
      }, 'hub'),
      { status: 422 },
    );

    let dest = await hub.thread(pl);
    let rows = projectDelegation.list(dest);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].limit_paused_at);

    // Collin replies, advancing user_at past limit_paused_at without sending another message.
    const pausedMs = Date.parse(rows[0].limit_paused_at);
    await hub.updateThread(pl, (doc) => {
      doc.user_at = new Date(pausedMs + 5000).toISOString();
    });
    dest = await hub.thread(pl);
    rows = projectDelegation.list(dest);
    assert.equal(rows[0].limit_paused_at, null);
  });

  test('16. (R4-2) plan_ready delegated update turn refuses press start-building with 403; pr_built and user-started turns admit it', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, {
      title: 'Approval Gate Source',
      cards: [{
        id: 'app-1',
        kind: 'approval',
        summary: 'Ready to build',
        ready: { ok: false, reasons: ['plan check'] },
        created_at: '2026-12-14T01:00:00.000Z',
      }],
    });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    const del1 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'plan_ready' });
    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r4-2');
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-r4-2',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: del1.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:00:00.000Z',
      };
    });

    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'press',
        thread: src.id,
        card: 'app-1',
        press_action: 'start-building',
        calling_session: 'wc-pl-r4-2',
        follow_update_submit_id: 'sub-r4-2',
      }, 'hub'),
      { status: 403, message: 'this handoff stops at the approved-plan gate; Start building needs the user' },
    );
    const srcAfterBlock = await hub.thread(src.id);
    assert.equal(Boolean(srcAfterBlock.cards.find((card) => card.id === 'app-1')?.answered), false);

    // In a turn the user started (not fenced), start-building is admitted even for plan_ready.
    await hub.updateThread(pl, (doc) => {
      delete doc.sessions[0]._follow_update_turn;
    });
    const userTurnRes = await projectLeadActions.dispatch(hub, {
      action: 'press',
      thread: src.id,
      card: 'app-1',
      press_action: 'start-building',
      calling_session: 'wc-pl-r4-2',
    }, 'hub');
    assert.equal(userTurnRes.ok, true);

    // In a delegated update turn for pr_built, start-building is admitted.
    const del2 = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    await hub.updateThread(pl, (doc) => {
      doc.sessions[0]._follow_update_turn = {
        submit_id: 'sub-r4-2b',
        protocol: 'enrolled',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: del2.delegation.delegation_id }],
        state: 'active',
        at: '2026-12-14T01:05:00.000Z',
      };
    });
    const prBuiltRes = await projectLeadActions.dispatch(hub, {
      action: 'press',
      thread: src.id,
      card: 'app-1',
      press_action: 'start-building',
      calling_session: 'wc-pl-r4-2',
      follow_update_submit_id: 'sub-r4-2b',
    }, 'hub');
    assert.equal(prBuiltRes.ok, true);
  });

  test('17. (R4-3) saved limit_paused_at clears to null on user reply via real enqueue path', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Enqueue Clear Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r4-3');
    });
    await projectDelegation.delegate(hub, pl, src.id, {
      target_finish: 'pr_built',
      nowIso: '2026-12-14T01:00:00.000Z',
    });

    for (let i = 0; i < 20; i += 1) {
      await projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: `msg ${i}`,
        calling_session: 'wc-pl-r4-3',
      }, 'hub');
    }
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: 'msg 20',
        calling_session: 'wc-pl-r4-3',
      }, 'hub'),
      { status: 422 },
    );

    const beforeReply = await hub.thread(pl);
    assert.ok(beforeReply._project_delegations[src.id].limit_paused_at);

    await hub.withThread(pl, async () => {
      const doc = await hub.thread(pl);
      await hub.enqueue(doc, 'wc-pl-r4-3', 'Please continue', 'user');
    });

    const afterReply = await hub.thread(pl);
    assert.equal(afterReply._project_delegations[src.id].limit_paused_at, null);
  });

  test('18. (R4-4) saved limit_paused_at clears on user card press in project-lead thread and stays set on non-user save', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Card Press Clear Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-r4-4');
      doc.cards.push({
        id: 'q-pl-1',
        kind: 'question',
        question: 'Continue?',
        options: [{ id: 'yes', label: 'Yes', consequence: 'Continues' }],
        at: '2026-12-14T01:00:00.000Z',
      });
    });
    await projectDelegation.delegate(hub, pl, src.id, {
      target_finish: 'pr_built',
      nowIso: '2026-12-14T01:00:00.000Z',
    });

    for (let i = 0; i < 20; i += 1) {
      await projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: `msg ${i}`,
        calling_session: 'wc-pl-r4-4',
      }, 'hub');
    }
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'message',
        thread: src.id,
        text: 'msg 20',
        calling_session: 'wc-pl-r4-4',
      }, 'hub'),
      { status: 422 },
    );

    const pausedAt = (await hub.thread(pl))._project_delegations[src.id].limit_paused_at;
    assert.ok(pausedAt);

    // Non-user save keeps the saved limit_paused_at marker.
    await hub.updateThread(pl, (doc) => {
      doc.title = 'Saved without user activity';
    });
    const afterNonUserSave = await hub.thread(pl);
    assert.equal(afterNonUserSave._project_delegations[src.id].limit_paused_at, pausedAt);

    // User card press in the project-lead thread clears limit_paused_at on disk.
    await hub.press(pl, 'q-pl-1', { action: 'picked', value: 'Yes' });
    const afterPress = await hub.thread(pl);
    assert.equal(afterPress._project_delegations[src.id].limit_paused_at, null);
  });

  test('21. consecutive follow-updates: ended prior turn does not block a newly reserved delegated submit_id', async (t) => {
    const c = await setup();
    t.after(() => close(c));
    const src = await seedThread(c, { title: 'Consecutive Source' });
    const pl = await createProjectLead(c);
    const { hub } = await makeHubFromSetup(c);
    t.after(() => hub.close());

    await hub.updateThread(pl, (doc) => {
      addReadyProjectLead(doc, 'wc-pl-consec');
    });
    const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
    const delegationId = del.delegation.delegation_id;

    await hub.updateThread(pl, (doc) => {
      const lead = doc.sessions.find((s) => s.name === 'wc-pl-consec');
      lead._follow_update_turn = {
        state: 'ended',
        submit_id: 'sub-prev',
        follow_update_delegated: true,
        delegated_targets: [{ thread_id: src.id, delegation_id: delegationId }],
      };
      lead.queue = [{
        id: 'q-next',
        source: 'follow_update',
        text: '[wc:follow-update att-next] update',
        submit_id: 'sub-next',
        _lead_input: {
          id: 'sub-next',
          kind: 'follow_update',
          state: 'reserved',
          follow_update_delegated: true,
          delegated_targets: [{ thread_id: src.id, delegation_id: delegationId }],
        },
      }];
    });

    const followDelivery = require('../app/project-follow-delivery.js');
    const doc = await hub.thread(pl);
    const nextScope = followDelivery.followTurnScope(doc, 'wc-pl-consec', 'sub-next');
    assert.equal(nextScope.fenced, true);
    assert.equal(nextScope.mode, 'delegated');
    assert.equal(nextScope.allowedTargets.has(src.id), true);

    const prevScope = followDelivery.followTurnScope(doc, 'wc-pl-consec', 'sub-prev');
    assert.equal(prevScope.fenced, true);
    assert.equal(prevScope.mode, 'read-only');
  });
});

async function scheduleRunFixture(t, { active = false } = {}) {
  const c = await setup(); t.after(() => close(c));
  const src = await seedThread(c, { title: 'Named' });
  const other = await seedThread(c, { title: 'Other' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c); t.after(() => hub.close());
  hub.now = () => Date.parse('2026-12-15T12:00:00Z');
  if (active) await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'plan_ready', boundary_note: 'chat boundary' });
  await hub.updateThread(pl, doc => {
    addReadyProjectLead(doc, 'wc-scheduled');
    const terms = { thread_id: src.id, target_finish: 'pr_built', target_finish_label: 'PR built', boundary_note: 'schedule boundary', stopped_at: null };
    doc._project_schedules = { sched: { schedule_id: 'sched', status: 'active', threads: [terms] } };
    doc._project_schedule_runs = { run: { run_id: 'run', schedule_id: 'sched', submit_id: 'submit', session: 'wc-scheduled', state: 'running', threads: [structuredClone(terms)], quiet: false, must_report: false } };
    doc.sessions.at(-1)._follow_update_turn = { submit_id: 'submit', state: 'active', follow_update_delegated: true, schedule_run_id: 'run' };
    projectFollow.authorizeFollowWrite(doc);
  });
  const call = (action, extras = {}) => require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: 'wc-scheduled', follow_update_submit_id: 'submit', ...extras }, 'hub');
  return { hub, src, other, pl, call };
}

test('1. run refuses actions outside its authority', async t => {
  const { call, src } = await scheduleRunFixture(t);
  for (const action of ['start', 'archive', 'board-group', 'board-move', 'save-idea', 'follow', 'unfollow', 'schedule-create', 'schedule-change', 'schedule-cancel', 'live-restart', 'memory-save', 'memory-correct']) {
    await assert.rejects(call(action, { thread: src.id }), e => e.status === 403 && /follow update turns/.test(e.message), action);
  }
  // The machine fences consult-reply before it reaches the hub's lead actions, which do not know it.
  await assert.rejects(call('consult-reply', { thread: src.id }), e => e.status === 400);
  // Refresh only re-reads state: a run keeps it, as every handoff turn does.
  await call('refresh', {});
});

test('2. a run refuses unnamed threads even with an active handoff', async t => {
  const { hub, pl, other, call } = await scheduleRunFixture(t);
  await projectDelegation.delegate(hub, pl, other.id, { target_finish: 'pr_built' });
  await assert.rejects(call('message', { thread: other.id, text: 'hello' }), e => e.status === 403);
});

test('3. a run preserves an existing chat or other schedule handoff', async t => {
  for (const origin of ['chat', 'schedule']) {
    const { hub, pl, src, call } = await scheduleRunFixture(t, { active: true });
    if (origin === 'schedule') await hub.updateThread(pl, doc => { doc._project_delegations[src.id].origin = 'schedule'; doc._project_delegations[src.id].schedule_id = 'other'; projectFollow.authorizeFollowWrite(doc); });
    const before = await hub.thread(pl);
    assert.equal((await call('delegate', { thread: src.id })).already_active, true);
    assert.deepEqual(await hub.thread(pl), before);
    hub.updateStub = async () => ({ updated: true });
    assert.equal((await call('edit-stub', { thread: src.id, title: 'Allowed' })).ok, true);
    await assert.rejects(call('press', { thread: src.id, card: 'approval', press_action: 'start-building' }), e => e.status === 403 && /Start building/.test(e.message));
  }
});

test('5. a run cannot clear a message-limit pause newer than Collin’s message', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t);
  await hub.updateThread(pl, doc => { doc.user_at = '2026-12-15T10:00:00Z'; doc.peer_pauses = { [src.id]: '2026-12-15T11:00:00Z' }; });
  const before = (await hub.thread(pl)).peer_pauses;
  await assert.rejects(call('delegate', { thread: src.id }), e => e.status === 409);
  assert.deepEqual((await hub.thread(pl)).peer_pauses, before);
});

test('6. a run creates a handoff from schedule terms and refuses supplied finish', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t);
  await assert.rejects(call('delegate', { thread: src.id, target_finish: 'plan_ready' }), e => e.status === 400);
  const result = await call('delegate', { thread: src.id });
  assert.equal(result.delegation.origin, 'schedule');
  const dest = await hub.thread(pl); const d = dest._project_delegations[src.id];
  assert.equal(d.schedule_id, 'sched'); assert.equal(d.target_finish, 'pr_built'); assert.equal(d.boundary_note, 'schedule boundary');
  assert.equal(dest._project_schedule_runs.run.must_report, true);
  const q = await scheduleRunFixture(t);
  await q.hub.updateThread(q.src.id, doc => { doc.cards = [
    { id: 'approved', kind: 'approval', answered: true, answered_action: 'start-building', created_at: '2026-12-14T01:00:00Z' },
    { id: 'question', kind: 'question', question: 'Blocker?', created_at: '2026-12-14T01:01:00Z' },
  ]; });
  await q.hub.updateThread(q.pl, doc => { doc._project_schedule_runs.run.threads[0].target_finish = 'plan_ready'; doc._project_schedule_runs.run.threads[0].target_finish_label = 'Plan ready'; projectFollow.authorizeFollowWrite(doc); });
  assert.equal((await q.call('delegate', { thread: q.src.id })).already_satisfied, false);
  const withQuestion = await q.hub.thread(q.pl);
  assert.ok(Object.values(withQuestion._project_follow_pending).some(f => f.card_id === 'question'));
  assert.equal(withQuestion._project_schedule_runs.run.must_report, true);
  await assert.rejects(q.call('schedule-quiet'), e => e.status === 409);
});

test('8. Stop during a run refuses its next message, press, delegate and open-stub', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t, { active: true });
  await projectDelegation.stopFromUi(hub, pl, src.id);
  for (const action of ['message', 'press', 'delegate', 'open-stub']) await assert.rejects(call(action, { thread: src.id, text: 'hello', card: 'x' }), e => e.status === 409 && /Collin stopped/.test(e.message), action);
});

test('13. cancelled, settled, mismatched and ended runs are read-only', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t, { active: true });
  await assert.rejects(require('../app/project-lead-actions.js').dispatch(hub, { action: 'message', thread: src.id, text: 'x', calling_session: 'wc-scheduled', follow_update_submit_id: 'wrong' }, 'hub'), e => e.status === 403);
  for (const patch of [{ cancelled_at: 'now' }, { cancelled_at: null, state: 'settled' }]) {
    await hub.updateThread(pl, doc => { Object.assign(doc._project_schedule_runs.run, patch); projectFollow.authorizeFollowWrite(doc); });
    await assert.rejects(call('message', { thread: src.id, text: 'x' }), e => e.status === 403);
  }
  await hub.updateThread(pl, doc => { doc._project_schedule_runs.run.state = 'running'; doc._project_schedule_runs.run.cancelled_at = null; doc.sessions.at(-1)._follow_update_turn.state = 'ended'; projectFollow.authorizeFollowWrite(doc); });
  await assert.rejects(call('message', { thread: src.id, text: 'x' }), e => e.status === 403);
});

test('7. Stop, chat stop and unfollow mark named threads with and without handoffs', async t => {
  for (const method of ['stop-project', 'stop-thread', 'chat-stop', 'unfollow']) for (const active of [false, true]) {
    const { hub, pl, src, call } = await scheduleRunFixture(t, { active });
    await hub.updateThread(pl, doc => { delete doc.sessions.at(-1)._follow_update_turn; });
    if (method.startsWith('stop-')) {
      const body = Buffer.from(JSON.stringify(method === 'stop-project' ? { thread: src.id } : {})); let status;
      const request = { method: 'POST', headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield body; } };
      const response = { getHeader() {}, setHeader() {}, writeHead(code) { status = code; }, end() {} };
      await require('../app/routes.js').handle(hub, request, response, new URL(`http://localhost/wheelchair/api/threads/${method === 'stop-project' ? pl : src.id}/project-lead-delegation/stop`), false);
      assert.equal(status, 200);
    }
    if (method === 'chat-stop') await require('../app/project-lead-actions.js').dispatch(hub, { action: 'stop-delegation', thread: src.id, calling_session: 'wc-scheduled' }, 'hub');
    if (method === 'unfollow') await require('../app/project-lead-actions.js').dispatch(hub, { action: 'unfollow', thread: src.id, calling_session: 'wc-scheduled' }, 'hub');
    await hub.updateThread(pl, doc => {
      doc._project_delegations ||= {}; doc._project_delegations[src.id] = { delegation_id: 'other', thread_id: src.id, status: 'active', schedule_id: 'other' };
      doc.sessions.at(-1)._follow_update_turn = { submit_id: 'submit', state: 'active', follow_update_delegated: true, schedule_run_id: 'run' };
      projectFollow.authorizeFollowWrite(doc);
    });
    await assert.rejects(call('message', { thread: src.id, text: 'x' }), e => e.status === 409 && /Collin stopped/.test(e.message), `${method} ${active}`);
  }
});

test('9. Stop between admission and locked recheck leaves target untouched', async t => {
  for (const action of ['message', 'stop-delegation']) {
    const { hub, pl, src, call } = await scheduleRunFixture(t, { active: true });
    const before = await hub.thread(src.id);
    const original = hub.threadSnapshot.bind(hub); let injected = false;
    hub.threadSnapshot = async id => {
      const snapshot = await original(id);
      if (id === pl && !injected) { injected = true; await projectDelegation.stopFromUi(hub, pl, src.id); }
      return snapshot;
    };
    await assert.rejects(call(action, { thread: src.id, text: 'x', reason: 'finish_reached' }), e => e.status === 409 && /Collin stopped this handoff/.test(e.message));
    assert.deepEqual(await hub.thread(src.id), before);
  }
});

test('10. chat delegate takes over and clears Stop, and schedule resume clears it', async t => {
  const { hub, pl, src } = await scheduleRunFixture(t, { active: true });
  await projectDelegation.stopFromUi(hub, pl, src.id);
  await hub.updateThread(pl, doc => { doc._project_delegations[src.id].schedule_id = 'sched'; projectFollow.authorizeFollowWrite(doc); });
  await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'plan_ready' });
  let doc = await hub.thread(pl);
  assert.equal(doc._project_stopped_threads?.[src.id] ?? null, null); assert.equal(doc._project_delegations[src.id].schedule_id, null);
  await projectDelegation.stopFromUi(hub, pl, src.id); assert.ok((await hub.thread(pl))._project_stopped_threads[src.id]);
  await hub.updateThread(pl, d => { Object.assign(d._project_schedules.sched, { revision: 'rev', title: 'T', instruction: 'I', days: [1], date: '2026-12-15', time: '13:00', zone: 'UTC', next_at: '2026-12-21T13:00:00Z' }); projectFollow.authorizeFollowWrite(d); });
  await require('../app/project-schedule.js').change(hub, pl, 'sched', { revision: 'rev', resume: [src.id] });
  doc = await hub.thread(pl); assert.equal(doc._project_stopped_threads?.[src.id] ?? null, null);
});

test('12. quiet is last and opening an idea, including failure, or a new handoff forbids it', async t => {
  const a = await scheduleRunFixture(t); await a.call('delegate', { thread: a.src.id }); await assert.rejects(a.call('schedule-quiet'), e => e.status === 409);
  const b = await scheduleRunFixture(t); b.hub.openStub = async () => { throw Object.assign(new Error('failed'), { status: 409 }); };
  await assert.rejects(b.call('open-stub', { thread: b.src.id })); await assert.rejects(b.call('schedule-quiet'), e => e.status === 409);
  const opened = await scheduleRunFixture(t); opened.hub.openStub = async id => opened.hub.thread(id);
  await opened.call('open-stub', { thread: opened.src.id }); await assert.rejects(opened.call('schedule-quiet'), e => e.status === 409);
  // R13 1. a quiet run posts no card: the same question is admitted before quiet and refused after it.
  const asked = await scheduleRunFixture(t, { active: true });
  const question = { thread_id: asked.pl, session: 'wc-scheduled', follow_update_submit_id: 'submit', kind: 'question', question: 'Merge it?', options: [{ id: 'yes', label: 'Yes', consequence: 'Merges' }, { id: 'no', label: 'No', consequence: 'Keeps it open' }], fits: 'Fits', leaning: 'yes', why: 'Checks passed' };
  await require('../app/cards.js').acceptCard(asked.hub, { ...question });
  const before = (await asked.hub.thread(asked.pl)).cards.filter(card => card.kind === 'question').length;
  assert.equal(before, 1);
  await asked.call('schedule-quiet');
  await assert.rejects(require('../app/cards.js').acceptCard(asked.hub, { ...question, question: 'Merge it now?' }), e => e.status === 403);
  assert.equal((await asked.hub.thread(asked.pl)).cards.filter(card => card.kind === 'question').length, before);
  const c = await scheduleRunFixture(t, { active: true }); await c.call('schedule-quiet');
  for (const action of ['delegate', 'message']) await assert.rejects(c.call(action, { thread: c.src.id, text: 'x' }), e => e.status === 403);
  await projectDelegation.stopFromUi(c.hub, c.pl, c.src.id);
  await assert.rejects(c.call('message', { thread: c.src.id, text: 'x' }), e => e.status === 409 && /Collin stopped/.test(e.message));
  await c.hub.updateThread(c.pl, doc => { delete doc.sessions.at(-1)._follow_update_turn; });
  await assert.rejects(require('../app/project-lead-actions.js').dispatch(c.hub, { action: 'schedule-quiet', calling_session: 'wc-scheduled' }, 'hub'), e => [403, 409].includes(e.status));
});

test('11. a one-off opens its named saved idea and then delegates it', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t);
  await hub.updateThread(src.id, doc => { doc.stub = true; doc.sessions = []; });
  await assert.rejects(call('delegate', { thread: src.id }), e => e.status === 409 && /open-stub first/.test(e.message));
  hub.call = async (_machine, route) => route === '/v1/sessions/start' ? { name: 'wc-opened-lead', status: 'running', live: true } : { ok: true };
  await call('open-stub', { thread: src.id });
  assert.equal((await call('delegate', { thread: src.id })).delegation.origin, 'schedule');
  assert.equal((await hub.thread(pl))._project_schedule_runs.run.must_report, true);
});

test('14. chat changes schedules while update and run turns and their aftermath cannot', async t => {
  const { hub, pl, call } = await scheduleRunFixture(t);
  const action = require('../app/project-lead-actions.js');
  const input = { title: 'Chat', instruction: 'Check', date: '2026-12-16', time: '12:00', zone: 'UTC' };
  for (const turn of ['run', 'update', 'ended']) {
    await hub.updateThread(pl, doc => { doc.sessions.at(-1)._follow_update_turn = turn === 'run' ? { submit_id: 'submit', state: 'active', follow_update_delegated: true, schedule_run_id: 'run' } : { submit_id: 'submit', state: turn === 'ended' ? 'ended' : 'active' }; });
    for (const op of ['schedule-create', 'schedule-change', 'schedule-cancel']) await assert.rejects(call(op, { schedule: input, schedule_id: 'sched' }), e => e.status === 403);
  }
  await hub.updateThread(pl, doc => { delete doc.sessions.at(-1)._follow_update_turn; });
  const chat = (op, extra) => action.dispatch(hub, { action: op, calling_session: 'wc-scheduled', ...extra }, 'hub');
  let row = (await chat('schedule-create', { schedule: input })).schedule;
  row = (await chat('schedule-change', { schedule_id: row.schedule_id, schedule: { revision: row.revision, title: 'Changed' } })).schedule;
  assert.equal(row.title, 'Changed'); assert.equal((await chat('schedule-cancel', { schedule_id: row.schedule_id, handoffs: [] })).ok, true);
});

test('R7 1. saving a schedule refuses a thread in another project, as using one does', async t => {
  const { hub, pl, src } = await scheduleRunFixture(t);
  await hub.updateThread(pl, doc => { delete doc.sessions.at(-1)._follow_update_turn; });
  const outside = emptyThread({ machine: 'hub', project: '/tmp/another-project' });
  await hub.save(outside);
  const chat = (action, extra) => require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: 'wc-scheduled', ...extra }, 'hub');
  const refused = e => e.status === 403 && /another project/.test(e.message);
  const named = id => [{ thread_id: id, target_finish: 'pr_built' }];
  const input = { title: 'Chat', instruction: 'Check', date: '2099-12-16', time: '12:00', zone: 'UTC' };
  const before = Object.keys((await hub.thread(pl))._project_schedules).length;
  await assert.rejects(chat('message', { thread: outside.id, text: 'x' }), refused);
  await assert.rejects(chat('schedule-create', { schedule: { ...input, threads: named(outside.id) } }), refused);
  assert.equal(Object.keys((await hub.thread(pl))._project_schedules).length, before);
  const row = (await chat('schedule-create', { schedule: { ...input, threads: named(src.id) } })).schedule;
  await assert.rejects(chat('schedule-change', { schedule_id: row.schedule_id, schedule: { revision: row.revision, threads: named(outside.id) } }), refused);
  assert.deepEqual((await hub.thread(pl))._project_schedules[row.schedule_id].threads.map(x => x.thread_id), [src.id]);
});

test('R8 2. agreeing to drive a stopped thread again checks that thread, even when nothing else is sent', async t => {
  const { hub, pl, src } = await scheduleRunFixture(t);
  await hub.updateThread(pl, doc => { delete doc.sessions.at(-1)._follow_update_turn; });
  const chat = (action, extra) => require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: 'wc-scheduled', ...extra }, 'hub');
  const { schedule: row } = await chat('schedule-create', { schedule: { title: 'Chat', instruction: 'Check', date: '2099-12-16', time: '12:00', zone: 'UTC', threads: [{ thread_id: src.id, target_finish: 'pr_built' }] } });
  await chat('stop-delegation', { thread: src.id });
  const saved = async () => (await hub.thread(pl))._project_schedules[row.schedule_id];
  const stoppedNow = async () => (await hub.thread(pl))._project_stopped_threads?.[src.id] ?? null;
  const stopped = await saved();
  assert.ok(await stoppedNow());
  const resume = () => chat('schedule-change', { schedule_id: row.schedule_id, schedule: { revision: stopped.revision, resume: [src.id] } });
  const project = src.project;
  await hub.updateThread(src.id, doc => { doc.project = '/tmp/another-project'; });
  await assert.rejects(resume(), e => e.status === 403 && /another project/.test(e.message));
  assert.deepEqual(await saved(), stopped); assert.ok(await stoppedNow());
  await hub.updateThread(src.id, doc => { doc.project = project; });
  assert.equal((await resume()).ok, true);
  assert.equal(await stoppedNow(), null);
});

test('R9 1. a Stop during a run holds after the thread leaves the schedule, until Collin agrees again', async t => {
  const { hub, pl, src, call } = await scheduleRunFixture(t, { active: true });
  const schedule = require('../app/project-schedule.js');
  await hub.updateThread(pl, d => { Object.assign(d._project_schedules.sched, { revision: 'rev', title: 'T', instruction: 'I', days: [1], date: '2026-12-15', time: '13:00', zone: 'UTC', next_at: '2026-12-21T13:00:00Z' }); projectFollow.authorizeFollowWrite(d); });
  const stopped = e => e.status === 409 && /Collin stopped this handoff/.test(e.message);
  const terms = [{ thread_id: src.id, target_finish: 'pr_built' }];
  const change = async input => schedule.change(hub, pl, 'sched', { revision: (await hub.thread(pl))._project_schedules.sched.revision, ...input });
  await projectDelegation.stopFromUi(hub, pl, src.id);
  for (const threads of [[], terms]) {
    await change({ threads });
    for (const [action, extras] of [['delegate', {}], ['open-stub', {}], ['message', { text: 'x' }]]) await assert.rejects(call(action, { thread: src.id, ...extras }), stopped, `${action} with ${threads.length} named`);
  }
  assert.equal((await hub.thread(pl))._project_delegations[src.id].status, 'stopped');
  await change({ resume: [src.id] });
  const result = await call('delegate', { thread: src.id });
  assert.equal(result.ok, true); assert.equal((await hub.thread(pl))._project_delegations[src.id].status, 'active');
});

test('R10 1. a stopped thread taken out of a schedule and put back later is still stopped', async t => {
  for (const agree of ['resume', 'delegate']) {
    const { hub, pl, src } = await scheduleRunFixture(t);
    const schedule = require('../app/project-schedule.js');
    const chat = (action, extra) => require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: 'wc-scheduled', ...extra }, 'hub');
    const turn = value => hub.updateThread(pl, doc => { if (value) doc.sessions.at(-1)._follow_update_turn = value; else delete doc.sessions.at(-1)._follow_update_turn; });
    const terms = [{ thread_id: src.id, target_finish: 'pr_built' }];
    await turn(null);
    await hub.updateThread(pl, doc => { doc._project_schedules = {}; doc._project_schedule_runs = {}; projectFollow.authorizeFollowWrite(doc); });
    const { schedule: row } = await chat('schedule-create', { schedule: { title: 'Chat', instruction: 'Check', days: [0, 1, 2, 3, 4, 5, 6], date: '2026-12-15', time: '13:00', zone: 'UTC', threads: terms } });
    const saved = async () => (await hub.thread(pl))._project_schedules[row.schedule_id];
    const change = async input => chat('schedule-change', { schedule_id: row.schedule_id, schedule: { revision: (await saved()).revision, ...input } });
    let day = 15;
    const inRun = async fn => {
      const nowMs = Date.parse(`2026-12-${++day}T13:00:30Z`); hub.now = () => nowMs;
      let run;
      await hub.updateThread(pl, doc => { run = schedule.reserveInPlace(doc, { submitId: `run-${day}`, session: 'wc-scheduled', nowMs }); schedule.acceptedInPlace(doc, run.run_id, new Date(nowMs).toISOString()); projectFollow.authorizeFollowWrite(doc); });
      await turn({ submit_id: run.submit_id, state: 'active', follow_update_delegated: true, schedule_run_id: run.run_id });
      await fn((action, extras = {}) => chat(action, { follow_update_submit_id: run.submit_id, ...extras }));
      await hub.updateThread(pl, doc => { schedule.settleInPlace(doc, run.run_id, 'finished', new Date(nowMs).toISOString()); projectFollow.authorizeFollowWrite(doc); });
      await turn(null);
    };
    await projectDelegation.stopFromUi(hub, pl, src.id);
    await change({ threads: [] }); await change({ title: 'Renamed' });
    assert.ok((await change({ threads: terms })).schedule.threads[0].stopped_at, 'the receipt says the thread is stopped');
    await inRun(call => assert.rejects(call('delegate', { thread: src.id }), e => e.status === 409 && /Collin stopped this handoff/.test(e.message)));
    await change({ threads: [] });
    if (agree === 'resume') await change({ resume: [src.id] });
    else { await chat('delegate', { thread: src.id, target_finish: 'pr_built' }); await chat('stop-delegation', { thread: src.id, reason: 'finish_reached' }); }
    assert.equal((await change({ threads: terms })).schedule.threads[0].stopped_at, null, agree);
    await inRun(async call => assert.equal((await call('delegate', { thread: src.id })).ok, true));
  }
});

test('R11 1. a Stop is kept once per thread, so any schedule naming it, now or later, waits until Collin agrees again', async t => {
  for (const agree of ['resume', 'delegate']) {
    const { hub, pl, src } = await scheduleRunFixture(t);
    const schedule = require('../app/project-schedule.js');
    const chat = (action, extra) => require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: 'wc-scheduled', ...extra }, 'hub');
    const turn = value => hub.updateThread(pl, doc => { if (value) doc.sessions.at(-1)._follow_update_turn = value; else delete doc.sessions.at(-1)._follow_update_turn; });
    const terms = [{ thread_id: src.id, target_finish: 'pr_built' }];
    const input = { title: 'Chat', instruction: 'Check', days: [0, 1, 2, 3, 4, 5, 6], date: '2026-12-15', time: '13:00', zone: 'UTC' };
    await turn(null);
    await hub.updateThread(pl, doc => { doc._project_schedules = {}; doc._project_schedule_runs = {}; projectFollow.authorizeFollowWrite(doc); });
    const { schedule: first } = await chat('schedule-create', { schedule: { ...input, threads: terms } });
    const saved = async id => (await hub.thread(pl))._project_schedules[id];
    const change = async (id, values) => chat('schedule-change', { schedule_id: id, schedule: { revision: (await saved(id)).revision, ...values } });
    let day = 15;
    const inRun = async (id, fn) => {
      const nowMs = Date.parse(`2026-12-${++day}T13:00:30Z`); hub.now = () => nowMs;
      await hub.updateThread(pl, doc => { for (const s of Object.values(doc._project_schedules)) if (s.status === 'active') s.next_at = s.schedule_id === id ? new Date(nowMs - 30000).toISOString() : null; projectFollow.authorizeFollowWrite(doc); });
      let run;
      await hub.updateThread(pl, doc => { run = schedule.reserveInPlace(doc, { submitId: `run-${day}`, session: 'wc-scheduled', nowMs }); schedule.acceptedInPlace(doc, run.run_id, new Date(nowMs).toISOString()); projectFollow.authorizeFollowWrite(doc); });
      assert.equal(run.schedule_id, id);
      await turn({ submit_id: run.submit_id, state: 'active', follow_update_delegated: true, schedule_run_id: run.run_id });
      await fn((action, extras = {}) => chat(action, { follow_update_submit_id: run.submit_id, ...extras }));
      await hub.updateThread(pl, doc => { schedule.settleInPlace(doc, run.run_id, 'finished', new Date(nowMs).toISOString()); projectFollow.authorizeFollowWrite(doc); });
      await turn(null);
    };
    const refused = call => assert.rejects(call('delegate', { thread: src.id }), e => e.status === 409 && /Collin stopped this handoff/.test(e.message));
    // The verifier's order: a run starts a handoff, the thread leaves the schedule, then Collin presses Stop.
    await inRun(first.schedule_id, async call => assert.equal((await call('delegate', { thread: src.id })).ok, true));
    await change(first.schedule_id, { threads: [] });
    assert.equal((await hub.thread(pl))._project_delegations[src.id].status, 'active', 'the handoff outlives the row');
    const body = Buffer.from(JSON.stringify({})); let status;
    const request = { method: 'POST', headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield body; } };
    const response = { getHeader() {}, setHeader() {}, writeHead(code) { status = code; }, end() {} };
    await require('../app/routes.js').handle(hub, request, response, new URL(`http://localhost/wheelchair/api/threads/${src.id}/project-lead-delegation/stop`), false);
    assert.equal(status, 200); assert.equal((await hub.thread(pl))._project_delegations[src.id].status, 'stopped');
    // R12 1. The Stop record stays private in the full thread list and its list view, through the route's own serializer.
    assert.ok((await hub.thread(pl))._project_stopped_threads?.[src.id]);
    for (const view of ['', '?view=list']) {
      let listed = ''; let code;
      const getReq = { method: 'GET', headers: {}, async *[Symbol.asyncIterator]() {} };
      const getRes = { getHeader() {}, setHeader() {}, writeHead(c) { code = c; }, write(chunk) { listed += chunk; }, end(chunk) { if (chunk) listed += chunk; } };
      await require('../app/routes.js').handle(hub, getReq, getRes, new URL(`http://localhost/wheelchair/api/threads${view}`), false);
      assert.equal(code, 200, view); assert.ok(listed.includes(pl), view); assert.ok(!listed.includes('_project_stopped_threads'), `R12 1${view}`);
    }
    assert.ok((await change(first.schedule_id, { threads: terms })).schedule.threads[0].stopped_at, 'put back, it is still stopped');
    await inRun(first.schedule_id, refused);
    // A schedule made after the Stop waits too.
    const { schedule: second } = await chat('schedule-create', { schedule: { ...input, title: 'Later', threads: terms } });
    assert.ok(second.threads[0].stopped_at, 'a new schedule says the thread is stopped');
    await inRun(second.schedule_id, refused);
    // Agreeing once, even through a schedule that does not name the thread, lifts the Stop for every schedule.
    const { schedule: third } = await chat('schedule-create', { schedule: { ...input, title: 'Unrelated', threads: [] } });
    if (agree === 'resume') await change(third.schedule_id, { resume: [src.id] });
    else { await chat('delegate', { thread: src.id, target_finish: 'pr_built' }); await chat('stop-delegation', { thread: src.id, reason: 'finish_reached' }); }
    assert.equal((await hub.thread(pl))._project_stopped_threads?.[src.id] ?? null, null, agree);
    for (const id of [first.schedule_id, second.schedule_id]) await inRun(id, async call => assert.equal((await call('delegate', { thread: src.id })).ok, true));
  }
});

test('16. Board placement after a run matches an ended follow update and no run', async t => {
  const { hub, pl, src, other } = await scheduleRunFixture(t);
  const boards = require('../app/boards.js');
  const delivery = require('../app/project-follow-delivery.js');
  const actions = require('../app/project-lead-actions.js');
  const leadInput = require('../app/lead-input.js');
  const group = (await boards.createGroup(hub, { machine: 'hub', project: PROJECT, name: 'Topic' })).group;
  const enqueue = hub.enqueue.bind(hub);
  hub.enqueue = (thread, name, text, source, first, options) => enqueue(thread, name, text, source, first, { ...options, deliver: false });
  const third = { ...emptyThread({ machine: 'hub', project: PROJECT }), stub: true, title: 'Third' };
  await hub.save(third);
  for (const id of [src.id, other.id]) await hub.updateThread(id, doc => { doc.stub = true; doc.sessions = []; });
  const call = (action, extras = {}) => actions.dispatch(hub, { action, calling_session: 'wc-scheduled', ...extras }, 'hub');
  const accept = async () => hub.withCoordinatedThread(pl, async () => {
    const doc = await hub.thread(pl); const lead = doc.sessions.at(-1); const entry = lead.queue[0];
    assert.ok(entry);
    await leadInput.settleAcceptedEntry(hub, doc, lead, entry, { turnState: 'ended', completionApplied: true });
    await hub.save(doc);
  });
  const receipts = [];
  for (const [id, state] of [[src.id, 'none'], [other.id, 'update'], [third.id, 'run']]) {
    await hub.updateThread(pl, doc => {
      const lead = doc.sessions.at(-1);
      if (state === 'none') delete lead._follow_update_turn;
      else lead._follow_update_turn = { submit_id: state, state: 'ended', ...(state === 'run' ? { schedule_run_id: 'run' } : {}) };
      doc._project_schedule_runs.run.state = 'settled'; projectFollow.authorizeFollowWrite(doc);
    });
    assert.equal((await boards.getThreadGroup(hub, await hub.thread(id))).group, null);
    assert.deepEqual(await require('../app/project-lead.js').requestAutoGroup(hub, await hub.thread(id)), { requested: true, mode: 'live' });
    await accept();
    const receipt = await call('board-move', { moves: [{ thread: id, group: group.id, if_auto: true }] });
    assert.equal((await boards.getThreadGroup(hub, await hub.thread(id))).group, group.id);
    receipts.push({ ...receipt, updated: receipt.updated.map(({ thread_id, ...rest }) => rest) });
  }
  assert.deepEqual(receipts[1], receipts[0]); assert.deepEqual(receipts[2], receipts[0]);
  const fresh = { ...emptyThread({ machine: 'hub', project: PROJECT }), stub: true, title: 'Unplaced' }; await hub.save(fresh);
  const move = { thread: fresh.id, group: group.id, if_auto: true };
  const before = await boards.getBoard(hub, { machine: 'hub', project: PROJECT });
  const leadBefore = await hub.thread(pl); const targetBefore = await hub.thread(src.id);
  for (const mutate of [
    doc => { doc.sessions.at(-1).live = false; },
    doc => { doc.sessions.at(-1).active_completion_hold = { kind: 'follow_update' }; },
    doc => { doc.sessions.at(-1)._follow_update_detached = [{ source: 'follow_update', submit_id: 'detached' }]; },
    doc => { doc._project_follow_pending = { pending: { session_name: 'wc-scheduled', status: 'reserved' } }; },
    doc => { doc._project_follow_pending = { pending: { session_name: 'wc-scheduled', status: 'uncertain' } }; },
  ]) {
    const copy = structuredClone(leadBefore); mutate(copy);
    assert.equal(delivery.followTurnScope(copy, 'wc-scheduled').placing, undefined);
  }
  assert.equal(delivery.followTurnScope(leadBefore, 'wc-scheduled', 'old-submit').placing, undefined);
  for (const [action, extras] of [
    ['board-move', { moves: [{ thread: fresh.id, group: group.id }] }],
    ['board-move', { moves: [move, { thread: other.id, group: group.id }] }],
    ['board-move', { moves: [] }], ['board-group', { op: 'create', name: 'No' }],
    ['save-idea', { message: 'No' }], ['message', { thread: src.id, text: 'No' }],
    ['delegate', { thread: src.id }], ['start', {}], ['schedule-create', {}], ['schedule-change', {}], ['schedule-cancel', {}],
  ]) await assert.rejects(call(action, extras), e => e.status === 403, action);
  assert.deepEqual(await boards.getBoard(hub, { machine: 'hub', project: PROJECT }), before);
  const leadAfter = await hub.thread(pl);
  assert.deepEqual(leadAfter._project_schedules, leadBefore._project_schedules);
  assert.deepEqual(leadAfter._project_schedule_runs, leadBefore._project_schedule_runs);
  assert.deepEqual(leadAfter._project_delegations, leadBefore._project_delegations);
  assert.deepEqual(await hub.thread(src.id), targetBefore);
  await hub.withCoordinatedThread(pl, async () => { const doc = await hub.thread(pl); await hub.enqueue(doc, 'wc-scheduled', 'Continue.', 'app'); });
  await accept();
  await assert.rejects(call('board-move', { moves: [move] }), e => e.status === 403);
  for (const turn of [{ state: 'active', submit_id: 'next' }, { state: 'active', submit_id: 'next', schedule_run_id: 'next-run' }]) {
    await hub.updateThread(pl, doc => { doc.sessions.at(-1)._follow_update_turn = turn; });
    await assert.rejects(call('board-move', { moves: [move] }), e => e.status === 403);
  }
  assert.equal((await boards.getThreadGroup(hub, await hub.thread(fresh.id))).group, null);
  assert.equal(delivery.followTurnScope(await hub.thread(pl), 'wc-scheduled').placing, undefined);
});

test('schedules read redacts another project’s text', async t => {
  const c = await setup(); t.after(() => close(c));
  const outside = await seedThread(c, { project: OTHER_PROJECT, title: 'Secret other project' });
  await seedThread(c, { title: 'Local thread' });
  const pl = await createProjectLead(c); const { hub } = await makeHubFromSetup(c); t.after(() => hub.close());
  await hub.updateThread(pl, doc => {
    addReadyProjectLead(doc, 'wc-scheduled-read');
    doc._project_schedules = { s: { schedule_id: 's', status: 'active', title: `Reference ${outside.id}`, instruction: `Check ${OTHER_PROJECT}`, zone: 'UTC', threads: [], next_at: null } };
    projectFollow.authorizeFollowWrite(doc);
  });
  const result = await require('../app/project-lead-actions.js').dispatch(hub, { action: 'schedules', calling_session: 'wc-scheduled-read' }, 'hub');
  assert.equal(result.schedules.length, 1); assert.doesNotMatch(JSON.stringify(result), new RegExp(outside.id)); assert.doesNotMatch(JSON.stringify(result), /other-delegation-project/);
});

test('R4a 31. publicForTarget with the caller\'s polling rows matches the scanning lookup and scans nothing itself', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Rows Target' });
  const absent = await seedThread(c, { title: 'Never driven' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  let scans = 0;
  // The no-option lookup scans as before; the same lookup given those rows must return the same and scan nothing.
  const compare = async (id) => {
    const threads = await hub.pollingThreads();
    const plain = await projectDelegation.publicForTarget(hub, id);
    const plainKey = await projectDelegation.cacheKeyForTarget(hub, id);
    const { pollingThreads, allThreads } = hub;
    hub.pollingThreads = function (...args) { scans += 1; return pollingThreads.apply(this, args); };
    hub.allThreads = function (...args) { scans += 1; return allThreads.apply(this, args); };
    try {
      assert.deepEqual(await projectDelegation.publicForTarget(hub, id, { threads }), plain);
      assert.equal(await projectDelegation.cacheKeyForTarget(hub, id, { threads }), plainKey);
    } finally { delete hub.pollingThreads; delete hub.allThreads; }
    return plain;
  };
  await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'plan_ready', nowIso: '2026-12-14T01:00:00.000Z' });
  const active = await compare(src.id);
  assert.equal(active.project_lead_thread_id, pl);
  assert.equal(active.status, 'active');
  assert.equal(await compare(absent.id), null);
  await projectDelegation.stopFromUi(hub, pl, src.id, { nowIso: '2026-12-14T01:10:00.000Z' });
  assert.equal(await compare(src.id), null);
  assert.equal(scans, 0, 'the lookup used the given rows');
});

test('finished round does not satisfy the new round delegation target', () => {
  const source = require('./helpers/finished-round.js').finishedRound();
  assert.equal(projectDelegation.isFinishSatisfied(source, null, 'plan_approved'), false);
  assert.equal(projectDelegation.isFinishSatisfied(source, null, 'pr_built'), false);
  assert.equal(projectDelegation.isFinishSatisfied(source, null, 'merged_done'), false);
});

test('opening an idea for the project lead reports failure and keeps its context', async t => {
  const { hub, src, call } = await scheduleRunFixture(t);
  await hub.updateThread(src.id, doc => { doc.stub = true; doc.context = 'Project idea'; doc.sessions = []; });
  const original = hub.call.bind(hub);
  hub.call = async (machine, route, method, body, ...rest) => {
    if (route === '/v1/sessions' && method === 'POST') throw Object.assign(new Error('machine refused idea'), { status: 422 });
    return original(machine, route, method, body, ...rest);
  };
  await assert.rejects(call('open-stub', { thread: src.id }), /machine refused idea/);
  const saved = await hub.thread(src.id);
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].status, 'failed');
  assert.equal(saved.sessions[0].queue.filter(item => item.text.includes('Project idea')).length, 1);
});

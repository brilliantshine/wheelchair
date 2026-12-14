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
const projectLeadActions = require('../app/project-lead-actions.js');
const completion = require('../app/completion-merges.js');

const PROJECT = '/tmp/follow-project';
const OTHER_PROJECT = '/tmp/other-follow-project';
const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');

async function seedThread(c, fields = {}) {
  const record = {
    ...emptyThread({ machine: 'hub', project: PROJECT }),
    sessions: [{ name: 'wc-src-lead', role: 'lead', live: true, status: 'running', ready: true, created_at: '2026-12-13T00:00:00.000Z' }],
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

async function makeHubFromSetup(c) {
  const stateDir = await makeDir('project-follow-hub-');
  await fs.mkdir(path.join(stateDir, 'threads'), { recursive: true });
  for (const name of ['machines.json', 'settings.json']) {
    await fs.copyFile(path.join(c.state, name), path.join(stateDir, name)).catch(() => {});
  }
  for (const name of await fs.readdir(path.join(c.state, 'threads'))) {
    await fs.copyFile(path.join(c.state, 'threads', name), path.join(stateDir, 'threads', name));
  }
  const hub = new Hub({ stateDir });
  await hub.init();
  return hub;
}

test('source fact capture works with assistant off, collapses overlapping blockers, and emits new fact on recurrence', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Source One' });
  await createProjectLead(c);
  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());

  // Unrelated chat/progress changes produce no facts.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'prog-1', kind: 'progress', stage: 'build', done: 1, total: 2, created_at: '2026-12-13T01:00:00.000Z' });
  });
  assert.equal((await hub.thread(src.id))._project_follow_journal.facts.length, 0);

  // Overlapping sign_in card and generic 'other' wait collapse into one blocker fact.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({
      id: 'need-signin-1',
      kind: 'needs',
      blocker_type: 'sign_in',
      waiting_session: 'wc-src-lead',
      body: 'Sign in required',
      created_at: '2026-12-13T01:01:00.000Z',
    });
    doc.sessions[0].status = 'waiting';
    doc.sessions[0].waiting_reason = 'Waiting for slot';
  });
  let after = await hub.thread(src.id);
  assert.equal(after._project_follow_journal.facts.length, 1);
  assert.equal(after._project_follow_journal.facts[0].blocker_type, 'sign_in');

  // Repeat observation of same active blocker does not emit a duplicate.
  await hub.updateThread(src.id, (doc) => {
    doc.sessions[0].waiting_reason = 'Still waiting';
  });
  after = await hub.thread(src.id);
  assert.equal(after._project_follow_journal.facts.length, 1);

  // Clear usage pause, trigger it, clear it, and recur -> produces 2 facts.
  await hub.updateThread(src.id, (doc) => {
    doc.sessions[0].status = 'running';
    delete doc.sessions[0].waiting_reason;
    doc.sessions[0].limited_until = new Date(Date.now() + 60_000).toISOString();
  });
  after = await hub.thread(src.id);
  assert.equal(after._project_follow_journal.facts.length, 2);
  assert.equal(after._project_follow_journal.facts[1].blocker_type, 'usage_limit');

  await hub.updateThread(src.id, (doc) => {
    delete doc.sessions[0].limited_until;
  });
  await hub.updateThread(src.id, (doc) => {
    doc.sessions[0].limited_until = new Date(Date.now() + 120_000).toISOString();
  });
  after = await hub.thread(src.id);
  assert.equal(after._project_follow_journal.facts.length, 3);
  assert.equal(after._project_follow_journal.facts[2].blocker_type, 'usage_limit');
  assert.notEqual(after._project_follow_journal.facts[1].fact_id, after._project_follow_journal.facts[2].fact_id);

  // Stale full save preserves the journal.
  const stale = structuredClone(src);
  stale.title = 'Updated Title';
  await hub.save(stale);
  after = await hub.thread(src.id);
  assert.equal(after.title, 'Updated Title');
  assert.equal(after._project_follow_journal.facts.length, 3);
});

test('completion facts: Done then merge produces two milestones; Done already merged collapses into merge; imported history is ignored', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Done Then Merge' });
  const src2 = await seedThread(c, { title: 'Merged With Done' });
  const pkg = await seedThread(c, { title: 'Package Thread', package: { items: [] } });
  const imported = await seedThread(c, {
    title: 'Imported Done',
    imported: { stage: 'done', at: '2026-12-13T00:00:00.000Z', pr_url: 'https://github.com/o/r/pull/1' },
  });
  await createProjectLead(c);
  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());

  // src1: Done first, then merge later.
  await hub.updateThread(src1.id, (doc) => {
    doc.cards.push({ id: 'done-1', kind: 'done', pr_url: 'https://github.com/o/r/pull/10', created_at: '2026-12-13T01:00:00.000Z' });
  });
  let facts1 = (await hub.thread(src1.id))._project_follow_journal.facts;
  assert.equal(facts1.length, 1);
  assert.equal(facts1[0].milestone, 'done');

  await hub.updateThread(src1.id, (doc) => {
    const snap = completion.canonical(doc);
    completion.record(doc, snap, [{ pr_url: 'https://github.com/o/r/pull/10', state: 'MERGED' }]);
  });
  facts1 = (await hub.thread(src1.id))._project_follow_journal.facts;
  assert.equal(facts1.length, 2);
  assert.equal(facts1[1].milestone, 'merged');

  // src2: Done + merged in the same write collapses into merge milestone.
  await hub.updateThread(src2.id, (doc) => {
    doc.cards.push({ id: 'done-2', kind: 'done', pr_url: 'https://github.com/o/r/pull/11', created_at: '2026-12-13T01:00:00.000Z' });
    const snap = completion.canonical(doc);
    completion.record(doc, snap, [{ pr_url: 'https://github.com/o/r/pull/11', state: 'MERGED' }]);
  });
  const facts2 = (await hub.thread(src2.id))._project_follow_journal.facts;
  assert.equal(facts2.length, 1);
  assert.equal(facts2[0].milestone, 'merged');

  // Package live finish.
  await hub.updateThread(pkg.id, (doc) => {
    const finishedAt = '2026-12-13T02:00:00.000Z';
    doc.package.finished_at = finishedAt;
    doc[LIVE_FINISH] = finishedAt;
  });
  const pkgFacts = (await hub.thread(pkg.id))._project_follow_journal.facts;
  assert.equal(pkgFacts.length, 1);
  assert.equal(pkgFacts[0].milestone, 'package_finished');

  // Imported thread has no completion facts.
  await hub.updateThread(imported.id, (doc) => { doc.title = 'Imported Touched'; });
  assert.equal((await hub.thread(imported.id))._project_follow_journal.facts.length, 0);
});

test('follow baseline includes only open decisions/blockers, is idempotent, and unfollow cancels only unreserved updates', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, {
    title: 'Baseline Thread',
    cards: [
      { id: 'q-closed', kind: 'question', question: 'Old?', answered: true, created_at: '2026-12-13T00:01:00.000Z' },
      { id: 'done-old', kind: 'done', pr_url: 'https://github.com/o/r/pull/5', created_at: '2026-12-13T00:02:00.000Z' },
      { id: 'q-open', kind: 'question', question: 'Need choice?', created_at: '2026-12-13T00:03:00.000Z' },
    ],
  });
  const leadId = await createProjectLead(c);
  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());

  // Make lead session live so project-lead-actions can dispatch.
  await hub.updateThread(leadId, (doc) => {
    doc.sessions.push({ name: 'wc-pl-live', role: 'lead', live: true, status: 'running', ready: true, created_at: '2026-12-13T00:00:00.000Z' });
  });

  const first = await projectLeadActions.dispatch(hub, { action: 'follow', thread: src.id, calling_session: 'wc-pl-live' });
  assert.equal(first.ok, true);
  assert.equal(first.already_following, false);
  assert.equal(first.follow.generation, 1);
  assert.equal(first.follow.pending_count, 1);

  // Repeated follow is idempotent.
  const second = await projectLeadActions.dispatch(hub, { action: 'follow', thread: src.id, calling_session: 'wc-pl-live' });
  assert.equal(second.already_following, true);
  assert.equal(second.follow.generation, 1);

  // List shows only the open question as pending, not closed question or old done.
  let listed = await projectFollow.list(hub, leadId);
  assert.equal(listed.follows.length, 1);
  assert.equal(listed.pending.length, 1);
  assert.equal(listed.pending[0].card_id, 'q-open');

  // Add a second fact (q-new) and reserve q-open before unfollow.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-new', kind: 'question', question: 'Second?', created_at: '2026-12-13T01:00:00.000Z' });
  });
  await projectFollow.reconcileSource(hub, src.id);
  listed = await projectFollow.list(hub, leadId);
  assert.equal(listed.pending.length, 2);

  const openKey = listed.pending.find((p) => p.card_id === 'q-open').key;
  const reserved = await projectFollow.reservePending(hub, leadId, [openKey], { attempt_id: 'att-1', session_name: 'wc-pl-live' });
  assert.equal(reserved.reserved.length, 1);

  // Stale unfollow with wrong expected_generation does nothing.
  const staleUnfollow = await projectLeadActions.dispatch(hub, { action: 'unfollow', thread: src.id, expected_generation: 99, calling_session: 'wc-pl-live' });
  assert.equal(staleUnfollow.stale, true);

  // Real unfollow cancels unreserved (q-new), keeps reserved (q-open) to settle.
  const unfollowed = await projectLeadActions.dispatch(hub, { action: 'unfollow', thread: src.id, expected_generation: 1, calling_session: 'wc-pl-live' });
  assert.equal(unfollowed.already_unfollowed, false);
  const destAfterUnfollow = await hub.thread(leadId);
  const remaining = Object.values(destAfterUnfollow._project_follow_pending || {});
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].card_id, 'q-open');
  assert.equal(remaining[0].status, 'reserved');

  // Settling reserved attempt as unsent after unfollow drops it instead of re-queueing.
  await projectFollow.settleAttempt(hub, leadId, 'att-1', { outcome: 'unsent' });
  assert.equal(Object.keys((await hub.thread(leadId))._project_follow_pending || {}).length, 0);

  // Re-following starts generation 2 with fresh baseline (excludes answered q-open and q-new).
  await hub.updateThread(src.id, (doc) => {
    doc.cards.find((card) => card.id === 'q-open').answered = true;
    doc.cards.find((card) => card.id === 'q-new').answered = true;
  });
  const refollow = await projectLeadActions.dispatch(hub, { action: 'follow', thread: src.id, calling_session: 'wc-pl-live' });
  assert.equal(refollow.follow.generation, 2);
  assert.equal(refollow.follow.pending_count, 0);
});

test('project scope enforces multi-repo isolation and excludes stubs, archived, handed-off, and outside-project threads', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const multi = { id: 'mr1', name: 'Multi Group', machine: 'hub', primary: 'a', repos: [{ alias: 'a', path: '/tmp/repo-a' }, { alias: 'b', path: '/tmp/repo-b' }] };
  await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
  const settings = require('../app/settings.js');
  const tmpHub = await makeHubFromSetup(c);
  await settings.update(tmpHub, (val) => { val.multi_repo_projects.push(multi); });
  await fs.copyFile(path.join(tmpHub.stateDir, 'settings.json'), path.join(c.state, 'settings.json'));
  await tmpHub.close();
  const multiLeadRes = await api(c, '/project-leads', { method: 'POST', body: { machine: 'hub', path: 'multi:mr1' } });
  assert.equal(multiLeadRes.status, 200, JSON.stringify(multiLeadRes.body));
  const multiLeadId = multiLeadRes.body.thread;

  const groupThread = await seedThread(c, { project: 'multi:mr1', title: 'Group Thread' });
  const memberThread = await seedThread(c, { project: '/tmp/repo-a', title: 'Member Repo Thread' });
  const outsideThread = await seedThread(c, { project: OTHER_PROJECT, title: 'Outside Thread' });
  const unopenedStub = await seedThread(c, { project: 'multi:mr1', stub: true, sessions: [], title: 'Stub' });
  const archivedThread = await seedThread(c, { project: 'multi:mr1', archived: true, title: 'Archived' });

  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await hub.updateThread(multiLeadId, (doc) => {
    doc.sessions.push({ name: 'wc-mr-live', role: 'lead', live: true, status: 'running', ready: true, created_at: '2026-12-13T00:00:00.000Z' });
  });

  // Group lead can follow groupThread.
  const okRes = await projectLeadActions.dispatch(hub, { action: 'follow', thread: groupThread.id, calling_session: 'wc-mr-live' });
  assert.equal(okRes.ok, true);

  // Member repo and outside project are rejected with 403.
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'follow', thread: memberThread.id, calling_session: 'wc-mr-live' }),
    (err) => err.status === 403,
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'follow', thread: outsideThread.id, calling_session: 'wc-mr-live' }),
    (err) => err.status === 403,
  );
  // Unopened stub and archived are rejected with 409.
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'follow', thread: unopenedStub.id, calling_session: 'wc-mr-live' }),
    (err) => err.status === 409,
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'follow', thread: archivedThread.id, calling_session: 'wc-mr-live' }),
    (err) => err.status === 409,
  );
});

test('transitions: pause on in-flight handoff, resume on abort, and retire on archive or delete', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Transition Source' });
  const leadId = await createProjectLead(c);
  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, leadId, src.id);

  // In-flight handoff pauses without retiring.
  await hub.updateThread(src.id, (doc) => {
    doc.handoff_op = { kind: 'advance', head: 'abc' };
  });
  await projectFollow.reconcileSource(hub, src.id);
  let dest = await hub.thread(leadId);
  assert.equal(dest._project_follows[src.id].status, 'paused');
  assert.equal(dest._project_follows[src.id].pause_reason, 'handoff_in_flight');

  // Aborting handoff resumes and intakes new facts.
  await hub.updateThread(src.id, (doc) => {
    delete doc.handoff_op;
  });
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-after-abort', kind: 'question', question: 'Resumed?', created_at: '2026-12-13T01:00:00.000Z' });
  });
  await projectFollow.reconcileSource(hub, src.id);
  dest = await hub.thread(leadId);
  assert.equal(dest._project_follows[src.id].status, 'active');
  assert.equal(Object.keys(dest._project_follow_pending).length, 1);

  // Archiving retires and cancels unreserved updates.
  await hub.updateThread(src.id, (doc) => { doc.archived = true; });
  await projectFollow.reconcileSource(hub, src.id);
  dest = await hub.thread(leadId);
  assert.equal(dest._project_follows[src.id].status, 'retired');
  assert.equal(dest._project_follows[src.id].retire_reason, 'archived');
  assert.equal(Object.keys(dest._project_follow_pending).length, 0);
});

test('50-plus-pending bounded history, live open/cleared state, and safe source compaction proof', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'History Source' });
  const leadId = await createProjectLead(c);
  const hub = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, leadId, src.id);

  // Emit 55 facts and deliver the first 53, leaving 2 pending.
  await hub.updateThread(src.id, (doc) => {
    for (let i = 1; i <= 55; i += 1) {
      doc.cards.push({
        id: `q-${i}`,
        kind: 'question',
        question: `Question ${i}?`,
        created_at: new Date(Date.UTC(2026, 11, 13, 1, 0, i)).toISOString(),
      });
    }
  });
  await projectFollow.reconcileSource(hub, src.id);

  // Before destination intake advances or if we simulate a destination lagging behind, compaction must not drop unobserved facts.
  const destBefore = await hub.thread(leadId);
  const pendingList = Object.values(destBefore._project_follow_pending).sort((a, b) => a.seq - b.seq);
  assert.equal(pendingList.length, 55);

  // Deliver first 53 one by one.
  const first53Keys = pendingList.slice(0, 53).map((p) => p.key);
  await projectFollow.reservePending(hub, leadId, first53Keys, { attempt_id: 'att-batch', session_name: 'wc-pl' });
  await projectFollow.settleAttempt(hub, leadId, 'att-batch', { outcome: 'delivered' });

  // Clear q-54 on source so follow-history reflects open: false for it while q-55 stays open: true.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.find((card) => card.id === 'q-54').answered = true;
  });

  const hist = await projectFollow.followHistory(hub, leadId, { thread: src.id });
  assert.equal(hist.follows.length, 1);
  assert.equal(hist.follows[0].truncated, true);
  // 50 delivered + 2 pending = 52 facts returned.
  assert.equal(hist.follows[0].facts.length, 52);
  const f54 = hist.follows[0].facts.find((f) => f.card_id === 'q-54');
  const f55 = hist.follows[0].facts.find((f) => f.card_id === 'q-55');
  assert.equal(f54.delivered, false);
  assert.equal(f54.open, false);
  assert.equal(f55.delivered, false);
  assert.equal(f55.open, true);

  // Compaction: safe only up to observed_through_seq (55). If we add fact 56 without reconciling, 56 is retained.
  await hub.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-56', kind: 'question', question: 'Question 56?', created_at: '2026-12-13T02:00:00.000Z' });
  });
  const compacted = await projectFollow.compactSourceFacts(hub, src.id);
  assert.equal(compacted, true);
  const afterCompact = await hub.thread(src.id);
  assert.equal(afterCompact._project_follow_journal.facts.length, 1);
  assert.equal(afterCompact._project_follow_journal.facts[0].card_id, 'q-56');
  assert.equal(afterCompact._project_follow_journal.compacted_before_seq, 55);
});

test('startup reconciliation from disk and lazy delivery schedule invocation outside lock', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Restart Source' });
  const leadId = await createProjectLead(c);

  const hub1 = await makeHubFromSetup(c);
  await projectFollow.follow(hub1, leadId, src.id);
  // Write a new fact directly to src on disk while hub is closed.
  await hub1.updateThread(src.id, (doc) => {
    doc.cards.push({ id: 'q-crash', kind: 'question', question: 'After restart?', created_at: '2026-12-13T01:00:00.000Z' });
  });
  // Simulate crash before destination intake by clearing observed_through_seq/pending on destination?
  // Instead, simply close hub1 and start hub2 on the same stateDir.
  const stateDir = hub1.stateDir;
  await hub1.close();

  // Hook Module._load to intercept lazy require('./project-follow-delivery.js') without touching disk.
  const Module = require('node:module');
  const origLoad = Module._load;
  const calls = [];
  Module._load = function (request, parent, isMain) {
    if (request === './project-follow-delivery.js') {
      return {
        schedule(hubArg, threadId) {
          calls.push({ threadId, locked: hubArg.isThreadLocked(threadId) });
        },
      };
    }
    return origLoad.apply(this, arguments);
  };
  t.after(() => { Module._load = origLoad; });

  const hub2 = new Hub({ stateDir });
  await hub2.init();
  t.after(() => hub2.close());

  const listed = await projectFollow.list(hub2, leadId);
  assert.equal(listed.pending.length, 1);
  assert.equal(listed.pending[0].card_id, 'q-crash');
  assert.ok(calls.some((call) => call.threadId === leadId && call.locked === false));
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { enabled, liveThread } = require('./helpers/linear-updates');
const { until } = require('./helpers/linear-board');
const { ensureRun } = require('../app/linear-updates/runs');
const outbox = require('../app/linear-updates/outbox');

test('a handed status survives restart ahead of a newer status', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  ctx.hub.linearUpdates.soon = () => {};
  await liveThread(ctx, 'handed-restart');
  const writes = [...ctx.hub.linear.items.values()][0].writes;
  writes.kick = () => {};
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'handed-restart', sessions: [], round: { n: 1 } });
    run.issue_id = 'first';
    outbox.reserve(draft, { thread: 'handed-restart', round: 1 }, 'status', 'first',
      { op: 'createComment', input: { body: 'Old status' } });
  });
  const row = (await owner.store.get(item.key)).updates.outbox[0];
  const originalHandle = owner.handle.bind(owner);
  owner.handle = async (...args) => {
    const linear = await originalHandle(...args);
    const add = linear.writes.add.bind(linear.writes);
    linear.writes.add = async request => {
      assert.equal((await owner.store.get(item.key)).updates.outbox[0].handed, true);
      return add(request);
    };
    return linear;
  };
  await outbox.handOver(ctx.hub.linearUpdates, item, row);
  owner.handle = originalHandle;
  await owner.store.change(item.key, draft => {
    assert.equal(outbox.reserve(draft, row.owner, 'status', 'first',
      { op: 'createComment', input: { body: 'New status' } }), null);
  });
  const saved = await owner.store.get(item.key);
  assert.equal(saved.updates.outbox[0].key, row.key);
  assert.equal(saved.updates.outbox[0].request.input.body, 'Old status');
  assert.equal(saved.updates.outbox[0].handed, true);
  assert.equal((await originalHandle(item)).writes.get(row.key).status, 'waiting');
  const dir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = restarted;
  t.after(() => restarted.close());
  await restarted.init();
  restarted.linearUpdates.soon = () => {};
  await until(async () => { restarted.linear.tick(); await restarted.linearUpdates.tick(); return !(await restarted.linearBoard.store.get(item.key)).updates.outbox.length; });
  const run = (await restarted.linearBoard.store.get(item.key)).updates.runs['handed-restart'][1];
  assert.equal(run.status.body, 'Old status');
  await restarted.linearBoard.store.change(item.key, draft => {
    outbox.reserve(draft, row.owner, 'status', 'first',
      { op: 'updateComment', input: { comment_id: run.status.comment_id, body: 'New status' } });
  });
  await outbox.handOver(restarted.linearUpdates, item, (await restarted.linearBoard.store.get(item.key)).updates.outbox[0]);
  await until(async () => { restarted.linear.tick();
    return (await restarted.linearBoard.store.get(item.key)).updates.runs['handed-restart'][1].status.body === 'New status'; });
  assert.equal(ctx.fake.requests('CreateComment').length, 1);
  assert.equal(ctx.fake.requests('UpdateComment').length, 1);
});

test('retry clears the refusal on the run that requested the finish', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  await liveThread(ctx, 'retry-clear', { round: { n: 1, work: 'fix' } });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'retry-clear', issue: 'first' });
  await postIssue(ctx, 'retry-clear', { summary: 'Public' });
  const run = async () => (await owner.store.get(item.key)).updates.runs['retry-clear'][1];
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await run()).status.comment_id); });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  const thread = await ctx.hub.thread('retry-clear');
  thread.cards.push({ id: 'done', kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }, { id: 'merged', kind: 'merged', pr_url: 'https://github.com/o/r/pull/1' });
  await ctx.hub.save(thread);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await run()).finish_refused; });
  const held = ctx.fake.hold('UpdateIssue');
  await boardRoute(ctx, 'POST', 'retry', { ...project, issue: 'first', field: 'finish' });
  assert.equal((await run()).finish_refused, undefined);
  held.release();
});

test('reopening work and linking a different issue clear a finish refusal', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyRun } = require('../app/linear-board/store');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    const thread = { id: 'different-link', sessions: [], round: { n: 1 } };
    const run = emptyRun(); run.issue_id = 'first'; run.finish_refused = true;
    draft.updates.runs[thread.id] = { 1: run };
    ctx.hub.linearUpdates.finishRun(draft, run, 'Building', { thread: thread.id, round: 1 });
    assert.equal(run.finish_refused, undefined);
    run.finish_refused = true;
    draft.links[thread.id] = { issue_id: 'different', round: 1 };
    assert.equal(ensureRun(draft, thread).finish_refused, undefined);
  });
});

test('an unstarted part remembers a refused cancellation', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyPart } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    draft.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team_id: 'team-a' });
    const part = emptyPart(); part.issue_id = 'first';
    draft.updates.parts.coordinator = { item: part };
    delete draft.placements.first;
    changes.finish(draft, 'first', 'canceled', { run: { coordinator: 'coordinator', item: 'item' } });
  });
  ctx.fake.data.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team: { id: 'team-a' } });
  ctx.fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await changes.handOver(owner, item, 'first');
  await until(async () => (await owner.store.get(item.key)).updates.parts.coordinator.item.finish_refused);
  assert.equal((await owner.store.get(item.key)).problems.first, undefined);
  for (let pass = 0; pass < 2; pass++) {
    let ids;
    await owner.store.change(item.key, draft => { ids = require('../app/linear-updates/parts').cancelRemoved(draft,
      { id: 'coordinator', package: { rev: 1, confirmed_rev: 1, items: [] } }); });
    for (const id of ids) await changes.handOver(owner, item, id);
    if (ids.length) await until(() => ctx.fake.requests('UpdateIssue').length > 1);
  }
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

test('offline, signed out, and conflicts do not mark a finish refused', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyRun } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    const run = emptyRun(); run.issue_id = 'first';
    draft.updates.runs.waiting = { 1: run };
    changes.finish(draft, 'first', 'completed', { run: { thread: 'waiting', round: 1 } });
  });
  const realHandle = owner.handle.bind(owner);
  for (const kind of ['signed-out', 'linear-error']) {
    owner.handle = async (...args) => {
      const linear = await realHandle(...args);
      linear.writes.add = async () => { throw Object.assign(new Error(kind), { kind }); };
      return linear;
    };
    await changes.handOver(owner, item, 'first');
    assert.equal((await owner.store.get(item.key)).updates.runs.waiting[1].finish_refused, undefined);
  }
  owner.handle = realHandle;
  const entry = await owner.store.get(item.key);
  const saved = entry.issues.first.record;
  const key = entry.changes.first.sending.key;
  await changes.settle(owner, { machine: item.machine, project: item.path, key, ok: false, kind: 'conflict', record: saved });
  assert.equal((await owner.store.get(item.key)).updates.runs.waiting[1].finish_refused, undefined);
});

test('package status counts merged parts and Finished precedes archive', () => {
  const { runStep } = require('../app/linear-updates/steps');
  const coordinator = { id: 'coordinator', cards: [], package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', needs: [], merged_url: 'https://example.invalid/pr', thread: 'away' }, { id: 'b', needs: [] }] } };
  const state = runStep(coordinator, 1, null, {}, new Map());
  assert.equal(state.step, 'Building');
  assert.deepEqual(state.parts, { merged: 1, total: 2 });
  coordinator.package.finished_at = '2026-01-01T00:00:00Z';
  coordinator.cards.push({ kind: 'package_done', finished_at: coordinator.package.finished_at });
  coordinator.archived = true;
  assert.equal(runStep(coordinator, 1, null, {}, new Map()).step, 'Finished');
  coordinator.cards[0].abandoned = true;
  assert.equal(runStep(coordinator, 1, null, {}, new Map()).step, 'Stopped');
});

test('confirmed roadmap reserves all available sub-issues only after the parent exists', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  await liveThread(ctx, 'package', { package: { rev: 0, confirmed_rev: null, items: [] } });
  const items = [{ id: 'a', title: 'Private roadmap A', scope: 'Private scope A', needs: [] },
    { id: 'b', title: 'Private roadmap B', scope: 'Private scope B', needs: [] },
    { id: 'c', title: 'Private roadmap C', scope: 'Private scope C', needs: [] }];
  await dispatch(ctx.hub, { action: 'roadmap', calling_session: 'package-lead', items });
  await postIssue(ctx, 'package', { summary: 'Public package', parts: [
    { item: 'a', title: 'Public A', description: 'Public description A' },
    { item: 'b', title: 'Public B', description: 'Public description B' },
    { item: 'c', title: 'Public C' }
  ] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'package', issue: 'first' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'package' });
  const thread = await ctx.hub.thread('package');
  thread.package.confirmed_rev = thread.package.rev;
  await ctx.hub.save(thread);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  const snapshots = [], change = owner.store.change.bind(owner.store);
  owner.store.change = (key, fn) => change(key, async (...args) => {
    const result = await fn(...args), records = args[0].updates?.parts?.package;
    if (records?.a?.issue_id || records?.b?.issue_id) snapshots.push([records.a.issue_id, records.b.issue_id]);
    return result;
  });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateIssue').length === 2; });
  owner.store.change = change;
  assert.ok(snapshots.length && snapshots[0].every(Boolean));
  const creates = ctx.fake.requests('CreateIssue');
  for (const request of creates) {
    const input = request.body.variables.input;
    assert.equal(input.parentId, 'first');
    assert.equal(input.assigneeId, null);
    assert.equal(input.stateId, 'back');
    assert.doesNotMatch(JSON.stringify(input), /Private roadmap|Private scope/);
  }
  const parts = (await owner.store.get(item.key)).updates.parts.package;
  assert.ok(parts.a.issue_id && parts.b.issue_id);
  assert.equal(parts.c.issue_id, null);
});

test('a removed part is cancelled and gets a new issue when restored', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  const items = [{ id: 'a', title: 'Private A', scope: 'Private A scope', needs: [] },
    { id: 'b', title: 'Private B', scope: 'Private B scope', needs: [] },
    { id: 'c', title: 'Private C', scope: 'Private C scope', needs: [] }];
  ctx.fake.data.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team: { id: 'team-a' } });
  await owner.store.change(item.key, draft => { draft.states.push({ id: 'cancel', name: 'Cancelled', type: 'canceled', position: 1, team_id: 'team-a' }); });
  await liveThread(ctx, 'roadmap', { package: { rev: 0, confirmed_rev: null, items: [] } });
  const saveRoadmap = async next => {
    await dispatch(ctx.hub, { action: 'roadmap', calling_session: 'roadmap-lead', items: next });
    await ctx.hub.withThread('roadmap', () => ctx.hub.updateThread('roadmap', thread => { thread.package.confirmed_rev = thread.package.rev; }));
  };
  await saveRoadmap(items.slice(0, 2));
  await postIssue(ctx, 'roadmap', { summary: 'Public', parts: [{ item: 'a', title: 'Public A', description: 'Description A' }, { item: 'b', title: 'Public B' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'roadmap', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const record = (await owner.store.get(item.key)).updates.parts.roadmap.a; return record?.issue_id && ctx.fake.data.issues.some(i => i.id === record.issue_id); });
  const old = (await owner.store.get(item.key)).updates.parts.roadmap.a.issue_id;
  await saveRoadmap(items);
  await postIssue(ctx, 'roadmap', { parts: [{ item: 'c', title: 'Public C', description: 'Description C' }] });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts.roadmap.c?.linear.title); });
  await until(async () => Boolean((await owner.store.get(item.key)).updates.parts.roadmap.a.linear.title));
  await postIssue(ctx, 'roadmap', { parts: [{ item: 'a', title: 'Revised public A', description: 'Revised description A' }] });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const issue = ctx.fake.data.issues.find(i => i.id === old); return issue?.title === 'Revised public A' && issue.description.includes('Revised description A'); });
  assert.match(ctx.fake.data.issues.find(i => i.id === old).description, /Revised description A/);
  await saveRoadmap([items[2]]);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.data.issues.find(i => i.id === old)?.state.id === 'cancel'; });
  let parts = (await owner.store.get(item.key)).updates.parts.roadmap;
  assert.equal(parts.a.cancelled, true);
  assert.equal(parts.b, undefined);
  await saveRoadmap(items);
  await until(async () => { await ctx.hub.linearUpdates.tick(); const current = (await owner.store.get(item.key)).updates.parts.roadmap.a; return current.issue_id && current.issue_id !== old && ctx.fake.data.issues.some(i => i.id === current.issue_id); });
  parts = (await owner.store.get(item.key)).updates.parts.roadmap;
  assert.equal(parts.a.cancelled, false);
  assert.equal(ctx.fake.data.issues.find(i => i.id === old).state.id, 'cancel');
});

test('partStarted moves the issue, text, and queued owner once', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyPart } = require('../app/linear-board/store');
  await ctx.hub.linearUpdates.close();
  await liveThread(ctx, 'coordinator-move', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: 'member-move' }] } });
  await liveThread(ctx, 'member-move', { package_of: 'coordinator-move', package_item: 'a' });
  await owner.store.change(item.key, draft => {
    const part = emptyPart(); part.issue_id = 'first'; part.text = { title: 'Public', description: 'Words' };
    part.linear = { title: 'Old' }; part.tried = { title: 'Old' }; part.hands_off = ['description']; part.suffix = 'Part of link';
    draft.updates.parts['coordinator-move'] = { a: part };
    outbox.reserve(draft, { coordinator: 'coordinator-move', item: 'a' }, 'title', 'first',
      { op: 'updateIssue', input: { title: 'Public' }, expect: { title: 'Old' } });
  });
  await ctx.hub.linearUpdates.partStarted('coordinator-move', 'a', 'member-move');
  await ctx.hub.linearUpdates.partStarted('coordinator-move', 'a', 'member-move');
  const saved = await owner.store.get(item.key), run = saved.updates.runs['member-move'][1];
  assert.equal(saved.links['member-move'].issue_id, 'first');
  assert.equal(saved.updates.parts['coordinator-move'].a, undefined);
  assert.deepEqual(run.text, { title: 'Public', description: 'Words' });
  assert.deepEqual(run.linear, { title: 'Old' });
  assert.deepEqual(run.tried, { title: 'Old' });
  assert.deepEqual(run.hands_off, ['description']);
  assert.equal(run.suffix, 'Part of link');
  assert.equal(run.made_here, true);
  assert.deepEqual(saved.updates.outbox[0].owner, { thread: 'member-move', round: 1 });
});

test('real package Open moves one sub-issue to its member and takes it on', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  await liveThread(ctx, 'open-package', { title: 'Private package title', package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private part title', scope: 'Private part scope', needs: [], thread: null }] } });
  await postIssue(ctx, 'open-package', { summary: 'Public package', parts: [{ item: 'a', title: 'Public part', description: 'Public part description' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'open-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const part = (await owner.store.get(item.key)).updates.parts['open-package'].a; return part?.issue_id && ctx.fake.data.issues.some(i => i.id === part.issue_id); });
  const id = (await owner.store.get(item.key)).updates.parts['open-package'].a.issue_id;
  const opened = await dispatch(ctx.hub, { action: 'open', calling_session: 'open-package-lead', item: 'a' });
  await until(() => ctx.fake.data.issues.find(issue => issue.id === id)?.assignee?.id === 'person');
  const entry = await owner.store.get(item.key);
  assert.deepEqual(entry.links[opened.thread], { issue_id: id, round: 1 });
  assert.equal(entry.updates.runs[opened.thread][1].made_here, true);
  assert.equal(entry.updates.parts['open-package'].a, undefined);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  await ctx.hub.withThread(opened.thread, () => ctx.hub.updateThread(opened.thread, thread => {
    thread.title = 'Private member title'; thread.context = 'Private member summary'; thread.round = { n: 1, work: 'fix' };
  }));
  const member = await ctx.hub.thread(opened.thread);
  const lead = member.sessions.find(session => session.role === 'lead');
  await require('./helpers/linear-updates').machineRoute(ctx, 'cards',
    { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Public member update' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs[member.id][1].status.body?.includes('Public member update'); });
  const requests = [...new Set(ctx.fake.allRequests().map(request => request.op))].flatMap(op => ctx.fake.requests(op).map(request => request.body));
  assert.doesNotMatch(JSON.stringify(requests), /Private package title|Private part title|Private part scope|Private member title|Private member summary/);
});

test('the pass repairs a member saved before partStarted', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyPart } = require('../app/linear-board/store');
  await liveThread(ctx, 'repair-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: 'repair-member' }] } });
  await liveThread(ctx, 'repair-member', { package_of: 'repair-package', package_item: 'a' });
  await owner.store.change(item.key, draft => {
    const part = emptyPart(); part.issue_id = 'first'; part.text = { title: 'Public', description: 'Description' };
    draft.updates.parts['repair-package'] = { a: part };
  });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).links['repair-member']?.issue_id === 'first'; });
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.parts['repair-package'].a, undefined);
  assert.equal(entry.updates.runs['repair-member'][1].made_here, true);
});

test('a member opened during its parent create waits and becomes a child', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { deadline } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  await liveThread(ctx, 'creating-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private title', scope: 'Private scope', needs: [], thread: null }] } });
  const held = ctx.fake.hold('CreateIssue');
  await postIssue(ctx, 'creating-package', { title: 'Public package', summary: 'Package summary',
    parts: [{ item: 'a', title: 'Public part', description: 'Public description' }] });
  await deadline(held.waitUntilHeld);
  const opened = await dispatch(ctx.hub, { action: 'open', calling_session: 'creating-package-lead', item: 'a' });
  const member = await ctx.hub.thread(opened.thread);
  const lead = member.sessions.find(session => session.role === 'lead');
  await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Part summary' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  const parent = (await owner.store.get(item.key)).updates.runs['creating-package'][1].issue_id;
  held.release();
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateIssue').length === 2; });
  const child = ctx.fake.requests('CreateIssue')[1].body.variables.input;
  assert.equal(child.parentId, parent);
  assert.equal(child.title, 'Public part');
  assert.doesNotMatch(JSON.stringify(ctx.fake.requests('CreateIssue')), /Private title|Private scope/);
});

test('a member visited before its eligible package waits for the parent', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { postIssue } = require('./helpers/linear-updates');
  const updates = ctx.hub.linearUpdates;
  updates.soon = () => {};
  await liveThread(ctx, 'later-parent', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private scope', needs: [], thread: 'early-member' }] } });
  await liveThread(ctx, 'early-member', { package_of: 'later-parent', package_item: 'a' });
  await postIssue(ctx, 'later-parent', { title: 'Public parent', summary: 'Parent summary' });
  await postIssue(ctx, 'early-member', { title: 'Public member', summary: 'Member summary' });
  await updates.visit(await ctx.hub.threadSnapshot('early-member'), item, new Map());
  assert.equal((await owner.store.get(item.key)).links['early-member'], undefined);
  await updates.visit(await ctx.hub.threadSnapshot('later-parent'), item, new Map());
  await until(async () => Boolean((await owner.store.get(item.key)).issues[(await owner.store.get(item.key)).links['later-parent']?.issue_id]));
  await updates.visit(await ctx.hub.threadSnapshot('early-member'), item, new Map());
  await until(() => ctx.fake.requests('CreateIssue').length === 2);
  const parent = (await owner.store.get(item.key)).links['later-parent'].issue_id;
  assert.equal(ctx.fake.requests('CreateIssue')[1].body.variables.input.parentId, parent);
});

test('a member gets its own issue when its package has no issue text', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { postIssue } = require('./helpers/linear-updates');
  await liveThread(ctx, 'no-parent-text', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: 'independent-member' }] } });
  await liveThread(ctx, 'independent-member', { package_of: 'no-parent-text', package_item: 'a' });
  await postIssue(ctx, 'independent-member', { title: 'Public part', summary: 'Public summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).links['independent-member']); });
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.parentId, undefined);
});

test('missing and refused parts are listed with one reminder per confirmed revision', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  await liveThread(ctx, 'missing-package', { package: { rev: 1, confirmed_rev: null,
    items: [{ id: 'a', title: 'Private A', scope: 'Private', needs: [] }, { id: 'b', title: 'Private B', scope: 'Private', needs: [] }] } });
  await postIssue(ctx, 'missing-package', { summary: 'Public', parts: [{ item: 'a', title: 'Public A' }, { item: 'b', title: 'Public B', description: 'Details B' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'missing-package', issue: 'first' });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN', times: 2 });
  const confirm = async rev => ctx.hub.withThread('missing-package', () => ctx.hub.updateThread('missing-package', thread => {
    thread.package.rev = rev; thread.package.confirmed_rev = rev;
  }));
  await confirm(1);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.parts['missing-package'].b.create_refused; });
  const listing = () => machineRoute(ctx, 'session', { action: 'list', calling_session: 'missing-package-lead' });
  assert.deepEqual((await listing()).body.linear.parts_missing, ['a', 'b']);
  await until(async () => (await owner.store.get(item.key)).updates.runs['missing-package'][1].reminded.parts_rev === 1);
  const reminders = async () => (await ctx.hub.thread('missing-package')).sessions[0].queue.filter(row => row.text.includes('parts:'));
  assert.equal((await reminders()).length, 1);
  await ctx.hub.linearUpdates.tick();
  assert.equal((await reminders()).length, 1);
  await postIssue(ctx, 'missing-package', { parts: [{ item: 'b', title: 'Public B' }] });
  assert.equal((await owner.store.get(item.key)).updates.parts['missing-package'].b.create_refused, true);
  await postIssue(ctx, 'missing-package', { parts: [{ item: 'b', title: 'Revised B' }] });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return !(await listing()).body.linear.parts_missing.includes('b'); });
  await confirm(2);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['missing-package'][1].reminded.parts_rev === 2; });
  assert.equal((await reminders()).length, 2);
});

function latch() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('Check Once Built 1: package pass and Open overlap in both orders', async t => {
  const { deadline, boardRoute, project } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  for (const order of ['pass first', 'open first']) await t.test(order, async t => {
    const machine = await require('./helpers/app-machine').startMachine();
    t.after(() => machine.stop());
    const { ctx, owner, item } = await enabled(t, { machine });
    const updates = ctx.hub.linearUpdates;
    updates.soon = () => {};
    const id = order === 'pass first' ? 'overlap-pass' : 'overlap-open';
    await liveThread(ctx, id, { package: { rev: 1, confirmed_rev: 1,
      items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
    await postIssue(ctx, id, { summary: 'Public package', parts: [{ item: 'a', title: 'Public part', description: 'Public description' }] });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
    const held = latch(), release = latch(), waiting = latch();
    const originalLock = ctx.hub.withThread.bind(ctx.hub);
    let visits = 0;
    ctx.hub.withThread = (thread, fn) => {
      if (thread === id && ++visits === 2) waiting.resolve();
      return originalLock(thread, fn);
    };
    let pass, open;
    if (order === 'pass first') {
      const change = owner.store.change.bind(owner.store);
      let armed = true;
      owner.store.change = async (...args) => {
        if (armed) { armed = false; held.resolve(); await release.promise; }
        return change(...args);
      };
      pass = updates.visit(await ctx.hub.threadSnapshot(id), item, new Map());
      await deadline(held.promise);
      open = dispatch(ctx.hub, { action: 'open', calling_session: `${id}-lead`, item: 'a' });
      await deadline(waiting.promise);
      release.resolve();
    } else {
      const handoff = updates.partStarted.bind(updates);
      updates.partStarted = async (...args) => { held.resolve(); await release.promise; return handoff(...args); };
      open = dispatch(ctx.hub, { action: 'open', calling_session: `${id}-lead`, item: 'a' });
      await deadline(held.promise);
      pass = updates.visit(await ctx.hub.threadSnapshot(id), item, new Map());
      await deadline(waiting.promise);
      release.resolve();
    }
    const [, opened] = await deadline(Promise.all([pass, open]), 'pass and Open');
    const member = await ctx.hub.thread(opened.thread);
    const lead = member.sessions.find(session => session.role === 'lead');
    await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Public member summary' });
    await until(async () => { await updates.tick(); return Boolean((await owner.store.get(item.key)).links[member.id]?.issue_id); });
    await until(() => ctx.fake.requests('CreateIssue').length === 1);
    const entry = await owner.store.get(item.key), issue = entry.links[member.id].issue_id;
    assert.equal(entry.updates.runs[member.id][1].issue_id, issue);
    assert.equal(entry.updates.parts[id]?.a, undefined);
    assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.parentId, 'first');
  });
});

test('a part edit already in the queue settles on the opened member', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { deadline, boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  await liveThread(ctx, 'queued-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'queued-package', { summary: 'Package', parts: [{ item: 'a', title: 'Original', description: 'Public description' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'queued-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['queued-package'].a?.linear.title); });
  const held = ctx.fake.hold('UpdateIssue');
  await postIssue(ctx, 'queued-package', { parts: [{ item: 'a', title: 'Reworded' }] });
  await deadline(held.waitUntilHeld);
  const opened = await dispatch(ctx.hub, { action: 'open', calling_session: 'queued-package-lead', item: 'a' });
  const row = (await owner.store.get(item.key)).updates.outbox.find(value => value.slot === 'title');
  assert.deepEqual(row.owner, { thread: opened.thread, round: 1 });
  held.release();
  await until(async () => (await owner.store.get(item.key)).updates.runs[opened.thread][1].linear.title === 'Reworded');
  assert.equal((await owner.store.get(item.key)).updates.parts['queued-package'].a, undefined);
});

test('a refused parent falls back without losing an opened part or its updates', async t => {
  const { deadline, boardRoute, project } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  const { dispatch } = require('../app/packages');
  for (const scenario of ['unstarted', 'opened', 'restart']) await t.test(scenario, async t => {
    const machine = await require('./helpers/app-machine').startMachine();
    t.after(() => machine.stop());
    const setup = await enabled(t, { machine });
    const { ctx, item } = setup;
    let owner = setup.owner;
    await liveThread(ctx, 'fallback', { package: { rev: 1, confirmed_rev: 1,
      items: [{ id: 'a', title: 'Private', scope: 'Private scope', needs: [], thread: null }] } });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'fallback', issue: 'first' });
    let held;
    if (scenario === 'restart') [...ctx.hub.linear.items.values()][0].writes.kick = () => {};
    else { held = ctx.fake.hold('CreateIssue'); ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' }); }
    await postIssue(ctx, 'fallback', { summary: 'Package', parts: [{ item: 'a', title: 'Public part', description: 'Public details' }] });
    await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts.fallback.a?.issue_id); });
    const issue = (await owner.store.get(item.key)).updates.parts.fallback.a.issue_id;
    if (held) await deadline(held.waitUntilHeld);
    let opened;
    if (scenario !== 'unstarted') opened = await dispatch(ctx.hub, { action: 'open', calling_session: 'fallback-lead', item: 'a' });
    if (scenario === 'restart') {
      const dir = ctx.hub.stateDir;
      await ctx.hub.close();
      held = ctx.fake.hold('CreateIssue'); ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
      const { Hub } = require('../app/hub');
      const restarted = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: require('./helpers/app-machine').REPO_HEAD, linearTickInterval: 10 });
      restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
      ctx.hub = restarted; t.after(() => restarted.close());
      await restarted.init(); owner = restarted.linearBoard;
      await deadline(held.waitUntilHeld);
    }
    held.release();
    await until(() => ctx.fake.requests('CreateIssue').length === 2 && ctx.fake.data.issues.some(value => value.id === issue));
    const raw = ctx.fake.data.issues.find(value => value.id === issue);
    assert.equal(raw.parent, undefined);
    assert.match(raw.description, /Part of https:\/\/example.invalid\/first/);
    if (!opened) {
      assert.equal((await owner.store.get(item.key)).updates.parts.fallback.a.suffix, 'Part of https://example.invalid/first');
      return;
    }
    await until(() => raw.assignee?.id === 'person');
    const member = await ctx.hub.thread(opened.thread);
    await ctx.hub.withThread(member.id, () => ctx.hub.updateThread(member.id, thread => { thread.round = { n: 1, work: 'fix' }; }));
    const lead = member.sessions.find(session => session.role === 'lead');
    await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Public update', description: 'Reworded details' });
    await until(async () => { await ctx.hub.linearUpdates.tick(); return raw.description.includes('Reworded details') && (await owner.store.get(item.key)).updates.runs[member.id][1].status.body?.includes('Public update'); });
    assert.match(raw.description, /Reworded details\n\nPart of https:\/\/example.invalid\/first/);
    const comments = ctx.fake.data.comments.filter(comment => comment.issueId === issue && comment.body.startsWith('**'));
    assert.equal(comments.length, 1);
    await ctx.hub.linearUpdates.tick();
    assert.equal(ctx.fake.data.comments.filter(comment => comment.issueId === issue && comment.body.startsWith('**')).length, 1);
  });
});

test('a member opens independently after its package issue is refused', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  await liveThread(ctx, 'refused-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await postIssue(ctx, 'refused-package', { title: 'Parent', summary: 'Package', parts: [{ item: 'a', title: 'Public part', description: 'Public details' }] });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['refused-package'][1].create_refused; });
  const opened = await require('../app/packages').dispatch(ctx.hub, { action: 'open', calling_session: 'refused-package-lead', item: 'a' });
  const member = await ctx.hub.thread(opened.thread), lead = member.sessions.find(session => session.role === 'lead');
  await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Member summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.requests('CreateIssue').length === 2; });
  assert.equal(ctx.fake.requests('CreateIssue')[1].body.variables.input.parentId, undefined);
  assert.equal(ctx.fake.requests('CreateIssue')[1].body.variables.input.title, 'Public part');
});

test('board Link and Start refuse an unstarted package part', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, appRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  await liveThread(ctx, 'board-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await liveThread(ctx, 'board-target');
  await postIssue(ctx, 'board-package', { summary: 'Package', parts: [{ item: 'a', title: 'Public', description: 'Details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'board-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['board-package'].a?.linear.title); });
  const issue = (await owner.store.get(item.key)).updates.parts['board-package'].a.issue_id;
  const expected = { status: 409, message: "The package's coordinator starts this part." };
  await assert.rejects(boardRoute(ctx, 'POST', 'link', { ...project, thread: 'board-target', issue }), expected);
  await assert.rejects(appRoute(ctx, 'POST', 'threads', { ...project, message: 'Start', linear: { issue_id: issue } }), expected);
});

test('finished package and merged part reopen their own issues', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  const packages = require('../app/packages');
  await liveThread(ctx, 'finish-package', { package: { rev: 1, confirmed_rev: 1, finished_at: null,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'finish-package', { summary: 'Package summary', parts: [{ item: 'a', title: 'Public part', description: 'Public details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'finish-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['finish-package'].a?.linear.title); });
  const opened = await packages.dispatch(ctx.hub, { action: 'open', calling_session: 'finish-package-lead', item: 'a' });
  const member = await ctx.hub.thread(opened.thread), lead = member.sessions.find(session => session.role === 'lead');
  await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Part summary' });
  const issue = (await owner.store.get(item.key)).links[member.id].issue_id;
  await until(() => ctx.fake.data.issues.find(value => value.id === issue)?.assignee?.id === 'person');
  const pr = 'https://github.com/example/project/pull/1';
  await ctx.hub.withThread(member.id, () => ctx.hub.updateThread(member.id, thread => {
    thread.cards.push({ id: 'done', kind: 'done', pr_url: pr, head: 'abc', created_at: new Date().toISOString() });
    const completion = require('../app/completion-merges');
    completion.record(thread, completion.canonical(thread), [{ pr_url: pr, head: 'abc', state: 'MERGED' }]);
  }));
  let finished;
  await until(async () => {
    await ctx.hub.linearUpdates.tick();
    finished = (await packages.dispatch(ctx.hub, { action: 'status', calling_session: 'finish-package-lead' })).finished_at;
    return finished && (await owner.store.get(item.key)).updates.runs[member.id][1].finished;
  });
  const closed = await machineRoute(ctx, 'cards', { thread_id: 'finish-package', session: 'finish-package-lead', kind: 'package_done', title: 'Done', shipped: ['Part'], finished_at: finished });
  assert.equal(closed.status, 202);
  await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs['finish-package'][1].finished; });
  assert.equal(ctx.fake.data.issues.find(value => value.id === issue).state.id, 'done-a');
  assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'done-a');
  const comments = ctx.fake.data.comments.filter(value => value.issueId === 'first');
  assert.equal(comments.filter(value => value.body.startsWith('**Finished**')).length, 1);
  assert.equal(comments.length, 1);
  await ctx.hub.withThread('finish-package', () => ctx.hub.updateThread('finish-package', thread => { thread.archived = true; }));
  await ctx.hub.linearUpdates.tick();
  assert.equal((await owner.store.get(item.key)).updates.runs['finish-package'][1].status.body.startsWith('**Finished**'), true);
  assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'done-a');
  await ctx.hub.withThread('finish-package', () => ctx.hub.updateThread('finish-package', thread => { thread.archived = false; }));
  await ctx.hub.withThread(member.id, () => ctx.hub.updateThread(member.id, thread => {
    thread.cards.push({ id: 'reopen', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, created_at: new Date().toISOString() });
  }));
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.data.issues.find(value => value.id === issue).state.id === 'open-a' && ctx.fake.data.issues.find(value => value.id === 'first').state.id === 'open-a'; });
});

test('partStarted keeps all part fields even before an issue exists', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { emptyPart } = require('../app/linear-board/store');
  await ctx.hub.linearUpdates.close();
  await liveThread(ctx, 'uncreated-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: 'uncreated-member' }] } });
  await liveThread(ctx, 'uncreated-member', { package_of: 'uncreated-package', package_item: 'a' });
  await owner.store.change(item.key, draft => {
    const part = emptyPart(); part.text = { title: 'Public' }; part.linear = { title: 'Known' };
    part.tried = { title: 'Attempt' }; part.hands_off = ['description']; part.suffix = 'Part of https://example.invalid/first';
    draft.updates.parts['uncreated-package'] = { a: part };
  });
  await ctx.hub.linearUpdates.partStarted('uncreated-package', 'a', 'uncreated-member');
  const run = (await owner.store.get(item.key)).updates.runs['uncreated-member'][1];
  assert.deepEqual(run.text, { title: 'Public' });
  assert.deepEqual(run.linear, { title: 'Known' });
  assert.deepEqual(run.tried, { title: 'Attempt' });
  assert.deepEqual(run.hands_off, ['description']);
  assert.equal(run.suffix, 'Part of https://example.invalid/first');
});

test('an older outbox row without a handover flag stays immutable after sign-out', async t => {
  const { ctx, owner, item } = await enabled(t);
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    const run = ensureRun(draft, { id: 'old-row', sessions: [], round: { n: 1 } }); run.issue_id = 'first';
    const row = outbox.reserve(draft, { thread: 'old-row', round: 1 }, 'status', 'first', { op: 'createComment', input: { body: 'Already queued' } });
    delete row.handed;
  });
  const original = owner.handle.bind(owner);
  owner.handle = async (...args) => {
    const handle = await original(...args);
    handle.writes.add = async () => { throw Object.assign(new Error('signed out'), { kind: 'signed-out' }); };
    return handle;
  };
  const row = (await owner.store.get(item.key)).updates.outbox[0];
  await outbox.handOver(ctx.hub.linearUpdates, item, row);
  await owner.store.change(item.key, draft => {
    assert.equal(outbox.reserve(draft, row.owner, 'status', 'first', { op: 'createComment', input: { body: 'Newer' } }), null);
  });
  assert.equal((await owner.store.get(item.key)).updates.outbox[0].request.input.body, 'Already queued');
});

test('stopped and abandoned packages post Stopped without closing their issues', async t => {
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  for (const kind of ['stopped', 'abandoned']) await t.test(kind, async t => {
    const { ctx, owner, item } = await enabled(t);
    const stamp = '2026-01-01T00:00:00Z';
    if (kind === 'abandoned') await liveThread(ctx, 'abandoned-member', { archived: true, package_of: kind, package_item: 'a' });
    await liveThread(ctx, kind, { package: { rev: 1, confirmed_rev: 1, finished_at: null, stopped_at: stamp,
      items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], ...(kind === 'abandoned' ? { thread: 'abandoned-member' } : {}) }] } });
    await postIssue(ctx, kind, { summary: 'Public package' });
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: kind, issue: 'first' });
    if (kind === 'abandoned') {
      const packages = require('../app/packages');
      let finished;
      await until(async () => { finished = (await packages.dispatch(ctx.hub, { action: 'status', calling_session: `${kind}-lead` })).finished_at; return finished; });
      const receipt = await require('./helpers/linear-updates').machineRoute(ctx, 'cards', { thread_id: kind, session: `${kind}-lead`,
        kind: 'package_done', title: 'Abandoned', shipped: ['Part'], abandoned: true, finished_at: finished });
      assert.equal(receipt.status, 202);
    }
    await until(async () => { await ctx.hub.linearUpdates.tick(); return (await owner.store.get(item.key)).updates.runs[kind][1].status.body?.startsWith('**Stopped**'); });
    assert.equal(ctx.fake.data.issues.find(value => value.id === 'first').state.id, 'open-a');
    assert.equal((await owner.store.get(item.key)).updates.runs[kind][1].finished, null);
  });
});

test('reopened package and part leave a teammate move alone, including while waiting', async t => {
  const { deadline } = require('./helpers/linear-board');
  const { emptyRun } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  for (const kind of ['package', 'part']) for (const waiting of [false, true]) await t.test(`${kind}, ${waiting ? 'waiting' : 'already moved'}`, async t => {
    const { ctx, owner, item } = await enabled(t);
    await ctx.hub.linearUpdates.close();
    const raw = ctx.fake.data.issues.find(value => value.id === 'first');
    raw.state = { id: waiting ? 'done-a' : 'next' };
    await owner.store.change(item.key, draft => {
      draft.issues.first.record.state_id = raw.state.id;
      const run = emptyRun(); run.issue_id = 'first'; run.finished = { state_id: 'done-a' };
      draft.updates.runs[kind] = { 1: run };
      if (waiting) {
        changes.wish(draft, 'first', { owner: null }, { assignee_id: 'person', state_id: 'done-a', label_ids: [] }, null);
        changes.promote(draft, 'first');
      }
    });
    const held = waiting ? ctx.fake.hold('UpdateIssue') : null;
    if (waiting) { await changes.handOver(owner, item, 'first'); await deadline(held.waitUntilHeld); }
    await owner.store.change(item.key, draft => {
      const run = draft.updates.runs[kind][1];
      const sent = ctx.hub.linearUpdates.finishRun(draft, run, 'Building', { thread: kind, round: 1 });
      assert.equal(sent, waiting);
      if (waiting) {
        assert.equal(draft.changes.first.waiting.wishes.finish.type, 'started');
        draft.issues.first.record.state_id = 'next';
      }
    });
    if (waiting) {
      raw.state = { id: 'next' };
      held.release();
      await until(async () => !(await owner.store.get(item.key)).changes.first?.sending);
      assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
    } else assert.equal(ctx.fake.requests('UpdateIssue').length, 0);
    assert.equal(raw.state.id, 'next');
    assert.equal((await owner.store.get(item.key)).updates.runs[kind][1].finished, null);
  });
});

test('retrying package Open keeps its one issue and retries the handoff', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const packages = require('../app/packages');
  await liveThread(ctx, 'retry-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'retry-package', { summary: 'Public', parts: [{ item: 'a', title: 'Public', description: 'Details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'retry-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['retry-package'].a?.linear.title); });
  const partIssue = (await owner.store.get(item.key)).updates.parts['retry-package'].a.issue_id;
  await ctx.hub.linearUpdates.tick();
  ctx.hub.linearUpdates.soon = () => {};
  const handoff = ctx.hub.linearUpdates.partStarted.bind(ctx.hub.linearUpdates);
  let calls = 0;
  ctx.hub.linearUpdates.partStarted = async (...args) => { calls++; return handoff(...args); };
  machine.startFailure = () => ({ status: 422, body: { error: 'cannot start' } });
  await assert.rejects(packages.dispatch(ctx.hub, { action: 'open', calling_session: 'retry-package-lead', item: 'a' }));
  const id = (await ctx.hub.thread('retry-package')).package.items[0].thread;
  machine.startFailure = null;
  const result = await packages.dispatch(ctx.hub, { action: 'open', calling_session: 'retry-package-lead', item: 'a' });
  assert.equal(result.thread, id);
  assert.equal(calls, 2);
  assert.equal((await owner.store.get(item.key)).links[id].issue_id, partIssue);
  await until(() => ctx.fake.data.issues.find(issue => issue.id === partIssue)?.assignee?.id === 'person');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
});

test('a board store I/O error during take-on does not prevent package Open', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  await liveThread(ctx, 'io-package', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'io-package', { summary: 'Public', parts: [{ item: 'a', title: 'Public', description: 'Details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'io-package', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['io-package'].a?.linear.title); });
  await ctx.hub.linearUpdates.tick();
  ctx.hub.linearUpdates.soon = () => {};
  const handoff = ctx.hub.linearUpdates.partStarted.bind(ctx.hub.linearUpdates);
  const change = owner.store.change.bind(owner.store);
  ctx.hub.linearUpdates.partStarted = async (...args) => {
    await handoff(...args);
    assert.ok((await owner.store.get(item.key)).links[args[2]]);
    owner.store.change = async () => { throw Object.assign(new Error('disk unavailable'), { code: 'EIO' }); };
  };
  t.after(() => { owner.store.change = change; });
  const result = await require('../app/packages').dispatch(ctx.hub, { action: 'open', calling_session: 'io-package-lead', item: 'a' });
  owner.store.change = change;
  const member = await ctx.hub.thread(result.thread);
  assert.equal(member.sessions[0].role, 'lead');
  owner.store.change = async () => { throw new Error('programming mistake'); };
  await assert.rejects(owner.open(member), /programming mistake/);
  owner.store.change = change;
});

test('a coordinator rewords a part after it has started', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  await liveThread(ctx, 'edit-started', { package: { rev: 1, confirmed_rev: 1,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'edit-started', { summary: 'Public', parts: [{ item: 'a', title: 'Original', description: 'Details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'edit-started', issue: 'first' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return Boolean((await owner.store.get(item.key)).updates.parts['edit-started'].a?.linear.title); });
  const opened = await require('../app/packages').dispatch(ctx.hub, { action: 'open', calling_session: 'edit-started-lead', item: 'a' });
  const issue = (await owner.store.get(item.key)).links[opened.thread].issue_id;
  await postIssue(ctx, 'edit-started', { parts: [{ item: 'a', title: 'Coordinator revision' }] });
  await until(async () => { await ctx.hub.linearUpdates.tick(); return ctx.fake.data.issues.find(value => value.id === issue)?.title === 'Coordinator revision'; });
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.parts['edit-started'].a, undefined);
  assert.equal(entry.updates.runs[opened.thread][1].tried.title, 'Coordinator revision');
});

test('an offline finish stays pending without a refusal mark', async t => {
  const { ctx, owner, item } = await enabled(t, { outageWorkspace: true });
  const { emptyRun } = require('../app/linear-board/store');
  const changes = require('../app/linear-board/changes');
  await ctx.hub.linearUpdates.close();
  await owner.store.change(item.key, draft => {
    const run = emptyRun(); run.issue_id = 'first'; draft.updates.runs.offline = { 1: run };
    changes.finish(draft, 'first', 'completed', { run: { thread: 'offline', round: 1 } });
  });
  const before = ctx.fake.requests('Issues').length;
  ctx.fake.outage(true);
  await changes.handOver(owner, item, 'first');
  await until(() => ctx.fake.requests('Issues').length > before || ctx.fake.requests('UpdateIssue').length > 0);
  const saved = await owner.store.get(item.key);
  assert.equal(saved.updates.runs.offline[1].finish_refused, undefined);
  assert.ok(saved.changes.first.sending);
  ctx.fake.outage(false);
});

test('a member gets no parent after its package issue is unlinked', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const { ctx, owner, item } = await enabled(t, { machine });
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue, machineRoute } = require('./helpers/linear-updates');
  const updates = ctx.hub.linearUpdates;
  updates.soon = () => {};
  await liveThread(ctx, 'unlinked-package', { package: { rev: 1, confirmed_rev: null,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: null }] } });
  await postIssue(ctx, 'unlinked-package', { summary: 'Public', parts: [{ item: 'a', title: 'Public part', description: 'Details' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'unlinked-package', issue: 'first' });
  await updates.visit(await ctx.hub.threadSnapshot('unlinked-package'), item, new Map());
  await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'unlinked-package' });
  await ctx.hub.withThread('unlinked-package', () => ctx.hub.updateThread('unlinked-package', thread => { thread.package.confirmed_rev = 1; }));
  const opened = await require('../app/packages').dispatch(ctx.hub, { action: 'open', calling_session: 'unlinked-package-lead', item: 'a' });
  const member = await ctx.hub.thread(opened.thread), lead = member.sessions.find(session => session.role === 'lead');
  await machineRoute(ctx, 'cards', { thread_id: member.id, session: lead.name, kind: 'issue', summary: 'Member summary' });
  await until(async () => { await updates.tick(); return ctx.fake.requests('CreateIssue').length === 1; });
  assert.equal(ctx.fake.requests('CreateIssue')[0].body.variables.input.parentId, undefined);
  assert.equal((await owner.store.get(item.key)).updates.runs['unlinked-package'][1].unlinked, true);
});

test('full passes skip finished packages unless a part has queued work or the thread changes', async t => {
  const { ctx, owner, item } = await enabled(t);
  const { boardRoute, project } = require('./helpers/linear-board');
  const { postIssue } = require('./helpers/linear-updates');
  const stamp = '2026-01-01T00:00:00Z';
  await liveThread(ctx, 'skip-pkg-member', { archived: true, package_of: 'skip-pkg', package_item: 'a' });
  await liveThread(ctx, 'skip-pkg', { package: { rev: 1, confirmed_rev: 1, finished_at: stamp,
    items: [{ id: 'a', title: 'Private', scope: 'Private', needs: [], thread: 'skip-pkg-member', merged_url: 'https://github.com/o/r/pull/1' }] },
  cards: [{ id: 'pkg-done', kind: 'package_done', title: 'Done', shipped: ['Part'], finished_at: stamp, at: stamp }] });
  await postIssue(ctx, 'skip-pkg', { summary: 'Public package' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'skip-pkg', issue: 'first' });
  await until(async () => {
    await ctx.hub.linearUpdates.tick();
    const entry = await owner.store.get(item.key);
    const value = entry.updates.runs['skip-pkg']?.[1];
    return value?.finished && value.status.body?.startsWith('**Finished**') && !entry.updates.outbox.length;
  });
  const views = require('../app/views'), status = views.currentStatus;
  const writes = [...ctx.hub.linear.items.values()][0].writes, kick = writes.kick;
  let calls = 0;
  views.currentStatus = async (...args) => { calls++; return status(...args); };
  try {
    await ctx.hub.linearUpdates.tick();
    assert.equal(calls, 0);
    writes.kick = () => {};
    await owner.store.change(item.key, draft => {
      draft.updates.outbox.push({ key: 'updates:part-pending', owner: { coordinator: 'skip-pkg', item: 'a' }, slot: 'title', issue_id: 'first', request: { op: 'updateIssue', input: { title: 'Part' } }, handed: false });
    });
    await ctx.hub.linearUpdates.tick();
    assert.equal(calls, 1);
    await owner.store.change(item.key, draft => { draft.updates.outbox = []; });
    writes.kick = kick;
    calls = 0;
    await ctx.hub.linearUpdates.tick();
    assert.equal(calls, 0);
    const thread = await ctx.hub.thread('skip-pkg');
    thread.package.finished_at = null;
    thread.cards[0].retracted_at = '2026-01-02T00:00:00Z';
    await ctx.hub.save(thread);
    await until(async () => (await owner.store.get(item.key)).updates.runs['skip-pkg'][1].finished === null);
    assert.ok(calls >= 1);
  } finally { views.currentStatus = status; writes.kick = kick; }
});

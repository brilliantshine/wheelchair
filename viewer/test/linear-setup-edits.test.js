'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const boards = require('../app/boards');
const { setup, idea, key, job, edit, start, signIn, project, boardRoute, until, holdBoardRead } = require('./helpers/linear-setup');

for (const change of ['follow', 'person', 'workspace']) {
  test(`approval and resume check ownership after a ${change} change`, async t => {
    const ctx = await setup(t); await idea(ctx, 'idea'); const saved = await start(ctx);
    const api = ctx.hub.linearSetup, input = { ...project, id: saved.id, rev: saved.rev };
    await edit(ctx, draft => { draft.rows[0].action = 'leave'; });
    if (change === 'follow') {
      const settings = await boardRoute(ctx, 'GET', 'settings');
      await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
    } else {
      await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
      ctx.fake.identity({ id: change === 'person' ? 'other' : 'person', name: 'Person' },
        { id: change === 'workspace' ? 'another-workspace' : 'workspace', name: 'Workspace', urlKey: 'example' });
      await signIn(ctx);
    }
    const mismatch = { status: 409, message: 'The board now follows something else in Linear. Start again to compare with it.' };
    await edit(ctx, draft => { draft.state = 'ready'; });
    await assert.rejects(api.approve(input), mismatch);
    for (const state of ['stopped', 'paused']) {
      await edit(ctx, draft => { Object.assign(draft, { state, approved_at: draft.created_at, reason: 'Linear refused the issue. Then resume.' }); });
      await assert.rejects(api.resume(input), mismatch);
      assert.equal((await job(ctx)).state, 'stopped');
    }
    if (change === 'workspace') {
      await edit(ctx, draft => { draft.state = 'running'; });
      const settings = await boardRoute(ctx, 'GET', 'settings');
      await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
      const replacement = await job(ctx);
      assert.notEqual(replacement.id, saved.id);
      assert.equal(replacement.state, 'comparing');
    }
  });
}

test('paused and stopped setups must have approval before resuming', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); const saved = await start(ctx);
  for (const state of ['stopped', 'paused']) {
    await edit(ctx, draft => { draft.state = state; });
    await assert.rejects(ctx.hub.linearSetup.resume({ ...project, id: saved.id, rev: saved.rev }),
      { status: 409, message: 'This setup has not been approved.' });
  }
});

test('approved labels retain their saved choices and results through board changes and row edits', async t => {
  const ctx = await setup(t); const api = ctx.hub.linearSetup;
  const groups = [];
  for (const name of ['original', 'later']) {
    await idea(ctx, name);
    const { group } = await boards.createGroup(ctx.hub, { ...project, name }); groups.push(group);
    await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: name, group: group.id }] });
  }
  const saved = await start(ctx), [original, later] = groups;
  const change = (item, row_rev, action) => api.saveRow({ ...project, id: saved.id, item, row_rev, action,
    ...(action === 'create' && { team_id: 'team-a', title: item, description: 'Description' }) });
  await change('original', 1, 'create'); await change('later', 1, 'leave');
  await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev });
  await edit(ctx, draft => {
    draft.state = 'stopped';
    Object.assign(draft.labels[0], { wanted: false, id: 'reserved-label', attempt: 2, result: { status: 'refused', text: 'Refused' } });
  });
  const approved = (await job(ctx)).labels[0];
  await ctx.hub.linearBoard.addLabel(project, { id: 'existing', name: original.name, team_id: 'team-a' });
  await boards.renameGroup(ctx.hub, { ...project, groupRef: original.id, name: 'Renamed' });
  await api.view(project);
  await change('original', 2, 'leave'); await change('later', 2, 'create');
  const withLater = (await job(ctx)).labels;
  assert.deepEqual(withLater[0], approved);
  assert.deepEqual(withLater.map(label => label.category), [original.id, later.id]);
  await change('later', 3, 'leave');
  assert.deepEqual((await job(ctx)).labels, withLater);
});

test('started edits are locked and saved results preserve the proposal revision', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Fresh' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'idea', group: group.id }] });
  const saved = await start(ctx), api = ctx.hub.linearSetup;
  const row = { ...project, id: saved.id, item: 'idea', row_rev: 2, action: 'leave' };
  await api.saveRow({ ...row, row_rev: 1, action: 'create', team_id: 'team-a', title: 'Idea', description: 'Text' });
  const rev = (await job(ctx)).rev;
  await api.approve({ ...project, id: saved.id, rev }); await api.pause(row);
  await edit(ctx, draft => {
    Object.assign(draft.rows[0], { issue_id: 'reserved-issue', attempt: 1 });
    Object.assign(draft.labels[0], { id: 'reserved-label', attempt: 1 });
  });
  const label = { ...project, id: saved.id, rev, category: group.id, wanted: false };
  const sending = { status: 409, message: 'Being sent to Linear.' };
  const view = (await api.view(project)).job;
  assert.equal(view.rows[0].locked, true); assert.equal(view.labels[0].locked, true);
  await assert.rejects(api.saveRow(row), sending);
  await assert.rejects(api.setLabel(label), sending);
  for (const status of ['done', 'skipped', 'refused']) {
    await edit(ctx, draft => { draft.labels[0].result = draft.rows[0].result = { status, text: 'Result' }; });
    const persisted = await job(ctx);
    assert.equal(persisted.rev, rev); assert.equal(persisted.rows[0].rev, row.row_rev);
    assert.equal(persisted.rows[0].result.status, status);
    if (status !== 'refused') {
      await assert.rejects(api.setLabel(label), { status: 409, message: 'This label is already finished.' });
    }
  }
  assert.deepEqual(await api.setLabel(label), { ok: true });
  assert.equal((await job(ctx)).labels[0].wanted, false);
});

test('invalid proposals and unavailable or missing issues fail only their own rows', async t => {
  const ctx = await setup(t); await idea(ctx, 'bad-link'); await idea(ctx, 'good');
  const saved = await start(ctx), api = ctx.hub.linearSetup;
  const link = { item: 'bad-link', action: 'link', issue: 'missing', reason: 'Match' };
  const base = { ...project, id: saved.id };
  const result = await api.saveProposals({ ...base, rows: [null, [], link, { item: 'good', action: 'leave', reason: 'Keep' }] });
  assert.deepEqual(result.rows.map(row => row.error || row.saved), ['Choose an item for this proposal.', 'Choose an item for this proposal.', 'Linear has no such issue.', true]);
  for (const [error, message] of [
    [{ code: 'FORBIDDEN' }, 'Linear did not allow this.'],
    [{ code: 'UNCLASSIFIED' }, 'Linear could not complete the request.'],
    [{ status: 503 }, 'Linear is unavailable.'],
    [{ status: 429 }, 'Linear is unavailable.']
  ]) {
    ctx.fake.fail('Issues', error);
    assert.equal((await api.saveProposals({ ...base, rows: [link] })).rows[0].error, message);
  }
});

test('item pages use the last item cursor and can omit answered rows', async t => {
  const ctx = await setup(t); const api = ctx.hub.linearSetup;
  for (let n = 0; n < 27; n++) await idea(ctx, `idea-${n}`);
  const saved = await start(ctx);
  const first = await api.items(project);
  assert.equal(first.items.length, 25); assert.equal(first.next, first.items.at(-1).item);
  const last = await api.items({ ...project, after: first.next });
  assert.equal(last.items.length, 2); assert.equal(last.next, null);
  assert.equal(new Set([...first.items, ...last.items].map(row => row.item)).size, 27);
  const item = first.items[0].item;
  await api.saveRow({ ...project, id: saved.id, item, row_rev: 1, action: 'leave' });
  const missing = await api.items({ ...project, missing_only: true });
  assert.equal(missing.items.length, 25); assert(!missing.items.some(row => row.item === item));
  assert.equal((await api.items({ ...project, missing_only: true, after: missing.next })).items.length, 1);
});

test('start refreshes the current follow when an older refresh already read the board', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); const old = await start(ctx);
  const api = ctx.hub.linearSetup, projectKey = await key(ctx);
  const held = holdBoardRead();
  const refreshing = api.refresh(projectKey);
  let starting;
  try {
    await held.read;
    await edit(ctx, draft => { draft.state = 'paused'; draft.approved_at = draft.created_at; });
    const settings = await boardRoute(ctx, 'GET', 'settings');
    await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
    let settled = false;
    starting = start(ctx);
    starting.then(() => { settled = true; }, () => { settled = true; });
    await until(() => settled || api.upkeepQueue.get(projectKey)?.run !== refreshing);
  } finally { held.release(); }
  await refreshing;
  const next = await starting;
  assert.notEqual(next.id, old.id); assert.equal(next.follow.name, 'Beta');
});

test('compare-new waits for an older listing before inserting new rows', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup, projectKey = await key(ctx);
  await api.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  const held = holdBoardRead();
  const refreshing = api.refresh(projectKey);
  let comparing;
  try {
    await held.read; await idea(ctx, 'two');
    comparing = api.compareNew({ ...project, id: saved.id });
    let settled = false;
    comparing.then(() => { settled = true; }, () => { settled = true; });
    await until(() => settled || api.upkeepQueue.get(projectKey)?.run !== refreshing);
  } finally { held.release(); }
  await Promise.all([refreshing, comparing]);
  assert.equal((await job(ctx)).rows.find(row => row.item === 'two')?.action, null);
  await assert.rejects(api.compareNew({ ...project, id: saved.id }), { status: 409, message: 'This setup is still comparing.' });
});

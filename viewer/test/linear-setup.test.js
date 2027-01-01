'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const boards = require('../app/boards');
const items = require('../app/linear-setup/items');
const { setup, idea, key, job, edit, start, signIn, project, boardRoute, until, deadline, thread } = require('./helpers/linear-setup');

async function setActions(ctx, action = 'leave') {
  await edit(ctx, draft => { for (const row of draft.rows) row.action = action; });
}

test('start lists unlinked local items and counts linked items without reading Linear', async t => {
  const ctx = await setup(t);
  const issueOnly = (await boards.getBoard(ctx.hub, project)).items;
  assert.equal(issueOnly.length, 1);
  assert.equal(issueOnly[0].is_issue, true);
  await idea(ctx, 'idea-one'); await idea(ctx, 'idea-linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea-linked', issue: 'first' });
  const before = ctx.fake.allRequests().length;
  const saved = await start(ctx);
  assert.deepEqual(saved.rows.map(row => row.item), ['idea-one']);
  assert.equal(saved.already_linked, 1);
  assert.equal(ctx.fake.allRequests().length, before);
  const view = await ctx.hub.linearSetup.view(project);
  assert.deepEqual(view.merge_targets, [{ item: 'idea-linked', title: 'idea-linked' }]);
  assert.equal('idea_text' in view.job.rows[0], false);
  assert.equal(view.job.can_resume, false);
});

test('actions reflect unopened ideas, attachments, package parts, saving files and opened threads', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'plain');
  await idea(ctx, 'file', { context: 'Text\n\n[attached: /test/file]', stub_attachments: ['/test/file'] });
  await idea(ctx, 'saving', { saving_files: true });
  await thread(ctx, 'package', { package: { rev: 1, confirmed_rev: 1, items: [{ id: 'part', title: 'Part', scope: 'Work', needs: [], thread: 'package-item' }] } });
  await idea(ctx, 'package-item', { package_of: 'package', package_item: 'part' });
  await thread(ctx, 'opened', { title: 'opened', sessions: [{ name: 'test' }] });
  await start(ctx);
  const rows = (await job(ctx)).rows;
  const actions = id => items.allowedActions(rows.find(row => row.item === id));
  assert.deepEqual(actions('plain'), ['create', 'link', 'merge', 'drop', 'leave']);
  assert.deepEqual(actions('file'), ['create', 'link', 'drop', 'leave']);
  assert.deepEqual(actions('saving'), ['create', 'link', 'leave']);
  assert.deepEqual(actions('opened'), ['create', 'link', 'leave']);
  assert.deepEqual(actions('package-item'), ['create', 'link', 'leave']);
});

test('start reports the exact message when every board item has an issue', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  await assert.rejects(start(ctx), { status: 409, message: 'Every board item already has an issue.' });
});

test('comparison becomes ready only after every row has an action', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'one'); await idea(ctx, 'two'); await start(ctx);
  await edit(ctx, draft => { draft.rows[0].action = 'leave'; });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'comparing');
  await setActions(ctx);
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'ready');
  const view = await ctx.hub.linearSetup.view(project);
  assert.deepEqual(view.job.counts, { create: 0, link: 0, merge: 0, drop: 0, leave: 2, missing: 0 });
  assert.deepEqual(view.job.rows[0].allowed, ['create', 'link', 'merge', 'drop', 'leave']);
  assert.equal(view.job.rows[0].locked, false);
  await edit(ctx, draft => { draft.state = 'paused'; draft.approved_at = '2026-01-01T00:00:00Z'; Object.assign(draft.rows[0], { action: 'create', issue_id: 'reserved', attempt: 1, result: null }); draft.active_issues = 250; });
  const paused = await ctx.hub.linearSetup.view(project);
  assert.equal(paused.job.rows[0].locked, true);
  assert.equal(paused.job.over_limit, true);
});

test('tick and view remove archived and linked items but keep a pending create', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  for (const id of ['archived', 'linked', 'pending', 'viewed', 'view-linked']) await idea(ctx, id);
  ctx.fake.data.issues.push(require('./helpers/linear-board').issue('another', 'team-a', 'open-a', 'person', 'person'));
  await start(ctx);
  await ctx.hub.archive('archived', 'user');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'pending', title: 'Pending', description: 'Text' });
  await deadline(held.waitUntilHeld);
  try {
    const saved = await job(ctx), projectKey = await key(ctx);
    const row = id => saved.rows.find(value => value.item === id);
    await ctx.hub.linearBoard.store.change(projectKey, entry => { delete entry.issues.first; });
    assert.deepEqual(await items.checkRow(ctx.hub.linearSetup, projectKey, saved, row('linked')), { status: 'done', text: 'Already has ABC-first.' });
    assert.deepEqual(await items.checkRow(ctx.hub.linearSetup, projectKey, saved, row('pending')), { wait: true });
    assert.deepEqual(await items.checkRow(ctx.hub.linearSetup, projectKey, saved, row('archived')), { status: 'skipped', text: 'This item is no longer on the board.' });
    await ctx.hub.linearSetup.tick();
    let ids = (await job(ctx)).rows.map(row => row.item);
    assert(!ids.includes('archived')); assert(!ids.includes('linked')); assert(ids.includes('pending'));
    const newListing = await items.list(ctx.hub.linearSetup, project);
    assert.equal(newListing.already_linked, 1); assert(newListing.rows.some(row => row.item === 'pending'));
    await ctx.hub.archive('viewed', 'user');
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'view-linked', issue: 'another' });
    ids = (await ctx.hub.linearSetup.view(project)).job.rows.map(row => row.item);
    assert(!ids.includes('viewed')); assert(!ids.includes('view-linked')); assert(ids.includes('pending'));
  } finally { held.release(); }
});

test('new items join while comparing and are counted after ready', async t => {
  const ctx = await setup(t); await idea(ctx, 'first-idea'); await start(ctx);
  await idea(ctx, 'second-idea'); await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).rows.length, 2);
  await setActions(ctx); await ctx.hub.linearSetup.refresh(await key(ctx));
  await idea(ctx, 'third-idea'); await ctx.hub.linearSetup.refresh(await key(ctx));
  const saved = await job(ctx); assert.equal(saved.state, 'ready'); assert.equal(saved.rows.length, 2); assert.equal(saved.new_items, 1);
  const rev = saved.rev; await idea(ctx, 'fourth-idea'); await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).new_items, 2); assert.equal((await job(ctx)).rev, rev);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'third-idea', issue: 'first' });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  const updated = await job(ctx); assert.equal(updated.already_linked, 1); assert.equal(updated.new_items, 1); assert.equal(updated.rev, rev);
});

test('labels follow used teams, retain choices, refuse emoji, and freeze on approval', async t => {
  const ctx = await setup(t); await idea(ctx, 'first-idea');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Bugs' });
  const { group: emoji } = await boards.createGroup(ctx.hub, { ...project, name: '🚀' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'first-idea', group: group.id }] });
  await start(ctx);
  await edit(ctx, draft => { Object.assign(draft.rows[0], { action: 'create', team_id: 'team-a' }); });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  let saved = await job(ctx);
  assert.equal(saved.labels[0].team_id, 'team-a');
  await edit(ctx, draft => { draft.labels[0].wanted = false; });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).labels[0].wanted, false);
  await idea(ctx, 'emoji-idea');
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'emoji-idea', group: emoji.id }] });
  ctx.fake.data.projects.push({ id: 'both', name: 'Both', teamIds: ['team-a', 'team-b'] });
  ctx.fake.data.labels.push({ id: 'team-bugs', name: 'Bugs', isGroup: false, color: '#123456', team: { id: 'team-a' } });
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'project', id: 'both' } });
  await ctx.hub.linearBoard.addLabel(project, { id: 'team-bugs', name: 'Bugs', team_id: 'team-a' });
  await start(ctx);
  await edit(ctx, draft => { for (const row of draft.rows) Object.assign(row, { action: 'create', team_id: 'team-a' }); });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert(!(await job(ctx)).labels.some(row => row.category === group.id));
  await edit(ctx, draft => { draft.rows.find(row => row.item === 'first-idea').team_id = 'team-b'; });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  saved = await job(ctx);
  assert.equal(saved.labels.find(row => row.category === group.id).team_id, null);
  assert.deepEqual(saved.labels.find(row => row.category === emoji.id).result, { status: 'refused', text: "Can't be a Linear label" });
  assert.equal(saved.labels.find(row => row.category === emoji.id).wanted, false);
  await boards.renameGroup(ctx.hub, { ...project, groupRef: emoji.id, name: 'Launch' });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  const renamed = (await job(ctx)).labels.find(row => row.category === emoji.id);
  assert.equal(renamed.wanted, true); assert.equal(renamed.result, null);
  await edit(ctx, draft => { draft.approved_at = '2026-01-01T00:00:00Z'; });
  await ctx.hub.linearBoard.addLabel(project, { id: 'bug-label', name: 'Bugs', team_id: null });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).labels.length, 2);
});
test('off and sign-out pause running jobs while unapproved jobs retain their state and hold', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const follow = { kind: 'team', id: 'team-a' };
  await edit(ctx, draft => { draft.state = 'running'; draft.approved_at = '2026-01-01T00:00:00Z'; });
  let settings = await boardRoute(ctx, 'GET', 'settings');
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'paused');
  assert.equal((await job(ctx)).reason, 'Turn Linear on for this project first.');
  assert.equal((await ctx.hub.linearSetup.view(project)).hold, 'linear-off');
  await edit(ctx, draft => { draft.state = 'comparing'; draft.approved_at = null; });
  await ctx.hub.linearSetup.refresh(await key(ctx)); assert.equal((await job(ctx)).state, 'comparing');
  assert.equal((await ctx.hub.linearSetup.view(project)).hold, 'linear-off');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
  await edit(ctx, draft => { draft.state = 'ready'; });
  const out = await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
  assert.equal(out.revoked, true);
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'ready'); assert.equal((await ctx.hub.linearSetup.view(project)).hold, 'signed-out');
  await edit(ctx, draft => { draft.state = 'running'; draft.approved_at = '2026-01-01T00:00:00Z'; });
  await ctx.hub.linearSetup.refresh(await key(ctx)); assert.equal((await job(ctx)).state, 'paused');
});

test('changed follow or person stops setup, but signing back into the same workspace does not', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const out = await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
  assert.equal(out.revoked, true); await ctx.hub.linearSetup.refresh(await key(ctx));
  await signIn(ctx); await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'comparing');
  let settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).reason, 'The board now follows something else in Linear. Start again to compare with it.');
  await start(ctx);
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
  ctx.fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  await signIn(ctx); await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'stopped');
  assert.equal((await job(ctx)).reason, 'The board now follows something else in Linear. Start again to compare with it.');
});

test('the settings route starts one job and start replaces a finished job', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const existing = (await job(ctx)).id;
  let settings = await boardRoute(ctx, 'GET', 'settings');
  const follow = { kind: 'team', id: 'team-a' };
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
  assert.equal((await job(ctx)).id, existing);
  const first = await job(ctx); assert(first);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
  assert.equal((await job(ctx)).id, first.id);
  await edit(ctx, draft => { draft.state = 'finished'; });
  await start(ctx); assert.notEqual((await job(ctx)).id, first.id);
});

test('job survives a hub restart and its file is private', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); const saved = await start(ctx);
  const file = path.join(ctx.hub.stateDir, 'linear', 'setups.json');
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const stateDir = ctx.hub.stateDir;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir, codeVersion: 'test', origins: { loopback: 'http://127.0.0.1:4567' }, linearTickInterval: 600000 });
  restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  await restarted.init(); t.after(() => restarted.close());
  assert.equal((await restarted.linearSetup.store.get(JSON.stringify(['hub', '/project']))).id, saved.id);
});

test('one failing project refresh does not stop another', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const second = { machine: 'hub', project: '/second' };
  const { Readable } = require('node:stream');
  const req = Readable.from([Buffer.from(JSON.stringify({ project: { machine: 'hub', path: '/second' }, from: null, workspace_id: 'workspace', waiting: 0 }))]);
  req.method = 'PUT'; req.headers = { origin: 'http://127.0.0.1:4567' };
  let status;
  await require('../app/linear/routes').handle(ctx.hub, req, {}, new URL('http://127.0.0.1:4567'), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
  const record = { ...require('../app/threads').emptyThread(second), id: 'second-idea', stub: true, context: 'Text', stub_attachments: [] };
  await ctx.hub.save(record);
  await require('../app/linear-board/routes').handle(ctx.hub, { method: 'PUT' }, {}, new URL('http://127.0.0.1:4567'), ['linear-board', 'settings'], { ...second, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } }, () => {});
  const secondKey = (await ctx.hub.linearBoard.project(second)).key;
  await ctx.hub.linearSetup.store.change(secondKey, draft => { draft.rows[0].action = 'leave'; });
  const projectMethod = ctx.hub.linearBoard.project.bind(ctx.hub.linearBoard);
  ctx.hub.linearBoard.project = input => input.project === '/project' ? Promise.reject(new Error('fixture failure')) : projectMethod(input);
  try { await ctx.hub.linearSetup.tick(); } finally { ctx.hub.linearBoard.project = projectMethod; }
  assert.equal((await ctx.hub.linearSetup.store.get(secondKey)).state, 'ready');
});

test('active issue count runs in the background and view does not wait for Linear', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const hold = ctx.fake.hold('ActiveIssueIds');
  await ctx.hub.linearSetup.tick();
  await deadline(hold.waitUntilHeld);
  const result = await deadline(ctx.hub.linearSetup.view(project));
  assert.equal(result.job.active_issues, null);
  hold.release();
  await until(async () => (await job(ctx)).active_issues === 1);
  assert.equal((await ctx.hub.linearSetup.view(project)).job.active_issues, 1);
});


test('refresh keeps changed ideas and rechecks attachment safety after approval', async t => {
  const ctx = await setup(t); await idea(ctx, 'source'); await idea(ctx, 'target'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: saved.id, item: 'target', row_rev: 1, action: 'leave' });
  await api.saveRow({ ...project, id: saved.id, item: 'source', row_rev: 1, action: 'merge', into: 'target' });
  const old = await job(ctx), source = old.rows.find(row => row.item === 'source');
  const uploaded = await require('./helpers/linear-board').appRoute(ctx, 'POST', 'threads/source/stub-attachments', { paths: ['/test/file'], done: true });
  assert.equal(uploaded.status, 200);
  assert.deepEqual(await items.checkRow(api, await key(ctx), old, source), { status: 'skipped', text: 'This idea changed, so it was kept.' });
  await api.refresh(await key(ctx));
  const fresh = await job(ctx), row = fresh.rows.find(value => value.item === 'source');
  assert.equal(row.action, 'leave'); assert.equal(row.original_action, 'merge');
  assert(row.rev > source.rev); assert(fresh.rev > old.rev);
});

test('a new job reads its own issue count without waiting for the previous throttle', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  await ctx.hub.linearSetup.tick(); await until(async () => (await job(ctx)).active_issues === 1);
  ctx.fake.data.issues.push(require('./helpers/linear-board').issue('other', 'team-a', 'open-a', 'person', 'person'));
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  await start(ctx); await ctx.hub.linearSetup.tick(); await until(async () => (await job(ctx)).active_issues === 2);
});

test('turning on another follow replaces an approved paused job', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); const old = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: old.id, item: 'idea', row_rev: 1, action: 'leave' });
  await api.approve({ ...project, id: old.id, rev: (await job(ctx)).rev }); await api.pause({ ...project, id: old.id });
  let settings = await boardRoute(ctx, 'GET', 'settings');
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  const next = await job(ctx); assert.notEqual(next.id, old.id); assert.equal(next.follow.id, 'team-b');
});

test('user row edits win over proposals while other proposals save', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  const { appRoute } = require('./helpers/linear-setup');
  const edited = await appRoute(ctx, 'POST', 'linear-setup/row', { ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  assert.deepEqual(edited, { status: 200, body: { ok: true } });
  await assert.rejects(api.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' }), { status: 409, message: 'Your project lead changed this row. Check it and save again.' });
  const result = await api.saveProposals({ ...project, id: saved.id, rows: [
    { item: 'one', action: 'drop', reason: 'Duplicate' }, { item: 'two', action: 'leave', reason: 'Keep' }
  ] });
  assert.deepEqual(result.rows.map(row => row.saved), [false, true]);
  assert.equal(result.rows[0].error, 'The user changed this row. Leave it.');
  assert.equal((await job(ctx)).rows.find(row => row.item === 'one').action, 'leave');
  assert.equal((await job(ctx)).rows.find(row => row.item === 'two').action, 'leave');
});

test('approval and resume check revision and job identity and pause immediately', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  const ready = await job(ctx), message = 'The proposal changed while you were looking. Check it and approve again.';
  await assert.rejects(api.approve({ ...project, id: ready.id, rev: ready.rev - 1 }), { status: 409, message });
  await assert.rejects(api.approve({ ...project, id: 'old-job', rev: ready.rev }), { status: 409, message });
  await api.approve({ ...project, id: ready.id, rev: ready.rev });
  assert.equal((await job(ctx)).state, 'running');
  await assert.rejects(api.saveProposals({ ...project, id: ready.id, rows: [{ item: 'one', action: 'drop', reason: 'Duplicate' }] }), { status: 409, message: 'This setup has already started.' });
  await api.pause({ ...project, id: ready.id }); assert.equal((await job(ctx)).state, 'paused');
  await assert.rejects(api.resume({ ...project, id: ready.id, rev: ready.rev - 1 }), { status: 409, message });
  await api.resume({ ...project, id: ready.id, rev: ready.rev }); assert.equal((await job(ctx)).state, 'running');
});

test('compare new preserves answered rows and resets wake attempts', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  await idea(ctx, 'two'); await api.refresh(await key(ctx));
  await edit(ctx, draft => { draft.wake.attempts = 2; });
  await api.compareNew({ ...project, id: saved.id });
  const next = await job(ctx); assert.equal(next.state, 'comparing'); assert.equal(next.wake.attempts, 0);
  assert.equal(next.rows.find(row => row.item === 'one').action, 'leave'); assert.equal(next.rows.find(row => row.item === 'two').action, null);
});

test('row recheck sees a merge target opened or removed after the proposal', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'source'); await idea(ctx, 'target'); await idea(ctx, 'removed'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  for (const item of ['target', 'removed']) await api.saveRow({ ...project, id: saved.id, item, row_rev: 1, action: 'leave' });
  await api.saveRow({ ...project, id: saved.id, item: 'source', row_rev: 1, action: 'merge', into: 'target' });
  const changed = await job(ctx), source = changed.rows.find(row => row.item === 'source');
  assert.equal(await items.checkRow(api, await key(ctx), changed, source), null);
  await ctx.hub.openStub('target');
  const skipped = { status: 'skipped', text: "target can no longer take this idea's text." };
  assert.deepEqual(await items.checkRow(api, await key(ctx), changed, source), skipped);
  const removed = { ...source, into: 'removed' };
  assert.equal(await items.checkRow(api, await key(ctx), changed, removed), null);
  await ctx.hub.archive('removed', 'user');
  assert.deepEqual(await items.checkRow(api, await key(ctx), changed, removed),
    { status: 'skipped', text: "removed can no longer take this idea's text." });
});

test('issue search marks an issue already linked to a board item', async t => {
  const ctx = await setup(t); await idea(ctx, 'linked'); await idea(ctx, 'other');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' }); await start(ctx);
  const found = await ctx.hub.linearSetup.issues({ ...project, query: 'Issue first' });
  assert.equal(found.items.length, 1); assert.equal(found.items[0].linked_to.title, 'linked');
  const missing = await ctx.hub.linearSetup.issues({ ...project, query: 'no-such-issue' }); assert.equal(missing.items.length, 0);
});

test('browser routes require sign in and origin and reject unknown keys and missing job ids', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  const browser = await require('./helpers/linear-setup').browserServer(t, ctx);
  const api = browser.route;
  const query = new URLSearchParams(project);
  const view = await api( `/linear-setup?${query}`); assert.equal(view.status, 200); assert.equal(view.body.job.id, saved.id);
  const missing = await api('/linear-setup/pause', { method: 'POST', body: project }); assert.equal(missing.status, 400);
  const extra = await api('/linear-setup/pause', { method: 'POST', body: { ...project, id: saved.id, extra: true } }); assert.equal(extra.status, 400);
  for (const [action, body] of [['start', { ...project, id: saved.id }], ['wake', project], ['wake', { ...project, id: saved.id, extra: true }]]) {
    assert.equal((await api(`/linear-setup/${action}`, { method: 'POST', body })).status, 400);
  }
  const blocked = await api('/linear-setup/start', { method: 'POST', body: project });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.detail, 'A setup is already under way. Reload to see it.');
  const settings = await api(`/linear-board/settings?${query}`);
  await api('/linear-board/settings', { method: 'PUT', body: { ...project, rev: settings.body.rev, on: true, follow: { kind: 'team', id: 'team-b' } } });
  const restarted = await api('/linear-setup/start', { method: 'POST', body: project });
  assert.deepEqual(restarted, { status: 200, body: { ok: true } });
  const latest = (await api(`/linear-setup?${query}`)).body.job;
  assert.notEqual(latest.id, saved.id);
  const old = await api('/linear-setup/approve', { method: 'POST', body: { ...project, id: 'old-job', rev: 1 } });
  assert.equal(old.status, 409); assert.equal(old.body.detail, 'The proposal changed while you were looking. Check it and approve again.');
  const unauth = await fetch(`${browser.server.url}/api/linear-setup?${query}`); assert.equal(unauth.status, 401);
  const foreign = await fetch(`${browser.server.url}/api/linear-setup/pause`, { method: 'POST', headers: { 'x-graph-token': browser.server.token, origin: 'https://foreign.invalid', 'content-type': 'application/json' }, body: JSON.stringify({ ...project, id: saved.id }) });
  assert.equal(foreign.status, 403);
});

test('the app wake route dispatches with the requested job id', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  const wake = require('../app/linear-setup/wake');
  const input = { ...project, id: saved.id };
  t.mock.method(wake, 'ask', async (owner, request) => {
    assert.equal(owner, ctx.hub.linearSetup); assert.deepEqual(request, input);
    return { dispatched: true };
  });
  const { appRoute } = require('./helpers/linear-setup');
  assert.deepEqual(await appRoute(ctx, 'POST', 'linear-setup/wake', input), { status: 200, body: { dispatched: true } });
  assert.equal(wake.ask.mock.callCount(), 1);
});

test('browser row edits validate creates, links, merge targets and row conflicts', async t => {
  const ctx = await setup(t);
  for (const name of ['source', 'target', 'other', 'linked']) await idea(ctx, name);
  await thread(ctx, 'opened', { sessions: [{ name: 'opened' }] });
  await thread(ctx, 'package', { package: { rev: 1, confirmed_rev: 1, items: [{ id: 'part', title: 'Part', scope: 'Work', needs: [], thread: 'package-item' }] } });
  await idea(ctx, 'package-item', { package_of: 'package', package_item: 'part' });
  const makeIssue = require('./helpers/linear-board').issue;
  ctx.fake.data.issues.push(makeIssue('outside', 'team-b', 'open-b', 'person', 'person'), makeIssue('finished', 'team-a', 'done-a', 'person', 'person'), makeIssue('another', 'team-a', 'open-a', 'person', 'person'));
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'linked', issue: 'first' });
  const saved = await start(ctx), browser = await require('./helpers/linear-setup').browserServer(t, ctx);
  const query = new URLSearchParams(project);
  const get = async () => (await browser.route(`/linear-setup?${query}`)).body.job;
  const save = async (item, action, fields = {}, row_rev) => {
    const current = await get(), row = current.rows.find(value => value.item === item);
    return browser.route('/linear-setup/row', { method: 'POST', body: { ...project, id: saved.id, item, row_rev: row_rev ?? row.rev, action, ...fields } });
  };
  assert.equal((await save('source', 'create', { team_id: 'team-b', title: 'Title', description: 'Text' })).status, 422);
  assert.equal((await save('source', 'create', { team_id: 'team-a', title: '', description: 'Text' })).status, 422);
  assert.equal((await save('source', 'create', { team_id: 'team-a', title: 'x'.repeat(201), description: 'Text' })).status, 422);
  assert.equal((await save('source', 'create', { team_id: 'team-a', title: 'Title', description: '' })).status, 422);
  assert.equal((await save('source', 'create', { team_id: 'team-a', title: 'Title', description: 'x'.repeat(4001) })).status, 422);
  assert.equal((await save('source', 'create', { team_id: 'team-a', title: 'Title', description: 'Text' })).status, 200);
  const rowConflict = await save('source', 'leave', {}, 1);
  assert.equal(rowConflict.status, 409);
  assert.equal(rowConflict.body.detail, 'Your project lead changed this row. Check it and save again.');
  assert.equal((await save('target', 'leave', {}, 1)).status, 200);
  for (const issue of ['outside', 'finished']) assert.equal((await save('other', 'link', { issue })).status, 422);
  assert.equal((await save('other', 'link', { issue: 'first' })).status, 409);
  assert.equal((await save('other', 'link', { issue: 'another' })).status, 200);
  assert.equal((await save('source', 'link', { issue: 'another' })).status, 409);
  assert.equal((await save('source', 'merge', { into: 'source' })).status, 422);
  assert.equal((await save('source', 'merge', { into: 'opened' })).status, 422);
  assert.equal((await save('source', 'merge', { into: 'package-item' })).status, 422);
  assert.equal((await save('opened', 'drop')).status, 422);
  assert.equal((await save('target', 'leave')).status, 200);
  assert.equal((await save('source', 'merge', { into: 'target' })).status, 200);
  for (const [action, fields] of [['drop', {}], ['merge', { into: 'linked' }]]) {
    const conflict = await save('target', action, fields);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.detail, 'source is being merged into this item. Change that first.');
  }
  assert.equal((await save('other', 'merge', { into: 'source' })).status, 422);
  assert.equal((await save('source', 'merge', { into: 'linked' })).status, 200);
  assert.equal((await save('target', 'drop')).status, 200);
  assert.equal((await save('source', 'merge', { into: 'target' })).status, 422);
});

test('browser labels, approval, pause and resume obey the proposal revision', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Fresh labels' });
  const { group: later } = await boards.createGroup(ctx.hub, { ...project, name: 'Later label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }, { thread: 'two', group: later.id }] });
  const saved = await start(ctx), browser = await require('./helpers/linear-setup').browserServer(t, ctx);
  const query = new URLSearchParams(project), view = async () => (await browser.route(`/linear-setup?${query}`)).body.job;
  const post = (path, extra) => browser.route(`/linear-setup/${path}`, { method: 'POST', body: { ...project, id: saved.id, ...extra } });
  assert.equal((await post('row', { item: 'one', row_rev: 1, action: 'create', team_id: 'team-a', title: 'Issue title', description: 'Issue description' })).status, 200);
  assert.equal((await post('row', { item: 'two', row_rev: 1, action: 'leave' })).status, 200);
  let proposal = await view(); assert.equal(proposal.labels.length, 1); assert.equal(proposal.labels[0].wanted, true);
  assert.equal((await post('label', { category: group.id, wanted: false, rev: proposal.rev })).status, 200);
  proposal = await view(); assert.equal(proposal.labels[0].wanted, false);
  assert.equal((await post('label', { category: group.id, wanted: true, rev: proposal.rev })).status, 200);
  proposal = await view(); assert.equal(proposal.labels[0].wanted, true);
  const message = 'The proposal changed while you were looking. Check it and approve again.';
  const stale = await post('approve', { rev: proposal.rev - 1 }); assert.equal(stale.status, 409); assert.equal(stale.body.detail, message);
  assert.equal((await post('approve', { rev: proposal.rev })).status, 200);
  assert.equal((await browser.route(`/boards/groups/${group.id}`, { method: 'PUT', body: { ...project, name: 'Renamed label' } })).status, 200);
  assert.equal((await view()).labels[0].name, 'Fresh labels');
  assert.equal((await post('pause', {})).status, 200); assert.equal((await view()).state, 'paused');
  assert.equal((await post('row', { item: 'two', row_rev: 2, action: 'create', team_id: 'team-a', title: 'Second issue', description: 'Second description' })).status, 200);
  proposal = await view(); assert(proposal.labels.some(label => label.name === 'Later label'));
  const wrong = await browser.route('/linear-setup/resume', { method: 'POST', body: { ...project, id: 'old-job', rev: proposal.rev } });
  assert.equal(wrong.status, 409); assert.equal(wrong.body.detail, message);
  const oldResume = await post('resume', { rev: proposal.rev - 1 });
  assert.equal(oldResume.status, 409); assert.equal(oldResume.body.detail, message);
  assert.equal((await post('resume', { rev: proposal.rev })).status, 200); assert.equal((await view()).state, 'running');
  assert.equal((await post('resume', { rev: proposal.rev })).body.detail, 'This setup is already running.');
  const settings = await browser.route(`/linear-board/settings?${query}`);
  assert.equal((await browser.route('/linear-board/settings', { method: 'PUT', body: { ...project, rev: settings.body.rev, on: true, follow: { kind: 'team', id: 'team-b' } } })).status, 200);
  assert.equal((await view()).state, 'stopped');
  const changed = await post('resume', { rev: proposal.rev }); assert.equal(changed.status, 409);
  assert.equal(changed.body.detail, 'The board now follows something else in Linear. Start again to compare with it.');
});

test('browser approve refuses when Linear is off or signed out', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  await ctx.hub.linearSetup.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  const browser = await require('./helpers/linear-setup').browserServer(t, ctx);
  const query = new URLSearchParams(project), route = browser.route;
  const settings = await route(`/linear-board/settings?${query}`);
  const off = await route('/linear-board/settings', { method: 'PUT', body: { ...project, rev: settings.body.rev, on: false, follow: { kind: 'team', id: 'team-a' } } }); assert.equal(off.status, 200);
  const job = (await route(`/linear-setup?${query}`)).body.job;
  const action = (name, rev) => route(`/linear-setup/${name}`, { method: 'POST', body: { ...project, id: saved.id, rev } });
  let refused = await action('approve', job.rev); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Turn Linear on for this project first.');
  refused = await action('resume', job.rev); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Turn Linear on for this project first.');
  refused = await route('/linear-setup/start', { method: 'POST', body: project }); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Turn Linear on for this project first.');
  const on = await route('/linear-board/settings', { method: 'PUT', body: { ...project, rev: off.body.rev, on: true, follow: { kind: 'team', id: 'team-a' } } }); assert.equal(on.status, 200);
  refused = await action('resume', job.rev); assert.equal(refused.status, 409);
  const signout = await route('/settings/linear/sign-out', { method: 'POST', body: { workspace_id: 'workspace', waiting: 0, projects: [JSON.stringify(['hub', '/project'])] } }); assert.equal(signout.status, 200);
  refused = await action('approve', job.rev); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Sign in to Linear again first.');
  refused = await action('resume', job.rev); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Sign in to Linear again first.');
  refused = await route('/linear-setup/start', { method: 'POST', body: project }); assert.equal(refused.status, 409); assert.equal(refused.body.detail, 'Sign in to Linear again first.');
});

test('browser compare-new preserves saved rows and issue search paginates', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); const saved = await start(ctx);
  await ctx.hub.linearSetup.saveRow({ ...project, id: saved.id, item: 'one', row_rev: 1, action: 'leave' });
  await idea(ctx, 'two'); await ctx.hub.linearSetup.refresh(await key(ctx));
  const makeIssue = require('./helpers/linear-board').issue;
  for (let n = 0; n < 52; n++) ctx.fake.data.issues.push(makeIssue(`search-${n}`, 'team-a', 'open-a', 'person', 'person'));
  const browser = await require('./helpers/linear-setup').browserServer(t, ctx);
  const query = new URLSearchParams(project);
  let view = (await browser.route(`/linear-setup?${query}`)).body.job; assert.equal(view.new_items, 1);
  const compared = await browser.route('/linear-setup/compare-new', { method: 'POST', body: { ...project, id: saved.id } }); assert.equal(compared.status, 200);
  const disk = JSON.parse(await fs.readFile(path.join(ctx.hub.stateDir, 'linear', 'setups.json'), 'utf8'));
  assert.equal(disk.projects[JSON.stringify(['hub', '/project'])].job.rows.length, 2);
  view = (await browser.route(`/linear-setup?${query}`)).body.job;
  assert.equal(view.state, 'comparing'); assert.equal(view.rows.find(row => row.item === 'one').action, 'leave'); assert.equal(view.rows.length, 2);
  query.set('query', 'search-');
  const first = await browser.route(`/linear-setup/issues?${query}`); assert.equal(first.status, 200); assert.equal(first.body.items.length, 50); assert(first.body.next);
  query.set('after', first.body.next);
  const second = await browser.route(`/linear-setup/issues?${query}`); assert.equal(second.status, 200); assert.equal(second.body.items.length, 2); assert.equal(second.body.next, null);
});

test('row recheck follows real board links, archives and Linear issue changes', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  for (const name of ['source', 'other', 'removed', 'gained', 'opened']) await idea(ctx, name);
  const makeIssue = require('./helpers/linear-board').issue;
  ctx.fake.data.issues.push(makeIssue('candidate', 'team-a', 'open-a', 'person', 'person'), makeIssue('gained-issue', 'team-a', 'open-a', 'person', 'person'));
  const saved = await start(ctx), api = ctx.hub.linearSetup, projectKey = await key(ctx);
  await api.saveRow({ ...project, id: saved.id, item: 'source', row_rev: 1, action: 'link', issue: 'candidate' });
  let current = await job(ctx), row = current.rows.find(value => value.item === 'source');
  assert.equal(await items.checkRow(api, projectKey, current, row), null);
  const raw = ctx.fake.data.issues.find(value => value.id === 'candidate'); raw.state = { id: 'done-a' };
  assert.deepEqual(await items.checkRow(api, projectKey, current, row), { status: 'skipped', text: 'ABC-candidate is no longer open in Alpha.' });
  ctx.fake.data.states.push({ id: 'new-done', name: 'New done', type: 'completed', position: 9, team: { id: 'team-a' } });
  raw.state = { id: 'new-done' };
  assert.deepEqual(await items.checkRow(api, projectKey, current, row), { status: 'skipped', text: 'ABC-candidate is no longer open in Alpha.' });
  raw.state = { id: 'open-a' }; raw.team = { id: 'team-b' };
  assert.deepEqual(await items.checkRow(api, projectKey, current, row), { status: 'skipped', text: 'ABC-candidate is no longer open in Alpha.' });
  raw.team = { id: 'team-a' };
  const index = ctx.fake.data.issues.indexOf(raw); ctx.fake.data.issues.splice(index, 1);
  assert.deepEqual(await items.checkRow(api, projectKey, current, row), { status: 'skipped', text: 'ABC-candidate is no longer open in Alpha.' });
  ctx.fake.data.issues.splice(index, 0, raw);
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'other', issue: 'candidate' });
  assert.deepEqual(await items.checkRow(api, projectKey, current, row), { status: 'skipped', text: 'ABC-candidate is already linked to other.' });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'gained', issue: 'gained-issue' });
  assert.deepEqual(await items.checkRow(api, projectKey, current, current.rows.find(value => value.item === 'gained')), { status: 'done', text: 'Already has ABC-gained-issue.' });
  await api.saveRow({ ...project, id: saved.id, item: 'opened', row_rev: 1, action: 'drop' });
  current = await job(ctx);
  await ctx.hub.openStub('opened');
  assert.deepEqual(await items.checkRow(api, projectKey, current, current.rows.find(value => value.item === 'opened')), { status: 'skipped', text: 'This idea was opened, so it was kept.' });
  await ctx.hub.archive('removed', 'user');
  assert.deepEqual(await items.checkRow(api, projectKey, current, current.rows.find(value => value.item === 'removed')), { status: 'skipped', text: 'This item is no longer on the board.' });
});

test('link rechecks items added while its Linear read is in flight', async t => {
  const ctx = await setup(t); await idea(ctx, 'source'); const saved = await start(ctx);
  const api = ctx.hub.linearSetup, projectKey = await key(ctx);
  const makeIssue = require('./helpers/linear-board').issue;
  ctx.fake.data.issues.push(makeIssue('race', 'team-a', 'open-a', 'person', 'person'));
  let release, entered;
  const locked = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const holding = api.store.change(projectKey, async () => { entered(); await gate; return require('../app/linear-setup/store').Store.NO_CHANGE; });
  await deadline(locked);
  const previous = ctx.fake.requests('WorkflowStates').length;
  const pending = api.saveRow({ ...project, id: saved.id, item: 'source', row_rev: 1, action: 'link', issue: 'race' });
  try {
    await until(() => ctx.fake.requests('WorkflowStates').length > previous);
    await idea(ctx, 'new-item');
    await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'new-item', issue: 'race' });
  } finally { release(); }
  await holding;
  await assert.rejects(pending, { status: 409, message: 'This issue is already in use.' });
});

test('turning the board on after a person change replaces the previous job', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); const saved = await start(ctx), api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: saved.id, item: 'idea', row_rev: 1, action: 'leave' });
  await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev }); await api.pause({ ...project, id: saved.id });
  let settings = await boardRoute(ctx, 'GET', 'settings');
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
  ctx.fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  await signIn(ctx);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
  assert.notEqual((await job(ctx)).id, saved.id);
});

test('page and tick share a single refresh for the same project', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const api = ctx.hub.linearSetup, projectKey = await key(ctx);
  const original = boards.getLocalBoard;
  let release, entered;
  const locked = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  boards.getLocalBoard = async (...args) => { entered(); await gate; return original(...args); };
  try {
    const first = api.refresh(projectKey); await deadline(locked);
    const second = api.refresh(projectKey, { share: true }); assert.equal(first, second);
    release(); await Promise.all([first, second]);
  } finally { release(); boards.getLocalBoard = original; }
});

test('setup view reflects the project lead setting even without a job', async t => {
  const ctx = await setup(t);
  const settings = require('../app/settings');
  await settings.update(ctx.hub, value => { value.project_leads = 'off'; });
  assert.equal((await ctx.hub.linearSetup.view(project)).project_leads, false);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  assert.equal((await ctx.hub.linearSetup.view(project)).project_leads, true);
});

test('can_resume and scope change on a refused stopped job, plus new items on a finished job', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea-one');
  const saved = await start(ctx);
  await edit(ctx, draft => {
    draft.state = 'stopped'; draft.approved_at = '2026-01-01T00:00:00.000Z';
    draft.reason = 'Linear refused this issue. Then resume.';
    draft.rows[0].result = { status: 'refused', text: 'Linear refused this issue.', at: draft.approved_at };
  });
  let view = await ctx.hub.linearSetup.view(project);
  assert.equal(view.job.can_resume, true);
  assert.equal(view.job.reason, 'Linear refused this issue. Then resume.');
  let settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  view = await ctx.hub.linearSetup.view(project);
  assert.equal(view.job.id, saved.id);
  assert.equal(view.job.state, 'stopped');
  assert.equal(view.job.can_resume, false);
  assert.equal(view.job.reason, 'The board now follows something else in Linear. Start again to compare with it.');
  settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
  await edit(ctx, draft => { draft.state = 'finished'; draft.finished_at = '2026-01-01T00:00:01.000Z'; draft.rows[0].result = { status: 'done', text: 'Done.', at: draft.finished_at }; });
  await idea(ctx, 'idea-added-later');
  view = await ctx.hub.linearSetup.view(project);
  assert.equal(view.job.new_items, 1);
});

test('finished setup counts new items in view and tick does not list the board', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea-one');
  await start(ctx);
  await edit(ctx, draft => {
    draft.state = 'finished';
    draft.approved_at = draft.finished_at = '2026-01-01T00:00:00.000Z';
    draft.rows[0].result = { status: 'done', text: 'Done.', at: draft.finished_at };
  });
  await idea(ctx, 'idea-added-later');
  const origList = boards.getLocalBoard;
  let reads = 0;
  boards.getLocalBoard = async (...args) => { reads++; return origList(...args); };
  try {
    await ctx.hub.linearSetup.tick();
    assert.equal(reads, 0);
    const view = await ctx.hub.linearSetup.view(project);
    assert.equal(reads, 1);
    assert.equal(view.job.new_items, 1);
    assert.equal('follow' in view, false);
    assert.equal(view.followed.id, 'team-a');
  } finally {
    boards.getLocalBoard = origList;
  }
});

test('stopped setup whose workspace changed gets the changed reason', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea-one');
  await start(ctx);
  await edit(ctx, draft => {
    draft.state = 'stopped';
    draft.approved_at = '2026-01-01T00:00:00.000Z';
    draft.reason = 'Linear refused this issue. Then resume.';
    draft.rows[0].result = { status: 'refused', text: 'Linear refused this issue.', at: draft.approved_at };
  });
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await key(ctx)] });
  ctx.fake.identity({ id: 'other', name: 'Other' }, { id: 'workspace-2', name: 'Other Workspace', urlKey: 'other' });
  await signIn(ctx);
  await ctx.hub.linearSetup.refresh(await key(ctx));
  const saved = await job(ctx);
  assert.equal(saved.state, 'stopped');
  assert.equal(saved.reason, 'The board now follows something else in Linear. Start again to compare with it.');
  const view = await ctx.hub.linearSetup.view(project);
  assert.equal(view.job.can_resume, false);
  assert.equal(view.job.reason, 'The board now follows something else in Linear. Start again to compare with it.');
});

test('start refuses comparing and ready jobs without losing edits, and replaces finished or stopped jobs', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea-one');
  const first = await start(ctx);
  await assert.rejects(start(ctx), { status: 409, message: 'A setup is already under way. Reload to see it.' });
  assert.equal((await job(ctx)).id, first.id);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: first.id, item: 'idea-one', row_rev: 1, action: 'leave', reason: 'User choice' });
  const ready = await job(ctx);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.rows[0].user_edited, true);
  await assert.rejects(start(ctx), { status: 409, message: 'A setup is already under way. Reload to see it.' });
  const kept = await job(ctx);
  assert.equal(kept.id, first.id);
  assert.equal(kept.rows[0].action, 'leave');
  assert.equal(kept.rows[0].reason, 'User choice');
  assert.equal(kept.rows[0].user_edited, true);
  await edit(ctx, draft => { draft.state = 'finished'; });
  const second = await start(ctx);
  assert.notEqual(second.id, first.id);
  await edit(ctx, draft => { draft.state = 'stopped'; });
  const third = await start(ctx);
  assert.notEqual(third.id, second.id);
});

test('turning the board on for a changed follow replaces a ready job, and Start does after a change while it is on', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea-one');
  const first = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveRow({ ...project, id: first.id, item: 'idea-one', row_rev: 1, action: 'leave' });
  assert.equal((await job(ctx)).state, 'ready');
  let settings = await boardRoute(ctx, 'GET', 'settings');
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } });
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  const second = await job(ctx);
  assert.notEqual(second.id, first.id);
  assert.equal(second.follow.id, 'team-b');
  await api.saveRow({ ...project, id: second.id, item: 'idea-one', row_rev: 1, action: 'leave' });
  assert.equal((await job(ctx)).state, 'ready');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
  assert.equal((await job(ctx)).id, second.id);
  await api.start(project);
  const third = await job(ctx);
  assert.notEqual(third.id, second.id);
  assert.equal(third.follow.id, 'team-a');
});

test('proposal reason of 200 characters saves while empty and 201 characters fail for that row only', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'ok-200'); await idea(ctx, 'empty-reason'); await idea(ctx, 'too-long');
  const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  const maxReason = 'r'.repeat(200);
  const result = await api.saveProposals({ ...project, id: saved.id, rows: [
    { item: 'ok-200', action: 'leave', reason: maxReason },
    { item: 'empty-reason', action: 'leave', reason: '' },
    { item: 'too-long', action: 'leave', reason: 'x'.repeat(201) }
  ] });
  assert.deepEqual(result.rows.map(row => row.saved), [true, false, false]);
  const current = await job(ctx);
  assert.equal(current.rows.find(row => row.item === 'ok-200').reason, maxReason);
  assert.equal(current.rows.find(row => row.item === 'empty-reason').action, null);
  assert.equal(current.rows.find(row => row.item === 'too-long').action, null);
});

test('item added in ready is only counted and untouched when setup finishes', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'existing');
  const saved = await start(ctx);
  const api = ctx.hub.linearSetup;
  await api.saveProposals({ ...project, id: saved.id, rows: [{ item: 'existing', action: 'leave', reason: 'Keep' }] });
  assert.equal((await job(ctx)).state, 'ready');
  await idea(ctx, 'added-later');
  await api.refresh(await key(ctx));
  const ready = await job(ctx);
  assert.equal(ready.new_items, 1);
  assert.equal(ready.rows.some(row => row.item === 'added-later'), false);
  await api.approve({ ...project, id: saved.id, rev: ready.rev });
  const finished = await require('./helpers/linear-setup').drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows.some(row => row.item === 'added-later'), false);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  assert.equal((await ctx.hub.thread('added-later')).archived, false);
  assert.equal((await ctx.hub.linearSetup.view(project)).job.new_items, 1);
});

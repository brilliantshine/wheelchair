'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const boards = require('../app/boards');
const items = require('../app/linear-setup/items');
const { setup, idea, key, job, edit, start, project, boardRoute, until, deadline, thread } = require('./helpers/linear-setup');

async function setActions(ctx, action = 'leave') {
  await edit(ctx, draft => { for (const row of draft.rows) row.action = action; });
}

test('start lists unlinked local items and counts linked items without reading Linear', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'idea-one'); await idea(ctx, 'idea-linked');
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'idea-linked', issue: 'first' });
  const before = ctx.fake.allRequests().length;
  const saved = await start(ctx);
  assert.deepEqual(saved.rows.map(row => row.item), ['idea-one']);
  assert.equal(saved.already_linked, 1);
  assert.equal(ctx.fake.allRequests().length, before);
  assert.deepEqual((await ctx.hub.linearSetup.view(project)).merge_targets, [{ item: 'idea-linked', title: 'idea-linked' }]);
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
    assert.equal(newListing.already_linked, 2); assert(!newListing.rows.some(row => row.item === 'pending'));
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
  await edit(ctx, draft => { draft.approved_at = '2026-01-01T00:00:00Z'; });
  await ctx.hub.linearBoard.addLabel(project, { id: 'bug-label', name: 'Bugs', team_id: null });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).labels.length, 2);
});
async function signIn(ctx) {
  const startAuth = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(startAuth.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  return ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
}

test('off and sign-out pause running jobs while unapproved jobs retain their state and hold', async t => {
  const ctx = await setup(t); await idea(ctx, 'idea'); await start(ctx);
  const follow = { kind: 'team', id: 'team-a' };
  await edit(ctx, draft => { draft.state = 'running'; draft.approved_at = '2026-01-01T00:00:00Z'; });
  let settings = await boardRoute(ctx, 'GET', 'settings');
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'paused');
  assert.equal((await ctx.hub.linearSetup.view(project)).hold, 'linear-off');
  await edit(ctx, draft => { draft.state = 'comparing'; draft.approved_at = null; });
  await ctx.hub.linearSetup.refresh(await key(ctx)); assert.equal((await job(ctx)).state, 'comparing');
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
  const ctx = await setup(t); await idea(ctx, 'idea');
  let settings = await boardRoute(ctx, 'GET', 'settings');
  const follow = { kind: 'team', id: 'team-a' };
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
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

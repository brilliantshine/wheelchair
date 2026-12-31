'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyEntry, emptyRun } = require('../app/linear-board/store');
const { scope, ensureRun } = require('../app/linear-updates/runs');
const { accept } = require('../app/linear-updates/card');

function fixture() {
  const entry = emptyEntry({ machine: 'hub', path: '/project' });
  entry.on = true;
  entry.updates.since = '2026-01-01T00:00:00Z';
  const thread = { id: 't', machine: 'hub', project: '/project', sessions: [{ role: 'lead', created_at: '2026-02-01T00:00:00Z' }] };
  const hub = { linearBoard: { project: async () => ({ key: 'x' }), store: { change: async (_, fn) => fn(entry) } } };
  return { entry, thread, hub };
}

test('scope follows start time and keeps existing runs after switching back on', () => {
  const { entry, thread } = fixture();
  assert.equal(scope(entry, thread), 'saved');
  thread.sessions[0].created_at = '2025-01-01T00:00:00Z';
  assert.equal(scope(entry, thread), 'out-of-scope');
  entry.updates.runs.t = { 1: emptyRun() };
  assert.equal(scope(entry, thread), 'saved');
  thread.handed_off = {};
  assert.equal(scope(entry, thread), 'out-of-scope');
  thread.handed_off = null;
  thread.assistant = true;
  assert.equal(scope(entry, thread), 'out-of-scope');
  entry.on = false;
  assert.equal(scope(entry, thread), 'off');
});

test('card acceptance checks credentials and saves only supplied teammate text', async () => {
  const { entry, thread, hub } = fixture();
  await assert.rejects(accept(hub, thread, { title: 'sk-' + 'Ab12Cd34Ef56Gh78Ij90Kl12Mn34' }), { status: 422 });
  assert.deepEqual(entry.updates.runs, {});
  assert.deepEqual(await accept(hub, thread, { title: 'Public title', summary: 'Public summary' }), { ok: true, linear: 'saved' });
  assert.equal(entry.updates.runs.t[1].text.title, 'Public title');
  assert.equal(entry.updates.runs.t[1].summary, 'Public summary');
  entry.updates.runs.t[1].create_refused = true;
  await accept(hub, thread, { title: 'Public title' });
  assert.equal(entry.updates.runs.t[1].create_refused, true);
  await accept(hub, thread, { title: 'Another title' });
  assert.equal(entry.updates.runs.t[1].create_refused, false);
});

test('a later run keeps the earlier link and follows its issue', () => {
  const { entry, thread } = fixture();
  entry.links.t = { issue_id: 'old' };
  entry.issues.old = { record: { url: 'https://example.invalid/old' } };
  entry.updates.runs.t = { 1: { ...emptyRun(), issue_id: 'old' } };
  thread.round = { n: 2, started_at: '2026-03-01T00:00:00Z' };
  const run = ensureRun(entry, thread);
  assert.equal(entry.links.t.issue_id, 'old');
  assert.equal(entry.updates.runs.t[1].issue_id, 'old');
  assert.equal(run.suffix, 'Follows https://example.invalid/old');
});

test('the hub reserves one issue from the lead text', async t => {
  const { linkedSetup, boardRoute, until, thread: addThread, project } = require('./helpers/linear-board');
  const ctx = await linkedSetup(t);
  const owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2020-01-01T00:00:00Z'; });
  const thread = await addThread(ctx, 'new-run', { sessions: [{ role: 'lead', created_at: '2026-01-01T00:00:00Z', live: false }], cards: [] });
  await accept(ctx.hub, thread, { title: 'Public title' });
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await accept(ctx.hub, thread, { summary: 'Public summary', description: '' });
  await ctx.hub.linearUpdates.tick();
  await until(() => ctx.fake.requests('CreateIssue').length === 1);
  const request = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(request.title, 'Public title');
  assert.match(request.description, /Public summary/);
  assert.match(request.description, /Written by an agent in Wheelchair/);
  await ctx.hub.linearUpdates.tick();
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal((await boardRoute(ctx, 'GET', 'settings')).new_issues, true);
});

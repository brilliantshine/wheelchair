'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { setup, linkedSetup, boardRoute, project, ORIGIN } = require('./helpers/linear-board');

test('turned-on hook runs after the settings route saves, only for off-to-on saves', async t => {
  const ctx = await setup(t);
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  const board = ctx.hub.linearBoard, calls = [];
  board.onTurnedOn(async value => { calls.push({ value, settings: await board.settings(project) }); });
  const follow = { kind: 'team', id: 'team-a' };
  await boardRoute(ctx, 'GET', 'settings');
  await board.sync.tick();
  assert.equal(calls.length, 0);
  let result = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].value, project);
  assert.equal(calls[0].settings.on, true);
  result = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: result.rev, on: true, follow });
  result = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: result.rev, on: false, follow });
  await boardRoute(ctx, 'GET', 'settings?read=1');
  await board.sync.tick();
  assert.equal(calls.length, 1);
  board.onTurnedOn(() => { throw Error('private data'); });
  result = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: result.rev, on: true, follow });
  assert.equal(result.on, true);
  assert.equal(calls.length, 2);
});

test('turning on after switching workspaces fires the hook despite the saved flag', async t => {
  const ctx = await linkedSetup(t), board = ctx.hub.linearBoard, calls = [];
  board.onTurnedOn(value => calls.push(value));
  const other = ctx.fake.workspace({ id: 'other-space', name: 'Other', urlKey: 'other', clientId: 'other-client', person: { id: 'other', name: 'Other' } });
  require('./helpers/linear-service').seedBoardWorkspace(other);
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/other' }, client_id: 'other-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  const key = JSON.stringify(['hub', '/project']);
  const req = Readable.from([Buffer.from(JSON.stringify({ project: { machine: 'hub', path: '/project' }, from: 'workspace', workspace_id: 'other-space', waiting: 0 }))]);
  req.method = 'PUT'; req.headers = { origin: ORIGIN };
  let status;
  await require('../app/linear/routes').handle(ctx.hub, req, {}, new URL(ORIGIN), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
  assert.equal((await board.settings(project)).on, false);
  const saved = await board.store.get(key);
  assert.equal(saved.on, true);
  const result = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: saved.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
  assert.equal(result.on, true);
  assert.deepEqual(calls, [project]);
});

test('turned-off hooks run after save, are awaited and failures do not fail the save', async t => {
  const ctx = await linkedSetup(t), board = ctx.hub.linearBoard, calls = [];
  board.onTurnedOff(async input => { calls.push({ input, on: (await board.settings(project)).on }); });
  board.onTurnedOff(() => { throw Error('private data'); });
  let settings = await boardRoute(ctx, 'GET', 'settings');
  const follow = { kind: 'team', id: 'team-a' };
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  assert.equal(settings.on, false);
  assert.deepEqual(calls, [{ input: project, on: false }]);
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  assert.equal(calls.length, 1);
});

'use strict';

async function machineRoute(ctx, route, value) {
  const { Readable } = require('node:stream');
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = 'POST'; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../../app/routes').handle(ctx.hub, req, response, new URL(`http://127.0.0.1:4567/wheelchair/api/machine/${route}`), true);
  return { status, body };
}

async function liveThread(ctx, id, extra = {}) {
  const { thread } = require('./linear-board');
  return thread(ctx, id, { sessions: [{ name: `${id}-lead`, role: 'lead', created_at: '2026-01-01T00:00:00Z', live: true }], ...extra });
}

function postIssue(ctx, id, fields) {
  return machineRoute(ctx, 'cards', { thread_id: id, session: `${id}-lead`, kind: 'issue', ...fields });
}

async function enabled(t, options) {
  const { linkedSetup, project, until } = require('./linear-board');
  const ctx = await linkedSetup(t, options), owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2025-01-01T00:00:00Z'; });
  // A board read still under way would put back the values a test is about to change.
  await until(() => !owner.sync.running.size);
  return { ctx, owner, item };
}

async function signOut(ctx, item) {
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [item.key] });
}

async function signIn(ctx) {
  const start = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
}

module.exports = { machineRoute, liveThread, postIssue, enabled, signOut, signIn };

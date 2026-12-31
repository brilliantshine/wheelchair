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
  const { linkedSetup, project } = require('./linear-board');
  const ctx = await linkedSetup(t, options), owner = ctx.hub.linearBoard, item = await owner.project(project);
  await owner.store.change(item.key, draft => { draft.updates.since = '2025-01-01T00:00:00Z'; });
  return { ctx, owner, item };
}


module.exports = { machineRoute, liveThread, postIssue, enabled };

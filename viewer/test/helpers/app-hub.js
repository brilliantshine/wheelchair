'use strict';

const assert = require('node:assert/strict');
const { api, close, machinePost, setup, waitForHubEffect } = require('./app.js');

function waitForSubmitted(context, name, count = 1) {
  return waitForHubEffect(() => context.machine.sessions.get(name)?.submits?.length >= count, `${count} machine submits for ${name}`);
}

async function withContext(work, options = {}) {
  const context = await setup(options);
  try {
    await work(context);
  } finally {
    await close(context);
  }
}

async function createThread(context, input = {}) {
  const balancing = await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: [input.cli === 'claude' ? 'claude' : 'gpt'] } });
  assert.equal(balancing.status, 200, `PUT /settings/balancing failed (${balancing.status}): ${JSON.stringify(balancing.body)}`);
  const result = await api(context, '/threads', {
    method: 'POST',
    body: { project: '/tmp/project', cli: 'codex', ...input },
  });
  assert.equal(result.status, 201, `POST /threads failed (${result.status}): ${JSON.stringify(result.body)}`);
  assert.ok(result.body?.id && Array.isArray(result.body.sessions) && result.body.sessions.length > 0,
    `POST /threads returned incomplete thread (${result.status}): id=${result.body?.id}, sessions=${Array.isArray(result.body?.sessions) ? result.body.sessions.length : typeof result.body?.sessions}`);
  return result.body;
}

async function startSublead(context, made, lead, attempt = 'build-1') {
  const result = await machinePost(context, '/machine/session', {
    calling_session: lead.name,
    action: 'start',
    role: 'sub-lead',
    cli: 'codex',
    attempt_id: attempt,
  });
  assert.equal(result.status, 200);
  return result.body.session;
}

async function startVerifier(context, made) {
  const result = await machinePost(context, '/machine/session', {
    calling_session: made.sessions[0].name, action: 'start', role: 'verifier', provider: 'gpt', attempt_id: 'v-1',
  });
  return result.body.session;
}

module.exports = {
  waitForSubmitted,
  withContext,
  createThread,
  startSublead,
  startVerifier,
};

'use strict';

// App-server test setup: an isolated hub state directory and fake local machine service.
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir, startServer } = require('./server.js');
const { startMachine } = require('./app-machine.js');
const { fetchTextWithTimeout } = require('../../../test-support/http-teardown.js');

async function setup(options = {}) {
  const state = await makeDir('app-state-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  try {
    const machines = {
      hub: {
        name: 'hub',
        address: '127.0.0.1',
        port: machine.port,
        secret: machine.secret,
      },
    };
    await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify(machines));
    const server = await startServer({ stateDir: state, allowReset: Boolean(options.allowReset), env: { ...options.env, WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    const baseState = state;
    let run = 0;
    const ctx = { machine, server, state, baseState, models, modelsCache };
    ctx.reset = async () => {
      const nextStateDir = path.join(baseState, `run-${++run}`);
      await fs.mkdir(nextStateDir);
      await fs.writeFile(path.join(nextStateDir, 'machines.json'), JSON.stringify(machines));
      await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
      await fs.rm(models, { force: true });
      ctx.state = await server.reset({ stateDir: nextStateDir });
      machine.reset();
    };
    return ctx;
  } catch (error) {
    await machine.stop().catch(() => {});
    throw error;
  }
}

async function close(context) {
  try {
    await context.server.stop();
  } finally {
    await context.machine.stop();
  }
}

async function api(context, route, options = {}) {
  const method = options.method || 'GET';
  const headers = {};
  if (options.secret) headers['x-wheelchair-machine-secret'] = options.secret;
  else {
    headers['x-graph-token'] = context.server.token;
    if (method !== 'GET') headers.origin = new URL(context.server.url).origin;
  }
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const url = new URL(`${context.server.url}/api${route}`);
  if (method === 'GET') url.searchParams.set('token', context.server.token);
  const { response, text } = await fetchTextWithTimeout(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  }, options.timeoutMs ?? 15_000);
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch (error) {
      throw new Error(`${method} ${route} returned non-JSON (${response.status}): ${text.slice(0, 500)}`, { cause: error });
    }
  }
  return { status: response.status, body };
}

async function thread(context, input = {}) {
  const balancing = await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: [input.cli === 'claude' ? 'claude' : 'gpt'] } });
  if (balancing.status !== 200) {
    throw new Error(`PUT /settings/balancing failed (${balancing.status}): ${JSON.stringify(balancing.body)}`);
  }
  const result = await api(context, '/threads', {
    method: 'POST',
    body: { project: '/tmp/project', cli: 'codex', ...input },
  });
  if (result.status !== 201 || !result.body?.id || !Array.isArray(result.body.sessions) || (!input.stub && !result.body.sessions.length)) {
    throw new Error(`POST /threads failed (${result.status}): ${JSON.stringify(result.body)}`);
  }
  return result.body;
}

function machinePost(context, route, body) {
  return api(context, route, { method: 'POST', secret: context.machine.secret, body });
}

function event(context, threadId, session, type, extra = {}) {
  return machinePost(context, '/machine/events', {
    thread_id: threadId,
    session,
    type,
    ...extra,
  });
}

function card(context, threadId, session, value) {
  return machinePost(context, '/machine/cards', {
    thread_id: threadId,
    session,
    ...value,
  });
}

module.exports = { api, card, close, event, machinePost, setup, thread };

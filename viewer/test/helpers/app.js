'use strict';

// App-server test setup: an isolated hub state directory and fake local machine service.
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir, startServer } = require('./server.js');
const { REPO_HEAD, startMachine } = require('./app-machine.js');
const { fetchTextWithTimeout } = require('../../../test-support/http-teardown.js');

async function setup(options = {}) {
  const state = await makeDir('app-state-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine('machine-test-secret', options.machine);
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
    const server = await startServer({ stateDir: state, allowReset: Boolean(options.allowReset), env: { WHEELCHAIR_CODE_VERSION: REPO_HEAD, ...options.env, WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    const baseState = state;
    let run = 0;
    const ctx = { machine, server, state, baseState, models, modelsCache };
    ctx.reset = async () => {
      const nextStateDir = path.join(baseState, `run-${++run}`);
      await fs.mkdir(nextStateDir);
      const resetCache = async () => {
        const current = await fs.readFile(modelsCache, 'utf8').catch(() => null);
        if (current !== '{"models":[]}') await fs.writeFile(modelsCache, '{"models":[]}');
      };
      await Promise.all([
        fs.writeFile(path.join(nextStateDir, 'machines.json'), JSON.stringify(machines)),
        resetCache(),
        fs.rm(models, { force: true }),
        fs.rm(`${models}.v2`, { force: true }),
        fs.rm(path.join(baseState, 'agy-models.json'), { force: true }),
        fs.rm(path.join(baseState, 'agy-models.json.failed'), { force: true }),
      ]);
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

function sharedSetup(options = {}) {
  const { after } = require('node:test');
  let ctx = null;
  let used = false;
  const dispose = async () => {
    if (!ctx) return;
    const current = ctx;
    ctx = null;
    used = false;
    await close(current);
  };
  after(dispose);
  async function acquire(perTestOptions) {
    if (perTestOptions !== undefined) {
      throw new Error('sharedSetup().setup() does not accept per-test options; use setup() instead');
    }
    if (!ctx) {
      ctx = await setup({ ...options, allowReset: true });
      used = true;
      return ctx;
    }
    if (used) {
      try {
        await ctx.reset();
      } catch {
        await dispose().catch(() => {});
        ctx = await setup({ ...options, allowReset: true });
      }
    }
    used = true;
    return ctx;
  }
  async function release(context) {
    if (context && context !== ctx) await close(context);
  }
  return { setup: acquire, close: release, dispose };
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
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function thread(context, input = {}) {
  await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: [input.cli === 'claude' ? 'claude' : 'gpt'] } });
  const result = await api(context, '/threads', {
    method: 'POST',
    body: { project: '/tmp/project', cli: 'codex', ...input },
  });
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

async function waitForHubEffect(check, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

module.exports = { api, card, close, event, machinePost, setup, sharedSetup, thread, waitForHubEffect };

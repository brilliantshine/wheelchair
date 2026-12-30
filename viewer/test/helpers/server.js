'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
require('./isolate-models');
const { makeTemp, trackChild } = require('../../../test-support/run-dir');
const { fetchTextWithTimeout } = require('../../../test-support/http-teardown');

const ROOT = path.resolve(__dirname, '../../..');
const FIXTURES = path.join(ROOT, 'viewer/test/fixtures');

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function makeDir(prefix = 'server-') {
  return makeTemp(prefix);
}

async function fixture(name) {
  return fs.readFile(path.join(FIXTURES, name));
}

async function stage(ctx, name, target = name) {
  const destination = path.join(ctx.graphDir, target);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, await fixture(name));
  return destination;
}

function waitForLine(child, startupTimeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let output = '';
    let errors = '';
    const cleanup = () => {
      clearTimeout(timeout);
      child.stdout?.removeListener('data', onStdout);
      child.stderr?.removeListener('data', onStderr);
      child.removeListener('error', onError);
      child.removeListener('close', onClose);
    };
    const onStdout = (chunk) => {
      output += chunk;
      const line = output.split(/\r?\n/).find((value) => /^https?:\/\//.test(value));
      if (line && !settled) {
        settled = true;
        cleanup();
        // Continue draining child output after readiness without retaining it in memory.
        child.stdout?.resume();
        child.stderr?.resume();
        resolve(line);
      }
    };
    const onStderr = (chunk) => { errors += chunk; };
    const onError = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      error.startupStderr = errors;
      reject(error);
    };
    // 'close' waits for stderr to drain, so the clash message is in `errors` when we decide.
    const onClose = (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const error = new Error(`server exited before ready (${code ?? signal}): ${errors}`);
      error.startupStderr = errors;
      reject(error);
    };
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`server did not print its URL: ${errors}`));
    }, startupTimeoutMs);
    if (typeof timeout.unref === 'function') timeout.unref();
    child.stdout?.on('data', onStdout);
    child.stderr?.on('data', onStderr);
    child.once('error', onError);
    child.once('close', onClose);
  });
}

function trackChildExit(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      child.removeListener('error', done);
      child.removeListener('exit', done);
      child.removeListener('close', done);
      resolve();
    };
    child.once('error', done);
    child.once('exit', done);
    child.once('close', done);
  });
}

async function waitForExitBounded(child, exitPromise, graceMs = 1500) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  let timer;
  try {
    await Promise.race([
      exitPromise,
      new Promise((resolve) => {
        timer = setTimeout(resolve, graceMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function stopChild(child, exitPromise, termGraceMs = 1500, killGraceMs = 1500) {
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) {
    try { child.kill('SIGTERM'); } catch {}
    await waitForExitBounded(child, exitPromise, termGraceMs);
  }
  if (child.exitCode === null && child.signalCode === null) {
    try { child.kill('SIGKILL'); } catch {}
    await waitForExitBounded(child, exitPromise, killGraceMs);
  }
  child.stdout?.destroy();
  child.stderr?.destroy();
}

async function startServer({ open, cacheRoot, stateDir, port, env, cwd = ROOT, nextPort = freePort, allowReset = false, startupTimeoutMs = 5000, nodeArgs = [], captureOutput = false } = {}) {
  const root = cacheRoot || await makeDir();
  // One writer per state directory. Explicit reuse is for sequential restart tests only.
  const chosenStateDir = stateDir || await makeDir('server-state-');
  const graphDir = path.join(root, 'graphs');
  await fs.mkdir(graphDir, { recursive: true });
  // No test server runs the real `agy` or reads the real ~/.wheelchair, unless its caller says so.
  const childEnv = { ...process.env, ...env };
  if (env?.WHEELCHAIR_AGY === undefined) childEnv.WHEELCHAIR_AGY = '';
  if (env?.WHEELCHAIR_MODELS === undefined) childEnv.WHEELCHAIR_MODELS = path.join(chosenStateDir, 'models');
  const graphPath = open || path.join(graphDir, 'canonical.json');
  const initialGraph = await fs.readFile(graphPath).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  let chosenPort; let child; let exitPromise; let token; let output;
  for (let attempt = 0; attempt < 5; attempt++) {
    chosenPort = port === undefined ? await nextPort() : port;
    const args = [...nodeArgs, 'viewer/server.js', '--port', String(chosenPort), '--cache-root', root, '--open', graphPath];
    args.push('--state-dir', chosenStateDir);
    if (allowReset) args.push('--allow-test-reset');
    child = spawn(process.execPath, args, {
      cwd,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    output = '';
    if (captureOutput) {
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { output += chunk; });
    }
    exitPromise = trackChildExit(child);
    trackChild(child);
    try {
      await waitForLine(child, startupTimeoutMs);
      token = (await fs.readFile(path.join(root, '.token'), 'utf8')).trim();
      assert.ok(token, 'server writes a token');
      break;
    } catch (error) {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      } catch {}
      await waitForExitBounded(child, exitPromise, 1500);
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (port !== undefined || attempt === 4 || !/Refused to use a port held by a process it cannot identify|EADDRINUSE/.test(error.startupStderr || '')) throw error;
    }
  }
  return {
    root, stateDir: chosenStateDir, graphDir, graphPath, port: chosenPort, child, url: `http://127.0.0.1:${chosenPort}/wheelchair`,
    token, output: () => output,
    async reset(options = {}) {
      const headers = { 'x-graph-token': token, origin: `http://127.0.0.1:${chosenPort}` };
      const body = options.stateDir === undefined ? undefined : JSON.stringify({ stateDir: options.stateDir });
      if (body !== undefined) headers['content-type'] = 'application/json';
      const { response, text } = await fetchTextWithTimeout(
        `http://127.0.0.1:${chosenPort}/wheelchair/api/_test/reset`,
        { method: 'POST', headers, body },
        options.timeoutMs ?? 15_000,
      );
      if (!response.ok) throw new Error(`reset failed (${response.status}): ${text}`);
      if (initialGraph === null) await fs.rm(graphPath, { force: true });
      else { await fs.mkdir(path.dirname(graphPath), { recursive: true }); await fs.writeFile(graphPath, initialGraph); }
      return JSON.parse(text).stateDir;
    },
    async stop({ leaveLock = false } = {}) {
      await stopChild(child, exitPromise);
      if (!leaveLock) await fs.unlink(path.join(root, '.server')).catch(() => {});
    },
  };
}

async function request(
  ctx,
  route,
  { method = 'GET', graphPath = ctx.graphPath, body, token = ctx.token, origin = true, timeoutMs = 15_000, signal } = {},
) {
  const url = new URL(`${ctx.url}${route.startsWith('/wheelchair') ? route.slice('/wheelchair'.length) : route}`);
  if (method === 'GET' && token !== undefined) url.searchParams.set('token', token);
  if (graphPath !== undefined) url.searchParams.set('path', graphPath);
  const headers = {};
  if (method === 'PUT') {
    headers['content-type'] = 'application/json';
    if (token !== undefined) headers['x-graph-token'] = token;
    if (origin) headers.origin = typeof origin === 'string' ? origin : new URL(ctx.url).origin;
  }
  const { response, text } = await fetchTextWithTimeout(url, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal,
  }, timeoutMs);
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: response.status, body: json, headers: response.headers };
}

async function getGraph(ctx, graphPath = ctx.graphPath) {
  const result = await request(ctx, '/graph', { graphPath });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

async function put(ctx, route, graph, hash, graphPath = ctx.graphPath, options = {}) {
  return request(ctx, route, { method: 'PUT', graphPath, body: { hash, graph }, ...options });
}

function copy(value) { return structuredClone(value); }
function sha256(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }

async function withServer(options, work) {
  const ctx = await startServer(options);
  try { return await work(ctx); } finally { await ctx.stop(); }
}

module.exports = {
  ROOT,
  FIXTURES,
  copy,
  fixture,
  freePort,
  getGraph,
  makeDir,
  put,
  request,
  sha256,
  stage,
  startServer,
  withServer,
};

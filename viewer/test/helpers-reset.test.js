'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startWorld } = require('./helpers/app-threads-world');
const { api } = require('./helpers/app');
const { fixture, getGraph, makeDir, put, startServer } = require('./helpers/server');

const seed = (ctx) => ({ hub: { name: 'hub', address: '127.0.0.1', port: ctx.machine.port, secret: ctx.machine.secret } });

test('three resets isolate a world on the same server', async (t) => {
  const ctx = await startWorld({ allowReset: true }); t.after(() => ctx.close());
  const pid = ctx.server.child.pid;
  const defaults = (await api(ctx, '/settings')).body.balancing;
  for (let n = 1; n <= 3; n++) {
    const made = await ctx.make();
    await ctx.post(made.id, { kind: 'idea', bullets: [{ id: 'one', text: 'Before reset' }] });
    await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    ctx.machine.startOk = false; ctx.machine.status.codex.logged_in = false;
    ctx.machine.planReplies.read = { value: 1 }; ctx.machine.uploadsDir = '/tmp/changed';
    await fs.writeFile(ctx.models, 'dirty'); await fs.writeFile(ctx.modelsCache, 'dirty');
    await ctx.reset();
    assert.equal(ctx.server.child.pid, pid); assert.equal(ctx.server.child.exitCode, null);
    assert.equal(ctx.state, path.join(ctx.baseState, `run-${n}`));
    assert.equal(ctx.lead(made.id), undefined);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(ctx.state, 'machines.json'))), seed(ctx));
    assert.deepEqual(JSON.parse(await fs.readFile(ctx.modelsCache)), { models: [] });
    await assert.rejects(fs.stat(ctx.models), { code: 'ENOENT' });
    assert.equal(ctx.machine.calls.length, 0); assert.equal(ctx.machine.sessions.size, 0);
    assert.equal(ctx.machine.startOk, true); assert.equal(ctx.machine.status.codex.logged_in, true);
    assert.deepEqual(ctx.machine.planReplies, {}); assert.equal(ctx.machine.uploadsDir, null);
    assert.equal((await api(ctx, '/threads')).body.threads.length, 0);
    assert.deepEqual((await api(ctx, '/settings')).body.balancing, defaults);
  }
});

test('requests queued during reset use the pre-seeded machine', async (t) => {
  const ctx = await startWorld({ allowReset: true }); t.after(() => ctx.close());
  ctx.machine.projectToolsReplies.read = { status: 200, body: { ok: true }, delay: 300 };
  const active = api(ctx, '/project-tools/read', { method: 'POST', body: { path: '/project' } });
  while (!ctx.machine.calls.some(call => call.path === '/v1/project-tools/read')) await new Promise(r => setTimeout(r, 5));
  const resetting = ctx.reset();
  await new Promise(r => setTimeout(r, 80));
  const queued = api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
  assert.equal((await active).status, 200);
  await resetting;
  assert.equal((await queued).status, 201);
  const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'machines.json')));
  assert.deepEqual({ ...saved.hub, last_seen: undefined }, { ...seed(ctx).hub, last_seen: undefined });
});

test('reset restores graph presence and registration', async (t) => {
  const root = await makeDir('graph-baseline-');
  const baseline = await fixture('canonical.json');
  for (const exists of [false, true]) {
    const cacheRoot = path.join(root, String(exists));
    await fs.mkdir(path.join(cacheRoot, 'graphs'), { recursive: true });
    const graphPath = path.join(cacheRoot, 'graphs', 'canonical.json');
    if (exists) await fs.writeFile(graphPath, baseline);
    const server = await startServer({ open: graphPath, cacheRoot, allowReset: true });
    t.after(() => server.stop());
    await fs.writeFile(graphPath, 'changed');
    await server.reset();
    if (exists) assert.deepEqual(await fs.readFile(graphPath), baseline);
    else await assert.rejects(fs.stat(graphPath), { code: 'ENOENT' });
    const graph = JSON.parse(baseline);
    const hash = exists ? (await getGraph(server)).hash : '';
    const result = await put(server, '/graph', graph, hash);
    assert.equal(result.status, 200, JSON.stringify(result.body));
  }
});

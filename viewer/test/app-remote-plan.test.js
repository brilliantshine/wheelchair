'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setup, close, sharedSetup, thread, api, waitForHubEffect } = require('./helpers/app.js');
const { fetchTextWithTimeout } = require('../../test-support/http-teardown.js');

const shared = sharedSetup();

async function remoteContext(ctx) {
  const made = await thread(ctx);
  const machines = JSON.parse(await fs.readFile(path.join(ctx.state, 'machines.json')));
  machines.remote = { ...machines.hub, name: 'remote', port: ctx.machine.port }; machines.hub = { ...machines.hub, port: 1 };
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify(machines));
  const file = path.join(ctx.state, 'threads', `${made.id}.json`);
  const stored = JSON.parse(await fs.readFile(file)); stored.machine = 'remote'; stored.slug = 'example';
  await fs.writeFile(file, JSON.stringify(stored));
  return { ctx, made, file, stored };
}
test('remote document and ZIP use machine for live and archived threads, mapping failures', async () => {
  const { ctx, made, file, stored } = await remoteContext(await shared.setup());
  // An older machine lists MAP.md first; the app keeps its own order.
  ctx.machine.planReplies.list = { files: ['MAP.md', 'IDEA.md'], status: 'implementing' };
  ctx.machine.planReplies.read = { content: 'remote content' };
  for (const archived of [false, true]) {
    stored.archived = archived; await fs.writeFile(file, JSON.stringify(stored));
    assert.equal((await api(ctx, `/threads/${made.id}/doc?file=MAP.md`)).body.content, 'remote content');
    const res = await fetch(`${ctx.server.url}/api/threads/${made.id}/docs.zip?token=${ctx.server.token}`);
    assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'application/zip');
    const zip = Buffer.from(await res.arrayBuffer()).toString('latin1');
    assert.ok(zip.includes('MAP.md')); assert.ok(zip.indexOf('IDEA.md') !== -1 && zip.indexOf('IDEA.md') < zip.indexOf('MAP.md'));
  }
  stored.archived = false; await fs.writeFile(file, JSON.stringify(stored));
  let listed;
  for (const end = Date.now() + 5000; !listed?.length && Date.now() < end; await new Promise(resolve => setTimeout(resolve, 25))) listed = (await api(ctx, `/threads/${made.id}/chat`)).body.documents;
  assert.deepEqual(listed, ['IDEA.md', 'MAP.md']);
  ctx.machine.planReplies.read = { status: 404, body: { error: 'missing' } };
  assert.equal((await api(ctx, `/threads/${made.id}/doc?file=MAP.md`)).status, 404);
  assert.equal((await fetch(`${ctx.server.url}/api/threads/${made.id}/docs.zip?token=${ctx.server.token}`)).status, 502);
  ctx.machine.planReplies.read = { status: 500, body: { error: 'unavailable' } };
  assert.equal((await api(ctx, `/threads/${made.id}/doc?file=MAP.md`)).status, 502);
  const registryFile = path.join(ctx.state, 'machines.json');
  const registry = JSON.parse(await fs.readFile(registryFile)); registry.remote.port = 1;
  await fs.writeFile(registryFile, JSON.stringify(registry));
  assert.equal((await api(ctx, `/threads/${made.id}/doc?file=MAP.md`)).status, 502);
  assert.equal((await fetch(`${ctx.server.url}/api/threads/${made.id}/docs.zip?token=${ctx.server.token}`)).status, 502);
});

test('legacy remote link returns pending before discovery replies and binds the saved slug on retry', async () => {
  const { ctx, made, file, stored } = await remoteContext(await shared.setup());
  let release;
  const held = new Promise(resolve => { release = resolve; });
  try {
    const worktree = `/remote/worktrees/project/wc/${made.id}`;
    stored.worktree = worktree;
    stored.slug = null;
    await fs.writeFile(file, JSON.stringify(stored));
    let discoveries = 0;
    ctx.machine.planReplies.discover = async input => {
      discoveries++;
      assert.equal(input.thread_id, made.id);
      assert.equal(input.project, stored.project);
      assert.equal(input.slug, undefined);
      assert.equal(input.worktree, undefined);
      await held;
      return { slug: 'example' };
    };
    ctx.machine.planReplies.list = { files: ['PLAN.md'], status: 'implementing' };
    ctx.machine.planReplies.read = { content: 'remote draft' };
    const bind = href => api(ctx, `/threads/${made.id}/doc-link?path=${encodeURIComponent(href)}`, { timeoutMs: 3000 });
    const relative = 'docs/plans/example/PLAN.md';
    assert.equal((await bind(`/wrong/wc/${made.id}/${relative}`)).status, 404);
    assert.equal(discoveries, 0);
    assert.deepEqual(await bind(relative), { status: 200, body: { pending: true } });
    for (let attempt = 0; attempt < 100 && !discoveries; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(discoveries, 1);
    assert.deepEqual(await bind(`${worktree}/${relative}`), { status: 200, body: { pending: true } });
    assert.equal((await api(ctx, `/threads/${made.id}/doc?file=PLAN.md`)).status, 404);
    release();

    let result;
    for (let attempt = 0; attempt < 100; attempt++) {
      result = await bind(relative);
      if (!result.body?.pending) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.deepEqual(result, { status: 200, body: { thread: made.id, file: 'PLAN.md', slug: 'example' } });
    assert.equal(discoveries, 1);
    assert.deepEqual(await bind(`${worktree}/${relative}`), result);
    assert.equal((await bind(`${worktree}/docs/plans/wrong/PLAN.md`)).status, 404);
    assert.equal((await bind('docs/plans/wrong/PLAN.md')).status, 404);
    assert.equal((await api(ctx, `/threads/${made.id}/doc?file=PLAN.md`)).body.content, 'remote draft');
  } finally { release(); }
});

test('remote chat flags pending discovery until the saved slug changes both representations', async t => {
  const { ctx, made, file, stored } = await remoteContext(await shared.setup());
  let release;
  const held = new Promise(resolve => { release = resolve; });
  try {
    stored.slug = null;
    await fs.writeFile(file, JSON.stringify(stored));
    let discoveries = 0;
    ctx.machine.planReplies.discover = async input => {
      assert.equal(input.thread_id, made.id);
      discoveries++;
      await held;
      return { slug: 'example' };
    };
    ctx.machine.planReplies.list = { files: ['PLAN.md'], status: 'implementing' };

    async function chat(compact, etag, authenticated = true) {
      const url = new URL(`${ctx.server.url}/api/threads/${made.id}/chat`);
      if (authenticated) url.searchParams.set('token', ctx.server.token);
      if (compact) url.searchParams.set('compact', '1');
      const headers = { 'accept-encoding': 'identity', ...(etag ? { 'if-none-match': etag } : {}) };
      const { response, text } = await fetchTextWithTimeout(url, { headers }, 5000);
      return { status: response.status, etag: response.headers.get('etag'), body: text ? JSON.parse(text) : null };
    }

    assert.equal((await chat(false, undefined, false)).status, 401);
    assert.equal(discoveries, 0);
    const etags = [];
    for (const compact of [false, true]) {
      const pending = await chat(compact);
      assert.equal(pending.status, 200);
      assert.equal(pending.body.thread.slug, null);
      assert.equal(pending.body.thread.plan_discovery_pending, true);
      assert.match(pending.etag, /^"[0-9a-f]{64}"$/);
      etags.push(pending.etag);
      t.diagnostic(`${compact ? 'Compact' : 'Ordinary'} before save returned ${pending.status} with pending=true and ETag ${pending.etag}`);
    }
    await waitForHubEffect(() => discoveries, 'the chat discovery request');
    assert.equal(discoveries, 1);
    const before = JSON.parse(await fs.readFile(file));
    assert.equal(before.slug, null);
    assert.equal(Object.hasOwn(before, 'plan_discovery_pending'), false);
    release();

    const saved = await waitForHubEffect(async () => {
      const current = JSON.parse(await fs.readFile(file));
      return current.slug === 'example' && current;
    }, 'the remote slug save');
    assert.equal(Object.hasOwn(saved, 'plan_discovery_pending'), false);
    for (const [index, compact] of [false, true].entries()) {
      const fresh = await chat(compact, etags[index]);
      assert.equal(fresh.status, 200);
      assert.match(fresh.etag, /^"[0-9a-f]{64}"$/);
      assert.notEqual(fresh.etag, etags[index]);
      assert.equal(fresh.body.thread.slug, 'example');
      assert.equal(Object.hasOwn(fresh.body.thread, 'plan_discovery_pending'), false);
      t.diagnostic(`${compact ? 'Compact' : 'Ordinary'} after save returned ${fresh.status} with slug ${fresh.body.thread.slug}, no pending field, and ETag ${fresh.etag}`);
    }
  } finally { release(); }
});

test('refresh checks its snapshot and never starts a machine call under the lock', async () => {
  const remote = require('../app/remote-plan.js');
  let locked = false, release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const snapshot = { id: 'abcdef123456', machine: 'remote', project: '/project', slug: null };
  let current = { ...snapshot };
  const registry = { hub: {}, remote: {} };
  const hub = {
    state: { machines: async () => registry, resolveMachine: async (r, n) => r[n] },
    client: { call: async (_m, _path, _method, input) => {
      assert.equal(locked, false);
      if (input.action === 'discover') { entered(); await pending; return { slug: 'example' }; }
      return { files: ['PLAN.md'], status: 'implementing' };
    } },
    withThread: async (_id, fn) => { locked = true; try { await fn(); } finally { locked = false; } },
    thread: async () => current,
    save: async () => {},
  };
  remote.refresh(hub, snapshot); await started;
  current = { ...current, project: '/changed' }; release();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(current.slug, null); assert.deepEqual(remote.cached(hub, current), []);
});

test('real plan-file callers do not start or await machine requests under a thread lock', async () => {
  for (const trigger of ['threads', 'list', 'chat', 'doc', 'zip']) {
    const lockFile = path.join(await require('./helpers/server.js').makeDir('plan-lock-'), 'locks.json');
    await fs.writeFile(lockFile, '{}');
    const probe = path.join(__dirname, 'helpers/plan-lock-probe.js');
    const ctx = await setup({ env: {
      NODE_OPTIONS: `--require=${probe}`, WC_TEST_LOCK_FILE: lockFile,
    } });
    const samples = [];
    try {
      const { made } = await remoteContext(ctx);
      const reply = async input => {
        const sample = async phase => samples.push({ action: input.action, phase, held: (JSON.parse(await fs.readFile(lockFile))[input.thread_id] || 0) > 0 });
        await sample('arrival');
        await new Promise(resolve => setTimeout(resolve, 200));
        await sample('reply');
        return input.action === 'list' ? { files: ['MAP.md'], status: 'implementing' } : { content: 'remote content' };
      };
      ctx.machine.planReplies.list = reply; ctx.machine.planReplies.read = reply;
      let response;
      if (trigger === 'zip') response = await fetch(`${ctx.server.url}/api/threads/${made.id}/docs.zip?token=${ctx.server.token}`);
      else {
        const route = { threads: '/threads', list: '/threads?view=list', chat: `/threads/${made.id}/chat`, doc: `/threads/${made.id}/doc?file=MAP.md` }[trigger];
        response = await api(ctx, route);
      }
      assert.equal(response.status, 200, trigger);
      // Refresh is background work; wait for its delayed response as well as direct reads.
      for (let i = 0; i < 100 && (!samples.length || samples.length % 2); i++) await new Promise(resolve => setTimeout(resolve, 20));
      assert.ok(samples.length >= 2, `${trigger} made a plan-files request: ${JSON.stringify(samples)}`);
      assert.deepEqual(samples.filter(sample => sample.held), [], `${trigger} held the lock: ${JSON.stringify(samples)}`);
    } finally { await close(ctx); }
  }
});

test('remote refresh saves committed status for Features', async () => {
  const { ctx, made, file, stored } = await remoteContext(await shared.setup());
  stored.slug = null; await fs.writeFile(file, JSON.stringify(stored));
  ctx.machine.planReplies.discover = { slug: 'example' };
  ctx.machine.planReplies.list = { files: ['PLAN.md'], status: 'implementing' };
  await api(ctx, '/threads?view=list');
  let record;
  for (let i = 0; i < 100; i++) {
    record = JSON.parse(await fs.readFile(file));
    if (record.last_status === 'implementing') break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(record.slug, 'example'); assert.equal(record.last_status, 'implementing');
  const features = await api(ctx, '/features');
  assert.ok(features.body.building.some(item => item.id === made.id));
});

test('remote refresh does not record a target PR plan, including a target set during discovery', async () => {
  const remote = require('../app/remote-plan.js');
  for (const initiallyTarget of [true, false]) {
    let release, entered, saved = 0, calls = 0;
    const started = new Promise(resolve => { entered = resolve; });
    const pending = new Promise(resolve => { release = resolve; });
    const snapshot = { id: 'target-' + initiallyTarget, machine: 'remote', project: '/project', slug: null, ...(initiallyTarget ? { target_pr: { url: 'target' } } : {}) };
    let current = { ...snapshot };
    const registry = { hub: {}, remote: {} };
    const hub = {
      state: { machines: async () => registry, resolveMachine: async (r, n) => r[n] },
      client: { call: async (_m, _p, _method, input) => { calls++; if (input.action === 'discover') { entered(); await pending; return { slug: 'example' }; } return { files: ['PLAN.md'] }; } },
      withThread: async (_id, fn) => fn(), thread: async () => current, save: async () => { saved++; },
    };
    remote.refresh(hub, snapshot);
    if (!initiallyTarget) { await started; current = { ...current, target_pr: { url: 'target' } }; release(); }
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(current.slug, null); assert.equal(saved, 0);
    if (initiallyTarget) assert.equal(calls, 0);
  }
});


test('plan calls carry only named branches and a branch change invalidates refresh', async () => {
  const remote = require('../app/remote-plan.js');
  const id = 'abcdef123456', sent = [];
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  const snapshot = { id, machine: 'remote', project: '/project', slug: null, branch: `wc/${id}` };
  let current = { ...snapshot }, saves = 0;
  const registry = { hub: {}, remote: {} };
  const hub = {
    state: { machines: async () => registry, resolveMachine: async (r, n) => r[n], withListUpdate: async fn => fn() },
    client: { call: async (_m, _p, _method, input) => { sent.push(input); if (input.action === 'discover') { entered(); await held; return { slug: 'example' }; } return { files: ['PLAN.md'], status: 'implementing' }; } },
    withThread: async (_id, fn) => fn(), pollingThread: async () => current, thread: async () => current, save: async () => { saves++; }, remotePlanPromises: new Set(),
  };
  await remote.call(hub, { ...snapshot, branch: `wc/readable/${id}` }, 'list');
  assert.equal(sent.at(-1).branch, `wc/readable/${id}`);
  await remote.call(hub, snapshot, 'list');
  assert.equal(Object.hasOwn(sent.at(-1), 'branch'), false);
  remote.refresh(hub, snapshot); await started;
  current = { ...current, branch: `wc/readable/${id}` }; release();
  await Promise.all([...hub.remotePlanPromises]);
  assert.equal(saves, 0); assert.equal(current.slug, null); assert.deepEqual(remote.cached(hub, current), []);
});

test('remote discovery rejects earlier slugs and late replies across rounds', async () => {
  const rounds = require('./helpers/finished-round.js');
  const remote = require('../app/remote-plan.js');
  let current = rounds.finishedRound();
  Object.assign(current, { machine: 'remote', project: '/repo' });
  let answer = 'first', release;
  const hub = {
    state: { machines: async () => ({}), resolveMachine: async (_, name) => name, withListUpdate: async fn => fn() },
    client: { call: async (_, __, ___, input) => input.action === 'discover' ? { slug: await answer } : { files: ['PLAN.md'] } },
    withThread: async (_, fn) => fn(), pollingThread: async () => current, thread: async () => current,
    save: async () => {}, remotePlanPromises: new Set(),
  };
  remote.refresh(hub, current); await Promise.all([...hub.remotePlanPromises]);
  assert.equal(current.slug, null);
  current.branch += '-changed';
  answer = new Promise(resolve => { release = resolve; });
  remote.refresh(hub, current);
  while (!release) await new Promise(resolve => setImmediate(resolve));
  current.round = { ...current.round, n: 3 }; current.branch += '-new';
  release('new-plan'); await Promise.all([...hub.remotePlanPromises]);
  assert.equal(current.slug, null);
  answer = 'new-plan'; remote.refresh(hub, current); await Promise.all([...hub.remotePlanPromises]);
  assert.equal(current.slug, 'new-plan');
});

test('remote document cache does not carry files into a later round', async () => {
  const remote = require('../app/remote-plan.js');
  const current = require('./helpers/finished-round.js').finishedRound();
  Object.assign(current, { machine: 'remote', project: '/repo', slug: 'second' });
  const hub = { state: { machines: async () => ({}), resolveMachine: async (_, n) => n, withListUpdate: async fn => fn() }, client: { call: async () => ({ files: ['PLAN.md'] }) }, withThread: async (_, fn) => fn(), pollingThread: async () => current, thread: async () => current, save: async () => {}, remotePlanPromises: new Set() };
  remote.refresh(hub, current); await Promise.all([...hub.remotePlanPromises]);
  assert.deepEqual(remote.cached(hub, current), ['PLAN.md']);
  current.round = { ...current.round, n: 3 }; current.slug = null; current.branch += '-r3';
  assert.deepEqual(remote.cached(hub, current), []);
});

test('recordSlug rejects stale and earlier-round discoveries', async () => {
  const { recordSlug } = require('../app/views.js');
  const fixtures = require('./helpers/finished-round.js');
  let current = fixtures.finishedRound(); current.worktree = '/worktree';
  let saves = 0;
  const hub = { thread: async () => current, withThread: async (_, fn) => fn(), save: async () => { saves++; } };
  const old = { ...fixtures.beforeRound2(), worktree: '/worktree' };
  await recordSlug(hub, old, 'stale');
  assert.equal(saves, 0); assert.equal(current.slug, null);
  await recordSlug(hub, { ...current }, 'first');
  assert.equal(saves, 0); assert.equal(current.slug, null);
  await recordSlug(hub, { ...current }, 'second');
  assert.equal(saves, 1); assert.equal(current.slug, 'second');
});

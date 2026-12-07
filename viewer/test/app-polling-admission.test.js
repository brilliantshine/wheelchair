'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const { handle } = require('../app/routes');
const { SETTLE_MS } = require('../app/state');

async function dispatch(hub, route) {
  let status, payload;
  await handle(hub, { method: 'GET' }, { writeHead(s) { status = s; }, end(s) { payload = JSON.parse(s); } }, new URL('http://localhost/wheelchair/api' + route), false);
  assert.equal(status, 200, route);
  return payload;
}
function deferred() { let release; const promise = new Promise(r => { release = r; }); return { promise, release }; }
function deadline(promise, label, ms = 8000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), ms); })]).finally(() => clearTimeout(timer));
}
async function until(predicate, label) {
  const end = Date.now() + 8000;
  while (!predicate()) {
    if (Date.now() >= end) throw new Error(`timed out: ${label}`);
    await new Promise(r => setTimeout(r, 10));
  }
}
function row(id, extra = {}) {
  return { ...emptyThread({ machine: 'hub', project: '/srv/project' }), id, title: id, lead_name: id, provider: 'gpt', ...extra };
}
async function seed(hub) {
  await hub.state.pollingThreads();
  await new Promise(r => setTimeout(r, SETTLE_MS + 100));
  await hub.state.pollingThreads();
}
async function drain(hub) {
  await deadline((async () => { while (hub.threadLocks.size || hub.backgroundOps.size) { await Promise.allSettled([...hub.threadLocks.values()]); await new Promise(r => setTimeout(r, 10)); } })(), 'deferred updates');
}

// The instrumentation sits inside the State read gate, at actual fs.readFile entry.
test('full, polling and save previous-body reads share eight slots', { timeout: 30000 }, async t => {
  const hub = new Hub({ stateDir: await makeTemp('admission-reads-'), codeVersion: 'polling-fixture', updateCheckInterval: 0 });
  await hub.state.init();
  const legacy = row('legacy', { cli: 'codex', sessions: [{ name: 'legacy-lead', role: 'lead', live: false }] }); delete legacy.provider;
  await fs.writeFile(hub.threadPath('legacy'), JSON.stringify(legacy));
  for (let i = 0; i < 16; i++) await fs.writeFile(hub.threadPath(`scan-${String(i).padStart(2, '0')}`), JSON.stringify(row(`scan-${String(i).padStart(2, '0')}`)));
  await seed(hub);
  const context = new AsyncLocalStorage(), original = fs.readFile, originalBody = hub.state._readThreadBody;
  const gates = { update: deferred(), poll: deferred(), full: deferred() }, active = { update: 0, poll: 0, full: 0 }, entries = { update: 0, poll: 0, full: 0 };
  let peak = 0, legacyReads = 0, fullRequests = 0, total = 0, failFull = true;
  hub.state._readThreadBody = function(file) { if (context.getStore() === 'full') fullRequests++; return originalBody.call(this, file); };
  fs.readFile = async (...args) => {
    const phase = context.getStore() || 'recovery', file = String(args[0]);
    if (path.dirname(file) !== hub.threadsDir || !file.endsWith('.json')) return original(...args);
    if (phase === 'update' && file === hub.threadPath('legacy')) legacyReads++;
    const hold = phase === 'full' || (phase === 'update' && file === hub.threadPath('legacy') && legacyReads === 2) || (phase === 'poll' && file === hub.threadPath('scan-00'));
    if (hold) { active[phase]++; entries[phase]++; }
    total++; peak = Math.max(peak, total);
    try {
      if (hold) await gates[phase].promise;
      if (phase === 'full' && failFull) { failFull = false; throw Object.assign(new Error('injected body read failure'), { code: 'EIO' }); }
      return await original(...args);
    }
    finally { if (hold) active[phase]--; total--; }
  };
  const work = [];
  const start = (phase, route) => {
    const request = context.run(phase, () => dispatch(hub, route));
    request.catch(() => {});
    work.push(request);
  };
  t.after(async () => { Object.values(gates).forEach(g => g.release()); await Promise.allSettled(work); fs.readFile = original; hub.state._readThreadBody = originalBody; await hub.close(); });
  start('update', '/threads?view=list');
  await until(() => entries.update === 1, 'save previous body entry');
  await fs.writeFile(hub.threadPath('scan-00'), JSON.stringify(row('scan-00', { title: 'changed externally' })));
  start('poll', '/threads?view=list');
  await until(() => entries.poll === 1, 'poll body entry');
  start('full', '/threads');
  await until(() => entries.full === 6 && fullRequests > 6, 'six full entries and queued demand');
  assert.equal(total, 8); assert.equal(entries.update, 1); assert.equal(entries.poll, 1); assert.equal(legacyReads, 2);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(entries.full, 6, 'full demand waits while all slots are occupied');
  gates.poll.release();
  await until(() => entries.full === 7, 'full read admitted after polling read exits');
  assert.equal(active.full, 7); assert.equal(active.update, 1); assert.equal(peak, 8);
  gates.update.release(); gates.full.release();
  const results = await deadline(Promise.allSettled(work), 'requests drain'); await drain(hub);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'fulfilled');
  assert.equal(results[2].status, 'rejected'); assert.match(String(results[2].reason), /injected body read failure/);
  await deadline(dispatch(hub, '/threads'), 'recovery full scan');
  await deadline(dispatch(hub, '/threads?view=list'), 'recovery poll');
  assert.equal(peak, 8); assert.equal(total, 0);
  t.diagnostic(`peak=${peak}; saturated at update=1 poll=1 full=6; full admitted after poll release=7; legacy actual reads=${legacyReads}; full requested=${fullRequests}; active after drain=${total}`);
});

async function statusFixture(count, prefix) {
  const hub = new Hub({ stateDir: await makeTemp(prefix), codeVersion: 'polling-fixture', updateCheckInterval: 0 }); await hub.state.init();
  const worktree = await makeTemp(`${prefix}worktree-`), plan = path.join(worktree, 'docs/plans/example/PLAN.md');
  await fs.mkdir(path.dirname(plan), { recursive: true }); await fs.writeFile(plan, 'status: planning\n');
  for (let i = 0; i < count; i++) { const id = `status-${i}`; await fs.writeFile(hub.threadPath(id), JSON.stringify(row(id, { worktree, slug: 'example', last_status: 'planning' }))); }
  await seed(hub); await fs.writeFile(plan, 'status: approved\n');
  return hub;
}
test('settings lock permits only four authoritative status loads', { timeout: 30000 }, async t => {
  const hub = await statusFixture(12, 'admission-settings-');
  const gate = deferred(), ready = deferred();
  const lock = hub.state.withSettingsLock(async () => { ready.release(); await gate.promise; }); await deadline(ready.promise, 'settings lock');
  const original = fs.readFile, loaded = new Set();
  const withListUpdate = hub.state.withListUpdate;
  let queued = 0;
  hub.state.withListUpdate = function(operation) {
    queued += 1;
    return withListUpdate.call(this, operation);
  };
  fs.readFile = async (...args) => { const file = String(args[0]); if (path.dirname(file) === hub.threadsDir && path.basename(file).startsWith('status-')) loaded.add(file); return original(...args); };
  let request;
  t.after(async () => { gate.release(); await Promise.allSettled([lock, request]); fs.readFile = original; await hub.close(); });
  request = dispatch(hub, '/threads?view=list');
  await until(() => queued === 12 && loaded.size >= 4, 'twelve eligible updates and four authoritative loads');
  await new Promise(r => setTimeout(r, 150));
  const held = loaded.size; assert.equal(held, 4);
  gate.release(); await deadline(lock, 'settings release'); await deadline(request, 'status updates'); await drain(hub);
  for (let i = 0; i < 12; i++) assert.equal(JSON.parse(await original(hub.threadPath(`status-${i}`))).last_status, 'approved');
  await deadline(dispatch(hub, '/threads?view=list'), 'settings recovery');
  t.diagnostic(`eligible updates=12; authoritative threads loaded while settings held=${held}; persisted=12; recovery=success`);
});

test('four deferred thread locks leave an update slot for a fifth', { timeout: 30000 }, async t => {
  const hub = await statusFixture(5, 'admission-thread-locks-'), gates = [], locks = [];
  t.after(async () => { gates.forEach(g => g.release()); await Promise.allSettled(locks); await drain(hub); await hub.close(); });
  for (let i = 0; i < 4; i++) {
    const gate = deferred(), ready = deferred(); gates.push(gate);
    locks.push(hub.withThread(`status-${i}`, async () => { ready.release(); await gate.promise; })); await deadline(ready.promise, `thread lock ${i}`);
  }
  const result = await deadline(dispatch(hub, '/threads?view=list'), 'fifth update while locks held');
  assert.ok(result.threads.some(r => r.id === 'status-4'));
  assert.equal(JSON.parse(await fs.readFile(hub.threadPath('status-4'))).last_status, 'approved');
  for (let i = 0; i < 4; i++) assert.equal(JSON.parse(await fs.readFile(hub.threadPath(`status-${i}`))).last_status, 'planning');
  gates.forEach(g => g.release()); await deadline(Promise.all(locks), 'release thread locks'); await drain(hub);
  for (let i = 0; i < 4; i++) assert.equal(JSON.parse(await fs.readFile(hub.threadPath(`status-${i}`))).last_status, 'approved');
  t.diagnostic('locked=4; fifth persisted before release=1; deferred persisted after release=4');
});

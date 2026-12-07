'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const { handle } = require('../app/routes');
const { SETTLE_MS } = require('../app/state');

async function waitUntil(predicate, label) {
  const end = Date.now() + 5000;
  while (!predicate() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(predicate(), `timed out: ${label}`);
}

async function dispatch(hub, route) {
  let status, payload;
  await handle(hub, { method: 'GET' }, { writeHead(s) { status = s; }, end(s) { payload = JSON.parse(s); } }, new URL('http://localhost/wheelchair/api' + route), false);
  assert.equal(status, 200, route);
  return payload;
}

const polls = ['/threads?view=list', '/agents', '/features', '/boards?machine=hub&project=%2Fsrv%2Fproject', '/sessions', '/assistant', '/project-lead?machine=hub&project=%2Fsrv%2Fproject', '/new-thread?machine=hub'];

test('settled polling dispatch does not reread a history-heavy archive', { timeout: 60000 }, async t => {
  const dir = await makeTemp('polling-scale-');
  const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 });
  await hub.state.init();
  await fs.writeFile(hub.state.settingsPath, JSON.stringify({ assistant: 'on', project_leads: 'on', saved_dirs: [{ machine: 'hub', path: '/srv/project', name: 'Selected' }], disconnected_projects: [{ machine: 'hub', path: '/srv/hidden' }] }));
  await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', host: '127.0.0.1', port: 1 } }));
  hub.call = async () => { throw new Error('isolated unreachable machine'); };
  const history = 'history '.repeat(28000);
  let bytes = 0;
  for (let i = 0; i < 160; i++) {
    const id = `scale-${String(i).padStart(3, '0')}`;
    const row = { ...emptyThread({ machine: 'hub', project: '/srv/project' }), id, title: id, provider: 'gpt', lead_name: id,
      archived: i % 5 === 0 || i === 4, cards: [{ kind: 'note', text: history }],
      ...(i === 1 ? { assistant: true } : {}), ...(i === 2 ? { project_lead: true } : {}),
      ...(i === 3 ? { stub: true, package_of: 'scale-004', package_item: 'orphan' } : {}),
      ...(i === 8 ? { project: '/srv/hidden' } : {}),
      ...(i === 9 ? { project: '/srv/hidden', project_lead: true, sessions: [{ name: 'hidden-lead', role: 'lead', live: true }] } : {}),
      ...(i === 11 ? { stub: true } : {}),
      ...(i === 4 ? { sessions: [{ name: 'coordinator-lead', role: 'lead', live: false }], package: { rev: 1, confirmed_rev: 1, items: [{ id: 'live', title: 'Live part', needs: [], thread: 'scale-006' }, { id: 'archived', title: 'Archived part', needs: [], thread: 'scale-010' }] } } : {}),
      ...(i === 6 || i === 10 ? { package_of: 'scale-004', package_item: i === 6 ? 'live' : 'archived' } : {}),
      ...(i === 6 ? { imported: { at: '2020-01-01', history: [{ who: 'lead', kind: 'message', text: 'prior six' }] }, legacy_public_field: { value: 'six' }, sessions: [{ name: 'scale-six-lead', role: 'lead', live: true, token: 'private-token', steps: [{ id: 'step-six', label: 'Build six' }] }] } : {}),
      ...(i === 7 ? { cards: [{ kind: 'question', id: 'question-seven', text: 'Seven needs an answer' }, { kind: 'note', text: history }] } : {}) };
    const body = JSON.stringify(row); bytes += Buffer.byteLength(body);
    await fs.writeFile(hub.threadPath(id), body);
  }
  assert.ok(bytes > 32 * 1024 * 1024, `fixture bytes: ${bytes}`);
  // Establish settled identities before the startup reads prove them.
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 100));
  // The production seed sweep is deliberately used, including its onThread callback.
  hub.threadWork.beginSeed();
  const noticeToken = hub.assistantNotices.beginSeed();
  try {
    await hub.state.sweepSessionBriefs({ onThread: row => {
      if (!hub.threadWork.touchedDuringSeed.has(row.id)) hub.threadWork._applyRaw(row);
      hub.assistantNotices.seedThread(noticeToken, row);
    }, shouldStop: () => hub.closed });
    hub.assistantNotices.finishSeed(noticeToken);
  } finally { hub.assistantNotices.abortSeed(noticeToken); hub.threadWork.finishSeed([]); }
  const read = fs.readFile, readdir = fs.readdir, stat = fs.stat;
  let bodies = 0, directories = 0, stats = 0;
  fs.readFile = async (...args) => { if (path.dirname(String(args[0])) === hub.threadsDir && String(args[0]).endsWith('.json')) bodies++; return read(...args); };
  fs.readdir = async (...args) => { if (String(args[0]) === hub.threadsDir) directories++; return readdir(...args); };
  fs.stat = async (...args) => { if (path.dirname(String(args[0])) === hub.threadsDir) stats++; return stat(...args); };
  const pendingCalls = [];
  t.after(async () => { await Promise.allSettled(pendingCalls); await Promise.allSettled([...hub.remotePlanPromises, ...hub.threadLocks.values()]); fs.readFile = read; fs.readdir = readdir; fs.stat = stat; await hub.close(); });
  // Promote a seeded full record without warming any projected route.
  await hub.state.threadSnapshot('scale-004');
  bodies = 0; directories = 0; stats = 0;
  pendingCalls.push(...[...polls, ...polls].map(route => dispatch(hub, route)));
  const responses = await deadline(Promise.all(pendingCalls), 'poll responses');
  await deadline((async () => {
    while (hub.remotePlanPromises.size || hub.backgroundOps.size || hub.threadLocks.size) {
      await Promise.allSettled([...hub.remotePlanPromises, ...hub.threadLocks.values()]);
      await new Promise(resolve => setImmediate(resolve));
    }
  })(), 'background polling work');
  assert.ok(responses[0].threads.some(row => row.id === 'scale-004'));
  assert.equal(responses[0].threads.some(row => row.id === 'scale-003'), false, 'unlinked package stub is hidden');
  assert.equal(responses[0].threads.some(row => row.id === 'scale-009'), false, 'disconnected project lead is hidden');
  assert.equal(responses[0].threads.find(row => row.id === 'scale-011').show_in_threads, false);
  const projectedSix = responses[0].threads.find(row => row.id === 'scale-006');
  assert.deepEqual(projectedSix.imported.history, [{ who: 'lead', kind: 'message', text: 'prior six' }]);
  assert.deepEqual(projectedSix.legacy_public_field, { value: 'six' });
  const packageRow = responses[0].threads.find(row => row.id === 'scale-004');
  assert.deepEqual(packageRow.package.items.map(item => [item.id, item.thread]), [['live', 'scale-006'], ['archived', 'scale-010']]);
  const board = responses[3];
  assert.equal(board.items.find(item => item.id === 'scale-007').needs_you, true);
  assert.equal(board.items.find(item => item.id === 'scale-007').lane, 'active');
  assert.equal(board.items.some(item => item.id === 'scale-010'), false, 'archived item hidden from board');
  assert.equal(board.items.some(item => item.id === 'scale-008'), false, 'other project hidden from board');
  assert.deepEqual(responses[5], { on: true, thread: 'scale-001', lead_live: false });
  const fallback = responses[4].find(group => group.machine === 'hub');
  assert.equal(fallback.reachable, false);
  const session = fallback.sessions.find(item => item.name === 'scale-six-lead');
  assert.deepEqual(session, { name: 'scale-six-lead', role: 'lead', live: true, steps: [{ id: 'step-six', label: 'Build six' }], state: 'unreachable' });
  assert.equal(fallback.sessions.some(item => item.name === 'hidden-lead'), false);
  assert.deepEqual(responses[7].saved, [{ machine: 'hub', path: '/srv/project', name: 'Selected' }]);
  assert.deepEqual(responses[7].previous, ['/srv/project']);
  const agent = responses[1].leads.find(item => item.thread_id === 'scale-006');
  assert.equal(agent.lead_name, 'scale-006');
  const coordinator = responses[1].leads.find(item => item.thread_id === 'scale-004');
  assert.deepEqual(coordinator.package_items.map(item => [item.item_id, item.thread_id, item.archived]), [['live', 'scale-006', false], ['archived', 'scale-010', true]]);
  assert.ok(responses[2].needs.some(item => item.thread_id === 'scale-007'));
  assert.deepEqual(responses[6], { on: true, project: { machine: 'hub', path: '/srv/project', name: 'project' }, thread: 'scale-002', lead_live: false });
  assert.equal(bodies, 0, `unchanged thread bodies; readdir calls: ${directories}`);
  await hub.state.threadSnapshot('scale-004');
  assert.equal(bodies, 0, 'hot snapshot remained cached');
  assert.ok(hub.state.threadCache.size <= 64);
  assert.ok(hub.state.cacheBytes <= 32 * 1024 * 1024);
  t.diagnostic(`fixture bytes=${bytes}; unchanged body reads=${bodies}; directory reads=${directories}; stat calls=${stats}; cache entries=${hub.state.threadCache.size}; cache bytes=${hub.state.cacheBytes}`);
  const firstCold = 160 - hub.state.threadCache.size;
  const secondCold = 160 - hub.state.maxCacheEntries;
  let reached, release;
  const entered = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const countedRead = fs.readFile, fullCalls = [];
  let gated = false;
  fs.readFile = async (...args) => {
    if (!gated && path.dirname(String(args[0])) === hub.threadsDir && String(args[0]).endsWith('.json')) {
      gated = true; reached(); await gate;
    }
    return countedRead(...args);
  };
  bodies = 0; directories = 0;
  try {
    fullCalls.push(dispatch(hub, '/threads'));
    await deadline(entered, 'full scan body read');
    fullCalls.push(dispatch(hub, '/threads'), dispatch(hub, '/threads'));
    await waitUntil(() => hub.state.flights?.full?.pending, 'pending full pass');
    release();
    const full = await deadline(Promise.all(fullCalls), 'full scale responses');
    for (const response of full) {
      const row = response.threads.find(item => item.id === 'scale-004');
      assert.deepEqual(row.cards, [{ kind: 'note', text: history }]);
    }
    assert.equal(directories, 2, 'one active and one pending full enumeration');
    assert.equal(hub.state.threadCache.size, 64, 'cold admissions fit without evicting hot entries');
    assert.ok(hub.state.cacheBytes <= 32 * 1024 * 1024);
    assert.equal(bodies, firstCold + secondCold, 'each cold body read once per pass');
    await hub.state.threadSnapshot('scale-004');
    assert.equal(bodies, firstCold + secondCold, 'full scans preserve the hot entry');
    t.diagnostic(`full passes=2; cold bodies first=${firstCold} pending=${secondCold}; measured body reads=${bodies}`);
  } finally {
    release(); await Promise.allSettled(fullCalls); fs.readFile = countedRead;
  }
  await fs.writeFile(hub.state.settingsPath, JSON.stringify({ assistant: 'off', project_leads: 'off' }));
  assert.deepEqual(await dispatch(hub, '/assistant'), { on: false });
  assert.deepEqual(await dispatch(hub, '/project-lead?machine=hub&project=%2Fsrv%2Fproject'), { on: false });
  const hidden = await dispatch(hub, '/threads?view=list');
  assert.equal(hidden.threads.some(row => row.id === 'scale-001' || row.id === 'scale-002'), false);

});

function deadline(promise, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), 5000); })]).finally(() => clearTimeout(timer));
}

for (const change of ['add', 'edit', 'delete']) {
  test(`a later full Threads request sees an external ${change} during a scan`, { timeout: 15000 }, async t => {
    const dir = await makeTemp(`polling-full-${change}-`);
    const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 });
    await hub.state.init();
    const make = (id, title) => ({ ...emptyThread({ machine: 'hub', project: '/srv/project' }), id, title, provider: 'gpt', lead_name: id });
    const target = hub.threadPath('target');
    await fs.writeFile(target, JSON.stringify(make('target', 'before')));
    await fs.writeFile(hub.threadPath('neighbor'), JSON.stringify(make('neighbor', 'neighbor')));
    let entered, release;
    const reached = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const read = fs.readFile;
    let paused = false, targetRead;
    const targetFinished = new Promise(resolve => { targetRead = resolve; });
    fs.readFile = async (...args) => {
      const result = await read(...args);
      if (String(args[0]) === target) targetRead();
      if (!paused && String(args[0]) === hub.threadPath('neighbor')) {
        paused = true; await targetFinished; entered(); await gate;
      }
      return result;
    };
    const calls = [];
    t.after(async () => { targetRead(); release(); await Promise.allSettled(calls); fs.readFile = read; await hub.close(); });
    const first = dispatch(hub, '/threads');
    calls.push(first);
    await deadline(reached, 'first scan read target');
    await waitUntil(() => hub.state.threadCache.has(target), 'target cached before external change');
    if (change === 'add') await fs.writeFile(hub.threadPath('added'), JSON.stringify(make('added', 'added')));
    if (change === 'edit') await fs.writeFile(target, JSON.stringify(make('target', 'after')));
    if (change === 'delete') await fs.unlink(target);
    const second = dispatch(hub, '/threads');
    calls.push(second);
    release();
    const earlier = await deadline(first, 'first response');
    assert.equal(earlier.threads.find(row => row.id === 'target')?.title, 'before');
    assert.equal(earlier.threads.some(row => row.id === 'added'), false);
    const later = await deadline(second, 'later response');
    assert.equal(later.threads.find(row => row.id === 'target')?.title, change === 'delete' ? undefined : change === 'edit' ? 'after' : 'before');
    assert.equal(Boolean(later.threads.find(row => row.id === 'added')), change === 'add');
    assert.equal(later.threads.find(row => row.id === 'neighbor')?.title, 'neighbor');
  });
}

test('a later lean poll sees an external edit after the active pass checked the file', { timeout: 15000 }, async t => {
  const hub = new Hub({ stateDir: await makeTemp('polling-lean-overlap-'), updateCheckInterval: 0 });
  await hub.state.init();
  const row = { ...emptyThread({ machine: 'hub', project: '/srv/project' }), id: 'target', title: 'before', provider: 'gpt' };
  await hub.save(row);
  const file = hub.threadPath(row.id);
  let entered, release, paused = false;
  const checked = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const read = hub.state._pollingFile;
  hub.state._pollingFile = async function(target) {
    const result = await read.call(this, target);
    if (!paused && target === file) {
      paused = true;
      entered();
      await gate;
    }
    return result;
  };
  const calls = [];
  t.after(async () => {
    release();
    await Promise.allSettled(calls);
    hub.state._pollingFile = read;
    await hub.close();
  });
  calls.push(dispatch(hub, '/threads?view=list'));
  await deadline(checked, 'active reconciliation checked the file');
  await fs.writeFile(file, JSON.stringify({ ...row, title: 'after' }));
  calls.push(dispatch(hub, '/threads?view=list'));
  await waitUntil(() => hub.state.flights.polling?.pending, 'later poll queued behind the active pass');
  release();
  const [first, later] = await deadline(Promise.all(calls), 'lean poll responses');
  assert.equal(first.threads[0].title, 'before');
  assert.equal(later.threads[0].title, 'after');
});

test('lean Threads retains legacy public fields and imported history', async t => {
  const hub = new Hub({ stateDir: await makeTemp('polling-legacy-'), updateCheckInterval: 0 });
  await hub.state.init();
  t.after(() => hub.close());
  const imported = { at: '2020-01-01', history: [{ who: 'lead', kind: 'message', text: 'prior work' }] };
  const record = { ...emptyThread({ machine: 'hub', project: '/srv/project' }), id: 'legacy', title: 'Legacy', lead_name: 'legacy', provider: 'gpt', imported, legacy_public_field: { value: 3 }, _polling: { legacy: true }, asides: null, cards: [{ kind: 'note', text: 'private history' }] };
  const missing = { ...record, id: 'missing', title: 'Missing', lead_name: 'missing' };
  delete missing.asides;
  const array = { ...record, id: 'array', title: 'Array', lead_name: 'array', asides: [{ id: 'aside', seed_context: 'private', history: [{ text: 'public' }] }] };
  for (const row of [record, missing, array]) await fs.writeFile(hub.threadPath(row.id), JSON.stringify(row));
  const lean = (await dispatch(hub, '/threads?view=list')).threads.find(row => row.id === record.id);
  const full = (await dispatch(hub, '/threads')).threads.find(row => row.id === record.id);
  assert.equal(Object.hasOwn(lean, 'asides'), true);
  assert.equal(lean.asides, null);
  assert.deepEqual(lean._polling, { legacy: true });
  const rows = (await dispatch(hub, '/threads?view=list')).threads;
  assert.equal(Object.hasOwn(rows.find(row => row.id === 'missing'), 'asides'), false);
  assert.deepEqual(rows.find(row => row.id === 'array').asides, [{ id: 'aside', history: [{ text: 'public' }] }]);
  assert.deepEqual(lean.imported, imported);
  assert.deepEqual(lean.legacy_public_field, { value: 3 });
  assert.equal('cards' in lean, false);
  assert.deepEqual(full.cards, record.cards);
  assert.deepEqual(full.imported, imported);
});
test('polls reflect committed and external file changes without rereading settled neighbors', { timeout: 20000 }, async t => {
  const hub = new Hub({ stateDir: await makeTemp('polling-freshness-'), updateCheckInterval: 0 });
  await hub.state.init();
  t.after(() => hub.close());
  const make = (id, title) => ({ ...emptyThread({ machine: 'hub', project: '/srv/project' }), id, title, lead_name: id, provider: 'gpt' });
  const file = hub.threadPath('target'), neighbor = hub.threadPath('neighbor');
  const retainedMtime = 1700000000;
  await fs.writeFile(file, JSON.stringify(make('target', 'Alpha')));
  await fs.utimes(file, retainedMtime, retainedMtime);
  await fs.writeFile(neighbor, JSON.stringify(make('neighbor', 'Neighbor')));
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 100));
  await dispatch(hub, '/threads?view=list');
  const original = fs.readFile;
  let neighborReads = 0;
  fs.readFile = async (...args) => { if (String(args[0]) === neighbor) neighborReads++; return original(...args); };
  t.after(() => { fs.readFile = original; });
  const find = async id => (await dispatch(hub, '/threads?view=list')).threads.find(row => row.id === id);
  const prior = await fs.stat(file, { bigint: true });
  const text = await original(file, 'utf8');
  await fs.writeFile(file, text.replace('Alpha', 'Other'));
  await fs.utimes(file, retainedMtime, retainedMtime);
  const after = await fs.stat(file, { bigint: true });
  assert.equal(after.dev, prior.dev);
  assert.equal(after.ino, prior.ino);
  assert.equal(after.size, prior.size);
  assert.equal(after.mtimeNs, prior.mtimeNs);
  assert.notEqual(after.ctimeNs, prior.ctimeNs);
  assert.equal((await find('target')).title, 'Other');
  const stored = await hub.state.thread('target');
  stored.title = 'Saved';
  await hub.save(stored);
  assert.equal((await find('target')).title, 'Saved');
  const replacement = file + '.replacement';
  await fs.writeFile(replacement, JSON.stringify(make('target', 'Replacement'))); await fs.rename(replacement, file);
  assert.equal((await find('target')).title, 'Replacement');
  await fs.writeFile(hub.threadPath('added'), JSON.stringify(make('added', 'Added')));
  assert.equal((await find('added')).title, 'Added');
  await fs.unlink(hub.threadPath('added'));
  assert.equal(await find('added'), undefined);
  await fs.writeFile(file, '{');
  await assert.rejects(dispatch(hub, '/threads?view=list'), SyntaxError);
  await fs.writeFile(file, JSON.stringify(make('target', 'Repaired')));
  assert.equal((await find('target')).title, 'Repaired');
  await hub.state.deleteThread('target');
  assert.equal(await find('target'), undefined);
  assert.equal(neighborReads, 0, 'unchanged settled neighbor body reads');
});

test('remote refresh publishes staggered files and rejects a reply stale under its thread lock', { timeout: 20000 }, async t => {
  const hub = new Hub({ stateDir: await makeTemp('polling-remote-'), updateCheckInterval: 0 });
  await hub.state.init();
  const remote = require('../app/remote-plan');
  const rows = ['a', 'b', 'c'].map(id => ({ ...emptyThread({ machine: 'remote', project: '/srv/project' }), id, title: id, provider: 'gpt', lead_name: id, slug: `plan-${id}` }));
  for (const row of rows) await hub.save(row);
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 100));
  const callbacks = new Map();
  hub.client.call = async (_machine, _route, _method, body) => new Promise(resolve => callbacks.set(body.thread_id, resolve));
  const read = fs.readFile, readdir = fs.readdir, now = Date.now;
  let bodies = 0, guardBodies = 0, directories = 0, clock = now(), guardWrite = false;
  fs.readFile = async (...args) => {
    if (path.dirname(String(args[0])) === hub.threadsDir && String(args[0]).endsWith('.json')) {
      if (guardWrite) guardBodies++;
      else bodies++;
    }
    return read(...args);
  };
  fs.readdir = async (...args) => { if (String(args[0]) === hub.threadsDir) directories++; return readdir(...args); };
  Date.now = () => clock;
  let release = () => {};
  t.after(async () => {
    release(); for (const resolve of callbacks.values()) resolve({ files: [] });
    await Promise.allSettled([...hub.remotePlanPromises, ...hub.threadLocks.values()]);
    fs.readFile = read; fs.readdir = readdir; Date.now = now; await hub.close();
  });
  const waitFor = async predicate => {
    const end = now() + 5000;
    while (!predicate() && now() < end) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(predicate(), 'remote calls arrived');
  };
  await dispatch(hub, '/threads?view=list');
  await deadline(waitFor(() => callbacks.size === 3), 'remote calls');
  assert.equal(directories, 1, 'first HTTP dispatch reconciled the index');
  directories = 0;
  for (const id of ['c', 'a', 'b']) { callbacks.get(id)({ files: ['PLAN.md'] }); callbacks.delete(id); await new Promise(resolve => setImmediate(resolve)); }
  await deadline(Promise.all([...hub.remotePlanPromises]), 'first replies');
  for (const row of rows) assert.deepEqual(remote.cached(hub, row), ['PLAN.md']);
  assert.equal(directories, 0, 'first replies used per-thread validation');
  clock += 31000;
  await dispatch(hub, '/threads?view=list');
  await deadline(waitFor(() => callbacks.size === 3), 'refreshed calls');
  assert.equal(directories, 1, 'the second dispatch reconciled after the throttle');
  directories = 0;
  let entered;
  const locked = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const lock = hub.withThread('a', async () => { entered(); await gate; guardWrite = true; try { const current = await hub.thread('a'); current.target_pr = 42; await hub.save(current); } finally { guardWrite = false; } });
  await deadline(locked, 'remote target lock');
  const held = hub.threadLocks.get('a');
  callbacks.get('a')({ files: ['IDEA.md'] }); callbacks.delete('a');
  callbacks.get('b')({ files: ['MAP.md'] }); callbacks.delete('b');
  callbacks.get('c')({ files: ['IDEA.md', 'PLAN.md'] }); callbacks.delete('c');
  await waitFor(() => hub.threadLocks.get('a') !== held);
  await deadline(waitFor(() => remote.cached(hub, rows[1])[0] === 'MAP.md' && remote.cached(hub, rows[2])[0] === 'IDEA.md'), 'unlocked replies published');
  assert.equal(bodies, 0, 'unchanged unlocked replies do not load bodies');
  release(); await deadline(lock, 'guard change');
  await deadline(Promise.all([...hub.remotePlanPromises]), 'refreshed replies');
  assert.deepEqual(remote.cached(hub, rows[0]), ['PLAN.md']);
  assert.deepEqual(remote.cached(hub, rows[1]), ['MAP.md']);
  assert.deepEqual(remote.cached(hub, rows[2]), ['IDEA.md', 'PLAN.md']);
  assert.equal(directories, 0, 'remote replies do not enumerate threads');
  assert.equal(bodies, 0, 'unchanged remote replies do not load thread bodies');
  assert.equal(guardBodies, 2, 'only the explicit guard-changing write loaded its current and previous bodies');
  t.diagnostic(`reply rounds=2; replies=6; background directory reads=${directories}; background body reads=${bodies}; guard write body reads=${guardBodies}`);
});

test('one pending full pass observes several committed writes and intervening reads', { timeout: 20000 }, async t => {
  const hub = new Hub({ stateDir: await makeTemp('polling-pending-writes-'), updateCheckInterval: 0 });
  await hub.state.init();
  const row = { ...emptyThread({ machine: 'hub', project: '/srv/project' }), id: 'target', title: 'before', provider: 'gpt', lead_name: 'target', cards: [{ kind: 'note', text: 'baseline history' }] };
  await fs.writeFile(hub.threadPath(row.id), JSON.stringify(row));
  await fs.writeFile(hub.threadPath('neighbor'), JSON.stringify({ ...row, id: 'neighbor', title: 'neighbor', lead_name: 'neighbor' }));
  let entered, release, targetRead;
  const targetFinished = new Promise(resolve => { targetRead = resolve; });
  const reached = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const original = fs.readFile, calls = [];
  let paused = false, enumerations = 0;
  const originalReaddir = fs.readdir;
  fs.readFile = async (...args) => {
    const result = await original(...args);
    if (String(args[0]) === hub.threadPath(row.id)) targetRead();
    if (!paused && String(args[0]) === hub.threadPath('neighbor')) { paused = true; await targetFinished; entered(); await gate; }
    return result;
  };
  fs.readdir = async (...args) => { if (String(args[0]) === hub.threadsDir) enumerations++; return originalReaddir(...args); };
  t.after(async () => { targetRead(); release(); await Promise.allSettled(calls); fs.readFile = original; fs.readdir = originalReaddir; await hub.close(); });
  calls.push(dispatch(hub, '/threads'));
  await deadline(reached, 'active pass read baseline');
  await waitUntil(() => hub.state.threadCache.has(hub.threadPath(row.id)), 'baseline cached');
  calls.push(dispatch(hub, '/threads'));
  await waitUntil(() => hub.state.flights?.full?.pending, 'pending full pass');
  for (const title of ['first', 'second', 'latest']) {
    const current = await hub.state.thread(row.id); current.title = title; await hub.save(current);
    assert.equal((await hub.state.threadSnapshot(row.id)).title, title);
  }
  calls.push(dispatch(hub, '/threads'));
  await new Promise(resolve => setImmediate(resolve));
  release();
  const [first, second, later] = await deadline(Promise.all(calls), 'full responses');
  assert.equal(first.threads.find(item => item.id === 'target').title, 'latest', 'response incorporates commits after the full scan captured the row');
  assert.equal(second.threads.find(item => item.id === 'target').title, 'latest');
  assert.equal(later.threads.find(item => item.id === 'target').title, 'latest');
  assert.deepEqual(later.threads.find(item => item.id === 'target').cards, row.cards);
  assert.equal(enumerations, 2, 'one active and one pending pass');
});

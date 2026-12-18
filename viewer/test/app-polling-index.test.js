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

// ---------------------------------------------------------------------------------------------
// Queued-message delivery status (viewer/app/delivery-status.js)
//
// A real Hub, real thread records and the real admission, delivery and event code, with only the machine
// replaced. Every expectation about when delivery may proceed is read from the real `sessions.canDeliver` /
// `sessions.deliver`, so the projection is compared with what ordinary delivery actually does.
// ---------------------------------------------------------------------------------------------

const sessionsApp = require('../app/sessions');
const leadInputApp = require('../app/lead-input');
const deliveryStatus = require('../app/delivery-status');
const { isWorking } = require('../app/status');

const ATTACHMENT = '[attached: /tmp/1700000000000-note.txt]';

async function deliveryFixture(t, { queue = ['first'], lead = {} } = {}) {
  const hub = new Hub({ stateDir: await makeTemp('delivery-status-'), updateCheckInterval: 0 });
  await hub.state.init();
  t.after(() => hub.close());
  const machine = { calls: [], submits: [], legacySubmits: [], mode: 'accept', turns: 0, receipts: new Map(), submissions: new Map(), probes: 0 };
  hub.call = async (_machine, route, method, body) => {
    machine.calls.push({ method, route, body });
    if (method === 'POST' && route.includes('/lead-input/') && route.endsWith('/submit')) {
      if (machine.mode === 'pending') return { protocol: 1, id: body.id, disposition: 'pending',
        session_instance: body.session_instance, pane_generation: body.pane_generation, account: body.account };
      if (machine.mode === 'fail') throw Object.assign(new Error('machine busy'), { status: 500 });
      if (machine.mode === 'no_effect') return { protocol: 1, id: body.id, disposition: 'no_effect', reason: 'composer busy', permanent: false };
      machine.submits.push(body);
      return { protocol: 1, id: body.id, disposition: 'accepted', turn_id: `turn-${++machine.turns}`, turn_state: 'running', session_instance: body.session_instance, pane_generation: body.pane_generation, completion: null };
    }
    if (method === 'POST' && /\/managed-turns\/[^/]+\/submit$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    if (method === 'GET' && /\/lead-input\/[^/]+$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    if (method === 'POST' && /\/v1\/sessions\/[^/]+\/submit$/.test(route)) {
      machine.legacySubmits.push(body);
      machine.submissions.set(body.submit_id, { id: body.submit_id, state: 'running' });
      return { submission: machine.submissions.get(body.submit_id) };
    }
    const receipt = route.match(/\/lead-input\/[^/]+\/receipts\/([^/]+)$/);
    if (method === 'GET' && receipt) { machine.probes++; return machine.receipts.get(decodeURIComponent(receipt[1])) || { protocol: 1, disposition: 'absent' }; }
    const submission = route.match(/\/v1\/sessions\/[^/]+\/submit\/([^/]+)$/);
    if (method === 'GET' && submission) { machine.probes++; return { submission: machine.submissions.get(decodeURIComponent(submission[1])) || { id: decodeURIComponent(submission[1]), state: 'running' } }; }
    throw Object.assign(new Error(`unexpected machine route ${method} ${route}`), { status: 500 });
  };
  const now = new Date().toISOString();
  await hub.save({
    ...emptyThread({ machine: 'm', project: '/srv/p' }), id: 'status-thread', lead_name: 'lead-a', active_lead: 'lead-a', provider: 'claude',
    sessions: [{ name: 'lead-a', role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', turn_ended: true, created_at: now, session_instance: 'inst-1', pane_generation: 1, queue: [], _lead_input_enrollment: { state: 'committed', id: 'enrollment-1' }, ...lead }],
    queues: {},
  });
  const thread = await hub.thread('status-thread');
  const target = thread.sessions[0];
  queue.forEach((body, index) => target.queue.push({ id: `q${index + 1}`, text: body, source: 'user', at: new Date(Date.parse(now) + index).toISOString() }));
  thread.queues[target.name] = target.queue;
  const fx = {
    hub, machine, thread, target,
    project: options => deliveryStatus.project(hub, thread, target, options),
    deliver: () => sessionsApp.deliver(hub, thread, target),
    admits: () => sessionsApp.canDeliver(hub, thread, target),
    hold: () => Object.values(target.active_turns || {})[0],
    // The hub applies a completion the way its reconcile pass does.
    settle: () => leadInputApp.reconcileCompletionHold(hub, thread, target, {
      applyCompletion: (h, tt, tg, completion, receiptSubmitId = null) => sessionsApp.event(h, { ...completion, thread_id: tt.id }, new Date().toISOString(), { deliver: false, thread: tt, skipDefer: true, receiptSubmitId }),
    }),
    // The machine's receipt for the turn the hub is tracking, ended with its completion.
    endedReceipt(over = {}) {
      const hold = fx.hold();
      const receipt = { protocol: 1, id: hold.submit_id, disposition: 'accepted', turn_id: hold.turn_id, turn_state: 'ended', session_instance: target.session_instance, pane_generation: target.pane_generation,
        completion: { type: 'turn-ended', session: target.name, delivery_id: `ended-${hold.turn_id}`, receipt_turn_id: hold.turn_id, pane_generation: target.pane_generation, turn_end_seq: 1 }, ...over };
      return receipt;
    },
    capture: receipt => deliveryStatus.captureCompletionProof(hub, thread, target, { seam: 'receipt', receipt }),
  };
  return fx;
}

test('delivery status: a lead genuinely running its turn is working, and ordinary delivery agrees it must wait', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', `second ${ATTACHMENT}`] });
  assert.equal(fx.project(), undefined, 'an unattempted head the lead can take now has no special status');
  assert.equal(fx.admits(), true);
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 1, 'the real delivery sent the head');
  assert.equal(fx.target.queue.length, 1);
  assert.deepEqual(fx.project(), { state: 'working' });
  assert.equal(isWorking(fx.thread), true, 'the chat working indicator reads the same activity');
  assert.equal(fx.admits(), false);
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 1, 'ordinary delivery sends nothing while the turn runs');
  assert.equal(fx.target.queue[0].text.includes(ATTACHMENT), true, 'the queued attachment stays on the entry');
  // An empty queue has nothing to explain.
  fx.target.queue.length = 0;
  assert.equal(fx.project(), undefined);
});

test('delivery status: starting lasts two roster intervals, then falls back to the ordinary explanation', async t => {
  const created = Date.parse('2026-12-12T09:00:00.000Z');
  const fx = await deliveryFixture(t, { lead: { ready: false, status: 'starting', turn_ended: undefined, created_at: new Date(created).toISOString() } });
  assert.equal(deliveryStatus.STARTUP_GRACE_MS, 2 * deliveryStatus.ROSTER_INTERVAL_MS);
  assert.deepEqual(fx.project({ now: created + 1000 }), { state: 'starting' });
  assert.deepEqual(fx.project({ now: created + deliveryStatus.STARTUP_GRACE_MS - 1 }), { state: 'starting' });
  assert.equal(fx.project({ now: created + deliveryStatus.STARTUP_GRACE_MS }), undefined, 'a lead still not ready after the grace is not called starting');
  assert.equal(fx.admits(), false);
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 0, 'ordinary delivery waits for readiness');
  // The quota wait and a dead lead keep their own explanations.
  fx.target.status = 'waiting';
  assert.equal(fx.project({ now: created + 1000 }), undefined);
  fx.target.status = 'starting'; fx.target.live = false;
  assert.equal(fx.project({ now: created + 1000 }), undefined);
  fx.target.live = true; fx.target.permission_open = true;
  assert.equal(fx.project({ now: created + 1000 }), undefined, 'a hold wins over startup');
});

test('delivery chat exposes only safe proof and an exact retry settles the queued attachment once', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', `second ${ATTACHMENT}`] });
  await fx.deliver();
  const compact = { mode: 'latest', pending: [] };
  const response = await fx.hub.conditionalChat(fx.thread.id, { compact });
  const visible = reply => JSON.parse(reply.bodyBytes.toString()).thread.sessions.find(session => session.name === fx.target.name);
  assert.deepEqual(visible(response).delivery, { state: 'working' });
  assert.equal(fx.capture(fx.endedReceipt()).ok, true);
  const delayed = await fx.hub.conditionalChat(fx.thread.id, { compact, ifNoneMatch: response.etag });
  assert.equal(delayed.status, 200);
  const projected = visible(delayed).delivery;
  assert.equal(projected.state, 'delayed');
  assert.deepEqual(Object.keys(projected).sort(), ['retry_token', 'state']);
  const { retryDelivery } = require('../app/retry-delivery.js');
  const helpers = {
    recoverReady: async () => assert.fail('completion is not a readiness retry'),
    submitHead: (threadId, name, entryId) => fx.hub.withCoordinatedThread(threadId, async () => {
      const thread = await fx.hub.thread(threadId);
      const lead = thread.sessions.find(session => session.name === name);
      assert.equal(lead.queue[0].id, entryId);
      return sessionsApp.deliver(fx.hub, thread, lead);
    }),
  };
  const first = retryDelivery(fx.hub, fx.thread.id, projected.retry_token, helpers);
  const second = retryDelivery(fx.hub, fx.thread.id, projected.retry_token, helpers);
  assert.equal(first, second);
  assert.equal((await first).ok, true);
  assert.equal(fx.machine.submits.length, 2);
  assert.ok(fx.machine.submits[1].text.includes(ATTACHMENT));
  assert.deepEqual(await retryDelivery(fx.hub, fx.thread.id, projected.retry_token, helpers), { ok: true, delivery: null });
  assert.equal(fx.machine.submits.length, 2);
});

test('the user retry route submits the delayed head with its original attachment once', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', `second ${ATTACHMENT}`] });
  await fx.deliver();
  const proof = fx.endedReceipt();
  fx.machine.receipts.set(proof.id, proof);
  assert.equal(fx.capture(proof).ok, true);
  const { retry_token } = fx.project();
  const url = new URL(`http://localhost/wheelchair/api/threads/${fx.thread.id}/retry-delivery`);
  async function click(token) {
    const request = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ retry_token: token })); },
    };
    let status, body;
    const response = { writeHead(value) { status = value; }, end(raw) { body = JSON.parse(raw); } };
    await handle(fx.hub, request, response, url, false);
    return { status, body };
  }
  assert.deepEqual(await click('stale-token'), { status: 200, body: { ok: true, delivery: { state: 'delayed', retry_token } } });
  assert.equal(fx.machine.submits.length, 1);
  const retries = await Promise.all([click(retry_token), click(retry_token)]);
  assert.deepEqual(retries, Array(2).fill({ status: 200, body: { ok: true, delivery: null } }));
  assert.equal(fx.machine.submits.length, 2);
  assert.ok(fx.machine.submits[1].text.includes(ATTACHMENT));
  assert.deepEqual(await click(retry_token), { status: 200, body: { ok: true, delivery: null } });
  assert.equal(fx.machine.submits.length, 2);
});

for (const protocol of ['enrolled', 'legacy']) {
  test(`a same-thread event commits while an ordinary ${protocol} submit awaits its reply`, { timeout: 5000 }, async t => {
    const fx = await deliveryFixture(t, {
      queue: ['head while pending'],
      ...(protocol === 'legacy' ? { lead: { _lead_input_enrollment: undefined } } : {}),
    });
    await fx.hub.save(fx.thread);
    const { promise: entered, resolve: started } = Promise.withResolvers();
    const { promise: held, resolve: release } = Promise.withResolvers();
    t.after(release);
    const attempted = [];
    const call = fx.hub.call;
    fx.hub.call = async (...args) => {
      const [, route, method, request] = args;
      const endpoint = protocol === 'enrolled' ? '/v1/lead-input/' : '/v1/sessions/';
      if (method === 'POST' && route.startsWith(endpoint) && route.endsWith('/submit')) {
        attempted.push(request.id || request.submit_id);
        started();
        await held;
      }
      return call(...args);
    };

    const wake = sessionsApp.wakeOrdinary(fx.hub, fx.thread.id, fx.target.name);
    await entered;
    try {
      const input = { thread_id: fx.thread.id, session: fx.target.name, type: 'step', step: 'arrived', delivery_id: 'step-during-submit' };
      assert.deepEqual(await fx.hub.event(input), { ok: true });
      const current = await fx.hub.thread(fx.thread.id);
      const lead = current.sessions[0];
      assert.ok(current.delivered_ids.includes(input.delivery_id));
      assert.equal(lead.queue[0].submit_id, attempted[0]);
      assert.equal(lead.queue.length, 1);
      assert.deepEqual(await fx.hub.event(input), { ok: true, duplicate: true });
    } finally { release(); }
    await wake;
    const saved = await fx.hub.thread(fx.thread.id);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.deepEqual(attempted, [saved.sent[0].submit_id]);
    assert.equal(saved.delivered_ids.filter(id => id === 'step-during-submit').length, 1);
  });
}

test('delivery status: only fresh matching ready evidence makes a post-grace launch actionable', async t => {
  const created = Date.now() - deliveryStatus.STARTUP_GRACE_MS - 1000;
  const fx = await deliveryFixture(t, { lead: { ready: false, status: 'starting', first_message: false, turn_ended: undefined, created_at: new Date(created).toISOString() } });
  const remote = {
    name: fx.target.name, thread_id: fx.thread.id, managed: true, running: true, status: 'ready',
    session_instance: fx.target.session_instance, pane_generation: fx.target.pane_generation,
  };
  const at = Date.now();
  deliveryStatus.captureReadiness(fx.hub, fx.thread, fx.target, { ...remote, pane_generation: 99 }, at);
  assert.equal(fx.project({ now: at }), undefined);
  deliveryStatus.captureReadiness(fx.hub, fx.thread, fx.target, remote, at);
  const projected = fx.project({ now: at });
  assert.equal(projected.state, 'delayed');
  assert.equal(deliveryStatus.resolveRetry(fx.hub, fx.thread, projected.retry_token, { now: at }).kind, 'ready');
  assert.equal(fx.project({ now: at + deliveryStatus.ROSTER_INTERVAL_MS + 1 }), undefined);
  fx.target.first_message = true;
  assert.deepEqual(fx.project({ now: at }), { state: 'delayed' });
});

test('delivery status: an exact ended receipt for the tracked turn is delayed before any attempt, and one retry settles it', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', `second ${ATTACHMENT}`, 'third'] });
  await fx.deliver();
  const hold = fx.hold();
  assert.equal(fx.target.turn_ended, false);
  assert.deepEqual(fx.project(), { state: 'working' }, 'no proof yet: the hub sees a running turn');
  fx.machine.receipts.set(hold.submit_id, fx.endedReceipt());
  const callsBefore = fx.machine.calls.length;
  assert.deepEqual(fx.project(), { state: 'working' }, 'polling never reads the machine');
  assert.equal(fx.machine.calls.length, callsBefore);
  assert.deepEqual(await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target), { captured: true, seam: 'receipt' });
  assert.equal(fx.machine.calls.at(-1).route, `/v1/lead-input/lead-a/receipts/${hold.submit_id}`);
  const shown = fx.project();
  assert.deepEqual(Object.keys(shown).sort(), ['retry_token', 'state']);
  assert.equal(shown.state, 'delayed');
  assert.equal(isWorking(fx.thread), true, 'the hub still shows the unfinished turn');
  assert.equal(fx.admits(), false);
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 1, 'admission still honors the turn-ended gate until the completion is applied');
  assert.deepEqual(fx.target.queue.map(entry => entry.id), ['q2', 'q3'], 'the queue is untouched, in order');

  const retry = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.equal(retry.eligible, true);
  assert.equal(retry.kind, 'completion');
  assert.equal(retry.seam, 'receipt');
  assert.equal(retry.target, fx.target);
  assert.equal(retry.entry.id, 'q2');
  assert.equal(retry.completion.delivery_id, `ended-${hold.turn_id}`);
  assert.equal(retry.completion.thread_id, fx.thread.id);
  assert.equal(await fx.settle(), true, 'the existing completion path applied it');
  assert.equal(fx.target.turn_ended, true);
  assert.equal(fx.project(), undefined, 'resolved');
  const again = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.deepEqual([again.eligible, again.reason, again.current], [false, 'resolved', undefined]);
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 2, 'the next queued entry now goes out, once');
  assert.equal(fx.machine.submits[1].text.includes(ATTACHMENT), true, 'its attachment travels with it');
  assert.deepEqual(fx.target.queue.map(entry => entry.id), ['q3']);
});

test('delivery status: evidence for another launch, pane, turn or input never makes a running turn delayed', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'] });
  await fx.deliver();
  const good = () => fx.endedReceipt();
  // Control: the same receipt, unmodified, is accepted.
  assert.equal(fx.capture(good()).ok, true);
  assert.equal(fx.project().state, 'delayed');
  deliveryStatus.forgetCompletionProof(fx.hub, fx.thread, fx.target);
  assert.deepEqual(fx.project(), { state: 'working' });
  const rejected = {
    'another input': { id: 'someone-elses-input' },
    'another turn': { turn_id: 'turn-99' },
    'another launch': { session_instance: 'inst-0' },
    'another pane': { pane_generation: 0 },
    'a turn still running': { turn_state: 'running' },
    'not accepted': { disposition: 'pending' },
    'no completion': { completion: null },
    'a completion for another turn': { completion: { ...good().completion, receipt_turn_id: 'turn-99' } },
    'a completion for another pane': { completion: { ...good().completion, pane_generation: 7 } },
    'a completion for another session': { completion: { ...good().completion, session: 'lead-b' } },
    'a completion of another type': { completion: { ...good().completion, type: 'idle' } },
    'a completion with no delivery identity': { completion: { ...good().completion, delivery_id: undefined } },
  };
  for (const [label, over] of Object.entries(rejected)) {
    const result = fx.capture({ ...good(), ...over });
    assert.equal(result.ok, false, label);
    assert.deepEqual(fx.project(), { state: 'working' }, label);
  }
  // A completion the hub already applied is stale.
  fx.thread.delivered_ids = [good().completion.delivery_id];
  assert.equal(fx.capture(good()).ok, false);
  fx.thread.delivered_ids = [];
  // A bare idle bit is not completion, in any form the hub records.
  Object.assign(fx.target, { idle_ended_at: new Date().toISOString(), turn_end_reason: 'idle', status: 'ready' });
  assert.deepEqual(fx.project(), { state: 'working' });
  // Two overlapping turns: proof of one says nothing about the other.
  const hold = fx.hold();
  fx.target.active_turns['turn-x'] = { submit_id: 'other', turn_id: 'turn-x', session: 'lead-a', pane_generation: 1, session_instance: 'inst-1' };
  assert.equal(fx.capture(good()).ok, false);
  delete fx.target.active_turns['turn-x'];
  assert.equal(fx.hold(), hold);

  // Proof taken earlier stops counting the moment the lead it described is gone.
  const stale = {
    'launch replaced': () => { fx.target.session_instance = 'inst-2'; },
    'pane replaced': () => { fx.target.pane_generation = 2; },
    'newer turn tracked': () => { fx.target.active_turns = { 'turn-2': { ...hold, submit_id: 'newer', turn_id: 'turn-2' } }; fx.target.active_completion_hold = fx.target.active_turns['turn-2']; },
    'turn finished': () => { fx.target.turn_ended = true; },
    'completion delivered': () => { fx.thread.delivered_ids = [good().completion.delivery_id]; },
    'lead no longer live': () => { fx.target.live = false; },
    'another lead active': () => { fx.thread.active_lead = 'lead-b'; fx.thread.sessions.push({ name: 'lead-b', role: 'lead', live: true, ready: true, turn_ended: true, queue: [] }); },
  };
  for (const [label, change] of Object.entries(stale)) {
    const snapshot = structuredClone(fx.target);
    const lead = fx.thread.active_lead, sessionsBefore = fx.thread.sessions.length, delivered = fx.thread.delivered_ids;
    assert.equal(fx.capture(good()).ok, true, `${label}: proof captured against the current lead`);
    assert.equal(fx.project().state, 'delayed', label);
    const { retry_token } = fx.project();
    change();
    const shown = fx.project();
    assert.notEqual(shown?.state, 'delayed', label);
    assert.equal(deliveryStatus.resolveRetry(fx.hub, fx.thread, retry_token).eligible, false, label);
    Object.keys(fx.target).forEach(key => { delete fx.target[key]; });
    Object.assign(fx.target, snapshot);
    Object.assign(fx.thread, { active_lead: lead, delivered_ids: delivered }); fx.thread.sessions.length = sessionsBefore;
    deliveryStatus.forgetCompletionProof(fx.hub, fx.thread, fx.target);
  }
  assert.deepEqual(fx.project(), { state: 'working' }, 'control after every mutation was undone');
});

test('delivery status: holds keep their own explanation, with or without proof', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'] });
  await fx.deliver();
  assert.equal(fx.capture(fx.endedReceipt()).ok, true);
  assert.equal(fx.project().state, 'delayed');
  const future = new Date(Date.now() + 3_600_000).toISOString();
  const holds = {
    'permission prompt': target => { target.permission_open = true; },
    'needs-you prompt': target => { target.needs_open = true; },
    'account limit': target => { target.limited_until = future; },
    'review or restart hold': target => { target.restart_hold = true; },
    'retained queue': target => { target.retain_queue = true; },
    'switching accounts': target => { target.switching = { id: 'sw' }; },
    'recovery': target => { target.recovery = { attempt: { id: 'r' } }; },
    'compaction': target => { target.compacting = true; target.compacting_since = new Date().toISOString(); },
    'reconcile pending': target => { target.pending_submit_reconcile = true; },
    'awaiting a turn end': target => { target.awaiting_turn_end_seq = 4; },
    'buffered draft at the head': target => { target.queue[0]._lead_input = { id: 'b', protocol: 'enrolled', state: 'buffered' }; target.queue[0].submit_id = 'b'; },
  };
  for (const [label, apply] of Object.entries(holds)) {
    const before = structuredClone(fx.target);
    apply(fx.target);
    assert.equal(fx.project(), undefined, `${label}: proof does not bypass it`);
    // Real admission, with the running turn lifted, refuses for every hold but a buffered draft, which it
    // retries with Enter alone; that draft belongs to the pane and keeps its own explanation either way.
    const liftedTurn = sessionsApp.canDeliver(fx.hub, fx.thread, { ...fx.target, turn_ended: true, active_turns: undefined, active_completion_hold: undefined });
    assert.equal(liftedTurn, label === 'buffered draft at the head', `${label}: real admission`);
    Object.keys(fx.target).forEach(key => { delete fx.target[key]; });
    Object.assign(fx.target, before);
    assert.equal(fx.project().state, 'delayed', `${label}: lifted`);
  }
  // Frozen thread, archive hold and handoff are the thread's own explanations.
  fx.thread._archive_input_hold = { id: 'hold' };
  assert.equal(fx.project(), undefined);
  delete fx.thread._archive_input_hold;
  fx.thread.handed_off = true;
  assert.equal(fx.project(), undefined);
  fx.thread.handed_off = false;
  // The same holds with no proof at all leave a running turn unexplained rather than "working".
  deliveryStatus.forgetCompletionProof(fx.hub, fx.thread, fx.target);
  fx.target.permission_open = true;
  assert.equal(fx.project(), undefined);
});

test('delivery status: a failed head is delayed with a token; an unattempted or cleanly refused head is not', async t => {
  const fx = await deliveryFixture(t, { queue: [`first ${ATTACHMENT}`, 'second'] });
  assert.equal(fx.admits(), true);
  assert.equal(fx.project(), undefined, 'unattempted: delivery will take it on the next pass');
  fx.machine.mode = 'fail';
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 0);
  const head = fx.target.queue[0];
  assert.ok(head.submit_id && head._lead_input?.protocol === 'enrolled', 'the real attempt reserved the head');
  assert.ok(fx.target.delivery_error);
  assert.equal(fx.admits(), true, 'ordinary delivery will try again by itself');
  const shown = fx.project();
  assert.equal(shown.state, 'delayed');
  assert.match(shown.retry_token, /^t1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(shown.retry_token.slice(3), 'base64url').length, 32);
  for (const value of [head.submit_id, fx.thread.id]) {
    assert.equal(shown.retry_token.includes(value), false, 'the token carries no raw long identifier');
  }
  assert.deepEqual(fx.project(), shown, 'the token is stable between polls');

  // A valid blocker keeps the ordinary explanation even though the head has failed: the delay is not the lead's to fix.
  for (const [label, apply] of Object.entries({
    'permission prompt': target => { target.permission_open = true; },
    'account limit': target => { target.limited_until = new Date(Date.now() + 3_600_000).toISOString(); },
    'restart hold': target => { target.restart_hold = true; },
    'unsettled completion hold': target => { target.active_completion_hold = { submit_id: 'earlier', turn_id: 'turn-0' }; },
  })) {
    apply(fx.target);
    assert.equal(fx.admits(), false, `${label}: real admission refuses`);
    assert.equal(fx.project(), undefined, label);
    for (const key of ['permission_open', 'limited_until', 'restart_hold', 'active_completion_hold']) delete fx.target[key];
  }
  assert.equal(fx.project().state, 'delayed', 'blockers lifted');

  // Retry: the same entry, the same submission identity, the attachment intact, delivered once.
  const retry = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.equal(retry.eligible, true);
  assert.equal(retry.kind, 'head');
  assert.equal(retry.entry, head);
  assert.equal(retry.target, fx.target);
  const submitId = head.submit_id;
  fx.machine.mode = 'accept';
  await fx.deliver();
  assert.equal(fx.machine.submits.length, 1);
  assert.equal(fx.machine.submits[0].id, submitId, 'same submission identity');
  assert.equal(fx.machine.submits[0].text.includes(ATTACHMENT), true);
  assert.equal(fx.project().state, 'working');
  assert.equal(fx.project().retry_token, undefined);
  const resolved = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.deepEqual([resolved.eligible, resolved.reason], [false, 'resolved'], 'a click on a delay the lead has moved past reports the current state');
  assert.deepEqual(resolved.current, { state: 'working' });
});

test('delivery status: token binds the exact head, attempt and lead, and goes stale with any of them', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'] });
  fx.machine.mode = 'fail';
  await fx.deliver();
  const first = fx.project();
  assert.equal(first.state, 'delayed');
  const check = token => deliveryStatus.resolveRetry(fx.hub, fx.thread, token);
  assert.equal(check(first.retry_token).eligible, true);
  for (const bad of [undefined, null, '', 'nope', first.retry_token + 'x', first.retry_token.slice(0, -2), first.retry_token.replace(/^t1\./, 't2.'), { retry_token: first.retry_token }]) {
    const result = check(bad);
    assert.equal(result.eligible, false);
    assert.match(result.reason, /^(invalid|stale)$/);
  }
  // A second failed attempt is new evidence: the first token no longer authorizes anything.
  await new Promise(resolve => setTimeout(resolve, 5));
  await fx.deliver();
  const second = fx.project();
  assert.equal(second.state, 'delayed');
  assert.notEqual(second.retry_token, first.retry_token);
  assert.deepEqual([check(first.retry_token).eligible, check(first.retry_token).reason], [false, 'stale']);
  assert.equal(check(second.retry_token).eligible, true);
  // Tokens from another hub's private key, or another lead's identity, are refused.
  const other = await deliveryFixture(t, { queue: ['first', 'second'] });
  other.machine.mode = 'fail';
  await other.deliver();
  assert.equal(check(other.project().retry_token).eligible, false);
  const launched = fx.target.session_instance;
  fx.target.session_instance = 'inst-2';
  assert.equal(check(second.retry_token).eligible, false, 'a replaced launch');
  fx.target.session_instance = launched;
  assert.equal(check(second.retry_token).eligible, true);
  // Taking back the head moves the delay to a different entry.
  const taken = fx.target.queue.shift();
  assert.equal(taken.id, 'q1');
  assert.equal(fx.project(), undefined, 'the next entry was never attempted');
  const gone = check(second.retry_token);
  assert.deepEqual([gone.eligible, gone.reason, gone.current], [false, 'resolved', undefined]);
  // An empty queue has nothing to retry.
  fx.target.queue.length = 0;
  assert.equal(check(second.retry_token).reason, 'resolved');
});

test('delivery status: an unanswered reservation is delayed only after the configured wait', async t => {
  const fx = await deliveryFixture(t, { queue: ['first'] });
  fx.machine.mode = 'fail';
  await fx.deliver();
  // The failure is cleared (a later pass forgot it); what remains is the real reservation the machine never answered.
  delete fx.target.delivery_error;
  const dispatched = Date.parse(fx.target.queue[0]._lead_input.dispatched_at);
  assert.equal(fx.target.queue[0]._lead_input.state, 'possible_dispatch');
  assert.equal(fx.project({ now: dispatched + deliveryStatus.RECEIPT_DEADLINE_MS - 1 }), undefined, 'still within the wait');
  const elapsed = fx.project({ now: dispatched + deliveryStatus.RECEIPT_DEADLINE_MS });
  assert.equal(elapsed.state, 'delayed');
  assert.ok(elapsed.retry_token);
  assert.equal(deliveryStatus.project(fx.hub, fx.thread, fx.target, { now: dispatched + 1000, receiptDeadlineMs: 500 }).state, 'delayed', 'the wait is configurable');
  // A machine refusal that left no effect clears the reservation, so there is nothing to bind: not delayed.
  const refused = await deliveryFixture(t, { queue: ['first'] });
  refused.machine.mode = 'no_effect';
  await refused.deliver();
  assert.ok(refused.target.delivery_error, 'the real refusal recorded an error');
  assert.equal(refused.target.queue[0].submit_id, undefined);
  assert.equal(refused.project(), undefined);
  assert.equal(refused.admits(), true, 'ordinary delivery just tries again');
  // A buffered head, even long unanswered, is the pane's own explanation.
  fx.target.queue[0]._lead_input.state = 'buffered';
  assert.equal(fx.project({ now: dispatched + 10 * deliveryStatus.RECEIPT_DEADLINE_MS }), undefined);
});

test('delivery status: the probe reads only the exact tracked input, once, and a failed or unfinished read proves nothing', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'] });
  await fx.deliver();
  const hold = fx.hold();
  // Nothing recorded for the input yet (machine says absent), a running receipt and a failed read all prove nothing.
  assert.deepEqual(await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target), { captured: false, reason: 'receipt is for another input' });
  fx.machine.receipts.set(hold.submit_id, fx.endedReceipt({ turn_state: 'running', completion: null }));
  assert.equal((await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target)).captured, false);
  const original = fx.hub.call;
  fx.hub.call = async () => { throw new Error('machine unreachable'); };
  assert.deepEqual(await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target), { captured: false, reason: 'read failed' });
  fx.hub.call = original;
  assert.deepEqual(fx.project(), { state: 'working' });
  // Concurrent probes for one lead share a single machine read, and it is a GET of that one receipt.
  fx.machine.receipts.set(hold.submit_id, fx.endedReceipt());
  fx.machine.probes = 0; const calls = fx.machine.calls.length;
  const results = await Promise.all([1, 2, 3].map(() => deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target)));
  assert.deepEqual(results, Array(3).fill({ captured: true, seam: 'receipt' }));
  assert.equal(fx.machine.probes, 1);
  assert.deepEqual(fx.machine.calls.slice(calls).map(call => [call.method, call.route]), [['GET', `/v1/lead-input/lead-a/receipts/${hold.submit_id}`]]);
  // A read that returns after the lead moved on proves nothing about the lead it now is.
  deliveryStatus.forgetCompletionProof(fx.hub, fx.thread, fx.target);
  let release; const gate = new Promise(resolve => { release = resolve; });
  fx.hub.call = async (...args) => { await gate; return original(...args); };
  const late = deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target);
  fx.target.session_instance = 'inst-2';
  release();
  assert.equal((await late).captured, false);
  fx.hub.call = original; fx.target.session_instance = 'inst-1';
  assert.deepEqual(fx.project(), { state: 'working' });
  // Nothing to look for when the lead is not running a tracked turn, or is not the active lead.
  fx.thread.sessions.push({ name: 'lead-b', role: 'lead', live: true, ready: true, turn_ended: true, queue: [] });
  fx.thread.active_lead = 'lead-b';
  const before = fx.machine.calls.length;
  assert.equal((await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target)).captured, false);
  assert.equal(fx.machine.calls.length, before);
});

test('delivery status: proof and token live only in private memory, and a poll exposes just the two fields', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'] });
  await fx.deliver();
  fx.machine.receipts.set(fx.hold().submit_id, fx.endedReceipt());
  await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target);
  const shown = fx.project();
  assert.equal(shown.state, 'delayed');
  const saved = JSON.stringify(fx.thread);
  assert.equal(saved.includes(shown.retry_token), false);
  assert.equal(saved.includes(`ended-${fx.hold().turn_id}`), false, 'the completion identity is not written to the thread');
  assert.deepEqual(Object.keys(shown).sort(), ['retry_token', 'state']);
  const other = await deliveryFixture(t, { queue: ['first'] });
  assert.equal(deliveryStatus.captureCompletionProof(other.hub, other.thread, other.target, { seam: 'receipt', receipt: {} }).ok, false);
  // Proof kept for one hub is invisible to another, and a restart (a fresh hub) starts with none.
  assert.equal(deliveryStatus.resolveRetry(other.hub, fx.thread, shown.retry_token).eligible, false);
});

test('delivery status: a legacy submission proves completion only when the active one is done', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'], lead: { cli: 'codex', provider: 'gpt', model: 'gpt-5', _lead_input_enrollment: undefined } });
  await fx.deliver();
  assert.equal(fx.machine.legacySubmits.length, 1, 'the real delivery took the legacy path');
  const submitId = fx.target.active_submit_id;
  assert.ok(submitId);
  assert.equal(fx.target.turn_ended, false);
  assert.deepEqual(fx.project(), { state: 'working' });
  assert.deepEqual(await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target), { captured: false, reason: 'submission is not done' });
  assert.deepEqual(fx.project(), { state: 'working' });
  const capture = submission => deliveryStatus.captureCompletionProof(fx.hub, fx.thread, fx.target, { seam: 'legacy', submission });
  assert.equal(capture({ id: 'another', state: 'done' }).ok, false);
  assert.equal(capture({ id: submitId, state: 'aborted' }).ok, false);
  assert.equal(capture({ id: submitId, state: 'unknown' }).ok, false);
  fx.machine.submissions.set(submitId, { id: submitId, state: 'done' });
  assert.deepEqual(await deliveryStatus.probeCompletionProof(fx.hub, fx.thread, fx.target), { captured: true, seam: 'legacy' });
  assert.equal(fx.machine.calls.at(-1).route, `/v1/sessions/lead-a/submit/${submitId}`);
  const shown = fx.project();
  assert.equal(shown.state, 'delayed');
  assert.equal(fx.admits(), false, 'the hub still holds the turn open');
  await fx.deliver();
  assert.equal(fx.machine.legacySubmits.length, 1, 'ordinary delivery waits');
  const retry = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.deepEqual([retry.eligible, retry.kind, retry.seam, retry.completion], [true, 'completion', 'legacy', null]);
  // The submission is replaced by a newer one: the proof is for the old turn.
  fx.target.active_submit_id = 'newer-submission';
  assert.deepEqual(fx.project(), { state: 'working' });
  fx.target.active_submit_id = submitId; fx.target.pane_generation = 2;
  assert.deepEqual(fx.project(), { state: 'working' }, 'another pane');
  // A structured pane's completion arrives by its own event, not by a done submission.
  fx.target.pane_generation = 1; fx.target.hook_transport = 'structured-stop';
  assert.deepEqual(fx.project(), { state: 'working' });
});

test('delivery status: a managed completion must carry the saved generation, and applies through the normal event', async t => {
  const fx = await deliveryFixture(t, { queue: ['first', 'second'], lead: { turn_ended: false, managed_turn_generation: 'gen-1', turn_started_at: new Date().toISOString() } });
  const completion = { type: 'turn-ended', session: 'lead-a', thread_id: 'status-thread', generation: 'gen-1', delivery_id: 'managed-1', turn_end_seq: 3, pane_generation: 1 };
  const capture = over => deliveryStatus.captureCompletionProof(fx.hub, fx.thread, fx.target, { seam: 'managed', completion: { ...completion, ...over } });
  assert.deepEqual(fx.project(), { state: 'working' });
  for (const over of [{ generation: 'gen-0' }, { generation: undefined }, { session: 'lead-b' }, { type: 'idle' }, { turn_end_seq: undefined }, { pane_generation: 4 }, { delivery_id: undefined }]) {
    assert.equal(capture(over).ok, false, JSON.stringify(over));
    assert.deepEqual(fx.project(), { state: 'working' }, JSON.stringify(over));
  }
  assert.equal(capture({}).ok, true);
  const shown = fx.project();
  assert.equal(shown.state, 'delayed');
  fx.target.managed_turn_generation = 'gen-2';
  assert.deepEqual(fx.project(), { state: 'working' }, 'a newer generation outdates the proof');
  fx.target.managed_turn_generation = 'gen-1';
  assert.deepEqual(fx.project(), { state: 'working' }, 'a proof that stopped matching is forgotten, not revived');
  assert.equal(capture({}).ok, true);
  assert.equal(fx.project().state, 'delayed');
  const retry = deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token);
  assert.deepEqual([retry.eligible, retry.kind, retry.seam, retry.completion.generation], [true, 'completion', 'managed', 'gen-1']);
  await fx.deliver();
  assert.equal(fx.machine.submits.length + fx.machine.legacySubmits.length, 0, 'the real delivery path still refuses while the hub shows the turn open');
  await sessionsApp.event(fx.hub, retry.completion, new Date().toISOString(), { recovered: true, deliver: false, thread: fx.thread });
  assert.equal(fx.target.turn_ended, true, 'the existing event path ended the turn');
  assert.equal(fx.project(), undefined);
  assert.equal(deliveryStatus.resolveRetry(fx.hub, fx.thread, shown.retry_token).reason, 'resolved');
});

test('large navigation polls negotiate gzip and preserve the public JSON', async () => {
  const hub = { sessions: async () => [{ machine: 'hub', sessions: [], label: 'repeat'.repeat(2000) }] };
  const fetchPoll = async encoding => {
    let headers, body;
    await handle(hub, { method: 'GET', headers: { 'accept-encoding': encoding } }, {
      writeHead(status, h) { assert.equal(status, 200); headers = h; },
      end(data) { body = data; },
    }, new URL('http://localhost/wheelchair/api/sessions'), false);
    assert.equal(headers.vary, 'Accept-Encoding');
    return { headers, body };
  };
  const plain = await fetchPoll('gzip;q=0, *');
  assert.equal(plain.headers['content-encoding'], undefined);
  const zipped = await fetchPoll('br, gzip');
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.ok(zipped.body.length < plain.body.length);
  assert.equal(require('node:zlib').gunzipSync(zipped.body).toString(), plain.body);
});

test('a native pending receipt is sending until the deadline, but a failed dispatch is immediately retryable', async t => {
  const fx = await deliveryFixture(t, { lead: { transport: 'native', cli: 'agy', account: 'default-gemini' } });
  fx.machine.mode = 'pending';
  await fx.deliver();
  const record = fx.target.queue[0]._lead_input;
  assert.equal(record.state, 'pending');
  assert.equal(fx.target.delivery_error, undefined);
  const at = Date.parse(record.dispatched_at);
  assert.equal(fx.project({ now: at + 12000 })?.retry_token, undefined);
  assert.ok(fx.project({ now: at + 30000 })?.retry_token);
  fx.target.delivery_error = { at: new Date(at + 100).toISOString(), text: 'machine unavailable' };
  assert.ok(fx.project({ now: at + 101 })?.retry_token);
});

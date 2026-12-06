'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { SETTLE_MS, State } = require('../app/state');
const { Hub } = require('../app/hub');
const { discoverSlug } = require('../app/views');
const { handle } = require('../app/routes');

const rows = [
  {id:'alpha',title:'Alpha',updated_at:'2020-01-02',provider:'codex',sessions:[{name:'lead',role:'lead',live:true,ready:true,created_at:'2020-01-01'}],cards:[{kind:'done'}],queues:{},pinned:{}},
  {id:'beta',title:'Beta',updated_at:'2020-01-01',provider:'claude',sessions:[],cards:[],queues:{},pinned:{}},
];
async function request(hub) {
  let body;
  await handle(hub, {method:'GET'}, {writeHead(){}, end(s){body=JSON.parse(s);}}, new URL('http://localhost/wheelchair/api/threads?view=list'), false);
  return body;
}
async function setup() {
  const dir = await makeTemp('snapshot-'); const hub = new Hub({stateDir:dir});
  await hub.state.init();
  for (const row of rows) await fs.writeFile(hub.threadPath(row.id), JSON.stringify(row));
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 200));
  return hub;
}
test('thread snapshots track external and internal changes and are frozen', async () => {
  const hub = await setup(); const state = hub.state; const file = hub.threadPath('alpha');
  let reads = 0; const read = fs.readFile;
  fs.readFile = async (...args) => { if (String(args[0]).startsWith(state.threadsDir)) reads++; return read(...args); };
  try {
    const first = await state.allThreads(); assert.equal(reads, 2);
    await state.allThreads(); assert.equal(reads, 2);
    assert.throws(() => { first[0].sessions[0].live = false; }, TypeError);
    await fs.utimes(file, 1700000000, 1700000000);
    const old = await fs.stat(file);
    await new Promise(resolve => setTimeout(resolve, 20));
    let contents = await read(file, 'utf8'); contents = contents.replace('Alpha', 'Omega');
    await fs.writeFile(file, contents); await fs.utimes(file, old.atime, old.mtime);
    const after = await fs.stat(file); assert.equal(after.mtimeMs, old.mtimeMs); assert.equal(after.size, old.size); assert.equal(after.ino, old.ino);
    assert.equal((await state.threadSnapshot('alpha')).title, 'Omega');
    await fs.writeFile(file, contents.replace('Omega', 'Longer name')); assert.equal((await state.allThreads())[0].title, 'Longer name');
    const replacement = file + '.tmp'; await fs.writeFile(replacement, JSON.stringify({...rows[0], title:'Replaced'})); await fs.rename(replacement,file);
    assert.equal((await state.allThreads())[0].title, 'Replaced');
    await fs.writeFile(hub.threadPath('gamma'), JSON.stringify({...rows[1],id:'gamma'})); assert.equal((await state.allThreads()).length,3);
    await fs.unlink(hub.threadPath('gamma')); assert.equal((await state.allThreads()).length,2);
    const mutable = await state.thread('alpha'); mutable.title='Saved'; await state.save(mutable); assert.equal((await state.allThreads())[0].title,'Saved');
    await fs.writeFile(file, 'null'); await assert.rejects(state.threadSnapshot('alpha'), {status:404});
    await fs.writeFile(file, '{'); await assert.rejects(state.allThreads(), SyntaxError); await assert.rejects(state.allThreads(), SyntaxError);
  } finally { fs.readFile = read; }
});
test('recent rewrites are reread and settled files reuse their cached record', async () => {
  const state = new State(await makeTemp('snapshot-settle-')); await state.init();
  const file = state.threadPath('alpha');
  await fs.writeFile(file, JSON.stringify(rows[0]));
  await state.allThreads();
  const contents = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, contents.replace('Alpha', 'Omega'));
  assert.equal((await state.allThreads()).find(thread => thread.id === 'alpha').title, 'Omega');
  assert.equal((await state.threadSnapshot('alpha')).title, 'Omega');

  const id = 'settled'; const settledFile = state.threadPath(id);
  await fs.writeFile(settledFile, JSON.stringify({...rows[1], id}));
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 200));
  const read = fs.readFile; let reads = 0;
  fs.readFile = async (...args) => { if (String(args[0]) === settledFile) reads++; return read(...args); };
  try {
    await state.threadSnapshot(id);
    assert.equal(reads, 1);
    await state.threadSnapshot(id);
    assert.equal(reads, 1);
  } finally { fs.readFile = read; }
});
test('list matches the captured response without rereading unchanged files', async () => {
  const hub = await setup(); const expected = JSON.parse(await fs.readFile(path.join(__dirname,'fixtures/thread-list-before.json')));
  assert.deepEqual(await request(hub), expected);
  hub.thread = () => { throw new Error('unexpected mutable read'); };
  const read = fs.readFile; let reads=0; fs.readFile = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) reads++; return read(...args); };
  try { assert.deepEqual(await request(hub), expected); assert.equal(reads,0); } finally { fs.readFile=read; }
});
test('slug discovery is read-only and missing or already present slugs return null', async () => {
  const thread = Object.freeze({id:'x',slug:'already',worktree:'/missing'});
  assert.equal(await discoverSlug(thread), null); assert.deepEqual(thread,{id:'x',slug:'already',worktree:'/missing'});
});

test('legacy provider migration is persisted by list and chat', async () => {
  const hub = await setup();
  const legacy = {...rows[1], cli:'codex', sessions:[{name:'worker',role:'worker'}], provider:undefined};
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify(legacy));
  const list = await request(hub);
  assert.equal(list.threads.find(t => t.id === 'beta').provider, 'gpt');
  assert.equal((await hub.state.thread('beta')).provider, 'gpt');
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify(legacy));
  const result = await hub.chat('beta');
  assert.equal(result.thread.provider, 'gpt');
  assert.equal((await hub.state.thread('beta')).provider, 'gpt');
});

test('chat reuses thread and parent snapshots under the lock', async () => {
  const hub = await setup();
  const parent = {...rows[1], cards:[], pinned:{}, queues:{}};
  const child = {...rows[0], parent:'beta', sessions:[], cards:[], pinned:{}, queues:{}};
  await fs.writeFile(hub.threadPath('alpha'), JSON.stringify(child));
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify(parent));
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS + 200));
  const before = await hub.chat('alpha');
  const read = fs.readFile; let reads = 0;
  fs.readFile = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) reads++; return read(...args); };
  try { assert.deepEqual(await hub.chat('alpha'), before); assert.equal(reads, 0); } finally { fs.readFile=read; }
});

test('list reads immediately and defers legacy migration under a held lock', async () => {
  const hub = await setup();
  await fs.writeFile(hub.threadPath('alpha'), JSON.stringify({ ...rows[0], provider: undefined, cli: 'codex' }));
  let release, entered; const gate = new Promise(r => { release = r; }); const inside = new Promise(r => { entered = r; });
  const lock = hub.withThread('alpha', async () => { entered(); await gate; });
  try {
    await inside;
    const result = await Promise.race([request(hub), new Promise((_, reject) => setTimeout(() => reject(new Error('list blocked')), 1000))]);
    assert.equal(result.threads.find(t => t.id === 'alpha').provider, 'gpt');
    assert.equal((await hub.state.thread('alpha')).provider, undefined);
  } finally { release(); await lock; }
  await hub.threadLocks.get('alpha');
  assert.equal((await hub.state.thread('alpha')).provider, 'gpt');
});

test('held lock returns discovered slug and status while persistence waits', async () => {
  const { execFileSync } = require('node:child_process');
  const hub = await setup(); const worktree = await makeTemp('slug-locked-');
  const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { stdio: 'ignore' });
  git('init'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'base');
  await fs.mkdir(path.join(worktree, 'docs/plans/new-plan'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs/plans/new-plan/PLAN.md'), '---\nstatus: implementing\n---\n');
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify({ ...rows[1], worktree, last_status: 'approved' }));
  let release, entered; const gate = new Promise(r => { release = r; }); const inside = new Promise(r => { entered = r; });
  const lock = hub.withThread('beta', async () => { entered(); await gate; });
  try {
    await inside;
    const result = await Promise.race([request(hub), new Promise((_, reject) => setTimeout(() => reject(new Error('list blocked')), 1000))]);
    const row = result.threads.find(t => t.id === 'beta');
    assert.equal(row.slug, 'new-plan'); assert.equal(row.status.key, 'building');
    assert.equal((await hub.state.thread('beta')).slug, undefined);
  } finally { release(); await lock; }
  await hub.threadLocks.get('beta');
  const stored = await hub.state.thread('beta'); assert.equal(stored.slug, 'new-plan'); assert.equal(stored.last_status, 'implementing');
});

test('recordSlug rejects a changed worktree before persistence', async () => {
  const hub = await setup(); const old = await makeTemp('old-tree-'); const newer = await makeTemp('new-tree-');
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify({ ...rows[1], worktree: old }));
  const snapshot = structuredClone(await hub.threadSnapshot('beta'));
  let release, entered; const gate = new Promise(r => { release = r; }); const inside = new Promise(r => { entered = r; });
  const lock = hub.withThread('beta', async () => { entered(); await gate; const thread = await hub.thread('beta'); thread.worktree = newer; await hub.save(thread); });
  try { await inside; assert.equal(await require('../app/views').recordSlug(hub, snapshot, 'new-plan'), false); }
  finally { release(); await lock; }
  await hub.threadLocks.get('beta'); assert.equal((await hub.state.thread('beta')).slug, undefined); assert.equal(snapshot.slug, undefined);
});

test('discovery is read-only and the list saves and returns a discovered slug', async () => {
  const {execFileSync} = require('node:child_process');
  const hub = await setup(); const worktree=await makeTemp('slug-repo-');
  const git=(...args)=>execFileSync('git',['-C',worktree,...args],{stdio:'ignore'});
  git('init'); git('-c','user.name=Test','-c','user.email=test@example.com','commit','--allow-empty','-m','base');
  await fs.mkdir(path.join(worktree,'docs/plans/new-plan'),{recursive:true});
  await fs.writeFile(path.join(worktree,'docs/plans/new-plan/PLAN.md'),'plan');
  const original = {...rows[1],worktree,updated_at:'2020-01-01'};
  await fs.writeFile(hub.threadPath('beta'), JSON.stringify(original));
  const frozen = await hub.threadSnapshot('beta');
  assert.equal(await discoverSlug(frozen),'new-plan');
  assert.deepEqual(await hub.state.thread('beta'), original);
  let registered; hub.registerPlan=async p=>{registered=p;};
  const result=await request(hub); const found=result.threads.find(t=>t.id==='beta');
  assert.equal(found.slug,'new-plan'); assert.notEqual(found.updated_at,original.updated_at);
  assert.equal((await hub.state.thread('beta')).slug,'new-plan');
  assert.equal(registered,path.join(worktree,'docs/plans/new-plan'));
});

test('a save finishing during listing appears after joining the thread lock', async () => {
  const hub = await setup();
  let listed; const listingStarted = new Promise(resolve => { listed=resolve; });
  let resume; const gate = new Promise(resolve => { resume=resolve; });
  const all = hub.allThreads.bind(hub);
  hub.allThreads = async () => { const result=await all(); listed(); await gate; return result; };
  const pending=request(hub); await listingStarted;
  await hub.withThread('alpha', async () => { const thread=await hub.thread('alpha'); thread.title='During listing'; await hub.save(thread); });
  resume(); assert.equal((await pending).threads.find(t=>t.id==='alpha').title,'During listing');
});

test('startup sweep compacts oversized multi-session, archived, and legacy threads without cache admission and is idempotent', async () => {
  const dir = await makeTemp('sweep-compact-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  const bigBrief = (label) => `[wc:role]\nRead rules\n${label} ` + 'B'.repeat(24000);
  const bigInitial = 'P'.repeat(24000);
  const thread = {
    id: 'oversized',
    title: 'Oversized Thread',
    updated_at: '2025-02-03T04:05:06.000Z',
    provider: 'gpt',
    archived: true,
    archived_at: '2025-02-03T04:05:06.000Z',
    cards: [{ kind: 'done', title: 'Kept card' }],
    queues: {},
    pinned: {},
    sessions: [
      { name: 'wc-oversized-lead', role: 'lead', live: false, status: 'ended', ended_at: '2025-02-01T00:00:00.000Z', brief: bigBrief('Lead'), pending_initial: bigInitial },
      { name: 'wc-oversized-worker-1', role: 'worker', started_by: 'wc-oversized-lead', live: false, status: 'stopped', ended_at: '2025-02-01T01:00:00.000Z', brief: bigBrief('Worker one'), pending_initial: bigInitial },
      { name: 'wc-oversized-wait-stale', role: 'worker', started_by: 'wc-oversized-lead', live: false, status: 'waiting', brief: bigBrief('Stale wait'), pending_start: { role: 'worker', brief: bigBrief('Stale wait') } },
      { name: 'wc-oversized-unanswered', role: 'worker', started_by: 'wc-oversized-lead', live: false, status: 'failed', brief: 'Keep unanswered', unanswered_start: { body: { brief: 'Keep unanswered' }, first_message: true } },
    ],
  };
  await fs.writeFile(hub.threadPath('oversized'), JSON.stringify(thread, null, 2));
  await fs.writeFile(hub.state.sentPath('oversized'), JSON.stringify({ at: '2025-02-01T00:00:00.000Z', source: 'user', text: 'kept history' }) + '\n');
  const cleanThread = { id: 'clean', title: 'Clean', updated_at: '2025-01-01T00:00:00.000Z', sessions: [{ name: 'wc-clean-lead', role: 'lead', live: true, status: 'ready', brief: 'Live brief' }], cards: [], queues: {}, pinned: {} };
  await fs.writeFile(hub.threadPath('clean'), JSON.stringify(cleanThread, null, 2));

  const beforeSize = (await fs.stat(hub.threadPath('oversized'))).size;
  const cleanMtimeBefore = (await fs.stat(hub.threadPath('clean'))).mtimeMs;

  const summary = await hub.state.sweepSessionBriefs();
  assert.equal(summary.compacted, 1);
  assert.equal(summary.failed, 0);
  assert.equal(hub.state.threadCache.size, 0);

  const afterStat = await fs.stat(hub.threadPath('oversized'));
  assert.ok(afterStat.size < beforeSize / 4, `expected size ${afterStat.size} << ${beforeSize}`);
  assert.equal((await fs.stat(hub.threadPath('clean'))).mtimeMs, cleanMtimeBefore);

  const reloaded = await hub.state.thread('oversized');
  assert.equal(reloaded.updated_at, '2025-02-03T04:05:06.000Z');
  assert.deepEqual(reloaded.cards, [{ kind: 'done', title: 'Kept card' }]);
  assert.match(await fs.readFile(hub.state.sentPath('oversized'), 'utf8'), /kept history/);
  const w1 = reloaded.sessions.find((s) => s.name === 'wc-oversized-worker-1');
  assert.equal(Object.hasOwn(w1, 'brief'), false);
  assert.equal(Object.hasOwn(w1, 'pending_initial'), false);
  assert.ok(w1.brief_ref);
  assert.equal(await hub.state.readSessionBrief('oversized', w1.brief_ref), bigBrief('Worker one'));
  const staleWait = reloaded.sessions.find((s) => s.name === 'wc-oversized-wait-stale');
  assert.equal(Object.hasOwn(staleWait, 'pending_start'), false);
  assert.equal(Object.hasOwn(staleWait, 'brief'), false);
  assert.ok(staleWait.brief_ref);
  const unans = reloaded.sessions.find((s) => s.name === 'wc-oversized-unanswered');
  assert.equal(unans.brief, 'Keep unanswered');
  assert.ok(unans.unanswered_start);

  // Repeated sweep is idempotent and performs no rewrites.
  const write = fs.writeFile;
  let writes = 0;
  fs.writeFile = async (...args) => { writes++; return write(...args); };
  try {
    const second = await hub.state.sweepSessionBriefs();
    assert.equal(second.compacted, 0);
    assert.equal(writes, 0);
  } finally { fs.writeFile = write; }
});

test('brief relocation keeps inline brief on brief-write failure and reuses saved brief after thread-commit failure', async () => {
  const dir = await makeTemp('sweep-fault-');
  const state = new State(dir);
  await state.init();
  const makeRecord = (id) => ({
    id,
    title: id,
    updated_at: '2025-01-01T00:00:00.000Z',
    sessions: [{ name: `wc-${id}-w`, role: 'worker', live: false, status: 'ended', brief: `Brief for ${id}` }],
    cards: [],
    queues: {},
    pinned: {},
  });
  await fs.writeFile(state.threadPath('fail-brief'), JSON.stringify(makeRecord('fail-brief')));
  await fs.writeFile(state.threadPath('other-ok'), JSON.stringify(makeRecord('other-ok')));

  const write = fs.writeFile;
  // Fault 1: fail writing the brief file for fail-brief; other-ok must still compact.
  fs.writeFile = async (...args) => {
    if (String(args[0]).includes('fail-brief') && String(args[0]).includes('session-briefs')) {
      throw new Error('injected brief write failure');
    }
    return write(...args);
  };
  try {
    const res = await state.sweepSessionBriefs();
    assert.equal(res.compacted, 1);
    assert.equal(res.failed, 1);
  } finally { fs.writeFile = write; }

  const afterBriefFail = await state.thread('fail-brief');
  assert.equal(afterBriefFail.sessions[0].brief, 'Brief for fail-brief');
  assert.equal(Object.hasOwn(afterBriefFail.sessions[0], 'brief_ref'), false);
  const otherOk = await state.thread('other-ok');
  assert.equal(Object.hasOwn(otherOk.sessions[0], 'brief'), false);
  assert.ok(otherOk.sessions[0].brief_ref);

  // Fault 2: brief write succeeds, but thread JSON commit fails before reference commit.
  const rename = fs.rename;
  fs.rename = async (...args) => {
    if (String(args[1]) === state.threadPath('fail-brief')) {
      throw new Error('injected thread commit failure');
    }
    return rename(...args);
  };
  try {
    const res = await state.sweepSessionBriefs();
    assert.equal(res.compacted, 0);
    assert.equal(res.failed, 1);
  } finally { fs.rename = rename; }

  // Inline brief is still intact on disk, and the brief file was durably saved.
  const afterCommitFail = await state.thread('fail-brief');
  assert.equal(afterCommitFail.sessions[0].brief, 'Brief for fail-brief');
  assert.equal(Object.hasOwn(afterCommitFail.sessions[0], 'brief_ref'), false);

  // Retry reuses the already-saved brief without rewriting it and commits the reference.
  let briefWrites = 0;
  fs.writeFile = async (...args) => {
    if (String(args[0]).includes('session-briefs')) briefWrites++;
    return write(...args);
  };
  try {
    const res = await state.sweepSessionBriefs();
    assert.equal(res.compacted, 1);
    assert.equal(res.failed, 0);
    assert.equal(briefWrites, 0);
  } finally { fs.writeFile = write; }

  const recovered = await state.thread('fail-brief');
  assert.equal(Object.hasOwn(recovered.sessions[0], 'brief'), false);
  assert.ok(recovered.sessions[0].brief_ref);
  assert.equal(await state.readSessionBrief('fail-brief', recovered.sessions[0].brief_ref), 'Brief for fail-brief');
});

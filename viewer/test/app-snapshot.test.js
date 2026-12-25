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
  // Every row carries its opaque Archive incarnation; the captured response predates it.
  const bare = async () => { const r = await request(hub); for (const row of r.threads) { assert.equal(typeof row.archive_incarnation, 'string'); delete row.archive_incarnation; } return r; };
  // The captured response also predates rounds: a finished thread's row now carries its round number.
  const finished = expected.threads.filter(row => row.status.key === 'done');
  assert.ok(finished.length); for (const row of finished) row.round_number = 1;
  assert.deepEqual(await bare(), expected);
  hub.thread = () => { throw new Error('unexpected mutable read'); };
  const read = fs.readFile; let reads=0; fs.readFile = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) reads++; return read(...args); };
  try { assert.deepEqual(await bare(), expected); assert.equal(reads,0); } finally { fs.readFile=read; }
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
  const all = hub.pollingThreads.bind(hub);
  hub.pollingThreads = async () => { const result=await all(); listed(); await gate; return result; };
  const pending = request(hub);
  try {
    await deadline(listingStarted);
    await hub.withThread('alpha', async () => { const thread=await hub.thread('alpha'); thread.title='During listing'; await hub.save(thread); });
  } finally { resume(); }
  assert.equal((await pending).threads.find(t=>t.id==='alpha').title,'During listing');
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
  const cleanThread = {
    id: 'clean',
    title: 'Clean',
    updated_at: '2025-01-01T00:00:00.000Z',
    sessions: [
      { name: 'wc-clean-lead', role: 'lead', live: true, status: 'ready', brief: 'Live brief', pending_start: { role: 'lead', brief: 'Live brief' } },
      { name: 'wc-clean-starting', role: 'worker', live: true, status: 'starting', brief: 'Starting brief', pending_start: { role: 'worker', brief: 'Starting brief' } },
    ],
    cards: [],
    queues: {},
    pinned: {},
  };
  // Written compact: the sweep also rewrites a pretty-printed file once (viewer-scan-thrash S4).
  await fs.writeFile(hub.threadPath('clean'), JSON.stringify(cleanThread));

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

test('content-addressed refs preserve prior committed brief on commit failure and enforce valid ref rules', async () => {
  const sessionBriefs = require('../app/session-briefs.js');
  const dir = await makeTemp('brief-imm-');
  const state = new State(dir);
  await state.init();

  const originalBrief = 'Original committed brief';
  const replacementBrief = 'Replacement brief that fails to commit';
  await state.save({
    id: 'imm-thread',
    title: 'Immutable Ref Thread',
    sessions: [{ name: 'wc-imm-worker', role: 'worker', live: false, status: 'ended', ended_at: '2025-01-01T00:00:00.000Z', brief: originalBrief }],
    cards: [],
    queues: {},
    pinned: {},
  });
  const committed = await state.thread('imm-thread');
  const originalRef = committed.sessions[0].brief_ref;
  assert.equal(sessionBriefs.isValidBriefRef(originalRef), true);
  assert.equal(originalRef, sessionBriefs.refForBrief(originalBrief));
  assert.notEqual(originalRef, sessionBriefs.refForBrief(replacementBrief));
  assert.equal(await state.readSessionBrief('imm-thread', originalRef), originalBrief);

  // Valid read/write ref rules reject traversal and non-content-addressed filenames.
  for (const badRef of ['', 'wc-imm-worker.txt', '../imm-thread.json', 'a'.repeat(63) + '.txt', 'Z'.repeat(64) + '.txt', `${'a'.repeat(64)}.json`]) {
    assert.equal(sessionBriefs.isValidBriefRef(badRef), false, badRef);
    assert.equal(sessionBriefs.briefPath(dir, 'imm-thread', badRef), null, badRef);
    assert.equal(await state.readSessionBrief('imm-thread', badRef), null, badRef);
  }

  // Inject thread-commit failure while relocating a replacement brief under the same session name.
  const rename = fs.rename;
  fs.rename = async (...args) => {
    if (String(args[1]) === state.threadPath('imm-thread')) {
      throw new Error('injected thread commit failure');
    }
    return rename(...args);
  };
  try {
    await assert.rejects(
      state.updateThread('imm-thread', (t) => {
        t.sessions[0].brief = replacementBrief;
      }),
      /injected thread commit failure/,
    );
  } finally { fs.rename = rename; }

  // Committed snapshot on disk still references originalRef and its brief text was never overwritten.
  const afterFailure = await state.thread('imm-thread');
  assert.equal(afterFailure.sessions[0].brief_ref, originalRef);
  assert.equal(Object.hasOwn(afterFailure.sessions[0], 'brief'), false);
  assert.equal(await state.readSessionBrief('imm-thread', originalRef), originalBrief);
});

test('brief relocation fsyncs newly created storage dirs, brief file, and brief dir before thread commit, and isolates sync failures', async () => {
  const path = require('node:path');
  const dir = await makeTemp('brief-fsync-');
  const state = new State(dir);
  await state.init();

  const events = [];
  const open = fs.open;
  const rename = fs.rename;
  const record = (id) => ({
    id,
    title: id,
    updated_at: '2025-01-01T00:00:00.000Z',
    sessions: [{ name: `wc-${id}-w`, role: 'worker', live: false, status: 'ended', brief: `Sync brief ${id}` }],
    cards: [],
    queues: {},
    pinned: {},
  });
  await fs.writeFile(state.threadPath('sync-fail'), JSON.stringify(record('sync-fail')));
  await fs.writeFile(state.threadPath('sync-ok'), JSON.stringify(record('sync-ok')));

  // Fail fsync on sync-fail's brief storage dir; sync-ok must still succeed and record fsync ordering.
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      const targetStr = String(target);
      if (targetStr.includes('sync-fail') && targetStr.includes('session-briefs')) {
        throw new Error('injected fsync failure');
      }
      events.push(`sync:${targetStr}`);
      return origSync();
    };
    return handle;
  };
  fs.rename = async (from, to) => {
    events.push(`rename:${String(to)}`);
    return rename(from, to);
  };
  try {
    const first = await state.sweepSessionBriefs();
    assert.equal(first.compacted, 1);
    assert.equal(first.failed, 1);
  } finally {
    fs.open = open;
    fs.rename = rename;
  }

  const briefsRoot = path.join(dir, 'session-briefs');
  const okBriefDir = path.join(briefsRoot, 'sync-ok');
  const okThreadFile = state.threadPath('sync-ok');
  const threadCommitIdx = events.indexOf(`rename:${okThreadFile}`);
  assert.ok(threadCommitIdx > 0, 'expected thread commit rename');
  const beforeCommit = events.slice(0, threadCommitIdx);
  assert.ok(beforeCommit.includes(`sync:${dir}`), 'parent stateDir synced for newly created session-briefs dir');
  assert.ok(beforeCommit.includes(`sync:${briefsRoot}`), 'newly created session-briefs dir synced before commit');
  assert.ok(beforeCommit.includes(`sync:${okBriefDir}`), 'thread brief dir synced before commit');
  assert.ok(beforeCommit.some((e) => e.startsWith(`sync:${okBriefDir}${path.sep}.`) && e.endsWith('.tmp')), 'brief temp file synced before rename/commit');

  // sync-fail kept its inline brief after fsync failure, and repeated sweep compacts it once fsync recovers.
  const kept = await state.thread('sync-fail');
  assert.equal(kept.sessions[0].brief, 'Sync brief sync-fail');
  assert.equal(Object.hasOwn(kept.sessions[0], 'brief_ref'), false);

  const second = await state.sweepSessionBriefs();
  assert.equal(second.compacted, 1);
  assert.equal(second.failed, 0);
  const recovered = await state.thread('sync-fail');
  assert.equal(Object.hasOwn(recovered.sessions[0], 'brief'), false);
  assert.equal(await state.readSessionBrief('sync-fail', recovered.sessions[0].brief_ref), 'Sync brief sync-fail');
});

test('ordinary hub writes do not fsync and failed/skipped writes suppress observer hooks and retain inline briefs', async () => {
  const { atomicWrite } = require('../app/state.js');
  const dir = await makeTemp('ordinary-no-fsync-');
  const state = new State(dir);
  await state.init();

  const published = [];
  const durableCalls = [];
  state.afterThreadWrite = (t) => published.push(t.id);

  // Ordinary non-brief writes must perform zero fsyncs.
  const open = fs.open;
  let syncCalls = 0;
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      syncCalls += 1;
      return origSync();
    };
    return handle;
  };
  try {
    await state.save({
      id: 'ord-thread',
      title: 'Ordinary',
      sessions: [{ name: 'wc-ord-lead', role: 'lead', live: true, status: 'starting', brief: 'Live', pending_start: { role: 'lead', brief: 'Live' } }],
      cards: [],
      queues: {},
      pinned: {},
    }, { afterDurable: (t) => durableCalls.push(t.id) });
    await state.updateThread('ord-thread', (t) => { t.title = 'Ordinary 2'; });
    await state.saveSettings({ accounts: [] });
    await state.addProject('/tmp/ord-proj');
    await atomicWrite(path.join(dir, 'extra.json'), '{"ok":true}\n');
    assert.equal(syncCalls, 0);
    assert.deepEqual(published, ['ord-thread', 'ord-thread']);
    assert.deepEqual(durableCalls, ['ord-thread']);
  } finally {
    fs.open = open;
  }

  // Skipped writes (shouldPublish / beforeCommit / shouldCommit) suppress observer hooks and preserve disk state.
  published.length = 0;
  durableCalls.length = 0;
  await state.save({
    id: 'ord-thread',
    title: 'Skipped Publish',
    sessions: [{ name: 'wc-ord-lead', role: 'lead', live: false, status: 'ended', brief: 'Ended brief' }],
    cards: [],
    queues: {},
    pinned: {},
  }, { shouldPublish: () => false, afterDurable: (t) => durableCalls.push(t.id) });
  await state.save({
    id: 'ord-thread',
    title: 'Skipped BeforeCommit',
    sessions: [],
    cards: [],
    queues: {},
    pinned: {},
  }, { beforeCommit: () => false, afterDurable: (t) => durableCalls.push(t.id) });
  await state.updateThread('ord-thread', (t) => { t.title = 'Skipped Update'; }, { beforeCommit: () => false });
  assert.deepEqual(published, []);
  assert.deepEqual(durableCalls, []);
  assert.equal((await state.thread('ord-thread')).title, 'Ordinary 2');

  // Thread write failure in save / updateThread rejects before observer hooks and preserves disk state.
  await state.save({
    id: 'fail-thread',
    title: 'Before Fail',
    sessions: [{ name: 'wc-ft-w', role: 'worker', live: false, status: 'ended', brief: 'Keep inline on thread write fail' }],
    cards: [],
    queues: {},
    pinned: {},
  });
  const compactedThread = await state.thread('fail-thread');
  assert.ok(compactedThread.sessions[0].brief_ref);
  published.length = 0;
  durableCalls.length = 0;
  await fs.writeFile(state.threadPath('fail-thread'), JSON.stringify({
    id: 'fail-thread',
    title: 'Before Fail',
    sessions: [{ name: 'wc-ft-w', role: 'worker', live: false, status: 'ended', brief: 'Inline before write fail' }],
    cards: [],
    queues: {},
    pinned: {},
  }));
  const rename = fs.rename;
  fs.rename = async (...args) => {
    if (String(args[1]) === state.threadPath('fail-thread')) throw new Error('injected thread rename fail');
    return rename(...args);
  };
  try {
    await assert.rejects(
      state.save({
        id: 'fail-thread',
        title: 'Failed Save',
        sessions: [{ name: 'wc-ft-w', role: 'worker', live: false, status: 'ended', brief: 'Inline before write fail' }],
        cards: [],
        queues: {},
        pinned: {},
      }, { afterDurable: (t) => durableCalls.push(t.id) }),
      /injected thread rename fail/,
    );
    await assert.rejects(
      state.updateThread('fail-thread', (t) => { t.title = 'Failed Update'; }),
      /injected thread rename fail/,
    );
  } finally {
    fs.rename = rename;
  }
  assert.deepEqual(published, []);
  assert.deepEqual(durableCalls, []);
  const afterThreadFail = await state.thread('fail-thread');
  assert.equal(afterThreadFail.title, 'Before Fail');
  assert.equal(afterThreadFail.sessions[0].brief, 'Inline before write fail');
  assert.equal(Object.hasOwn(afterThreadFail.sessions[0], 'brief_ref'), false);

  // Brief write failure in save, updateThread, and compactThread retains inline brief and syncs on successful brief relocation.
  const write = fs.writeFile;
  fs.writeFile = async (...args) => {
    if (String(args[0]).includes('fail-thread') && String(args[0]).includes('session-briefs')) {
      throw new Error('injected brief write fail');
    }
    return write(...args);
  };
  try {
    await state.save({
      id: 'fail-thread',
      title: 'Saved With Brief Fail',
      sessions: [{ name: 'wc-ft-w', role: 'worker', live: false, status: 'ended', brief: 'Inline brief fail save' }],
      cards: [],
      queues: {},
      pinned: {},
    }, { afterDurable: (t) => durableCalls.push(t.id) });
    assert.equal((await state.thread('fail-thread')).sessions[0].brief, 'Inline brief fail save');
    assert.equal(Object.hasOwn((await state.thread('fail-thread')).sessions[0], 'brief_ref'), false);
    assert.deepEqual(published, ['fail-thread']);
    assert.deepEqual(durableCalls, ['fail-thread']);

    await state.updateThread('fail-thread', (t) => { t.title = 'Updated With Brief Fail'; });
    assert.equal((await state.thread('fail-thread')).sessions[0].brief, 'Inline brief fail save');
    assert.equal(Object.hasOwn((await state.thread('fail-thread')).sessions[0], 'brief_ref'), false);

    const compactFail = await state.compactThread('fail-thread');
    assert.equal(compactFail.compacted, false);
    assert.equal(compactFail.failed, true);
    assert.equal((await state.thread('fail-thread')).sessions[0].brief, 'Inline brief fail save');
  } finally {
    fs.writeFile = write;
  }

  // Successful save / updateThread brief relocation uses sessionBriefs durable writer (fsyncs brief, not thread JSON).
  const syncedTargets = [];
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      syncedTargets.push(String(target));
      return origSync();
    };
    return handle;
  };
  try {
    await state.updateThread('fail-thread', (t) => { t.title = 'Relocated Via Update'; });
    const relocated = await state.thread('fail-thread');
    assert.equal(Object.hasOwn(relocated.sessions[0], 'brief'), false);
    assert.ok(relocated.sessions[0].brief_ref);
    assert.ok(syncedTargets.some((t) => t.includes('session-briefs')));
    assert.equal(syncedTargets.some((t) => t.includes(state.threadsDir)), false);
  } finally {
    fs.open = open;
  }
});

test('post-rename and ancestor sync failures certify file and dir chain on reuse and keep inline brief on repeated reuse failure', async () => {
  const sessionBriefs = require('../app/session-briefs.js');
  const dir = await makeTemp('brief-reuse-sync-');
  const state = new State(dir);
  await state.init();

  const briefText = 'Brief surviving post-rename dir sync failure';
  const expectedRef = sessionBriefs.refForBrief(briefText);
  const expectedFile = sessionBriefs.briefPath(dir, 'post-rename', expectedRef);
  const briefsRoot = sessionBriefs.briefsDir(dir);
  const threadBriefsDir = path.dirname(expectedFile);

  await fs.writeFile(state.threadPath('post-rename'), JSON.stringify({
    id: 'post-rename',
    title: 'Post Rename',
    updated_at: '2025-01-01T00:00:00.000Z',
    sessions: [{ name: 'wc-pr-w', role: 'worker', live: false, status: 'ended', brief: briefText }],
    cards: [],
    queues: {},
    pinned: {},
  }));

  // 1. Fail post-rename directory fsync (after brief rename succeeded, leaving matching file readable on disk).
  const open = fs.open;
  const rename = fs.rename;
  const write = fs.writeFile;
  let renamedBrief = false;
  fs.rename = async (from, to) => {
    if (String(to) === expectedFile) renamedBrief = true;
    return rename(from, to);
  };
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      if (renamedBrief && String(target) === threadBriefsDir) {
        throw new Error('injected post-rename dir sync fail');
      }
      return origSync();
    };
    return handle;
  };
  try {
    const first = await state.compactThread('post-rename');
    assert.equal(first.compacted, false);
    assert.equal(first.failed, true);
  } finally {
    fs.open = open;
    fs.rename = rename;
  }

  assert.equal(renamedBrief, true);
  assert.equal(await fs.readFile(expectedFile, 'utf8'), briefText);
  assert.equal((await state.thread('post-rename')).sessions[0].brief, briefText);
  assert.equal(Object.hasOwn((await state.thread('post-rename')).sessions[0], 'brief_ref'), false);

  // 2. Repeatedly failing reuse (on brief file sync, then on dir sync) retains inline brief without rewriting.
  let reuseWrites = 0;
  fs.writeFile = async (...args) => {
    if (String(args[0]).includes('session-briefs')) reuseWrites += 1;
    return write(...args);
  };
  for (const failTarget of [expectedFile, threadBriefsDir]) {
    fs.open = async (target, ...rest) => {
      const handle = await open(target, ...rest);
      const origSync = handle.sync.bind(handle);
      handle.sync = async () => {
        if (String(target) === failTarget) throw new Error(`repeated reuse fail: ${failTarget}`);
        return origSync();
      };
      return handle;
    };
    try {
      const retry = await state.compactThread('post-rename');
      assert.equal(retry.compacted, false);
      assert.equal(retry.failed, true);
      const kept = await state.thread('post-rename');
      assert.equal(kept.sessions[0].brief, briefText);
      assert.equal(Object.hasOwn(kept.sessions[0], 'brief_ref'), false);
    } finally {
      fs.open = open;
    }
  }
  assert.equal(reuseWrites, 0);

  // 3. Successful reuse/retry syncs matching file, thread brief dir, and ancestor dirs before committing thread JSON.
  const events = [];
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      events.push(`sync:${String(target)}`);
      return origSync();
    };
    return handle;
  };
  fs.rename = async (from, to) => {
    events.push(`rename:${String(to)}`);
    return rename(from, to);
  };
  try {
    const ok = await state.compactThread('post-rename');
    assert.equal(ok.compacted, true);
    assert.equal(ok.failed, false);
  } finally {
    fs.open = open;
    fs.rename = rename;
    fs.writeFile = write;
  }
  assert.equal(reuseWrites, 0);
  const commitIdx = events.indexOf(`rename:${state.threadPath('post-rename')}`);
  assert.ok(commitIdx > 0);
  const beforeCommit = events.slice(0, commitIdx);
  assert.ok(beforeCommit.includes(`sync:${expectedFile}`), 'reused brief file synced');
  assert.ok(beforeCommit.includes(`sync:${dir}`), 'ancestor stateDir synced');
  assert.ok(beforeCommit.includes(`sync:${briefsRoot}`), 'ancestor session-briefs dir synced');
  assert.ok(beforeCommit.includes(`sync:${threadBriefsDir}`), 'thread brief dir synced');
  const finalThread = await state.thread('post-rename');
  assert.equal(finalThread.sessions[0].brief_ref, expectedRef);
  assert.equal(Object.hasOwn(finalThread.sessions[0], 'brief'), false);

  // 4. Earlier failure during ancestor directory sync (leaving session-briefs existing on disk) still certifies ancestors on retry/reuse.
  const dir2 = await makeTemp('brief-ancestor-sync-');
  const state2 = new State(dir2);
  await state2.init();
  const ancestorBrief = 'Brief after ancestor dir sync failure';
  const ancestorRef = sessionBriefs.refForBrief(ancestorBrief);
  const ancestorFile = sessionBriefs.briefPath(dir2, 'ancestor-fail', ancestorRef);
  const root2 = sessionBriefs.briefsDir(dir2);
  const tDir2 = path.dirname(ancestorFile);

  await fs.writeFile(state2.threadPath('ancestor-fail'), JSON.stringify({
    id: 'ancestor-fail',
    title: 'Ancestor Fail',
    updated_at: '2025-01-01T00:00:00.000Z',
    sessions: [{ name: 'wc-af-w', role: 'worker', live: false, status: 'ended', brief: ancestorBrief }],
    cards: [],
    queues: {},
    pinned: {},
  }));

  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      if (String(target) === dir2) throw new Error('injected ancestor stateDir sync fail');
      return origSync();
    };
    return handle;
  };
  try {
    const failedAncestor = await state2.compactThread('ancestor-fail');
    assert.equal(failedAncestor.compacted, false);
    assert.equal(failedAncestor.failed, true);
  } finally {
    fs.open = open;
  }
  await fs.access(root2);

  // Also test when the matching file exists on disk beside the previously unsynced ancestor dirs.
  await fs.mkdir(tDir2, { recursive: true, mode: 0o700 });
  await fs.writeFile(ancestorFile, ancestorBrief, { mode: 0o600 });

  const events2 = [];
  fs.open = async (target, ...rest) => {
    const handle = await open(target, ...rest);
    const origSync = handle.sync.bind(handle);
    handle.sync = async () => {
      events2.push(`sync:${String(target)}`);
      return origSync();
    };
    return handle;
  };
  fs.rename = async (from, to) => {
    events2.push(`rename:${String(to)}`);
    return rename(from, to);
  };
  try {
    const recoveredAncestor = await state2.compactThread('ancestor-fail');
    assert.equal(recoveredAncestor.compacted, true);
    assert.equal(recoveredAncestor.failed, false);
  } finally {
    fs.open = open;
    fs.rename = rename;
  }
  const commitIdx2 = events2.indexOf(`rename:${state2.threadPath('ancestor-fail')}`);
  assert.ok(commitIdx2 > 0);
  const beforeCommit2 = events2.slice(0, commitIdx2);
  assert.ok(beforeCommit2.includes(`sync:${ancestorFile}`));
  assert.ok(beforeCommit2.includes(`sync:${dir2}`), 'ancestor stateDir synced even though session-briefs already existed');
  assert.ok(beforeCommit2.includes(`sync:${root2}`), 'ancestor session-briefs synced even though it already existed');
  assert.ok(beforeCommit2.includes(`sync:${tDir2}`));
});

test('Hub startup sweep preserves non-live matching restart replacements, unanswered, and recovery_start while compacting stale waiting and settled restarts', async () => {
  const dir = await makeTemp('hub-startup-sweep-');
  const path = require('node:path');
  const big = (label) => `${label} ` + 'B'.repeat(16000);
  const seed = new State(dir);
  await seed.init();

  // 1. Live-restart pending replacement (non-live, status: 'pending', matching attempt_id & replacement_name)
  await fs.writeFile(seed.threadPath('restart-pending'), JSON.stringify({
    id: 'restart-pending',
    title: 'Restart Pending',
    machine: 'hub',
    project: '/tmp/proj',
    worktree: '/tmp/wt/rp',
    updated_at: '2025-02-01T00:00:00.000Z',
    sessions: [
      { name: 'wc-rp-lead', role: 'lead', live: false, status: 'stopped', ended_at: '2025-02-01T00:00:00.000Z', brief: big('Old lead'), pending_initial: big('Old init') },
      { name: 'wc-rp-lead-2', role: 'lead', live: false, status: 'pending', attempt_id: 'att-keep', restart_attempt: 'att-keep', restart_hold: true, brief: 'Keep restart replacement brief', pending_start: { role: 'lead', brief: 'Keep restart replacement brief' } },
      { name: 'wc-rp-lead-stale', role: 'lead', live: false, status: 'pending', attempt_id: 'att-old', restart_attempt: 'att-old', brief: big('Stale attempt'), pending_start: { role: 'lead', brief: 'stale' } },
    ],
    _live_restart: { attempt_id: 'att-keep', expected_lead: 'wc-rp-lead', replacement_name: 'wc-rp-lead-2', state: 'pending', phase: 'prepared' },
    cards: [],
    queues: {},
    pinned: {},
  }));

  // 2. Settled restart + recovery_start + unanswered_start + archived stale waiting
  await fs.writeFile(seed.threadPath('restart-settled'), JSON.stringify({
    id: 'restart-settled',
    title: 'Restart Settled',
    machine: 'hub',
    project: '/tmp/proj',
    updated_at: '2025-02-01T00:00:00.000Z',
    sessions: [
      { name: 'wc-rs-rep', role: 'lead', live: false, status: 'pending', attempt_id: 'att-done', restart_attempt: 'att-done', brief: big('Settled rep'), pending_start: { role: 'lead', brief: 'settled' } },
      { name: 'wc-rs-rec', role: 'lead', live: true, status: 'waiting', recovery_start: true, brief: 'Recovery start brief', pending_start: { role: 'lead', brief: 'Recovery start brief' } },
      { name: 'wc-rs-unans', role: 'worker', live: false, status: 'failed', brief: 'Unanswered brief', unanswered_start: { body: { brief: 'Unanswered brief' }, first_message: true } },
    ],
    _live_restart: { attempt_id: 'att-done', expected_lead: 'wc-rs-old', replacement_name: 'wc-rs-rep', state: 'failed' },
    cards: [],
    queues: {},
    pinned: {},
  }));

  await fs.writeFile(seed.threadPath('archived-wait'), JSON.stringify({
    id: 'archived-wait',
    title: 'Archived Wait',
    machine: 'hub',
    project: '/tmp/proj',
    archived: true,
    archived_at: '2025-02-01T00:00:00.000Z',
    updated_at: '2025-02-01T00:00:00.000Z',
    sessions: [
      { name: 'wc-aw-wait', role: 'worker', live: false, status: 'waiting', brief: big('Archived wait'), pending_start: { role: 'worker', brief: big('Archived wait') }, pending_initial: big('Init') },
    ],
    cards: [],
    queues: {},
    pinned: {},
  }));

  await fs.writeFile(seed.threadPath('live-starting-thread'), JSON.stringify({
    id: 'live-starting-thread',
    title: 'Live Starting',
    machine: 'hub',
    project: '/tmp/proj',
    updated_at: '2025-02-01T00:00:00.000Z',
    sessions: [
      { name: 'wc-ls-worker', role: 'worker', live: true, status: 'starting', brief: 'Live starting brief', pending_start: { role: 'worker', brief: 'Live starting brief' } },
    ],
    cards: [],
    queues: {},
    pinned: {},
  }));

  await fs.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ accounts: [], disconnected_projects: [] }));
  const beforeArchivedSize = (await fs.stat(seed.threadPath('archived-wait'))).size;

  const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 });
  // Stub network/reconcile side effects so Hub.init() runs startup sweep isolated without external calls.
  hub.call = async () => { throw Object.assign(new Error('offline'), { status: 503 }); };
  await hub.init();
  try {
    const rp = await hub.state.thread('restart-pending');
    const keptRep = rp.sessions.find((s) => s.name === 'wc-rp-lead-2');
    assert.equal(keptRep.brief, 'Keep restart replacement brief');
    assert.deepEqual(keptRep.pending_start, { role: 'lead', brief: 'Keep restart replacement brief' });
    assert.equal(Object.hasOwn(keptRep, 'brief_ref'), false);

    // Live starting session with pending_start must preserve pending_start and brief.
    const liveStartingThread = await hub.state.thread('live-starting-thread');
    const liveStarting = liveStartingThread.sessions.find((s) => s.name === 'wc-ls-worker');
    assert.equal(liveStarting.live, true);
    assert.equal(liveStarting.status, 'starting');
    assert.equal(liveStarting.brief, 'Live starting brief');
    assert.deepEqual(liveStarting.pending_start, { role: 'worker', brief: 'Live starting brief' });
    assert.equal(Object.hasOwn(liveStarting, 'brief_ref'), false);

    const oldLead = rp.sessions.find((s) => s.name === 'wc-rp-lead');
    assert.equal(Object.hasOwn(oldLead, 'brief'), false);
    assert.equal(Object.hasOwn(oldLead, 'pending_initial'), false);
    assert.ok(oldLead.brief_ref);

    const staleRep = rp.sessions.find((s) => s.name === 'wc-rp-lead-stale');
    assert.equal(Object.hasOwn(staleRep, 'brief'), false);
    assert.equal(Object.hasOwn(staleRep, 'pending_start'), false);
    assert.ok(staleRep.brief_ref);

    const rs = await hub.state.thread('restart-settled');
    const settledRep = rs.sessions.find((s) => s.name === 'wc-rs-rep');
    assert.equal(Object.hasOwn(settledRep, 'brief'), false);
    assert.equal(Object.hasOwn(settledRep, 'pending_start'), false);
    assert.ok(settledRep.brief_ref);

    const recStart = rs.sessions.find((s) => s.name === 'wc-rs-rec');
    assert.equal(recStart.recovery_start, true);
    assert.equal(recStart.brief, 'Recovery start brief');
    assert.ok(recStart.pending_start);

    const unans = rs.sessions.find((s) => s.name === 'wc-rs-unans');
    assert.equal(unans.brief, 'Unanswered brief');
    assert.ok(unans.unanswered_start);

    const aw = await hub.state.thread('archived-wait');
    const awSess = aw.sessions.find((s) => s.name === 'wc-aw-wait');
    assert.equal(Object.hasOwn(awSess, 'pending_start'), false);
    assert.equal(Object.hasOwn(awSess, 'pending_initial'), false);
    assert.equal(Object.hasOwn(awSess, 'brief'), false);
    assert.ok(awSess.brief_ref);
    const afterArchivedSize = (await fs.stat(seed.threadPath('archived-wait'))).size;
    assert.ok(afterArchivedSize < beforeArchivedSize / 10, `expected archived-wait to shrink (${afterArchivedSize} vs ${beforeArchivedSize})`);
  } finally {
    await hub.close();
  }
});

test('recent hub write publishes immutable detached snapshot without reread and detects same-mtime/size external edits', async () => {
  const dir = await makeTemp('snapshot-committed-');
  const state = new State(dir);
  await state.init();
  const file = state.threadPath('alpha');
  const writes = [];
  state.afterThreadWrite = (snapshot) => { writes.push(snapshot); };

  const mutable = { id: 'alpha', title: 'First', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} };
  await state.save(mutable);

  // Caller mutating its own object after save() must not affect the cached or emitted snapshot.
  mutable.title = 'Caller Mutated';
  mutable.sessions.push({ name: 'rogue', role: 'worker' });

  assert.equal(writes.length, 1);
  assert.equal(writes[0].title, 'First');
  assert.equal(writes[0].sessions.length, 0);
  assert.throws(() => { writes[0].title = 'Nope'; }, TypeError);

  const read = fs.readFile;
  const parse = JSON.parse;
  let reads = 0;
  let parses = 0;
  fs.readFile = async (...args) => { if (String(args[0]) === file) reads += 1; return read(...args); };
  JSON.parse = (...args) => { parses += 1; return parse(...args); };
  try {
    const snap1 = await state.threadSnapshot('alpha');
    assert.equal(snap1, writes[0]);
    assert.equal(snap1.title, 'First');
    assert.equal(reads, 0);
    assert.equal(parses, 0);

    // updateThread also publishes an immediate immutable snapshot with zero reread.
    await state.updateThread('alpha', (t) => { t.title = 'Updated'; });
    reads = 0;
    parses = 0;
    const snap2 = await state.threadSnapshot('alpha');
    assert.equal(snap2.title, 'Updated');
    assert.equal(reads, 0);
    assert.equal(parses, 0);
  } finally {
    fs.readFile = read;
    JSON.parse = parse;
  }

  // External edit preserving mtime and size on a hub-written file is still detected via ctimeNs.
  await fs.utimes(file, 1700000000, 1700000000);
  const old = await fs.stat(file);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const raw = await read(file, 'utf8');
  await fs.writeFile(file, raw.replace('Updated', 'Externl'));
  await fs.utimes(file, old.atime, old.mtime);
  const after = await fs.stat(file);
  assert.equal(after.mtimeMs, old.mtimeMs);
  assert.equal(after.size, old.size);
  assert.equal(after.ino, old.ino);
  assert.equal((await state.threadSnapshot('alpha')).title, 'Externl');
});

test('failed or skipped writes do not replace committed snapshot or fire post-persistence hooks', async () => {
  const dir = await makeTemp('snapshot-fail-');
  const state = new State(dir);
  await state.init();
  await state.save({ id: 'alpha', title: 'Committed', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} });
  const baseline = await state.threadSnapshot('alpha');

  let hooks = 0;
  let durables = 0;
  state.afterThreadWrite = () => { hooks += 1; };

  assert.equal(await state.save({ id: 'alpha', title: 'Skipped CAS', sessions: [], cards: [], queues: {}, pinned: {} }, {
    shouldCommit: () => false,
    afterDurable: () => { durables += 1; },
  }), null);
  assert.equal(await state.save({ id: 'alpha', title: 'Skipped Publish', sessions: [], cards: [], queues: {}, pinned: {} }, {
    shouldPublish: () => false,
    afterDurable: () => { durables += 1; },
  }), null);

  const rename = fs.rename;
  fs.rename = async () => { throw new Error('disk full'); };
  try {
    await assert.rejects(() => state.save({ id: 'alpha', title: 'Rename Failed', sessions: [], cards: [], queues: {}, pinned: {} }, {
      afterDurable: () => { durables += 1; },
    }), /disk full/);
  } finally {
    fs.rename = rename;
  }

  assert.equal(hooks, 0);
  assert.equal(durables, 0);
  assert.equal(await state.threadSnapshot('alpha'), baseline);
  assert.equal((await state.threadSnapshot('alpha')).title, 'Committed');
});

test('stale concurrent snapshot read does not overwrite newer committed snapshot', async () => {
  const dir = await makeTemp('snapshot-race-');
  const state = new State(dir);
  await state.init();
  const file = state.threadPath('alpha');
  await fs.writeFile(file, JSON.stringify({ id: 'alpha', title: 'Stale', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} }));

  let readStarted;
  const startedPromise = new Promise((resolve) => { readStarted = resolve; });
  let releaseRead;
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  const origRead = fs.readFile;
  let intercepted = false;
  fs.readFile = async (...args) => {
    const res = await origRead(...args);
    if (!intercepted && String(args[0]) === file) {
      intercepted = true;
      readStarted();
      await readGate;
    }
    return res;
  };

  try {
    const staleRead = state.threadSnapshot('alpha');
    await startedPromise;
    await state.save({ id: 'alpha', title: 'Newer Committed', updated_at: '2020-01-02', sessions: [], cards: [], queues: {}, pinned: {} });
    releaseRead();
    await staleRead;
    const latest = await state.threadSnapshot('alpha');
    assert.equal(latest.title, 'Newer Committed');
  } finally {
    fs.readFile = origRead;
  }
});

test('bounded thread cache preserves hot entries across broad scans of archived threads', async () => {
  const dir = await makeTemp('snapshot-bounded-');
  const state = new State(dir, Date.now, { maxCacheEntries: 4 });
  await state.init();
  await state.save({ id: 'hot-active', title: 'Hot Active', archived: false, updated_at: '2020-01-02', sessions: [], cards: [], queues: {}, pinned: {} });
  for (let i = 0; i < 10; i += 1) {
    await fs.writeFile(
      state.threadPath(`arch-${i}`),
      JSON.stringify({ id: `arch-${i}`, title: `Arch ${i}`, archived: true, updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} }),
    );
  }
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 200));

  const listed = await state.allThreads();
  assert.equal(listed.length, 11);
  assert.ok(state.threadCache.size <= 4, `expected bounded cache <= 4, got ${state.threadCache.size}`);

  const origRead = fs.readFile;
  let hotReads = 0;
  fs.readFile = async (...args) => {
    if (String(args[0]) === state.threadPath('hot-active')) hotReads += 1;
    return origRead(...args);
  };
  try {
    const hot = await state.threadSnapshot('hot-active');
    assert.equal(hot.title, 'Hot Active');
    assert.equal(hotReads, 0);
  } finally {
    fs.readFile = origRead;
  }
});

test('in-flight caller mutation before rename completes does not alter committed or cached snapshot', async () => {
  const dir = await makeTemp('snapshot-inflight-mut-');
  const state = new State(dir);
  await state.init();
  const file = state.threadPath('alpha');
  const emitted = [];
  const durable = [];
  state.afterThreadWrite = (snap) => emitted.push(snap);

  const mutable = {
    id: 'alpha',
    title: 'Original Title',
    updated_at: '2020-01-01',
    sessions: [],
    cards: [],
    queues: {},
    pinned: {},
  };

  const origRename = fs.rename;
  fs.rename = async (from, to) => {
    if (String(to) === file) {
      mutable.title = 'Mutated In Flight';
      mutable.sessions.push({ name: 'rogue', role: 'worker' });
    }
    return origRename(from, to);
  };

  try {
    await state.save(mutable, { afterDurable: (snap) => durable.push(snap) });
  } finally {
    fs.rename = origRename;
  }

  assert.equal(emitted.length, 1);
  assert.equal(durable.length, 1);
  assert.equal(emitted[0].title, 'Original Title');
  assert.equal(emitted[0].sessions.length, 0);
  assert.equal(durable[0].title, 'Original Title');
  assert.equal((await state.threadSnapshot('alpha')).title, 'Original Title');
  assert.equal((await state.threadSnapshot('alpha')).sessions.length, 0);
  assert.equal((await state.thread('alpha')).title, 'Original Title');
});

test('post-rename external replacement bypasses fast path and post-rename stat failure keeps write and observers intact', async () => {
  const dir = await makeTemp('snapshot-post-rename-');
  const state = new State(dir);
  await state.init();
  const file = state.threadPath('alpha');
  const writes = [];
  const durables = [];
  state.afterThreadWrite = (snap) => writes.push(snap.title);

  // Scenario 1: external replacement immediately after rename completes.
  const origRename = fs.rename;
  let replaceOnce = true;
  fs.rename = async (from, to) => {
    await origRename(from, to);
    if (replaceOnce && String(to) === file && !String(from).endsWith('.ext.tmp')) {
      replaceOnce = false;
      const extTmp = `${file}.ext.tmp`;
      await fs.writeFile(extTmp, JSON.stringify({
        id: 'alpha',
        title: 'External Replacement',
        updated_at: '2020-01-02',
        sessions: [],
        cards: [],
        queues: {},
        pinned: {},
      }));
      await origRename(extTmp, file);
    }
  };
  try {
    await state.save(
      { id: 'alpha', title: 'Hub Write', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} },
      { afterDurable: (snap) => durables.push(snap.title) },
    );
  } finally {
    fs.rename = origRename;
  }
  assert.deepEqual(writes, ['Hub Write']);
  assert.deepEqual(durables, ['Hub Write']);
  assert.equal((await state.threadSnapshot('alpha')).title, 'External Replacement');

  // Scenario 2: post-rename stat failure after authoritative rename never suppresses observers or fails write.
  writes.length = 0;
  durables.length = 0;
  const origStat = fs.stat;
  let failPostRenameStat = false;
  fs.rename = async (from, to) => {
    const res = await origRename(from, to);
    if (String(to) === file) failPostRenameStat = true;
    return res;
  };
  fs.stat = async (target, opts) => {
    if (failPostRenameStat && String(target) === file) {
      const err = new Error('injected post-rename stat failure');
      err.code = 'EIO';
      throw err;
    }
    return origStat(target, opts);
  };
  try {
    const saved = await state.save(
      { id: 'alpha', title: 'Hub Authoritative', updated_at: '2020-01-03', sessions: [], cards: [], queues: {}, pinned: {} },
      { afterDurable: (snap) => durables.push(snap.title) },
    );
    assert.equal(saved.title, 'Hub Authoritative');
    await state.updateThread('alpha', (t) => { t.title = 'Hub Updated Authoritative'; });
  } finally {
    failPostRenameStat = false;
    fs.rename = origRename;
    fs.stat = origStat;
  }
  assert.deepEqual(writes, ['Hub Authoritative', 'Hub Updated Authoritative']);
  assert.deepEqual(durables, ['Hub Authoritative']);
  assert.equal((await state.threadSnapshot('alpha')).title, 'Hub Updated Authoritative');
});

test('delayed old stat and ENOENT races do not evict newer entries, emit false deletes, or resurrect deleted threads', async () => {
  const dir = await makeTemp('snapshot-stat-race-');
  const state = new State(dir);
  await state.init();
  const deletedEvents = [];
  state.afterThreadDelete = (id) => deletedEvents.push(id);

  // Race 1: slow ENOENT stat on newly created thread must not emit afterThreadDelete or clear cache.
  const brandNewFile = state.threadPath('brand-new');
  const origStat = fs.stat;
  let statStarted, releaseStat;
  const statStartedPromise = new Promise((r) => { statStarted = r; });
  const statGate = new Promise((r) => { releaseStat = r; });
  let interceptBrandNew = true;
  fs.stat = async (target, opts) => {
    if (interceptBrandNew && String(target) === brandNewFile) {
      interceptBrandNew = false;
      statStarted();
      await statGate;
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    }
    return origStat(target, opts);
  };
  try {
    const pendingRead = state.threadSnapshot('brand-new');
    await statStartedPromise;
    await state.save({ id: 'brand-new', title: 'Created During Stat', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} });
    releaseStat();
    const snap = await pendingRead;
    assert.equal(snap.title, 'Created During Stat');
    assert.deepEqual(deletedEvents, []);
    assert.equal((await state.threadSnapshot('brand-new')).title, 'Created During Stat');
  } finally {
    fs.stat = origStat;
  }

  // Race 2: slow old stat resolving after a newer save must not delete the newer cache entry.
  const alphaFile = state.threadPath('alpha');
  await fs.writeFile(alphaFile, JSON.stringify({ id: 'alpha', title: 'Old Disk', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} }));
  const oldStat = await origStat(alphaFile, { bigint: true });
  let alphaStarted, releaseAlpha;
  const alphaStartedPromise = new Promise((r) => { alphaStarted = r; });
  const alphaGate = new Promise((r) => { releaseAlpha = r; });
  let interceptAlpha = true;
  fs.stat = async (target, opts) => {
    if (interceptAlpha && String(target) === alphaFile) {
      interceptAlpha = false;
      alphaStarted();
      await alphaGate;
      return oldStat;
    }
    return origStat(target, opts);
  };
  try {
    const slowOldStatRead = state.threadSnapshot('alpha');
    await alphaStartedPromise;
    await state.save({ id: 'alpha', title: 'Newer Save', updated_at: '2020-01-02', sessions: [], cards: [], queues: {}, pinned: {} });
    releaseAlpha();
    const res = await slowOldStatRead;
    assert.equal(res.title, 'Newer Save');
    assert.equal(state.threadCache.get(alphaFile)?.record?.title, 'Newer Save');
  } finally {
    fs.stat = origStat;
  }

  // Race 3: slow readFile resolving after deleteThread must not resurrect deleted thread.
  const doomedFile = state.threadPath('doomed');
  await state.save({ id: 'doomed', title: 'Soon Deleted', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} });
  state._deleteCacheEntry(doomedFile);
  const origRead = fs.readFile;
  let readStarted, releaseRead;
  const readStartedPromise = new Promise((r) => { readStarted = r; });
  const readGate = new Promise((r) => { releaseRead = r; });
  let interceptDoomed = true;
  fs.readFile = async (...args) => {
    const res = await origRead(...args);
    if (interceptDoomed && String(args[0]) === doomedFile) {
      interceptDoomed = false;
      readStarted();
      await readGate;
    }
    return res;
  };
  try {
    const staleRead = state.threadSnapshot('doomed');
    await readStartedPromise;
    await state.deleteThread('doomed');
    releaseRead();
    await assert.rejects(staleRead, { status: 404 });
    assert.equal(state.threadCache.has(doomedFile), false);
  } finally {
    fs.readFile = origRead;
  }
});

test('write and delete of archive larger than cache leaves bounded cache and zero retained read metadata', async () => {
  const dir = await makeTemp('snapshot-archive-meta-');
  const state = new State(dir, Date.now, { maxCacheEntries: 4, maxCacheBytes: 64 * 1024 });
  await state.init();

  for (let i = 0; i < 20; i += 1) {
    await state.save({
      id: `arch-meta-${i}`,
      title: `Archived ${i}`,
      archived: true,
      updated_at: '2020-01-01',
      sessions: [],
      cards: [],
      queues: {},
      pinned: {},
    });
    assert.ok(state.threadCache.size <= 4);
    assert.ok(state.cacheBytes <= 64 * 1024);
  }

  for (let i = 0; i < 20; i += 1) {
    await state.deleteThread(`arch-meta-${i}`);
  }

  assert.equal(state.threadCache.size, 0);
  assert.equal(state.cacheBytes, 0);
  assert.equal(state.activeReads.size, 0);
  assert.equal(state.activeScans.size, 0);
  assert.equal(state.writes.size, 0);
  assert.equal(state.fileVersions, undefined);
});

test('shouldPublish runs after temp handle setup immediately before rename, and deleteThread emits afterThreadDelete if later cleanup fails', async () => {
  const dir = await makeTemp('snapshot-cas-delete-');
  const state = new State(dir);
  await state.init();
  await state.save({ id: 'cas-t', title: 'Initial', updated_at: '2020-01-01', sessions: [], cards: [], queues: {}, pinned: {} });

  let allowPublish = true;
  let tempOpened = false;
  let closedCount = 0;
  let renameCalls = 0;
  const origOpen = fs.open;
  const origRename = fs.rename;
  fs.open = async (target, ...rest) => {
    const handle = await origOpen(target, ...rest);
    if (String(target).includes('.cas-t.json.')) {
      tempOpened = true;
      allowPublish = false; // Flips during the awaited open/stat before rename.
      const origClose = handle.close.bind(handle);
      handle.close = async () => {
        closedCount += 1;
        return origClose();
      };
    }
    return handle;
  };
  fs.rename = async (from, to) => {
    if (String(to) === state.threadPath('cas-t')) renameCalls += 1;
    return origRename(from, to);
  };
  try {
    const res = await state.save(
      { id: 'cas-t', title: 'Superseded', updated_at: '2020-01-02', sessions: [], cards: [], queues: {}, pinned: {} },
      { shouldPublish: () => allowPublish },
    );
    assert.equal(res, null);
    assert.equal(tempOpened, true);
    assert.equal(closedCount, 1);
    assert.equal(renameCalls, 0);
    assert.equal((await state.threadSnapshot('cas-t')).title, 'Initial');
  } finally {
    fs.open = origOpen;
    fs.rename = origRename;
  }

  // deleteThread emits afterThreadDelete and clears cache even if sent/brief cleanup fails after thread unlink.
  const deleted = [];
  state.afterThreadDelete = (id) => deleted.push(id);
  const origUnlink = fs.unlink;
  fs.unlink = async (target) => {
    if (String(target) === state.sentPath('cas-t')) {
      const err = new Error('injected sent cleanup failure');
      err.code = 'EIO';
      throw err;
    }
    return origUnlink(target);
  };
  try {
    await assert.rejects(() => state.deleteThread('cas-t'), /injected sent cleanup failure/);
  } finally {
    fs.unlink = origUnlink;
  }
  assert.deepEqual(deleted, ['cas-t']);
  assert.equal(state.threadCache.has(state.threadPath('cas-t')), false);
});

test('polling index reconciles overlapping external changes and recovers malformed bodies', async () => {
  const state = new State(await makeTemp('poll-index-'), Date.now, { projectThread: ({id, title, updated_at}) => ({id, title, updated_at}) });
  await state.init();
  const file = state.threadPath('alpha');
  await state.save({...rows[0]});
  assert.equal((await state.pollingThread('alpha')).title, 'Alpha');
  let release, checked;
  const gate = new Promise(resolve => { release = resolve; });
  const reached = new Promise(resolve => { checked = resolve; });
  const stat = fs.stat; let paused = false;
  fs.stat = async (...args) => {
    const result = await stat(...args);
    if (String(args[0]) === file && !paused) { paused = true; checked(); await gate; }
    return result;
  };
  try {
    const first = state.pollingThreads(); await deadline(reached);
    await fs.writeFile(file, JSON.stringify({...rows[0], title:'Omega'}));
    const second = state.pollingThreads(); release();
    assert.equal((await first)[0].title, 'Alpha');
    assert.equal((await second)[0].title, 'Omega');
  } finally { release(); fs.stat = stat; }
  await fs.writeFile(file, '{');
  await assert.rejects(state.pollingThreads(), SyntaxError);
  await fs.writeFile(file, JSON.stringify(rows[0]));
  const list = await state.pollingThreads();
  assert.equal(list[0].title, 'Alpha'); assert.ok(Object.isFrozen(list[0])); assert.ok(Object.isFrozen(list));
  await state.deleteThread('alpha');
  await assert.rejects(state.pollingThread('alpha'), {status:404});
  assert.deepEqual(await state.pollingThreads(), []);
});

test('shared read and list update gates drain on failure and bound admission', async () => {
  const state = new State(await makeTemp('poll-gates-'), Date.now, {projectThread: record => ({id:record.id})});
  await state.init();
  for (let i = 0; i < 12; i++) await fs.writeFile(state.threadPath(`t${i}`), JSON.stringify({id:`t${i}`}));
  const read = fs.readFile; let active = 0, peak = 0;
  fs.readFile = async (...args) => {
    if (!String(args[0]).startsWith(state.threadsDir)) return read(...args);
    active++; peak = Math.max(peak, active);
    try { await new Promise(resolve => setTimeout(resolve, 10)); return await read(...args); } finally { active--; }
  };
  try { await Promise.all([state.allThreads(), state.pollingThreads(), state.thread('t0')]); assert.ok(peak <= 8); assert.equal(peak, 8); }
  finally { fs.readFile = read; }
  let updates = 0, updatePeak = 0;
  await Promise.all(Array.from({length: 9}, (_, i) => state.withListUpdate(async () => {
    updates++; updatePeak = Math.max(updatePeak, updates);
    try { await new Promise(resolve => setTimeout(resolve, 5)); if (i === 0) throw Error('expected'); }
    finally { updates--; }
  }).catch(() => {})));
  assert.equal(updatePeak, 4); assert.equal(updates, 0);
});

function deadline(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('pause timed out')), 3000); })]).finally(() => clearTimeout(timer));
}

test('startup seeding uses one body read and serializes concurrent save and delete', async () => {
  for (const action of ['save', 'delete']) {
    const state = new State(await makeTemp('poll-seed-'), Date.now, {projectThread: ({id, title, updated_at}) => ({id, title, updated_at})});
    await state.init(); await fs.writeFile(state.threadPath('alpha'), JSON.stringify(rows[0]));
    let release, reached, reads = 0;
    const gate = new Promise(r => { release = r; }); const paused = new Promise(r => { reached = r; });
    const read = fs.readFile;
    fs.readFile = async (...args) => {
      const result = await read(...args);
      if (String(args[0]) === state.threadPath('alpha') && ++reads === 1) { reached(); await gate; }
      return result;
    };
    try {
      const seen = [];
      const sweep = state.sweepSessionBriefs({onThread: thread => seen.push(thread.title)});
      await deadline(paused);
      const change = action === 'save' ? state.save({...rows[0], title:'Saved'}) : state.deleteThread('alpha');
      release(); await sweep; await change;
      assert.deepEqual(seen, ['Alpha']);
      assert.equal(reads, action === 'save' ? 2 : 1);
      if (action === 'save') assert.equal((await state.pollingThread('alpha')).title, 'Saved');
      else assert.deepEqual(await state.pollingThreads(), []);
    } finally { release(); fs.readFile = read; }
  }
});

test('enumerated disappearance notifies once across scans and failed enumeration preserves entries', async () => {
  const state = new State(await makeTemp('poll-absence-'), Date.now, {projectThread: ({id}) => ({id})});
  await state.init(); await state.save({...rows[0]});
  const deleted = []; state.afterThreadDelete = id => deleted.push(id);
  const readdir = fs.readdir;
  fs.readdir = async (...args) => { if (String(args[0]) === state.threadsDir) throw Error('enumeration failed'); return readdir(...args); };
  try { assert.deepEqual(await state.pollingThreads(), []); assert.equal(state.pollingIndex.size, 1); }
  finally { fs.readdir = readdir; }
  const stat = fs.stat; let removed = false;
  fs.stat = async (...args) => {
    if (String(args[0]) === state.threadPath('alpha') && !removed) { removed = true; await fs.unlink(args[0]); }
    return stat(...args);
  };
  try { assert.deepEqual(await state.pollingThreads(), []); } finally { fs.stat = stat; }
  await state.allThreads(); await state.pollingThreads();
  assert.deepEqual(deleted, ['alpha']);
});

test('batch callers join before checks and share one pending successor', async () => {
  const state = new State(await makeTemp('poll-batch-'), Date.now, {projectThread: ({id}) => ({id})});
  await state.init(); await fs.writeFile(state.threadPath('alpha'), JSON.stringify(rows[0]));
  const readdir = fs.readdir; let calls = 0, release, reached;
  const gate = new Promise(r => { release = r; }); const paused = new Promise(r => { reached = r; });
  fs.readdir = async (...args) => { if (String(args[0]) === state.threadsDir && ++calls === 1) { reached(); await gate; } return readdir(...args); };
  try {
    const first = state.pollingThreads(), joined = state.pollingThreads();
    assert.equal(first, joined); await deadline(paused);
    const pending = state.pollingThreads(), joinedPending = state.pollingThreads();
    assert.equal(pending, joinedPending); release();
    await Promise.all([first, joined, pending, joinedPending]); assert.equal(calls, 2);
  } finally { release(); fs.readdir = readdir; }
});

test('failed reconciliation drains scheduled reads before pending pass begins', async () => {
  const state = new State(await makeTemp('poll-drain-'), Date.now, {projectThread: ({id}) => ({id})});
  await state.init();
  for (let i = 0; i < 8; i++) await fs.writeFile(state.threadPath(`t${i}`), JSON.stringify({id:`t${i}`}));
  const read = fs.readFile; let release, reached, active = 0, settled = false;
  const gate = new Promise(r => { release = r; }); const paused = new Promise(r => { reached = r; });
  fs.readFile = async (...args) => {
    if (!String(args[0]).startsWith(state.threadsDir)) return read(...args);
    active++;
    try {
      if (String(args[0]) === state.threadPath('t0')) { await gate; }
      if (String(args[0]) === state.threadPath('t1')) { reached(); throw new Error('injected read failure'); }
      return await read(...args);
    } finally { active--; }
  };
  try {
    const first = state.pollingThreads().catch(error => { settled = true; throw error; });
    await deadline(paused); const pending = state.pollingThreads();
    await new Promise(r => setImmediate(r)); assert.equal(settled, false); assert.ok(active > 0);
    fs.readFile = read; release(); await assert.rejects(first, /injected read failure/);
    assert.equal((await pending).length, 8); assert.equal(active, 0);
  } finally { release(); fs.readFile = read; }
});

test('single polling read checks identity without enumerating the directory', async () => {
  const state = new State(await makeTemp('poll-one-'), Date.now, {projectThread: ({id, title}) => ({id, title})});
  await state.init(); await fs.writeFile(state.threadPath('alpha'), JSON.stringify(rows[0]));
  assert.equal((await state.pollingThread('alpha')).title, 'Alpha');
  await fs.writeFile(state.threadPath('alpha'), JSON.stringify({...rows[0], title:'Omega'}));
  const readdir = fs.readdir; fs.readdir = async () => { throw Error('unexpected enumeration'); };
  try { assert.equal((await state.pollingThread('alpha')).title, 'Omega'); }
  finally { fs.readdir = readdir; }
});

'use strict';

// Third-attempt corrections to the hub side of the confirmed Archive (plan archive-queued-messages, task
// T2): retained plan reads stay inside the retained checkout whatever links its tree holds, stale saves
// cannot resurrect retired staging markers or an old archived life after a reopen, the chat projections
// carry the retained worktree and readable files, and an aside start names its owning thread.
// Each test seeds a state that differs from what it asserts (a stale copy, a link out of the tree, a
// retired marker) and was checked to fail with the corresponding guard removed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Readable } = require('node:stream');
const { Hub, handle } = require('../app/hub.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const archive = require('../app/archive-confirmed.js');
const documents = require('../app/documents.js');
const asides = require('../app/asides.js');
const settings = require('../app/settings.js');
require('./helpers/isolate-models.js');

const ID = 'arch-corr';
const now = () => new Date().toISOString();

async function until(check, label = 'condition') {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  assert.fail(`${label} was not reached in time`);
}

function lead(over = {}) {
  return { name: 'wc-corr-lead', role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', created_at: now(), queue: [], ...over };
}

async function fixture(t, { thread: extra = {}, sessions } = {}) {
  const machine = await startMachine('machine-test-secret', { archiveConfirmed: true });
  t.after(() => machine.stop());
  const dir = await makeTemp('archive-corr-');
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version });
  hub.archiveAutoSchedule = false;
  await hub.state.init();
  t.after(() => hub.close());
  const l = lead();
  machine.sessions.set(l.name, { ...l, thread_id: ID, running: true });
  await hub.save({
    id: ID, title: 'Correct me', machine: 'hub', project: dir, worktree: dir, branch: `wc/${ID}`, cli: 'claude', provider: 'claude',
    created_at: now(), user_at: now(), cards: [], pinned: {}, sessions: sessions || [l], queues: {}, sent: [], asides: [], ...extra,
  });
  const f = { machine, dir, hub };
  f.thread = () => hub.thread(ID);
  f.confirm = async (body) => {
    const current = await f.thread();
    return post(hub, `threads/${ID}/archive-confirmed`, { confirmation_id: 'confirm-corr-0001', incarnation: archive.incarnationOf(current), ...body });
  };
  f.drain = async () => { await until(async () => { await archive.advance(hub, ID, { force: true }); return (await f.thread())._archive_operation.complete; }, 'archive complete'); };
  return f;
}

async function request(hub, method, route, body) {
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: url.pathname + url.search, headers: { 'content-type': 'application/json' } });
  let status = 200; let text = '';
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(chunk) { text += chunk ? String(chunk) : ''; } };
  try { await handle(hub, req, response, url); } catch (error) { if (!error.status) throw error; status = error.status; text = JSON.stringify({ error: error.message }); }
  return { status, body: text ? JSON.parse(text) : {} };
}
const post = (hub, route, body) => request(hub, 'POST', route, body);
const get = (hub, route) => request(hub, 'GET', route);

// ---- (1) Retained reads stay inside the retained checkout -------------------------------------------

const PLAN_FILES = { 'PLAN.md': 'retained plan', 'MAP.md': 'retained map', 'IDEA.md': 'retained idea', 'artifacts/d.html': 'retained artifact' };
const OUTSIDE_FILES = { 'PLAN.md': 'OUTSIDE plan', 'IDEA.md': 'OUTSIDE idea', 'artifacts/d.html': 'OUTSIDE artifact' };

async function writeTree(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  }
}

// A checkout whose plan subtree is reached through a link at the named component, while the file at the
// end of the chain (outside the checkout) is a regular file that the old realDir/realFile test accepted.
async function checkout(kind) {
  const wt = await makeTemp('archive-corr-wt-');
  const out = await makeTemp('archive-corr-out-');
  await writeTree(path.join(out, 'plans/gap'), OUTSIDE_FILES);
  const plan = path.join(wt, 'docs/plans/gap');
  if (kind === 'real') { await writeTree(plan, PLAN_FILES); return wt; }
  if (kind === 'artifacts') {
    const { 'artifacts/d.html': _, ...rest } = PLAN_FILES;
    await writeTree(plan, rest);
    await fs.symlink(path.join(out, 'plans/gap/artifacts'), path.join(plan, 'artifacts'));
  }
  if (kind === 'slug') { await fs.mkdir(path.join(wt, 'docs/plans'), { recursive: true }); await fs.symlink(path.join(out, 'plans/gap'), plan); }
  if (kind === 'plans') { await fs.mkdir(path.join(wt, 'docs'), { recursive: true }); await fs.symlink(path.join(out, 'plans'), path.join(wt, 'docs/plans')); }
  if (kind === 'docs') await fs.symlink(out, path.join(wt, 'docs'));
  if (kind === 'checkout') {
    const real = await makeTemp('archive-corr-real-');
    await writeTree(path.join(real, 'docs/plans/gap'), PLAN_FILES);
    const link = path.join(await makeTemp('archive-corr-link-'), 'worktree');
    await fs.symlink(real, link);
    return link;
  }
  return wt;
}

test('a link in any ancestor of a retained plan file never serves bytes from outside the checkout', async (t) => {
  const project = await makeTemp('archive-corr-repo-');
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  await writeTree(path.join(project, 'docs/plans/gap'), { 'PLAN.md': 'saved ref plan', 'MAP.md': 'saved ref map', 'artifacts/d.html': 'saved ref artifact' });
  git('add', '.'); git('commit', '-m', 'init'); git('branch', `wc/${ID}`);
  const f = await fixture(t, { thread: { project, slug: 'gap', branch: `wc/${ID}` } });
  await f.confirm();
  const read = async (worktree) => {
    await f.hub.updateThread(ID, (thread) => { thread.worktree = worktree; });
    const thread = await f.thread();
    assert.equal(archive.checkoutState(thread).state, 'retained');
    return {
      plan: await f.hub.archivedDocument(ID, 'PLAN.md'),
      artifact: await require('../app/threads.js').archivedHtml(f.hub, ID, 'd.html', 'artifacts'),
      listed: await documents.list(thread, f.hub),
    };
  };
  // Control: a real tree answers from the retained checkout, with all of its files.
  assert.deepEqual(await read(await checkout('real')), { plan: 'retained plan', artifact: 'retained artifact', listed: ['MAP.md', 'IDEA.md', 'PLAN.md'] });
  // A linked artifacts directory: only that directory falls back to the saved ref.
  assert.deepEqual(await read(await checkout('artifacts')), { plan: 'retained plan', artifact: 'saved ref artifact', listed: ['MAP.md', 'IDEA.md', 'PLAN.md'] });
  // A link at the slug, plans or docs directory, or at the checkout itself: every read uses the saved ref and
  // the listing is the ref's (it has no IDEA.md), never the outside tree's.
  for (const kind of ['slug', 'plans', 'docs', 'checkout']) {
    const got = await read(await checkout(kind));
    assert.deepEqual(got, { plan: 'saved ref plan', artifact: 'saved ref artifact', listed: ['MAP.md', 'PLAN.md'] }, kind);
  }
});

// ---- (2) Stale saves ------------------------------------------------------------------------------

test('a stale save cannot bring back retired staging markers once the revision has moved on', async (t) => {
  const f = await fixture(t);
  const staged = path.join(f.dir, 'staging-e1.json');
  await fs.writeFile(staged, '{}');
  const seeded = await f.thread();
  seeded._handoff_exports = { e1: { resolved: false, staged } };
  seeded._handoff_export_revision = 2;
  await f.hub.save(seeded);
  const stale = await f.thread(); // still carries the unresolved marker at revision 2
  // The handoff module resolves the attempt: the staged file is deleted, the marker is removed and the
  // revision moves on, so the stored map is empty.
  await fs.rm(staged);
  await f.hub.updateThread(ID, (thread) => { delete thread._handoff_exports; thread._handoff_export_revision = 3; });
  stale.title = 'edited from a stale copy';
  await f.hub.save(stale);
  let after = await f.thread();
  assert.equal(after.title, 'edited from a stale copy', 'only the evidence is protected, not the rest of the save');
  assert.equal(after._handoff_exports, undefined, 'the retired marker is not restored');
  assert.equal(after._handoff_export_revision, 3);
  // An empty stored map (not a removed one) behaves the same, and so does a copy at the stored revision.
  await f.hub.updateThread(ID, (thread) => { thread._handoff_exports = {}; thread._handoff_export_revision = 4; });
  for (const revision of [3, 4]) {
    const copy = await f.thread();
    copy._handoff_exports = { ghost: { resolved: false, staged } };
    copy._handoff_export_revision = revision;
    await f.hub.save(copy);
    after = await f.thread();
    assert.deepEqual(after._handoff_exports || {}, {}, `a copy at revision ${revision} restores nothing`);
    assert.equal(after._handoff_export_revision, 4);
  }
  // A genuinely newer revision is an explicit mutation and wins.
  const next = await f.thread();
  next._handoff_exports = { e2: { resolved: false, staged: 'b.json' } };
  next._handoff_export_revision = 5;
  await f.hub.save(next);
  assert.deepEqual((await f.thread())._handoff_exports, { e2: { resolved: false, staged: 'b.json' } });
  // A record that never stored a marker or a revision accepts its first marker.
  const fresh = await fixture(t);
  const first = await fresh.thread();
  first._handoff_exports = { e1: { resolved: false } };
  first._handoff_export_revision = 1;
  await fresh.hub.save(first);
  assert.deepEqual((await fresh.thread())._handoff_exports, { e1: { resolved: false } });
});

function reopenWrite(thread) {
  const retire = archive.reopen(thread);
  thread.archived = false;
  for (const key of ['archived_at', 'archived_by', 'archive', 'kept_files', '_archived_queue']) delete thread[key];
  return retire;
}

test('after an authorized reopen a stale copy of the old archived life restores neither its archive nor its queue', async (t) => {
  const f = await fixture(t, { sessions: [lead({ queue: [{ id: 'q1', text: 'typed before the tap\n[attached: /m/uploads/arch-corr/9-old.txt]', source: 'user', at: now() }] })] });
  const firstIncarnation = archive.incarnationOf(await f.thread());
  await f.confirm();
  await f.drain();
  const snapshot = await f.thread(); // read after the old life completed: archived, with its operation and private queue
  const stale = () => structuredClone(snapshot); // a save mutates its argument, so each replay gets its own copy
  assert.equal(snapshot.archived, true);
  assert.deepEqual(snapshot._archived_queue.map((e) => e.id), ['q1']);
  assert.equal(snapshot._archive_operation.incarnation, firstIncarnation);
  // The authorized reopen: one write with a fresh incarnation, no operation, no archive evidence.
  const reopened = await f.thread();
  const retire = reopenWrite(reopened);
  await f.hub.save(reopened);
  await f.hub.save(stale());
  const after = await f.thread();
  assert.equal(after.archived, false);
  assert.equal(after._archive_operation, undefined, 'the old operation is not restored');
  assert.equal(after._archived_queue, undefined, 'the old queue history is not restored');
  assert.equal(after.archive, undefined);
  assert.equal(after.kept_files, undefined);
  assert.equal(after.archived_at, undefined);
  assert.equal(archive.incarnationOf(after), retire.next_incarnation);
  const chat = (await get(f.hub, `threads/${ID}/chat`)).body.thread;
  assert.equal(chat.archive_status, null);
  assert.deepEqual(chat.archived_queue, []);
  // Archive the reopened thread again: a stale copy of the first life still carries evidence of a
  // different incarnation, which is never merged into the current operation.
  const second = await f.confirm({ confirmation_id: 'confirm-corr-0002', incarnation: retire.next_incarnation });
  assert.equal(second.status, 202);
  const op = (await f.thread())._archive_operation;
  assert.equal(op.incarnation, retire.next_incarnation);
  assert.notEqual(op.operation_id, snapshot._archive_operation.operation_id);
  await f.hub.save(stale());
  const kept = await f.thread();
  assert.equal(kept._archive_operation.operation_id, op.operation_id);
  assert.deepEqual(kept._archived_queue, [], 'the first life\'s queued text is not folded into this life');
  assert.deepEqual(archive.publicQueue(kept), []);
  assert.equal(kept.kept_files, undefined);
  // Durable evidence on the current incarnation still lands through the existing path.
  await f.drain();
  const done = await f.thread();
  assert.equal(done._archive_operation.operation_id, op.operation_id);
  assert.equal(done._archive_operation.complete, true);
  assert.equal(done.archive.confirmed, true);
});

test('a copy read before the reopen cannot roll the incarnation back to the retired one', async (t) => {
  const f = await fixture(t);
  const pre = await f.thread(); // an ordinary thread's copy: no operation, no recorded incarnation
  const firstIncarnation = archive.incarnationOf(pre);
  await f.confirm();
  await f.drain();
  const reopened = await f.thread();
  const retire = reopenWrite(reopened);
  await f.hub.save(reopened);
  pre.title = 'saved late from before the Archive';
  await f.hub.save(pre);
  const after = await f.thread();
  assert.equal(after.title, 'saved late from before the Archive');
  assert.equal(archive.incarnationOf(after), retire.next_incarnation, 'the stale copy did not restore the old incarnation');
  assert.equal((await f.confirm({ incarnation: firstIncarnation })).status, 409, 'the old confirmation still cannot close the reopened thread');
  assert.equal(Boolean((await f.thread()).archived), false);
  // A reopen of a thread that an earlier reopen already moved still takes effect.
  assert.equal((await f.confirm({ confirmation_id: 'confirm-corr-0003', incarnation: retire.next_incarnation })).status, 202);
  await f.drain();
  const again = await f.thread();
  const second = reopenWrite(again);
  await f.hub.save(again);
  assert.equal(archive.incarnationOf(await f.thread()), second.next_incarnation);
  assert.notEqual(second.next_incarnation, retire.next_incarnation);
});

test('an older or reconstructed operation record without its lists or revision never makes the guard throw', async (t) => {
  const f = await fixture(t);
  const seeded = await f.thread();
  // A record reconstructed by an older writer: identity and incarnation only, no lists, no revision.
  seeded.archived = true;
  seeded.archived_at = now();
  seeded._archive_operation = { operation_id: 'op-reconstructed-1', incarnation: archive.incarnationOf(seeded), complete: false, cancel_attempts: { garbage: true } };
  await f.hub.save(seeded);
  assert.equal((await f.thread())._archive_operation.stopped_sessions, undefined, 'the seeded record really lacks its lists');
  // A stale save of a live session against that stored record: the guard reads stopped_sessions of the
  // kept-as-stored operation (it threw before), and the queue and attempt lists of both sides.
  const stale = await f.thread();
  stale.title = 'saved from a copy';
  stale.sessions[0].live = true;
  stale._archived_queue = { not: 'a list' };
  await f.hub.save(stale);
  let after = await f.thread();
  assert.equal(after.title, 'saved from a copy');
  assert.equal(after._archive_operation.operation_id, 'op-reconstructed-1');
  assert.deepEqual(after._archived_queue, []);
  assert.equal(after.archived, true);
  // The missing baseline revision counts as 0, so the same operation at revision 1 is an explicit settlement
  // that stops the named session...
  const settle = await f.thread();
  Object.assign(settle._archive_operation, { rev: 1, stopped_sessions: ['wc-corr-lead'], cancel_attempts: { garbage: true } });
  await f.hub.save(settle);
  after = await f.thread();
  assert.equal(after._archive_operation.rev, 1);
  assert.deepEqual(after._archive_operation.stopped_sessions, ['wc-corr-lead']);
  assert.equal(after.sessions[0].live, false);
  // ...while the exact operation identity is not loosened: another id at a higher revision, or the same id at
  // a revision that is not newer, leaves the stored operation as it is.
  const foreign = await f.thread();
  foreign._archive_operation = { ...foreign._archive_operation, operation_id: 'op-other', rev: 9, stopped_sessions: [] };
  await f.hub.save(foreign);
  const same = await f.thread();
  same._archive_operation = { ...same._archive_operation, rev: 1, stopped_sessions: [], complete: true };
  await f.hub.save(same);
  after = await f.thread();
  assert.equal(after._archive_operation.operation_id, 'op-reconstructed-1');
  assert.equal(after._archive_operation.rev, 1);
  assert.deepEqual(after._archive_operation.stopped_sessions, ['wc-corr-lead']);
  assert.equal(after._archive_operation.complete, false);
});

// ---- (3) Projections ------------------------------------------------------------------------------

test('full and compact chat carry the retained worktree and the files known readable, then only what was kept', async (t) => {
  const file = (id, name, extra = {}) => ({ id, kind: 'file', title: name, name, file: name, size: 1, created_at: now(), at: now(), session: 'wc-corr-lead', ...extra });
  const f = await fixture(t, {
    sessions: [lead({ queue: [{ id: 'q1', text: `see these\n[attached: /m/uploads/${ID}/1702-queued.txt]\n[attached: /m/uploads/other-thread/1703-foreign.txt]\n[attached: /m/uploads/${ID}/not a name]`, source: 'user', at: now() }] })],
    thread: {
      cards: [
        file('f1', '1700-notes.md'),
        file('f2', '1701-gone.txt', { retracted_at: now() }),
        file('f3', 'a-bad-name.txt'),
        { id: 'i1', kind: 'image', title: 'private', name: 'x.png', file: '0-wc-comparison-aaaa.png', size: 1, created_at: now(), at: now(), session: 'wc-corr-lead' },
      ],
      kept_files: [],
    },
  });
  const read = async () => {
    const full = await get(f.hub, `threads/${ID}/chat`);
    const compact = await get(f.hub, `threads/${ID}/chat?compact=1`);
    assert.equal(full.status, 200); assert.equal(compact.status, 200);
    return [full.body.thread, compact.body.thread];
  };
  // Not archived: nothing is retained and nothing is claimed readable.
  for (const thread of await read()) { assert.equal(thread.archive_retained_worktree, null); assert.deepEqual(thread.archive_available_files, []); }
  // Pending custody before release: the checkout is retained; the uploads the thread refers to are
  // still on the machine. A retracted card's file, an invalid name, a foreign thread's attachment and a
  // private comparison upload never count.
  f.machine.archiveConfirmed.override = () => 'drop';
  await f.confirm();
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir);
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1702-queued.txt']);
  }
  // The retained path is the thread's own recorded checkout only: with none recorded it is null.
  await f.hub.updateThread(ID, (thread) => { delete thread.worktree; });
  for (const thread of await read()) assert.equal(thread.archive_retained_worktree, null);
  await f.hub.updateThread(ID, (thread) => { thread.worktree = f.dir; });
  // Once the preserve dispatch has started (even if its reply is lost) the hub claims only what a
  // receipt proves was kept.
  f.machine.archiveConfirmed.override = (input) => (input.step === 'preserve' ? 'drop' : {
    status: 202,
    body: {
      protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision: 7,
      legacy_drained: true, stopped: true, complete: false, pending: [], attention: [], stopped_sessions: ['wc-corr-lead'],
      kept_files: ['1700-notes.md'], worktrees: [],
    },
  });
  await archive.advance(f.hub, ID, { force: true });
  assert.equal((await f.thread())._archive_operation.preserve_started, true);
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir, 'still retained while cleanup is pending');
    // The stop receipt reports an existing kept file. Both files were requested, but only one is proven.
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md']);
  }
  // Complete: a kept checkout stays retained and only the files the machine kept are readable.
  f.machine.archiveConfirmed.override = (input) => ({
    status: input.step === 'preserve' ? 200 : 202,
    body: {
      protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision: input.step === 'preserve' ? 9 : 8,
      legacy_drained: true, stopped: true, complete: input.step === 'preserve', pending: [], attention: [], stopped_sessions: ['wc-corr-lead'],
      kept_files: ['1700-notes.md', '../escape', '1704-extra.bin', 'not-an-upload'], worktrees: [{ worktree: f.dir, reason: 'dirty' }],
    },
  });
  await f.drain();
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, f.dir, 'a kept checkout is still the thread\'s retained one');
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1704-extra.bin']);
  }
  // Removed by the machine: no retained path; the kept files remain readable.
  f.machine.archiveConfirmed.override = null;
  await f.hub.updateThread(ID, (thread) => { thread._archive_operation.worktrees = []; thread._archive_operation.rev += 1; });
  for (const thread of await read()) {
    assert.equal(thread.archive_retained_worktree, null);
    assert.deepEqual(thread.archive_available_files, ['1700-notes.md', '1704-extra.bin']);
  }
  // The serialized public JSON never carries the private operation, and the private comparison upload never
  // appears among the readable files (its card is an ordinary card row, not a projection of this change).
  const body = (await get(f.hub, `threads/${ID}/chat`)).body;
  const raw = JSON.stringify(body);
  for (const secret of ['_archive_operation', 'preserve_started', 'receipt_rev', 'confirmation_ids']) assert.equal(raw.includes(secret), false, secret);
  assert.equal(body.thread.archive_available_files.some((name) => name.includes('comparison')), false);
});

// ---- (4) Aside start names its owning thread ------------------------------------------------------

test('an aside start carries the owning thread id, and a body saved before that field existed is sent unchanged', async (t) => {
  const dir = await makeTemp('archive-corr-aside-');
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), graphCacheRoot: dir });
  await hub.state.init();
  t.after(() => hub.close());
  const aside = (id, extra = {}) => ({ id, number: 1, anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: null, history: [], failed: null, ...extra });
  const legacyBody = { turn_id: '11111111-1111-4111-8111-111111111111', provider: 'gpt', cwd: '/tmp/repo', model: 'model-standard', mode: 'fork', from: 'parent', new_id: '11111111-1111-4111-8111-111111111111', prompt: 'saved prompt', access: 'read-only' };
  await hub.save({
    id: 'aside-owner', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], cards: [], pinned: {}, queues: {}, sent: [],
    asides: [
      aside('fresh', { pending: [{ kind: 'start', text: 'why?' }] }),
      aside('saved', { turn: { id: legacyBody.turn_id, state: 'dispatching', message: { kind: 'start', text: 'saved' }, at: now(), model: 'model-standard', effort: null, dispatch: legacyBody } }),
    ],
  });
  const original = settings.modelCommand;
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : `model-${args[1]}` });
  t.after(() => { settings.modelCommand = original; });
  const posts = [];
  const known = new Set();
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(structuredClone(body)); known.add(body.turn_id); return {}; }
    const error = new Error('missing'); error.status = 404; throw error;
  };
  await asides.pump(hub, 'aside-owner');
  assert.equal(posts.length, 2);
  const fresh = posts.find((body) => body.turn_id !== legacyBody.turn_id);
  assert.equal(fresh.thread_id, 'aside-owner');
  assert.equal(fresh.mode, 'fork');
  assert.deepEqual(posts.find((body) => body.turn_id === legacyBody.turn_id), legacyBody, 'an already saved body is sent exactly as saved');
});

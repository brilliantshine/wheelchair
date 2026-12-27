'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { startRound, pending } = require('../lib/thread-round');

const id = '0123456789ab', from = `wc/${id}`, to = `wc/new-r2/${id}`;
const command = (bin, args, options = {}) => { const r = spawnSync(bin, args, { ...options, encoding: 'utf8' }); return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }; };
const commandAsync = async (...args) => command(...args);
function fixture() {
  const root = makeTempSync('round-');
  const repo = path.join(root, 'repo'), origin = path.join(root, 'origin.git');
  const run = (...args) => { const r = command('git', ['-C', repo, ...args]); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  assert.equal(command('git', ['init', '--bare', '--initial-branch=main', origin]).status, 0);
  assert.equal(command('git', ['init', '--initial-branch=main', repo]).status, 0);
  run('config', 'user.name', 'Test'); run('config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(repo, 'file'), 'initial'); run('add', '.'); run('commit', '-m', 'initial');
  run('remote', 'add', 'origin', origin); run('push', '-u', 'origin', 'main');
  run('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  run('checkout', '-b', from); fs.writeFileSync(path.join(repo, 'pr'), 'pr'); run('add', '.'); run('commit', '-m', 'pr');
  const head = run('rev-parse', 'HEAD');
  run('checkout', 'main'); fs.writeFileSync(path.join(repo, 'merged'), 'squash'); run('add', '.'); run('commit', '-m', 'squashed'); run('push', 'origin', 'main');
  const base = run('rev-parse', 'HEAD'); run('checkout', from);
  const lead = { name: 'wc-lead', role: 'lead', thread_id: id, status: 'ready', worktree: repo, branch: from, native_project: repo };
  const service = { stateDir: path.join(root, 'state'), sessions: { lead }, options: { nativePilotProject: repo },
    withThreadLock: async (_, fn) => fn(), inRepoQueue: async (_, fn) => fn(), archiveFenced: () => false,
    archivingThreads: new Set(), archivedThreads: new Set(), closingThreads: new Set(), startingNames: new Map(),
    liveTmux: () => new Set(), isAgentLive: () => true, pushesDrained: async () => ({ clear: true }), gitBusy: () => false,
    startDefault: async () => 'main', persistSessions: async () => {} };
  const input = { operation: 'op', thread_id: id, n: 2, from, to, project: repo, slug: null, heads: { primary: head } };
  return { root, repo, origin, run, base, head, service, input, start: opts => startRound(service, input, { command, commandAsync, ...opts }) };
}

test('squash merge starts from fetched base and reports only subsequent work', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.repo, 'extra'), 'after'); f.run('add', '.'); f.run('commit', '-m', 'after');
  const extra = f.run('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(f.repo, 'file'), 'modified'); fs.writeFileSync(path.join(f.repo, 'untracked'), 'new');
  assert.equal(pending(f.service, id), false);
  const result = await f.start();
  assert.equal(result.outcome, 'finished');
  const member = result.receipt.members[0];
  assert.equal(member.base, f.base); assert.equal(f.run('rev-parse', 'HEAD'), f.base);
  assert.deepEqual(member.left_over, [extra, member.saved]); assert.equal(member.tip, member.saved);
  assert.equal(f.run('show', '-s', '--format=%s', member.saved), 'Saved before round 2');
  assert.equal(f.run('show', `${from}:untracked`), 'new');
  assert.equal(command('git', ['-C', f.repo, 'ls-remote', '--heads', 'origin', `refs/heads/${from}`]).stdout.trim(), '');
  assert.equal(pending(f.service, id), false); assert.deepEqual(await f.start(), result);
});

test('the live lead moves to the new branch, not a newer replacement that failed', async () => {
  const f = fixture(), live = f.service.sessions.lead;
  live.created_at = '2026-01-01T00:00:00Z';
  const failed = { ...structuredClone(live), name: 'wc-lead-2', status: 'stopped', retired: true, created_at: '2026-01-02T00:00:00Z' };
  f.service.sessions = { failed, lead: live };
  f.service.isAgentLive = session => session.status === 'ready';
  assert.equal((await f.start()).outcome, 'finished');
  assert.equal(live.branch, to); assert.equal(failed.branch, from);
  assert.equal(f.run('branch', '--show-current'), to);
});

test('journal faults can be retried without a duplicate save', async () => {
  const f = fixture(); fs.writeFileSync(path.join(f.repo, 'untracked'), 'save');
  const steps = new Set();
  for (;;) {
    try { const result = await f.start({ fault: step => { if (!steps.has(step)) { steps.add(step); throw Error(step); } } });
      assert.equal(result.outcome, 'finished'); break;
    } catch (e) { assert.ok(steps.has(e.message)); if (e.message !== 'finished') assert.equal(pending(f.service, id), true); }
  }
  assert.equal(f.run('log', from, '--format=%s').split('\n').filter(s => s === 'Saved before round 2').length, 1);
});

test('unfinished operations reject a different id and unknown heads report the saved commit', async () => {
  const f = fixture(); fs.writeFileSync(path.join(f.repo, 'new'), 'save');
  f.input.heads.primary = 'a'.repeat(40);
  await assert.rejects(f.start({ fault: step => { if (step === 'saved:primary') throw Error('crash'); } }), /crash/);
  assert.equal(pending(f.service, id), true);
  await assert.rejects(startRound(f.service, { ...f.input, operation: 'other' }, { command, commandAsync }), e => e.status === 409);
  const result = await f.start(); assert.equal(result.outcome, 'finished');
  assert.deepEqual(result.receipt.members[0].left_over, [result.receipt.members[0].saved]);
  assert.equal(result.receipt.members[0].unknown_head, true);
});

test('preflight refusals leave the checkout on its old branch and can be retried', async () => {
  const scenarios = [
    f => { f.service.sessions.helper = { name: 'wc-helper', role: 'worker', thread_id: id, status: 'ready' }; },
    f => { const p = f.run('rev-parse', '--git-path', 'MERGE_HEAD'); fs.writeFileSync(path.resolve(f.repo, p), f.head); },
    f => { f.service.pushesDrained = async () => ({ clear: false }); },
    f => { f.run('branch', to); },
    f => { f.run('push', 'origin', `HEAD:refs/heads/${to}`); },
    f => { f.run('checkout', 'main'); },
  ];
  for (const setup of scenarios) {
    const f = fixture(); setup(f); const before = f.run('branch', '--show-current'); const head = f.run('rev-parse', 'HEAD');
    const result = await f.start(); assert.equal(result.outcome, 'refused');
    assert.equal(f.run('branch', '--show-current'), before); assert.equal(f.run('rev-parse', 'HEAD'), head); assert.equal(pending(f.service, id), false);
  }
  const f = fixture(); f.service.pushesDrained = async () => ({ clear: false });
  assert.equal((await f.start()).outcome, 'refused'); f.service.pushesDrained = async () => ({ clear: true });
  assert.equal((await f.start()).outcome, 'finished');
});

test('ignored file in the way of the new base is preserved', async () => {
  const f = fixture();
  f.run('checkout', 'main'); fs.writeFileSync(path.join(f.repo, 'ignored'), 'base'); f.run('add', 'ignored'); f.run('commit', '-m', 'base file'); f.run('push', 'origin', 'main');
  f.run('checkout', from); fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), '\nignored\n'); fs.writeFileSync(path.join(f.repo, 'ignored'), 'private');
  const result = await f.start(); assert.equal(result.outcome, 'refused');
  assert.equal(f.run('branch', '--show-current'), from); assert.equal(fs.readFileSync(path.join(f.repo, 'ignored'), 'utf8'), 'private');
});

test('two members roll back or recover after checkout failure', async () => {
  for (const failRollback of [false, true]) {
    const a = fixture(), b = fixture();
    const service = a.service, lead = service.sessions.lead;
    lead.repos = { a: { path: a.repo, worktree: a.repo, branch: from }, b: { path: b.repo, worktree: b.repo, branch: from } };
    a.input.project = 'multi:group'; a.input.multi_repo = { id: 'group', primary: 'a' }; a.input.heads = { a: a.head, b: b.head };
    let failed = false;
    const failing = (bin, args, opts) => {
      if (args[1] === b.repo && args.includes('checkout') && args.includes('-b') && !failed) { failed = true; return { ok: false, stderr: 'failed', stdout: '', status: 1 }; }
      if (failRollback && failed && args[1] === a.repo && args.includes('checkout') && args.includes(from)) return { ok: false, stderr: 'failed', stdout: '', status: 1 };
      return command(bin, args, opts);
    };
    const first = await startRound(service, a.input, { command: failing, commandAsync });
    assert.equal(first.outcome, failRollback ? 'incomplete' : 'refused');
    assert.equal(a.run('branch', '--show-current'), failRollback ? to : from);
    if (!failRollback) assert.notEqual(command('git', ['-C', a.repo, 'show-ref', '--verify', '--quiet', `refs/heads/${to}`]).status, 0);
    const second = await startRound(service, a.input, { command, commandAsync });
    assert.equal(second.outcome, 'finished'); assert.equal(a.run('branch', '--show-current'), to); assert.equal(b.run('branch', '--show-current'), to);
  }
});

test('release moves an exact assignment and repeated release is safe', async () => {
  const f = fixture(), lead = f.service.sessions.lead;
  const { digest } = require('../lib/native/journal');
  const { release, released } = require('../lib/native/documents');
  const { identity } = require('../lib/thread-branch');
  const dir = path.join(f.service.stateDir, 'native-plans'); fs.mkdirSync(dir, { recursive: true });
  const key = digest([f.repo, id]);
  const checkout = digest([lead.worktree, identity(lead.branch, id), lead.primary_worktree, lead.multi_repo]);
  fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify({ checkout, slug: 'old-plan' }));
  await assert.rejects(release(f.service, lead, { slug: 'wrong', operation: 'op', n: 1 }), /assignment changed/);
  f.input.slug = 'old-plan';
  const result = await f.start(); assert.equal(result.outcome, 'finished');
  assert.deepEqual(await released(f.service, lead), ['old-plan']);
  await release(f.service, lead, { slug: 'old-plan', operation: 'op', n: 1 });
  assert.deepEqual(await f.start(), result);
});

test('retry after rollback still reports the work already saved', async () => {
  const a = fixture(), b = fixture();
  const lead = a.service.sessions.lead;
  lead.repos = { a: { path: a.repo, worktree: a.repo, branch: from }, b: { path: b.repo, worktree: b.repo, branch: from } };
  a.input.project = 'multi:group'; a.input.multi_repo = { id: 'group', primary: 'a' }; a.input.heads = { a: a.head, b: b.head };
  fs.writeFileSync(path.join(a.repo, 'new'), 'work');
  let failed = false;
  const failing = (bin, args, opts) => {
    if (!failed && args[1] === b.repo && args.includes('checkout') && args.includes('-b')) { failed = true; return { ok: false, stderr: 'failed', stdout: '', status: 1 }; }
    return command(bin, args, opts);
  };
  assert.equal((await startRound(a.service, a.input, { command: failing, commandAsync })).outcome, 'refused');
  const saved = a.run('rev-parse', 'HEAD');
  const result = await startRound(a.service, a.input, { command, commandAsync });
  assert.equal(result.receipt.members[0].saved, saved); assert.deepEqual(result.receipt.members[0].left_over, [saved]);
});

test('a squash merged branch with no later commits leaves nothing behind and ended sessions retain bindings', async () => {
  const f = fixture();
  f.service.sessions.ended = { name: 'old', thread_id: id, role: 'worker', status: 'stopped', branch: from, repos: { primary: { branch: from } } };
  f.service.isAgentLive = s => s.status !== 'stopped';
  const result = await f.start();
  assert.equal(result.outcome, 'finished'); assert.deepEqual(result.receipt.members[0].left_over, []);
  assert.equal(result.receipt.members[0].saved, null);
  assert.equal(f.run('rev-parse', 'HEAD'), f.base);
  assert.equal(f.service.sessions.ended.branch, from);
  assert.equal(f.service.sessions.ended.repos.primary.branch, from);
  assert.equal(f.service.sessions.lead.branch, to);
  assert.equal(command('git', ['-C', f.repo, 'ls-remote', '--heads', 'origin', `refs/heads/${to}`]).stdout.trim(), '');
});

function assignment(f, record) {
  const { digest } = require('../lib/native/journal');
  const { identity } = require('../lib/thread-branch');
  const lead = f.service.sessions.lead;
  const dir = path.join(f.service.stateDir, 'native-plans'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${digest([f.repo, id])}.json`);
  const checkout = digest([lead.worktree, identity(lead.branch, id), lead.primary_worktree, lead.multi_repo]);
  fs.writeFileSync(file, typeof record === 'string' ? record : JSON.stringify({ checkout, slug: 'old-plan', ...record }));
  return file;
}

test('machine assignment is authoritative and survives a crash before release', async () => {
  const f = fixture(); const file = assignment(f, {});
  f.input.slug = 'hub-stale';
  await assert.rejects(f.start({ fault: step => { if (step === 'release') throw Error('crash before release'); } }), /crash before release/);
  assert.equal(f.run('branch', '--show-current'), to); assert.equal(pending(f.service, id), true);
  const journal = JSON.parse(fs.readFileSync(path.join(f.service.stateDir, 'thread-rounds', `${id}.json`), 'utf8'));
  assert.equal(journal.assignment.slug, 'old-plan');
  assert.equal((await f.start()).outcome, 'finished');
  assert.equal(fs.existsSync(file), false);
  assert.equal(JSON.parse(fs.readFileSync(file.replace('.json', '.round-1.json'), 'utf8')).slug, 'old-plan');
});

test('no assignment is a successful release even for an unenrolled project', async () => {
  const f = fixture(); f.service.options.nativePilotProject = null; delete f.service.sessions.lead.native_project;
  f.input.slug = 'stale';
  assert.equal((await f.start()).outcome, 'finished');
});

test('invalid or mismatched assignment is refused before switching or saving', async () => {
  for (const record of ['{', { slug: '../bad' }, { checkout: 'wrong' }]) {
    const f = fixture(); assignment(f, record); fs.writeFileSync(path.join(f.repo, 'untracked'), 'untouched');
    const head = f.run('rev-parse', 'HEAD');
    const result = await f.start(); assert.equal(result.outcome, 'refused'); assert.match(result.reason, /assignment/);
    assert.equal(f.run('branch', '--show-current'), from); assert.equal(f.run('rev-parse', 'HEAD'), head);
    assert.equal(fs.readFileSync(path.join(f.repo, 'untracked'), 'utf8'), 'untouched');
  }
});

test('changed or missing assignment at release stays incomplete until restored', async () => {
  for (const scenario of ['changed', 'missing', 'added']) {
    const initiallyAssigned = scenario !== 'added';
    const f = fixture(); const file = initiallyAssigned ? assignment(f, {}) : null;
    await assert.rejects(f.start({ fault: step => { if (step === 'release') throw Error('pause'); } }), /pause/);
    const actual = file || assignment(f, {}); const original = fs.readFileSync(actual, 'utf8');
    if (scenario === 'changed') fs.writeFileSync(actual, JSON.stringify({ slug: 'different', checkout: 'wrong' }));
    if (scenario === 'missing') fs.unlinkSync(actual);
    const result = await f.start(); assert.equal(result.outcome, 'incomplete'); assert.equal(f.run('branch', '--show-current'), to); assert.equal(pending(f.service, id), true);
    if (initiallyAssigned) fs.writeFileSync(actual, original); else fs.unlinkSync(actual);
    assert.equal((await f.start()).outcome, 'finished');
  }
});

test('a completed release is idempotent but another assignment cannot replace it', async () => {
  const f = fixture(); const file = assignment(f, {});
  const { release } = require('../lib/native/documents');
  await assert.rejects(f.start({ fault: step => { if (step === 'release') throw Error('pause'); } }), /pause/);
  await release(f.service, f.service.sessions.lead, { slug: 'old-plan', operation: 'op', n: 1 });
  const content = fs.readFileSync(file.replace('.json', '.round-1.json'), 'utf8');
  fs.writeFileSync(file, content);
  assert.equal((await f.start()).outcome, 'incomplete');
  fs.unlinkSync(file);
  assert.equal((await f.start()).outcome, 'finished');
});

test('each in-progress Git operation refuses before any checkout change', async () => {
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
    const f = fixture(); const where = path.resolve(f.repo, f.run('rev-parse', '--git-path', marker));
    fs.writeFileSync(where, f.head); const head = f.run('rev-parse', 'HEAD');
    const result = await f.start(); assert.equal(result.outcome, 'refused', marker);
    assert.equal(f.run('branch', '--show-current'), from); assert.equal(f.run('rev-parse', 'HEAD'), head);
  }
});

test('rollback journal writes can each be interrupted and retried', async () => {
  for (const target of ['rolling-back:a', 'removing:a', 'refused', 'incomplete']) {
    const a = fixture(), b = fixture(); const lead = a.service.sessions.lead;
    lead.repos = { a: { path: a.repo, worktree: a.repo, branch: from }, b: { path: b.repo, worktree: b.repo, branch: from } };
    a.input.project = 'multi:group'; a.input.multi_repo = { id: 'group', primary: 'a' }; a.input.heads = { a: a.head, b: b.head };
    fs.writeFileSync(path.join(a.repo, 'save'), 'work');
    let failed = false;
    const failing = (bin, args, opts) => {
      if (!failed && args[1] === b.repo && args.includes('checkout') && args.includes('-b')) { failed = true; return { ok: false, status: 1, stdout: '', stderr: 'failed' }; }
      if (target === 'incomplete' && failed && args[1] === a.repo && args.includes('checkout') && args.includes(from)) return { ok: false, status: 1, stdout: '', stderr: 'failed' };
      return command(bin, args, opts);
    };
    await assert.rejects(startRound(a.service, a.input, { command: failing, commandAsync, fault: step => { if (step === target) throw Error('interrupted'); } }), /interrupted/, target);
    const result = await startRound(a.service, a.input, { command, commandAsync });
    assert.equal(result.outcome, 'finished', target);
    assert.equal(a.run('log', from, '--format=%s').split('\n').filter(s => s === 'Saved before round 2').length, 1);
  }
});

test('release is safe to repeat after session persistence fails', async () => {
  const f = fixture(); assignment(f, {}); let attempts = 0;
  f.service.persistSessions = async () => { if (++attempts === 1) throw Error('persistence failed'); };
  await assert.rejects(f.start(), /persistence failed/);
  assert.equal(pending({ stateDir: f.service.stateDir }, id), true);
  assert.equal((await f.start()).outcome, 'finished'); assert.equal(attempts, 2);
});

test('an unenrolled project still releases its existing assignment', async () => {
  const f = fixture(); const file = assignment(f, {});
  f.service.options.nativePilotProject = null; delete f.service.sessions.lead.native_project;
  assert.equal((await f.start()).outcome, 'finished');
  assert.equal(fs.existsSync(file), false);
  const released = JSON.parse(fs.readFileSync(file.replace('.json', '.round-1.json'), 'utf8'));
  assert.equal(released.slug, 'old-plan'); assert.equal(released.operation, 'op');
});

test('ordinary failures refuse and roll back any earlier checkout', async () => {
  for (const kind of ['fetch', 'default', 'status', 'add', 'history']) {
    const a = fixture(), b = fixture();
    a.service.sessions.lead.repos = { a: { path: a.repo, worktree: a.repo }, b: { path: b.repo, worktree: b.repo } };
    Object.assign(a.input, { project: 'multi:group', multi_repo: { id: 'group', primary: 'a' }, heads: { a: a.head, b: b.head } });
    fs.writeFileSync(path.join(b.repo, 'new'), 'work');
    if (kind === 'default') a.service.startDefault = async p => p === b.repo ? 'missing' : 'main';
    const fail = (bin, args, opts) => {
      if (args[1] === b.repo && ((kind === 'status' && args.includes('status')) || (kind === 'add' && args.includes('add')) || (kind === 'history' && args.includes('rev-list')))) return { ok: false, stdout: '', stderr: 'failed', status: 1 };
      return command(bin, args, opts);
    };
    const remote = async (bin, args, opts) => kind === 'fetch' && args[1] === b.repo && args.includes('fetch') ? { ok: false, stdout: '', stderr: 'failed', status: 1 } : command(bin, args, opts);
    assert.equal((await startRound(a.service, a.input, { command: fail, commandAsync: remote })).outcome, 'refused', kind);
    assert.equal(a.run('branch', '--show-current'), from); assert.equal(b.run('branch', '--show-current'), from);
    assert.equal(pending(a.service, id), false);
    a.service.startDefault = async () => 'main';
    assert.equal((await a.start()).outcome, 'finished');
  }
});

test('safety save bypasses commit hooks and a failed save keeps work', async () => {
  const f = fixture();
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(f.repo, 'new'), 'work');
  const failed = (bin, args, opts) => args.includes('commit') ? { ok: false, stdout: '', stderr: 'failed', status: 1 } : command(bin, args, opts);
  assert.equal((await f.start({ command: failed })).outcome, 'refused');
  assert.equal(fs.readFileSync(path.join(f.repo, 'new'), 'utf8'), 'work');
  const result = await f.start(); assert.equal(result.outcome, 'finished');
  assert.equal(f.run('show', `${from}:new`), 'work');
});

test('changed old or new branch stays incomplete on recovery', async () => {
  for (const changed of ['old', 'new']) {
    const f = fixture();
    await assert.rejects(f.start({ fault: step => { if (step === 'switched:primary') throw Error('crash'); } }), /crash/);
    if (changed === 'old') f.run('branch', '-f', from, 'main');
    else { fs.writeFileSync(path.join(f.repo, 'changed'), 'changed'); f.run('add', '.'); f.run('commit', '-m', 'changed'); }
    const result = await f.start();
    assert.deepEqual(result, { outcome: 'incomplete', reason: `${changed} branch changed` });
    assert.equal(pending(f.service, id), true);
  }
});

test('document commits and round switches serialize in both orders', async () => {
  const { MachineService } = require('../service');
  const documents = require('../lib/native/documents'), original = documents.document;
  const gate = () => { let open, entered; const wait = new Promise(r => { open = r; }); const reached = new Promise(r => { entered = r; }); return { wait, reached, open, entered }; };
  const setup = () => {
    const f = fixture(), m = new MachineService({ stateDir: f.service.stateDir });
    m.sessions = f.service.sessions; m.options.nativePilotProject = f.repo;
    m.inRepoQueue = f.service.inRepoQueue; m.archiveFenced = f.service.archiveFenced;
    m.liveTmux = f.service.liveTmux; m.isAgentLive = f.service.isAgentLive;
    m.pushesDrained = f.service.pushesDrained; m.defaultBranch = f.service.defaultBranch;
    m.persistSessions = f.service.persistSessions;
    return { f, m, lead: m.sessions.lead };
  };
  try {
    {
      const { f, m, lead } = setup(), write = gate();
      documents.document = async () => {
        write.entered(); await write.wait;
        fs.writeFileSync(path.join(f.repo, 'document'), 'before switch');
        f.run('add', 'document'); f.run('commit', '-m', 'document');
        return { commit: f.run('rev-parse', 'HEAD') };
      };
      const doc = m.git(lead, { operation: 'commit-document' });
      await write.reached;
      const round = startRound(m, f.input, { command, commandAsync });
      write.open(); const saved = await doc; const result = await round;
      assert.ok(['refused', 'finished'].includes(result.outcome));
      assert.equal(f.run('show', `${from}:document`), 'before switch');
      assert.equal(f.run('rev-parse', from), saved.commit);
      if (result.outcome === 'finished') assert.notEqual(f.run('rev-parse', to), saved.commit);
    }
    {
      const { f, m, lead } = setup(), fetch = gate();
      documents.document = async () => { throw Error('document must not run'); };
      const round = startRound(m, f.input, { command, commandAsync: async (...args) => {
        if (args[1].includes('fetch')) { fetch.entered(); await fetch.wait; }
        return commandAsync(...args);
      }, fault: step => { if (step === 'switched:primary') throw Error('round interrupted'); } });
      const stopped = assert.rejects(round, /round interrupted/);
      await fetch.reached;
      const doc = m.git(lead, { operation: 'commit-document' });
      const refused = assert.rejects(doc, { status: 409, message: 'a new round is starting' });
      fetch.open(); await stopped; await refused;
      assert.equal(f.run('branch', '--show-current'), to);
      assert.notEqual(command('git', ['-C', f.repo, 'cat-file', '-e', `${to}:document`]).status, 0);
    }
    {
      // Force a journal to appear in the gap after admission to exercise the second check.
      const { f, m, lead } = setup(), gap = gate();
      const gitOperation = m.gitOperation.bind(m);
      m.gitOperation = async (...args) => { gap.entered(); await gap.wait; return gitOperation(...args); };
      documents.document = async () => { throw Error('document must not run'); };
      const doc = m.git(lead, { operation: 'commit-document' });
      const refused = assert.rejects(doc, { status: 409, message: 'a new round is starting' });
      await gap.reached;
      await m.withThreadLock(id, () => {
        const dir = path.join(m.stateDir, 'thread-rounds'); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ state: 'working' }));
        f.run('checkout', '-b', to, f.base);
      });
      gap.open(); await refused;
      assert.equal(f.run('branch', '--show-current'), to);
      assert.notEqual(command('git', ['-C', f.repo, 'cat-file', '-e', `${to}:document`]).status, 0);
    }
  } finally { documents.document = original; }
});

test('a round refused for a running git operation starts once it ends', async () => {
  const f = fixture(); let busy = true; f.service.gitBusy = () => busy;
  assert.deepEqual(await f.start(), { outcome: 'refused', reason: 'a git operation is still running' });
  assert.equal(f.run('branch', '--show-current'), from);
  busy = false;
  assert.equal((await f.start()).outcome, 'finished');
  assert.equal(f.run('branch', '--show-current'), to);
});

test('an older lead with no recorded project uses the requested one, whatever the service option names', async () => {
  for (const left of [false, true]) {
    const f = fixture(); delete f.service.sessions.lead.native_project;
    f.service.options.nativePilotProject = path.join(f.root, 'another-project');
    const file = left ? assignment(f, {}) : null;
    assert.equal((await f.start()).outcome, 'finished');
    if (left) {
      assert.equal(fs.existsSync(file), false);
      assert.equal(JSON.parse(fs.readFileSync(file.replace('.json', '.round-1.json'), 'utf8')).slug, 'old-plan');
    }
  }
});

test('a lead that recorded another project, or a checkout of another repository, is refused unchanged', async () => {
  const f = fixture(), other = fixture(); const head = f.run('rev-parse', 'HEAD');
  f.service.sessions.lead.native_project = other.repo;
  assert.match((await f.start()).reason, /another project/);
  f.service.sessions.lead.native_project = f.repo; f.input.project = other.repo;
  assert.deepEqual(await f.start(), { outcome: 'refused', reason: 'the checkout belongs to another project' });
  assert.equal(f.run('branch', '--show-current'), from); assert.equal(f.run('rev-parse', 'HEAD'), head);
  assert.equal(pending(f.service, id), false);
});

test('a native lead limited to one fixed plan is refused, a thread-wide one is not', async () => {
  const f = fixture(); Object.assign(f.service.sessions.lead, { transport: 'native', native_plan: 'fixed' });
  f.service.options.nativePilotDocuments = 'fixed';
  assert.deepEqual(await f.start(), { outcome: 'refused', reason: "the lead's documents are limited to one fixed plan" });
  assert.equal(f.run('branch', '--show-current'), from);
  f.service.options.nativePilotDocuments = '@thread';
  assert.equal((await f.start()).outcome, 'finished');
});

test('a staged version that differs from the file is saved on its own first', async () => {
  const f = fixture(), write = text => fs.writeFileSync(path.join(f.repo, 'file'), text);
  const both = () => { write('staged version'); f.run('add', 'file'); write('version on disk'); };
  const kept = member => {
    assert.equal(f.run('show', `${member.saved}^:file`), 'staged version');
    assert.equal(f.run('show', `${member.saved}:file`), 'version on disk');
    assert.deepEqual(f.run('log', '--reverse', '--format=%s', `${f.head}..${from}`).split('\n'), ['Saved before round 2 (staged)', 'Saved before round 2']);
    assert.equal(member.left_over.length, 2); assert.equal(member.left_over[1], member.saved);
  };
  both();
  // A failed save leaves the staged version staged.
  const failed = (bin, args, opts) => args.includes('commit') ? { ok: false, stdout: '', stderr: 'failed', status: 1 } : command(bin, args, opts);
  assert.equal((await f.start({ command: failed })).outcome, 'refused');
  assert.equal(f.run('show', ':file'), 'staged version'); assert.equal(fs.readFileSync(path.join(f.repo, 'file'), 'utf8'), 'version on disk');
  // A stop between the two commits carries on with the second.
  await assert.rejects(f.start({ fault: step => { if (step === 'staged:primary') throw Error('crash'); } }), /crash/);
  const result = await f.start();
  assert.equal(result.outcome, 'finished'); kept(result.receipt.members[0]);
  assert.equal(f.run('rev-parse', 'HEAD'), f.base);
});

test('a second save that fails keeps both versions, and the retry reports both commits', async () => {
  const f = fixture(); f.input.heads.primary = 'a'.repeat(40);
  fs.writeFileSync(path.join(f.repo, 'file'), 'staged version'); f.run('add', 'file'); fs.writeFileSync(path.join(f.repo, 'file'), 'version on disk');
  const failed = (bin, args, opts) => args.includes('commit') && args.at(-1) === 'Saved before round 2' ? { ok: false, stdout: '', stderr: 'failed', status: 1 } : command(bin, args, opts);
  assert.equal((await f.start({ command: failed })).outcome, 'refused');
  assert.equal(f.run('show', 'HEAD:file'), 'staged version');
  const result = await f.start(), [member] = result.receipt.members;
  assert.equal(result.outcome, 'finished'); assert.equal(member.unknown_head, true);
  assert.equal(member.left_over.length, 2);
  assert.deepEqual(member.left_over.map(sha => f.run('show', `${sha}:file`)), ['staged version', 'version on disk']);
});

test('a staged deletion is saved before the file recreated in its place', async () => {
  const f = fixture();
  f.run('rm', 'file'); fs.writeFileSync(path.join(f.repo, 'file'), 'recreated');
  const [member] = (await f.start()).receipt.members;
  assert.equal(command('git', ['-C', f.repo, 'cat-file', '-e', `${member.saved}^:file`]).status, 128, 'the deletion has its own commit');
  assert.equal(f.run('show', `${member.saved}:file`), 'recreated');
});

test('edits made after a refused or stopped try stay on the old branch', async () => {
  for (const stop of ['refused', 'saved:primary', 'switching:primary', 'checkout:primary']) {
    const f = fixture(); fs.writeFileSync(path.join(f.repo, 'file'), 'first edit');
    if (stop === 'refused') {
      const failing = (bin, args, opts) => args.includes('checkout') && args.includes('-b') ? { ok: false, stdout: '', stderr: 'failed', status: 1 } : command(bin, args, opts);
      assert.equal((await f.start({ command: failing })).outcome, 'refused');
    } else await assert.rejects(f.start({ fault: step => { if (step === stop) throw Error('stopped'); } }), /stopped/);
    fs.writeFileSync(path.join(f.repo, 'file'), 'second edit');
    const result = await f.start(), [member] = result.receipt.members;
    assert.equal(result.outcome, 'finished', stop);
    assert.equal(f.run('status', '--porcelain'), '', stop); assert.equal(f.run('rev-parse', 'HEAD'), f.base);
    assert.deepEqual(member.left_over.map(sha => f.run('show', `${sha}:file`)), ['first edit', 'second edit'], stop);
    assert.equal(member.tip, f.run('rev-parse', from));
  }
});

test('a round with no named base starts from the default the remote has now', async () => {
  const { MachineService } = require('../service');
  const f = fixture();
  f.run('checkout', '-b', 'dev', 'main'); f.run('commit', '--allow-empty', '-m', 'on dev'); f.run('push', 'origin', 'dev');
  const dev = f.run('rev-parse', 'HEAD'); f.run('checkout', from);
  assert.equal(command('git', ['-C', f.origin, 'symbolic-ref', 'HEAD', 'refs/heads/dev']).status, 0);
  assert.equal(f.run('symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  f.service.startDefault = MachineService.prototype.startDefault;
  f.service.defaultBranch = MachineService.prototype.defaultBranch;
  const result = await f.start();
  assert.equal(result.outcome, 'finished', JSON.stringify(result));
  assert.equal(f.run('rev-parse', 'HEAD'), dev);
});

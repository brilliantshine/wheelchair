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
    liveTmux: () => new Set(), isAgentLive: () => true, pushesDrained: async () => ({ clear: true }),
    defaultBranch: async () => 'main', persistSessions: async () => {} };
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
  assert.equal(pending(f.service, id), false); assert.deepEqual(await f.start(), result);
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

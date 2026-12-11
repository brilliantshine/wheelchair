'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const { createComparisonJournal } = require('../lib/comparison-custody');

function git(dir, ...args) { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
function repository(root, alias, workspace) {
  const repo = path.join(root, alias), wt = path.join(workspace, alias);
  fs.mkdirSync(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(repo, 'base'), 'base'); git(repo, 'add', 'base'); git(repo, 'commit', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'worker', wt); return { path: repo, worktree: wt, branch: 'worker' };
}
function makeMachine(root, sessions) {
  const service = new MachineService({ stateDir: path.join(root, 'state') });
  service.sessions = sessions; service.liveTmux = () => new Set();
  service.persistSessions = async () => fs.writeFileSync(path.join(root, 'sessions.json'), JSON.stringify(service.sessions));
  return service;
}
function journal(root, machine) {
  return createComparisonJournal({ journalPath: path.join(root, 'journal.json'), uploadsDir: path.join(root, 'uploads'), cleanup: machine.comparisonCleanup() });
}
test('deferred cleanup recovers a real Git removal before bookkeeping and rechecks every member', async () => {
  const root = makeTempSync('comparison-cleanup-'), workspace = path.join(root, 'worker'); fs.mkdirSync(workspace);
  const a = repository(root, 'a', workspace), b = repository(root, 'b', workspace);
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const caller = { name: 'wc-sub', role: 'sub-lead', session_instance: 'starter-instance', thread_id: 'thread', worktree: root, repos: { a: { worktree: a.path }, b: { worktree: b.path } }, comparison_build: build, status: 'ready' };
  const worker = { name: 'wc-worker', role: 'worker', session_instance: 'worker-instance', thread_id: 'thread', attempt_id: 'attempt', started_by: caller.name, started_by_instance: caller.session_instance, worktree: workspace, repos: { a, b }, created_worktree: true, status: 'stopped', comparison_build: build, comparison_report: { task: 'T1', acceptance_id: 'acceptance' } };
  const scope = { thread_id: 'thread', local_run_id: 'run', reporter: worker.name, reporter_instance: worker.session_instance, started_by: caller.name, started_by_instance: caller.session_instance, attempt: 'attempt', build, task: 'T1', acceptance_id: 'acceptance', revision: { a: git(a.path, 'rev-parse', 'HEAD'), b: git(b.path, 'rev-parse', 'HEAD') }, report_path: 'report.md', report_alias: 'a' };
  let machine = makeMachine(root, { [caller.name]: caller, [worker.name]: worker });
  await machine.persistSessions(); let custody = journal(root, machine); machine.comparison = { journal: custody };
  const receipt = await custody.intakeWorker({ scope, attachment: null }); await custody.bindResult({ worker_key: receipt.worker_key, hiddenResultId: receipt.delivery_id });
  const result = await machine.removeWorkerWorktree(caller, worker.name, caller.worktree);
  assert.deepEqual(result, { ok: true, status: 0, stdout: '', stderr: '', deferred: true });
  assert.equal(fs.existsSync(a.worktree), true); assert.equal(fs.existsSync(b.worktree), true);
  assert.equal((await custody.status()).cleanups.length, 1);
  await custody.abandonAttempt({ scope });
  machine.persistSessions = async () => { throw new Error('crash before session bookkeeping'); };
  const first = await custody.reconcile(); assert.equal(first.errors.length, 1);
  assert.equal(fs.existsSync(a.worktree), false); assert.equal(fs.existsSync(b.worktree), true);
  assert.equal(git(a.path, 'worktree', 'list', '--porcelain').includes(a.worktree), false);
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'sessions.json'), 'utf8'));
  machine = makeMachine(root, saved); custody = journal(root, machine); machine.comparison = { journal: custody };
  machine.sessions[worker.name].session_instance = 'replacement';
  assert.equal((await custody.reconcile()).errors.length, 1); assert.equal(fs.existsSync(b.worktree), true);
  machine.sessions[worker.name].session_instance = worker.session_instance;
  machine.liveTmux = () => new Set([worker.name]);
  assert.equal((await custody.reconcile()).errors.length, 1); assert.equal(fs.existsSync(b.worktree), true);
  machine.liveTmux = () => new Set();
  machine.sessions[worker.name].status = 'ready';
  assert.equal((await custody.reconcile()).errors.length, 1); assert.equal(fs.existsSync(b.worktree), true);
  machine.sessions[worker.name].status = 'stopped';
  fs.renameSync(b.worktree, `${b.worktree}-moved`);
  assert.equal((await custody.reconcile()).errors.length, 1);
  fs.renameSync(`${b.worktree}-moved`, b.worktree);
  fs.writeFileSync(path.join(b.worktree, 'change'), 'unmerged'); git(b.worktree, 'add', 'change'); git(b.worktree, 'commit', '-m', 'unmerged');
  assert.equal((await custody.reconcile()).errors.length, 1); assert.equal(fs.existsSync(b.worktree), true);
  git(b.path, 'merge', '--ff-only', 'worker');
  assert.deepEqual((await custody.reconcile()).errors, []);
  assert.equal(fs.existsSync(b.worktree), false); assert.equal(fs.existsSync(workspace), false);
  assert.equal(machine.sessions[worker.name].worktree_removed, true);
  assert.equal((await custody.status()).cleanups[0].done, true);
  assert.deepEqual((await custody.reconcile()).errors, []);
});

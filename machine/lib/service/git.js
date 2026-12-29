'use strict';
const { command, commandAsync, gitIdentityArgs } = require('./run-command');
const fs = require('node:fs');
const { die } = require('./values');
const path = require('node:path');
const { prBaseArgs } = require('./repositories');
const { buildProgress } = require('../build-progress');

class GitMethods {
  gitPath(worktree, name) {
    const result = command('git', ['-C', worktree, 'rev-parse', '--git-path', name]);
    return result.ok ? result.stdout.trim() : null;
  }
  mergeInProgress(worktree) {
    const marker = this.gitPath(worktree, 'MERGE_HEAD');
    return Boolean(marker && fs.existsSync(marker));
  }
  rebaseInProgress(worktree) {
    return ['rebase-merge', 'rebase-apply'].some(name => {
      const marker = this.gitPath(worktree, name);
      return marker && fs.existsSync(marker);
    });
  }
  // Any admitted git write or document commit of this thread that has not returned yet.
  gitBusy(threadId) { return this.threadGitOperations.has(threadId); }
  async git(session, input) {
    await this.withThreadLock(session.thread_id, () => {
      if (!['read-document', 'read-worker-report', 'authorize-coordinator-shell'].includes(input.operation) && require('../thread-round').pending(this, session.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
      if (['push', 'pr'].includes(input.operation) && require('../base-switch').pending(this, session.thread_id)) throw Object.assign(new Error('a base switch is pending'), { status: 409 });
      this.threadGitOperations.set(session.thread_id, (this.threadGitOperations.get(session.thread_id) || 0) + 1);
    });
    try { return await this.gitOperation(session, input); }
    finally {
      const count = this.threadGitOperations.get(session.thread_id) - 1;
      if (count) this.threadGitOperations.set(session.thread_id, count);
      else this.threadGitOperations.delete(session.thread_id);
    }
  }
  async gitOperation(session, input) {
    const operation = input.operation; const args = Array.isArray(input.args) ? input.args.map(String) : [];
    if (operation === 'authorize-coordinator-shell') return require('../native/shell').authorize(this, session);
    if (session.role === 'researcher') throw Object.assign(new Error('researchers cannot run git write operations'), { status: 403 });
    if (operation === 'worker-edit') return this.withThreadLock(session.thread_id, () =>
      require('../native/edit').edit(this, session, input, commandAsync, gitIdentityArgs));
    if (operation === 'commit-document' || operation === 'read-document')
      return this.withThreadLock(session.thread_id, () => {
        if (operation === 'commit-document' && require('../thread-round').pending(this, session.thread_id))
          throw Object.assign(new Error('a new round is starting'), { status: 409 });
        return require('../native/documents').document(this, session, input, commandAsync, gitIdentityArgs);
      });
    if (['read-worker-report', 'merge-worker', 'cleanup-worker'].includes(operation))
      return this.withThreadLock(session.thread_id, () => require('../native/integration').integrate(
        this, session, input, commandAsync, gitIdentityArgs));
    const allowed = new Set(['fetch', 'commit', 'merge', 'cherry-pick', 'revert', 'push', 'pr', 'worktree-remove']);
    if (!allowed.has(operation)) die('unsupported git operation');
    if (operation === 'commit' && (!Array.isArray(input.paths) || input.paths.length === 0)) throw Object.assign(new Error('commit requires explicit paths'), { status: 400 });
    if (operation === 'commit' && !String(input.message || '').trim()) throw Object.assign(new Error('commit requires a message'), { status: 400 });
    if (!session.repos && input.repo !== undefined) die('--repo is only used in multi-repo threads');
    if (session.repos && operation !== 'worktree-remove' && !input.repo) die('multi-repo thread requires --repo <alias>');
    if (session.repos && operation === 'worktree-remove' && input.repo !== undefined) die('worktree-remove takes no --repo');
    if (session.repos && operation !== 'worktree-remove' && !Object.hasOwn(session.repos, input.repo)) die('unknown repository alias');
    const cwd = path.resolve(session.repos && operation !== 'worktree-remove' ? session.repos[input.repo].worktree : session.worktree);
    if (operation === 'worktree-remove') return this.removeWorkerWorktree(session, args[0], cwd);
    if (operation === 'commit' && input.paths.some(item => {
      const candidate = path.resolve(cwd, String(item));
      return candidate !== cwd && !candidate.startsWith(`${cwd}${path.sep}`);
    })) throw Object.assign(new Error('path is outside the calling session worktree'), { status: 403 });
    const run = (program, argv, env) => command(program, argv, { cwd, ...(env ? { env: { ...process.env, ...env } } : {}) });
    let result;
    // The member a base switch's journal keys its state by.
    const member = session.repos ? input.repo : 'primary';
    // How git runs this operation while files are protected: the settings that change it are off.
    const protection = what => require('../base-switch').bringOptions(this, session.thread_id, member, cwd, commandAsync, what);
    let note = '';
    if (operation === 'commit') {
      result = await require('../base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
    }
    if (operation === 'commit' && result.ok) {
      const merging = run('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).ok;
      const options = await protection('commit');
      result = run('git', [...options.prefix, ...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging || result.whole ? [] : ['--', ...input.paths])], options.env);
    }
    const base = session.repos ? session.repos[input.repo]?.default_branch : session.default_branch;
    const failedBase = async (output) => {
      const common = await commandAsync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
      if (!common.ok) die(common.stderr.trim() || 'repository cannot be determined');
      const problem = await this.inRepoQueue(path.dirname(common.stdout.trim()), () => this.baseProblem(cwd, base, session.repos ? input.repo : undefined));
      return problem && { ok: false, status: 1, stdout: output?.stdout || '', stderr: `${output?.stderr || ''}${problem.message}\n` };
    };
    if (operation === 'fetch') {
      result = run('git', ['fetch', ...args]);
      if (!args.length && base && result.ok) result = await failedBase(result) || result;
    }
    // Bringing in a file ignored before the thread moved is refused before anything happens, and git runs
    // with what was checked.
    const brought = ['merge', 'cherry-pick', 'revert'].includes(operation)
      ? await require('../base-switch').bringing(this, session.thread_id, member, cwd, operation, args, commandAsync) : null;
    if (brought?.refusal) result = { ok: false, status: 1, stdout: '', stderr: `${brought.refusal}.\n` };
    else if (operation === 'merge') result = await this.win.withMergeCheck(session, cwd, args, () => run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'merge', ...brought.args], brought.env));
    else if (operation === 'cherry-pick') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'cherry-pick', ...brought.args], brought.env);
    else if (operation === 'revert') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'revert', ...brought.args], brought.env);
    if (operation === 'push' || operation === 'pr') {
      // A pull request can publish the branch too, so it gets the push's check, on HEAD.
      const { refusal, args: sent } = await require('../base-switch').pushRefusal(this, session.thread_id, member, cwd, operation === 'push' ? args : null, commandAsync);
      if (refusal) result = { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` };
      else if (operation === 'push') {
        const options = await protection('push');
        result = run('git', [...options.prefix, 'push', ...sent], options.env);
      }
      else {
        const argv = base ? prBaseArgs(args, base) : args;
        result = (base && await failedBase()) || run('gh', ['pr', 'create', ...argv]);
      }
    }
    if (result.ok && operation === 'commit' && session.role === 'sub-lead'
        && cwd === path.resolve(session.primary_worktree || session.worktree)) {
      await this.publishCommittedProgress(session, cwd, input.paths, result);
    }
    if (note) result[result.ok ? 'stdout' : 'stderr'] += note;
    return { ok: result.ok, status: result.status, stdout: result.stdout, stderr: result.stderr };
  }
  async publishCommittedProgress(session, cwd, files, result) {
    const paths = files.map(item => path.relative(cwd, path.resolve(cwd, String(item))).split(path.sep).join('/'));
    const plans = [...new Set(paths.filter(file => /^docs\/plans\/[^/]+\/PLAN\.md$/.test(file)))];
    if (plans.length === 1) {
      const plan = await commandAsync('git', ['show', `HEAD:${plans[0]}`], { cwd });
      const progress = plan.ok && buildProgress(plan.stdout);
      if (progress === null) result.stderr += '\nBuild progress needs a valid Implementation Tasks table in PLAN.md.\n';
      if (progress) {
        try {
          await this.spool('cards', { kind: 'progress', stage: 'build', ...progress, machines: [],
            choice_waiting: false, session: session.name, thread_id: session.thread_id });
          this.drainSpool('cards').catch(error => this.log(error));
        } catch (error) {
          // The commit already succeeded. Surface a delivery failure without inviting a retry of the commit.
          result.stderr += `\nCould not queue build progress: ${error.message}\n`;
        }
      }
    }
  }
}
module.exports = { GitMethods };

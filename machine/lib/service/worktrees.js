'use strict';
const fs = require('node:fs');
const path = require('node:path');
const projectLead = require('../project-lead');
const { commandAsync } = require('./run-command');
const { die, threadName, safeName } = require('./values');
const fsp = require('node:fs/promises');
const planning = require('../planning');
const { linkInstalledPackages, sentBase } = require('./repositories');
const { idOnly, identity, matches } = require('../thread-branch');
const multiRepo = require('../multi-repo');
const branches = require('../branches');

class WorktreesMethods {
  checkoutKey(directory) {
    try { return fs.realpathSync(directory); } catch { return path.resolve(directory); }
  }
  // A replacement worker reuses a dead worker's worktree. It must be alone there: the hub's record
  // of who is dead can be wrong or missing (a queued start, a lost response), so this service, which
  // sees every session, has the final say. Each transport must prove the prior worker exited.
  refuseSharedWorktree(worktree, sessionName) {
    // A failed terminal kill may also record the session as stopped.
    const others = Object.values(this.sessions).filter(other => other.role === 'worker' && other.name !== sessionName
      && other.transport !== 'native' && other.worktree && this.checkoutKey(other.worktree) === worktree);
    const conflict = (this.startingWorktrees.has(worktree) && 'another start') || this.nativeOwners?.workerConflict(worktree) || (() => {
      if (!others.length) return null;
      const live = this.liveTmux();
      if (!live) return 'tmux could not be checked';
      return others.find(other => live.has(other.name))?.name || null;
    })();
    if (conflict) throw Object.assign(new Error(`worker worktree is in use (${conflict}): ${worktree}`), { status: 409 });
    this.startingWorktrees.add(worktree); // released by start() once this session is recorded or failed
  }
  projectLead() { return projectLead({ stateDir: this.stateDir, commandAsync, inRepoQueue: this.inRepoQueue.bind(this) }); }
  async createPlanningWorktree(input, name) {
    if (!await this.removePlanningCheckout(name)) die('an earlier planning checkout could not be removed');
    const thread = threadName(input.thread_id);
    const repo = input.multi_repo ? null : path.resolve(input.project_dir);
    const root = input.multi_repo
      ? path.join(this.stateDir, 'workspaces', `${thread}-${name}`)
      : path.join(this.stateDir, 'worktrees', safeName(input.project || path.basename(repo), 'project'), name);
    if (await fsp.lstat(root).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })) die(`the planning checkout folder ${root} is already in use`);
    const members = input.multi_repo
      ? input.multi_repo.repos.map(member => ({ repo: path.resolve(member.path), worktree: path.join(root, member.alias) }))
      : [{ repo, worktree: root }];
    await planning.writeRecord(this.stateDir, { name, thread_id: thread, attempt_id: input.attempt_id, root, members });
    if (input.multi_repo) return { ...await this.createMultiWorktree(input, name), branch: null };
    return this.inRepoQueue(repo, async () => {
      const added = await commandAsync('git', ['-C', repo, 'worktree', 'add', '--detach', root, input.input_commit]);
      if (!added.ok) die(added.stderr.trim() || 'git worktree add failed');
      await linkInstalledPackages(repo, root);
      const repositoryDefault = await this.defaultBranch(repo);
      return { worktree: root, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: null };
    });
  }
  async removePlanningCheckout(name) {
    if (this.nativeOwners?.reserved(name)) {
      const owner = this.nativeOwners.owners.get(name);
      if (!owner?.planningAttempt || (await this.nativeOwners.inspect(owner.launch)).process !== 'stopped') return false;
    }
    return planning.removeCheckout(this.stateDir, name, { run: commandAsync, inRepoQueue: this.inRepoQueue.bind(this), retire: async (record, destroy) => {
      const session = this.sessions[name] || { name, thread_id: record.thread_id, worktree: record.root, repos: record.members.length > 1 ? {} : undefined };
      return this.win.retire(session, { kind: 'planning', destroy });
    } });
  }
  async sweepPlanningCheckouts() {
    for (const record of await planning.listRecords(this.stateDir)) {
      const session = this.sessions[record.name];
      if (session ? session.status !== 'stopped' : !this.isRetiredStart(record.name, record.thread_id, record.attempt_id)) continue;
      await this.removePlanningCheckout(record.name).catch(error => this.log(error));
    }
  }
  async createWorktree(input, sessionName, existingOnly = false, nativeRestart = false) {
    if (planning.isPlanning(input)) return this.createPlanningWorktree(input, sessionName);
    if (input.project_lead_helper === true) {
      const id = threadName(input.thread_id);
      const borrowed = input.multi_repo
        ? await this.projectLead().runMulti(input.multi_repo, id, false)
        : await this.projectLead().run(input.project_dir, id, false);
      return { worktree: borrowed.worktree, branch: null, defaultBranch: null, created_worktree: false };
    }
    if (input.multi_repo && input.project_lead !== true) return this.createMultiWorktree(input, sessionName, existingOnly, nativeRestart);
    if (input.project_lead === true) return input.multi_repo ? this.projectLead().runMulti(input.multi_repo, threadName(input.thread_id), true) : this.projectLead().run(input.project_dir, threadName(input.thread_id), true);
    if (input.assistant === true) {
      const worktree = path.join(this.stateDir, 'assistant');
      if (Object.hasOwn(input, 'worktree') && (typeof input.worktree !== 'string' || path.resolve(input.worktree) !== worktree)) die('invalid start body');
      await fsp.mkdir(worktree, { recursive: true });
      return { worktree, defaultBranch: null, branch: null };
    }
    if (input.worktree) {
      const worktree = path.resolve(input.worktree);
      if (input.role === 'worker' && input.branch) {
        let stat;
        try { stat = await fsp.stat(worktree); } catch { die(`worker worktree does not exist: ${worktree}`); }
        if (!stat.isDirectory()) die(`worker worktree is not a directory: ${worktree}`);
        const current = await commandAsync('git', ['-C', worktree, 'rev-parse', '--abbrev-ref', 'HEAD']);
        if (!current.ok || current.stdout.trim() !== input.branch) die(`worker worktree is not on branch ${input.branch}`);
      }
      const origin = await commandAsync('git', ['-C', worktree, 'remote', 'get-url', 'origin']);
      const repositoryDefault = origin.ok ? await this.defaultBranch(worktree) : null;
      return { worktree, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: input.branch || null };
    }
    const repo = input.project_dir || input.projectDir || input.repo;
    if (!repo) die('worktree or project_dir required');
    const project = safeName(input.project || path.basename(repo), 'project');
    const thread = safeName(input.thread_id || input.threadId, 'thread id');
    let branch = input.branch || idOnly(thread);
    if (input.role === 'worker') {
      // Starts overlap while git runs, so the count alone can land on a branch already in use
      // (an earlier start failed, a later one took the next number). Skip any branch a recorded
      // worker holds or a start in progress has named.
      const workers = Object.values(this.sessions).filter(s => s.thread_id === thread && s.role === 'worker');
      const taken = new Set([...workers.map(s => s.branch), ...this.startingBranches]);
      let n = workers.length + 1;
      while (taken.has(`wc-${thread}-w${n}`)) n += 1;
      branch = `wc-${thread}-w${n}`;
    }
    safeName(branch, 'branch');
    if (input.role === 'worker') this.startingBranches.add(branch); // released by startNamed
    // A verifier checks out the thread's branch detached, so it needs a directory of its own
    // rather than the branch's, which the lead's worktree already holds.
    const destination = input.role === 'verifier'
      ? path.join(this.stateDir, 'worktrees', project, safeName(sessionName, 'session name'))
      : path.join(this.stateDir, 'worktrees', project, identity(branch, thread));
    // Two fetches into one repo at once can fail on ref locks, so starts in the same repo take
    // turns here; starts in other repos, and every other request, carry on meanwhile.
    const queued = this.inRepoQueue(path.resolve(repo), async () => {
      if (input.from_remote_branch !== undefined) {
        const sha = input.from_remote_branch?.sha;
        if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || !matches(branch, thread)) die('invalid remote branch checkout');
        const remote = await this.fetchHandoffBranch(repo, branch);
        const ancestor = async (a, b) => (await commandAsync('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b])).ok;
        if (!remote.remote_has_branch || !await ancestor(sha, remote.remote_tip)) die('requested commit is not on the remote branch');
        const run = async (...args) => {
          const result = await commandAsync('git', ['-C', repo, ...args]);
          if (!result.ok) die(result.stderr.trim() || 'git command failed');
          return result.stdout.trim();
        };
        const exists = await fsp.lstat(destination).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
        let createdBranch = false;
        if (exists) {
          const symbolic = await commandAsync('git', ['-C', destination, 'symbolic-ref', '--quiet', '--short', 'HEAD']);
          const current = await commandAsync('git', ['-C', destination, 'rev-parse', '--verify', 'HEAD']);
          const top = await commandAsync('git', ['-C', destination, 'rev-parse', '--show-toplevel']);
          const worktrees = await run('worktree', 'list', '--porcelain');
          const registered = worktrees.split('\n').includes(`worktree ${path.resolve(destination)}`);
          if (!registered || !symbolic.ok || symbolic.stdout.trim() !== branch || !current.ok || !top.ok || path.resolve(top.stdout.trim()) !== path.resolve(destination) || !await ancestor(current.stdout.trim(), sha)) die(`the checkout folder for ${branch} is in an unexpected state`);
          await run('-C', destination, 'merge', '--ff-only', sha);
        } else {
          const local = await commandAsync('git', ['-C', repo, 'rev-parse', '--verify', `refs/heads/${branch}`]);
          if (!local.ok) { await run('worktree', 'add', '-b', branch, destination, sha); createdBranch = true; }
          else if (await ancestor(local.stdout.trim(), sha)) {
            await run('worktree', 'add', destination, branch);
            await run('-C', destination, 'merge', '--ff-only', sha);
          } else die(`a local branch ${branch} already exists and differs`);
        }
        await run('-C', destination, 'config', `branch.${branch}.remote`, 'origin');
        await run('-C', destination, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`);
        await linkInstalledPackages(repo, destination);
        const repositoryDefault = await this.checkoutDefault(input.role, repo);
        return { worktree: destination, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch, created_branch: createdBranch };
      }
      const sent = sentBase(input);
      const pinned = input.role === 'verifier' && input.comparison_report?.revision;
      if (sent && !input.base && !(input.role === 'verifier' && (pinned || input.verify_ref))) await this.requireBase(repo, sent);
      const fetch = await commandAsync('git', ['-C', repo, 'fetch', 'origin']);
      if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
      const repositoryDefault = await this.checkoutDefault(input.role, repo);
      const defaultBranch = sent || repositoryDefault;
      const exists = input.role === 'lead' && await fsp.lstat(destination).then(() => true, error => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
      if (exists) {
        const refuse = message => { throw Object.assign(new Error(message), { status: 409 }); };
        if (!matches(branch, thread)) refuse('The existing lead checkout does not belong to this thread.');
        const [listed, top, symbolic] = await Promise.all([
          commandAsync('git', ['-C', repo, 'worktree', 'list', '--porcelain', '-z']),
          commandAsync('git', ['-C', destination, 'rev-parse', '--show-toplevel']),
          commandAsync('git', ['-C', destination, 'symbolic-ref', '--quiet', '--short', 'HEAD']),
        ]);
        if (!listed.ok || !listed.stdout.split('\0').includes(`worktree ${path.resolve(destination)}`)
            || !top.ok || path.resolve(top.stdout.trim()) !== path.resolve(destination)
            || !symbolic.ok || symbolic.stdout.trim() !== branch) {
          refuse('The existing lead checkout is unavailable or on a different branch.');
        }
        const checkout = this.checkoutKey(destination);
        const others = Object.values(this.sessions).filter(session => session.name !== sessionName && session.worktree
          && this.checkoutKey(session.worktree) === checkout);
        if (others.some(session => session.thread_id !== input.thread_id)) {
          refuse('The lead checkout belongs to another thread.');
        }
        const owners = others.filter(session => session.created_worktree);
        if (owners.length > 1 || owners.some(session => session.role !== 'lead')) {
          refuse('The lead checkout has conflicting ownership records.');
        }
        const terminal = others.filter(session => session.transport !== 'native');
        if (terminal.length) {
          const live = this.liveTmux();
          if (!live || terminal.some(session => live.has(session.name))) refuse('The lead checkout is in use by another session.');
        }
        for (const session of others.filter(session => session.transport === 'native')) {
          if (!this.nativeOwners.matches(this.nativeOwners.owners.get(session.name), session)) {
            refuse('The lead checkout may still be in use by a native session.');
          }
        }
        const { digest } = require('../native/journal');
        if (Object.values(this.sessions).some(session => session.thread_id === input.thread_id
            && this.nativeOwners.invalid.has(digest(session.name)))) {
          refuse('A native session in this thread could not be checked.');
        }
        for (const [name, owner] of this.nativeOwners.owners) {
          if (name === sessionName || owner.thread !== input.thread_id || owner.stopped) continue;
          let status;
          try { status = await this.nativeOwners.inspect(owner.launch); } catch {}
          if (status?.process !== 'stopped' || this.nativeOwners.owners.get(name) !== owner) {
            refuse('A native session in this thread may still be running.');
          }
        }
        if ([...this.startingMeta.entries()].some(([name, meta]) => name !== sessionName && meta.thread_id === input.thread_id)) {
          refuse('Another session is starting in this thread. Try again.');
        }
        return { worktree: destination, defaultBranch, repository_default: repositoryDefault, branch, created_branch: false, reused: true };
      }
      const base = input.base || `origin/${defaultBranch}`;
      const args = input.role === 'verifier'
        ? ['-C', repo, 'worktree', 'add', '--detach', destination, pinned || input.verify_ref || base]
        // --no-track: a branch made from origin/main would otherwise track main, and a plain
        // push of the thread's branch is then refused.
        : ['-C', repo, 'worktree', 'add', '--no-track', '-b', branch, destination, base];
      const added = await commandAsync('git', args);
      if (!added.ok) die(added.stderr.trim() || 'git worktree add failed');
      await linkInstalledPackages(repo, destination);
      return { worktree: destination, defaultBranch, repository_default: repositoryDefault, branch, created_branch: input.role !== 'verifier' };
    });
    // A failed start never reaches startNamed's release, so it lets its branch name go here.
    return queued.catch((error) => { if (input.role === 'worker') this.startingBranches.delete(branch); throw error; });
  }
  async createMultiWorktree(input, name, existingOnly = false, nativeRestart = false) {
    const spec = input.multi_repo;
    const validated = await multiRepo.validate(spec, commandAsync);
    if (!multiRepo.validAlias(spec.primary) || !validated.repos.some(r => r.alias === spec.primary)) die('invalid primary repository');
    const pinned = input.role === 'verifier' && input.comparison_report?.revision;
    if (pinned && (validated.repos.length !== Object.keys(pinned).length || validated.repos.some(repo => !Object.hasOwn(pinned, repo.alias)))) die('comparison revision has wrong repository aliases');
    const thread = threadName(input.thread_id);
    let branch = input.branch || idOnly(thread);
    if (input.role === 'worker' && !input.worktree) {
      const taken = new Set([...Object.values(this.sessions).filter(s => s.thread_id === thread && s.role === 'worker').map(s => s.branch), ...this.startingBranches]);
      let n = 1; while (taken.has(`wc-${thread}-w${n}`)) n++;
      branch = `wc-${thread}-w${n}`;
      this.startingBranches.add(branch);
    }
    safeName(branch, 'branch');
    const drafting = planning.isPlanning(input);
    const detached = input.role === 'verifier' || drafting;
    const worktree = input.worktree ? path.resolve(input.worktree) : path.join(this.stateDir, 'workspaces', input.role === 'worker' ? `${thread}-${branch.match(/w[0-9]+$/)?.[0]}` : detached ? `${thread}-${name}` : thread);
    const transaction = { worktree, made: [], branches: [], branch, repos: Object.create(null) };
    // The caller owns rollback even if creation fails partway through.
    input._multiTransaction = transaction;
    if (!existingOnly) await fsp.mkdir(worktree, { recursive: true });
    for (const repo of validated.repos) {
      const target = path.join(worktree, repo.alias);
      await this.inRepoQueue(repo.path, async () => {
        const run = async (...args) => { const r = await commandAsync('git', ['-C', repo.path, ...args]); if (!r.ok) die(r.stderr.trim() || 'git command failed'); return r.stdout.trim(); };
        const exists = await fsp.stat(target).then(s => s.isDirectory(), error => { if (error.code === 'ENOENT') return false; throw error; });
        const sent = sentBase(repo);
        let repositoryDefault = exists ? await this.defaultBranch(repo.path) : null;
        if (exists) {
          const top = await run('-C', target, 'rev-parse', '--show-toplevel');
          const common = await run('-C', target, 'rev-parse', '--git-common-dir');
          if (await fsp.realpath(top) !== await fsp.realpath(target) || await fsp.realpath(path.resolve(target, common)) !== repo.common_dir) die('unexpected workspace checkout');
          if (!detached && await run('-C', target, 'branch', '--show-current') !== branch) die('unexpected workspace branch');
          if (pinned && (await run('-C', target, 'branch', '--show-current') || await run('-C', target, 'rev-parse', 'HEAD') !== pinned[repo.alias])) die('unexpected comparison verification checkout');
        } else {
          if (existingOnly || nativeRestart)
            throw Object.assign(Error(existingOnly ? 'saved native checkout missing' : 'native restart checkout missing'), { status: 409 });
          const local = detached ? null : await commandAsync('git', ['-C', repo.path, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
          if (sent && local && !local.ok && input.role !== 'worker' && !input.base) await this.requireBase(repo.path, sent, repo.alias);
          // A planning snapshot names commits this clone already holds, so it needs no fetch.
          const fetch = drafting ? { ok: true } : await commandAsync('git', ['-C', repo.path, 'fetch', 'origin']);
          if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
          repositoryDefault = await this.checkoutDefault(input.role, repo.path);
          if (detached) await run('worktree', 'add', '--detach', target, drafting ? input.input_members[repo.alias] : pinned?.[repo.alias] || input.verify_ref || idOnly(thread));
          else {
            if (local.ok) await run('worktree', 'add', target, branch);
            else {
              await run('worktree', 'add', '--no-track', '-b', branch, target, input.role === 'worker' ? (input.base || idOnly(thread)) : (input.base || `origin/${sent || repositoryDefault}`));
              transaction.branches.push({ path: repo.path, branch });
            }
          }
          transaction.made.push({ path: repo.path, worktree: target });
          await linkInstalledPackages(repo.path, target);
        }
        transaction.repos[repo.alias] = { path: repo.path, worktree: target, branch: detached ? null : branch, default_branch: sent || repositoryDefault, repository_default: repositoryDefault, origin_slug: repo.origin_slug };
      });
    }
    return { ...transaction, primary_worktree: transaction.repos[spec.primary].worktree, defaultBranch: transaction.repos[spec.primary].default_branch, repository_default: transaction.repos[spec.primary].repository_default };
  }
  async rollbackMulti(transaction) {
    if (!transaction) return;
    for (const member of transaction.made.reverse()) await this.inRepoQueue(member.path, async () => { await commandAsync('git', ['-C', member.path, 'worktree', 'remove', '--force', member.worktree]); });
    for (const ref of transaction.branches.reverse()) await this.inRepoQueue(ref.path, async () => { await commandAsync('git', ['-C', ref.path, 'branch', '-D', ref.branch]); });
    await fsp.rmdir(transaction.worktree).catch(() => {});
  }
  // Fetches a base by name and says why it cannot be used. Call from inside the repository's queue.
  async baseProblem(repo, base, alias) {
    const found = await branches.fetchBase(repo, base);
    if (found.ok) return null;
    return { code: found.code, message: found.code === 'base_missing' ? branches.missingMessage(base, alias) : `${alias ? `${alias}: ` : ''}${found.message}` };
  }
  async requireBase(repo, base, alias) {
    const problem = await this.baseProblem(repo, base, alias);
    if (problem) throw Object.assign(new Error(problem.message), { status: 422, code: problem.code, branch: base, ...(alias ? { alias } : {}) });
  }
  async inRepoQueue(repo, work) {
    const previous = this.repoQueues.get(repo) || Promise.resolve();
    const run = previous.then(work, work);
    const tail = run.catch(() => {});
    this.repoQueues.set(repo, tail);
    try { return await run; } finally { if (this.repoQueues.get(repo) === tail) this.repoQueues.delete(repo); }
  }
  // The one answer to "which repository default does a thread start from": GitHub's present one, from
  // the listing the picker uses. The clone's origin/HEAD is written only when the clone is made.
  async startDefault(repo) {
    try { return (await branches.list(repo)).default; } catch { return this.defaultBranch(repo); }
  }
  // Only a lead start decides a thread's base; every other start reads the clone, with no network call.
  checkoutDefault(role, repo) { return role === 'lead' ? this.startDefault(repo) : this.defaultBranch(repo); }
  async defaultBranch(repo) {
    const symbolic = await commandAsync('git', ['-C', repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    const remote = symbolic.stdout.trim();
    if (symbolic.ok && remote.startsWith('origin/') && remote.length > 'origin/'.length) return remote.slice('origin/'.length);
    const shown = await commandAsync('git', ['-C', repo, 'remote', 'show', 'origin']);
    const match = shown.stdout.match(/^\s*HEAD branch:\s*(\S+)\s*$/m);
    return match ? match[1] : 'main';
  }

  threadWorktree(input, worktree) {
    try {
      const workspace = path.join(this.stateDir, 'workspaces', safeName(input.thread_id, 'thread id'));
      if (input.multi_repo && [workspace, input.primary_worktree].filter(Boolean).some(p => fs.realpathSync(worktree) === fs.realpathSync(p))) return true;
      const repo = input.project_dir || input.projectDir || input.repo;
      const project = safeName(input.project || (repo && path.basename(repo)), 'project');
      const thread = safeName(input.thread_id, 'thread id');
      return fs.realpathSync(worktree) === fs.realpathSync(path.join(this.stateDir, 'worktrees', project, 'wc', thread));
    } catch { return false; }
  }
  transferWorkerWorktree(session) {
    const replaced = session.transport === 'native' ? this.replacementWorker(session) :
      Object.values(this.sessions).find(s => s !== session && s.role === 'worker' && s.thread_id === session.thread_id && s.created_worktree && s.worktree === session.worktree);
    if (replaced) { replaced.created_worktree = false; session.created_worktree = true; }
  }
}
module.exports = { WorktreesMethods };

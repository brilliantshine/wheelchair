'use strict';
const { commandAsync, gitIdentityArgs } = require('./run-command');
const { matches, idOnly } = require('../thread-branch');
const path = require('node:path');
const { normalizeGithubOrigin } = require('./repositories');
const fsp = require('node:fs/promises');
const planning = require('../planning');

const EVIDENCE_TIMEOUT = 10_000;
const shaPattern = /^[0-9a-f]{40}$/;
const digestPattern = /^[0-9a-f]{64}$/;

async function pickupMatches(git, input, tip) {
  if (input.sha !== tip && !(await git('merge-base', '--is-ancestor', input.sha, tip)).ok) return false;
  const [type, claim, parentTree] = await Promise.all([
    git('cat-file', '-t', input.sha), git('cat-file', 'commit', input.sha), git('rev-parse', `${input.parent}^{tree}`),
  ]);
  if (!type.ok || type.stdout.trim() !== 'commit' || !claim.ok || !parentTree.ok) return false;
  const boundary = claim.stdout.indexOf('\n\n');
  if (boundary === -1) return false;
  const headers = claim.stdout.slice(0, boundary).split('\n');
  if (headers[0] !== `tree ${parentTree.stdout.trim()}`) return false;
  const parents = headers.filter(line => line.startsWith('parent '));
  if (parents.length !== 1 || parents[0] !== `parent ${input.parent}`) return false;
  const message = claim.stdout.slice(boundary + 2).split('\n');
  const subject = /^handoff: picked up (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) [0-9a-f]{8}$/.exec(message[0]);
  return Boolean(subject && Number.isFinite(Date.parse(subject[1])) && new Date(subject[1]).toISOString() === subject[1]
    && message.length === 4 && message[1] === '' && message[2] === `Wheelchair-Linear-Pickup: ${input.pickup_digest}` && message[3] === '');
}

async function matchingOrigin(git, repository) {
  const urls = await Promise.all([git('remote', 'get-url', '--all', 'origin'), git('remote', 'get-url', '--push', '--all', 'origin')]);
  return urls.every(value => value.ok && normalizeGithubOrigin(value.stdout.trim()) === repository);
}

class HandoffMethods {
  // No earlier push of this thread can still land: none of this run's is open (the caller holds
  // the thread lock) and each one a previous run left in the ledger has no writer in the process table.
  async pushesDrained(threadId) {
    if (this.writers.activeCount(threadId, 'push') > 0) return { clear: false };
    const settled = await this.writers.settle(threadId, 'push', Object.values(this.sessions).filter(session => session.thread_id === threadId && session.worktree).map(session => session.worktree));
    return { clear: settled.clear };
  }
  async fetchHandoffBranch(repo, branch, options) {
    const ref = `refs/heads/${branch}`;
    const listed = await commandAsync('git', ['-C', repo, 'ls-remote', 'origin', ref], options);
    if (!listed.ok) throw new Error(listed.stderr.trim() || 'git ls-remote failed');
    const line = listed.stdout.split('\n').map(row => row.split(/\s+/)).find(parts => parts[1] === ref);
    if (!line) return { remote_has_branch: false, remote_tip: null };
    const fetched = await commandAsync('git', ['-C', repo, 'fetch', 'origin', `+${ref}:refs/remotes/origin/${branch}`], options);
    if (!fetched.ok) throw new Error(fetched.stderr.trim() || 'git fetch failed');
    const tip = await commandAsync('git', ['-C', repo, 'rev-parse', 'FETCH_HEAD'], options);
    if (!tip.ok) throw new Error(tip.stderr.trim() || 'git rev-parse failed');
    if (options && line[0] !== tip.stdout.trim()) throw new Error('The remote branch changed during verification');
    return { remote_has_branch: true, remote_tip: tip.stdout.trim() };
  }
  async exportState(input, repo, branch, git) {
    const { thread_id: id, export_id, head, repository, pre_push_remote_tip, dispatch_before } = input;
    const unknown = { result: 'unknown' };
    try {
      const drained = await this.pushesDrained(id);
      if (!drained.clear) return { ...unknown, drained: false };
      if (!await matchingOrigin(git, repository)) return unknown;
      // Any delayed request carrying this cutoff will be refused at the writer boundary.
      const expired = dispatch_before !== undefined && Date.now() >= dispatch_before;
      const { remote_tip } = await this.fetchHandoffBranch(repo, branch, { timeout: EVIDENCE_TIMEOUT });
      const proof = { export_id, branch, head, repository, pre_push_remote_tip, ...(dispatch_before !== undefined && { dispatch_before }), drained: true, remote_tip };
      if (remote_tip === head) return { ...proof, result: 'head-available' };
      if (expired && remote_tip === pre_push_remote_tip) return { ...proof, result: 'unlanded' };
      return { ...proof, ...unknown };
    } catch { return unknown; }
  }
  async handoff(input) {
    const invalid = message => { throw Object.assign(new Error(message), { status: 422, handoff: true }); };
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('invalid request');
    const { action, thread_id: id } = input;
    if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id)) invalid('invalid thread_id');
    const fields = {
      status: ['worktree'], push: ['worktree', 'branch', 'sha'],
      'export-state': ['branch', 'head', 'export_id', 'repository'],
      inspect: ['branch', 'head'], 'claim-commit': ['parent', 'message'],
      'claim-state': ['branch', 'parent', 'sha'], 'claim-push': ['branch', 'parent', 'sha'],
      'claim-revoke': ['branch', 'parent', 'sha'], reopen: [], 'reopen-check': [],
      'fast-forward': ['worktree', 'branch', 'head'], 'set-branch': ['branch', 'sha'],
      running: [], kill: ['names'], known: ['head'],
    };
    if (!Object.hasOwn(fields, action)) invalid('invalid action');
    for (const field of fields[action]) if (input[field] === undefined || input[field] === null) invalid(`${field} required`);
    if (input.branch !== undefined && !matches(input.branch, id)) invalid('invalid branch');
    for (const field of ['sha', 'parent', 'head', 'fallback_head']) if (input[field] !== undefined && (typeof input[field] !== 'string' || !shaPattern.test(input[field]))) invalid(`invalid ${field}`);
    if (input.slug !== undefined && (typeof input.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(input.slug))) invalid('invalid slug');
    if (input.message !== undefined && (typeof input.message !== 'string' || !input.message.trim())) invalid('invalid message');
    if (input.pr_url !== undefined && (typeof input.pr_url !== 'string' || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/[0-9]+$/.test(input.pr_url))) invalid('invalid pr_url');
    if (action === 'kill' && (!Array.isArray(input.names) || input.names.some(name => typeof name !== 'string' || !name.startsWith(`wc-${id}-`)))) invalid('invalid names');
    const exportId = input.export_id;
    if (exportId !== undefined) {
      // A versioned export push names its attempt and the remote tip seen just before it.
      if (!['push', 'export-state'].includes(action) || typeof exportId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(exportId)) invalid('invalid export_id');
      if (input.pre_push_remote_tip !== null && (typeof input.pre_push_remote_tip !== 'string' || !shaPattern.test(input.pre_push_remote_tip))) invalid('invalid pre_push_remote_tip');
    } else if (input.pre_push_remote_tip !== undefined) invalid('invalid pre_push_remote_tip');
    if (input.dispatch_before !== undefined && (!exportId || !Number.isSafeInteger(input.dispatch_before) || input.dispatch_before <= 0)) invalid('invalid dispatch_before');
    if ((action === 'export-state' || (action === 'push' && input.dispatch_before !== undefined))
      && (typeof input.repository !== 'string' || !/^github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(input.repository))) invalid('invalid repository');
    if (input.pickup_digest !== undefined && (action !== 'claim-state' || typeof input.pickup_digest !== 'string' || !digestPattern.test(input.pickup_digest))) invalid('invalid pickup_digest');
    const reopenFields = ['archive_operation_id', 'archive_incarnation', 'next_incarnation'];
    const identity = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
    if (action === 'reopen' || action === 'reopen-check') {
      const given = reopenFields.filter(field => input[field] !== undefined);
      // The read-only preflight always names the exact fence and the incarnation it would open.
      if ((action === 'reopen-check' || given.length) && (given.length !== reopenFields.length || given.some(field => !identity(input[field])))) invalid('invalid archive reopen identity');
    } else if (['claim-commit', 'claim-push'].includes(action)) {
      // An explicit reimport or Undo claims while the old fence stands: all three fields, or none.
      if (reopenFields.some(field => input[field] !== undefined) && (reopenFields.some(field => !identity(input[field])))) invalid('invalid archive claim identity');
    } else if (['fast-forward', 'set-branch'].includes(action)) {
      // Archive-mode ref association names the exact existing fence it finishes work for.
      const given = ['archive_operation_id', 'archive_incarnation'].filter(field => input[field] !== undefined);
      if (given.length && (given.length !== 2 || given.some(field => !identity(input[field])) || input.next_incarnation !== undefined)) invalid('invalid archive identity');
    } else if (reopenFields.some(field => input[field] !== undefined)) invalid('invalid archive reopen identity');
    const gitAction = !['reopen', 'reopen-check', 'running', 'kill'].includes(action);
    // A confirmed Archive closes the handoff surface at admission: reads, stops and the exact
    // reopen stay open; the only mutation allowed is finishing ref association for the fence it
    // names. An action admitted before the fence keeps its place and still runs.
    const fence = this.archiveConfirmed.record(id);
    const readOnly = ['status', 'inspect', 'known', 'claim-state', 'export-state', 'running', 'kill', 'reopen', 'reopen-check'];
    const claiming = ['claim-commit', 'claim-push'].includes(action) && input.next_incarnation !== undefined;
    if (fence && !readOnly.includes(action)) {
      const exact = (['fast-forward', 'set-branch'].includes(action) || claiming) && input.archive_operation_id === fence.operation_id && input.archive_incarnation === fence.incarnation;
      if (!exact) return { result: 'failed', error: 'The thread is archived; this action is no longer accepted.' };
    } else if (!fence && input.archive_operation_id !== undefined && !['reopen', 'reopen-check'].includes(action)) {
      return { result: 'failed', error: 'No archive fence matches this request.' };
    }
    // Take the thread's place in line now, before any await, so an action admitted earlier
    // (a claim push, an export push) always finishes before a later one reads state.
    return this.withThreadLock(id, async () => {
      try {
        if (input.archive_operation_id !== undefined && ['fast-forward', 'set-branch', 'claim-commit', 'claim-push'].includes(action)) {
          // The fence the caller named must still be the one in force when this runs.
          const current = this.archiveConfirmed.record(id);
          if (!current || current.operation_id !== input.archive_operation_id || current.incarnation !== input.archive_incarnation) throw new Error('The archive fence this action was admitted under is no longer in force.');
          // A claim starts the reopened thread's Git work: reopen's own custody check must pass now, under this lock.
          if (input.next_incarnation !== undefined) this.archiveConfirmed.checkReopen(id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
        }
        let repo;
        if (gitAction) {
          if (typeof input.project !== 'string' || !path.isAbsolute(input.project)) invalid('invalid project');
          const checked = await this.projects(new URLSearchParams({ check: input.project }));
          if (!checked.checked.ok) invalid('invalid project');
          repo = path.resolve(input.project);
        }
        if (input.worktree !== undefined) {
          if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) invalid('invalid worktree');
          const target = path.resolve(input.worktree);
          const recorded = Object.values(this.sessions).some(s => s.thread_id === id && s.created_worktree && s.worktree && path.resolve(s.worktree) === target);
          const expected = repo && path.join(this.stateDir, 'worktrees', path.basename(repo), 'wc', id);
          if (!recorded && !(['inspect', 'known'].includes(action) && target === expected)) invalid('invalid worktree');
        }
        return await (gitAction ? this.inRepoQueue(repo, () => this.handoffAction(input, repo)) : this.handoffAction(input, repo));
      } catch (error) {
        if (error.handoff && error.status === 422) throw error;
        if (action === 'export-state') return { result: 'unknown' };
        return { result: 'failed', error: error.message };
      }
    });
  }
  async handoffAction(input, repo) {
    const git = (...args) => commandAsync('git', ['-C', repo, ...args]);
    const evidenceGit = (...args) => commandAsync('git', ['--no-replace-objects', '-C', repo, ...args], { timeout: EVIDENCE_TIMEOUT });
    const run = async (...args) => {
      const result = await git(...args);
      if (!result.ok) throw new Error((result.stderr || result.stdout).trim().split('\n').pop() || 'git command failed');
      return result.stdout.trim();
    };
    const ancestor = async (a, b) => (await git('merge-base', '--is-ancestor', a, b)).ok;
    const repository = async () => normalizeGithubOrigin(await run('remote', 'get-url', 'origin'));
    const statuses = async (ref, slug) => {
      if (!slug) return { idea_status: null, plan_status: null, map_committed: false };
      const show = async name => git('show', `${ref}:docs/plans/${slug}/${name}.md`);
      const [idea, plan, map] = await Promise.all(['IDEA', 'PLAN', 'MAP'].map(show));
      const status = result => result.ok ? (result.stdout.match(/^status:\s*([^\s#]+)/m)?.[1] || null) : null;
      return { idea_status: status(idea), plan_status: status(plan), map_committed: map.ok };
    };
    const { action, head, worktree, slug } = input;
    const branch = input.branch === undefined ? idOnly(input.thread_id) : input.branch;
    if (action === 'export-state') return this.exportState(input, repo, branch, evidenceGit);
    // Every push is written to the writer ledger before it starts and is told apart from a
    // survivor of an earlier run by the child it recorded.
    const guardedPush = async (args, where) => {
      const owned = this.writers.admit('push', input.thread_id, { paths: [where, worktree, repo] });
      try {
        await owned.ready;
        return await commandAsync('git', ['-C', where, 'push', ...args], { onSpawn: child => this.writers.track(owned, child) });
      } finally { await owned.leave(); }
    };
    const claimState = async (options) => {
      let remote;
      try { remote = await this.fetchHandoffBranch(repo, branch, options); }
      catch (error) { return { result: 'unknown', error: error.message }; }
      const tip = remote.remote_tip;
      if (!remote.remote_has_branch) return { result: 'unknown' };
      if (tip === input.sha || await ancestor(input.sha, tip)) return { result: 'landed', remote_tip: tip };
      if (tip === input.parent) return { result: 'parent', remote_tip: tip };
      let picked_up_at = null;
      if (await ancestor(input.parent, tip)) {
        const commits = await run('rev-list', '--reverse', '--ancestry-path', `${input.parent}..${tip}`);
        if (commits) picked_up_at = await run('show', '-s', '--format=%cI', commits.split('\n')[0]);
      }
      return { result: 'moved', remote_tip: tip, picked_up_at };
    };
    if (action === 'claim-commit') return { sha: await run(...gitIdentityArgs(repo), 'commit-tree', `${input.parent}^{tree}`, '-p', input.parent, '-m', input.message) };
    // Actions on a thread run in admission order under the thread lock, so by the time this
    // reads the remote every earlier claim push has finished and cannot land afterwards.
    if (action === 'claim-state') {
      // Drained means no earlier push of this thread can land any more: the lock proves this
      // run's own, and the writer ledger proves any push a previous run left behind.
      const drained = await this.pushesDrained(input.thread_id);
      const state = await claimState(input.pickup_digest && { timeout: EVIDENCE_TIMEOUT });
      const proven = input.pickup_digest && drained.clear && state.result === 'landed' && await pickupMatches(evidenceGit, input, state.remote_tip);
      return { ...state, drained: drained.clear, ...(proven && { pickup_matches: true }) };
    }
    if (action === 'claim-push') {
      let state = await claimState(); let pushed;
      if (state.result === 'parent') {
        pushed = await guardedPush([`--force-with-lease=refs/heads/${branch}:${input.parent}`, 'origin', `${input.sha}:refs/heads/${branch}`], repo);
        state = await claimState();
      }
      if (state.result === 'parent' || state.result === 'unknown') {
        const error = pushed && !pushed.ok ? (pushed.stderr || pushed.stdout).trim().split('\n').pop() : state.error;
        return { result: 'unknown', ...(error ? { error } : {}) };
      }
      return state;
    }
    if (action === 'claim-revoke') {
      let state = await claimState();
      if (state.result === 'unknown' || state.remote_tip === input.parent) return { result: 'waiting' };
      if (state.remote_tip !== input.sha) return { result: 'gone' };
      const pushed = await guardedPush([`--force-with-lease=refs/heads/${branch}:${input.sha}`, 'origin', `${input.parent}:refs/heads/${branch}`], repo);
      if (pushed.ok) return { result: 'revoked' };
      state = await claimState();
      if (state.result === 'unknown' || state.remote_tip === input.parent) return { result: 'waiting' };
      if (state.remote_tip !== input.sha) return { result: 'gone' };
      return { result: 'failed', error: (pushed.stderr || pushed.stdout).trim().split('\n').pop() || 'git push failed' };
    }
    const setUpstream = async target => {
      await run('-C', target, 'config', `branch.${branch}.remote`, 'origin');
      await run('-C', target, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`);
    };
    if (action === 'fast-forward') {
      if (await run('-C', worktree, 'status', '--porcelain')) return { result: 'failed', error: 'The worktree has uncommitted changes.' };
      const current = await git('-C', worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD');
      if (!current.ok || current.stdout.trim() !== branch) return { result: 'failed', error: `The worktree is not on ${branch}.` };
      const old = await run('-C', worktree, 'rev-parse', 'HEAD');
      if (!await ancestor(old, head)) return { result: 'failed', error: 'The worktree has diverged.' };
      await run('-C', worktree, 'merge', '--ff-only', head);
      if (await run('-C', worktree, 'rev-parse', 'HEAD') !== head) return { result: 'failed', error: 'The worktree did not reach the requested head.' };
      await setUpstream(worktree);
      return { result: 'ok' };
    }
    if (action === 'set-branch') {
      const local = await git('rev-parse', '--verify', `refs/heads/${branch}`);
      if (local.ok && !await ancestor(local.stdout.trim(), input.sha)) return { result: 'failed', error: `a local branch ${branch} already exists and differs` };
      await run('branch', '-f', branch, input.sha);
      return { result: 'ok' };
    }
    if (action === 'known') {
      const name = branch;
      const local = await git('rev-parse', '--verify', `refs/heads/${name}`);
      const listed = await run('worktree', 'list', '--porcelain', '-z');
      const checked_out = []; let current = null;
      for (const line of listed.split('\0')) {
        if (line.startsWith('worktree ')) current = line.slice(9);
        else if (current !== null && line === `branch refs/heads/${name}`) checked_out.push(current);
      }
      const dirs = await fsp.readdir(path.join(this.stateDir, 'worktrees')).catch(() => []);
      let worktreeKnown = false;
      for (const project of dirs) {
        const projectDir = path.join(this.stateDir, 'worktrees', project);
        if (await fsp.stat(path.join(projectDir, 'wc', input.thread_id)).catch(() => null)) { worktreeKnown = true; break; }
        const names = await fsp.readdir(projectDir).catch(() => []);
        if (names.some(name => name.startsWith(`wc-${input.thread_id}-`))) { worktreeKnown = true; break; }
      }
      const known = worktreeKnown || Object.values(this.sessions).some(session => session.thread_id === input.thread_id) || this.archivedThreads.has(input.thread_id) || !!this.archivingThreads?.has(input.thread_id);
      return { known, local_branch: local.ok, local_ancestor: local.ok ? await ancestor(local.stdout.trim(), head) : null, checked_out };
    }
    if (action === 'reopen-check') {
      // Read-only preflight of the exact reopen: nothing is retired, and the reopen itself checks again.
      await this.archiveConfirmed.checkReopen(input.thread_id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
      return { ok: true };
    }
    if (action === 'reopen') {
      if (input.archive_operation_id !== undefined) {
        // The exact confirmed fence retires only after sessions and cleanup have settled.
        const retired = await this.archiveConfirmed.retire(input.thread_id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
        return { ok: true, fence_retired: true, ...(retired.replay ? { replay: true } : {}) };
      }
      if (this.archiveFenced(input.thread_id)) throw new Error('a confirmed archive fence needs its exact identity to reopen');
      this.archivingThreads.delete(input.thread_id);
      this.archivedThreads.delete(input.thread_id);
      await this.persistArchiveMarkers();
      return { ok: true };
    }
    if (action === 'running' || action === 'kill') {
      const prefix = `wc-${input.thread_id}-`;
      const running = () => {
        const live = this.liveTmux();
        if (!live) throw new Error('Could not list tmux sessions.');
        return [...new Set([...this.startingNames.keys(), ...live].filter(name => name.startsWith(prefix)))];
      };
      if (action === 'kill') {
        for (const name of input.names) {
          if (this.startingNames.has(name)) this.cancelledStarts.add(name);
          if (running().includes(name)) this.tmux(['kill-session', '-t', `=${name}`]);
          if (planning.isPlanning(this.sessions[name]) && !running().includes(name)) await this.stop(name);
        }
      }
      return { names: running() };
    }
    if (action === 'status') {
      const symbolic = await git('-C', worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD');
      const current = symbolic.ok ? symbolic.stdout.trim() : null;
      const actualHead = await run('-C', worktree, 'rev-parse', 'HEAD');
      const dirty = !!(await run('-C', worktree, 'status', '--porcelain'));
      const remote = await this.fetchHandoffBranch(repo, branch);
      let pr_state = null; let pr_error;
      if (input.pr_url) {
        const gh = await commandAsync('gh', ['pr', 'view', '--json', 'state', '--', input.pr_url], { cwd: repo });
        if (gh.ok) { try { pr_state = JSON.parse(gh.stdout).state || null; } catch { pr_error = 'Invalid pull request response.'; } }
        else pr_error = gh.stderr.trim() || 'Could not check pull request.';
      }
      return { dirty, branch: current, head: actualHead, ...remote, ...await statuses(actualHead, slug), repository: await repository(), pr_state, ...(pr_error ? { pr_error } : {}) };
    }
    if (action === 'push' && input.export_id !== undefined) {
      // Versioned export push. The reply names what happened and whether every earlier push of
      // this thread is over: this handler held the thread lock, and the ledger answers for a
      // push a previous run of the machine left behind.
      const drained = await this.pushesDrained(input.thread_id);
      const reply = (result, remote_tip, extra = {}) => ({ export_id: input.export_id, drained: drained.clear, result, remote_tip, ...extra });
      // This publishes the thread's branch, so a base switch's last check applies. Handoff has one repository.
      const ignored = await require('../base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync, { branch });
      if (input.dispatch_before !== undefined) {
        const origin = await matchingOrigin((...args) => evidenceGit('-C', worktree, ...args), input.repository);
        if (!origin || Date.now() >= input.dispatch_before) return reply('unknown', null);
      }
      const pushed = ignored ? { ok: false } : await guardedPush(['origin', `${input.sha}:refs/heads/${branch}`], worktree);
      // What the child said. Only a child that ran to its own non-zero exit rejected the push;
      // a timeout, a signal or a child that never started says nothing about the remote.
      const refused = !pushed.ok && pushed.status !== null && pushed.status !== undefined && !pushed.timedOut && !pushed.signal && pushed.status !== 127;
      let remote = null;
      try { remote = await this.fetchHandoffBranch(repo, branch); } catch { remote = null; }
      // `remote` is null when the remote could not be read; otherwise a branch is either present
      // (a tip) or verified absent (null).
      const tip = remote ? (remote.remote_has_branch ? remote.remote_tip : null) : undefined;
      const baseline = input.pre_push_remote_tip;
      // Nothing was sent.
      if (ignored) return reply('rejected', tip ?? null, { error: ignored });
      const error = (pushed.stderr || pushed.stdout || '').trim().split('\n').pop() || 'git push failed';
      if (pushed.ok) {
        try { return reply('pushed', tip ?? input.sha, { head: input.sha, repository: await repository() }); }
        catch { return reply('unknown', tip ?? null); }
      }
      if (tip === undefined) return reply('unknown', null);
      // A refused push and a remote that is verifiably where it was before settle this attempt,
      // even when that tip already equals the pushed commit: the ref alone would prove nothing.
      // A timeout, a signal or a remote that moved never counts as a rejection.
      if (refused && tip === baseline) return reply('rejected', tip, { error });
      if (tip !== baseline && tip && (tip === input.sha || await ancestor(input.sha, tip))) {
        try { return reply('pushed', tip, { head: input.sha, repository: await repository() }); }
        catch { return reply('unknown', tip); }
      }
      return reply('unknown', tip);
    }
    if (action === 'push') {
      const ignored = await require('../base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync, { branch });
      if (ignored) throw new Error(ignored);
      const owned = this.writers.admit('push', input.thread_id, { paths: [worktree, repo] });
      try {
        await owned.ready;
        const result = await commandAsync('git', ['-C', worktree, 'push', 'origin', `${input.sha}:refs/heads/${branch}`], { onSpawn: child => this.writers.track(owned, child) });
        if (!result.ok) throw new Error((result.stderr || result.stdout).trim().split('\n').pop() || 'git command failed');
      } finally { await owned.leave(); }
      return { head: input.sha, repository: await repository() };
    }
    if (action === 'inspect') {
      const remote = await this.fetchHandoffBranch(repo, branch);
      const contains = remote.remote_has_branch && await ancestor(head, remote.remote_tip);
      let picked_up_at = null;
      if (contains && remote.remote_tip !== head) {
        const commits = await run('rev-list', '--reverse', '--ancestry-path', `${head}..${remote.remote_tip}`);
        if (commits) picked_up_at = await run('show', '-s', '--format=%cI', commits.split('\n')[0]);
      }
      let local_head = null; let worktree_exists = false;
      if (worktree) {
        const top = await git('-C', worktree, 'rev-parse', '--show-toplevel');
        const actual = await git('-C', worktree, 'rev-parse', '--verify', 'HEAD');
        if (top.ok && path.resolve(top.stdout.trim()) === path.resolve(worktree) && actual.ok) { worktree_exists = true; local_head = actual.stdout.trim(); }
      }
      if (!local_head) { const local = await git('rev-parse', '--verify', `refs/heads/${branch}`); if (local.ok) local_head = local.stdout.trim(); }
      if (!local_head) local_head = input.fallback_head || null;
      let relation = null;
      if (local_head) relation = local_head === head ? 'same' : await ancestor(head, local_head) ? 'behind' : await ancestor(local_head, head) ? 'ahead' : 'diverged';
      return { repository: await repository(), ...remote, remote_contains_head: !!contains, picked_up_at, local_head, worktree_exists, relation, ...await statuses(head, slug) };
    }
    return { result: 'failed', error: 'Action is not implemented.' };
  }
}
module.exports = { HandoffMethods };

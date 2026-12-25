'use strict';

const fs = require('fs');
const path = require('path');
const { matches } = require('./thread-branch');

async function renameThreadBranch(service, input, { command, commandAsync, limitMs = 6000 }) {
  const deadline = Date.now() + limitMs;
  if (!input || !matches(input.from, input.thread_id) || !matches(input.to, input.thread_id)
      || input.from === input.to || typeof input.project !== 'string'
      || (input.multi_repo !== undefined && (!input.multi_repo || typeof input.multi_repo !== 'object' || Array.isArray(input.multi_repo)))
      // A multi-repo thread's project is its group, as in a session start; its members come from the lead's record.
      || (input.multi_repo ? input.project !== `multi:${input.multi_repo.id}` : !path.isAbsolute(input.project))) {
    throw Object.assign(new Error('invalid branch rename request'), { status: 400 });
  }
  const later = reason => ({ result: 'later', reason });
  const expired = () => Date.now() >= deadline;
  return service.withThreadLock(input.thread_id, async () => {
    const lead = Object.values(service.sessions).filter(session => session.thread_id === input.thread_id && session.role === 'lead' && session.worktree)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    if (!lead) return later('lead checkout not found');
    const members = lead.repos ? Object.values(lead.repos).map(({ path, worktree }) => ({ path, worktree }))
      : [{ path: input.project, worktree: lead.worktree }];
    const git = (dir, ...args) => command('git', ['-C', dir, ...args]);
    const state = member => {
      if (typeof member.worktree !== 'string') return 'other';
      const r = git(member.worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD');
      return r.ok && r.stdout.trim() === input.to ? 'to' : r.ok && r.stdout.trim() === input.from ? 'from' : 'other';
    };
    const operation = member => {
      for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
        const r = git(member.worktree, 'rev-parse', '--git-path', name);
        if (!r.ok) return true;
        if (fs.existsSync(path.resolve(member.worktree, r.stdout.trim()))) return true;
      }
      return false;
    };
    const finish = async (keep, reason) => {
      const states = members.map(state);
      if (states.length && states.every(value => value === 'to')) {
        for (const session of Object.values(service.sessions)) {
          if (session.thread_id !== input.thread_id) continue;
          if (session.branch === input.from) session.branch = input.to;
          for (const repo of Object.values(session.repos || {})) if (repo.branch === input.from) repo.branch = input.to;
        }
        await service.persistSessions();
        return { result: 'named', branch: input.to };
      }
      if (states.includes('to')) return { result: 'partial' };
      return keep ? { result: 'keep', reason } : later(reason);
    };
    if (Boolean(lead.repos) !== Boolean(input.multi_repo)) return finish(false, 'workspace type differs');
    if (!members.length || members.some(member => typeof member.path !== 'string' || typeof member.worktree !== 'string')) return finish(false, 'workspace is incomplete');
    if (expired()) return finish(false, 'request expired');
    const queues = [...new Set(members.map(member => path.resolve(member.path)))].sort();
    const run = async () => {
      const states = members.map(state);
      if (states.every(value => value === 'to')) return finish(false, '');
      if (states.includes('other')) return finish(false, 'checkout unavailable or on another branch');
      const threadSessions = Object.values(service.sessions).filter(s => s.thread_id === input.thread_id && !s.name?.startsWith('wc-login-') && !s.aside);
      const live = service.liveTmux();
      const active = threadSessions.filter(s => s.status === 'starting' || service.isAgentLive(s, live) !== false);
      if (service.archiveFenced(input.thread_id) || service.archivingThreads.has(input.thread_id) || service.archivedThreads.has(input.thread_id) || service.closingThreads.has(input.thread_id)
          || [...service.startingNames.keys()].some(name => name.startsWith(`wc-${input.thread_id}-`))
          || active.length > 1 || (active.length === 1 && (active[0].role !== 'lead' || active[0].status !== 'ready'))) return finish(false, 'thread is busy');
      const pending = members.filter((_, i) => states[i] !== 'to');
      if (pending.some(operation)) return finish(false, 'git operation in progress');
      const probes = await Promise.all(pending.map(async member => {
        const left = deadline - Date.now();
        if (left <= 0) return { ok: false };
        let timer;
        try {
          return await commandAsync('git', ['-C', member.path, 'ls-remote', 'origin', `refs/heads/${input.from}`, `refs/heads/${input.to}`], {
            detached: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: left,
            onSpawn: child => { timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, left); },
          });
        } finally { clearTimeout(timer); }
      }));
      if (probes.some(result => result.ok && result.stdout.trim())) return finish(true, 'branch is published');
      if (expired() || probes.some(result => !result.ok)) return finish(false, 'remote unavailable or request expired');
      const renamed = [];
      let keep = false, reason = 'checkout changed';
      for (const member of pending) {
        if (expired() || state(member) !== 'from' || operation(member)) break;
        const remoteRef = git(member.worktree, 'show-ref', '--verify', '--quiet', `refs/remotes/origin/${input.from}`);
        if (remoteRef.ok) { keep = true; reason = 'branch is published'; break; }
        if (remoteRef.status !== 1) { reason = 'could not inspect remote ref'; break; }
        if (expired()) { reason = 'request expired'; break; }
        const result = git(member.worktree, 'branch', '-m', input.from, input.to);
        if (!result.ok) {
          keep = /already exists|cannot lock ref|not a valid branch name|invalid branch name|exists; cannot create/i.test(result.stderr);
          reason = keep ? 'branch name refused' : 'rename failed'; break;
        }
        renamed.push(member);
      }
      if (renamed.length !== pending.length) for (const member of renamed.reverse()) git(member.worktree, 'branch', '-m', input.to, input.from);
      return finish(keep, reason);
    };
    const acquire = index => index === queues.length ? run() : service.inRepoQueue(queues[index], () => expired() ? finish(false, 'request expired') : acquire(index + 1));
    return acquire(0);
  });
}

module.exports = { renameThreadBranch };

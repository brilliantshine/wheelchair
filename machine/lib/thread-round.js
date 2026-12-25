'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { matches } = require('./thread-branch');
const { currentAssignment, release } = require('./native/documents');

function journalFile(service, id) { return path.join(service.stateDir, 'thread-rounds', `${id}.json`); }
function read(service, id) {
  try { return JSON.parse(fs.readFileSync(journalFile(service, id), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function pending(service, id) {
  if (!/^[0-9a-f]{12}$/.test(id)) return false;
  return ['working', 'incomplete'].includes(read(service, id)?.state);
}

async function startRound(service, input, { command, commandAsync, fault } = {}) {
  if (!input || !matches(input.from, input.thread_id) || !matches(input.to, input.thread_id)
      || input.from === input.to || typeof input.operation !== 'string' || !input.operation
      || !Number.isSafeInteger(input.n) || input.n < 2 || typeof input.project !== 'string'
      || (input.multi_repo ? input.project !== `multi:${input.multi_repo.id}` : !path.isAbsolute(input.project))
      || !input.heads || typeof input.heads !== 'object' || Array.isArray(input.heads)
      || !(input.slug === null || typeof input.slug === 'string')) {
    throw Object.assign(new Error('invalid round request'), { status: 400 });
  }
  const git = (dir, ...args) => command('git', ['-C', dir, ...args]);
  const remote = (dir, ...args) => commandAsync('git', ['-C', dir, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 30000 });
  return service.withThreadLock(input.thread_id, async () => {
    let journal = read(service, input.thread_id);
    if (journal && ['working', 'incomplete'].includes(journal.state) && journal.operation !== input.operation)
      throw Object.assign(new Error('another round is unfinished'), { status: 409 });
    if (journal?.operation === input.operation && journal.state === 'finished') return { outcome: 'finished', receipt: journal.receipt };
    if (journal?.operation === input.operation && ['working', 'incomplete'].includes(journal.state)
      && (journal.n !== input.n || journal.from !== input.from || journal.to !== input.to))
      throw Object.assign(new Error('round operation changed'), { status: 409 });
    const lead = Object.values(service.sessions).filter(s => s.thread_id === input.thread_id && s.role === 'lead' && s.worktree)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    const members = lead?.repos ? Object.entries(lead.repos).map(([alias, repo]) => ({ alias, ...repo }))
      : lead ? [{ alias: 'primary', path: input.project, worktree: lead.worktree }] : [];
    const write = step => {
      const file = journalFile(service, input.thread_id);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const temp = path.join(path.dirname(file), randomUUID());
      fs.writeFileSync(temp, JSON.stringify(journal), { mode: 0o600 });
      fs.renameSync(temp, file);
      fault?.(step);
    };
    const previous = journal?.state === 'refused' && journal.operation === input.operation ? journal.members : {};
    const fresh = !journal || journal.state === 'refused' || journal.operation !== input.operation;
    if (fresh) journal = { operation: input.operation, n: input.n, from: input.from, to: input.to, state: 'working', members: {} };
    const outcome = (state, reason) => { journal.state = state; write(state); return { outcome: state, reason }; };
    const state = m => git(m.worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD').stdout.trim();
    const operation = m => ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some(name => {
      const result = git(m.worktree, 'rev-parse', '--git-path', name);
      return !result.ok || fs.existsSync(path.resolve(m.worktree, result.stdout.trim()));
    });
    if (!lead || Boolean(lead.repos) !== Boolean(input.multi_repo) || !members.length || members.some(m => !m.path || !m.worktree)) return outcome(fresh ? 'refused' : 'incomplete', 'workspace is incomplete');
    const queues = [...new Set(members.map(m => path.resolve(m.path)))].sort();
    const run = async () => {
      if (service.gitBusy(input.thread_id)) return outcome(fresh ? 'refused' : 'incomplete', 'a git operation is still running');
      const active = Object.values(service.sessions).filter(s => s.thread_id === input.thread_id && !s.name?.startsWith('wc-login-') && !s.aside)
        .filter(s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false);
      if (service.archiveFenced(input.thread_id) || service.archivingThreads.has(input.thread_id) || service.archivedThreads.has(input.thread_id)
          || service.closingThreads.has(input.thread_id) || [...service.startingNames.keys()].some(n => n.startsWith(`wc-${input.thread_id}-`))
          || active.length > 1 || (active.length === 1 && (active[0].role !== 'lead' || active[0].status !== 'ready'))
          || !(await service.pushesDrained(input.thread_id)).clear)
        return outcome(fresh ? 'refused' : 'incomplete', 'thread is busy');
      for (const m of members) {
        const rec = journal.members[m.alias];
        const branch = state(m);
        if (branch !== input.from && !(rec?.base && branch === input.to))
          return outcome(fresh ? 'refused' : 'incomplete', 'checkout unavailable or on another branch');
        if (rec && !['base', 'saving'].includes(rec.step)) {
          const old = git(m.worktree, 'rev-parse', '--verify', `refs/heads/${input.from}`);
          if (!old.ok || old.stdout.trim() !== rec.tip) return outcome('incomplete', 'old branch changed');
        }
        if (branch === input.to && git(m.worktree, 'rev-parse', 'HEAD').stdout.trim() !== rec.base)
          return outcome('incomplete', 'new branch changed');
        if (operation(m)) return outcome(fresh ? 'refused' : 'incomplete', 'git operation in progress');
      }
      if (fresh) {
        const scope = service.options?.nativePilotDocuments;
        if (lead.transport === 'native' && lead.native_plan && scope && scope !== '@thread') return outcome('refused', "the lead's documents are limited to one fixed plan");
        const common = dir => { const r = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'); return r.ok ? fs.realpathSync(r.stdout.trim()) : null; };
        for (const m of members) if (!common(m.worktree) || common(m.worktree) !== common(m.path)) return outcome('refused', 'the checkout belongs to another project');
        try {
          const assignment = await currentAssignment(service, lead, input.multi_repo ? lead.repos[input.multi_repo.primary]?.path : input.project);
          journal.assignment = assignment;
        } catch (error) { return outcome('refused', `cannot inspect plan assignment: ${error.message}`); }
        for (const m of members) {
          if (git(m.worktree, 'show-ref', '--verify', '--quiet', `refs/heads/${input.to}`).ok) return outcome('refused', 'branch already exists');
          const refs = await remote(m.path, 'ls-remote', '--heads', 'origin', `refs/heads/${input.to}`);
          if (!refs.ok) return outcome('refused', 'remote unavailable');
          if (refs.stdout.trim()) return outcome('refused', 'branch already exists');
        }
        write('begin');
      }
      const refuse = reason => {
        let undone = true;
        for (const previous of [...members].reverse()) {
          const saved = journal.members[previous.alias];
          if (!saved || state(previous) !== input.to) continue;
          const tip = git(previous.worktree, 'rev-parse', '--verify', `refs/heads/${input.to}`).stdout.trim();
          const old = git(previous.worktree, 'rev-parse', '--verify', `refs/heads/${input.from}`);
          if (tip !== saved.base || !old.ok || old.stdout.trim() !== saved.tip) { undone = false; continue; }
          saved.step = 'rolling-back'; write(`rolling-back:${previous.alias}`);
          if (!git(previous.worktree, 'checkout', '--no-overwrite-ignore', input.from).ok) { undone = false; continue; }
          saved.step = 'removing'; write(`removing:${previous.alias}`);
          if (!git(previous.worktree, 'branch', '-D', input.to).ok) undone = false;
        }
        return outcome(undone ? 'refused' : 'incomplete', reason);
      };
      for (const m of members) {
        if (!journal.members[m.alias]) {
          const fetched = await remote(m.path, 'fetch', 'origin');
          if (!fetched.ok) return refuse('fetch failed');
          const defaultBranch = await service.defaultBranch(m.path);
          const base = git(m.worktree, 'rev-parse', '--verify', `refs/remotes/origin/${defaultBranch}^{commit}`);
          if (!base.ok) return refuse('default branch unavailable');
          const tip = git(m.worktree, 'rev-parse', 'HEAD').stdout.trim();
          const prior = previous[m.alias], saved = prior?.saved === tip ? tip : null;
          const staged = prior?.staged && [prior.saved, prior.staged].includes(tip) ? prior.staged : null;
          journal.members[m.alias] = { base: base.stdout.trim(), tip, saved, ...(staged ? { staged } : {}), step: saved ? 'saved' : 'base' };
          write(`base:${m.alias}`);
        }
      }
      for (const m of members) {
        const rec = journal.members[m.alias];
        if (state(m) === input.to) continue;
        if (rec.step === 'base' || rec.step === 'saving') {
          if (rec.step === 'base') { rec.step = 'saving'; write(`saving:${m.alias}`); }
          const head = () => git(m.worktree, 'rev-parse', 'HEAD').stdout.trim();
          const subject = `Saved before round ${input.n}`, stagedSubject = `${subject} (staged)`;
          // What an earlier try committed before it was stopped: the staged version, the rest, or both.
          const made = { staged: null, saved: null };
          if (head() !== rec.tip) {
            const commits = git(m.worktree, 'log', '--reverse', '--first-parent', '--format=%H %s', `${rec.tip}..HEAD`).stdout.trim().split('\n')
              .map(line => ({ sha: line.slice(0, line.indexOf(' ')), subject: line.slice(line.indexOf(' ') + 1) }));
            const ours = [[subject], [stagedSubject], [stagedSubject, subject]].some(list => JSON.stringify(list) === JSON.stringify(commits.map(c => c.subject)));
            if (!ours || git(m.worktree, 'rev-parse', `HEAD~${commits.length}`).stdout.trim() !== rec.tip) return outcome('incomplete', 'old branch changed');
            for (const commit of commits) made[commit.subject === subject ? 'saved' : 'staged'] = commit.sha;
          }
          if (!made.saved) {
            const status = git(m.worktree, 'status', '--porcelain', '--untracked-files=all');
            if (!status.ok) return refuse('status failed');
            if (status.stdout.trim()) {
              const args = [];
              if (!git(m.worktree, 'config', 'user.name').stdout.trim()) args.push('-c', 'user.name=wheelchair');
              if (!git(m.worktree, 'config', 'user.email').stdout.trim()) args.push('-c', 'user.email=wheelchair@localhost');
              const commit = message => git(m.worktree, ...args, 'commit', '--no-verify', '-m', message).ok;
              if (!made.staged) {
                // `add -A` replaces the index, so a staged version that differs from the file is committed first.
                const changed = (...options) => git(m.worktree, 'diff', '--no-renames', '--name-only', '-z', ...options);
                const staged = changed('--cached', '--diff-filter=u'), unstaged = changed();
                if (!staged.ok || !unstaged.ok) return refuse('status failed');
                const files = new Set(unstaged.stdout.split('\0').filter(Boolean));
                if (staged.stdout.split('\0').some(file => files.has(file))) {
                  if (!commit(stagedSubject)) return refuse('save failed');
                  made.staged = rec.staged = head(); write(`staged:${m.alias}`);
                }
              }
              if (!git(m.worktree, 'add', '-A').ok || !commit(subject)) return refuse('save failed');
              made.saved = head();
            }
          }
          if (made.staged) rec.staged = made.staged;
          if (made.saved) rec.saved = made.saved;
          rec.tip = head(); rec.step = 'saved'; write(`saved:${m.alias}`);
        }
        if (!rec.left_over) {
          const merged = input.heads[m.alias];
          let known = typeof merged === 'string' && /^[0-9a-f]{40,64}$/.test(merged) && git(m.worktree, 'cat-file', '-e', `${merged}^{commit}`).ok;
          if (!known && typeof merged === 'string' && /^[0-9a-f]{40,64}$/.test(merged)) {
            await remote(m.path, 'fetch', 'origin', merged);
            known = git(m.worktree, 'cat-file', '-e', `${merged}^{commit}`).ok;
          }
          if (known) {
            const list = git(m.worktree, 'rev-list', '--reverse', `${merged}..${rec.tip}`);
            if (!list.ok) return refuse('cannot inspect old commits');
            rec.left_over = list.stdout.trim() ? list.stdout.trim().split('\n') : [];
            for (const sha of [rec.staged, rec.saved]) if (sha && !rec.left_over.includes(sha)) rec.left_over.push(sha);
          } else { rec.left_over = [rec.staged, rec.saved].filter(Boolean); rec.unknown_head = true; }
          rec.step = 'switching'; write(`switching:${m.alias}`);
        }
        // A crash during rollback can leave our new branch at its original base.
        const existing = git(m.worktree, 'rev-parse', '--verify', `refs/heads/${input.to}`);
        if (existing.ok) {
          if (existing.stdout.trim() !== rec.base) return outcome('incomplete', 'new branch changed');
          rec.step = 'removing'; write(`removing:${m.alias}`);
          if (!git(m.worktree, 'branch', '-D', input.to).ok) return outcome('incomplete', 'cannot remove new branch');
        }
        rec.step = 'switching'; write(`checkout:${m.alias}`);
        const moved = git(m.worktree, 'checkout', '--no-overwrite-ignore', '--no-track', '-b', input.to, rec.base);
        if (!moved.ok) {
          return refuse('checkout failed');
        }
        rec.step = 'switched'; write(`switched:${m.alias}`);
      }
      write('release');
      try {
        await release(service, lead, { slug: journal.assignment.slug, project: journal.assignment.project, strict: true, operation: input.operation, n: input.n - 1 });
      } catch (error) { return outcome('incomplete', `cannot release plan assignment: ${error.message}`); }
      lead.branch = input.to;
      delete lead.branch_unnamed; delete lead.branch_wanted;
      for (const repo of Object.values(lead.repos || {})) repo.branch = input.to;
      await service.persistSessions();
      journal.receipt = { operation: input.operation, n: input.n, from: input.from, to: input.to,
        members: members.map(({ alias }) => { const { base, tip, saved, left_over, unknown_head } = journal.members[alias]; return { alias, base, tip, saved, left_over, ...(unknown_head ? { unknown_head: true } : {}) }; }) };
      journal.state = 'finished'; write('finished');
      return { outcome: 'finished', receipt: journal.receipt };
    };
    const acquire = index => index === queues.length ? run() : service.inRepoQueue(queues[index], () => acquire(index + 1));
    return acquire(0);
  });
}
module.exports = { startRound, pending };

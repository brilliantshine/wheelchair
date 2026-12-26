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
      || !(input.bases === undefined || (input.bases && typeof input.bases === 'object' && !Array.isArray(input.bases)
        && Object.values(input.bases).every(base => typeof base === 'string' && base && !base.startsWith('-'))))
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
    const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
    // The live lead keeps working on the new branch. A replacement that failed is newer, but stopped.
    const lead = Object.values(service.sessions).filter(s => s.thread_id === input.thread_id && s.role === 'lead' && s.worktree)
      .sort((a, b) => isLive(b) - isLive(a) || String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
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
      const active = Object.values(service.sessions).filter(s => s.thread_id === input.thread_id && !s.name?.startsWith('wc-login-') && !s.aside && isLive(s));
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
      // Every base is fetched by name before any member moves, so all the missing ones are named together.
      const missing = [], gone = [];
      for (const m of members) {
        if (journal.members[m.alias]) continue;
        const fetched = await remote(m.path, 'fetch', 'origin');
        if (!fetched.ok) return refuse('fetch failed');
        if (!input.bases?.[m.alias]) continue;
        const problem = await service.baseProblem(m.path, input.bases[m.alias], input.multi_repo ? m.alias : undefined);
        if (!problem) continue;
        if (problem.code !== 'base_missing') return refuse(problem.message);
        missing.push(m.alias); gone.push(problem.message);
      }
      if (missing.length) {
        // Nothing of this try is recorded yet; what an earlier try saved stays known.
        if (fresh) journal.members = previous;
        return { ...refuse(gone.join(' ')), code: 'base_missing', missing };
      }
      for (const m of members) {
        if (!journal.members[m.alias]) {
          const named = input.bases?.[m.alias];
          const baseBranch = named || await service.startDefault(m.path);
          const base = git(m.worktree, 'rev-parse', '--verify', `refs/remotes/origin/${baseBranch}^{commit}`);
          if (!base.ok) return refuse(named ? 'base branch unavailable' : 'default branch unavailable');
          const tip = git(m.worktree, 'rev-parse', 'HEAD').stdout.trim();
          // Work an earlier, refused try already saved.
          const kept = (previous[m.alias]?.kept || []).filter(sha => git(m.worktree, 'merge-base', '--is-ancestor', sha, tip).ok);
          // Compared with the base recorded for the member; with none recorded it counts as another.
          const moves = baseBranch !== (lead.repos ? lead.repos[m.alias].default_branch : lead.default_branch);
          journal.members[m.alias] = { base: base.stdout.trim(), tip, kept, step: 'base', ...(moves ? { moved_to: baseBranch } : {}) };
          write(`base:${m.alias}`);
        }
      }
      for (const m of members) {
        const rec = journal.members[m.alias];
        if (state(m) === input.to) continue;
        // Every try saves first, however far an earlier one came: files may have changed since.
        if (rec.step !== 'saving') { rec.step = 'saving'; write(`saving:${m.alias}`); }
        const head = () => git(m.worktree, 'rev-parse', 'HEAD').stdout.trim();
        const keep = sha => { if (!rec.kept.includes(sha)) rec.kept.push(sha); };
        const subject = `Saved before round ${input.n}`, stagedSubject = `${subject} (staged)`;
        if (head() !== rec.tip) {
          // Commits this step made before it was stopped.
          const commits = git(m.worktree, 'log', '--reverse', '--first-parent', '--format=%H %s', `${rec.tip}..HEAD`).stdout.trim().split('\n')
            .map(line => ({ sha: line.slice(0, line.indexOf(' ')), subject: line.slice(line.indexOf(' ') + 1) }));
          if (!commits.every(commit => [subject, stagedSubject].includes(commit.subject))
              || git(m.worktree, 'rev-parse', `HEAD~${commits.length}`).stdout.trim() !== rec.tip) return outcome('incomplete', 'old branch changed');
          for (const commit of commits) keep(commit.sha);
        }
        // What a base switch keeps out is not unsaved work.
        const saving = require('./base-switch').savingGit(service, input.thread_id, m.alias, m.worktree, { command });
        if (!saving.ok) return refuse('status failed');
        const status = await saving.git(['status', '--porcelain', '--untracked-files=all']);
        if (!status.ok) return refuse('status failed');
        if (status.stdout.trim()) {
          const args = [];
          if (!git(m.worktree, 'config', 'user.name').stdout.trim()) args.push('-c', 'user.name=wheelchair');
          if (!git(m.worktree, 'config', 'user.email').stdout.trim()) args.push('-c', 'user.email=wheelchair@localhost');
          const commit = message => git(m.worktree, ...args, 'commit', '--no-verify', '-m', message).ok;
          // `add -A` replaces the index, so a staged version that differs from the file on disk is committed first.
          const lists = [git(m.worktree, 'diff', '--no-renames', '--name-only', '-z', '--cached', '--diff-filter=u'), git(m.worktree, 'diff', '--no-renames', '--name-only', '-z'),
            await saving.git(['ls-files', '-z', '--others', '--exclude-standard'])];
          if (lists.some(list => !list.ok)) return refuse('status failed');
          const [staged, changed, untracked] = lists.map(list => list.stdout.split('\0').filter(Boolean));
          const onDisk = new Set([...changed, ...untracked]);
          if (staged.some(file => onDisk.has(file))) {
            if (!commit(stagedSubject)) return refuse('save failed');
            keep(head()); write(`staged:${m.alias}`);
          }
          if (!(await saving.git(['add', '-A'])).ok || !commit(subject)) return refuse('save failed');
          keep(head());
        }
        if (head() !== rec.tip) delete rec.left_over;
        rec.saved = rec.kept.at(-1) || null;
        rec.tip = head(); rec.step = 'saved'; write(`saved:${m.alias}`);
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
            for (const sha of rec.kept) if (!rec.left_over.includes(sha)) rec.left_over.push(sha);
          } else { rec.left_over = [...rec.kept]; rec.unknown_head = true; }
          rec.step = 'switching'; write(`switching:${m.alias}`);
        }
        // A crash during rollback can leave our new branch at its original base.
        const existing = git(m.worktree, 'rev-parse', '--verify', `refs/heads/${input.to}`);
        if (existing.ok) {
          if (existing.stdout.trim() !== rec.base) return outcome('incomplete', 'new branch changed');
          rec.step = 'removing'; write(`removing:${m.alias}`);
          if (!git(m.worktree, 'branch', '-D', input.to).ok) return outcome('incomplete', 'cannot remove new branch');
        }
        // Listed while the old base is still checked out, and after the save, which used the earlier list.
        if (rec.moved_to) {
          const listed = await require('./base-switch').saveIgnored(commandAsync, service, input.thread_id, m.alias, { worktree: m.worktree }, 'round', { timeout: 120000 });
          if (!listed.ok) return refuse('status failed');
          write(`listed:${m.alias}`);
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
      for (const m of members) {
        // A base named for the member, or the default it moved to.
        const base = input.bases?.[m.alias] || journal.members[m.alias].moved_to;
        if (!base) continue;
        if (!lead.repos) { lead.default_branch = base; continue; }
        lead.repos[m.alias].default_branch = base;
        for (const saved of lead.multi_repo?.repos || []) {
          if (saved.alias !== m.alias) continue;
          saved.default_branch = base;
          if (saved.base_branch) saved.base_branch = base;
        }
        if (m.alias === input.multi_repo?.primary) lead.default_branch = base;
      }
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

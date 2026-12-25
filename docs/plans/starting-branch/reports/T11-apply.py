#!/usr/bin/env python3
# T11, stages 1 to 4, not yet applied: the builder's edit tool only writes whole files.
# Run once from the repository root: python3 docs/plans/starting-branch/reports/T11-apply.py
# Each replacement must match exactly once, so a moved line fails loudly. See T11.md.
import pathlib


def sub(f, old, new):
    p = pathlib.Path(f)
    s = p.read_text()
    assert s.count(old) == 1, (f, old, s.count(old))
    p.write_text(s.replace(old, new))


def append(f, text):
    p = pathlib.Path(f)
    p.write_text(p.read_text() + text)


S = 'machine/service.js'
sub(S, "const { isTurnSuppressed,", "const branches = require('./lib/branches');\nconst { isTurnSuppressed,")
sub(S, "function publicSession(record) {", r"""// The base the hub sent for a checkout: the recorded one, else the choice for a first start.
function sentBase(source) {
  const value = source.default_branch || source.defaultBranch || source.base_branch || null;
  if (value !== null && typeof value !== 'string') die('invalid base branch');
  return value;
}
// `gh pr create` arguments aimed at the thread's base. Naming that branch is accepted once; another is refused.
function prBaseArgs(args, base) {
  const rest = [];
  const valued = /^(--(title|body|body-file|assignee|reviewer|label|project|milestone|template|head|repo|recover)|-[dfwe]*[tbFarlpmTHR])$/;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { rest.push(...args.slice(i)); break; }
    if (valued.test(arg)) { rest.push(...args.slice(i, i + 2)); i++; continue; }
    const flag = /^(?:--base(?:=(.*))?|-([dfwe]*)B(?:=?(.+))?)$/s.exec(arg);
    if (!flag) { rest.push(arg); continue; }
    if ((flag[1] ?? flag[3] ?? args[++i]) !== base) die(`this thread's pull requests go to ${base}: use --base ${base} or leave --base out`);
    if (flag[2]) rest.push(`-${flag[2]}`);
  }
  return ['--base', base, ...rest];
}
function publicSession(record) {""")

# Existing checkout.
sub(S, "      return { worktree, defaultBranch: input.default_branch || input.defaultBranch || null, branch: input.branch || null };\n",
    """      const origin = await commandAsync('git', ['-C', worktree, 'remote', 'get-url', 'origin']);
      const repositoryDefault = origin.ok ? await this.defaultBranch(worktree) : null;
      return { worktree, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: input.branch || null };
""")
# Planning checkout.
sub(S, "      return { worktree: root, defaultBranch: await this.defaultBranch(repo), branch: null };\n",
    """      const repositoryDefault = await this.defaultBranch(repo);
      return { worktree: root, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: null };
""")
# Imported checkout.
sub(S, "        return { worktree: destination, defaultBranch: await this.defaultBranch(repo), branch, created_branch: createdBranch };\n",
    """        const repositoryDefault = await this.defaultBranch(repo);
        return { worktree: destination, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch, created_branch: createdBranch };
""")
# New single-repository checkout.
sub(S, """      const fetch = await commandAsync('git', ['-C', repo, 'fetch', 'origin']);
      if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
      const defaultBranch = await this.defaultBranch(repo);
      const base = input.base || `origin/${defaultBranch}`;
      const pinned = input.role === 'verifier' && input.comparison_report?.revision;
""", """      const sent = sentBase(input);
      const pinned = input.role === 'verifier' && input.comparison_report?.revision;
      if (sent && !input.base && !(input.role === 'verifier' && (pinned || input.verify_ref))) await this.requireBase(repo, sent);
      const fetch = await commandAsync('git', ['-C', repo, 'fetch', 'origin']);
      if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
      const repositoryDefault = await this.defaultBranch(repo);
      const defaultBranch = sent || repositoryDefault;
      const base = input.base || `origin/${defaultBranch}`;
""")
sub(S, "      return { worktree: destination, defaultBranch, branch, created_branch: input.role !== 'verifier' };\n",
    "      return { worktree: destination, defaultBranch, repository_default: repositoryDefault, branch, created_branch: input.role !== 'verifier' };\n")

# Multi-repository checkouts.
sub(S, "        let defaultBranch = await this.defaultBranch(repo.path);\n        if (exists) {",
    "        const sent = sentBase(repo);\n        let repositoryDefault = await this.defaultBranch(repo.path);\n        if (exists) {")
sub(S, "          // A planning snapshot names commits this clone already holds, so it needs no fetch.\n",
    """          const local = detached ? null : await commandAsync('git', ['-C', repo.path, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
          if (sent && local && !local.ok && input.role !== 'worker' && !input.base) await this.requireBase(repo.path, sent, repo.alias);
          // A planning snapshot names commits this clone already holds, so it needs no fetch.
""")
sub(S, "          defaultBranch = await this.defaultBranch(repo.path);\n          if (detached)",
    "          repositoryDefault = await this.defaultBranch(repo.path);\n          if (detached)")
sub(S, """            const local = await commandAsync('git', ['-C', repo.path, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
            if (local.ok)""", "            if (local.ok)")
sub(S, "(input.base || `origin/${defaultBranch}`));\n              transaction",
    "(input.base || `origin/${sent || repositoryDefault}`));\n              transaction")
sub(S, "branch: detached ? null : branch, default_branch: defaultBranch, origin_slug",
    "branch: detached ? null : branch, default_branch: sent || repositoryDefault, repository_default: repositoryDefault, origin_slug")
sub(S, "defaultBranch: transaction.repos[spec.primary].default_branch };",
    "defaultBranch: transaction.repos[spec.primary].default_branch, repository_default: transaction.repos[spec.primary].repository_default };")

sub(S, "  async inRepoQueue(repo, work) {", """  // Fetches a base by name and says why it cannot be used. Call from inside the repository's queue.
  async baseProblem(repo, base, alias) {
    const found = await branches.fetchBase(repo, base);
    if (found.ok) return null;
    return { code: found.code, message: found.code === 'base_missing' ? branches.missingMessage(base, alias) : `${alias ? `${alias}: ` : ''}${found.message}` };
  }
  async requireBase(repo, base, alias) {
    const problem = await this.baseProblem(repo, base, alias);
    if (problem) throw Object.assign(new Error(problem.message), { status: 422, code: problem.code, branch: base, ...(alias ? { alias } : {}) });
  }
  async inRepoQueue(repo, work) {""")

# Session record.
sub(S, "      } else created = await this.createWorktree(input, name);\n", """      } else created = await this.createWorktree(input, name);
      // Later starts are sent each member's base, so the saved group carries it from the first.
      if (created.repos && input.multi_repo && !input.project_lead && !input.project_lead_helper) {
        input.multi_repo = { ...input.multi_repo, repos: input.multi_repo.repos.map(member => created.repos[member.alias]?.default_branch
          ? { ...member, default_branch: created.repos[member.alias].default_branch } : member) };
      }
""")
sub(S, "const { worktree, branch, default_branch: defaultBranch, repos, primary_worktree } = prepared;\n        created = { worktree, branch, defaultBranch,",
    "const { worktree, branch, default_branch: defaultBranch, repository_default: repositoryDefault, repos, primary_worktree } = prepared;\n        created = { worktree, branch, defaultBranch, repository_default: repositoryDefault,")
sub(S, "      ...(created.repos ? { repos: created.repos,",
    "      ...(created.repository_default ? { repository_default: created.repository_default } : {}),\n      ...(created.repos ? { repos: created.repos,")

# Account switch rebuild.
sub(S, "        rebuildInput = { ...session, multi_repo: input.multi_repo || session.multi_repo };\n",
    """        const group = input.multi_repo || session.multi_repo;
        rebuildInput = { ...session, multi_repo: { ...group, repos: group.repos.map(member => ({ ...member, default_branch: member.default_branch || session.repos[member.alias]?.default_branch })) } };
""")

# Error answers.
sub(S, "          error: error.message || String(error),\n        });",
    "          ...(['base_missing', 'unreachable'].includes(error.code) ? { code: error.code, branch: error.branch, ...(error.alias ? { alias: error.alias } : {}) } : {}),\n          error: error.message || String(error),\n        });")

# git fetch and git pr.
sub(S, "    if (operation === 'fetch') result = run('git', ['fetch', ...args]);\n",
    """    const base = session.repos ? session.repos[input.repo]?.default_branch : session.default_branch;
    const failedBase = async (output) => {
      const common = await commandAsync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
      if (!common.ok) die(common.stderr.trim() || 'repository cannot be determined');
      const problem = await this.inRepoQueue(path.dirname(common.stdout.trim()), () => this.baseProblem(cwd, base, session.repos ? input.repo : undefined));
      return problem && { ok: false, status: 1, stdout: output?.stdout || '', stderr: `${output?.stderr || ''}${problem.message}\\n` };
    };
    if (operation === 'fetch') {
      result = run('git', ['fetch', ...args]);
      if (!args.length && base && result.ok) result = await failedBase(result) || result;
    }
""")
sub(S, "    if (operation === 'pr') result = run('gh', ['pr', 'create', ...args]);\n",
    """    if (operation === 'pr') {
      const argv = base ? prBaseArgs(args, base) : args;
      result = (base && await failedBase()) || run('gh', ['pr', 'create', ...argv]);
    }
""")

M = 'machine/lib/multi-repo.js'
sub(M, "    result.push({ alias: repo.alias, path: real, origin_slug, common_dir });", """    const bases = {};
    for (const key of ['base_branch', 'default_branch']) {
      if (repo[key] === undefined || repo[key] === null) continue;
      if (typeof repo[key] !== 'string' || !repo[key]) fail('invalid base branch');
      bases[key] = repo[key];
    }
    result.push({ alias: repo.alias, path: real, origin_slug, common_dir, ...bases });""")

append('machine/test/char-service-branches.test.js', r"""
const { execFileSync } = require('node:child_process');
const run = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function remoteWithDev() {
  const root = makeTempSync('base-'), bare = path.join(root, 'origin.git'), other = path.join(root, 'other'), repo = path.join(root, 'repo');
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { stdio: 'ignore' });
  execFileSync('git', ['clone', bare, other], { stdio: 'ignore' });
  run(other, 'config', 'user.name', 'Test'); run(other, 'config', 'user.email', 'test@example.com');
  const commit = message => { run(other, 'commit', '--allow-empty', '-m', message); return run(other, 'rev-parse', 'HEAD'); };
  commit('base'); run(other, 'push', 'origin', 'HEAD:main'); run(other, 'push', 'origin', 'HEAD:dev');
  execFileSync('git', ['clone', bare, repo], { stdio: 'ignore' });
  const m = machine();
  const start = (thread, extra = {}, name = `wc-${thread}-lead`) => m.createWorktree({ role: 'lead', thread_id: thread, project: 'p', project_dir: repo, ...extra }, name);
  return { m, repo, other, commit, start };
}

test('a chosen base starts at its latest commit and no choice starts from the default', async () => {
  const f = remoteWithDev(), latest = f.commit('moved'); run(f.other, 'push', 'origin', 'HEAD:dev');
  const chosen = await f.start('one', { base_branch: 'dev' });
  assert.equal(run(chosen.worktree, 'rev-parse', 'HEAD'), latest);
  assert.deepEqual([chosen.defaultBranch, chosen.repository_default], ['dev', 'main']);
  const plain = await f.start('two');
  assert.equal(run(plain.worktree, 'rev-parse', 'HEAD'), run(f.repo, 'rev-parse', 'origin/main'));
  assert.deepEqual([plain.defaultBranch, plain.repository_default], ['main', 'main']);
});

test('a deleted base is missing despite a stale copy, and an unreachable remote is not', async () => {
  const f = remoteWithDev();
  run(f.other, 'push', 'origin', ':dev');
  run(f.repo, 'rev-parse', 'origin/dev');
  await assert.rejects(f.start('one', { base_branch: 'dev' }), { code: 'base_missing', branch: 'dev', message: 'dev no longer exists on GitHub. Pick another branch or create it again.' });
  assert.equal(run(f.repo, 'branch', '--list', 'wc/one'), '');
  assert.equal(fs.existsSync(path.join(f.m.stateDir, 'worktrees', 'p', 'wc', 'one')), false);
  run(f.repo, 'remote', 'set-url', 'origin', path.join(f.repo, 'nowhere'));
  await assert.rejects(f.start('two', { base_branch: 'main' }), { code: 'unreachable' });
});

test('every return path reports the recorded base after the default changes', async () => {
  const f = remoteWithDev();
  const lead = await f.start('one', { default_branch: 'dev' });
  run(f.other, 'push', 'origin', 'HEAD:trunk'); run(f.repo, 'fetch', 'origin'); run(f.repo, 'remote', 'set-head', 'origin', 'trunk');
  const head = run(lead.worktree, 'rev-parse', 'HEAD');
  run(f.repo, 'push', 'origin', 'origin/dev:refs/heads/wc/two');
  const results = {
    existing: await f.start('one', { default_branch: 'dev', worktree: lead.worktree }),
    planning: await f.start('one', { default_branch: 'dev', role: 'sub-lead', purpose: 'planning', input_commit: head, input_members: {}, attempt_id: 'a1' }, 'wc-one-sub-lead'),
    imported: await f.start('two', { default_branch: 'dev', from_remote_branch: { sha: run(f.repo, 'rev-parse', 'origin/dev') } }),
    verifier: await f.start('one', { default_branch: 'dev', role: 'verifier', verify_ref: head }, 'wc-one-verifier'),
    worker: await f.start('one', { default_branch: 'dev', role: 'worker', base: head }, 'wc-one-worker'),
  };
  for (const [kind, result] of Object.entries(results)) assert.deepEqual([result.defaultBranch, result.repository_default], ['dev', 'trunk'], kind);
});
""")

append('machine/test/multi-repo-workspace.test.js', r"""
// Gives a fixture repository a `dev` branch one commit ahead of main, on the remote.
function addDev(dir) {
  git(dir, 'switch', '-c', 'dev'); git(dir, 'commit', '--allow-empty', '-m', 'dev');
  git(dir, 'push', 'origin', 'dev'); git(dir, 'switch', 'main');
  return git(dir, 'rev-parse', 'dev');
}
const chosen = (f, extra) => ({ multi_repo: { ...f.multi, repos: [{ ...f.multi.repos[0], ...extra }, f.multi.repos[1]] } });

test('members start from their own base and the records keep it', async () => {
  const f = await fixture();
  try {
    const dev = addDev(f.a);
    const lead = await f.start('lead', 'wc-test-lead', chosen(f, { base_branch: 'dev' }));
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    assert.equal(git(lead.body.repos.a.worktree, 'rev-parse', 'HEAD'), dev);
    assert.equal(git(lead.body.repos.b.worktree, 'rev-parse', 'HEAD'), git(f.b, 'rev-parse', 'origin/main'));
    assert.deepEqual([lead.body.default_branch, lead.body.repos.a.default_branch, lead.body.repos.b.default_branch, lead.body.repos.a.repository_default], ['dev', 'dev', 'main', 'main']);
    assert.deepEqual(lead.body.multi_repo.repos.map(r => r.default_branch), ['dev', 'main']);
    for (const dir of [f.a, f.b]) { git(dir, 'push', 'origin', 'main:trunk'); git(dir, 'fetch', 'origin'); git(dir, 'remote', 'set-head', 'origin', 'trunk'); }
    const again = await f.start('lead', 'wc-test-lead-2', { multi_repo: lead.body.multi_repo, worktree: lead.body.worktree, branch: lead.body.branch });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.deepEqual([again.body.repos.a.default_branch, again.body.repos.b.default_branch, again.body.repos.b.repository_default], ['dev', 'main', 'trunk']);
    assert.deepEqual(again.body.multi_repo, lead.body.multi_repo);
  } finally { await f.close(); }
});

test('a missing base fails the start by name and leaves nothing behind', async () => {
  const f = await fixture();
  try {
    const multi = await f.start('lead', 'wc-test-lead', { multi_repo: { ...f.multi, repos: [f.multi.repos[0], { ...f.multi.repos[1], base_branch: 'gone' }] } });
    assert.equal(multi.status, 422);
    assert.deepEqual(multi.body, { code: 'base_missing', branch: 'gone', alias: 'b', error: 'b: gone no longer exists on GitHub. Pick another branch or create it again.' });
    const single = await f.call('/v1/sessions', { name: 'wc-single-lead', role: 'lead', cli: 'claude', thread_id: 'single', token: 's', project: 'a', project_dir: f.a, base_branch: 'gone' });
    assert.deepEqual([single.status, single.body.code, single.body.branch], [422, 'base_missing', 'gone']);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'workspaces', '123456789abc')), false);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'worktrees', 'a', 'wc', 'single')), false);
    assert.throws(() => git(f.a, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    assert.throws(() => git(f.a, 'show-ref', '--verify', 'refs/heads/wc/single'));
    assert.deepEqual(Object.keys(f.machine.sessions), []);
  } finally { await f.close(); }
});

test('git pr aims at the base, refuses another, and fetch reports a missing base', async () => {
  const f = await fixture();
  try {
    addDev(f.a);
    const log = path.join(f.root, 'gh.log');
    fs.writeFileSync(path.join(f.root, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${log}\n`, { mode: 0o755 });
    assert.equal((await f.start('lead', 'wc-test-lead', chosen(f, { base_branch: 'dev' }))).status, 201);
    const ag = body => f.call('/v1/agent/git', body, 'wc-test-lead');
    const pr = (repo, ...args) => ag({ operation: 'pr', repo, args });
    for (const args of [[], ['--base', 'dev'], ['--base=dev'], ['-B', 'dev'], ['-Bdev'], ['-dBdev']]) assert.equal((await pr('a', '--title', 't', ...args)).body.ok, true);
    assert.equal((await pr('b')).body.ok, true);
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), [...Array(5).fill('pr create --base dev --title t'), 'pr create --base dev --title t -d', 'pr create --base main']);
    for (const args of [['--base', 'main'], ['--base=main'], ['-B', 'main'], ['-Bmain']]) {
      const refused = await pr('a', ...args);
      assert.equal(refused.status, 400, args.join(' ')); assert.match(refused.body.error, /go to dev/);
    }
    const other = path.join(f.root, 'other'); execFileSync('git', ['clone', path.join(f.root, 'a.git'), other], { stdio: 'ignore' });
    git(other, 'push', 'origin', 'origin/main:refs/heads/fresh', ':dev');
    const fetched = await ag({ operation: 'fetch', repo: 'a' });
    assert.equal(fetched.body.ok, false); assert.match(fetched.body.stderr, /a: dev no longer exists on GitHub/);
    assert.ok(git(f.a, 'rev-parse', 'origin/fresh'), 'the ordinary fetch still ran');
    const blocked = await pr('a');
    assert.equal(blocked.body.ok, false); assert.match(blocked.body.stderr, /a: dev no longer exists/);
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 7);
  } finally { await f.close(); }
});
""")

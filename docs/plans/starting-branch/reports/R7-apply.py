#!/usr/bin/env python3
"""R7: apply from the repository root. Every old text must occur exactly once."""
import sys

files = {}


def replace(path, old, new):
    if path not in files:
        files[path] = open(path, encoding='utf-8').read()
    count = files[path].count(old)
    if count != 1:
        sys.exit(f'{path}: expected one occurrence, found {count}: {old[:90]!r}')
    files[path] = files[path].replace(old, new)


def append(path, text):
    if path not in files:
        files[path] = open(path, encoding='utf-8').read()
    files[path] += text


service = 'machine/service.js'
replace(service, """  async defaultBranch(repo) {
""", """  // The one answer to "which repository default does a thread start from": GitHub's present one, from
  // the listing the picker uses. The clone's origin/HEAD is written only when the clone is made.
  async startDefault(repo) {
    try { return (await branches.list(repo)).default; } catch { return this.defaultBranch(repo); }
  }
  // Only a lead start decides a thread's base; every other start reads the clone, with no network call.
  checkoutDefault(role, repo) { return role === 'lead' ? this.startDefault(repo) : this.defaultBranch(repo); }
  async defaultBranch(repo) {
""")
replace(service, """        await linkInstalledPackages(repo, destination);
        const repositoryDefault = await this.defaultBranch(repo);
""", """        await linkInstalledPackages(repo, destination);
        const repositoryDefault = await this.checkoutDefault(input.role, repo);
""")
replace(service, """      const repositoryDefault = await this.defaultBranch(repo);
      const defaultBranch = sent || repositoryDefault;
""", """      const repositoryDefault = await this.checkoutDefault(input.role, repo);
      const defaultBranch = sent || repositoryDefault;
""")
replace(service, """        let repositoryDefault = await this.defaultBranch(repo.path);
        if (exists) {
""", """        let repositoryDefault = exists ? await this.defaultBranch(repo.path) : null;
        if (exists) {
""")
replace(service, """          repositoryDefault = await this.defaultBranch(repo.path);
          if (detached)""", """          repositoryDefault = await this.checkoutDefault(input.role, repo.path);
          if (detached)""")

replace('machine/lib/thread-round.js', 'named || await service.defaultBranch(m.path);', 'named || await service.startDefault(m.path);')

replace('viewer/app/sessions.js', """    if (started.repository_default) thread.repository_default = started.repository_default;
""", """    if (role === 'lead' && started.repository_default && !thread.repository_default) thread.repository_default = started.repository_default;
""")

api = 'machine/API.md'
replace(api, "New worktrees discover `origin`'s default branch after fetch (with `remote show` then `main` fallbacks), and return it as `default_branch`.",
        "A lead start that creates a checkout or continues a published branch (`from_remote_branch`) asks GitHub for its present default branch after fetching, using the clone's `origin/HEAD` (then `remote show`, then `main`) only when that cannot be read; a round start with no named base does the same. Every other start reads the clone and makes no extra network call.")
replace(api, "Every start reports the sent branch as `default_branch`, or the detected default when none was sent, plus `repository_default`, per member in `repos`;",
        "Every start reports the sent branch as `default_branch`, or the default found as above when none was sent, plus `repository_default` (that default), per member in `repos`;")

# Tests
char = 'machine/test/char-service-branches.test.js'
replace(char, "  return { m, repo, other, commit, start };\n", "  return { m, bare, repo, other, commit, start };\n")
replace(char, """  const head = run(lead.worktree, 'rev-parse', 'HEAD');
  run(f.repo, 'push', 'origin', 'origin/dev:refs/heads/wc/123456789abc');
""", """  run(f.bare, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
  const head = run(lead.worktree, 'rev-parse', 'HEAD');
  run(f.repo, 'push', 'origin', 'origin/dev:refs/heads/wc/123456789abc');
""")
append(char, """
// The default renamed on GitHub after the clone was made: the clone's origin/HEAD keeps the old name.
function renamedDefault() {
  const f = remoteWithDev(), tip = f.commit('on dev');
  run(f.other, 'push', 'origin', 'HEAD:dev');
  run(f.bare, 'symbolic-ref', 'HEAD', 'refs/heads/dev');
  assert.equal(run(f.repo, 'symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  return { ...f, tip };
}

test('a lead start with the new default picked by name reports it as the repository default', async () => {
  const f = renamedDefault();
  const lead = await f.start('one', { base_branch: 'dev' });
  assert.deepEqual([lead.defaultBranch, lead.repository_default], ['dev', 'dev']);
});

test('a lead continuing a published branch reports the default GitHub has now', async () => {
  const f = renamedDefault();
  run(f.other, 'push', 'origin', 'HEAD:refs/heads/wc/123456789abc');
  const lead = await f.start('123456789abc', { from_remote_branch: { sha: f.tip } });
  assert.deepEqual([lead.defaultBranch, lead.repository_default], ['dev', 'dev']);
});

test('workers, verifiers, planning and a reused checkout read the clone default and never list the remote', async (t) => {
  const f = renamedDefault();
  const lead = await f.start('one');
  const head = run(lead.worktree, 'rev-parse', 'HEAD');
  const trace = path.join(makeTempSync('trace-'), 'git.log'), before = process.env.GIT_TRACE;
  t.after(() => { if (before === undefined) delete process.env.GIT_TRACE; else process.env.GIT_TRACE = before; });
  process.env.GIT_TRACE = trace;
  const results = [
    await f.start('one', { default_branch: 'dev', role: 'worker', base: head }, 'wc-one-worker'),
    await f.start('one', { default_branch: 'dev', role: 'verifier', verify_ref: head }, 'wc-one-verifier'),
    await f.start('one', { default_branch: 'dev', role: 'sub-lead', purpose: 'planning', input_commit: head, input_members: {}, attempt_id: 'a1' }, 'wc-one-sub-lead'),
    await f.start('one', { default_branch: 'dev', worktree: lead.worktree }),
  ];
  assert.deepEqual(results.map(result => result.repository_default), ['main', 'main', 'main', 'main']);
  assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /ls-remote/);
  await f.start('two');
  assert.match(fs.readFileSync(trace, 'utf8'), /ls-remote/, 'the trace records a listing when one is made');
});

test('the clone default is used when GitHub names none, and an unreachable remote still fails the start', async () => {
  const f = renamedDefault();
  run(f.bare, 'symbolic-ref', 'HEAD', 'refs/heads/nothing');
  run(f.repo, 'fetch', 'origin');
  run(f.repo, 'remote', 'set-head', 'origin', 'dev');
  const lead = await f.start('one');
  assert.deepEqual([lead.defaultBranch, lead.repository_default], ['dev', 'dev']);
  assert.equal(run(lead.worktree, 'rev-parse', 'HEAD'), f.tip);
  run(f.repo, 'remote', 'set-url', 'origin', path.join(f.repo, 'nowhere'));
  await assert.rejects(f.start('two'), { message: /does not appear to be a git repository/ });
});
""")

append('machine/test/multi-repo-workspace.test.js', """
// The remote's default becomes dev; the clone's origin/HEAD, written at clone time, still says main.
function renameDefault(f, alias) {
  git(f[alias], 'remote', 'set-head', 'origin', 'main');
  const dev = addDev(f[alias]);
  git(path.join(f.root, `${alias}.git`), 'symbolic-ref', 'HEAD', 'refs/heads/dev');
  assert.equal(git(f[alias], 'symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  assert.notEqual(dev, git(f[alias], 'rev-parse', 'main'));
  return dev;
}

test('a lead start with no base is cut from the default the remote has now', async () => {
  const f = await fixture();
  try {
    const dev = renameDefault(f, 'a');
    const lead = await f.call('/v1/sessions', { name: 'wc-single-lead', role: 'lead', cli: 'claude', thread_id: 'single', token: 's', project: 'a', project_dir: f.a });
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    assert.equal(git(lead.body.worktree, 'rev-parse', 'HEAD'), dev);
    assert.deepEqual([lead.body.default_branch, lead.body.repository_default], ['dev', 'dev']);
  } finally { await f.close(); }
});

test('each member of a multi-repo lead start follows its own remote default', async () => {
  const f = await fixture();
  try {
    const dev = renameDefault(f, 'a');
    const lead = await f.start('lead', 'wc-test-lead');
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    const { a, b } = lead.body.repos;
    assert.equal(git(a.worktree, 'rev-parse', 'HEAD'), dev);
    assert.equal(git(b.worktree, 'rev-parse', 'HEAD'), git(f.b, 'rev-parse', 'main'));
    assert.deepEqual([a.default_branch, a.repository_default, b.default_branch, b.repository_default], ['dev', 'dev', 'main', 'main']);
  } finally { await f.close(); }
});
""")

rounds = 'machine/test/thread-round.test.js'
replace(rounds, "defaultBranch: async () => 'main', persistSessions", "startDefault: async () => 'main', persistSessions")
replace(rounds, "a.service.defaultBranch = async p => p === b.repo", "a.service.startDefault = async p => p === b.repo")
replace(rounds, "a.service.defaultBranch = async () => 'main';", "a.service.startDefault = async () => 'main';")
append(rounds, """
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
""")

app = 'viewer/test/app-new-thread.test.js'
replace(app, """  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'trunk', repository_default: 'trunk' });
  assert.equal(single.default_branch, 'main');
  assert.equal(single.repository_default, 'trunk');
""", """  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'trunk', repository_default: 'trunk' });
  assert.equal(single.default_branch, 'main');
  assert.equal(single.repository_default, 'main');
""")
append(app, """
test('through the real hub and machine, a renamed default is what a new thread records and a worker start keeps', { timeout: 90000 }, async (t) => {
  const { execFileSync } = require('node:child_process');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const context = await require('./helpers/real-machine.js').setupRealMachine();
  t.after(() => context.close());
  context.instance.config.hub_url = context.server.url;
  const project = context.project;
  git(project, 'remote', 'set-head', 'origin', 'main');
  git(project, 'checkout', '-q', '-b', 'dev', 'main');
  git(project, 'commit', '-q', '--allow-empty', '-m', 'dev');
  git(project, 'push', '-q', 'origin', 'dev');
  git(project, 'checkout', '-q', 'main');
  git(path.join(context.root, 'origin.git'), 'symbolic-ref', 'HEAD', 'refs/heads/dev');
  assert.equal(git(project, 'symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  const made = await api(context, '/threads', { method: 'POST', body: { project, cli: 'claude', message: 'go' }, timeoutMs: 40000 });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const listed = await api(context, `/branches?machine=hub&project=${encodeURIComponent(project)}`, { timeoutMs: 40000 });
  assert.equal(listed.body.default, 'dev', JSON.stringify(listed.body));
  const read = async () => JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.body.id}.json`), 'utf8'));
  const bases = record => [record.default_branch, record.repository_default];
  assert.deepEqual(bases(await read()), ['dev', 'dev']);
  const lead = Object.values(context.instance.sessions).find(session => session.thread_id === made.body.id);
  const start = async (caller, role) => {
    const response = await fetch(`http://127.0.0.1:${context.machine.port}/v1/agent/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': caller.token },
      body: JSON.stringify({ action: 'start', role, attempt_id: `${role}-one` }),
      signal: AbortSignal.timeout(40000),
    });
    const answer = await response.json();
    assert.equal(response.status, 200, `${role}: ${JSON.stringify(answer)}`);
    return context.instance.sessions[answer.session.name];
  };
  const builder = await start(lead, 'sub-lead');
  const worker = await start(builder, 'worker');
  assert.equal(worker.repository_default, 'main', 'the worker reports the clone value');
  assert.deepEqual(bases(await read()), ['dev', 'dev']);
});
""")

for path, text in files.items():
    open(path, 'w', encoding='utf-8').write(text)
print('applied', len(files), 'files')

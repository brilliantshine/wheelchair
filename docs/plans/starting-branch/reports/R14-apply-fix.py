#!/usr/bin/env python3
# Run from the repository root, BEFORE R14-apply.py: corrects that script and R14-tests.js.
import pathlib


def rep(f, old, new, count=1):
    p = pathlib.Path(f)
    t = p.read_text()
    assert t.count(old) == count, (old, t.count(old))
    p.write_text(t.replace(old, new))


a = 'docs/plans/starting-branch/reports/R14-apply.py'
rep(a, '''// What is stopped in the checkout `cwd`, with the commits of its two sides, or null. A stopped switch
// stays one until `--continue` or `--abort`, also once a commit has ended its cherry-pick.
''', '''// What git has stopped in the checkout `cwd`, with the commits of its two sides, or null. A switch
// stops in a cherry-pick.
''')
rep(a, '''  if (rec?.step === 'conflicts' && path.resolve(rec.worktree) === path.resolve(cwd)) return { what: 'a switch', sides: [rec.base, rec.before] };
  const pick = marker(cwd, 'CHERRY_PICK_HEAD');
  return pick ? { what: 'a cherry-pick', sides: ['HEAD', pick] } : null;
''', '''  const pick = marker(cwd, 'CHERRY_PICK_HEAD');
  if (!pick) return null;
  const switching = rec?.step === 'conflicts' && path.resolve(rec.worktree) === path.resolve(cwd);
  return { what: switching ? 'a switch' : 'a cherry-pick', sides: ['HEAD', pick] };
''')
rep(a, '''  const files = paths.filter(name => isFile(cwd, String(name)));
  const named = [...new Set(files.map(name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/')))];
''', '''  const inCheckout = name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/');
  const files = paths.filter(name => isFile(cwd, String(name)));
  const named = [...new Set(files.map(inCheckout))];
''')
rep(a, '''    // What is staged already and is not about to be replaced is judged as it is.
''', '''    // What is staged already and is not about to be replaced is judged as it is. A file that was moved
    // away from a path of this commit is about to leave the index.
    const inside = new Set([...under, ...others.map(inCheckout)]);
''')
rep(a, '''      ...broken(list, sides, index.entries).filter(name => !all.includes(name))])];''',
    '''      ...broken(list, sides, index.entries).filter(name => !all.includes(name) && !(inside.has(name) && !isFile(cwd, name)))])];''')
rep(a, '''    forced = all.filter(name => !bad.has(name) && !index.all.has(name));''', '''    // Added with `-f`: git's own rules may ignore a path a side holds.
    forced = all.filter(name => !bad.has(name) && (named.includes(name) || !index.all.has(name)));''')
rep(a, '''  if (files.length) {
    result = command('git', add(files), { cwd });''', '''  const plain = files.filter(name => !forced.includes(inCheckout(name)));
  if (plain.length) {
    result = command('git', add(plain), { cwd });''')
rep(a, '''tests = pathlib.Path(__file__)''', """# A hand-staged file now refuses a commit made while stopped, where it used to be unstaged.
replace('machine/test/base-switch.test.js', r'''  // Git refuses a partial commit during a cherry-pick; the staging has happened.
  assert.equal((await commitPaths(f, ['conf'])).ok, false);
  write(f.worktree, { 'a.txt': 'one\\nboth\\nthree\\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
''', r'''  await refusedCommit(f, ['conf'], neither('conf/local.log', 'a switch'));
  // Moved out of the way, the commit of its folder takes it out of the index. Git itself then refuses a
  // partial commit during a cherry-pick; the staging has happened.
  const away = path.join(path.dirname(f.repo), 'moved.log');
  fs.renameSync(path.join(f.worktree, 'conf/local.log'), away);
  const staging = await commitPaths(f, ['conf']);
  assert.equal(staging.ok, false);
  assert.match(staging.stderr, /cherry-pick/);
  assert.equal(stagedNames(f.worktree).includes('conf/local.log'), false);
  write(f.worktree, { 'a.txt': 'one\\nboth\\nthree\\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  fs.renameSync(away, path.join(f.worktree, 'conf/local.log'));
''')

tests = pathlib.Path(__file__)""")

t = 'docs/plans/starting-branch/reports/R14-tests.js'
# Raw, as a push is refused while a switch is pending; `to` is the branch on GitHub.
rep(t, "if (pushed) await pushesByGit(f);", "// Raw, as a push is refused while a switch is pending.\n  if (pushed) run(f.worktree, 'push', '-q', 'origin', BRANCH);")
rep(t, "publish(f, { 'conf/local.log': 'shared\\n' });\n  await workerBefore", "publish(f, { 'conf/local.log': 'shared\\n' }, options?.branch);\n  await workerBefore")
# GitHub's branch of the thread never holds it, so the pending switch's `check` reads what it last saw.
rep(t, "'published, deleted and pushed': f => publishedThenDeleted(f, { pushed: true }),", "'published on another branch, then deleted': f => publishedThenDeleted(f, { branch: 'shared' }),")
rep(t, "'.env, conf/local.log, out/base.txt' : 'out/base.txt'", "'out/base.txt, .env, conf/local.log' : 'out/base.txt'", 2)
rep(t, "run(f.other, 'update-index', '--chmod=+x', 'out/tool.sh');\n    run(f.other, 'commit', '-q', '-m', 'executable');",
    "fs.chmodSync(path.join(f.other, 'out/tool.sh'), 0o755);\n    run(f.other, 'commit', '-q', '-am', 'executable');")
rep(t, "    // The repository's own rules ignore the folder too.\n    fs.appendFileSync",
    "    // By name, the repository's own rules ignore the folder too.\n    if (paths.length > 2) fs.appendFileSync")

#!/usr/bin/env python3
# Applies R9. Run once from the repository root.
import pathlib
import re


def edit(path, *pairs):
    file = pathlib.Path(path)
    text = file.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (path, text.count(old), old)
        text = text.replace(old, new)
    file.write_text(text)


SWITCH = 'machine/lib/base-switch.js'
before = len(pathlib.Path(SWITCH).read_text().splitlines())

edit(SWITCH,
     (r'''// Stages the paths a session of member `key` names''', r'''// Takes out of the index the kept-out files staged under `paths` (anywhere, when there are none) that
// `HEAD` does not hold. They stay on disk. Answers `{ok, held}` with their names, or git's failure.
function unstageKept(rec, cwd, paths, command) {
  const staged = command('git', ['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...paths], { cwd, maxBuffer: MANY });
  if (!staged.ok) return staged;
  // A merge or pick under way brings files of its own, which are not from this disk.
  const arriving = name => ['MERGE_HEAD', 'CHERRY_PICK_HEAD'].some(ref => command('git', ['cat-file', '-e', `${ref}:${name}`], { cwd }).ok);
  const held = names(staged.stdout).filter(name => keptOut(rec, name) && !arriving(name));
  if (held.length) {
    const removed = command('git', ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...held], { cwd });
    if (!removed.ok) return removed;
  }
  return { ok: true, held };
}

// How a round start's save of member `key`, checked out at `cwd`, runs git: what `stage` keeps out of
// a folder is kept out here too, once anything of it staged by hand is out of the index. `command` is
// the synchronous runner. Answers `{ok, git}`, or git's failure.
function savingGit(service, id, key, cwd, { command }) {
  const git = args => command('git', ['-C', cwd, ...args]);
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec).filter(entry => !(rec.named || []).includes(entry));
  if (!list.length || path.resolve(rec.worktree) !== path.resolve(cwd)) return { ok: true, git };
  const unstaged = unstageKept(rec, cwd, [], command);
  if (!unstaged.ok) return unstaged;
  return { ok: true, git: args => keepingIgnored(command, cwd, list, scratchFile(service, id, 'exclude'), args) };
}

// Stages the paths a session of member `key` names'''),
     (r'''    const listing = args => command('git', args, { cwd, maxBuffer: MANY });
    const staged = listing(['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...others]);
    if (!staged.ok) return staged;
    const untracked = listing(['ls-files', '-o', '--exclude-standard', '-z', '--', ...others]);
    if (!untracked.ok) return untracked;
    // A merge or pick under way brings files of its own, which are not from this disk.
    const arriving = name => ['MERGE_HEAD', 'CHERRY_PICK_HEAD'].some(ref => command('git', ['cat-file', '-e', `${ref}:${name}`], { cwd }).ok);
    const held = names(staged.stdout).filter(name => keptOut(rec, name) && !arriving(name));
    if (held.length) {
      const removed = command('git', ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...held], { cwd });
      if (!removed.ok) return removed;
    }
    skipped = [...new Set([...names(untracked.stdout).filter(name => keptOut(rec, name)), ...held])];
''', r'''    const untracked = command('git', ['ls-files', '-o', '--exclude-standard', '-z', '--', ...others], { cwd, maxBuffer: MANY });
    if (!untracked.ok) return untracked;
    const unstaged = unstageKept(rec, cwd, others, command);
    if (!unstaged.ok) return unstaged;
    skipped = [...new Set([...names(untracked.stdout).filter(name => keptOut(rec, name)), ...unstaged.held])];
'''),
     (r'''Commit one by name if it should be published.\n`''', r'''Committing one by name will publish it: do that only for a file that is meant to be shared.\n`'''),
     (r"""'log', '-z', '--format=', '--name-only', '--no-renames',""", r"""'log', '-z', '--format=%x01%h', '--name-only', '--no-renames',"""),
     (r'''  const found = [...new Set(names(result.stdout).filter(name => keptOut(rec, name)))];
  if (!found.length) return null;
  const [were, they, them] = found.length === 1 ? ['was', 'it', 'it'] : ['were', 'they', 'them'];
  return `these commits add ${shown(found)}, which ${were} ignored before the switch. If ${they} should be published, commit ${them} by name first (git may answer that there is nothing to commit; push again all the same); otherwise take ${them} out of those commits`;
}''', r'''  // Each name with the oldest commit that adds it. A commit's hash is followed by its names.
  const found = new Map();
  let commit, first;
  for (const token of names(result.stdout)) {
    if (token.startsWith('\x01')) { commit = token.slice(1); first = true; continue; }
    const name = first ? token.replace(/^\n/, '') : token;
    first = false;
    if (keptOut(rec, name)) found.set(name, commit);
  }
  if (!found.size) return null;
  const files = shown([...found].map(([name, sha]) => `${name} (commit ${sha})`));
  const member = key === 'primary' ? '' : ` --repo ${key}`;
  // Agents cannot rewrite history, so only a switch done again drops a commit.
  const otherwise = DONE.includes(rec.step) ? 'stop and ask the user'
    : `run \`wc.js session switch-base --abort${member}\`, then \`wc.js session switch-base ${rec.to}${member}\` to switch again`;
  return `these commits add ${files}, which ${found.size === 1 ? 'was' : 'were'} ignored before the switch. Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise ${otherwise}`;
}'''),
     ('guardRound, stage, publishRefusal, pushRefusal };', 'guardRound, stage, savingGit, publishRefusal, pushRefusal };'))

edit('machine/lib/thread-round.js',
     (r'''        const status = git(m.worktree, 'status', '--porcelain', '--untracked-files=all');
''', r'''        // What a base switch keeps out is not unsaved work.
        const saving = require('./base-switch').savingGit(service, input.thread_id, m.alias, m.worktree, { command });
        if (!saving.ok) return refuse('status failed');
        const status = await saving.git(['status', '--porcelain', '--untracked-files=all']);
'''),
     (r'''          const lists = [['diff', '--no-renames', '--name-only', '-z', '--cached', '--diff-filter=u'], ['diff', '--no-renames', '--name-only', '-z'], ['ls-files', '-z', '--others', '--exclude-standard']]
            .map(list => git(m.worktree, ...list));
''', r'''          const lists = [git(m.worktree, 'diff', '--no-renames', '--name-only', '-z', '--cached', '--diff-filter=u'), git(m.worktree, 'diff', '--no-renames', '--name-only', '-z'),
            await saving.git(['ls-files', '-z', '--others', '--exclude-standard'])];
'''),
     ("if (!git(m.worktree, 'add', '-A').ok || !commit(subject))", "if (!(await saving.git(['add', '-A'])).ok || !commit(subject))"))

edit('machine/API.md',
     ('and the output names what was left out (ten at most, then how many more).',
      'and the output names what was left out (ten at most, then how many more) and says that committing one by name publishes it.'),
     ('`check` with `commit` and `push` refuse (`ignored_file`, naming the files) when a commit on no `origin` branch adds a listed file.',
      '`check` with `commit` and `push` refuse (`ignored_file`) when a commit on no `origin` branch adds a listed file. The reason names each file with the short hash of a commit that adds it (ten at most, then how many more), says that committing a file by name publishes it, and says what to do otherwise: abort and switch again while the switch is under way, ask the user once it is finished. `git` `push` and the handoff pushes give the same text.'),
     ('a staged version that differs from its file in a commit of its own.',
      'a staged version that differs from its file in a commit of its own. After a base switch, a file ignored before it and not committed by name is not unsaved work: it is never committed and stays on disk, and one staged by hand is taken out of the index.'))

edit('protocol/app/lead.md',
     ('If someone moved the remote branch, abort, merge their commits and switch again.\n',
      'If someone moved the remote branch, abort, merge their commits and switch again. A push (`--finish` or `wc.js git push`) or a handoff is refused when a commit adds a file that was ignored before the switch. Committing such a file by name publishes it: do that only for a file meant to be shared, and never name a private file to get past the refusal. For a private file, run `--abort` and switch again while the switch is pending; after a finished switch, stop and ask the user.\n'))

edit('viewer/test/protocol-rules.test.js',
     ("test('thread base rules name command syntax and define the base once', () => {",
      r"""test('lead.md says what a publish refused after a switch allows', () => {
  const section = read('lead').match(/^## Switching the base branch\n([\s\S]*?)(?=^## )/m)[1];
  for (const part of ['`--finish` or `wc.js git push`) or a handoff is refused', 'Committing such a file by name publishes it',
    'never name a private file to get past the refusal', 'run `--abort` and switch again while the switch is pending',
    'after a finished switch, stop and ask the user']) assert.ok(section.includes(part), part);
});

test('thread base rules name command syntax and define the base once', () => {"""))

edit('viewer/test/app-base-switch.test.js',
     (r'''  const result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /^The push did not happen: these commits add \.env, which was ignored before the switch\..*take it out of those commits\. The switch is still pending/);
''', r'''  const added = f.git('log', '-1', '--format=%h');
  const result = await f.finish();
  assert.equal(result.ok, false);
  assert.equal(result.message, `The push did not happen: these commits add .env (commit ${added}), which was ignored before the switch. Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise run \`wc.js session switch-base --abort\`, then \`wc.js session switch-base main\` to switch again. The switch is still pending; fix that and run \`wc.js session switch-base --finish <commit>\` again.`);
'''))

TESTS = 'machine/test/base-switch.test.js'
edit(TESTS,
     ("const { execFileSync } = require('node:child_process');", "const { execFileSync, spawnSync } = require('node:child_process');"),
     (r'''const LEFT_OUT = 'Left out of the commit because they were ignored before the switch: ';
''', r'''const LEFT_OUT = 'Left out of the commit because they were ignored before the switch: ';
const NAMING = 'Committing one by name will publish it: do that only for a file that is meant to be shared.';
const ABORT = 'run `wc.js session switch-base --abort`, then `wc.js session switch-base main` to switch again';
const ASK = 'stop and ask the user';
const refusalOf = (files, were, otherwise) => `these commits add ${files}, which ${were} ignored before the switch. Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise ${otherwise}`;
const short = f => run(f.worktree, 'log', '-1', '--format=%h');
'''),
     (r'''      assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. `), result.stdout);''',
      r'''      assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. ${NAMING}\n`), result.stdout);'''),
     (r'''answer.reason.startsWith(`these commits add ${name}, which was ignored before the switch.`)''',
      r'''answer.reason.startsWith(`these commits add ${name} (commit `)'''),
     (r'''  rawCommit(f, 'conf/local.log');
  run(f.worktree, 'checkout', '-q', BRANCH);
  const worktree''', r'''  rawCommit(f, 'conf/local.log');
  const expected = refusalOf(`conf/local.log (commit ${short(f)})`, 'was', ASK);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const worktree'''),
     (r'''    assert.match(result.stderr, /^these commits add conf\/local\.log, which was ignored before the switch\./);''',
      r'''    assert.equal(result.stderr, `${expected}.\n`);'''),
     (r'''  assert.match(reply.error, /these commits add conf\/local\.log/);
  await assert.rejects(f.m.handoffAction(input, f.repo), /these commits add conf\/local\.log/);''',
      r'''  const expected = refusalOf(`conf/local.log (commit ${short(f)})`, 'was', ASK);
  assert.equal(reply.error, expected);
  await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });'''),
     (r'''test('after a finished switch, git push refuses''', r'''test('a publish refused while the switch is pending says to abort and switch again, which gets the push through', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, 'conf/app.txt', 'conf/local.log');
  const added = short(f);
  run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
  run(f.worktree, 'commit', '-q', '-m', 'take it out');
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.equal(answer.reason, refusalOf(`conf/local.log (commit ${added})`, 'was', ABORT));
  }
  assert.equal((await f.call('abort')).outcome, 'aborted');
  const again = await f.call('start', { operation: 'op2' });
  assert.equal(again.outcome, 'moved', JSON.stringify(again));
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('the refusal names each file with a commit that adds it, ten at most', async () => {
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  const many = Array.from({ length: 12 }, (_, n) => `conf/m${n + 10}.log`);
  write(f.worktree, { ...IGNORED, ...Object.fromEntries(many.map(name => [name, 'x\n'])) });
  assert.equal((await f.call('start')).outcome, 'moved');
  rawCommit(f, '.env');
  const env = short(f);
  rawCommit(f, 'conf/local.log');
  const log = short(f);
  const reason = async () => (await f.call('push', { commit: f.head() })).reason;
  assert.equal(await reason(), refusalOf(`conf/local.log (commit ${log}), .env (commit ${env})`, 'were', ABORT));
  rawCommit(f, ...many);
  const rest = short(f);
  assert.equal(await reason(), refusalOf(`${many.slice(0, 10).map(name => `${name} (commit ${rest})`).join(', ')} and 4 more`, 'were', ABORT));
});

// A round start as the hub asks for it, on the checkout the switch moved.
const commandSync = (program, args, options = {}) => {
  const result = spawnSync(program, args, { ...options, encoding: 'utf8' });
  return { ok: result.status === 0, status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
};
const NEXT = `wc/next-r2/${ID}`;
async function newRound(f) {
  const result = await require('../lib/thread-round').startRound(f.m, { operation: 'round', thread_id: ID, n: 2, from: BRANCH, to: NEXT,
    project: f.repo, slug: null, heads: { primary: f.head() } }, { command: commandSync, commandAsync });
  assert.equal(result.outcome, 'finished', JSON.stringify(result));
  assert.equal(f.branch(), NEXT);
  return result.receipt.members[0];
}

test('a new round after a finished switch saves real work and leaves what was ignored before it on disk', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  write(f.worktree, { 'new.txt': 'new\n' });
  run(f.worktree, 'add', '--', 'conf/local.log');
  const tip = f.head();
  const member = await newRound(f);
  assert.deepEqual(run(f.worktree, 'diff', '--name-only', tip, member.saved).split('\n'), ['conf/app.txt', 'new.txt']);
  assert.deepEqual(member.left_over, [member.saved]);
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

test('a new round with nothing unsaved but what was ignored before the switch makes no saved commit', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  write(f.worktree, { 'conf/app.txt': 'app\n' });
  run(f.worktree, 'add', '--', 'conf/local.log', '.env');
  const tip = f.head();
  const member = await newRound(f);
  assert.deepEqual([member.saved, member.left_over, member.tip], [null, [], tip]);
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

test('after a finished switch, git push refuses'''))

# The guide cites line ranges of the switch module; every change above sits before the first of them.
shift = len(pathlib.Path(SWITCH).read_text().splitlines()) - before
lines = pathlib.Path(SWITCH).read_text().splitlines()


def block(path, start):
    text = pathlib.Path(path).read_text().splitlines()
    first = next(i for i, line in enumerate(text) if start in line)
    last = next(i for i in range(first, len(text)) if text[i] == '}')
    return f'`{path}:{first + 1}-{last + 1}`'


rounds = pathlib.Path('machine/lib/thread-round.js').read_text().splitlines()
first = next(i for i, line in enumerate(rounds) if 'What a base switch keeps out' in line) + 1
last = next(i for i, line in enumerate(rounds) if "saving.git(['add', '-A'])" in line) + 1
cites = ', '.join([block(SWITCH, 'async function publishRefusal'), block(SWITCH, 'function savingGit'),
                   f'`machine/lib/thread-round.js:{first}-{last}`'])

GUIDE = 'docs/guide/threads.md'
edit(GUIDE,
     ('Files the old branch ignored, such as a `.env`, stay in the checkout and are never committed or backed up.',
      'Files that only the old branch ignored, such as a `.env`, stay in the checkout through the switch and later new rounds, are not backed up, and are committed or published only if one is committed by name, which is meant only for a file you want to share.'))
guide = pathlib.Path(GUIDE).read_text()
source = next(line for line in guide.splitlines() if line.startswith('Source: `protocol/app/lead.md:114-129`'))
moved = re.sub(r'(machine/lib/base-switch\.js):(\d+)-(\d+)', lambda m: f'{m[1]}:{int(m[2]) + shift}-{int(m[3]) + shift}', source)
edit(GUIDE, (source + '\n', f'{moved}, {cites}\n'))

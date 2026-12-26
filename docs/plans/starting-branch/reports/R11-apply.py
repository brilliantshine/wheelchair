#!/usr/bin/env python3
"""Applies task R11 by exact replacement. Run from the repository root."""
import pathlib

EDITS = {}


def edit(path, old, new):
    EDITS.setdefault(path, []).append((old, new))


LIB = 'machine/lib/base-switch.js'

edit(LIB, """  // Read again: the commit command saves names while a step runs, and a later change of base keeps them.
  const journal = read(service, id);
  const named = [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
  if (named.length) rec.named = named;
""", """  const journal = read(service, id);
  // A switch being undone (`end`) takes back the names given during it. Otherwise the names on disk
  // are read again: the commit command saves them while a step runs, and a later change of base keeps them.
  const named = rec.end ? rec.named_before || []
    : [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
  if (named.length) rec.named = named;
  else delete rec.named;
""")

edit(LIB, """// does, with `note` naming what was left out. Naming a file is a deliberate choice and is remembered;
// a folder or pattern leaves out what a switch of that checkout keeps out, also when staged already.
// `command` is the synchronous runner, so no other request comes between this and the commit.
""", """// does, with `note` naming what was left out. Naming a file is a deliberate choice: the caller runs
// `record`, when there is one, once its commit is done, and the name is remembered if the tip then
// holds the file. A folder or pattern leaves out what a switch of that checkout keeps out, also when
// staged already. `command` is the synchronous runner, so no other request comes between this and the commit.
""")

edit(LIB, """  if (chosen.length) {
    rec.named = [...new Set([...(rec.named || []), ...chosen])];
    write(service, id, journal);
  }
  // Only the checkout that moved holds the files ignored before it did.
""", """  // For this command they count as named already.
  if (chosen.length) rec.named = [...new Set([...(rec.named || []), ...chosen])];
  const record = () => {
    const held = chosen.filter(name => command('git', ['cat-file', '-e', `HEAD:${name}`], { cwd }).ok);
    if (!held.length) return;
    const now = read(service, id);
    now.members[key].named = [...new Set([...(now.members[key].named || []), ...held])];
    write(service, id, now);
  };
  const staged = await stageListed(service, id, rec, cwd, paths, files, list, command);
  return { ...staged, record };
}

// `stage` for a checkout with a saved list: `files` are the paths that name one.
async function stageListed(service, id, rec, cwd, paths, files, list, command) {
  const add = items => ['add', '--', ...items];
  // Only the checkout that moved holds the files ignored before it did.
""")

edit(LIB, """        ...(saved?.named ? { named: saved.named } : {}) };
""", """        named_before: saved?.named || [], ...(saved?.named ? { named: saved.named } : {}) };
""")

SERVICE = 'machine/service.js'

edit(SERVICE, """    let note = '';
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
    }
""", """    let note = '', recordNamed;
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
      recordNamed = result.record;
    }
""")

edit(SERVICE, """      result = run('git', [...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging ? [] : ['--', ...input.paths])]);
    }
""", """      result = run('git', [...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging ? [] : ['--', ...input.paths])]);
    }
    // Whatever git answered: the base switch decides by what the tip holds now.
    recordNamed?.();
""")

API = 'machine/API.md'

edit(API, "A later switch keeps the names committed by name.",
     "A later switch keeps the names committed by name. A switch that is undone (`aborted`, `contained` or a replay that could not run) puts the saved names back as they were when it began, so a name given during it is gone.")

edit(API, "A path that is an existing listed file is committed as named, and the name is saved for the member, also when git finds nothing to commit; from then on",
     "A path that is an existing listed file is committed as named. Once the command is done, the name is saved for the member only if the checkout's `HEAD` holds that file, also when git found nothing to commit; from then on")

TEST = 'machine/test/base-switch.test.js'

# A raw commit already holds the file: the answer, `check` and the push.
edit(TEST, """    assert.equal(named.ok, removed, 'a file already committed leaves nothing to commit');
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
""", """    assert.equal(named.ok, removed, 'a file already committed leaves nothing to commit');
    if (!removed) assert.match(named.stdout, /nothing|no changes/);
    assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
""")

NEW_TESTS = r"""
// A commit of the whole checkout that leaves `.env` out, on disk, and says so.
async function leavesOutEnv(f, expected) {
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, result.stderr);
  assert.deepEqual(changed(f), expected);
  const note = result.stdout.split(LEFT_OUT)[1] || '';
  assert.match(note.split('. Committing')[0], /(^|, )\.env(,|$)/, result.stdout);
  onDisk(f);
}
// A second switch, a commit of the checkout and the push: GitHub gets no listed file.
async function switchAgainAndPublish(f, conflict) {
  const next = (action, extra = {}) => f.call(action, { operation: 'op2', ...extra });
  let moved = await next('start');
  if (conflict) {
    assert.equal(moved.outcome, 'conflicts', JSON.stringify(moved));
    write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
    moved = await next('continue');
  }
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  await leavesOutEnv(f, ['conf/app.txt']);
  assert.deepEqual(await next('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), []);
}
async function newRoundAndPublish(f) {
  await newRound(f, { bases: { primary: 'main' } });
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  await leavesOutEnv(f, ['conf/app.txt']);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), []);
}
const abortsSwitch = async f => {
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
};
// `.env` committed by name while a switch is under way.
async function namedDuringSwitch(conflict) {
  if (!conflict) {
    const f = await movedWithIgnored();
    assert.deepEqual(await committed(f, ['.env']), ['.env']);
    return f;
  }
  const f = fixture(); ignoredConflict(f);
  assert.equal((await f.call('start')).outcome, 'conflicts');
  // Git refuses a partial commit during a cherry-pick, so this names nothing.
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  assert.equal(records(f).primary.named, undefined);
  // Once the pick is finished by hand, the name takes.
  run(f.worktree, 'rm', '-q', '--cached', '.env');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  return f;
}

for (const conflict of [false, true]) {
  const from = conflict ? 'a conflict stop' : 'a finished move';
  test(`an abort from ${from} takes back a name given during the switch, also for the next switch`, async () => {
    const f = await namedDuringSwitch(conflict);
    await abortsSwitch(f);
    await switchAgainAndPublish(f, conflict);
  });

  test(`an abort from ${from} takes back a name given during the switch, also for a new round`, async () => {
    const f = await namedDuringSwitch(conflict);
    await abortsSwitch(f);
    await newRoundAndPublish(f);
  });
}

test('a naming that commits nothing, for a file the tip does not hold, gives no permission', async () => {
  const f = await movedWithIgnored();
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  fs.rmSync(hook);
  await leavesOutEnv(f, ['conf/app.txt']);
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), []);
});

test('an abort takes back the naming of a file a raw commit held', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, '.env');
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  await abortsSwitch(f);
  await switchAgainAndPublish(f, false);
});

// `.env` named after an earlier switch or round; `f.next` switches from main to `rel`.
async function namedEarlier(earlier) {
  if (earlier === 'switch') {
    const f = await finishedThen('rel');
    assert.deepEqual(await committed(f, ['.env']), ['.env']);
    return f;
  }
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  return f;
}

test('a file named in an earlier switch or round stays accepted after an abort and a further switch', async () => {
  for (const earlier of ['switch', 'round']) {
    const f = await namedEarlier(earlier);
    assert.equal((await f.next('start')).outcome, 'moved', earlier);
    assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
    assert.equal((await f.next('abort')).outcome, 'aborted', earlier);
    assert.deepEqual(records(f).primary.named, ['.env'], earlier);
    const further = (action, extra = {}) => f.next(action, { operation: 'op3', ...extra });
    assert.equal((await further('start')).outcome, 'moved', earlier);
    write(f.worktree, { '.env': 'shared\n', 'conf/app.txt': 'again\n' });
    assert.deepEqual(await committed(f, ['.']), ['.env', 'conf/app.txt'], earlier);
    assert.deepEqual(await further('push', { commit: f.head() }), { outcome: 'pushed' });
    assert.deepEqual(inHistory(f.bare), ['.env'], earlier);
  }
});

test('an abort interrupted after each saved step ends with the names the switch began with', async () => {
  for (const step of ['restoring', 'aborted']) {
    const f = await namedEarlier('switch');
    assert.equal((await f.next('start')).outcome, 'moved');
    assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
    await assert.rejects(f.next('abort', killAt(step).fault), /invalid|killed at/).catch(() => {});
  }
});
"""

# The last test above takes its fault through `call`'s third argument.
NEW_TESTS = NEW_TESTS[:NEW_TESTS.index("test('an abort interrupted after each saved step")] + r"""test('an abort interrupted after each saved step ends with the names the switch began with', async () => {
  for (const step of ['restoring', 'aborted']) {
    const f = await namedEarlier('switch');
    assert.equal((await f.next('start')).outcome, 'moved');
    assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
    const abort = deps => f.call('abort', { operation: 'op2', from_base: 'main', to_base: 'rel' }, deps);
    await assert.rejects(abort(killAt(step)), /killed at/);
    f.reboot();
    // The abort is not done yet, so this name is one given during the switch too.
    if (step === 'restoring') await commitPaths(f, ['out/x']);
    assert.equal((await abort()).outcome, 'aborted', step);
    assert.deepEqual(records(f).primary.named, ['.env'], step);
  }
});
"""

ANCHOR = "// A thread of two repositories; the lead's checkout of `a` is the fixture's.\n"
edit(TEST, ANCHOR, NEW_TESTS.lstrip('\n') + '\n' + ANCHOR)

for name, replacements in EDITS.items():
    path = pathlib.Path(name)
    text = path.read_text()
    for old, new in replacements:
        count = text.count(old)
        assert count == 1, f'{name}: {count} of {old[:80]!r}'
        text = text.replace(old, new)
    path.write_text(text)
    print('edited', name)

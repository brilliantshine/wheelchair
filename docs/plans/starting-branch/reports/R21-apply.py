#!/usr/bin/env python3
"""Applies R21. Run from the repository root; every old text must occur exactly once."""
import pathlib

def change(path, old, new):
    file = pathlib.Path(path)
    text = file.read_text()
    count = text.count(old)
    assert count == 1, f'{path}: {count} matches for {old[:90]!r}'
    file.write_text(text.replace(old, new))

SWITCH = 'machine/lib/base-switch.js'

# Lists of names go to git through a file, not the command line.
change(SWITCH, r"""  const tracked = async commit => names(await raw(['ls-tree', '-r', '-z', '--name-only', commit]));
""", r"""  const tracked = async commit => names(await raw(['ls-tree', '-r', '-z', '--name-only', commit]));
  // Runs git on `files`, which it reads from a file: there may be more than a command line holds.
  async function onPaths(args, files, extra) {
    const feed = scratchFile(service, id, 'paths');
    fs.writeFileSync(feed, files.map(name => `${name}\0`).join(''), { mode: 0o600 });
    try { await git(rec.worktree, ['--literal-pathspecs', ...args, `--pathspec-from-file=${feed}`, '--pathspec-file-nul'], extra); }
    finally { fs.rmSync(feed, { force: true }); }
  }
""")
change(SWITCH, r"""    if (staged.length) await git(rec.worktree, ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...staged], extra);
    return staged;""", r"""    if (staged.length) await onPaths(['rm', '--cached', '-q', '-f'], staged, extra);
    return staged;""")
change(SWITCH, r"""  async function looking(args, extra) {
    const result = await keepingIgnored(commandAsync, rec.worktree, atStart(), scratchFile""", r"""  async function looking(args, extra, list = atStart()) {
    const result = await keepingIgnored(commandAsync, rec.worktree, list, scratchFile""")
change(SWITCH, r"""      if (unmerged.length) await scratch(['--literal-pathspecs', 'add', '-A', '-f', '--', ...unmerged]);""",
       r"""      if (unmerged.length) await onPaths(['add', '-A', '-f'], unmerged, copy);""")
change(SWITCH, r"""        await scratch(['--literal-pathspecs', 'add', '-f', '--', ...overwritten]);""",
       r"""        await onPaths(['add', '-f'], overwritten, copy);""")
change(SWITCH, r"""        if (hidden.length) await scratch(['update-index', '--force-remove', '--', ...hidden]);""",
       r"""        if (hidden.length) await onPaths(['rm', '--cached', '-q', '-f'], hidden, copy);""")

# One call, however many files.
change(SWITCH, r"""    try {
      await git(rec.worktree, ['read-tree', content], copy);
      for (const [name] of files) {
        await git(rec.worktree, own.has(name) ? ['update-index', '--add', '--replace', '--cacheinfo', `${own.get(name).replace(' ', ',')},${name}`]
          : ['update-index', '--force-remove', '--', name], copy);
      }
      return await git(rec.worktree, ['write-tree'], copy);
    } finally { fs.rmSync(file, { force: true }); }""", r"""    const feed = scratchFile(service, id, 'paths');
    try {
      await git(rec.worktree, ['read-tree', content], copy);
      // Mode 0 takes a path out.
      fs.writeFileSync(feed, files.map(([name, entry]) => `${own.get(name) || `0 ${'0'.repeat(entry.split(' ')[1].length)}`}\t${name}\0`).join(''), { mode: 0o600 });
      const set = await commandAsync('sh', ['-c', 'exec git -C "$1" update-index -z --index-info < "$2"', 'sh', rec.worktree, feed], { env: env(copy), timeout: 120000 });
      if (!set.ok) throw new Error(set.stderr.trim() || 'git update-index failed');
      return await git(rec.worktree, ['write-tree'], copy);
    } finally { fs.rmSync(file, { force: true }); fs.rmSync(feed, { force: true }); }""")

# What the new base holds.
change(SWITCH, r"""  // The files only the old branch's rules take, among what was written during the switch: staged, on
  // disk, or added by its commits. A file either side tracks is an ordinary file. Git reads the rules,
  // from the old tip's `.gitignore` files alone in a scratch folder. Answers `{ok, stays, except}`,
  // the list entries and the files the old tip tracks under its folders, or `{ok: false, stderr}`.
  async function ignoredBefore(head, { staged, working }, old) {""", r"""  // The files the switch's own commits up to `head` add; what else it holds came with a base or from
  // GitHub.
  async function addedSince(head) {
    const added = await additions(commandAsync, rec.worktree, {}, { log: [head, '--not', rec.before, rec.base, '--remotes=origin'], all: true });
    if (!added.found) throw new Error(added.failed);
    return new Set(added.found.keys());
  }
  // The paths the new base holds in the checkout: what it tracked when the switch began, what `HEAD`
  // or an unfinished merge (`incoming`) has from a commit that is not the thread's own, and what the
  // merged part of the new base tracks, also where the thread added the path too. A path with
  // conflicts (`conflicted`) counts only as far as the first. `added` is what the thread's own
  // commits add.
  async function newBaseHolds(head) {
    const added = await addedSince(head), incoming = marker(rec.worktree, 'MERGE_HEAD');
    const holds = new Set();
    const tip = await rev(`refs/remotes/origin/${rec.to}`);
    for (const side of incoming ? [head, incoming] : [head]) {
      const own = side === head ? added : await addedSince(side);
      for (const name of await tracked(side)) if (!own.has(name)) holds.add(name);
      const merged = tip ? await tryGit(rec.worktree, ['merge-base', '--all', side, tip]) : null;
      // Exit 1: they share no commit.
      if (merged && !merged.ok && merged.status !== 1) throw new Error(merged.stderr.trim() || 'git merge-base failed');
      for (const commit of merged?.ok ? shaLines(merged.stdout) : []) for (const name of await tracked(commit)) holds.add(name);
    }
    const conflicted = new Set(names(await raw(['diff', '--name-only', '-z', '--diff-filter=U'])));
    for (const name of conflicted) holds.delete(name);
    for (const name of await tracked(rec.base)) holds.add(name);
    return { holds, conflicted, added, incoming };
  }
  // What the old branch's rules ignore, or the list held already, among what was written during the
  // switch: staged, on disk, or added by its commits. A file the old tip tracks is an ordinary file.
  // Git reads the rules from the old tip's `.gitignore` files alone in a scratch folder. Answers
  // `{ok, stays, except, gone, both, incoming}`: the list entries for what the new base does not hold
  // and the files the old tip tracks under their folders; the files the new base holds, which leave
  // the checkout with it (`gone`), and those of them the thread's commits added too (`both`), which
  // stay listed. Or `{ok: false, stderr}`.
  async function ignoredBefore(head, { staged, working }, old) {""")
change(SWITCH, r"""      const added = await additions(commandAsync, rec.worktree, {}, { log: [head, '--not', rec.before, rec.base, '--remotes=origin'], all: true });
      if (!added.found) return { ok: false, stderr: added.failed };
      const onBase = new Set(await tracked(rec.base));
      const asked = [...new Set([...await tracked(staged), ...await tracked(working), ...added.found.keys()])]
        .filter(name => !oldSide.has(name) && !onBase.has(name));
      if (!asked.length) return { ok: true, stays: [], except: [] };""", r"""      const { holds, conflicted, added, incoming } = await newBaseHolds(head);
      const asked = [...new Set([...await tracked(staged), ...await tracked(working), ...added])]
        .filter(name => !oldSide.has(name));
      if (!asked.length) return { ok: true, stays: [], except: [], gone: [], both: [], incoming };""")
change(SWITCH, r"""      const stays = [...new Set(asked.flatMap(name => {
        const above = ancestors(name).find(part => taken.has(part));
        return above ? [`${above}/`] : taken.has(name) ? [name] : [];
      }))];
      return { ok: true, stays, except: old.filter(name => stays.some(entry => entry.endsWith('/') && name.startsWith(entry)) && !listed(atStart(), name)) };""", r"""      const entryOf = name => {
        const above = ancestors(name).find(part => taken.has(part));
        return above ? `${above}/` : taken.has(name) ? name : null;
      };
      const stays = [...new Set(asked.filter(name => !holds.has(name)).map(entryOf).filter(Boolean))];
      const held = asked.filter(name => holds.has(name) && !conflicted.has(name) && (entryOf(name) || listed(atStart(), name))).sort();
      return { ok: true, stays, except: old.filter(name => stays.some(entry => entry.endsWith('/') && name.startsWith(entry)) && !listed(atStart(), name)),
        gone: held.filter(name => !added.has(name)), both: held.filter(name => added.has(name)), incoming };""")

# Copies.
change(SWITCH, r"""  // `hidden` is copied too (see `snapshot`). The copies of `stays` are `in_checkout`: the restore
  // leaves those files where they are, unless the old branch `old` has something else at the path.
  async function setAside(head, { staged, working, hidden }, list, stays, old) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const only = async content => [...await entries(content)].filter(([name, entry]) => listed(list, name)
      && !entry.startsWith('160000') && entry !== own.get(name) && standing(sides, name, entry) !== 'edit');
    const inWorking = await only(working), inStaged = await only(staged);
    const disk = new Map(inWorking);""", r"""  // `hidden` is copied too (see `snapshot`). The copies of `stays` are `in_checkout`: the restore
  // leaves those files where they are, unless the old branch `old` has something else at the path.
  // What leaves with the new base (see `ignoredBefore`) is kept as `HEAD` has it: any other version
  // is copied, and of a file in `both` the one on disk is copied whatever it holds.
  async function setAside(head, { staged, working, hidden }, list, { stays, gone, both, incoming }, old) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const merged = incoming ? await entries(incoming) : new Map();
    const goes = new Set(gone), twice = new Set(both);
    // Of one tree: what is taken back to `HEAD`'s version, and what is copied.
    const split = async content => {
      const back = [], copied = [];
      for (const [name, entry] of await entries(content)) {
        if (entry.startsWith('160000')) continue;
        const differs = entry !== own.get(name);
        if (goes.has(name)) {
          if (!differs) continue;
          back.push([name, entry]);
          // What an unfinished merge brought is the new base's.
          if (entry !== merged.get(name)) copied.push([name, entry]);
        } else if (twice.has(name) || (differs && listed(list, name) && standing(sides, name, entry) !== 'edit')) {
          back.push([name, entry]);
          copied.push([name, entry]);
        }
      }
      return { back, copied };
    };
    const worked = await split(working), indexed = await split(staged);
    const inWorking = worked.copied, inStaged = indexed.copied;
    const disk = new Map(inWorking);""")
change(SWITCH, r"""    const inCheckout = onDiskItems.filter(item => listed(stays, item.name) && !replaced(item.name))""",
       r"""    const inCheckout = onDiskItems.filter(item => listed(stays, item.name) && !goes.has(item.name) && !twice.has(item.name) && !replaced(item.name))""")
change(SWITCH, r"""    return { staged: await asIn(own, staged, inStaged), working: await asIn(own, working, inWorking),""",
       r"""    return { staged: await asIn(own, staged, indexed.back), working: await asIn(own, working, worked.back),""")

# The restore.
change(SWITCH, r"""      const before = still ? { ok: true, stays: [], except: [] } : await ignoredBefore(head, seen, old);""",
       r"""      const before = still ? { ok: true, stays: [], except: [], gone: [], both: [] } : await ignoredBefore(head, seen, old);""")
change(SWITCH, r"""        withExcept([...new Set([...atStart(), ...before.stays])], except), withExcept(before.stays, except), old);""",
       r"""        withExcept([...new Set([...atStart(), ...before.stays])], except), { ...before, stays: withExcept(before.stays, except) }, old);""")
change(SWITCH, r"""      rec.restored = still ? rec.kept || [] : [...new Set([...(rec.ignored || []), ...now.ignored.flatMap(apart).filter(name => !oldSide.has(name)), ...before.stays])];
      rec.stays = before.stays;""", r"""      const gone = new Set(before.gone);
      rec.restored = still ? rec.kept || [] : [...new Set([...(rec.ignored || []),
        ...now.ignored.flatMap(apart).filter(name => !oldSide.has(name) && !gone.has(name)), ...before.stays, ...before.both])];
      rec.stays = before.stays;
      rec.leaving = [...before.gone, ...before.both];""")
change(SWITCH, r"""    // `-e` also beats a `!` rule of the new base.
    const stays = rec.stays || [];
    await looking(['clean', '-q', '-f', '-d', ...stays.flatMap(entry => ['-e', excluded(entry)])]);
    // So the reset leaves them on disk.
    await unstageIgnored(undefined, [], withExcept([...(rec.ignored || []), ...stays], rec.except));""", r"""    // What leaves with the new base is on no list while the checkout is cleaned and reset.
    const stays = rec.stays || [], leaving = new Set(rec.leaving);
    const keep = withExcept([...(rec.ignored || []), ...stays].filter(entry => !leaving.has(entry)), [...(rec.except || []), ...leaving]);
    // Git reads the list from a file. Only what a `!` rule of the new base takes in again is named
    // with `-e`, which alone beats such a rule.
    const again = names(await looking(['ls-files', '-z', '--others', '--exclude-standard'], undefined, keep)).filter(name => listed(keep, name));
    await looking(['clean', '-q', '-f', '-d', ...again.flatMap(name => ['-e', excluded(name)])], undefined, keep);
    // So the reset leaves them on disk.
    await unstageIgnored(undefined, [], keep);""")

# Sentences.
change('machine/API.md', "and tracked by neither side): these stay in the checkout, and `copies.in_checkout` names the copies whose file is still there (absent when none is).",
       "and tracked by neither side) and that the new base does not hold: these stay in the checkout, and `copies.in_checkout` names the copies whose file is still there (absent when none is). A path the old tip does not track, ignored by its rules or already listed, that the new base holds (it tracked it when the switch began, `HEAD` or an unfinished merge has it from a commit that is not the thread's own, or the merged part of `origin/<to_base>` tracks it) leaves the checkout with the new base instead. Any version staged or on disk other than `HEAD`'s is copied and is then only in the copy; an edit already committed stays in its commit. Where one of the thread's commits also added the path, it is listed, the answer names it in `protected`, and the version on disk is copied.")
change('docs/guide/threads.md', "A file the old branch ignores, such as a new `.env`, also stays in the checkout; a private version of a file the old branch tracks is then only in the copy.",
       "A file the old branch ignores, such as a new `.env`, also stays in the checkout. Where the new branch has a file at that path, it leaves with the new branch, and whatever was written over it is then only in the copy. A private version of a file the old branch tracks is also only in the copy.")

exec(pathlib.Path(__file__).with_name('R21-apply-tests.py').read_text())

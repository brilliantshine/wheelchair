M = 'machine/lib/base-switch.js'

edit(M, (r"""  // What was ignored when the switch began stays ignored for the whole switch, whichever base is
  // checked out. Every command that looks at untracked files runs through here.
""", r"""  // The rule for files that are not plainly committed. What was ignored when the switch began stays
  // on disk through everything and goes into no commit and no ref, whichever base is checked out and
  // even if it is staged meanwhile. `continue` commits the conflicted files, edits and deletions of
  // tracked files and what else the lead staged. `abort` removes or overwrites nothing that it has not
  // first saved at `after`.
  const wasIgnored = name => (rec.ignored || []).some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
  const tracked = async commit => names(await raw(['ls-tree', '-r', '-z', '--name-only', commit]));
  // Takes files ignored at the start out of an index, never off the disk. Answers their names.
  async function unstageIgnored(extra) {
    const onBase = new Set(await tracked(rec.base));
    const staged = [...new Set(names(await raw(['ls-files', '-z'], extra)))].filter(name => wasIgnored(name) && !onBase.has(name));
    if (staged.length) await git(rec.worktree, ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...staged], extra);
    return staged;
  }
  const isFile = name => {
    try { return !fs.lstatSync(path.join(rec.worktree, name)).isDirectory(); }
    catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; }
  };
  // Every command that looks at untracked files runs through here.
"""))

edit(M, (r"""  const dirty = async () => Boolean((await keepingIgnored(['status', '--porcelain', '--untracked-files=all'])).trim());
""", r"""  // A file ignored at the start and staged since is not part of the change.
  const dirty = async () => names(await keepingIgnored(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
    .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));
"""))

edit(M, (r"""  // the checkout, worked out on a copy of its index.
""", r"""  // the checkout, worked out on a copy of its index. Files ignored at the start are in neither.
"""), (r"""      const staged = await scratch(['write-tree']);
      await keepingIgnored(['add', '-A'], copy);
""", r"""      await unstageIgnored(copy);
      const staged = await scratch(['write-tree']);
      // A path the old tip tracks and this index lacks is overwritten by checking the old branch out,
      // also when the new base ignores what was written there.
      const indexed = new Set(names(await raw(['ls-files', '-z'], copy)));
      const overwritten = (await tracked(rec.before)).filter(name => !indexed.has(name) && isFile(name));
      if (overwritten.length) await scratch(['--literal-pathspecs', 'add', '-f', '--', ...overwritten]);
      await keepingIgnored(['add', '-A'], copy);
"""))

edit(M, (r"""    // A file ignored at the start and added since stays on disk.
    const wasIgnored = name => (rec.ignored || []).some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
    const onBase = new Set(names(await raw(['ls-tree', '-r', '-z', '--name-only', rec.base])));
    const added = names(await raw(['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', rec.before]))
      .filter(name => wasIgnored(name) && !onBase.has(name));
    if (added.length) await here('--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...added);
""", r"""    // So the reset leaves them on disk.
    await unstageIgnored();
"""))

edit(M, (r"""    const resolved = await here('write-tree');
    const check = await tryGit(rec.worktree, ['--literal-pathspecs', 'diff', '--check', rec.base, resolved, '--', ...rec.files]);
""", r"""    const check = await tryGit(rec.worktree, ['--literal-pathspecs', 'diff', '--check', rec.base, await here('write-tree'), '--', ...rec.files]);
"""), (r"""    if (marked.length) return refused('conflict_markers', `conflict markers are left in ${marked.join(', ')}`, { files: marked });
""", r"""    if (marked.length) return refused('conflict_markers', `conflict markers are left in ${marked.join(', ')}`, { files: marked });
    const unstaged = await unstageIgnored();
    const resolved = await here('write-tree');
"""), (r"""    rec.untracked = names(await keepingIgnored(['ls-files', '-o', '--exclude-standard', '-z']));
""", r"""    // A wholly untracked folder is one entry.
    rec.untracked = [...unstaged, ...names(await keepingIgnored(['ls-files', '-o', '--exclude-standard', '--directory', '--no-empty-directory', '-z']))];
"""))

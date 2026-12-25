M = 'machine/lib/base-switch.js'
edit(M, r"""const fs = require('node:fs');
const path""", r"""const fs = require('node:fs');
const os = require('node:os');
const path""")
edit(M, r"""const MOVED = ['moved', 'pushing', 'pushed'];
""", r"""const MOVED = ['moved', 'pushing', 'pushed'];

// A path as an exclude pattern that names that path and no other.
const excluded = name => `/${name.replace(/[\\*?[]/g, '\\$&').replace(/ +$/, spaces => '\\ '.repeat(spaces.length)).replace(/[\r\n]/g, '?')}`;
// The names in git's NUL-separated output.
const names = output => output.split('\0').filter(Boolean);
""")
edit(M, r"""  const here = (...args) => git(rec.worktree, args);
""", r"""  const here = (...args) => git(rec.worktree, args);
  // Untrimmed, for lists of names.
  const raw = async (args, extra) => {
    const result = await tryGit(rec.worktree, args, extra);
    if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout;
  };
  const scratchFile = kind => {
    const file = path.join(path.dirname(journalFile(service, id)), `${randomUUID()}.${kind}`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    return file;
  };
  // What was ignored when the switch began stays ignored for the whole switch, whichever base is
  // checked out. Every command that looks at untracked files runs through here.
  async function keepingIgnored(args, extra) {
    const configured = await tryGit(rec.worktree, ['config', '--path', '--get', 'core.excludesFile']);
    const own = configured.ok ? configured.stdout.replace(/\r?\n$/, '')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
    let theirs = '';
    if (own) {
      try { theirs = fs.readFileSync(path.resolve(rec.worktree, own), 'utf8'); }
      catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
    }
    const file = scratchFile('exclude');
    fs.writeFileSync(file, [theirs, ...(rec.ignored || []).map(excluded), ''].join('\n'), { mode: 0o600 });
    try { return await raw(['-c', `core.excludesFile=${file}`, ...args], extra); }
    finally { fs.rmSync(file, { force: true }); }
  }
""")
edit(M, r"""  const dirty = async () => Boolean(await here('status', '--porcelain', '--untracked-files=all'));
""", r"""  const dirty = async () => Boolean((await keepingIgnored(['status', '--porcelain', '--untracked-files=all'])).trim());
""")
edit(M, r"""  // The tree of everything in the checkout, staged or not, without touching its index.
  async function snapshot() {
    const file = path.join(path.dirname(journalFile(service, id)), `${randomUUID()}.index`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const scratch = args => git(rec.worktree, args, { GIT_INDEX_FILE: file });
    try {
      await scratch(['read-tree', 'HEAD']);
      await scratch(['add', '-A']);
      return await scratch(['write-tree']);
    } finally { fs.rmSync(file, { force: true }); }
  }
""", r"""  // The trees of what is staged (unmerged paths taken from the working files) and of everything in
  // the checkout, worked out on a copy of its index.
  async function snapshot() {
    const file = scratchFile('index');
    const copy = { GIT_INDEX_FILE: file };
    const scratch = args => git(rec.worktree, args, copy);
    try {
      const index = path.resolve(rec.worktree, await here('rev-parse', '--git-path', 'index'));
      const saved = fs.statSync(index);
      fs.copyFileSync(index, file);
      // An older time makes git read again any file changed just as the index was written.
      fs.utimesSync(file, saved.atime, new Date((Math.floor(saved.mtimeMs / 1000) - 1) * 1000));
      const unmerged = names(await raw(['diff', '--name-only', '-z', '--diff-filter=U'], copy));
      if (unmerged.length) await scratch(['--literal-pathspecs', 'add', '-A', '-f', '--', ...unmerged]);
      const staged = await scratch(['write-tree']);
      await keepingIgnored(['add', '-A'], copy);
      return { staged, working: await scratch(['write-tree']) };
    } finally { fs.rmSync(file, { force: true }); }
  }
""")
edit(M, r"""    ...(rec.nothing ? { nothing_to_replay: true } : {}) });
""", r"""    ...(rec.nothing ? { nothing_to_replay: true } : {}), ...(rec.untracked?.length ? { untracked: rec.untracked } : {}) });
""")
edit(M, r"""    Object.assign(rec, { branch, before, remote_tip: found.remote, base: found.target, common, commits,
""", r"""    // A wholly ignored folder is one entry.
    const ignored = names(await raw(['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']));
    Object.assign(rec, { branch, before, remote_tip: found.remote, base: found.target, common, commits, ignored,
""")
edit(M, r"""          rec.conflict_tree = await snapshot();
""", r"""          const left = await snapshot();
          Object.assign(rec, { conflict_tree: left.working, conflict_staged: left.staged });
""")
edit(M, r"""      const after = await snapshot();
      const kept = after === await tree(head) ? head
        : await git(rec.worktree, [...identity(), 'commit-tree', after, '-p', head, '-m', 'Uncommitted edits kept when the base switch was undone']);
""", r"""      const { staged, working } = await snapshot();
      const headTree = await tree(head);
      const keep = (content, parent, message) => git(rec.worktree, [...identity(), 'commit-tree', content, '-p', parent, '-m', message]);
      // A staged version the checkout no longer shows is kept under the working one.
      const under = staged !== headTree && staged !== working ? await keep(staged, head, 'Staged edits kept when the base switch was undone') : head;
      const kept = under === head && working === headTree ? head : await keep(working, under, 'Uncommitted edits kept when the base switch was undone');
""")
edit(M, r"""      if (rec.step === 'conflicts') { heads = [rec.base]; trees = [rec.conflict_tree, await tree(rec.base)]; }
""", r"""      if (rec.step === 'conflicts') { heads = [rec.base]; trees = [rec.conflict_tree, rec.conflict_staged, await tree(rec.base)]; }
""")
edit(M, r"""      else if (rec.step === 'replay' && !await onBranch()) { heads = [head]; trees = [after]; }
""", r"""      else if (rec.step === 'replay' && !await onBranch()) { heads = [head]; trees = [staged, working]; }
""")
edit(M, r"""      rec.answer = { new_work: !heads.includes(head) || !trees.includes(after), ref: backup('after') };
""", r"""      rec.answer = { new_work: !heads.includes(head) || !trees.includes(staged) || !trees.includes(working), ref: backup('after') };
""")
edit(M, r"""    // Everything here is in `after`.
    await here('reset', '-q', '--hard', 'HEAD');
    await here('clean', '-q', '-f', '-d');
    await here('checkout', '-q', '-f', '-B', rec.branch, rec.before);
""", r"""    // What goes is in `after`: cleaned while the checkout still has the rules `after` was made by.
    await keepingIgnored(['clean', '-q', '-f', '-d']);
    // A file ignored at the start and added since stays on disk.
    const wasIgnored = name => (rec.ignored || []).some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
    const onBase = new Set(names(await raw(['ls-tree', '-r', '-z', '--name-only', rec.base])));
    const added = names(await raw(['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', rec.before]))
      .filter(name => wasIgnored(name) && !onBase.has(name));
    if (added.length) await here('--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...added);
    // Detached first, so the reset moves no branch.
    await here('update-ref', '--no-deref', 'HEAD', await rev('HEAD'));
    await here('reset', '-q', '--hard', rec.before);
    await here('checkout', '-q', '-f', '-B', rec.branch, rec.before);
""")
edit(M, r"""    await here('add', '-A');
    const resolved""", r"""    // Tracked files only (conflicted, edited, deleted), beside whatever the lead staged.
    await here('add', '-u');
    const resolved""")
edit(M, r"""    rec.tip = await git(rec.worktree, [...identity(), 'commit-tree', resolved, '-p', rec.base, '-m', rec.message], dates());
""", r"""    rec.tip = await git(rec.worktree, [...identity(), 'commit-tree', resolved, '-p', rec.base, '-m', rec.message], dates());
    rec.untracked = names(await keepingIgnored(['ls-files', '-o', '--exclude-standard', '-z']));
""")

edit('viewer/app/base-switch.js', (r"""const leftOut = (thread, key, mark) => mark.untracked
  ? ` These files were not committed: ${mark.untracked.join(', ')}; commit them with \`wc.js git commit${flag(thread, key)}\` if they belong to the change.` : '';
""", r"""const NAMED = 10;
const listed = files => files.length > NAMED ? `${files.slice(0, NAMED).join(', ')} and ${files.length - NAMED} more` : files.join(', ');
const leftOut = (thread, key, mark) => mark.untracked
  ? ` These files were not committed: ${listed(mark.untracked)}; commit them with \`wc.js git commit${flag(thread, key)}\` if they belong to the change, otherwise move them out of the checkout before \`--finish\`.` : '';
"""))

edit('machine/API.md',
     (r"""`continue` stages tracked files only (the resolution, edits, deletions and whatever was already staged) and refuses leftover markers (`conflict_markers`, with `files`); its `moved` answer names the files it left uncommitted in `untracked` (absent when there are none). What the old base ignored when the switch began stays ignored for the whole switch: never committed, not counted as uncommitted, not in `after` unless added by hand, and left on disk.""",
      r"""`continue` commits the conflicted files, edits and deletions of tracked files and whatever else was already staged, and refuses leftover markers (`conflict_markers`, with `files`); its `moved` answer names the files it left uncommitted in `untracked` (a wholly untracked folder is one entry; absent when there are none). A file ignored when the switch began stays on disk through everything, is never in a commit or a ref (`after` included) and never counts as uncommitted; one staged meanwhile is taken out of the index by `continue` (which names it in `untracked`) and by `abort`."""),
     (r"""`abort` keeps the present tip and uncommitted edits at""",
      r"""`abort` removes or overwrites no file without first saving it: it keeps the present tip and uncommitted edits (also a file written at a path the old branch tracks, even if the new base ignores it) at"""))

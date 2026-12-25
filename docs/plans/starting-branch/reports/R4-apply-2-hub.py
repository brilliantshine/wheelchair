V = 'viewer/app/base-switch.js'
edit(V, r"""const movedText = mark => mark.nothing ? 'The thread had no changes of its own, so it now starts' : 'Your changes are moved';
""", r"""const movedText = mark => mark.nothing ? 'The thread had no changes of its own, so it now starts' : 'Your changes are moved';
const leftOut = (thread, key, mark) => mark.untracked
  ? ` These files were not committed: ${mark.untracked.join(', ')}; commit them with \`wc.js git commit${flag(thread, key)}\` if they belong to the change.` : '';
""")
edit(V, r"""The branch was never pushed, so the switch is finished.`, { tip: mark.tip }), ended);""",
     r"""The branch was never pushed, so the switch is finished.${leftOut(thread, key, mark)}`, { tip: mark.tip }), ended);""")
edit(V, r"""        ...(reply.nothing_to_replay ? { nothing: true } : {}) });
""", r"""        ...(reply.nothing_to_replay ? { nothing: true } : {}), ...(reply.untracked ? { untracked: reply.untracked } : {}) });
""")
edit(V, r"""Check the work, commit any fixes, then run \`${nextCommand(thread, key, thread._base_switch[key])}\`.`, { tip: reply.tip });""",
     r"""Check the work, commit any fixes, then run \`${nextCommand(thread, key, thread._base_switch[key])}\`.${leftOut(thread, key, thread._base_switch[key])}`, { tip: reply.tip });""")
edit(V, r"""Check the work, then run \`${nextCommand(thread, key, mark)}\`.`, { tip: mark.tip });""",
     r"""Check the work, then run \`${nextCommand(thread, key, mark)}\`.${leftOut(thread, key, mark)}`, { tip: mark.tip });""")
edit(V, r"""  if (checked.outcome !== 'ready' && checked.outcome !== 'pushed') return notPushed(thread, key, checked);
""", r"""  // A branch that moved may be a merged pull request's deleted one, so that is read before answering.
  const other = checked.outcome === 'not_pushed' && checked.remote === 'other';
  if (!other && checked.outcome !== 'ready' && checked.outcome !== 'pushed') return notPushed(thread, key, checked);
""")
edit(V, r"""  if (view?.state === 'MERGED' && !landed) {
    return no(`The pull request was merged meanwhile. Stop: run \`${abortCommand(thread, key)}\` and follow the merged path.`);
  }
""", r"""  if (landed) return done('');
  if (view?.state === 'MERGED') {
    return no(`The pull request was merged meanwhile. Stop: run \`${abortCommand(thread, key)}\` and follow the merged path.`);
  }
  if (other) return notPushed(thread, key, checked);
""")

A = 'machine/API.md'
edit(A, r"""`continue` stages the resolution and refuses leftover markers (`conflict_markers`, with `files`).""",
     r"""`continue` stages tracked files only (the resolution, edits, deletions and whatever was already staged) and refuses leftover markers (`conflict_markers`, with `files`); its `moved` answer names the files it left uncommitted in `untracked` (absent when there are none). What the old base ignored when the switch began stays ignored for the whole switch: never committed, not counted as uncommitted, not in `after` unless added by hand, and left on disk.""")
edit(A, r"""`abort` keeps the present tip and uncommitted edits at `refs/wheelchair/base-switch/<thread>/<operation>/after`, restores""",
     r"""`abort` keeps the present tip and uncommitted edits at `refs/wheelchair/base-switch/<thread>/<operation>/after` (where the staged version differs from both the tip and the working files, it is the parent commit, `after^`), restores""")

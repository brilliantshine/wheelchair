# Remediation 12 — Choose the branch threads start from

Attempt 12 checked `178a2c7be` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gaps

- **brought-over-held** — S7 Protected files: a private file reaches GitHub through `wc.js` commands alone. The thread deletes a protected
  path its base tracks and a private file is written there. Archive's `WIP: archived` commit takes it. After a reopen and a new round on a
  base that holds the path, `wc.js git cherry-pick -X theirs <that commit>` and an ordinary push publish the private contents. A plain pick
  that conflicts, a refused commit and `--continue` do the same.
- **remote-head-ref** — S7 Protected files, push arguments: `wc.js git fetch . <old branch>:refs/remotes/HEAD/HEAD` writes a ref git can take
  for `HEAD`, and `NAMED_HEAD` in `machine/lib/base-switch.js` does not list it, so `push -u origin HEAD:<branch>` can send the old branch.
  `API.md` repeats the incomplete list.

## What the sub-lead reproduced

With local bare remotes, on the same commit. The remote held the private contents after each of these:

- `cherry-pick -X theirs`, and a conflicted pick finished with `--continue`;
- `merge --squash`, with and without `-X theirs`, then a commit of `.`;
- `cherry-pick -n`, then a commit of `.`;
- a worker's archived commit picked by the lead, with no new round.

A plain `merge` of that commit was refused at the push, as it should be.

For remote-head-ref nothing was sent: git stopped with "The destination you provided is not a full refname". The verifier reports that its
own run published. The sub-lead did not reproduce that.

## Cause

`bringRefusal` drops every protected path `HEAD` holds, by path alone, whatever the contents. The push check (`additions`) reads only added
files. Bringing the commit onto a branch that holds the path turns "added" into "changed", so neither check sees it.

## The runs

Asked for by the lead: every way a commit one of our commands makes can come back, with local bare remotes on `178a2c7be`. "Leak" means the
private text was read back from the remote. Six sources gave the same result: Archive, the native edit and the native document commit, each as
a commit that adds the file and as one that changes a file an earlier unpublished commit added.

| Way back | The branch holds the path | It does not |
|---|---|---|
| merge, `-X ours`, `-X theirs`, `--no-commit` | push refuses | refused at the start |
| native worker merge | push refuses | refused at the start |
| `merge --squash`, with and without `-X theirs` | **leak** | refused at the start |
| cherry-pick, `-X theirs`, `-n`, `-n -X theirs`, a conflict finished with `--continue` | **leak** | added: refused at the start; changed: push refuses |
| revert of a revert, `-X theirs`, `-n` | **leak** | added: refused at the start; changed: push refuses |
| revert of a commit that cleaned the file up | **leak** | push refuses |
| round start, then a push | nothing private sent | nothing private sent |
| switch | refused | refused |
| direct push, pull request, both handoff pushes | refused | refused |

What passes by path, status, name or thread instead of by contents:

| Where | By | Result |
|---|---|---|
| `bringRefusal`, last loop | path | leak, above |
| `additions` | status | leak, above; also `cherry-pick -m 1` and `revert -m 2` of a merge |
| `standing`, contents put over a file the branch holds | path | goes out, accepted; also after Archive, a round's save or an abort's backup |
| `NAMED_HEAD` | ref name | leak with `refs/remotes/HEAD/HEAD`, a full destination and a branch new to GitHub; the four listed refs are refused |
| a tag or ref with the branch's name | ref name | git refuses, or the right branch is sent |
| commits on `origin/*` are not read | ref name | a forged ref leaks (accepted); a real one is on GitHub already |
| `revisionsIn` | option words | `cherry-pick --reflog` is not checked; the push refused the result; shortened `merge --squa` leaks like `--squash` |
| the saved list | thread | leak: gap archived-other-thread |
| `savingGit` | checkout path | a round in a checkout reopened elsewhere saves the file in its local commit; nothing sent |
| a first switch, with no list yet | no list | the native commits refuse an ignored file |
| replace refs | ref name | leak when the branch is new to GitHub; git rejected the push to an existing one |

- **archived-other-thread** — found by these runs: a thread moves to another base with `.env` on disk, Archive puts it in `WIP: archived`, and
  another thread picks, merges or squash-merges that commit and pushes. The file is published, on a base that ignores `.env` and on one that
  does not. The list of protected files belongs to one thread, so the other has none.

Refs of the Windows copy and of Try were made in the same shape; the features themselves were not run. The conflicted squash merge was not run again.

## State

Collin chose to fix brought-over-held (card 650e912a-493e-ae24-d248-41ae818ca505), task R17: compare contents before a merge, squash merge,
pick or revert; push the full branch name; ignore replace refs. The changed-file case and archived-other-thread are with the lead before the
task starts. No code has changed.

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

## State

brought-over-held is with the lead for Collin; no code has changed. remote-head-ref needs a ref written on purpose, so it is in the
Accepted Risks row for forged refs.

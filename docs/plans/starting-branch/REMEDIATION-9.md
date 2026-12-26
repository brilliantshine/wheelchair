# Remediation 9 — Choose the branch threads start from

Attempt 9 checked `d851f05c8` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gap

**permission-outlives-file** (Claude verifier; reproduced by the sub-lead) — S7: once a protected file has been committed
by name, deleting it from the branch does not take the permission back. A new private file at that path is then taken by a
folder commit and published, and the commit's note does not name it. It also happens through a second switch and through a
new round. The same steps without the first naming publish nothing.

Cause: the permission is saved beside git, for a path (`named` in `machine/lib/base-switch.js`). Names are added and carried
forward, and nothing compares them with what the branch holds. Attempts 7, 8 and 9 each found another way for a saved name to
stand for a file nobody meant to share.

Collin picked the strictest design (card 28b6dedb-13bf-06f2-748b-ed826301dfc6), task R13: no permission is saved, agents never
publish a protected file, and the lead posts a `command` card that Collin runs when one is meant to be shared. The rule is in
the Spec, S7, **Protected files**.

## Accepted

- **hand-staged-in-merge** (Claude verifier, rare path) — finishing a merge or cherry-pick commits a protected file that was
  staged by hand with raw git, without a note. The push refuses it.
- An edit to a file the old base tracks under a protected folder, kept through a switch to a base without that file: the push
  refuses it (the lead's decision, found while working out R13).
- A `refs/remotes/origin/*` ref edited by hand can hide an unpublished commit from the push check: tampering.

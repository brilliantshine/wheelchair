# Remediation 10 — Choose the branch threads start from

Attempt 10 checked `2056556f5` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gaps

- **commit-in-merge** — while a merge is stopped on a conflict, a private file at a path the thread had deleted counts as the
  other side's, is committed by `wc.js git commit` and published.
- **push-check-merge** — the push check reports only a file no side of a merge had, so it does not notice such a merge, also in `--finish`.
- **commit-in-pick** — in a stopped cherry-pick git refuses the commit, but the private file stays staged and `--continue` commits it.

The sub-lead reproduced all three, except the `--finish` route. Then it tried every place in `machine/lib/base-switch.js` where a
path stands in for contents, and found two more of the same cause:

- **other-side-deletes** — `HEAD` holds the file, the other side of a stopped merge deletes it, and a private file is written there:
  it counts as an edit of the file `HEAD` holds.
- **switch-stop** — a switch stops on a conflict, and the thread's change deletes a file the new base tracks. A private file written there
  is staged by a commit git refuses, `--continue` commits it and `--finish` sends it.

Cause: while a merge, pick or switch is stopped, `stage`, `unstageKept` and `arriving` ask whether a side holds the path. When one side
has deleted the file, what is on disk there may be another file. Nothing compares the contents.

Collin chose to fix it (card dccaeca7-20cb-4013-ac1f-627a4df8129f), task R14.

## With the lead

Two other places also trust a path, and closing them needs a different rule: the push check accepts a path the thread's branch on GitHub
holds, whatever the contents (reached through Archive's commit, or an abort's backup ref pushed by name), and `git push --mirror` sends refs the check does not read.

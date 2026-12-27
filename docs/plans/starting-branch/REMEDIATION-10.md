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

## The push check

Other places also trusted a path. The lead approved closing them, and Collin chose the content rule for the push check (card
1f815ca9-3c37-29af-0b69-4b299d23fda5), task R15:

- The push check accepted a path the thread's branch on GitHub holds, whatever the contents (reached through Archive's commit, or an
  abort's backup ref pushed by name). Now the contents and mode must be exactly GitHub's. A shared file edited but not pushed before a
  switch therefore stops `--finish`; the message says to abort, push the edit and switch again.
- `git push --mirror` sent refs the check did not read. Now it reads every ref.
- After `merge --squash` or `cherry-pick -n` git records nothing as stopped, so a private file at a path they delete counted as an edit.
  Now a protected file counts as an edit only when both `HEAD` and the index hold it. Found by the sub-lead.

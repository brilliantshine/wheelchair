# Remediation 8 — Choose the branch threads start from

Attempt 8 checked `edf42ba4b` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gap

**worker-name-gives-permission** (Claude verifier; reproduced by the sub-lead) — S7: when a worker commits a file by
name in its own checkout, the lead's private file at the same path can then be published. The lead's next folder commit
takes it, its note does not name it and the push publishes it. It happens while a switch is pending, after a finished
one and after a round on another base. The same steps without the worker's commit publish nothing.

Cause: `stage` (`machine/lib/base-switch.js`) records a name for the whole thread when the tip of the checkout that ran
the command holds the file. The files that must stay private are only in the checkout that moved. Remediation 7 meant the
thread's own branch; its worker reported the difference as a choice and the sub-lead accepted it by mistake.

Collin picked the small fix (card e0763061-fb14-4bb9-cbf8-b59f7226d44a), task R12: only a commit made in the checkout that
moved can save a name. R12 also lists every place that writes or reads the saved names.

## Accepted

**refused-round-keeps-list** (Claude verifier, rare path) — a round to another base that is refused and rolled back
leaves its list in force on the old base, so a file no longer ignored on purpose is left out of a folder commit. Nothing
is lost or published, and naming the file clears it. `saveIgnored` runs before the checkout and `refuse`
(`machine/lib/thread-round.js`) does not take the list back.

## Not gaps

- A commit of a listed file by name that a hook rejects leaves the file staged. The next switch is refused once with
  git's "would be overwritten by cherry-pick"; that try unstages the file and nothing is lost.
- The table of checkouts, commits and pushes in COMPLETION.md left out four places. None can publish a listed file; they are added.

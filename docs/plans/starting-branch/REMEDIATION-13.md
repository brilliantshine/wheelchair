# Remediation 13 — Choose the branch threads start from

Attempt 13 checked `e047562c6` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gaps

All in S7, Protected files. Each ends with the private file in the remote.

- **signed-log** — with `log.showSignature=true` and signed commits the push check finds nothing.
- **abort-drops-list** — undoing a switch empties the list of protected files, while the kept `…/after` commit can hold one. Picking it back
  and pushing publishes it.
- **abort-new-ignored** — a file written during a switch and ignored only by the new base is an ordinary file after `--abort`. A folder commit
  and a push publish it.
- **merge-option-words** — in a squash merge, an option's value that looks like `--continue`, `--abort`, `--quit` or `--skip` turns the check off.
- **merge-unresolved** — `merge --squash ':/text'` cannot be resolved by the check, which then lets it through instead of refusing.
- **completion-claims** — two table rows of COMPLETION.md say more than the above allows.

## What the sub-lead reproduced

With temporary repositories and local bare remotes, on the same commit. The remote held the private text after each of these:

| Steps | Result |
|---|---|
| New base with `!.env`, signed commits, `log.showSignature=true`: folder commit, `--finish` | **leak**; without that setting refused, signed or not |
| New base with `!.env`: folder commit, `--finish` (refused), `--abort`, `cherry-pick <after>`, then a push, or a second switch and `--finish` | **leak**, both |
| Ordinary rules, raw `git add -A` and commit during the switch, `--abort`, `cherry-pick <after>`, push | **leak** |
| File ignored only by the new base, written during the switch: `--abort`, folder commit, push | **leak**; also after an earlier finished switch |
| The same file, `--abort`, Archive, and another thread picks the archived commit | **leak** |
| The same file with the switch finished, and a second switch back | held back |
| `merge --squash -X theirs` with `-m --continue`, `--mes --abort` or `--mes --quit` | **leak**; with `-F --abort` refused |
| `merge --squash -X theirs ':/text'` | **leak**; a plain merge and a pick of it are refused |
| `branch.<name>.mergeOptions=--squash` in the git config, then a plain merge (found by the sub-lead) | **leak** |
| `i18n.logOutputEncoding` set to `UTF-16LE`, `UTF-32` or `UTF-7`, then a push (found by the sub-lead) | **leak** |
| `merge -F <private file>`, then a push (found by the sub-lead) | the file's text is in the commit message on the remote |

The sub-lead tried 75 setting values, each with the push check, a squash merge, a merge, a pick, and a switch with a folder commit and
`--finish`. Only the ones above let anything through. The verifier tried seventeen.

## Cause

- signed-log, merge-option-words, merge-unresolved, `mergeOptions` and the encodings: a check that cannot read its input takes that for "nothing found". It
  reads the text of `git log`, which settings can change, and the words of `git merge`, where only refused forms are listed.
- abort-drops-list and abort-new-ignored: an undone switch counts as if the thread had never moved (`inForce`, `machine/lib/base-switch.js:69`),
  though its files and commits come back with it.

## Decided

Collin chose to fix all of it, with attempt 14 as the last hunt for rare leaks (card f522bd83-81d2-2f8d-7e69-b5da9836a86e). One task, R19:

- A: a switch that moved anything and is undone leaves the thread's protection on, with the files only the new base ignored added to it;
- B: a check that cannot read its input refuses. That includes the encodings, `mergeOptions` and `merge -F`.

`pr --body-file` with a private file stays as it is: a deliberate copy (Accepted Risks).

R19 is commit `fa3c42772`. While accepting it the sub-lead found that a file in a folder the new base ignores and the old base tracks files in was
still published after an abort, and fixed that in the same commit.

The matrix of `REMEDIATION-12.md` was extended with work kept from an undone switch, files only the new base ignores and odd option words:
390 combinations, run plain and with signed commits, two log encodings and `mergeOptions`. Private text on the remote:

| Setting | Before R19 | After |
|---|---|---|
| none | 146 of 390 | 0 |
| signed commits and `log.showSignature` | 193 | 0 |
| `i18n.logOutputEncoding=UTF-16LE` | 252 | 0 |
| `i18n.logOutputEncoding=UTF-7` | 189 | 0 |
| `branch.<name>.mergeOptions=--squash` | 150 | 0 |

# Remediation 3 — Choose the branch threads start from

Attempt 3 checked `b5fe5c308`. The GPT verifier did the complete check, the Claude verifier an extra one of the
hub, the machine, switching and C1 to C4. Both said FAIL, only on switching (S7).

## Gaps to fix

1. **continue-stages-everything** (Claude; a possible secret leak) — `--continue` commits and `--finish`
   publishes files that only the old base ignored, for example a `.env`. The Spec says `--continue` stages the
   conflicted files; the code runs `git add -A` (`machine/lib/base-switch.js:304`). On the new base, files
   ignored only by the old base's `.gitignore` are plain untracked files. The start check cannot catch it: the
   checkout is clean on the old base. Reproduced through a real hub, machine and remote: `dev` ignores `.env`,
   `main` does not, `README` conflicts; switch, `--continue`, `--finish`; the remote branch listed `.env README`
   and no message named `.env`. A stray `scratch.tmp` made while resolving was committed too.
2. **abort-deletes-ignored** (Claude) — `--abort`, and a change the new base already contains, delete files
   ignored only by the old base, and the answer does not say so: `restore()` runs `git clean -f -d` while on the
   new base (`:268`). `after` holds them, but `new_work` is false because the baseline includes them (`:220`,
   `:255`). After a clean move the ref is named, but the file still leaves the checkout.
3. **abort-loses-staged** (GPT) — `--abort` loses staged edits to a tracked file when the working copy has a
   different version: `after` holds the working copy, and the reset replaces the staged version. (`:117`)
   Claude, as a rare path with the same cause: a new ignored file staged with `git add -f` is lost, because
   `snapshot()` rebuilds its index from HEAD and `add -A` skips ignored files (`:123`).
4. **merged-branch-deleted** (Claude) — if the pull request was merged and its branch deleted, `--finish` says
   someone else moved the branch and to merge their commits in. The Spec wants "the pull request merged" and the
   merged path. `finish()` returns on the machine's `check` (`viewer/app/base-switch.js:301`) before it reads
   the pull request; a deleted branch counts as "other".

Causes: `--continue`, the backup and the cleaning all judge files by the ignore rules of whichever base is
checked out, not by what was ignored when the switch began (1, 2); the backup reads only the working files, not
the index (3); the hub answers from the branch reading before it knows the pull request's state (4).

## Judged a rare path (Accepted Risks, `verification-3`)

An abort after a push that landed with its reply lost, a collaborator's push on top, and a new base that already
contained the old published tip.

## Judged not gaps

- A stale local `origin/rel/x` beside a new branch `rel` reads as "Couldn't reach GitHub": a verifier's note.
- The hidden-name rule matches any `wc-<word>-w<n>`: a verifier's note; the names are Wheelchair's own.

## One rule for gaps 1 to 3 (from the lead)

Gaps 1 to 3 and two accepted risks (a staged new file deleted from disk; a file tracked on the old base and
ignored on the new one) share a cause: how a switch treats files that are not plainly committed. R4 fixes it as
one rule in `machine/lib/base-switch.js`:

- `--continue` commits only the conflicted files, edits of tracked files and what the lead staged. A file that
  was ignored before the switch is never committed.
- `--abort` never removes or overwrites a file without saving it at `after` and naming that ref. Files ignored
  before the switch stay on disk instead and are never put in a commit or ref.

It is tested as a table: file state (staged; staged then changed; staged then deleted; untracked; ignored only by
the old base; ignored only by the new base) against `--continue`, `--abort` and `--finish`. The two accepted
risks go once their rows are proven.

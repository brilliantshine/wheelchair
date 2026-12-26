# Remediation 11 — Choose the branch threads start from

Attempt 11 checked `9b7788e54` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

## Gaps

- **backup-push** — S7 Protected files, abort backup: a private file reaches GitHub through `wc.js` commands alone. The thread deletes a
  protected path its base tracks, and the new base edited that file. The switch stops on it, private contents are written there, and
  `--continue` and commits refuse. `switch-base --abort` saves the private contents at `refs/wheelchair/base-switch/<thread>/op2/after`.
  `wc.js git push origin <that ref>:refs/heads/backup` succeeds, and so does `--mirror`. Cause: `restore` commits the snapshot on top of
  the new base, which holds the path, so the change has status `M`, and `additions` reads only `A` (`machine/lib/base-switch.js:345`, `:771-775`).
- **short-options** — S7 Protected files, push arguments: git accepts shortened options, but `pushRefusal` matches only the full spelling
  (`machine/lib/base-switch.js:434-437`), so `--al`, `--branch` and `--mirr` skip it. After Archive's local `WIP: archived` commit, a reopen
  and a new round, `wc.js git push --al origin` publishes the old branch with the private files.
- **squash-conflict** — rare path, nothing published: Accepted Risks, verification-11.
- **re-included-file** — rare path, nothing published: Accepted Risks, verification-11.

The sub-lead reproduced both leaks on the same commit with local bare remotes, `--tag` for `--tags` as well.

## With the lead

Leaks go to Collin before a fix.

# Remediation 5 — Choose the branch threads start from

Attempt 5 checked `aa1edd309`. Both verifiers said FAIL.

## Gaps

**staged-folder** — S7: a folder commit can still publish a file ignored before the switch. After phase 1,
`git add -- conf` and a commit of `conf` through the machine's normal handler included `conf/local.log`, though
neither command named that file. The finish check returned `ready` and the push sent the file to the local bare
remote. The same folder commit included it after a completed switch. `machine/lib/base-switch.js:72`,
`machine/service.js:7408`. The same problem survived two fixes, so Collin was asked and
picked "Fix it" (card 21708ef2-9253-53ca-c8bb-533e84b5806f). To be fixed as R8, with a last check before publishing.

Cause: `stage` keeps the listed files out of what it adds itself, but a file already in the index stays there and the
commit takes it. And nothing looks at the commits themselves before they are published, so each new way of making a
commit is a new route.

Found by R8's worker while reading, not by a verifier: **round-saves-ignored** — a new round after a finished switch
saves unsaved work with `git add -A` (`machine/lib/thread-round.js:181`), so an ignored file would be committed to the
old branch and leave the disk. Nothing is published. To be fixed in R9, with the text of the refusal.

**stale-default** — S1/S9: after the remote default changes from `main` to `dev`, the picker shows `dev` as the
repository default while the machine reports `main` for the same clone. `machine/service.js:1869`, `:1968`,
`viewer/pages/thread.js:1773`. To be fixed as R7.

Cause: the picker reads GitHub's default (`list` in `machine/lib/branches.js`), but a start reads the clone's own
`origin/HEAD`, which git writes once, when the clone is made.

## Kept as it is

**pin-default** — S3/S9: the list leaves out the branch behind the default option, so it cannot be picked by its own
name. The approved screens leave it out too, and the lead decided to keep them. Recorded as a deviation.

## Rare paths

- While a switch is stopped on conflicts, someone finishes the cherry-pick by hand, commits a folder and then aborts:
  ignored files stay in a local commit under `after`.
- `create-branch` loses the connection between its checks and its push: the refusal names a GitHub rule.

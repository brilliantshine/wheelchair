# Remediation 5 — Choose the branch threads start from

Attempt 5 checked `aa1edd309`. Both verifiers said FAIL.

## Gaps

**staged-folder** — S7: a folder commit can still publish a file ignored before the switch. After phase 1,
`git add -- conf` and a commit of `conf` through the machine's normal handler included `conf/local.log`, though
neither command named that file. The finish check returned `ready` and the push sent the file to the local bare
remote. The same folder commit included it after a completed switch. `machine/lib/base-switch.js:72`,
`machine/service.js:7408`. The same problem survived two fixes, so Collin has been asked; nothing starts on it before
the answer.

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

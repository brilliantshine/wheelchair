# T1a — machine multi-repo workspaces

## Changes

- `machine/lib/multi-repo.js` validates members and aliases, scans folders, and reports changed repositories.
- `machine/lib/projects.js` exports the existing Git-directory check; `machine/AGENTS.md` routes the new module.
- `machine/service.js` creates, adopts, reconstructs and rolls back multi-repo workspaces; records member metadata and the primary worktree; routes per-repo git writes and file copies; handles worker ownership and retryable cleanup; and sweeps members during verifier stop and archive.
- `machine/lib/try.js` and the service Try route refuse multi-repo requests.
- `machine/test/multi-repo-workspace.test.js` exercises the endpoints and lifecycle with real Git repositories, HTTP requests and isolated service state.

## Validation

A fallback test initially failed because its fixture committed on the default branch; it now creates a separate thread branch before committing. The final validation passed. Each of the 14 added tests was also run against an intentional break in its covered behavior and failed; the changes were restored before the final run.

Command: `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js`

```text
exit 0
ok 5 - archive commits changed repos and retains a rebase for a later retry
  ---
  duration_ms: 256.984952
  type: 'test'
  ...
# Subtest: single-repo git refuses a repo selector
ok 6 - single-repo git refuses a repo selector
  ---
  duration_ms: 100.265749
  type: 'test'
  ...
# Subtest: default aliases are sanitized and deduplicated, and paths must be valid
ok 7 - default aliases are sanitized and deduplicated, and paths must be valid
  ---
  duration_ms: 119.474907
  type: 'test'
  ...
# Subtest: failed and cancelled starts clean worktrees and fatal verifier stop removes each member
ok 8 - failed and cancelled starts clean worktrees and fatal verifier stop removes each member
  ---
  duration_ms: 380.639569
  type: 'test'
  ...
# Subtest: file and image copies accept both recorded member worktrees
ok 9 - file and image copies accept both recorded member worktrees
  ---
  duration_ms: 193.779165
  type: 'test'
  ...
# Subtest: tmux launch failure rolls back every newly created checkout
ok 10 - tmux launch failure rolls back every newly created checkout
  ---
  duration_ms: 303.354969
  type: 'test'
  ...
# Subtest: live account switch rebuilds a missing member checkout
ok 11 - live account switch rebuilds a missing member checkout
  ---
  duration_ms: 278.116715
  type: 'test'
  ...
# Subtest: second-repository fetch failure rolls back the first repository
ok 12 - second-repository fetch failure rolls back the first repository
  ---
  duration_ms: 170.760085
  type: 'test'
  ...
# Subtest: per-repo git commits only in the selected member
ok 13 - per-repo git commits only in the selected member
  ---
  duration_ms: 224.389306
  type: 'test'
  ...
# Subtest: archive keeps a worktree whose WIP commit fails
ok 14 - archive keeps a worktree whose WIP commit fails
  ---
  duration_ms: 235.178765
  type: 'test'
  ...
# Subtest: detector recognizes name checks across lines
ok 15 - detector recognizes name checks across lines
  ---
  duration_ms: 5.411923
  type: 'test'
  ...
# Subtest: tool names do not dispatch outside connectors
ok 16 - tool names do not dispatch outside connectors
  ---
  duration_ms: 213.62825
  type: 'test'
  ...
1..16
# tests 16
# suites 0
# pass 16
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4133.015156
```

## Choices

- `machine/lib/multi-repo.js`: Replace each unsupported default-alias character with `-`; use `repo` when the result is `.` or `..`.
- `machine/service.js`: Keep a dirty detached verifier checkout during archive rather than discarding it; do not create a WIP commit on a detached checkout.

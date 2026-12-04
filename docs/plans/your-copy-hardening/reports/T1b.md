# T1b report

## Changes

- `machine/lib/try.js`: added backup snapshots and clearing, process journals, switch outcome handling, two-leg branch return and same-HEAD paths.
- `machine/test/try.test.js`: updated old dirty and interruption expectations and added backup, journal, branch and short-circuit checks.

## Required test mapping

1. `Back backs up trial files, including index and symlink bytes` checks snapshot parents, bytes, pins, protection and missing identity.
2. `active Try backs up changes before updating` and existing first-Try dirty refusal cover update and first Try; switching to a different thread with dirty files is not separately exercised.
3. `backup refuses an unmerged index and a symlink parent`, `backup refuses unsafe directory entries before pinning`, and `backup keeps dirty bytes pinned when required restore filter fails` cover the safety branches; unmerged and symlink-parent scans are simulated.
4. `backup HEAD guard refuses a moved copy without clearing` checks a mismatched HEAD at entry, not a HEAD movement injected immediately before clearing.
5. `Back leg one hook-created untracked files are reported`, `Back preserves half state if its branch disappears after detach`, `Back refuses a branch moving to submodule changes between legs`, `Back keeps pending when branch attach does not move`, and `Back preflight distinguishes branch timeout from absence`. The submodule-diff result is simulated.
6. `same HEAD Try updates state without a pending write` and `same HEAD Back updates state without pending write`.
7. `runSwitch journals process identity, signal exit and unlink warning` and `real git switch unable to unlink warning is interrupted`.
8. `runSwitch journals process identity, signal exit and unlink warning` and `backup journals and retires clearing around restore and rm`.

## Limitations

The HEAD-guard test does not inject movement between verification and clearing, and the submodule and unmerged safety tests use simulated results rather than real repositories. A failed restore can alter an existing file before failing; the current fallback recreates a missing file without overwriting a concurrently created one, but does not restore a file Git left present with altered contents. These gaps need follow-up before this task can be considered complete.

## Choices

- `machine/lib/try.js`: on failed restore, recreate a missing saved file with exclusive creation; preserve any file that appeared concurrently.
- `machine/test/try.test.js`: simulate branch submodule comparison and unmerged scan for focused branch coverage.

## Validation

`bash machine/test/run.sh machine/test/try.test.js` — exit 0

```text
TAP version 13
# Subtest: validates all actions and their fields
ok 1 - validates all actions and their fields
  ---
  duration_ms: 4.303635
  type: 'test'
  ...
# Subtest: record and protected list use the real folder hash and version every write
ok 2 - record and protected list use the real folder hash and version every write
  ---
  duration_ms: 85.840246
  type: 'test'
  ...
# Subtest: lock is keyed by real folder path and advances its generation
ok 3 - lock is keyed by real folder path and advances its generation
  ---
  duration_ms: 1.700087
  type: 'test'
  ...
# Subtest: git runner uses a deadline and reports killed
ok 4 - git runner uses a deadline and reports killed
  ---
  duration_ms: 89.191769
  type: 'test'
  ...
# Subtest: git runner spawn failure resolves and Try refuses without crashing
ok 5 - git runner spawn failure resolves and Try refuses without crashing
  ---
  duration_ms: 132.106281
  type: 'test'
  ...
# Subtest: outcome table honors removal warnings and signal exits
ok 6 - outcome table honors removal warnings and signal exits
  ---
  duration_ms: 3.296536
  type: 'test'
  ...
# Subtest: wayPaths uses a plain fallback for Aborting-only stderr
ok 7 - wayPaths uses a plain fallback for Aborting-only stderr
  ---
  duration_ms: 0.635467
  type: 'test'
  ...
# Subtest: protected filter excludes exact untracked paths only
ok 8 - protected filter excludes exact untracked paths only
  ---
  duration_ms: 25.579149
  type: 'test'
  ...
# Subtest: folder checks reject service root, worktrees and operations in progress
ok 9 - folder checks reject service root, worktrees and operations in progress
  ---
  duration_ms: 45.811963
  type: 'test'
  ...
# Subtest: Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
ok 10 - Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
  ---
  duration_ms: 101.258377
  type: 'test'
  ...
# Subtest: first Try allows a slow ignored-files scan beyond the metadata deadline
ok 11 - first Try allows a slow ignored-files scan beyond the metadata deadline
  ---
  duration_ms: 2399.243167
  type: 'test'
  ...
# Subtest: metadata timeout in folder check is reported as a timeout
ok 12 - metadata timeout in folder check is reported as a timeout
  ---
  duration_ms: 472.954846
  type: 'test'
  ...
# Subtest: try from a clean branch acknowledges, switches and remembers the return point
ok 13 - try from a clean branch acknowledges, switches and remembers the return point
  ---
  duration_ms: 323.609246
  type: 'test'
  ...
# Subtest: a dirty first Try answers accepted then writes last as refused with the files
ok 14 - a dirty first Try answers accepted then writes last as refused with the files
  ---
  duration_ms: 193.012005
  type: 'test'
  ...
# Subtest: try A, then B at the same sha updates the record without running git switch
ok 15 - try A, then B at the same sha updates the record without running git switch
  ---
  duration_ms: 385.816533
  type: 'test'
  ...
# Subtest: commit made while trying is pinned and listed; stale record refuses Try
ok 16 - commit made while trying is pinned and listed; stale record refuses Try
  ---
  duration_ms: 567.053918
  type: 'test'
  ...
# Subtest: Try refused while pending or index.lock exists; index.lock is reported and retained
ok 17 - Try refused while pending or index.lock exists; index.lock is reported and retained
  ---
  duration_ms: 178.845993
  type: 'test'
  ...
# Subtest: HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
ok 18 - HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
  ---
  duration_ms: 330.66788
  type: 'test'
  ...
# Subtest: post-checkout hook exiting nonzero or printing error follows its exit code
ok 19 - post-checkout hook exiting nonzero or printing error follows its exit code
  ---
  duration_ms: 582.044281
  type: 'test'
  ...
# Subtest: gitlink change with diff.ignoreSubmodules=all is refused
ok 20 - gitlink change with diff.ignoreSubmodules=all is refused
  ---
  duration_ms: 217.975375
  type: 'test'
  ...
# Subtest: a second write while one runs refuses at once and Status hides index.lock
ok 21 - a second write while one runs refuses at once and Status hides index.lock
  ---
  duration_ms: 1268.350265
  type: 'test'
  ...
# Subtest: ignored file in the way stays nothing moved with its path listed and file intact
ok 22 - ignored file in the way stays nothing moved with its path listed and file intact
  ---
  duration_ms: 233.105133
  type: 'test'
  ...
# Subtest: a pre-switch scan timing out writes refused in last with no pending
ok 23 - a pre-switch scan timing out writes refused in last with no pending
  ---
  duration_ms: 233.896199
  type: 'test'
  ...
# Subtest: Status lock generation check does not publish interruption across a switch
ok 24 - Status lock generation check does not publish interruption across a switch
  ---
  duration_ms: 93.260745
  type: 'test'
  ...
# Subtest: tracked and staged rename changes are listed and untouched
ok 25 - tracked and staged rename changes are listed and untouched
  ---
  duration_ms: 163.171012
  type: 'test'
  ...
# Subtest: Status for the wheelchair clone returns refused
ok 26 - Status for the wheelchair clone returns refused
  ---
  duration_ms: 100.496079
  type: 'test'
  ...
# Subtest: POST /v1/try requires the hub secret and validates inputs
ok 27 - POST /v1/try requires the hub secret and validates inputs
  ---
  duration_ms: 263.326487
  type: 'test'
  ...
# Subtest: required smudge filter failing on a first Try records interruption across reload
ok 28 - required smudge filter failing on a first Try records interruption across reload
  ---
  duration_ms: 475.094138
  type: 'test'
  ...
# Subtest: folder replaced during a trial shows identity mismatch
ok 29 - folder replaced during a trial shows identity mismatch
  ---
  duration_ms: 439.25355
  type: 'test'
  ...
# Subtest: same thread target advances and Status offers newest
ok 30 - same thread target advances and Status offers newest
  ---
  duration_ms: 622.671535
  type: 'test'
  ...
# Subtest: metadata calls are asynchronous and Status remains bounded when Git hangs
ok 31 - metadata calls are asynchronous and Status remains bounded when Git hangs
  ---
  duration_ms: 4020.678449
  type: 'test'
  ...
# Subtest: try from a clean branch and back
ok 32 - try from a clean branch and back
  ---
  duration_ms: 763.502388
  type: 'test'
  ...
# Subtest: from a detached start and back
ok 33 - from a detached start and back
  ---
  duration_ms: 775.66895
  type: 'test'
  ...
# Subtest: Back backs up trial files, including index and symlink bytes
ok 34 - Back backs up trial files, including index and symlink bytes
  ---
  duration_ms: 1273.149877
  type: 'test'
  ...
# Subtest: Back pins commits made while trying and backs up dirty files
ok 35 - Back pins commits made while trying and backs up dirty files
  ---
  duration_ms: 946.362568
  type: 'test'
  ...
# Subtest: back after the return branch advanced
ok 36 - back after the return branch advanced
  ---
  duration_ms: 640.652042
  type: 'test'
  ...
# Subtest: Done refused while index.lock exists
ok 37 - Done refused while index.lock exists
  ---
  duration_ms: 252.513633
  type: 'test'
  ...
# Subtest: Done after an interrupted Try with HEAD at the target keeps Switch back
ok 38 - Done after an interrupted Try with HEAD at the target keeps Switch back
  ---
  duration_ms: 247.978735
  type: 'test'
  ...
# Subtest: Done after an interrupted Back with HEAD at the return branch counts as success
ok 39 - Done after an interrupted Back with HEAD at the return branch counts as success
  ---
  duration_ms: 270.436364
  type: 'test'
  ...
# Subtest: Forget during an interrupted switch leaves pending, active and the return pin and last
ok 40 - Forget during an interrupted switch leaves pending, active and the return pin and last
  ---
  duration_ms: 325.71147
  type: 'test'
  ...
# Subtest: try A then B then back to the original branch
ok 41 - try A then B then back to the original branch
  ---
  duration_ms: 730.861785
  type: 'test'
  ...
# Subtest: a thread that removes an ignore rule: file not counted, back succeeds, file intact
ok 42 - a thread that removes an ignore rule: file not counted, back succeeds, file intact
  ---
  duration_ms: 654.598586
  type: 'test'
  ...
# Subtest: files appearing after back are listed
ok 43 - files appearing after back are listed
  ---
  duration_ms: 621.639326
  type: 'test'
  ...
# Subtest: a file untracked before and after Back is not in appeared
ok 44 - a file untracked before and after Back is not in appeared
  ---
  duration_ms: 657.310382
  type: 'test'
  ...
# Subtest: a new file in an originally ignored directory whose rule the thread removed is listed on Back
ok 45 - a new file in an originally ignored directory whose rule the thread removed is listed on Back
  ---
  duration_ms: 1018.841034
  type: 'test'
  ...
# Subtest: Back refused while pending is set
ok 46 - Back refused while pending is set
  ---
  duration_ms: 458.083296
  type: 'test'
  ...
# Subtest: after an interrupted move between threads active is kept
ok 47 - after an interrupted move between threads active is kept
  ---
  duration_ms: 407.608627
  type: 'test'
  ...
# Subtest: return branch deleted or checked out elsewhere is refused
ok 48 - return branch deleted or checked out elsewhere is refused
  ---
  duration_ms: 700.467644
  type: 'test'
  ...
# Subtest: stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
ok 49 - stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
  ---
  duration_ms: 1149.301079
  type: 'test'
  ...
# Subtest: folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
ok 50 - folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
  ---
  duration_ms: 355.868744
  type: 'test'
  ...
# Subtest: stale version on back, dismiss and forget is refused
ok 51 - stale version on back, dismiss and forget is refused
  ---
  duration_ms: 584.678374
  type: 'test'
  ...
# Subtest: required smudge filter failing on Back is interrupted, files recorded and no file deleted
ok 52 - required smudge filter failing on Back is interrupted, files recorded and no file deleted
  ---
  duration_ms: 712.679785
  type: 'test'
  ...
# Subtest: re-cloning after a completed Back allows Try
ok 53 - re-cloning after a completed Back allows Try
  ---
  duration_ms: 1203.384407
  type: 'test'
  ...
# Subtest: tracked path colliding with an ignored file on Back is refused with the file intact
ok 54 - tracked path colliding with an ignored file on Back is refused with the file intact
  ---
  duration_ms: 549.63402
  type: 'test'
  ...
# Subtest: Try keeps an ignored directory intact when the thread tracks its path as a file
ok 55 - Try keeps an ignored directory intact when the thread tracks its path as a file
  ---
  duration_ms: 347.674636
  type: 'test'
  ...
# Subtest: Back keeps an ignored directory intact when the earlier branch tracks its path as a file
ok 56 - Back keeps an ignored directory intact when the earlier branch tracks its path as a file
  ---
  duration_ms: 418.682247
  type: 'test'
  ...
# Subtest: folder under state worktrees is refused
ok 57 - folder under state worktrees is refused
  ---
  duration_ms: 83.993692
  type: 'test'
  ...
# Subtest: real git am in progress is refused
ok 58 - real git am in progress is refused
  ---
  duration_ms: 117.788814
  type: 'test'
  ...
# Subtest: a long switch does not delay the same project agent worktree queue
ok 59 - a long switch does not delay the same project agent worktree queue
  ---
  duration_ms: 2216.492073
  type: 'test'
  ...
# Subtest: two symlink spellings of one folder pressed together are refused
ok 60 - two symlink spellings of one folder pressed together are refused
  ---
  duration_ms: 1282.900639
  type: 'test'
  ...
# Subtest: index.lock is shown after nothing moved and hidden while a switch runs
ok 61 - index.lock is shown after nothing moved and hidden while a switch runs
  ---
  duration_ms: 302.094886
  type: 'test'
  ...
# Subtest: Status for stale, moved, trying-other and mismatch includes the right fields
ok 62 - Status for stale, moved, trying-other and mismatch includes the right fields
  ---
  duration_ms: 361.404315
  type: 'test'
  ...
# Subtest: capped file lists retain full files_count and appeared_count
ok 63 - capped file lists retain full files_count and appeared_count
  ---
  duration_ms: 676.910818
  type: 'test'
  ...
# Subtest: kept entries show missing and old_identity flags
ok 64 - kept entries show missing and old_identity flags
  ---
  duration_ms: 105.742153
  type: 'test'
  ...
# Subtest: Status runs no content filter while active
ok 65 - Status runs no content filter while active
  ---
  duration_ms: 488.282394
  type: 'test'
  ...
# Subtest: required smudge filter failing on a move between threads records exact interrupted paths
ok 66 - required smudge filter failing on a move between threads records exact interrupted paths
  ---
  duration_ms: 619.657712
  type: 'test'
  ...
# Subtest: real git switch unable to unlink warning is interrupted
ok 67 - real git switch unable to unlink warning is interrupted
  ---
  duration_ms: 357.644622
  type: 'test'
  ...
# Subtest: commit subject containing unable to unlink gives plain success
ok 68 - commit subject containing unable to unlink gives plain success
  ---
  duration_ms: 411.135
  type: 'test'
  ...
# Subtest: hanging filter subprocess outlives deadline and its whole process group is killed
ok 69 - hanging filter subprocess outlives deadline and its whole process group is killed
  ---
  duration_ms: 711.123554
  type: 'test'
  ...
# Subtest: delayed process filter failing after HEAD moved records files across reload
ok 70 - delayed process filter failing after HEAD moved records files across reload
  ---
  duration_ms: 305.757365
  type: 'test'
  ...
# Subtest: status says nothing_new until the thread branch has commits the folder lacks
ok 71 - status says nothing_new until the thread branch has commits the folder lacks
  ---
  duration_ms: 116.978763
  type: 'test'
  ...
# Subtest: detached HEAD is distinguished from a symbolic-ref failure
ok 72 - detached HEAD is distinguished from a symbolic-ref failure
  ---
  duration_ms: 83.799952
  type: 'test'
  ...
# Subtest: sequencer and resolved worktree directory are refused
ok 73 - sequencer and resolved worktree directory are refused
  ---
  duration_ms: 73.739597
  type: 'test'
  ...
# Subtest: forget checks folder identity before deleting a pin
ok 74 - forget checks folder identity before deleting a pin
  ---
  duration_ms: 123.793269
  type: 'test'
  ...
# Subtest: unexpected status exposes the current HEAD
ok 75 - unexpected status exposes the current HEAD
  ---
  duration_ms: 88.034926
  type: 'test'
  ...
# Subtest: runSwitch journals process identity, signal exit and unlink warning
ok 76 - runSwitch journals process identity, signal exit and unlink warning
  ---
  duration_ms: 58.247643
  type: 'test'
  ...
# Subtest: active Try backs up changes before updating
ok 77 - active Try backs up changes before updating
  ---
  duration_ms: 875.229534
  type: 'test'
  ...
# Subtest: backup HEAD guard refuses a moved copy without clearing
ok 78 - backup HEAD guard refuses a moved copy without clearing
  ---
  duration_ms: 441.299147
  type: 'test'
  ...
# Subtest: Back preflight distinguishes branch timeout from absence
ok 79 - Back preflight distinguishes branch timeout from absence
  ---
  duration_ms: 506.183276
  type: 'test'
  ...
# Subtest: backup journals and retires clearing around restore and rm
ok 80 - backup journals and retires clearing around restore and rm
  ---
  duration_ms: 1010.721131
  type: 'test'
  ...
# Subtest: Back preserves half state if its branch disappears after detach
ok 81 - Back preserves half state if its branch disappears after detach
  ---
  duration_ms: 513.527318
  type: 'test'
  ...
# Subtest: Back keeps pending when branch attach does not move
ok 82 - Back keeps pending when branch attach does not move
  ---
  duration_ms: 562.994098
  type: 'test'
  ...
# Subtest: same HEAD Try updates state without a pending write
ok 83 - same HEAD Try updates state without a pending write
  ---
  duration_ms: 159.272319
  type: 'test'
  ...
# Subtest: backup refuses unsafe directory entries before pinning
ok 84 - backup refuses unsafe directory entries before pinning
  ---
  duration_ms: 420.910404
  type: 'test'
  ...
# Subtest: backup refuses an unmerged index and a symlink parent
ok 85 - backup refuses an unmerged index and a symlink parent
  ---
  duration_ms: 355.741688
  type: 'test'
  ...
# Subtest: backup keeps dirty bytes pinned when required restore filter fails
ok 86 - backup keeps dirty bytes pinned when required restore filter fails
  ---
  duration_ms: 1057.429359
  type: 'test'
  ...
# Subtest: Back leg one hook-created untracked files are reported
ok 87 - Back leg one hook-created untracked files are reported
  ---
  duration_ms: 966.824409
  type: 'test'
  ...
# Subtest: Back refuses a branch moving to submodule changes between legs
ok 88 - Back refuses a branch moving to submodule changes between legs
  ---
  duration_ms: 855.911739
  type: 'test'
  ...
# Subtest: same HEAD Back updates state without pending write
ok 89 - same HEAD Back updates state without pending write
  ---
  duration_ms: 582.189339
  type: 'test'
  ...
1..89
# tests 89
# suites 0
# pass 89
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 47364.394491
```

`bash machine/test/run.sh machine/test/name-guard.test.js` — exit 0

```text
TAP version 13
# Subtest: detector recognizes name checks across lines
ok 1 - detector recognizes name checks across lines
  ---
  duration_ms: 9.489982
  type: 'test'
  ...
# Subtest: tool names do not dispatch outside connectors
ok 2 - tool names do not dispatch outside connectors
  ---
  duration_ms: 451.451528
  type: 'test'
  ...
1..2
# tests 2
# suites 0
# pass 2
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 544.558999
```

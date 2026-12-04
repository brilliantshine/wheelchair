# T1c report

Changed `machine/lib/try.js` to recover interrupted switches, track and terminate orphaned process groups asynchronously, guard Done, avoid pinning the return commit as a moved trial commit, and share request deadlines with lightweight snapshots. Changed `machine/test/try.test.js` with recovery, process, Done and budget cases.

## Test mapping

1. `Finish completes or undoes a first interrupted Try` and `clean Finish at Back from or to` cover the Try and Back endpoints; the Try test backs up dirty files and the unlink-warning test covers a clean Try at target.
2. `Finish completes or undoes a first interrupted Try, backing up dirty files` covers the recover label and pinned contents at both ends.
3. `Finish marks broken filter unrecoverable and retains the pinned backup` covers the broken filter and preflight refusal.
4. `Finish at Back mid attaches branch and preserves pending on failed attach`, `Finish at deleted Back branch`, `Finish Back mid refuses branch tip with submodule changes`, and `Finish Back mid reports newly appeared unprotected files` cover the requested cases. The submodule comparison is stubbed to return a change.
5. `orphan identity guards and clearing process are non-blocking` covers matching, missing and mismatched tokens and past-deadline clearing termination; `tokenless and mismatched process journals never signal the process` checks that those processes remain alive.
6. `persisted unlink warning remains half-switched until clean Finish` covers the warning and completion.
7. `unreadable and unexpected HEAD refuse Finish and Done` and the existing `metadata timeout in folder check is reported as a timeout` cover these states; `Done refuses a folder check timeout` covers the Done guard.
8. `Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active` follows Done with Switch back and verifies no moved-commit pin.
9. `lightweight accepted and stale responses avoid status and dismiss timeout preserves pin`, `busy and unreadable preflight snapshots never call status`, the recover test's status stub, and `dismiss reserves time for return pin when request budget is already low` cover the snapshot and budget paths; `accepted Back returns busy snapshot without a status call` covers Back.

Coverage limits: the submodule comparison uses a stub; the new tests were not individually mutation-tested. The first Try suite run failed its existing metadata-timeout test because the request deadline temporarily overrode the configured metadata timeout; the cap was corrected and subsequent runs passed.

## Choices

- `machine/lib/try.js`: Poll orphan termination every 50 ms, with the second wait capped by `killGrace` as well.
- `machine/lib/try.js`: Treat timeout while resolving a thread or return branch as an error snapshot, retaining the existing return-branch diagnostic.
- `machine/test/try.test.js`: Use a stubbed gitlink comparison for the moved-branch recovery case and a two-second bound on the orphan child wait.

## Validation

`bash machine/test/run.sh machine/test/try.test.js`

```text
exit 0
TAP version 13
# Subtest: validates all actions and their fields
ok 1 - validates all actions and their fields
  ---
  duration_ms: 1.948825
  type: 'test'
  ...
# Subtest: record and protected list use the real folder hash and version every write
ok 2 - record and protected list use the real folder hash and version every write
  ---
  duration_ms: 43.374869
  type: 'test'
  ...
# Subtest: lock is keyed by real folder path and advances its generation
ok 3 - lock is keyed by real folder path and advances its generation
  ---
  duration_ms: 0.900816
  type: 'test'
  ...
# Subtest: git runner uses a deadline and reports killed
ok 4 - git runner uses a deadline and reports killed
  ---
  duration_ms: 86.336576
  type: 'test'
  ...
# Subtest: git runner spawn failure resolves and Try refuses without crashing
ok 5 - git runner spawn failure resolves and Try refuses without crashing
  ---
  duration_ms: 49.170297
  type: 'test'
  ...
# Subtest: outcome table honors removal warnings and signal exits
ok 6 - outcome table honors removal warnings and signal exits
  ---
  duration_ms: 0.398103
  type: 'test'
  ...
# Subtest: wayPaths uses a plain fallback for Aborting-only stderr
ok 7 - wayPaths uses a plain fallback for Aborting-only stderr
  ---
  duration_ms: 0.288393
  type: 'test'
  ...
# Subtest: protected filter excludes exact untracked paths only
ok 8 - protected filter excludes exact untracked paths only
  ---
  duration_ms: 3.533562
  type: 'test'
  ...
# Subtest: folder checks reject service root, worktrees and operations in progress
ok 9 - folder checks reject service root, worktrees and operations in progress
  ---
  duration_ms: 16.062625
  type: 'test'
  ...
# Subtest: Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
ok 10 - Status on a repo with an LFS filter runs no filter; pending is interrupted after reload
  ---
  duration_ms: 40.667981
  type: 'test'
  ...
# Subtest: first Try allows a slow ignored-files scan beyond the metadata deadline
ok 11 - first Try allows a slow ignored-files scan beyond the metadata deadline
  ---
  duration_ms: 2105.946508
  type: 'test'
  ...
# Subtest: metadata timeout in folder check is reported as a timeout
ok 12 - metadata timeout in folder check is reported as a timeout
  ---
  duration_ms: 251.5477
  type: 'test'
  ...
# Subtest: try from a clean branch acknowledges, switches and remembers the return point
ok 13 - try from a clean branch acknowledges, switches and remembers the return point
  ---
  duration_ms: 157.11182
  type: 'test'
  ...
# Subtest: a dirty first Try answers accepted then writes last as refused with the files
ok 14 - a dirty first Try answers accepted then writes last as refused with the files
  ---
  duration_ms: 93.609586
  type: 'test'
  ...
# Subtest: try A, then B at the same sha updates the record without running git switch
ok 15 - try A, then B at the same sha updates the record without running git switch
  ---
  duration_ms: 156.700973
  type: 'test'
  ...
# Subtest: commit made while trying is pinned and listed; stale record refuses Try
ok 16 - commit made while trying is pinned and listed; stale record refuses Try
  ---
  duration_ms: 183.411845
  type: 'test'
  ...
# Subtest: Try refused while pending or index.lock exists; index.lock is reported and retained
ok 17 - Try refused while pending or index.lock exists; index.lock is reported and retained
  ---
  duration_ms: 87.664422
  type: 'test'
  ...
# Subtest: HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
ok 18 - HEAD.lock refusal is reported as interrupted and leaves HEAD.lock intact
  ---
  duration_ms: 224.454254
  type: 'test'
  ...
# Subtest: post-checkout hook exiting nonzero or printing error follows its exit code
ok 19 - post-checkout hook exiting nonzero or printing error follows its exit code
  ---
  duration_ms: 220.714427
  type: 'test'
  ...
# Subtest: gitlink change with diff.ignoreSubmodules=all is refused
ok 20 - gitlink change with diff.ignoreSubmodules=all is refused
  ---
  duration_ms: 101.870128
  type: 'test'
  ...
# Subtest: a second write while one runs refuses at once and Status hides index.lock
ok 21 - a second write while one runs refuses at once and Status hides index.lock
  ---
  duration_ms: 1121.981776
  type: 'test'
  ...
# Subtest: ignored file in the way stays nothing moved with its path listed and file intact
ok 22 - ignored file in the way stays nothing moved with its path listed and file intact
  ---
  duration_ms: 102.093706
  type: 'test'
  ...
# Subtest: a pre-switch scan timing out writes refused in last with no pending
ok 23 - a pre-switch scan timing out writes refused in last with no pending
  ---
  duration_ms: 90.216693
  type: 'test'
  ...
# Subtest: Status lock generation check does not publish interruption across a switch
ok 24 - Status lock generation check does not publish interruption across a switch
  ---
  duration_ms: 51.196139
  type: 'test'
  ...
# Subtest: tracked and staged rename changes are listed and untouched
ok 25 - tracked and staged rename changes are listed and untouched
  ---
  duration_ms: 90.576363
  type: 'test'
  ...
# Subtest: Status for the wheelchair clone returns refused
ok 26 - Status for the wheelchair clone returns refused
  ---
  duration_ms: 47.160154
  type: 'test'
  ...
# Subtest: POST /v1/try requires the hub secret and validates inputs
ok 27 - POST /v1/try requires the hub secret and validates inputs
  ---
  duration_ms: 115.897151
  type: 'test'
  ...
# Subtest: required smudge filter failing on a first Try records interruption across reload
ok 28 - required smudge filter failing on a first Try records interruption across reload
  ---
  duration_ms: 178.590374
  type: 'test'
  ...
# Subtest: folder replaced during a trial shows identity mismatch
ok 29 - folder replaced during a trial shows identity mismatch
  ---
  duration_ms: 159.51178
  type: 'test'
  ...
# Subtest: same thread target advances and Status offers newest
ok 30 - same thread target advances and Status offers newest
  ---
  duration_ms: 193.959309
  type: 'test'
  ...
# Subtest: metadata calls are asynchronous and Status remains bounded when Git hangs
ok 31 - metadata calls are asynchronous and Status remains bounded when Git hangs
  ---
  duration_ms: 4006.404576
  type: 'test'
  ...
# Subtest: try from a clean branch and back
ok 32 - try from a clean branch and back
  ---
  duration_ms: 227.710686
  type: 'test'
  ...
# Subtest: from a detached start and back
ok 33 - from a detached start and back
  ---
  duration_ms: 219.233328
  type: 'test'
  ...
# Subtest: Back backs up trial files, including index and symlink bytes
ok 34 - Back backs up trial files, including index and symlink bytes
  ---
  duration_ms: 458.493179
  type: 'test'
  ...
# Subtest: Back pins commits made while trying and backs up dirty files
ok 35 - Back pins commits made while trying and backs up dirty files
  ---
  duration_ms: 412.463211
  type: 'test'
  ...
# Subtest: back after the return branch advanced
ok 36 - back after the return branch advanced
  ---
  duration_ms: 245.085164
  type: 'test'
  ...
# Subtest: Done refused while index.lock exists
ok 37 - Done refused while index.lock exists
  ---
  duration_ms: 173.821726
  type: 'test'
  ...
# Subtest: Done after an interrupted Try with HEAD at the target keeps Switch back
ok 38 - Done after an interrupted Try with HEAD at the target keeps Switch back
  ---
  duration_ms: 178.907322
  type: 'test'
  ...
# Subtest: Done after an interrupted Back with HEAD at the return branch counts as success
ok 39 - Done after an interrupted Back with HEAD at the return branch counts as success
  ---
  duration_ms: 161.484461
  type: 'test'
  ...
# Subtest: Forget during an interrupted switch leaves pending, active and the return pin and last
ok 40 - Forget during an interrupted switch leaves pending, active and the return pin and last
  ---
  duration_ms: 186.21092
  type: 'test'
  ...
# Subtest: try A then B then back to the original branch
ok 41 - try A then B then back to the original branch
  ---
  duration_ms: 347.070974
  type: 'test'
  ...
# Subtest: a thread that removes an ignore rule: file not counted, back succeeds, file intact
ok 42 - a thread that removes an ignore rule: file not counted, back succeeds, file intact
  ---
  duration_ms: 282.11292
  type: 'test'
  ...
# Subtest: files appearing after back are listed
ok 43 - files appearing after back are listed
  ---
  duration_ms: 249.443277
  type: 'test'
  ...
# Subtest: a file untracked before and after Back is not in appeared
ok 44 - a file untracked before and after Back is not in appeared
  ---
  duration_ms: 234.721232
  type: 'test'
  ...
# Subtest: a new file in an originally ignored directory whose rule the thread removed is listed on Back
ok 45 - a new file in an originally ignored directory whose rule the thread removed is listed on Back
  ---
  duration_ms: 360.36882
  type: 'test'
  ...
# Subtest: Back refused while pending is set
ok 46 - Back refused while pending is set
  ---
  duration_ms: 175.635451
  type: 'test'
  ...
# Subtest: after an interrupted move between threads active is kept
ok 47 - after an interrupted move between threads active is kept
  ---
  duration_ms: 144.229121
  type: 'test'
  ...
# Subtest: return branch deleted or checked out elsewhere is refused
ok 48 - return branch deleted or checked out elsewhere is refused
  ---
  duration_ms: 386.825185
  type: 'test'
  ...
# Subtest: stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
ok 49 - stale record: Back refused; Dismiss deletes return pin when its branch contains it, else keeps it
  ---
  duration_ms: 500.218177
  type: 'test'
  ...
# Subtest: folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
ok 50 - folder replaced by another clone during a trial: Dismiss keeps entries marked old identity
  ---
  duration_ms: 144.611473
  type: 'test'
  ...
# Subtest: stale version on back, dismiss and forget is refused
ok 51 - stale version on back, dismiss and forget is refused
  ---
  duration_ms: 110.054735
  type: 'test'
  ...
# Subtest: required smudge filter failing on Back is interrupted, files recorded and no file deleted
ok 52 - required smudge filter failing on Back is interrupted, files recorded and no file deleted
  ---
  duration_ms: 199.396961
  type: 'test'
  ...
# Subtest: re-cloning after a completed Back allows Try
ok 53 - re-cloning after a completed Back allows Try
  ---
  duration_ms: 352.195737
  type: 'test'
  ...
# Subtest: tracked path colliding with an ignored file on Back is refused with the file intact
ok 54 - tracked path colliding with an ignored file on Back is refused with the file intact
  ---
  duration_ms: 206.357121
  type: 'test'
  ...
# Subtest: Try keeps an ignored directory intact when the thread tracks its path as a file
ok 55 - Try keeps an ignored directory intact when the thread tracks its path as a file
  ---
  duration_ms: 158.872736
  type: 'test'
  ...
# Subtest: Back keeps an ignored directory intact when the earlier branch tracks its path as a file
ok 56 - Back keeps an ignored directory intact when the earlier branch tracks its path as a file
  ---
  duration_ms: 224.784428
  type: 'test'
  ...
# Subtest: folder under state worktrees is refused
ok 57 - folder under state worktrees is refused
  ---
  duration_ms: 64.824789
  type: 'test'
  ...
# Subtest: real git am in progress is refused
ok 58 - real git am in progress is refused
  ---
  duration_ms: 100.303055
  type: 'test'
  ...
# Subtest: a long switch does not delay the same project agent worktree queue
ok 59 - a long switch does not delay the same project agent worktree queue
  ---
  duration_ms: 2111.597527
  type: 'test'
  ...
# Subtest: two symlink spellings of one folder pressed together are refused
ok 60 - two symlink spellings of one folder pressed together are refused
  ---
  duration_ms: 1148.253502
  type: 'test'
  ...
# Subtest: index.lock is shown after nothing moved and hidden while a switch runs
ok 61 - index.lock is shown after nothing moved and hidden while a switch runs
  ---
  duration_ms: 194.041709
  type: 'test'
  ...
# Subtest: Status for stale, moved, trying-other and mismatch includes the right fields
ok 62 - Status for stale, moved, trying-other and mismatch includes the right fields
  ---
  duration_ms: 224.922723
  type: 'test'
  ...
# Subtest: capped file lists retain full files_count and appeared_count
ok 63 - capped file lists retain full files_count and appeared_count
  ---
  duration_ms: 385.172217
  type: 'test'
  ...
# Subtest: kept entries show missing and old_identity flags
ok 64 - kept entries show missing and old_identity flags
  ---
  duration_ms: 57.830454
  type: 'test'
  ...
# Subtest: Status runs no content filter while active
ok 65 - Status runs no content filter while active
  ---
  duration_ms: 212.841941
  type: 'test'
  ...
# Subtest: required smudge filter failing on a move between threads records exact interrupted paths
ok 66 - required smudge filter failing on a move between threads records exact interrupted paths
  ---
  duration_ms: 260.92356
  type: 'test'
  ...
# Subtest: real git switch unable to unlink warning is interrupted
ok 67 - real git switch unable to unlink warning is interrupted
  ---
  duration_ms: 159.830451
  type: 'test'
  ...
# Subtest: commit subject containing unable to unlink gives plain success
ok 68 - commit subject containing unable to unlink gives plain success
  ---
  duration_ms: 120.705056
  type: 'test'
  ...
# Subtest: hanging filter subprocess outlives deadline and its whole process group is killed
ok 69 - hanging filter subprocess outlives deadline and its whole process group is killed
  ---
  duration_ms: 587.244177
  type: 'test'
  ...
# Subtest: delayed process filter failing after HEAD moved records files across reload
ok 70 - delayed process filter failing after HEAD moved records files across reload
  ---
  duration_ms: 212.712492
  type: 'test'
  ...
# Subtest: status says nothing_new until the thread branch has commits the folder lacks
ok 71 - status says nothing_new until the thread branch has commits the folder lacks
  ---
  duration_ms: 75.720141
  type: 'test'
  ...
# Subtest: detached HEAD is distinguished from a symbolic-ref failure
ok 72 - detached HEAD is distinguished from a symbolic-ref failure
  ---
  duration_ms: 46.89705
  type: 'test'
  ...
# Subtest: sequencer and resolved worktree directory are refused
ok 73 - sequencer and resolved worktree directory are refused
  ---
  duration_ms: 54.851435
  type: 'test'
  ...
# Subtest: forget checks folder identity before deleting a pin
ok 74 - forget checks folder identity before deleting a pin
  ---
  duration_ms: 81.957184
  type: 'test'
  ...
# Subtest: unexpected status exposes the current HEAD
ok 75 - unexpected status exposes the current HEAD
  ---
  duration_ms: 62.244494
  type: 'test'
  ...
# Subtest: runSwitch journals process identity, signal exit and unlink warning
ok 76 - runSwitch journals process identity, signal exit and unlink warning
  ---
  duration_ms: 41.308709
  type: 'test'
  ...
# Subtest: active Try backs up changes before updating
ok 77 - active Try backs up changes before updating
  ---
  duration_ms: 376.573588
  type: 'test'
  ...
# Subtest: backup HEAD guard refuses a moved copy without clearing
ok 78 - backup HEAD guard refuses a moved copy without clearing
  ---
  duration_ms: 123.093002
  type: 'test'
  ...
# Subtest: Back preflight distinguishes branch timeout from absence
ok 79 - Back preflight distinguishes branch timeout from absence
  ---
  duration_ms: 136.867492
  type: 'test'
  ...
# Subtest: backup journals and retires clearing around restore and rm
ok 80 - backup journals and retires clearing around restore and rm
  ---
  duration_ms: 425.124818
  type: 'test'
  ...
# Subtest: Back preserves half state if its branch disappears after detach
ok 81 - Back preserves half state if its branch disappears after detach
  ---
  duration_ms: 192.312876
  type: 'test'
  ...
# Subtest: Back keeps pending when branch attach does not move
ok 82 - Back keeps pending when branch attach does not move
  ---
  duration_ms: 274.549926
  type: 'test'
  ...
# Subtest: same HEAD Try updates state without a pending write
ok 83 - same HEAD Try updates state without a pending write
  ---
  duration_ms: 62.566101
  type: 'test'
  ...
# Subtest: backup refuses unsafe directory entries before pinning
ok 84 - backup refuses unsafe directory entries before pinning
  ---
  duration_ms: 157.982489
  type: 'test'
  ...
# Subtest: backup refuses an unmerged index and a symlink parent
ok 85 - backup refuses an unmerged index and a symlink parent
  ---
  duration_ms: 118.208773
  type: 'test'
  ...
# Subtest: backup keeps dirty bytes pinned when required restore filter fails
ok 86 - backup keeps dirty bytes pinned when required restore filter fails
  ---
  duration_ms: 361.837926
  type: 'test'
  ...
# Subtest: Back leg one hook-created untracked files are reported
ok 87 - Back leg one hook-created untracked files are reported
  ---
  duration_ms: 275.770284
  type: 'test'
  ...
# Subtest: Back refuses a branch moving to submodule changes between legs
ok 88 - Back refuses a branch moving to submodule changes between legs
  ---
  duration_ms: 269.456244
  type: 'test'
  ...
# Subtest: same HEAD Back updates state without pending write
ok 89 - same HEAD Back updates state without pending write
  ---
  duration_ms: 165.104941
  type: 'test'
  ...
# Subtest: Finish completes or undoes a first interrupted Try, backing up dirty files
ok 90 - Finish completes or undoes a first interrupted Try, backing up dirty files
  ---
  duration_ms: 522.791511
  type: 'test'
  ...
# Subtest: Finish at Back mid attaches branch and preserves pending on failed attach
ok 91 - Finish at Back mid attaches branch and preserves pending on failed attach
  ---
  duration_ms: 565.240345
  type: 'test'
  ...
# Subtest: orphan identity guards and clearing process are non-blocking
ok 92 - orphan identity guards and clearing process are non-blocking
  ---
  duration_ms: 41.7314
  type: 'test'
  ...
# Subtest: lightweight accepted and stale responses avoid status and dismiss timeout preserves pin
ok 93 - lightweight accepted and stale responses avoid status and dismiss timeout preserves pin
  ---
  duration_ms: 143.765322
  type: 'test'
  ...
# Subtest: Finish marks broken filter unrecoverable and retains the pinned backup
ok 94 - Finish marks broken filter unrecoverable and retains the pinned backup
  ---
  duration_ms: 279.8741
  type: 'test'
  ...
# Subtest: Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active
ok 95 - Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active
  ---
  duration_ms: 392.570037
  type: 'test'
  ...
# Subtest: unreadable and unexpected HEAD refuse Finish and Done
ok 96 - unreadable and unexpected HEAD refuse Finish and Done
  ---
  duration_ms: 116.171898
  type: 'test'
  ...
# Subtest: Finish Back mid refuses branch tip with submodule changes
ok 97 - Finish Back mid refuses branch tip with submodule changes
  ---
  duration_ms: 246.294653
  type: 'test'
  ...
# Subtest: Finish Back mid reports newly appeared unprotected files on successful attach
ok 98 - Finish Back mid reports newly appeared unprotected files on successful attach
  ---
  duration_ms: 235.394864
  type: 'test'
  ...
# Subtest: persisted unlink warning remains half-switched until clean Finish
ok 99 - persisted unlink warning remains half-switched until clean Finish
  ---
  duration_ms: 139.9551
  type: 'test'
  ...
# Subtest: clean Finish at Back from or to retains or clears the active trial
ok 100 - clean Finish at Back from or to retains or clears the active trial
  ---
  duration_ms: 478.440831
  type: 'test'
  ...
# Subtest: busy and unreadable preflight snapshots never call status
ok 101 - busy and unreadable preflight snapshots never call status
  ---
  duration_ms: 50.468475
  type: 'test'
  ...
# Subtest: dismiss reserves time for return pin when request budget is already low
ok 102 - dismiss reserves time for return pin when request budget is already low
  ---
  duration_ms: 139.582746
  type: 'test'
  ...
# Subtest: accepted Back returns busy snapshot without a status call
ok 103 - accepted Back returns busy snapshot without a status call
  ---
  duration_ms: 270.515746
  type: 'test'
  ...
# Subtest: tokenless and mismatched process journals never signal the process
ok 104 - tokenless and mismatched process journals never signal the process
  ---
  duration_ms: 67.323568
  type: 'test'
  ...
# Subtest: Done refuses a folder check timeout
ok 105 - Done refuses a folder check timeout
  ---
  duration_ms: 159.9024
  type: 'test'
  ...
1..105
# tests 105
# suites 0
# pass 105
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 29506.780449
```

`bash machine/test/run.sh machine/test/name-guard.test.js`

```text
exit 0
TAP version 13
# Subtest: detector recognizes name checks across lines
ok 1 - detector recognizes name checks across lines
  ---
  duration_ms: 5.414276
  type: 'test'
  ...
# Subtest: tool names do not dispatch outside connectors
ok 2 - tool names do not dispatch outside connectors
  ---
  duration_ms: 240.794075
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
# duration_ms 295.495569
```

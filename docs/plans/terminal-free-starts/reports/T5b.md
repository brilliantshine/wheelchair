# T5b — work in progress, stopped at the fails-twice gate

Started from `416fcce15f6e78d558e66077d7da4d65aee77303`. The restored patch is `19dcdf8aa`; later commits implement and check portions of the brief. This is not a completed task or an accepted result. Two ownership questions are open with the lead. The files `viewer/test/app-restart-routing.test.js` and `viewer/test/app-planning-remote-single.test.js` remain uncommitted: both reproduce unfinished work, and must be finished before handoff.

## Work items

| Item | Evidence and status |
|---|---|
| Restore | `19dcdf8aa` restores the selected patch; T5's unrelated restart, archive and post-verification hunks were excluded. |
| 1 | `viewer/app/threads.js:334` catches and saves inside `hub.withThread`. |
| 2 | `viewer/app/threads.js:148` deduplicates held base input; `:346` and `:560` do not add a second lead on base errors. In `openStub`, `resolveThreadBases` again precedes the start try at `:547`. `setThreadLane` updates the board but does not save the stub as opened; `resolveThreadBases` saves the thread. |
| 3 | `viewer/app/threads.js:179` requires explicit `launch_confirmed: false`, protecting historical records. Unfinished: an in-flight first start does not set false before dispatch; `viewer/test/app-restart-routing.test.js:842` exposes this. Asked the lead to authorize the `sessions.js` owner fix. |
| 4 | `viewer/app/threads.js:167` uses `enqueue` for a pre-admission failed first message. Unfinished: `viewer/app/sessions.js:1434` and the waiting branch directly push the first entry before launch, bypassing `enqueue` bookkeeping. Asked the lead to authorize the owner fix. |
| 5 | Hub-only `_throw_start_error` at `viewer/app/assistant-actions.js:201` and `viewer/app/project-lead-actions.js:514`; filtered for browser creation at `viewer/app/routes.js:1396`, and the open route constructs its own input at `:1833`. Package behavior has not been separately checked. |
| 6 | Existing queue filter preserves `unsentFirst` at `viewer/app/threads.js:679`; `viewer/test/app-new-stub.test.js:467` proves idea context reaches restart. Stop confirmation check is at `viewer/app/threads.js:876`, covered by the existing `viewer/test/app-restart-queue.test.js:1599`. |
| 7 | Updated `viewer/test/app-hub-delivery.test.js:339` and `:514`; helper test remains at `:865`. |
| 8 | Uncommitted real-service test `viewer/test/app-planning-remote-single.test.js:1239` exposes a T2 defect: a marked hub disposition body carries its reason in `detail`, but `machine/lib/native/tools.js` uses `error`, yielding `app-error`. Asked the lead to authorize the owner fix. A diagnostic run temporarily expected `app-error`, then restored the assertion: the refused session start and unmarked 409/500 checks passed in that run. |

## Required tests

| # | Evidence / status |
|---|---|
| 1 | `viewer/test/app-new-thread.test.js:889`: reason, failed record, no `lead_start_error`, first and later delivery once. |
| 2 | `viewer/test/app-new-thread.test.js:923`: upload and attachment after failure, then delivery. |
| 3 | `viewer/test/app-new-stub.test.js:467`: saved idea's context after restart. |
| 4 | `viewer/test/app-new-thread.test.js:889`: both messages delivered once and in order. |
| 5 | `viewer/test/app-new-thread.test.js:961`: lost restart reply, settlement, second restart and delivery. |
| 6 | **Not passed.** Uncommitted `viewer/test/app-restart-routing.test.js:791` starts a first lead against a held machine request and reopens the hub. The saved attempt lacks explicit `launch_confirmed: false`. With that value temporarily supplied in the test, both entries reached the replacement queue, but the test's fake machine recorded no submit. Routing the fake client to the machine stub and then answering the lead-input route with unsupported 404 were two real attempts; both left the same empty submission list. Stopped by the brief's fails-twice rule. |
| 7 | `viewer/test/app-new-thread.test.js:436`; `viewer/test/app-new-stub.test.js:434`. Each checks a single held entry and one pre-existing failed attempt, with no additional failure record; both deliver once after branch replacement. |
| 8 | `viewer/test/app-new-thread.test.js:983` success and `:754` account wait. |
| 9 | `viewer/test/app-new-thread.test.js:993` checks failure before save and unchanged thread count. |
| 10 | `viewer/test/assistant.test.js:295` checks error answer and queued input. |
| 11 | `viewer/test/app-project-delegation.test.js:2383` checks error and idea context. Browser option tests at `viewer/test/app-new-thread.test.js:950` and `viewer/test/app-new-stub.test.js:497`. |
| 12 | `viewer/test/app-new-thread.test.js:923` checks upload and message acceptance after failure, then both refusals after a confirmed lead ends. |
| 13 | Existing `viewer/test/app-restart-queue.test.js:1599` checks an unknown stop leaves the queue untouched, then transfers once when stopped. |
| 14 | `viewer/test/app-new-thread.test.js:889` uses the terminal fake for failed first start and restart; `:983` checks successful terminal start. |
| 15 | `viewer/test/app-hub-delivery.test.js:339`, `:514` and `:865`. |
| 16 | **Not passed.** Uncommitted `viewer/test/app-planning-remote-single.test.js:1239` uses the real hub and machine plus Codex adapter and MCP client. Refused disposition yields `app-error`; expected real reason is `this lead does not hold that request`. Diagnostic run with only that expectation temporarily adjusted passed the other checks. |

## Mutation checks

The first-message queue target mutation failed the first-message and ended-record tests; the restored target passed. Removing the saved-idea queue filter and first-start admission made the idea and attachment tests fail; restored code passed. Reintroducing duplicate base holding, allowing the browser option through, and dropping the two agent options made all six associated tests fail; restored code passed. Omitting the first message, skipping settlement, admitting ended-lead uploads and skipping project validation made the four related tests fail; restored code passed. Bypassing enqueue for a preflight failure made the user timestamp assertion fail; restored code passed. Logs are in the session scratch directory.

## Validation

These are interim results, not final validation. Tests were run with logs, and failures inspected. The first two failing runs reflect the open items above. The picker was run on committed changes only; it must be repeated after final commits, and its selected viewer Node files remain unrun. No browser suite was run, as directed.

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js test/app-hub-delivery.test.js test/app-project-delegation.test.js test/assistant.test.js`

```text
exit 1
ok 268 - sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
  ---
  duration_ms: 111.673253
  type: 'test'
  ...
# Subtest: sign-in notices: a sign-in card and another needs card in one save get their own notices, once
ok 269 - sign-in notices: a sign-in card and another needs card in one save get their own notices, once
  ---
  duration_ms: 0.383906
  type: 'test'
  ...
# Subtest: completion notices are scoped, ordered and do not backfill after opt-out
ok 270 - completion notices are scoped, ordered and do not backfill after opt-out
  ---
  duration_ms: 1.503241
  type: 'test'
  ...
# Subtest: package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
ok 271 - package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
  ---
  duration_ms: 155.536287
  type: 'test'
  ...
# Subtest: assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
ok 272 - assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
  ---
  duration_ms: 9.805963
  type: 'test'
  ...
# Subtest: assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
ok 273 - assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
  ---
  duration_ms: 2.824844
  type: 'test'
  ...
# Subtest: assistant start passes a chosen base to the thread and its lead, and none without one
ok 274 - assistant start passes a chosen base to the thread and its lead, and none without one
  ---
  duration_ms: 77.511833
  type: 'test'
  ...
# Subtest: assistant start takes alias:branch for several repositories and refuses bad bases before creating anything
ok 275 - assistant start takes alias:branch for several repositories and refuses bad bases before creating anything
  ---
  duration_ms: 24.114716
  type: 'test'
  ...
# Subtest: assistant start sends every --base as an array and refuses one without a value
ok 276 - assistant start sends every --base as an array and refuses one without a value
  ---
  duration_ms: 2.7185
  type: 'test'
  ...
# Subtest: retired cards are silent and Restart lead remains a notice
ok 277 - retired cards are silent and Restart lead remains a notice
  ---
  duration_ms: 0.426818
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 278 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.294795
  type: 'test'
  ...
# Subtest: first start excludes saved ideas, imports, and sent user messages
ok 279 - first start excludes saved ideas, imports, and sent user messages
  ---
  duration_ms: 0.142413
  type: 'test'
  ...
1..279
# tests 299
# suites 1
# pass 298
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17838.056444
```

`npm --prefix viewer test -- test/app-planning-remote-single.test.js`

```text
exit 1
# machine service listening on 127.0.0.1:38637
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 31 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1712.802398
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37467
# Subtest: a stream mapper reports committed evidence to the lead
ok 32 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1540.181918
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32947
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 33 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1762.815163
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44239
# Subtest: a stream designer reports committed evidence to the lead
ok 34 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1525.442613
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43803
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 35 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1738.958471
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35687
# Subtest: hub refusals reach Codex and MCP through the machine service
not ok 36 - hub refusals reach Codex and MCP through the machine service
  ---
  duration_ms: 599.598173
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-planning-remote-single.test.js:1239:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      {
        ok: false,
    +   reason: 'app-error',
    -   reason: 'this lead does not hold that request',
        status: 'refused'
      }

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    ok: false
    status: 'refused'
    reason: 'this lead does not hold that request'
  actual:
    ok: false
    status: 'refused'
    reason: 'app-error'
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-planning-remote-single.test.js:1293:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..36
# tests 36
# suites 0
# pass 35
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 143186.673673
```

`node --test machine/test/native-runner.test.js`

```text
exit 0
ok 147 - owner distinguishes stopped startup from an unconfirmed startup
  ---
  duration_ms: 30.599458
  type: 'test'
  ...
# Subtest: a definite build startup failure settles its saved receipt
ok 148 - a definite build startup failure settles its saved receipt
  ---
  duration_ms: 7.35647
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its retired receipt
ok 149 - a replacement verifier stopped while starting keeps its retired receipt
  ---
  duration_ms: 7.600568
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its starting receipt
ok 150 - a replacement verifier stopped while starting keeps its starting receipt
  ---
  duration_ms: 5.565136
  type: 'test'
  ...
# Subtest: native tool reasons are filtered before truncation and uncertain writes are stable
ok 151 - native tool reasons are filtered before truncation and uncertain writes are stable
  ---
  duration_ms: 3.304423
  type: 'test'
  ...
# Subtest: uncertain tool replies and disposition reminders preserve their evidence
ok 152 - uncertain tool replies and disposition reminders preserve their evidence
  ---
  duration_ms: 23.265652
  type: 'test'
  ...
# Subtest: Codex MCP and Pi relay native tool failure text
ok 153 - Codex MCP and Pi relay native tool failure text
  ---
  duration_ms: 112.756383
  type: 'test'
  ...
# Subtest: an unanswered steer releases its slot when its turn settles
ok 154 - an unanswered steer releases its slot when its turn settles
  ---
  duration_ms: 0.637903
  type: 'test'
  ...
# Subtest: uncertain input receipt reports its own settled turn from the saved journal
ok 155 - uncertain input receipt reports its own settled turn from the saved journal
  ---
  duration_ms: 6.576545
  type: 'test'
  ...
# Subtest: a silent Codex steer cannot block the prompt after that turn settles
ok 156 - a silent Codex steer cannot block the prompt after that turn settles
  ---
  duration_ms: 157.550797
  type: 'test'
  ...
# Subtest: settle-start confirms a running native owner without a saved session in one call
ok 157 - settle-start confirms a running native owner without a saved session in one call
  ---
  duration_ms: 305.133429
  type: 'test'
  ...
# Subtest: settle-start returns unknown promptly when a running native owner never confirms stop
ok 158 - settle-start returns unknown promptly when a running native owner never confirms stop
  ---
  duration_ms: 217.987362
  type: 'test'
  ...
1..158
# tests 158
# suites 0
# pass 158
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27174.839457
```

`node test-support/pick-tests.js --base 416fcce15f6e78d558e66077d7da4d65aee77303`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-agy-balancer.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-asides.test.js viewer/test/app-auto-merge.test.js viewer/test/app-auto-update.test.js viewer/test/app-base-switch.test.js viewer/test/app-chat.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-command-card.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-comparisons.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-edit-stub.test.js viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-reservation.test.js viewer/test/app-gallery-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-harnesses.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-live-restart.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-mockup-access.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-stub.test.js viewer/test/app-new-thread.test.js viewer/test/app-packages.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-polling-admission.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-pr-ci-wait.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-routes.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-project-tools.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-meta.test.js viewer/test/app-settings.test.js viewer/test/app-snapshot.test.js viewer/test/app-thread-helpers.test.js viewer/test/app-thread-list.test.js viewer/test/app-thread-storage.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/graph-auto-layout.test.js viewer/test/multi-repo-projects.test.js viewer/test/pi-project-lead-delivery.test.js viewer/test/problem-report.test.js viewer/test/project-board.test.js viewer/test/project-lead-attachment-history.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead-known-paths.test.js viewer/test/project-lead-memory.test.js viewer/test/project-lead.test.js viewer/test/routes.test.js viewer/test/start-problems.test.js viewer/test/wc-cli.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js
```

`node --test --test-name-pattern=roster\ reconciliation\ retains\ first viewer/test/app-restart-routing.test.js (diagnostic with explicit false temporarily supplied; restored)`

```text
exit 1
TAP version 13
# stall {"thread":"tttttttttttt","at":"2026-12-28T04:28:43.962Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
not ok 1 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 236.358792
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-restart-routing.test.js:791:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

    + []
    - [
    -   'hello',
    -   'later'
    - ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0: 'hello'
    1: 'later'
  actual:
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-restart-routing.test.js:853:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 335.690046
```

`same diagnostic after unsupported lead-input 404 fixture change; explicit false temporarily supplied and restored`

```text
exit 1
TAP version 13
# stall {"thread":"tttttttttttt","at":"2026-12-28T04:29:23.777Z","session":"wc-tttttttttttt-lead","reason":"ended","step":0,"outcome":"reported"}
# Subtest: roster reconciliation retains first messages and settles an interrupted lead start
not ok 1 - roster reconciliation retains first messages and settles an interrupted lead start
  ---
  duration_ms: 255.675201
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-restart-routing.test.js:791:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

    + []
    - [
    -   'hello',
    -   'later'
    - ]

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
    0: 'hello'
    1: 'later'
  actual:
  operator: 'deepStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-restart-routing.test.js:854:16)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 359.020897
```

## Choices

- `threads.js`: Represent a first start known not to have launched with explicit `launch_confirmed: false`; records without the field remain ineligible. The owner-side initialization is still open.
- `threads.js`: `_throw_start_error` is the single internal agent option, filtered by browser inputs.
- Tests: use the existing fake machine and real hub/machine fixtures, with exact messages and restart-context filtering; deliberately mutate the owned code to check assertions.
- Real-service test: route the real machine's hub URL to a temporary fault server only for the unmarked 409 and 500 cases; marked refusals traverse the real hub.
- Reopened-hub test: use an in-process second `Hub`, a held first start and a fake machine; its delivery stub remains incomplete as described above.

## Remaining

Await lead answers on the `sessions.js` and `machine/lib/native/tools.js` owner fixes. Resolve the fails-twice fixture gate with the lead, complete tests 6 and 16 and the first-message queue-owner work, run every required validation and picker-selected viewer Node file, verify mutation sensitivity for the remaining tests, and replace this interim report before submitting a result.

## Update: first-message enqueue grant

The lead granted the narrow `viewer/app/sessions.js` changes in response to the ownership question. Commit `e78025935` implements them separately: `enqueue` accepts a prepared `_entry`, returns without side effects for an existing id, and both the initial and waiting starts call it before their existing save. `viewer/app/threads.js` uses the same entry option for a failure before the lead record existed. The lead did not grant other changes in `sessions.js`; the missing explicit false value for a hub restart is still an open question. The earlier work-item 4 status above is superseded by this update.

Focused checks on `e78025935` covered successful delivery and `user_at`, account waiting and one record after retry, a saved idea retaining its prepared record, and a definite failure and restart. A ready-made entry test also checks the continuation and consent association effects and duplicate suppression. Mutating each first-message push, dropping saved-idea preparation, skipping duplicate detection, and skipping continuation and consent association each made the relevant tests fail; changes were restored.

The picker-selected viewer Node run failed in five files. Two are the known uncommitted tests: the missing start confirmation value and the real hub disposition reason. The other three files are outside this worker's ownership and were rerun individually: the old expectations in `app-packages.test.js` assume no failed lead record or an error answer; `app-live-restart.test.js` expects an error instead of the saved thread. `project-board.test.js` has one old rejection expectation and an archive-visibility failure after opening, which needs the lead's review. These outside failures were reported to the lead; their tests were not changed.

`node --test --test-name-pattern="ready-made queue entry|first message waits with|failed first lead keeps|successful first start|saved idea keeps its first" viewer/test/app-new-thread.test.js viewer/test/app-new-stub.test.js`

```text
exit 0
TAP version 13
# Subtest: a saved idea keeps its first context when the lead fails and restarts
ok 1 - a saved idea keeps its first context when the lead fails and restarts
  ---
  duration_ms: 532.242951
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 2 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 301.036412
  type: 'test'
  ...
# Subtest: a failed first lead keeps the first and later messages for restart
ok 3 - a failed first lead keeps the first and later messages for restart
  ---
  duration_ms: 585.115269
  type: 'test'
  ...
# Subtest: a successful first start delivers its message once in a terminal project
ok 4 - a successful first start delivers its message once in a terminal project
  ---
  duration_ms: 484.747454
  type: 'test'
  ...
# Subtest: a ready-made queue entry gets the normal follow-through side effects once
ok 5 - a ready-made queue entry gets the normal follow-through side effects once
  ---
  duration_ms: 54.248436
  type: 'test'
  ...
1..5
# tests 5
# suites 0
# pass 5
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1490.961004
```

`node test-support/pick-tests.js --base 5db262044`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-archive-confirmed.test.js viewer/test/app-asides.test.js viewer/test/app-auto-merge.test.js viewer/test/app-balancer.test.js viewer/test/app-base-switch.test.js viewer/test/app-chat.test.js viewer/test/app-check-card.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-edit-stub.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-consent.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-follow-up-reservation.test.js viewer/test/app-gallery-recovery.test.js viewer/test/app-gallery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-merged.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-new-stub.test.js viewer/test/app-new-thread.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-packages.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-admission.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-pr-ci-wait.test.js viewer/test/app-project-delegation-ui.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-follow.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-session-meta.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-thread-list.test.js viewer/test/app-thread-storage.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/graph-auto-layout.test.js viewer/test/multi-repo-projects.test.js viewer/test/pi-project-lead-delivery.test.js viewer/test/problem-report.test.js viewer/test/project-board.test.js viewer/test/project-lead-attachment-history.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead-known-paths.test.js viewer/test/project-lead-memory.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js viewer/test/start-problems.test.js viewer/test/wc-cli.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

`picker-selected viewer Node command (first line of the picker output above)`

```text
exit 1
  PASS viewer/test/app-asides.test.js (2.2s) [70/108]
  PASS viewer/test/app-handoff-restart.test.js (2.2s) [71/108]
  PASS viewer/test/app-remove-project.test.js (2.2s) [72/108]
  PASS viewer/test/start-problems.test.js (2.9s) [73/108]
  PASS viewer/test/app-verification-options.test.js (2.0s) [74/108]
  PASS viewer/test/app-edit-stub.test.js (2.2s) [75/108]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (1.8s) [76/108]
  FAIL viewer/test/project-board.test.js (exit 1, 2.0s) [77/108]
  ...
# Subtest: lane visibility rejects invalid lanes and non-boolean values
ok 11 - lane visibility rejects invalid lanes and non-boolean values
  ---
  duration_ms: 16.517024
  type: 'test'
  ...
# Subtest: lane visibility is isolated per project
ok 12 - lane visibility is isolated per project
  ---
  duration_ms: 15.663006
  type: 'test'
  ...
# Subtest: lane visibility supports multi-repo projects
ok 13 - lane visibility supports multi-repo projects
  ---
  duration_ms: 25.474391
  type: 'test'
  ...
# Subtest: auto-only moves place eligible stubs and skip existing choices or opened threads
ok 14 - auto-only moves place eligible stubs and skip existing choices or opened threads
  ---
  duration_ms: 50.711896
  type: 'test'
  ...
# Subtest: auto-only moves validate their flag and group combinations
ok 15 - auto-only moves validate their flag and group combinations
  ---
  duration_ms: 13.722355
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 13
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1965.007702
  PASS viewer/test/app-lead-messages.test.js (1.7s) [78/108]
  PASS viewer/test/app-project-follow-delivery.test.js (1.9s) [79/108]
  PASS viewer/test/app-project-lead-helpers.test.js (1.9s) [80/108]
  PASS viewer/test/app-thread-list.test.js (1.7s) [81/108]
  PASS viewer/test/app-archive-confirmed.test.js (1.7s) [82/108]
  PASS viewer/test/app-repo-law.test.js (1.4s) [83/108]
  PASS viewer/test/app-shared-tools-setting.test.js (1.6s) [84/108]
  PASS viewer/test/app-internal-agents.test.js (1.4s) [85/108]
  PASS viewer/test/app-post-verify.test.js (1.7s) [86/108]
  PASS viewer/test/app-restart-queue.test.js (1.6s) [87/108]
  PASS viewer/test/project-lead-memory.test.js (1.2s) [88/108]
  PASS viewer/test/app-pr-ci-wait.test.js (1.2s) [89/108]
  PASS viewer/test/app-project-delegation-ui.test.js (1.4s) [90/108]
  PASS viewer/test/app-compaction.test.js (1.5s) [91/108]
  PASS viewer/test/app-comparison-workflow-integration.test.js (1.6s) [92/108]
  PASS viewer/test/graph-auto-layout.test.js (0.8s) [93/108]
  PASS viewer/test/app-merged.test.js (0.8s) [94/108]
  PASS viewer/test/app-lead-succession-routing.test.js (0.9s) [95/108]
  PASS viewer/test/app-codex-stop.test.js (0.7s) [96/108]
  PASS viewer/test/app-message-start-recovery.test.js (1.0s) [97/108]
  PASS viewer/test/project-lead-handoffs.test.js (0.5s) [98/108]
  PASS viewer/test/app-follow-through-quota.test.js (0.5s) [99/108]
  PASS viewer/test/app-queue-watchdog.test.js (0.5s) [100/108]
  PASS viewer/test/app-gallery-recovery.test.js (0.7s) [101/108]
  PASS viewer/test/app-succession-policy.test.js (0.7s) [102/108]
  PASS viewer/test/app-thread-storage.test.js (0.4s) [103/108]
  PASS viewer/test/app-session-history.test.js (0.3s) [104/108]
  PASS viewer/test/project-lead-known-paths.test.js (0.3s) [105/108]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.4s) [106/108]
  PASS viewer/test/app-rounds.test.js (0.3s) [107/108]
  PASS viewer/test/app-openrouter-hub.test.js (0.2s) [108/108]
[cache] viewer-node: 103 passed, 5 failed, 1 cached
```

`npm --prefix viewer test -- test/app-packages.test.js`

```text
exit 1
ok 61 - R17 startup replaces a stale historical stamp and keeps an equivalent historical repost
  ---
  duration_ms: 506.868355
  type: 'test'
  ...
# Subtest: R18 confirmation interrupted before recompute recovers on restart
ok 62 - R18 confirmation interrupted before recompute recovers on restart
  ---
  duration_ms: 533.564621
  type: 'test'
  ...
# Subtest: R19 transiently blocked unopened dependents wake exactly once on reconciliation
ok 63 - R19 transiently blocked unopened dependents wake exactly once on reconciliation
  ---
  duration_ms: 18.142931
  type: 'test'
  ...
# Subtest: R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
ok 64 - R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
  ---
  duration_ms: 126.976146
  type: 'test'
  ...
# Subtest: an edited roadmap item starts with its current scope after an unlinked stub was saved
ok 65 - an edited roadmap item starts with its current scope after an unlinked stub was saved
  ---
  duration_ms: 75.556621
  type: 'test'
  ...
# Subtest: an archived member counts as Archived only once no export, import or undo can change its ownership
ok 66 - an archived member counts as Archived only once no export, import or undo can change its ownership
  ---
  duration_ms: 0.45369
  type: 'test'
  ...
# Subtest: a coordinator export carries a member as archived only when its ownership is settled
ok 67 - a coordinator export carries a member as archived only when its ownership is settled
  ---
  duration_ms: 1.190984
  type: 'test'
  ...
# Subtest: a member Archive notice is withheld until ownership resolves, then sent once
ok 68 - a member Archive notice is withheld until ownership resolves, then sent once
  ---
  duration_ms: 0.406079
  type: 'test'
  ...
# Subtest: a coordinator record with no persisted session or queue lists still takes its member Archive notice once
ok 69 - a coordinator record with no persisted session or queue lists still takes its member Archive notice once
  ---
  duration_ms: 0.596424
  type: 'test'
  ...
# Subtest: R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
ok 70 - R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome
  ---
  duration_ms: 633.243249
  type: 'test'
  ...
# Subtest: R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
ok 71 - R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome
  ---
  duration_ms: 650.670498
  type: 'test'
  ...
# Subtest: R22 an away member and a concurrent in-flight reconcile never count an unresolved member
ok 72 - R22 an away member and a concurrent in-flight reconcile never count an unresolved member
  ---
  duration_ms: 83.263881
  type: 'test'
  ...
1..72
# tests 72
# suites 0
# pass 68
# fail 4
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9834.781441
```

`npm --prefix viewer test -- test/app-live-restart.test.js`

```text
exit 1
    # Subtest: ended lead, archive
    ok 3 - ended lead, archive
      ---
      duration_ms: 27.924379
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:37:50.501Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.501Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
    # Subtest: ended lead, archive-confirmed
    ok 4 - ended lead, archive-confirmed
      ---
      duration_ms: 27.041757
      type: 'test'
      ...
    1..4
ok 102 - Archive closes the Restart lead card and a press waiting for admission starts nothing
  ---
  duration_ms: 111.769746
  type: 'test'
  ...
# stall {"thread":"t1","at":"2026-12-28T04:37:50.529Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.529Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.529Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
    # Subtest: slot start succeeds
    ok 1 - slot start succeeds
      ---
      duration_ms: 30.743685
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:37:50.559Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.559Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.559Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.559Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"t1","at":"2026-12-28T04:37:50.559Z","session":"wc-t1-lead-2","reason":"startup","step":2,"outcome":"cleared","cause":"replaced"}
    # Subtest: slot start fails
    ok 2 - slot start fails
      ---
      duration_ms: 46.104723
      type: 'test'
      ...
    1..2
ok 103 - Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
  ---
  duration_ms: 77.286359
  type: 'test'
  ...
# Subtest: a start-problem placement refuses a live restart before stopping its lead
ok 104 - a start-problem placement refuses a live restart before stopping its lead
  ---
  duration_ms: 4.935034
  type: 'test'
  ...
# Subtest: a program becoming unavailable after the stop leaves one waiting card until restart succeeds
ok 105 - a program becoming unavailable after the stop leaves one waiting card until restart succeeds
  ---
  duration_ms: 34.21351
  type: 'test'
  ...
# Subtest: live restart drops an inherited blocked Antigravity pool for a usable AI
ok 106 - live restart drops an inherited blocked Antigravity pool for a usable AI
  ---
  duration_ms: 70.663308
  type: 'test'
  ...
# Subtest: quota alone leaves a live restart waiting after its original lead stops
ok 107 - quota alone leaves a live restart waiting after its original lead stops
  ---
  duration_ms: 9.49113
  type: 'test'
  ...
1..107
# tests 131
# suites 0
# pass 130
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4900.274565
```

`npm --prefix viewer test -- test/project-board.test.js`

```text
exit 1
  ...
# Subtest: agent start and failed launch retain up next; failed stub launch moves to active
not ok 6 - agent start and failed launch retain up next; failed stub launch moves to active
  ---
  duration_ms: 57.902196
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:122:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'rejects'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:135:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: explicit and automatic group state survives board operations
ok 7 - explicit and automatic group state survives board operations
  ---
  duration_ms: 31.261609
  type: 'test'
  ...
# Subtest: setThreadBoard and setThreadLane preserve explicit choices and handle deleted groups
ok 8 - setThreadBoard and setThreadLane preserve explicit choices and handle deleted groups
  ---
  duration_ms: 16.45257
  type: 'test'
  ...
# Subtest: board visibility defaults for new and existing entries and normalizes stored values
ok 9 - board visibility defaults for new and existing entries and normalizes stored values
  ---
  duration_ms: 18.252612
  type: 'test'
  ...
# Subtest: lane visibility persists toggles including all unchecked and re-enabled
ok 10 - lane visibility persists toggles including all unchecked and re-enabled
  ---
  duration_ms: 12.750302
  type: 'test'
  ...
# Subtest: lane visibility rejects invalid lanes and non-boolean values
ok 11 - lane visibility rejects invalid lanes and non-boolean values
  ---
  duration_ms: 10.978231
  type: 'test'
  ...
# Subtest: lane visibility is isolated per project
ok 12 - lane visibility is isolated per project
  ---
  duration_ms: 6.778018
  type: 'test'
  ...
# Subtest: lane visibility supports multi-repo projects
ok 13 - lane visibility supports multi-repo projects
  ---
  duration_ms: 18.52301
  type: 'test'
  ...
# Subtest: auto-only moves place eligible stubs and skip existing choices or opened threads
ok 14 - auto-only moves place eligible stubs and skip existing choices or opened threads
  ---
  duration_ms: 31.06885
  type: 'test'
  ...
# Subtest: auto-only moves validate their flag and group combinations
ok 15 - auto-only moves validate their flag and group combinations
  ---
  duration_ms: 11.021616
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 13
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1367.911311
```

Failure excerpts from `packages-rerun.log`:

```text
not ok 20 - 13 open reuses an unstarted member and refuses a member with a session
  ---
  duration_ms: 41.561541
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:357:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:364:27)
not ok 21 - 14 failed member start recovers by ordinary restart with stub summary
  ---
  duration_ms: 43.776988
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:373:1'
  failureType: 'testCodeFailure'
  error: 'Expected "actual" to be strictly unequal to: 200'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 200
  actual: 200
  operator: 'notStrictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:378:76)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
not ok 49 - R7 restart after a saved link succeeds with no session, a reopened prerequisite and newer unconfirmed roadmap
  ---
  duration_ms: 94.18861
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1128:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1142:12)
not ok 51 - R9 linked start with zero sessions blocks coordinator archive
  ---
  duration_ms: 47.785526
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1177:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    1 !== 0

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-packages.test.js:1186:12)
```

Failure excerpts from `live-restart-rerun.log`:

```text
not ok 94 - the first start still returns its error before the user message is queued
  ---
  duration_ms: 12.727898
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-live-restart.test.js:3983:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      {
        body: {
    +     archived: false,
    +     asides: [],
    +     cards: [],
    +     cli: 'claude',
    +     context: '',
    +     created_at: '2026-12-28T04:37:50.168Z',
```

Failure excerpts from `project-board-rerun.log`:

```text
not ok 3 - browser stub lane is protected, opening preserves group and archive hides placement
  ---
  duration_ms: 314.228472
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:62:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:

    true !== false

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: false
  actual: true
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:73:10)
not ok 6 - agent start and failed launch retain up next; failed stub launch moves to active
  ---
  duration_ms: 57.902196
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:122:1'
  failureType: 'testCodeFailure'
  error: 'Missing expected rejection.'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'rejects'
  stack: |-
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/project-board.test.js:135:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: explicit and automatic group state survives board operations
ok 7 - explicit and automatic group state survives board operations
  ---
```

## Update: ordinary lead launch state

The lead explicitly granted initialization of `launch_confirmed: false` on ordinary lead attempts. Commit `313b806fe` adds it beside `start_unconfirmed` for a dispatched start, and on each new waiting ordinary lead, preserving true and excluding helpers, assistant and project leads. The earlier enqueue fix had already been committed as `e78025935` before this grant; the launch-state change therefore has its own cause-noted follow-up commit rather than rewriting the existing commit.

`viewer/test/app-new-thread.test.js` now covers two failed attempts followed by a later accepted message and restart, the waiting and dispatch saves, an already-confirmed record remaining true, and special/helper exclusion. Removing both initializations makes the waiting and two-attempt tests fail; overwriting true or marking special leads makes the preservation and exclusion assertions fail. Restored code passes the focused checks below. The first-launch worktree/first-message exclusion requested by the lead conflicts with item 3 of the brief, and a clarification was sent; `firstStartQueueTarget` remains unchanged while awaiting that answer. The reopened-hub delivery test is still stopped under the fails-twice rule and the real-service reason fix is awaiting the separate ownership answer.

`node --test --test-name-pattern="lead start saves its message|first message waits with|helper, project lead and assistant|messages remain accepted after two" viewer/test/app-new-thread.test.js`

```text
exit 0
TAP version 13
# Subtest: lead start saves its message and uncertainty before dispatch and clears on a definite result
ok 1 - lead start saves its message and uncertainty before dispatch and clears on a definite result
  ---
  duration_ms: 240.733284
  type: 'test'
  ...
# Subtest: first message waits with the account and is delivered once after the start
ok 2 - first message waits with the account and is delivered once after the start
  ---
  duration_ms: 106.123256
  type: 'test'
  ...
# Subtest: helper, project lead and assistant starts keep their existing request and no uncertainty mark
ok 3 - helper, project lead and assistant starts keep their existing request and no uncertainty mark
  ---
  duration_ms: 291.220585
  type: 'test'
  ...
# Subtest: messages remain accepted after two failed lead attempts
ok 4 - messages remain accepted after two failed lead attempts
  ---
  duration_ms: 574.831937
  type: 'test'
  ...
1..4
# tests 4
# suites 0
# pass 4
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1276.70606
```

`npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js`

```text
exit 0
ok 57 - a marked machine refusal clears the saved lead start
  ---
  duration_ms: 63.782869
  type: 'test'
  ...
# Subtest: a start refusal after branch settlement is marked
ok 58 - a start refusal after branch settlement is marked
  ---
  duration_ms: 3.335086
  type: 'test'
  ...
# Subtest: a saved waiting start that may still run does not report a definite refusal
ok 59 - a saved waiting start that may still run does not report a definite refusal
  ---
  duration_ms: 1.568709
  type: 'test'
  ...
# Subtest: a failed first lead keeps the first and later messages for restart
ok 60 - a failed first lead keeps the first and later messages for restart
  ---
  duration_ms: 542.556569
  type: 'test'
  ...
# Subtest: only explicitly unconfirmed first leads accept messages after ending
ok 61 - only explicitly unconfirmed first leads accept messages after ending
  ---
  duration_ms: 0.467236
  type: 'test'
  ...
# Subtest: an attachment sent after a failed first start is delivered with the kept message
ok 62 - an attachment sent after a failed first start is delivered with the kept message
  ---
  duration_ms: 553.872019
  type: 'test'
  ...
# Subtest: the browser cannot request an agent-style start error
ok 63 - the browser cannot request an agent-style start error
  ---
  duration_ms: 401.789022
  type: 'test'
  ...
# Subtest: an unanswered restart is settled before a second restart delivers retained input
ok 64 - an unanswered restart is settled before a second restart delivers retained input
  ---
  duration_ms: 555.434877
  type: 'test'
  ...
# Subtest: a successful first start delivers its message once in a terminal project
ok 65 - a successful first start delivers its message once in a terminal project
  ---
  duration_ms: 474.083185
  type: 'test'
  ...
# Subtest: a failure before saving the thread leaves no thread
ok 66 - a failure before saving the thread leaves no thread
  ---
  duration_ms: 129.929633
  type: 'test'
  ...
# Subtest: a ready-made queue entry gets the normal follow-through side effects once
ok 67 - a ready-made queue entry gets the normal follow-through side effects once
  ---
  duration_ms: 58.423802
  type: 'test'
  ...
# Subtest: messages remain accepted after two failed lead attempts
ok 68 - messages remain accepted after two failed lead attempts
  ---
  duration_ms: 558.620657
  type: 'test'
  ...
1..68
# tests 68
# suites 0
# pass 68
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 17208.129888
```

## Update: hub refusal reason grant

The lead granted the narrow `machine/lib/native/tools.js` relay fix; commit `defcded80` records the cause and normalizes a non-empty `detail` only when a non-success body has `error: app-error`. Refusal classification and `safeReason` remain in their original branches. The earlier item 8 and test 16 status above is superseded: `viewer/test/app-planning-remote-single.test.js:1239` now passes through the real hub and machine to Codex, MCP and Pi, for a refused disposition and refused session start. It uses a temporary fault server at the hub link for an unmarked 409 and a 500, which each remain unknown. `machine/test/native-runner.test.js:5673` checks a previously refused done card's reason, the unmarked disposition, and credential filtering.

Removing the shared normalization made the unit and real-service tests fail with `app-error`. Additional mutations that bypassed normalization only for done, classified an unmarked disposition as refused, or returned a wrong redaction sentence made their respective assertions fail. All mutations were restored before validation.

The picker-selected machine run passed ten files with one cache hit. The viewer selection passed seven files with one cache hit, including the full real-machine planning file; its sole failing file is outside this worker's ownership. `app-live-restart.test.js` was rerun alone and still has its old assertion that a first start returns 400 instead of the saved thread with 201. The lead was notified; the test was not edited. No browser suite was run, per the brief.

`node --test machine/test/native-runner.test.js`

```text
exit 0
ok 147 - owner distinguishes stopped startup from an unconfirmed startup
  ---
  duration_ms: 32.782431
  type: 'test'
  ...
# Subtest: a definite build startup failure settles its saved receipt
ok 148 - a definite build startup failure settles its saved receipt
  ---
  duration_ms: 8.798634
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its retired receipt
ok 149 - a replacement verifier stopped while starting keeps its retired receipt
  ---
  duration_ms: 6.470038
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its starting receipt
ok 150 - a replacement verifier stopped while starting keeps its starting receipt
  ---
  duration_ms: 6.187036
  type: 'test'
  ...
# Subtest: native tool reasons are filtered before truncation and uncertain writes are stable
ok 151 - native tool reasons are filtered before truncation and uncertain writes are stable
  ---
  duration_ms: 3.147356
  type: 'test'
  ...
# Subtest: uncertain tool replies and disposition reminders preserve their evidence
ok 152 - uncertain tool replies and disposition reminders preserve their evidence
  ---
  duration_ms: 24.985938
  type: 'test'
  ...
# Subtest: Codex MCP and Pi relay native tool failure text
ok 153 - Codex MCP and Pi relay native tool failure text
  ---
  duration_ms: 114.908212
  type: 'test'
  ...
# Subtest: an unanswered steer releases its slot when its turn settles
ok 154 - an unanswered steer releases its slot when its turn settles
  ---
  duration_ms: 0.541518
  type: 'test'
  ...
# Subtest: uncertain input receipt reports its own settled turn from the saved journal
ok 155 - uncertain input receipt reports its own settled turn from the saved journal
  ---
  duration_ms: 7.916232
  type: 'test'
  ...
# Subtest: a silent Codex steer cannot block the prompt after that turn settles
ok 156 - a silent Codex steer cannot block the prompt after that turn settles
  ---
  duration_ms: 92.800614
  type: 'test'
  ...
# Subtest: settle-start confirms a running native owner without a saved session in one call
ok 157 - settle-start confirms a running native owner without a saved session in one call
  ---
  duration_ms: 285.673799
  type: 'test'
  ...
# Subtest: settle-start returns unknown promptly when a running native owner never confirms stop
ok 158 - settle-start returns unknown promptly when a running native owner never confirms stop
  ---
  duration_ms: 240.388611
  type: 'test'
  ...
1..158
# tests 158
# suites 0
# pass 158
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27510.490277
```

`node test-support/pick-tests.js --base ee81a5465`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-live-restart.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-planning-remote-single.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/comparison-worker-results.test.js machine/test/name-guard.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js machine/test/planning-sub-lead.test.js machine/test/project-lead-delegation.test.js
```

`picker-selected machine command (third line of the picker output)`

```text
exit 0
[cache] machine: 1/11 cached (1 via executed-code match) (~1.1s CPU saved), 10 to run
  PASS machine/test/comparison-worker-cleanup.test.js (0.6s) [1/10]
  PASS machine/test/comparison-fallback.test.js (1.5s) [2/10]
  PASS machine/test/comparison-exact-entrypoint.test.js (1.7s) [3/10]
  PASS machine/test/name-guard.test.js (1.9s) [4/10]
  PASS machine/test/native-providers.test.js (3.4s) [5/10]
  PASS machine/test/project-lead-delegation.test.js (4.9s) [6/10]
  PASS machine/test/planning-sub-lead.test.js (5.5s) [7/10]
  PASS machine/test/comparison-launch.test.js (7.2s) [8/10]
  PASS machine/test/comparison-runtime.test.js (10.2s) [9/10]
  PASS machine/test/native-runner.test.js (38.7s) [10/10]
[cache] machine: 10 passed, 0 failed, 1 cached
```

`picker-selected viewer Node command (first line of the picker output)`

```text
exit 1
[cache] viewer-node: 1/9 cached (1 via executed-code match) (~0.2s CPU saved), 8 to run
  PASS viewer/test/app-lead-succession-init.test.js (2.7s) [1/8]
  PASS viewer/test/app-comparison-launch.test.js (4.5s) [2/8]
  FAIL viewer/test/app-live-restart.test.js (exit 1, 8.2s) [3/8]
      ...
    1..2
ok 103 - Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
  ---
  duration_ms: 104.323084
  type: 'test'
  ...
# Subtest: a start-problem placement refuses a live restart before stopping its lead
ok 104 - a start-problem placement refuses a live restart before stopping its lead
  ---
  duration_ms: 6.933978
  type: 'test'
  ...
# Subtest: a program becoming unavailable after the stop leaves one waiting card until restart succeeds
ok 105 - a program becoming unavailable after the stop leaves one waiting card until restart succeeds
  ---
  duration_ms: 46.871271
  type: 'test'
  ...
# Subtest: live restart drops an inherited blocked Antigravity pool for a usable AI
ok 106 - live restart drops an inherited blocked Antigravity pool for a usable AI
  ---
  duration_ms: 77.698573
  type: 'test'
  ...
# Subtest: quota alone leaves a live restart waiting after its original lead stops
ok 107 - quota alone leaves a live restart waiting after its original lead stops
  ---
  duration_ms: 13.504009
  type: 'test'
  ...
1..107
# tests 131
# suites 0
# pass 130
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8181.196465
  PASS viewer/test/app-durable-lead-delivery.test.js (11.9s) [4/8]
  PASS viewer/test/app-native-special.test.js (15.8s) [5/8]
  PASS viewer/test/app-native-history.test.js (16.9s) [6/8]
  PASS viewer/test/app-native-pilot.test.js (49.4s) [7/8]
  PASS viewer/test/app-planning-remote-single.test.js (147.7s) [8/8]
[cache] viewer-node: 7 passed, 1 failed, 1 cached
```

`npm --prefix viewer test -- test/app-live-restart.test.js`

```text
exit 1
    # Subtest: ended lead, archive
    ok 3 - ended lead, archive
      ---
      duration_ms: 26.575335
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:47:36.725Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.725Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
    # Subtest: ended lead, archive-confirmed
    ok 4 - ended lead, archive-confirmed
      ---
      duration_ms: 27.484897
      type: 'test'
      ...
    1..4
ok 102 - Archive closes the Restart lead card and a press waiting for admission starts nothing
  ---
  duration_ms: 113.011655
  type: 'test'
  ...
# stall {"thread":"t1","at":"2026-12-28T04:47:36.753Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.753Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.753Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# Subtest: Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
    # Subtest: slot start succeeds
    ok 1 - slot start succeeds
      ---
      duration_ms: 131.411373
      type: 'test'
      ...
# stall {"thread":"t1","at":"2026-12-28T04:47:36.884Z","session":"wc-t1-lead","reason":"ended","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.884Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"card"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.884Z","session":"wc-t1-lead-2","reason":"startup","step":0,"outcome":"reported"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.884Z","session":"wc-t1-lead","reason":"ended","step":2,"outcome":"cleared","cause":"replaced"}
# stall {"thread":"t1","at":"2026-12-28T04:47:36.884Z","session":"wc-t1-lead-2","reason":"startup","step":2,"outcome":"cleared","cause":"replaced"}
    # Subtest: slot start fails
    ok 2 - slot start fails
      ---
      duration_ms: 55.809624
      type: 'test'
      ...
    1..2
ok 103 - Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure
  ---
  duration_ms: 187.68186
  type: 'test'
  ...
# Subtest: a start-problem placement refuses a live restart before stopping its lead
ok 104 - a start-problem placement refuses a live restart before stopping its lead
  ---
  duration_ms: 143.041198
  type: 'test'
  ...
# Subtest: a program becoming unavailable after the stop leaves one waiting card until restart succeeds
ok 105 - a program becoming unavailable after the stop leaves one waiting card until restart succeeds
  ---
  duration_ms: 28.852919
  type: 'test'
  ...
# Subtest: live restart drops an inherited blocked Antigravity pool for a usable AI
ok 106 - live restart drops an inherited blocked Antigravity pool for a usable AI
  ---
  duration_ms: 70.900982
  type: 'test'
  ...
# Subtest: quota alone leaves a live restart waiting after its original lead stops
ok 107 - quota alone leaves a live restart waiting after its original lead stops
  ---
  duration_ms: 8.794052
  type: 'test'
  ...
1..107
# tests 131
# suites 0
# pass 130
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5242.362193
```

Isolated failure excerpt:

```text
not ok 94 - the first start still returns its error before the user message is queued
  ---
  duration_ms: 18.74522
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w57/viewer/test/app-live-restart.test.js:3983:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly deep-equal:
    + actual - expected

      {
        body: {
    +     archived: false,
    +     asides: [],
    +     cards: [],
    +     cli: 'claude',
    +     context: '',
    +     created_at: '2026-12-28T04:47:36.394Z',
```

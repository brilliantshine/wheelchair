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

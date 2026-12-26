# T2b — message-start retries and stall reporting

## Status and remaining work

The three implementation parts are committed, but this task is **not fully verified**. Cases 12 and 13 still need the requested joined terminal `ActivityTracker` / real roster / quiet-stop / private-recovery fixtures and the native accepted-but-unstarted real-roster fixture. The joined terminal test must prove the redraw-at-two-minutes branch as well. These are missing tests, not a claim that either scenario works; their entry points are `viewer/app/message-start.js:77`, `viewer/app/sessions.js:2578` and `viewer/app/delivery-checks.js:41`. Case 2's post-paste `not_ready` and case 4's physical key counts also lack a fully joined real-machine test; case 11's terminal lead uses a fake machine endpoint. The lead has been notified.

The required suite has one failure outside this task's boundary: `viewer/test/app-queue-watchdog.test.js:45`, assertion line 63. Its `holds` list still includes an old `message_start_failed` card; remove that item from the list of legitimate holds and assert that it does not suppress the queue stall. It also includes a saved unsettled chain with an old alert, which remains a hold because the chain is unsettled. The file's owner must make that change.

## Cause

The controller used fixed attempt budgets and alert dismissal to control retries, and it did not remember a paste across attempts. A retained message could therefore stop retrying or be mistaken for an unsent message. `viewer/app/message-start.js` owns durable attempt and retry state; `quiet.js` owns reporting and `lead-input.js` owns buffered lead receipts.

## Changes

- `viewer/app/message-start.js`: durable chain paste evidence, uncapped Enter-only schedule, single re-paste guard, backwards-compatible refusals, no dismissal authorization, and no-start reporting. Admission is checked before reservation and again before dispatch; late paste evidence removes re-paste permission from an undispatched retry.
- `viewer/app/sessions.js`: connect reports to `quiet.report`, remove old alert and sender notices, and use the shared schedule for buffered lead Enter retries.
- `viewer/app/lead-input.js`: remove the takeover card and report a sustained buffered lead hold without a delivery error.
- `viewer/app/delivery-checks.js`: retain an unsettled chain as a hold, ignore old cards, and let idle-blocked intake set its normal hold.
- Existing message-start, lead delivery and browser tests now exercise retries and stalls. A real machine controller supplies its replies in the joined cases.

## Numbered tests

| # | Test name and file; limits |
|---|---|
| 1 | `machine and hub send an owned draft once despite unreadable evidence or a missing boundary`; `machine and hub send once with an unknown footer or an authored ellipsis` — `viewer/test/app-message-start-core.test.js`. The latter uses the real Codex observation parser. |
| 2 | `machine pre-paste not_ready requeues and the next chain pastes once` — core test; `T2: post-paste not_ready keeps custody and retries Enter after the interval` — recovery test. The post-paste test is synthetic; current machine code normalizes a post-paste refusal to `paste_pending`, covered by the joined case 1. An explicit joined compatibility case is missing. |
| 3 | `chain remembers a paste when a later attempt says it pasted nothing` — core test. |
| 4 | `an active typing transfer holds retries until it ends` — `viewer/test/app-message-start.test.js`; real hub transfer admission is used but machine key counts are simulated. Physical key-count joining remains missing. |
| 5 | `machine and hub never re-paste an empty box with unreadable evidence` — core test; advances four simulated hours. |
| 6 | `retained draft attempts follow all three retry intervals with an injected clock` — core test (12, 20, 4); `retry timing survives rebuilding the hub from disk` — recovery test. The count and restart assertions are in separate tests. |
| 7 | `a retained draft reports at sixty seconds and a changed pane reports immediately` — core test; `automatic retry respects independent holds and exact exit moves the failed start into private recovery once` — integration test; browser test `failed ordinary delivery reports a stall without a missed-message card`. The absence of a separate sender notice is not independently asserted. |
| 8 | `machine and hub leave a foreign draft untouched and report draft` — core test; real controller response, unchanged box, zero Enter keys. |
| 9 | `a dismissed old card and exhausted saved counters do not stop a recovered chain` — `viewer/test/app-message-start-recovery.test.js`, with a rebuilt hub. |
| 10 | `paste_pending after watching releases provisional busy state and retries Enter` — `viewer/test/app-message-start.test.js`. |
| 11 | `takeover_ended buffered receipt reports a stall and retries Enter without a card` — `viewer/test/app-durable-lead-delivery.test.js`, real hub with fake enrolled machine endpoint; no real terminal machine join. |
| 12 | **Missing**: real machine `ActivityTracker`, Enter/redraw samples, ladder stop, private recovery and retained checkout joined in one fixture, including the redraw delay branch. See `viewer/app/message-start.js:77` and `viewer/app/sessions.js:2578`. |
| 13 | **Missing**: native helper accepted-but-unstarted message and stop using the real machine roster. See `viewer/app/message-start.js:77` and `viewer/app/delivery-checks.js:41`. |

## Existing assertions changed

The following previous tests asserted the retired card, dismissal, retry budget or double-allow behavior, changed under Spec `PLAN.md:151-160` and `PLAN.md:193`. Non-card proof, acknowledgement, ordering, identity and custody assertions were retained where applicable.

- `prior proof outranks a duplicate negative after an automatic retry and resolves once` — `PLAN.md:151-160`, `PLAN.md:193`.
- `dispatch failure requires a positive absent status and fresh admission, including after alert` — `PLAN.md:151-160`, `PLAN.md:193`.
- `dismissal is bound once, wrong identities and malformed verdicts do not mutate state` — `PLAN.md:151-160`, `PLAN.md:193`.
- `stopped absent chains alert without dispatch and ACK work survives an empty queue` — `PLAN.md:151-160`, `PLAN.md:193`.
- `only an explicit pre-key initial refusal releases the reservation` — `PLAN.md:151-160`, `PLAN.md:193`.
- `a dismissal is spent by a terminal retry and another unsafe result reopens the alert` — `PLAN.md:151-160`, `PLAN.md:193`.
- `unavailable recovery reopens once, preserves authorization and resolves on late proof` — `PLAN.md:151-160`, `PLAN.md:193`.
- `lookup deadline reopens once and a valid retry resolves the replacement` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T2: not_ready on automatic attempt consumes no budget and next tick mints same allow` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T3: paste_unconfirmed triggers automatic attempt with both allows and enter_only counts one` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T4: two enter_only actions exhaust enter_only; third need with paste also used raises stuck alert` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T7: held_takeover posts no card; started from status scan settles once; second started does not duplicate` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T8: takeover_ended raises alert naming terminal takeover` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T9: continuity reason typed alerts; dismiss sends user attempt with both allows; refusal keeps alerting without duplicate open card` — `PLAN.md:151-160`, `PLAN.md:193`.
- `T10: provider_queued alerts only after 10 min` — `PLAN.md:151-160`, `PLAN.md:193`.
- `E: screen_unsafe on automatic attempt raises stuck alert with wording depending on no_keys` — `PLAN.md:151-160`, `PLAN.md:193`.
- `F: three automatic attempts with action none unstarted alert on third and send no fourth automatic attempt` — `PLAN.md:151-160`, `PLAN.md:193`.
- `G: user attempt enter_only action does not consume automatic enter_only_count` — `PLAN.md:151-160`, `PLAN.md:193`.
- `I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts` — `PLAN.md:151-160`, `PLAN.md:193`.
- `K: message_start_failed wording for unstarted and screen_unsafe, and open alert body updates on more specific reason` — `PLAN.md:151-160`, `PLAN.md:193`.
- `a completed start after a draft mismatch closes the warning and advances the queue once` — `PLAN.md:151-160`, `PLAN.md:193`.
- `automatic retry respects independent holds and exact exit moves the failed start into private recovery once` — `PLAN.md:151-160`, `PLAN.md:193`.
- `lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted` — `PLAN.md:151-160`, `PLAN.md:193`.
- `takeover_ended buffered receipt surfaces a needs card with human wording and resolves on settlement` — `PLAN.md:157`, `PLAN.md:193`.
- Browser `failed ordinary delivery offers the agent terminal and hands dismissal to recovery` — `PLAN.md:160`, `PLAN.md:193`.

The watchdog assertion named above was not edited. Tests were not deleted to make a gate pass.

## Documentation for T5

- `viewer/AGENTS.md:27` still says message-start owns failed-delivery dismissal.
- `docs/guide/README.md:22` still promises alert dismissal for missed messages.
- `docs/guide/threads.md:154-156` still describes two Enter attempts, a missed-message needs card, dismissal to retry and a takeover card. The new retry cadence and ladder reporting replace those statements.
- `docs/guide/threads.md:112` describes takeover leaving a draft waiting for an empty composer; the buffered owned-draft retry no longer always does that.

## Choices

- `message-start.js`: report `not_sent` for `paste_pending`; use conservative `may_have_been_received` for other post-paste reasons unless no paste was recorded.
- `message-start.js`: recheck existing admission before reserving a retry as well as before dispatch, so typing holds continue to scan the last actual attempt.
- `message-start.js`: when late paste evidence arrives, clear re-paste permission only on a reserved or positively absent attempt; an already-dispatched payload is not rewritten.
- `lead-input.js`: persist buffered retry start and last-dispatch times with the existing receipt, using the hub clock.
- Tests: use separate injected-clock count and hub-rebuild assertions; the remaining coverage gaps are listed above.

## Visual check

The updated isolated Playwright test captured `/tmp/wc-1000/c1e24a736807/wc-scratch-qJypS1/message-start.png`; the thread showed no missed-message card and the Needs you count was zero. There was no mockup.

## Validation

Every block is the captured command tail, with the worktree and temp roots redacted. The first combined run included 24 failures from legacy card/budget assertions; after migration only the other worker's watchdog assertion remained. The initial foreign-draft fixture failed because it omitted `continuityNow.client_activity`; the corrected real-controller fixture passed. The picker Node and browser runs occurred before the final focused test additions; their sole failures were respectively the outside-boundary watchdog assertion and the now-updated browser card assertion. The updated browser file passed afterward. No full run was started.

### Part 1 focused controller tests

Command: `node --test --test-name-pattern='chain remembers a paste|enter retry schedule changes' viewer/test/app-message-start-core.test.js`

`part1.log`: `exit 0`

```text
TAP version 13
# Subtest: chain remembers a paste when a later attempt says it pasted nothing
ok 1 - chain remembers a paste when a later attempt says it pasted nothing
  ---
  duration_ms: 2.735534
  type: 'test'
  ...
# Subtest: enter retry schedule changes cadence without a retry limit
ok 2 - enter retry schedule changes cadence without a retry limit
  ---
  duration_ms: 0.278033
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
# duration_ms 58.340957
```

### Part 2 focused controller tests

Command: `node --test --test-name-pattern='chain remembers a paste|enter retry schedule changes|retained draft reports|legacy alert and exhausted' viewer/test/app-message-start-core.test.js`

`part2.log`: `exit 0`

```text
TAP version 13
# Subtest: chain remembers a paste when a later attempt says it pasted nothing
ok 1 - chain remembers a paste when a later attempt says it pasted nothing
  ---
  duration_ms: 2.58698
  type: 'test'
  ...
# Subtest: enter retry schedule changes cadence without a retry limit
ok 2 - enter retry schedule changes cadence without a retry limit
  ---
  duration_ms: 0.238628
  type: 'test'
  ...
# Subtest: a retained draft reports at sixty seconds and a changed pane reports immediately
ok 3 - a retained draft reports at sixty seconds and a changed pane reports immediately
  ---
  duration_ms: 0.561336
  type: 'test'
  ...
# Subtest: legacy alert and exhausted counters cannot block an automatic retry
ok 4 - legacy alert and exhausted counters cannot block an automatic retry
  ---
  duration_ms: 0.27645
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
# duration_ms 69.270007
```

### Required combined suite, first run

Command: `cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-lead-messages.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-quiet.test.js`

`required.log`: `exit 1`

```text
ok 171 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 82.702548
  type: 'test'
  ...
# stall {"thread":"3299776ab867","at":"2026-12-26T10:35:17.543Z","session":"wc-3299776ab867-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"3299776ab867","at":"2026-12-26T10:35:17.544Z","session":"wc-3299776ab867-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 172 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 74.936018
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 173 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 33.053731
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 174 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 17.549596
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 175 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 83.659162
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:35:17.695Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 176 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 18.716503
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 177 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 14.28625
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 178 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 80.198196
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 179 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 63.013911
  type: 'test'
  ...
1..179
# tests 182
# suites 0
# pass 158
# fail 24
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15838.282552
```

### Migrated three-file suite, initial failed setup (edit path was wrong; suite still ran)

Command: `cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js`

`migrated.log`: `exit 1`

```text
  ---
  duration_ms: 20.409066
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:129:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'answered')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:140:36)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: empty queue status applies proof after an old transport receipt and hides private watch fields
ok 36 - empty queue status applies proof after an old transport receipt and hides private watch fields
  ---
  duration_ms: 18.442246
  type: 'test'
  ...
# Subtest: automatic retry respects independent holds and exact exit moves the failed start into private recovery once
not ok 37 - automatic retry respects independent holds and exact exit moves the failed start into private recovery once
  ---
  duration_ms: 27.784698
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:183:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    0 !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 0
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:204:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# stall {"thread":"f09217b48f6c","at":"2026-12-26T10:39:04.663Z","session":"wc-f09217b48f6c-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f09217b48f6c","at":"2026-12-26T10:39:04.663Z","session":"wc-f09217b48f6c-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
not ok 38 - lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
  ---
  duration_ms: 13.977877
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start.test.js:246:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    0 !== 1
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 1
  actual: 0
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start.test.js:256:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: a reservation from before upgrade keeps the legacy ID and saved payload
ok 39 - a reservation from before upgrade keeps the legacy ID and saved payload
  ---
  duration_ms: 13.046532
  type: 'test'
  ...
1..39
# tests 39
# suites 0
# pass 36
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 516.915924
```

### Migrated three-file suite

Command: `node --test viewer/test/app-message-start.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js`

`migrated2.log`: `exit 0`

```text
  duration_ms: 128.705765
  type: 'test'
  ...
# stall {"thread":"899778a137bf","at":"2023-11-14T22:18:20.000Z","session":"wc-899778a137bf-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"899778a137bf","at":"2023-11-14T22:18:20.000Z","session":"wc-899778a137bf-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"ce9ce35d2448","at":"2023-11-14T22:18:20.000Z","session":"wc-ce9ce35d2448-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"ce9ce35d2448","at":"2023-11-14T22:18:20.000Z","session":"wc-ce9ce35d2448-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts
ok 31 - I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts
  ---
  duration_ms: 125.598868
  type: 'test'
  ...
# stall {"thread":"dcd4a49bfc03","at":"2023-11-14T22:14:20.000Z","session":"wc-dcd4a49bfc03-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"dcd4a49bfc03","at":"2023-11-14T22:14:20.000Z","session":"wc-dcd4a49bfc03-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: K: stalled queue is updated to draft on a later foreign-text verdict
ok 32 - K: stalled queue is updated to draft on a later foreign-text verdict
  ---
  duration_ms: 119.663849
  type: 'test'
  ...
# stall {"thread":"2d26b44e8f68","at":"2023-11-14T22:13:20.000Z","session":"wc-2d26b44e8f68-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"2d26b44e8f68","at":"2023-11-14T22:13:20.000Z","session":"wc-2d26b44e8f68-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
ok 33 - L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
  ---
  duration_ms: 66.609218
  type: 'test'
  ...
# Subtest: authenticated positive event settles a reserved delivery before its late reply, once
ok 34 - authenticated positive event settles a reserved delivery before its late reply, once
  ---
  duration_ms: 294.335697
  type: 'test'
  ...
# Subtest: a completed start after a draft mismatch closes the warning and advances the queue once
ok 35 - a completed start after a draft mismatch closes the warning and advances the queue once
  ---
  duration_ms: 169.009943
  type: 'test'
  ...
# Subtest: empty queue status applies proof after an old transport receipt and hides private watch fields
ok 36 - empty queue status applies proof after an old transport receipt and hides private watch fields
  ---
  duration_ms: 132.558671
  type: 'test'
  ...
# stall {"thread":"7b8e11a753fc","at":"2026-12-26T10:39:24.243Z","session":"wc-7b8e11a753fc-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"7b8e11a753fc","at":"2026-12-26T10:39:24.243Z","session":"wc-7b8e11a753fc-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"7b8e11a753fc","at":"2026-12-26T10:39:24.243Z","session":"wc-7b8e11a753fc-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: automatic retry respects independent holds and exact exit moves the failed start into private recovery once
ok 37 - automatic retry respects independent holds and exact exit moves the failed start into private recovery once
  ---
  duration_ms: 137.077504
  type: 'test'
  ...
# stall {"thread":"546882e1ce19","at":"2026-12-26T10:39:24.382Z","session":"wc-546882e1ce19-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"546882e1ce19","at":"2026-12-26T10:39:24.382Z","session":"wc-546882e1ce19-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"546882e1ce19","at":"2026-12-26T10:39:24.382Z","session":"wc-546882e1ce19-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
ok 38 - lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
  ---
  duration_ms: 149.497324
  type: 'test'
  ...
# Subtest: a reservation from before upgrade keeps the legacy ID and saved payload
ok 39 - a reservation from before upgrade keeps the legacy ID and saved payload
  ---
  duration_ms: 65.099614
  type: 'test'
  ...
1..39
# tests 39
# suites 0
# pass 39
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2338.850788
```

### Required combined suite after migration

Command: `cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-lead-messages.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-quiet.test.js`

`required2.log`: `exit 1`

```text
ok 173 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 72.575072
  type: 'test'
  ...
# stall {"thread":"b43034e52afc","at":"2026-12-26T10:40:15.178Z","session":"wc-b43034e52afc-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"b43034e52afc","at":"2026-12-26T10:40:15.178Z","session":"wc-b43034e52afc-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 174 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 68.93784
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 175 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 36.892626
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 176 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 18.959427
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 177 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 75.912691
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:40:15.338Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 178 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 29.560881
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 179 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 16.133068
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 180 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 83.859837
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 181 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 89.546398
  type: 'test'
  ...
1..181
# tests 184
# suites 0
# pass 183
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16478.909785
```

### Outside-boundary watchdog file alone

Command: `node --test viewer/test/app-queue-watchdog.test.js`

`watchdog.log`: `exit 1`

```text
  ...
# Subtest: pending helper stop preserves a live queue until the exact roster reconciles it
ok 9 - pending helper stop preserves a live queue until the exact roster reconciles it
  ---
  duration_ms: 23.920237
  type: 'test'
  ...
# Subtest: recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
ok 10 - recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
  ---
  duration_ms: 5.266957
  type: 'test'
  ...
# Subtest: private notice reminder and terminal refusal transfer custody once without a warning
ok 11 - private notice reminder and terminal refusal transfer custody once without a warning
  ---
  duration_ms: 1.66946
  type: 'test'
  ...
# Subtest: acceptance survives an owner exit without settling the helper item
ok 12 - acceptance survives an owner exit without settling the helper item
  ---
  duration_ms: 0.383656
  type: 'test'
  ...
# Subtest: departed owner notice reconciles the original exact receipt before advancing on restart
    # Subtest: accepted
    ok 1 - accepted
      ---
      duration_ms: 14.474539
      type: 'test'
      ...
    # Subtest: no_effect
    ok 2 - no_effect
      ---
      duration_ms: 12.749792
      type: 'test'
      ...
    # Subtest: pending
    ok 3 - pending
      ---
      duration_ms: 12.903377
      type: 'test'
      ...
    1..3
ok 13 - departed owner notice reconciles the original exact receipt before advancing on restart
  ---
  duration_ms: 40.912933
  type: 'test'
  ...
# Subtest: priority insertion keeps the stall and its original clock
ok 14 - priority insertion keeps the stall and its original clock
  ---
  duration_ms: 13.122838
  type: 'test'
  ...
# stall {"thread":"19eb984cd245","at":"2026-12-26T10:40:23.030Z","session":"wc-19eb984cd245-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"19eb984cd245","at":"2026-12-26T10:40:23.041Z","session":"wc-19eb984cd245-lead","reason":"queue","step":0,"outcome":"cleared","cause":"queue"}
# Subtest: only the message that stalled clears a lead stall when it is taken back
ok 15 - only the message that stalled clears a lead stall when it is taken back
  ---
  duration_ms: 20.0619
  type: 'test'
  ...
# stall {"thread":"280a4d8ff7c0","at":"2026-12-26T10:40:23.051Z","session":"wc-280a4d8ff7c0-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: dropping an obsolete queue head clears its stall
ok 16 - dropping an obsolete queue head clears its stall
  ---
  duration_ms: 10.648955
  type: 'test'
  ...
1..16
# tests 19
# suites 0
# pass 18
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 399.862789
```

### Picker-selected viewer Node files

`picker-viewer.log`: `exit 1`

```text
  PASS viewer/test/app-handoff.test.js (5.6s) [41/79]
  PASS viewer/test/app-follow-through-publication.test.js (5.7s) [42/79]
  PASS viewer/test/app-comparison-fallback.test.js (5.9s) [43/79]
  PASS viewer/test/app-comparison-launch.test.js (6.6s) [44/79]
  PASS viewer/test/char-hub-dispatch.test.js (7.0s) [45/79]
  PASS viewer/test/app-idle-backstop.test.js (6.2s) [46/79]
  PASS viewer/test/app-report-retry.test.js (3.6s) [47/79]
  PASS viewer/test/app-project-schedule-delivery.test.js (7.0s) [48/79]
  PASS viewer/test/app-durable-delivery-admission.test.js (3.7s) [49/79]
  PASS viewer/test/multi-repo-projects.test.js (3.6s) [50/79]
  PASS viewer/test/app-hub-runtime.test.js (5.0s) [51/79]
  PASS viewer/test/app-scan-hot-paths.test.js (4.7s) [52/79]
  PASS viewer/test/app-remove-project.test.js (3.4s) [53/79]
  PASS viewer/test/app-handoff-restart.test.js (3.6s) [54/79]
  PASS viewer/test/app-archive-confirmed-gaps.test.js (2.9s) [55/79]
  PASS viewer/test/app-verification-options.test.js (2.9s) [56/79]
  PASS viewer/test/app-lead-succession-init.test.js (3.4s) [57/79]
  PASS viewer/test/app-follow-through.test.js (2.9s) [58/79]
  PASS viewer/test/app-restart-queue.test.js (2.6s) [59/79]
  PASS viewer/test/app-project-lead-helpers.test.js (2.9s) [60/79]
  PASS viewer/test/app-post-verify.test.js (2.6s) [61/79]
  PASS viewer/test/app-comparison-workflow-integration.test.js (2.1s) [62/79]
  PASS viewer/test/app-lead-messages.test.js (3.0s) [63/79]
  PASS viewer/test/app-compaction.test.js (2.0s) [64/79]
  PASS viewer/test/app-shared-tools-setting.test.js (2.2s) [65/79]
  PASS viewer/test/app-repo-law.test.js (2.1s) [66/79]
  PASS viewer/test/app-internal-agents.test.js (2.1s) [67/79]
  PASS viewer/test/app-lead-succession-routing.test.js (1.4s) [68/79]
  PASS viewer/test/app-project-follow-delivery.test.js (2.6s) [69/79]
  PASS viewer/test/app-restart-routing.test.js (1.9s) [70/79]
  PASS viewer/test/app-codex-stop.test.js (1.1s) [71/79]
  PASS viewer/test/app-succession-policy.test.js (1.0s) [72/79]
  PASS viewer/test/project-lead-handoffs.test.js (0.8s) [73/79]
  FAIL viewer/test/app-queue-watchdog.test.js (exit 1, 0.8s) [74/79]
      ---
      duration_ms: 18.865252
      type: 'test'
      ...
    1..3
ok 13 - departed owner notice reconciles the original exact receipt before advancing on restart
  ---
  duration_ms: 65.001431
  type: 'test'
  ...
# Subtest: priority insertion keeps the stall and its original clock
ok 14 - priority insertion keeps the stall and its original clock
  ---
  duration_ms: 25.726444
  type: 'test'
  ...
# stall {"thread":"98425dc0071e","at":"2026-12-26T10:43:30.767Z","session":"wc-98425dc0071e-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"98425dc0071e","at":"2026-12-26T10:43:30.778Z","session":"wc-98425dc0071e-lead","reason":"queue","step":0,"outcome":"cleared","cause":"queue"}
# Subtest: only the message that stalled clears a lead stall when it is taken back
ok 15 - only the message that stalled clears a lead stall when it is taken back
  ---
  duration_ms: 26.932698
  type: 'test'
  ...
# stall {"thread":"f07830743811","at":"2026-12-26T10:43:30.797Z","session":"wc-f07830743811-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: dropping an obsolete queue head clears its stall
ok 16 - dropping an obsolete queue head clears its stall
  ---
  duration_ms: 18.265944
  type: 'test'
  ...
1..16
# tests 19
# suites 0
# pass 18
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 753.954954
  PASS viewer/test/app-follow-through-quota.test.js (0.8s) [75/79]
  PASS viewer/test/app-session-history.test.js (0.5s) [76/79]
  PASS viewer/test/app-thread-storage.test.js (0.7s) [77/79]
  PASS viewer/test/app-activity.test.js (0.4s) [78/79]
  PASS viewer/test/app-lead-receipt-limits.test.js (0.5s) [79/79]
[cache] viewer-node: 78 passed, 1 failed, 0 cached
```

### Picker-selected browser files

`picker-browser.log`: `exit 1`

```text
[cache] viewer-browser: 0/4 cached (~0.0s CPU saved), 4 to run
  FAIL viewer/test/app-message-start.spec.js (exit 1, 2.6s) [1/4]
Running 1 test using 1 worker

(node:1868035) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✘  1 [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery (443ms)


  1) [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery 

    Error: expect(received).toBeTruthy()

    Received: undefined

      32 |   const before = await read();
      33 |   const card = before.cards.find(c => c.reason === 'message_start_failed');
    > 34 |   expect(card).toBeTruthy();
         |                ^
      35 |   expect(card.answered).toBe(false);
      36 |   await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${card.id}`);
      37 |   const alert = page.locator(`#card-${card.id}`);
        at <worktree>/viewer/test/app-message-start.spec.js:34:16

    Error Context: test-results/app-message-start-failed-o-aa953-hands-dismissal-to-recovery-chromium/error-context.md

    Error Context: test-results/app-message-start-failed-o-aa953-hands-dismissal-to-recovery-chromium/error-context.md

  1 failed
    [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery offers the agent terminal and hands dismissal to recovery
  PASS viewer/test/app-send-now.spec.js (43.9s) [2/4]
  PASS viewer/test/app-project-lead.spec.js (99.1s) [3/4]
  PASS viewer/test/app-assistant-popup.spec.js (182.3s) [4/4]
[cache] viewer-browser: 3 passed, 1 failed, 0 cached
```

### Updated browser card test

Command: `WC_MESSAGE_START_CAPTURE=<scratch>/message-start.png npm --prefix viewer run test:browser -- test/app-message-start.spec.js`

`browser-updated.log`: `exit 0`

```text

> agent-graph-viewer@1.0.0 test:browser
> exec node ../test-support/viewer-browser-run.js test/app-message-start.spec.js


Running 1 test using 1 worker

(node:1941704) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 [chromium] › test/app-message-start.spec.js:14:1 › failed ordinary delivery reports a stall without a missed-message card (533ms)

  1 passed (1.4s)
```

### Joined evidence and null boundary

Command: `node --test --test-name-pattern='machine and hub send an owned draft' viewer/test/app-message-start-core.test.js`

`joined.log`: `exit 0`

```text
TAP version 13
# Subtest: machine and hub send an owned draft once despite unreadable evidence or a missing boundary
ok 1 - machine and hub send an owned draft once despite unreadable evidence or a missing boundary
  ---
  duration_ms: 10.026542
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 74.212002
```

### Clock schedule

Command: `node --test --test-name-pattern='retained draft attempts follow' viewer/test/app-message-start-core.test.js`

`schedule.log`: `exit 0`

```text
TAP version 13
# Subtest: retained draft attempts follow all three retry intervals with an injected clock
ok 1 - retained draft attempts follow all three retry intervals with an injected clock
  ---
  duration_ms: 13.427632
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 87.759482
```

### Buffered lead integration

Command: `node --test --test-name-pattern='takeover_ended buffered receipt' viewer/test/app-durable-lead-delivery.test.js`

`leadtest.log`: `exit 0`

```text
TAP version 13
# stall {"thread":"t1","at":"2023-11-14T22:14:20.000Z","session":"wc-t1-lead","reason":"queue","step":0,"outcome":"reported"}
# Subtest: takeover_ended buffered receipt reports a stall and retries Enter without a card
ok 1 - takeover_ended buffered receipt reports a stall and retries Enter without a card
  ---
  duration_ms: 261.854764
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 422.638854
```

### Typing and provisional busy

Command: `node --test --test-name-pattern='active typing transfer|paste_pending after watching' viewer/test/app-message-start.test.js`

`lease.log`: `exit 0`

```text
TAP version 13
# Subtest: paste_pending after watching releases provisional busy state and retries Enter
ok 1 - paste_pending after watching releases provisional busy state and retries Enter
  ---
  duration_ms: 65.312107
  type: 'test'
  ...
# stall {"thread":"a620dca4daf3","at":"2026-12-26T10:51:02.756Z","session":"wc-a620dca4daf3-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"a620dca4daf3","at":"2026-12-26T10:51:02.756Z","session":"wc-a620dca4daf3-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"a620dca4daf3","at":"2026-12-26T10:51:02.756Z","session":"wc-a620dca4daf3-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: an active typing transfer holds retries until it ends
ok 2 - an active typing transfer holds retries until it ends
  ---
  duration_ms: 24.668838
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
# duration_ms 185.187859
```

### Hub rebuild timing

Command: `node --test --test-name-pattern='retry timing survives' viewer/test/app-message-start-recovery.test.js`

`restart.log`: `exit 0`

```text
TAP version 13
# Subtest: retry timing survives rebuilding the hub from disk
ok 1 - retry timing survives rebuilding the hub from disk
  ---
  duration_ms: 83.099634
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 175.895506
```

### Focused message-start files after admission fix

Command: `node --test viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js`

`focused-final.log`: `exit 0`

```text
# stall {"thread":"08d99e385823","at":"2023-11-14T22:13:20.000Z","session":"wc-08d99e385823-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"08d99e385823","at":"2023-11-14T22:13:20.000Z","session":"wc-08d99e385823-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
ok 38 - L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
  ---
  duration_ms: 12.788112
  type: 'test'
  ...
# Subtest: retry timing survives rebuilding the hub from disk
ok 39 - retry timing survives rebuilding the hub from disk
  ---
  duration_ms: 33.228477
  type: 'test'
  ...
# Subtest: authenticated positive event settles a reserved delivery before its late reply, once
ok 40 - authenticated positive event settles a reserved delivery before its late reply, once
  ---
  duration_ms: 111.73185
  type: 'test'
  ...
# Subtest: a completed start after a draft mismatch closes the warning and advances the queue once
ok 41 - a completed start after a draft mismatch closes the warning and advances the queue once
  ---
  duration_ms: 29.220432
  type: 'test'
  ...
# Subtest: empty queue status applies proof after an old transport receipt and hides private watch fields
ok 42 - empty queue status applies proof after an old transport receipt and hides private watch fields
  ---
  duration_ms: 21.427756
  type: 'test'
  ...
# stall {"thread":"7fed2a2f8f88","at":"2026-12-26T10:51:35.710Z","session":"wc-7fed2a2f8f88-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"7fed2a2f8f88","at":"2026-12-26T10:51:35.710Z","session":"wc-7fed2a2f8f88-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"7fed2a2f8f88","at":"2026-12-26T10:51:35.710Z","session":"wc-7fed2a2f8f88-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: automatic retry respects independent holds and exact exit moves the failed start into private recovery once
ok 43 - automatic retry respects independent holds and exact exit moves the failed start into private recovery once
  ---
  duration_ms: 32.927178
  type: 'test'
  ...
# stall {"thread":"c13f4d9bb48a","at":"2026-12-26T10:51:35.744Z","session":"wc-c13f4d9bb48a-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"c13f4d9bb48a","at":"2026-12-26T10:51:35.744Z","session":"wc-c13f4d9bb48a-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"c13f4d9bb48a","at":"2026-12-26T10:51:35.744Z","session":"wc-c13f4d9bb48a-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
ok 44 - lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
  ---
  duration_ms: 26.7403
  type: 'test'
  ...
# Subtest: a reservation from before upgrade keeps the legacy ID and saved payload
ok 45 - a reservation from before upgrade keeps the legacy ID and saved payload
  ---
  duration_ms: 13.098098
  type: 'test'
  ...
# Subtest: paste_pending after watching releases provisional busy state and retries Enter
ok 46 - paste_pending after watching releases provisional busy state and retries Enter
  ---
  duration_ms: 18.706518
  type: 'test'
  ...
# stall {"thread":"dbb3566cd467","at":"2026-12-26T10:51:35.802Z","session":"wc-dbb3566cd467-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"dbb3566cd467","at":"2026-12-26T10:51:35.802Z","session":"wc-dbb3566cd467-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"dbb3566cd467","at":"2026-12-26T10:51:35.802Z","session":"wc-dbb3566cd467-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: an active typing transfer holds retries until it ends
ok 47 - an active typing transfer holds retries until it ends
  ---
  duration_ms: 24.026026
  type: 'test'
  ...
1..47
# tests 47
# suites 0
# pass 47
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 541.727492
```

### Required combined suite after implementation

Command: `cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-lead-messages.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-quiet.test.js`

`required-final.log`: `exit 1`

```text
ok 179 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 50.944156
  type: 'test'
  ...
# stall {"thread":"f9f2107f5edc","at":"2026-12-26T10:51:08.622Z","session":"wc-f9f2107f5edc-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f9f2107f5edc","at":"2026-12-26T10:51:08.622Z","session":"wc-f9f2107f5edc-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 180 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 42.93366
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 181 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 23.807787
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 182 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 13.582156
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 183 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 54.208833
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:51:08.729Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 184 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 16.489018
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 185 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 11.061063
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 186 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 53.973202
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 187 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 49.091023
  type: 'test'
  ...
1..187
# tests 190
# suites 0
# pass 189
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13776.311349
```

### Joined pre-paste refusal and unreadable empty box

Command: `node --test --test-name-pattern='machine pre-paste|machine and hub never re-paste' viewer/test/app-message-start-core.test.js`

`joined-more.log`: `exit 0`

```text
TAP version 13
# Subtest: machine pre-paste not_ready requeues and the next chain pastes once
ok 1 - machine pre-paste not_ready requeues and the next chain pastes once
  ---
  duration_ms: 6.041431
  type: 'test'
  ...
# Subtest: machine and hub never re-paste an empty box with unreadable evidence
ok 2 - machine and hub never re-paste an empty box with unreadable evidence
  ---
  duration_ms: 4.070042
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
# duration_ms 58.69879
```

### Foreign draft first fixture

Command: `node --test --test-name-pattern='machine and hub leave a foreign' viewer/test/app-message-start-core.test.js`

`foreign.log`: `exit 1`

```text
TAP version 13
# Subtest: machine and hub leave a foreign draft untouched and report draft
not ok 1 - machine and hub leave a foreign draft untouched and report draft
  ---
  duration_ms: 6.209493
  type: 'test'
  location: '<worktree>/viewer/test/app-message-start-core.test.js:341:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + undefined
    - 'foreign_text'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'foreign_text'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (<worktree>/viewer/test/app-message-start-core.test.js:359:10)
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
# duration_ms 50.905702
```

### Foreign draft corrected fixture

Command: `node --test --test-name-pattern='machine and hub leave a foreign' viewer/test/app-message-start-core.test.js`

`foreign2.log`: `exit 0`

```text
TAP version 13
# Subtest: machine and hub leave a foreign draft untouched and report draft
ok 1 - machine and hub leave a foreign draft untouched and report draft
  ---
  duration_ms: 6.84412
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 51.857687
```

### Footer and ellipsis

Command: `node --test --test-name-pattern='unknown footer or an authored ellipsis' viewer/test/app-message-start-core.test.js`

`footer.log`: `exit 0`

```text
TAP version 13
# Subtest: machine and hub send once with an unknown footer or an authored ellipsis
ok 1 - machine and hub send once with an unknown footer or an authored ellipsis
  ---
  duration_ms: 24.495475
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 79.785332
```

### Focused message-start files with joined tests

Command: `node --test viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js`

`joined-final.log`: `exit 0`

```text
# stall {"thread":"297c5f12fbef","at":"2023-11-14T22:13:20.000Z","session":"wc-297c5f12fbef-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"297c5f12fbef","at":"2023-11-14T22:13:20.000Z","session":"wc-297c5f12fbef-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
ok 42 - L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
  ---
  duration_ms: 12.836326
  type: 'test'
  ...
# Subtest: retry timing survives rebuilding the hub from disk
ok 43 - retry timing survives rebuilding the hub from disk
  ---
  duration_ms: 36.357043
  type: 'test'
  ...
# Subtest: authenticated positive event settles a reserved delivery before its late reply, once
ok 44 - authenticated positive event settles a reserved delivery before its late reply, once
  ---
  duration_ms: 116.83372
  type: 'test'
  ...
# Subtest: a completed start after a draft mismatch closes the warning and advances the queue once
ok 45 - a completed start after a draft mismatch closes the warning and advances the queue once
  ---
  duration_ms: 30.43478
  type: 'test'
  ...
# Subtest: empty queue status applies proof after an old transport receipt and hides private watch fields
ok 46 - empty queue status applies proof after an old transport receipt and hides private watch fields
  ---
  duration_ms: 21.170282
  type: 'test'
  ...
# stall {"thread":"666e72e8497e","at":"2026-12-26T10:55:03.484Z","session":"wc-666e72e8497e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"666e72e8497e","at":"2026-12-26T10:55:03.484Z","session":"wc-666e72e8497e-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"666e72e8497e","at":"2026-12-26T10:55:03.484Z","session":"wc-666e72e8497e-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: automatic retry respects independent holds and exact exit moves the failed start into private recovery once
ok 47 - automatic retry respects independent holds and exact exit moves the failed start into private recovery once
  ---
  duration_ms: 31.91647
  type: 'test'
  ...
# stall {"thread":"1cbaf3653c67","at":"2026-12-26T10:55:03.517Z","session":"wc-1cbaf3653c67-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"1cbaf3653c67","at":"2026-12-26T10:55:03.517Z","session":"wc-1cbaf3653c67-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"1cbaf3653c67","at":"2026-12-26T10:55:03.517Z","session":"wc-1cbaf3653c67-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
ok 48 - lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
  ---
  duration_ms: 25.501034
  type: 'test'
  ...
# Subtest: a reservation from before upgrade keeps the legacy ID and saved payload
ok 49 - a reservation from before upgrade keeps the legacy ID and saved payload
  ---
  duration_ms: 12.010994
  type: 'test'
  ...
# Subtest: paste_pending after watching releases provisional busy state and retries Enter
ok 50 - paste_pending after watching releases provisional busy state and retries Enter
  ---
  duration_ms: 18.372478
  type: 'test'
  ...
# stall {"thread":"03a56d53c16a","at":"2026-12-26T10:55:03.572Z","session":"wc-03a56d53c16a-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"03a56d53c16a","at":"2026-12-26T10:55:03.572Z","session":"wc-03a56d53c16a-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"03a56d53c16a","at":"2026-12-26T10:55:03.572Z","session":"wc-03a56d53c16a-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: an active typing transfer holds retries until it ends
ok 51 - an active typing transfer holds retries until it ends
  ---
  duration_ms: 22.506583
  type: 'test'
  ...
1..51
# tests 51
# suites 0
# pass 51
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 561.202267
```

### Old dismissed card after reload

Command: `node --test --test-name-pattern='dismissed old card and exhausted' viewer/test/app-message-start-recovery.test.js`

`legacy.log`: `exit 0`

```text
TAP version 13
# Subtest: a dismissed old card and exhausted saved counters do not stop a recovered chain
ok 1 - a dismissed old card and exhausted saved counters do not stop a recovered chain
  ---
  duration_ms: 75.48115
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 168.198693
```

Commands represented above:

```text
node --test --test-name-pattern='<named focused test>' viewer/test/app-message-start-core.test.js
node --test --test-name-pattern='<named focused test>' viewer/test/app-message-start.test.js
node --test --test-name-pattern='<named focused test>' viewer/test/app-message-start-recovery.test.js
node --test --test-name-pattern='takeover_ended buffered receipt' viewer/test/app-durable-lead-delivery.test.js
node --test viewer/test/app-message-start.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js
cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-lead-messages.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-quiet.test.js
node --test viewer/test/app-queue-watchdog.test.js
node test-support/pick-tests.js --base 9da6b228702aa367c70e64e60ceddd1f6348fd73
# The first and second commands printed by the picker were run verbatim (viewer Node and browser).
npm --prefix viewer run test:browser -- test/app-message-start.spec.js
```

Picker exit was 0. Its Node selection ran 79 files; browser selection ran four. The picker also selected machine tests, outside this task's owned area, so those were not run. The requested suite's final 189/190 result predates the final joined test additions; those additions were run in the passing 51-test focused run and the separate old-card test.

### Picker command

Command: `node test-support/pick-tests.js --base 9da6b228702aa367c70e64e60ceddd1f6348fd73`

`exit 0`

```text
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-thread-storage.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js
```

### Busy-state focused test

Command: `node --test --test-name-pattern='paste_pending after watching' viewer/test/app-message-start.test.js`

`exit 0`

```text
TAP version 13
# Subtest: paste_pending after watching releases provisional busy state and retries Enter
ok 1 - paste_pending after watching releases provisional busy state and retries Enter
  ---
  duration_ms: 64.192681
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 165.861111
```

### Edge-case focused files

Command: `node --test viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js`

`exit 0`

```text
  duration_ms: 19.85016
  type: 'test'
  ...
# stall {"thread":"07e18f6f1be2","at":"2023-11-14T22:18:20.000Z","session":"wc-07e18f6f1be2-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"07e18f6f1be2","at":"2023-11-14T22:18:20.000Z","session":"wc-07e18f6f1be2-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"fb74ec2b8966","at":"2023-11-14T22:18:20.000Z","session":"wc-fb74ec2b8966-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"fb74ec2b8966","at":"2023-11-14T22:18:20.000Z","session":"wc-fb74ec2b8966-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts
ok 36 - I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts
  ---
  duration_ms: 28.74976
  type: 'test'
  ...
# stall {"thread":"1a3eb18b5142","at":"2023-11-14T22:14:20.000Z","session":"wc-1a3eb18b5142-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"1a3eb18b5142","at":"2023-11-14T22:14:20.000Z","session":"wc-1a3eb18b5142-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: K: stalled queue is updated to draft on a later foreign-text verdict
ok 37 - K: stalled queue is updated to draft on a later foreign-text verdict
  ---
  duration_ms: 15.570137
  type: 'test'
  ...
# stall {"thread":"6ff0619491a7","at":"2023-11-14T22:13:20.000Z","session":"wc-6ff0619491a7-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"6ff0619491a7","at":"2023-11-14T22:13:20.000Z","session":"wc-6ff0619491a7-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
ok 38 - L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched
  ---
  duration_ms: 14.949686
  type: 'test'
  ...
# Subtest: authenticated positive event settles a reserved delivery before its late reply, once
ok 39 - authenticated positive event settles a reserved delivery before its late reply, once
  ---
  duration_ms: 119.018567
  type: 'test'
  ...
# Subtest: a completed start after a draft mismatch closes the warning and advances the queue once
ok 40 - a completed start after a draft mismatch closes the warning and advances the queue once
  ---
  duration_ms: 32.357426
  type: 'test'
  ...
# Subtest: empty queue status applies proof after an old transport receipt and hides private watch fields
ok 41 - empty queue status applies proof after an old transport receipt and hides private watch fields
  ---
  duration_ms: 21.683465
  type: 'test'
  ...
# stall {"thread":"f739da9b6204","at":"2026-12-26T10:45:24.998Z","session":"wc-f739da9b6204-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"f739da9b6204","at":"2026-12-26T10:45:24.998Z","session":"wc-f739da9b6204-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"f739da9b6204","at":"2026-12-26T10:45:24.998Z","session":"wc-f739da9b6204-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: automatic retry respects independent holds and exact exit moves the failed start into private recovery once
ok 42 - automatic retry respects independent holds and exact exit moves the failed start into private recovery once
  ---
  duration_ms: 30.743361
  type: 'test'
  ...
# stall {"thread":"d8dcb0e78de4","at":"2026-12-26T10:45:25.030Z","session":"wc-d8dcb0e78de4-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"d8dcb0e78de4","at":"2026-12-26T10:45:25.030Z","session":"wc-d8dcb0e78de4-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"d8dcb0e78de4","at":"2026-12-26T10:45:25.030Z","session":"wc-d8dcb0e78de4-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
ok 43 - lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted
  ---
  duration_ms: 26.874407
  type: 'test'
  ...
# Subtest: a reservation from before upgrade keeps the legacy ID and saved payload
ok 44 - a reservation from before upgrade keeps the legacy ID and saved payload
  ---
  duration_ms: 12.56256
  type: 'test'
  ...
1..44
# tests 44
# suites 0
# pass 44
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 525.326067
```

### Required combined suite before final additions

Command: `cd viewer && node --test test/app-message-start.test.js test/app-message-start-core.test.js test/app-message-start-recovery.test.js test/app-lead-messages.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-quiet.test.js`

`exit 1`

```text
ok 176 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 50.636596
  type: 'test'
  ...
# stall {"thread":"223cd6c7db5e","at":"2026-12-26T10:45:05.851Z","session":"wc-223cd6c7db5e-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"223cd6c7db5e","at":"2026-12-26T10:45:05.851Z","session":"wc-223cd6c7db5e-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 177 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 50.828092
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"result"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:21:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: accepted result is followed by a new watchdog stall and a fresh five-minute stop window
ok 178 - accepted result is followed by a new watchdog stall and a fresh five-minute stop window
  ---
  duration_ms: 24.986607
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 179 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 11.110999
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 180 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 56.879342
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T10:45:05.956Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 181 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 16.031531
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 182 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 11.57087
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 183 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 59.515937
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 184 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 58.381912
  type: 'test'
  ...
1..184
# tests 187
# suites 0
# pass 186
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14893.005215
```

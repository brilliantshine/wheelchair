# T5b — Hub promotion and the initialization gate

Implementation commits `ff500c6ad` and `d62fa55e4`.

The hub promotes the ready, fenced lead in one durable write. The active recipient changes, the predecessor and successor accounts are recorded on a new handoff edge, and the confirmed-unsent queue keeps its identities and order. While the successor reads its handoff prompt, new messages, card answers, and inherited child reports continue to queue. Send now and terminal keys return 409 until the exact initialization turn succeeds.

The queue sweep and startup reconciliation resume activation, initialization and predecessor stop from the saved decision. A failed or interrupted turn, permission request, hard limit, or two-minute deadline sets the gate to recovering. T6 owns the recovery actions and the gated launch for Restart. A confirmed successor exit enters ordinary Restart with receipts reconciled first and inherited assignments and reports in the restart context.

## Implementation

| Behavior | Source |
|---|---|
| Assess the newest relevant approval against current plan and build state | `viewer/app/succession.js:97` |
| Reacquire thread coordination and revalidate before cutover | `viewer/app/succession.js:356` |
| Move confirmed-unsent work, retain pinned entries and set the gate | `viewer/app/succession.js:383` |
| Save active lead, new provider and append-only edge together | `viewer/app/succession.js:400` |
| Check admission again under the settings lock and snapshot account names | `viewer/app/succession.js:408` |
| Build plan, reply, card, child and history context for initialization | `viewer/app/succession.js:326` |
| Activate and stop idempotently from the promoted decision | `viewer/app/succession.js:479` |
| Enroll and use the gate's submit ID with durable lead input | `viewer/app/sessions.js:1199` |
| Keep a pending initialization reservation reusable across a pre-dispatch crash | `viewer/app/lead-input.js:861` |
| Apply exact successful completion or recovery state alongside terminal event effects | `viewer/app/succession.js:448`, `viewer/app/sessions.js:2218` |
| Refuse Send now and terminal keys while initialization is gated | `viewer/app/sessions.js:1666`, `viewer/app/routes.js:1372`, `viewer/app/lead-input.js:254` |
| Reconcile on startup and the queue sweep | `viewer/app/sessions.js:2842`, `viewer/app/sessions.js:2859` |
| Verify exact-attempt successor exit and record ordinary recovery | `viewer/app/succession.js:534`, `viewer/app/succession.js:542` |
| Reconcile original receipts before Restart, preserve its pinned entries and update active lead | `viewer/app/hub.js:460`, `viewer/app/threads.js:393`, `viewer/app/threads.js:407` |
| Record delivery of a stage-two quiet reminder on the durable receipt path | `viewer/app/lead-input.js:586` |
| Clear an inherited child's quiet card on a message from the active lead | Existing behavior at `viewer/app/cards.js:415`, exercised by test 20 |

## Numbered tests

| # | Test |
|---|---|
| 1 | **a message on an empty low-usage thread is delivered once after the successor gate opens**, `viewer/test/app-lead-succession.test.js:793` |
| 3 | **ladder fallback changes the thread provider and pins the next ordinary lead start**, `viewer/test/app-lead-succession.test.js:815` |
| 7 | **unknown predecessor work stays pinned across restart, then confirmed unsent keeps queue order and ids**, `viewer/test/app-lead-succession.test.js:831` |
| 12 | **user messages, card answers and child reports retain order across promotion**, `viewer/test/app-lead-succession.test.js:863` |
| 14 | **hub restart after decision resumes activation, initialization and stop with one effect each**, `viewer/test/app-lead-succession.test.js:895` |
| 15 | **initialization gate blocks keys and Send now and handles** each of none, failed, interrupted, limited, reset limit, permission and deadline, `viewer/test/app-lead-succession.test.js:921` |
| 16 | **a second handoff appends a second edge and Agents shows three lead positions**, `viewer/test/app-lead-succession.test.js:965` |
| 17 | **confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart**, `viewer/test/app-lead-succession.test.js:984` |
| 18a | **a queued stage-two quiet reminder is delivered once to the successor and retains its escalation**, `viewer/test/app-lead-succession.test.js:1022` |
| 20 | **active successor clears an inherited child quiet card while candidate cannot**, `viewer/test/app-lead-succession-routing.test.js:83` |
| 21 | **take-back**, **account pause**, **account sign-out**, **archive**, **freeze**, **build approval**, **unsettled receipt**, and **candidate exit before cutover aborts the fenced attempt**, `viewer/test/app-lead-succession.test.js:589`. The fixture pauses after the hub saves `ready_to_promote`. |
| Context | **handoff prompt carries current plan files, answers, children, recent exchange and history cursor**, `viewer/test/app-lead-succession.test.js:1047` |

CW1 uses **an accepted input with an unapplied completion holds succession across a machine restart** (`viewer/test/app-lead-succession.test.js:629`) and tests 7, 14 and 18a. The predecessor receives its accepted input once and retains its completion hold even when lookup becomes unavailable. A pending or unknown submission keeps its original submit ID across hub restart. Positive unsent proof releases two queue IDs in order, and a lost initialization acknowledgement reconciles without a second submit. The queued quiet reminder reaches the successor once.

## Choices

- `succession.js` persists the fence pane generation across the ready-to-promote write and looks up the exact candidate again under coordination before promotion.
- `succession.js` uses the thread save's settings-lock callbacks for the final account guard and endpoint display names. It starts a new handoff only after post-promotion cleanup settles.
- `succession.js` uses plan-relative document paths, existing chat transcript rendering for recent visible replies and the queue ID as the preferred history cursor.
- `succession.js` accepts an exact stopped or retired successor inspection, or exact absence after confirmed registration, as exit evidence. It persists the recovery request until ordinary Restart adopts a replacement.
- `threads.js` factors the existing restart state builder for both prompts, strips private-secret codes from pinned copies as well as the card list, and keeps the initialization entry out of restart queue migration.
- `lead-input.js` treats a finalizer response of absent as unresolved and keeps the original submit ID through retry. It records quiet-reminder delivery in receipt settlement so receipt replay applies the same effect.
- `sessions.js` keeps initialization on the durable queue for receipt reconciliation and removes it from public queue projections.
- `viewer/test/app-lead-succession.test.js` extends the existing fake machine with activated and enrolled identity, an exact turn helper and a cutover pause. The fence test allows repeated requests for the same attempt while drainage is in progress.

## Integration dependencies

The initialization prompt emits the agreed context marker. I asked the sub-lead to assign its hidden chat label to T7 because transcript rendering sits outside T5b. The remote machine's existing file API reads committed IDEA, PLAN and MAP. Remote approval assessment uses a fresh machine status and defers when the checkout is dirty and an approval may still be valid. Remote COMPLETION.md and uncommitted remote plan reads require a machine capability, which I raised with the sub-lead.

## Mutation checks

Each mutation ran against a scratch copy. The test assertions failed with the behavior removed, and the source was restored after every mutation. The first mutation setup lacked Git metadata and failed before exercising the tests. The outputs below are from the repeated checks with Git metadata available.

```text
no-gate-release exit 1 | not ok 2 - a message on an empty low-usage thread is delivered once after the successor gate opens | not ok 3 - user messages, card answers and child reports retain order across promotion | not ok 4 - initialization gate blocks keys and Send now and handles none | not ok 5 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
no-provider-pin exit 1 | not ok 2 - ladder fallback changes the thread provider and pins the next ordinary lead start
reverse-moved-queue exit 1 | not ok 2 - unknown predecessor work stays pinned across restart, then confirmed unsent keeps queue order and ids
no-activation-replay exit 1 | not ok 2 - hub restart after decision resumes activation, initialization and stop with one effect each
no-init-recovery exit 1 | not ok 2 - initialization gate blocks keys and Send now and handles failed | not ok 3 - initialization gate blocks keys and Send now and handles interrupted | not ok 4 - initialization gate blocks keys and Send now and handles limited | not ok 5 - initialization gate blocks keys and Send now and handles permission | not ok 6 - initialization gate blocks keys and Send now and handles deadline
no-send-now-guard exit 1 | not ok 2 - initialization gate blocks keys and Send now and handles none
no-terminal-guard exit 1 | not ok 2 - initialization gate blocks keys and Send now and handles none
overwrite-edges exit 1 | not ok 2 - a second handoff appends a second edge and Agents shows three lead positions
no-inherited-reports exit 1 | not ok 2 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
no-quiet-reset exit 1 | not ok 1 - active successor clears an inherited child quiet card while candidate cannot
skip-cutover-revalidation exit 1 | not ok 2 - take-back before cutover aborts the fenced attempt | not ok 3 - account sign-out before cutover aborts the fenced attempt | not ok 5 - build approval before cutover aborts the fenced attempt | not ok 6 - unsettled receipt before cutover aborts the fenced attempt | not ok 7 - candidate exit before cutover aborts the fenced attempt
allow-paused-candidate exit 1 | not ok 2 - account pause before cutover aborts the fenced attempt
omit-archive-cancellation exit 1 | not ok 2 - archive before cutover aborts the fenced attempt
omit-handoff-plans exit 1 | not ok 2 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
allow-frozen-promotion exit 1 | not ok 1 - freeze before cutover aborts the fenced attempt
allow-elapsed-limit exit 1 | not ok 1 - initialization gate blocks keys and Send now and handles reset limit
```

## Validation

The first succession baseline passed before the expanded tests were added. The first expanded run exposed three fixture issues around an unavailable submit, a tagged permission event, and the inherited child missing from the machine listing. The next run found a Buffer conversion in the plan context and a test that assumed exactly two fence requests. The committed cases passed in the focused run and in the npm run before its stall. I stopped repeating the standalone succession suite under the worker gate rule.

The original durable and context runs caught an ordinary Restart regression when a thread had no active lead or succession record. Both groups passed after the optional-record check was corrected. Placement and usage passed. The elapsed-limit case was added in the follow-up commit and passed its focused check. The equivalent supervised viewer suite from the repository root passed all 2,008 tests. Node loaded the succession test file before the elapsed-limit case was added, so that case was verified separately in the seven-case gate run and its mutation check.

The npm run timed out after 180 seconds. Its test runner starts in the viewer directory. The existing server-reset fixture opens `viewer/server.js` relative to that directory, which resolves to `viewer/viewer/server.js`. The fixture reproduces the path error with that working directory and passes all five cases from the repository root.

```bash
node --test viewer/test/app-lead-succession*.test.js
```

```text
exit 1
ok 51 - initialization gate blocks keys and Send now and handles none
  ---
  duration_ms: 102.495319
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles failed
ok 52 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 95.157946
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 53 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 95.750513
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 54 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 96.833821
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 55 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 97.473557
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 56 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 99.911824
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 57 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 569.109494
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 58 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 252.334534
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 59 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 105.877414
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
not ok 60 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 5079.115159
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/app-lead-succession.test.js:1042:1'
  failureType: 'testCodeFailure'
  error: 'succession did not reach the expected state within five seconds'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  operator: 'fail'
  stack: |-
    until (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/app-lead-succession.test.js:28:10)
    async finishPromotion (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/app-lead-succession.test.js:775:3)
    async TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/app-lead-succession.test.js:1070:3)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
1..60
# tests 60
# suites 0
# pass 58
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13239.014988
```

```bash
node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-live-restart.test.js viewer/test/app-restart-queue.test.js
```

```text
exit 0
ok 79 - (3) restart_context receipt earlier/later than end/failure, discarded hook seq, and stale event protection
  ---
  duration_ms: 83.691126
  type: 'test'
  ...
# Subtest: (4) Take back works for known-unsent only and (5) Send now guard rejects without reordering
ok 80 - (4) Take back works for known-unsent only and (5) Send now guard rejects without reordering
  ---
  duration_ms: 32.213109
  type: 'test'
  ...
# Subtest: (6) lead-bound card actions refused during pending gap stay unanswered and can be pressed again
ok 81 - (6) lead-bound card actions refused during pending gap stay unanswered and can be pressed again
  ---
  duration_ms: 18.554374
  type: 'test'
  ...
# Subtest: (9) ordinary stopped recovery compatibility and no leaked private evidence
ok 82 - (9) ordinary stopped recovery compatibility and no leaked private evidence
  ---
  duration_ms: 89.990687
  type: 'test'
  ...
# Subtest: (2b) migrateEndedLeadQueues and ordinary stopped retry merge heads by timestamp while preserving per-queue order and prepend
ok 83 - (2b) migrateEndedLeadQueues and ordinary stopped retry merge heads by timestamp while preserving per-queue order and prepend
  ---
  duration_ms: 89.427316
  type: 'test'
  ...
# Subtest: (2c) stopped restart in already-launched imported thread merges interleaved queues, preserves checkout, and uses one fresh restart_context first
ok 84 - (2c) stopped restart in already-launched imported thread merges interleaved queues, preserves checkout, and uses one fresh restart_context first
  ---
  duration_ms: 516.828879
  type: 'test'
  ...
# Subtest: (3d) restart_context end floor persists across recent-buffer rollover in both receipt/event orders, while ordinary connector events stay undeduped
ok 85 - (3d) restart_context end floor persists across recent-buffer rollover in both receipt/event orders, while ordinary connector events stay undeduped
  ---
  duration_ms: 323.637301
  type: 'test'
  ...
# Subtest: (3e) legacy restart context establishes a durable floor and leaves busy Send now queued for ordinary delivery
ok 86 - (3e) legacy restart context establishes a durable floor and leaves busy Send now queued for ordinary delivery
  ---
  duration_ms: 82.507265
  type: 'test'
  ...
# Subtest: (3f) ordinary mid-turn stale events after restart preserve updates while restart-context replay suppresses all side effects
ok 87 - (3f) ordinary mid-turn stale events after restart preserve updates while restart-context replay suppresses all side effects
  ---
  duration_ms: 32.529216
  type: 'test'
  ...
# Subtest: (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card
ok 88 - (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card
  ---
  duration_ms: 34.005907
  type: 'test'
  ...
# Subtest: (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended
ok 89 - (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended
  ---
  duration_ms: 8.927653
  type: 'test'
  ...
# Subtest: (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
ok 90 - (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
  ---
  duration_ms: 6.107874
  type: 'test'
  ...
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9202.468696
```

```bash
node --test viewer/test/app-switch.test.js viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-session-meta.test.js viewer/test/app-succession-policy.test.js
```

```text
exit 0
ok 122 - a reported GPT plan sets the account plan and weight unless the weight was typed in
  ---
  duration_ms: 10.858515
  type: 'test'
  ...
# Subtest: machineAccounts caches validated observations separately from scheduler booleans
ok 123 - machineAccounts caches validated observations separately from scheduler booleans
  ---
  duration_ms: 1.214239
  type: 'test'
  ...
# Subtest: weekly probe store preserves ordering, independent holds, and real history bounds
ok 124 - weekly probe store preserves ordering, independent holds, and real history bounds
  ---
  duration_ms: 7.574437
  type: 'test'
  ...
# Subtest: weekly choice uses hub receipt, tie preference, legacy migration and expiry before fallback
ok 125 - weekly choice uses hub receipt, tie preference, legacy migration and expiry before fallback
  ---
  duration_ms: 4.083161
  type: 'test'
  ...
# Subtest: forecast uses sustained bounded probe increases and ages without moving on flat or five-hour updates
ok 126 - forecast uses sustained bounded probe increases and ages without moving on flat or five-hour updates
  ---
  duration_ms: 3.650211
  type: 'test'
  ...
# Subtest: probe history retains 512 runs and trims a day without inventing bounds
ok 127 - probe history retains 512 runs and trims a day without inventing bounds
  ---
  duration_ms: 5.55342
  type: 'test'
  ...
# Subtest: forecast cap gates, shared boundaries, late spikes and refill rollover
ok 128 - forecast cap gates, shared boundaries, late spikes and refill rollover
  ---
  duration_ms: 4.453101
  type: 'test'
  ...
# Subtest: reset-less probes retain non-decreasing evidence and clear it on decrease
ok 129 - reset-less probes retain non-decreasing evidence and clear it on decrease
  ---
  duration_ms: 4.363158
  type: 'test'
  ...
# Subtest: an expired changed probe reset ends the old forecast series
ok 130 - an expired changed probe reset ends the old forecast series
  ---
  duration_ms: 3.980975
  type: 'test'
  ...
# Subtest: live window expiry does not revive superseded probe evidence
ok 131 - live window expiry does not revive superseded probe evidence
  ---
  duration_ms: 3.271154
  type: 'test'
  ...
# Subtest: timed probes after refill and live windows expired at receipt retain forecast evidence
ok 132 - timed probes after refill and live windows expired at receipt retain forecast evidence
  ---
  duration_ms: 4.086667
  type: 'test'
  ...
# Subtest: expired and aged increases retain timing ceilings until newer eligible evidence
ok 133 - expired and aged increases retain timing ceilings until newer eligible evidence
  ---
  duration_ms: 7.022829
  type: 'test'
  ...
1..133
# tests 151
# suites 0
# pass 151
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 34565.731571
```

```bash
node --test viewer/test/app-agents.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-lead-succession-routing.test.js
```

```text
exit 0
ok 96 - lead ending between acceptance and delivery holds the message
  ---
  duration_ms: 18.856184
  type: 'test'
  ...
# Subtest: pause persists outside capped log until user activity and counts only recent sends
ok 97 - pause persists outside capped log until user activity and counts only recent sends
  ---
  duration_ms: 68.20211
  type: 'test'
  ...
# Subtest: user message and card press each lift a paused pair
ok 98 - user message and card press each lift a paused pair
  ---
  duration_ms: 90.366057
  type: 'test'
  ...
# Subtest: only sends after user activity count toward the pair limit
ok 99 - only sends after user activity count toward the pair limit
  ---
  duration_ms: 50.605512
  type: 'test'
  ...
# Subtest: accepted held message follows restart context on the new lead
ok 100 - accepted held message follows restart context on the new lead
  ---
  duration_ms: 1049.512856
  type: 'test'
  ...
# Subtest: successful submit records received and caps the peer log
ok 101 - successful submit records received and caps the peer log
  ---
  duration_ms: 33.441765
  type: 'test'
  ...
# Subtest: candidate cannot receive cards or child failure while predecessor is active
ok 102 - candidate cannot receive cards or child failure while predecessor is active
  ---
  duration_ms: 60.363948
  type: 'test'
  ...
# Subtest: inherited results follow promotion and a later ordinary restart
ok 103 - inherited results follow promotion and a later ordinary restart
  ---
  duration_ms: 51.841794
  type: 'test'
  ...
# Subtest: dead recorded lead holds arrivals and fallback excludes candidates and failures
ok 104 - dead recorded lead holds arrivals and fallback excludes candidates and failures
  ---
  duration_ms: 43.370437
  type: 'test'
  ...
# Subtest: active lead alone can reopen an inherited finished designer
ok 105 - active lead alone can reopen an inherited finished designer
  ---
  duration_ms: 43.061284
  type: 'test'
  ...
# Subtest: quiet child alerts active lead or raises dead card when none is live
ok 106 - quiet child alerts active lead or raises dead card when none is live
  ---
  duration_ms: 38.403952
  type: 'test'
  ...
# Subtest: active successor clears an inherited child quiet card while candidate cannot
ok 107 - active successor clears an inherited child quiet card while candidate cannot
  ---
  duration_ms: 18.553693
  type: 'test'
  ...
1..107
# tests 107
# suites 0
# pass 107
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7426.659731
```

```bash
timeout --signal=TERM 180s npm --prefix viewer test
```

```text
exit 124
  type: 'test'
  ...
# Subtest: recovery: failed successor recovery leaves an inherited permission queue on its live original
ok 1714 - recovery: failed successor recovery leaves an inherited permission queue on its live original
  ---
  duration_ms: 845.313655
  type: 'test'
  ...
# Subtest: recovery: an outage, an intentional stop, the switch, auto-group alone and no user text are not eligible
ok 1715 - recovery: an outage, an intentional stop, the switch, auto-group alone and no user text are not eligible
  ---
  duration_ms: 643.417865
  type: 'test'
  ...
# Subtest: recovery: an overlapping normal start wins, and a slot-waiting lead is pending, not dead
ok 1716 - recovery: an overlapping normal start wins, and a slot-waiting lead is pending, not dead
  ---
  duration_ms: 615.248201
  type: 'test'
  ...
# Subtest: recovery: a failed automatic start keeps the queue and a repeat poll does not retry it
ok 1717 - recovery: a failed automatic start keeps the queue and a repeat poll does not retry it
  ---
  duration_ms: 854.734301
  type: 'test'
  ...
# Subtest: auto-group restart clears a published recovery error before a later exit
ok 1718 - auto-group restart clears a published recovery error before a later exit
  ---
  duration_ms: 860.254488
  type: 'test'
  ...
# Subtest: recovery: a replacement that dies with only attempted entries starts nothing; a later fresh message qualifies
ok 1719 - recovery: a replacement that dies with only attempted entries starts nothing; a later fresh message qualifies
  ---
  duration_ms: 1089.65733
  type: 'test'
  ...
# Subtest: recovery: the latest start error is persisted, replaced by a later failure and cleared by a start
ok 1720 - recovery: the latest start error is persisted, replaced by a later failure and cleared by a start
  ---
  duration_ms: 1511.104416
  type: 'test'
  ...
# Subtest: recovery: a held recovery start does not hold up the next poll sweep for another project
ok 1721 - recovery: a held recovery start does not hold up the next poll sweep for another project
  ---
  duration_ms: 856.834409
  type: 'test'
  ...
# Subtest: recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
ok 1722 - recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
  ---
  duration_ms: 978.886271
  type: 'test'
  ...
# Subtest: recovery: a waiting start that finally succeeds clears the error a failed start published earlier
ok 1723 - recovery: a waiting start that finally succeeds clears the error a failed start published earlier
  ---
  duration_ms: 923.740131
  type: 'test'
  ...
# Subtest: recovery: a manual restart or a send that only waits for a slot keeps the published error
ok 1724 - recovery: a manual restart or a send that only waits for a slot keeps the published error
  ---
  duration_ms: 876.557023
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start that fails publishes nothing new
ok 1725 - recovery: an ordinary waiting start that fails publishes nothing new
  ---
  duration_ms: 757.319106
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start survives a transient admission failure and retries its queue
ok 1726 - recovery: an ordinary waiting start survives a transient admission failure and retries its queue
  ---
  duration_ms: 745.859259
  type: 'test'
  ...
```

```bash
node --test --test-name-pattern='a message on an empty|ladder fallback changes|unknown predecessor work stays pinned|user messages, card answers|hub restart after decision|initialization gate blocks|a second handoff|confirmed successor exit reconciles|stage-two quiet reminder|handoff prompt carries|before cutover|fence lets a predecessor|an accepted input with an unapplied completion|active successor clears an inherited child' viewer/test/app-lead-succession*.test.js
```

```text
exit 0
ok 15 - user messages, card answers and child reports retain order across promotion
  ---
  duration_ms: 133.022291
  type: 'test'
  ...
# Subtest: hub restart after decision resumes activation, initialization and stop with one effect each
ok 16 - hub restart after decision resumes activation, initialization and stop with one effect each
  ---
  duration_ms: 104.080651
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles none
ok 17 - initialization gate blocks keys and Send now and handles none
  ---
  duration_ms: 98.443015
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles failed
ok 18 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 90.33708
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 19 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 90.504431
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 20 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 88.678611
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 21 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 87.896582
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 22 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 93.244863
  type: 'test'
  ...
# Subtest: a second handoff appends a second edge and Agents shows three lead positions
ok 23 - a second handoff appends a second edge and Agents shows three lead positions
  ---
  duration_ms: 541.289677
  type: 'test'
  ...
# Subtest: confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
ok 24 - confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart
  ---
  duration_ms: 242.217175
  type: 'test'
  ...
# Subtest: a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
ok 25 - a queued stage-two quiet reminder is delivered once to the successor and retains its escalation
  ---
  duration_ms: 103.297991
  type: 'test'
  ...
# Subtest: handoff prompt carries current plan files, answers, children, recent exchange and history cursor
ok 26 - handoff prompt carries current plan files, answers, children, recent exchange and history cursor
  ---
  duration_ms: 100.462407
  type: 'test'
  ...
1..26
# tests 26
# suites 0
# pass 26
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3846.893105
```

```bash
node --test --test-name-pattern='initialization gate blocks keys' viewer/test/app-lead-succession.test.js
```

```text
exit 0
TAP version 13
# Subtest: initialization gate blocks keys and Send now and handles none
ok 1 - initialization gate blocks keys and Send now and handles none
  ---
  duration_ms: 167.606525
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles failed
ok 2 - initialization gate blocks keys and Send now and handles failed
  ---
  duration_ms: 106.100728
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles interrupted
ok 3 - initialization gate blocks keys and Send now and handles interrupted
  ---
  duration_ms: 102.144204
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles limited
ok 4 - initialization gate blocks keys and Send now and handles limited
  ---
  duration_ms: 109.036575
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles reset limit
ok 5 - initialization gate blocks keys and Send now and handles reset limit
  ---
  duration_ms: 101.780567
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles permission
ok 6 - initialization gate blocks keys and Send now and handles permission
  ---
  duration_ms: 103.10712
  type: 'test'
  ...
# Subtest: initialization gate blocks keys and Send now and handles deadline
ok 7 - initialization gate blocks keys and Send now and handles deadline
  ---
  duration_ms: 106.305701
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 887.994481
```

```bash
node --test viewer/test/server-reset.test.js
```

```text
exit 0
TAP version 13
# Subtest: disabled reset is hidden and leaves hub uninitialized
ok 1 - disabled reset is hidden and leaves hub uninitialized
  ---
  duration_ms: 88.149667
  type: 'test'
  ...
# Subtest: unsafe fixture roots are refused before creating user storage
ok 2 - unsafe fixture roots are refused before creating user storage
  ---
  duration_ms: 238.632377
  type: 'test'
  ...
# Subtest: auth, path validation and clean state swap
ok 3 - auth, path validation and clean state swap
  ---
  duration_ms: 389.022841
  type: 'test'
  ...
# Subtest: reset waits for an admitted thread creation
ok 4 - reset waits for an admitted thread creation
  ---
  duration_ms: 346.134317
  type: 'test'
  ...
# Subtest: SIGTERM drains an active request and removes the server record
ok 5 - SIGTERM drains an active request and removes the server record
  ---
  duration_ms: 3247.428448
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
# duration_ms 4360.934457
```

```bash
timeout --signal=TERM 20s node --test test/server-reset.test.js
```

```text
exit 124
# Subtest: reset waits for an admitted thread creation
not ok 4 - reset waits for an admitted thread creation
  ---
  duration_ms: 25.064191
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/server-reset.test.js:81:1'
  failureType: 'testCodeFailure'
  error: |-
    exit 1: node:internal/modules/cjs/loader:1433
      throw err;
      ^
    
    Error: Cannot find module '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/viewer/server.js'
        at Function._resolveFilename (node:internal/modules/cjs/loader:1430:15)
        at defaultResolveImpl (node:internal/modules/cjs/loader:1040:19)
        at resolveForCJSWithHooks (node:internal/modules/cjs/loader:1045:22)
        at Function._load (node:internal/modules/cjs/loader:1216:25)
        at wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
        at Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
        at node:internal/main/run_main_module:36:49 {
      code: 'MODULE_NOT_FOUND',
      requireStack: []
    }
    
    Node.js v22.23.5
    
  code: 'ERR_TEST_FAILURE'
  stack: |-
    Function._resolveFilename (node:internal/modules/cjs/loader:1430:15)
    defaultResolveImpl (node:internal/modules/cjs/loader:1040:19)
    resolveForCJSWithHooks (node:internal/modules/cjs/loader:1045:22)
    Function._load (node:internal/modules/cjs/loader:1216:25)
    wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
    Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
    node:internal/main/run_main_module:36:49 {
    ChildProcess.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/server-reset.test.js:26:173)
    Object.onceWrapper (node:events:634:26)
    ChildProcess.emit (node:events:531:35)
    ChildProcess._handle.onexit (node:internal/child_process:293:12)
  ...
# Subtest: SIGTERM drains an active request and removes the server record
not ok 5 - SIGTERM drains an active request and removes the server record
  ---
  duration_ms: 25.435012
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/server-reset.test.js:95:1'
  failureType: 'testCodeFailure'
  error: |-
    exit 1: node:internal/modules/cjs/loader:1433
      throw err;
      ^
    
    Error: Cannot find module '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/viewer/server.js'
        at Function._resolveFilename (node:internal/modules/cjs/loader:1430:15)
        at defaultResolveImpl (node:internal/modules/cjs/loader:1040:19)
        at resolveForCJSWithHooks (node:internal/modules/cjs/loader:1045:22)
        at Function._load (node:internal/modules/cjs/loader:1216:25)
        at wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
        at Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
        at node:internal/main/run_main_module:36:49 {
      code: 'MODULE_NOT_FOUND',
      requireStack: []
    }
    
    Node.js v22.23.5
    
  code: 'ERR_TEST_FAILURE'
  stack: |-
    Function._resolveFilename (node:internal/modules/cjs/loader:1430:15)
    defaultResolveImpl (node:internal/modules/cjs/loader:1040:19)
    resolveForCJSWithHooks (node:internal/modules/cjs/loader:1045:22)
    Function._load (node:internal/modules/cjs/loader:1216:25)
    wrapModuleLoad (node:internal/modules/cjs/loader:254:19)
    Function.executeUserEntryPoint [as runMain] (node:internal/modules/run_main:171:5)
    node:internal/main/run_main_module:36:49 {
    ChildProcess.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w11/viewer/test/server-reset.test.js:26:173)
    Object.onceWrapper (node:events:634:26)
    ChildProcess.emit (node:events:531:35)
    ChildProcess._handle.onexit (node:internal/child_process:293:12)
  ...
```

```bash
node test-support/supervised-run.js --timeout-ms 360000 --label t5b-viewer-node -- node --test --test-concurrency=5 viewer/test/*.test.js
```

```text
exit 0
ok 1976 - win windows passes the operation and unchanged arguments
  ---
  duration_ms: 38.441371
  type: 'test'
  ...
# Subtest: win shot passes the operation and unchanged arguments
ok 1977 - win shot passes the operation and unchanged arguments
  ---
  duration_ms: 40.429583
  type: 'test'
  ...
# Subtest: win stop passes the operation and unchanged arguments
ok 1978 - win stop passes the operation and unchanged arguments
  ---
  duration_ms: 39.600664
  type: 'test'
  ...
# Subtest: win path passes the operation and unchanged arguments
ok 1979 - win path passes the operation and unchanged arguments
  ---
  duration_ms: 43.607214
  type: 'test'
  ...
# Subtest: win non-2xx response is reported with the wc prefix
ok 1980 - win non-2xx response is reported with the wc prefix
  ---
  duration_ms: 41.544711
  type: 'test'
  ...
# Subtest: unknown win op fails without sending a request
ok 1981 - unknown win op fails without sending a request
  ---
  duration_ms: 35.52431
  type: 'test'
  ...
# Subtest: winRequest rejects unknown and missing operations
ok 1982 - winRequest rejects unknown and missing operations
  ---
  duration_ms: 0.456765
  type: 'test'
  ...
# Subtest: win info writes disk warnings to stderr and preserves JSON stdout
ok 1983 - win info writes disk warnings to stderr and preserves JSON stdout
  ---
  duration_ms: 38.759101
  type: 'test'
  ...
# Subtest: the page eligibility regex equals the machine one
ok 1984 - the page eligibility regex equals the machine one
  ---
  duration_ms: 1.026598
  type: 'test'
  ...
# Subtest: the page eligibility function
ok 1985 - the page eligibility function
  ---
  duration_ms: 0.37536
  type: 'test'
  ...
# Subtest: worker effort must be a supported level and cannot exceed the manifest ceiling
ok 1986 - worker effort must be a supported level and cannot exceed the manifest ceiling
  ---
  duration_ms: 3066.806491
  type: 'test'
  ...
# Subtest: stored ZIP has names and bytes readable by Python
ok 1987 - stored ZIP has names and bytes readable by Python
  ---
  duration_ms: 29.478521
  type: 'test'
  ...
1..1987
# tests 2008
# suites 0
# pass 2008
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 186265.712218
```

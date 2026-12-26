# T2e — blocked after partial work

## Status

The detector cutover is **not implemented**. The replay mutation gate failed twice before reaching its assertion, so the worker stop-after-two-failures rule ended implementation. The first scratch-copy run lacked Git metadata; the second injected an extra `hub.save()` inside the card transaction and deadlocked until the HTTP deadline. Neither failure demonstrates the replay assertion catching a real regression. The lead has been notified.

`viewer/app/sessions.js:3658` now forwards the machine's `session_instance` into the idle-generated turn end. `viewer/test/app-idle-backstop.test.js:514` exercises stale, absent and matching identities through the real machine event route, with a progress stall and proof the idle end took effect. The unchanged code failed this test; the fix passes it. `viewer/test/app-quiet.test.js:943` adds the H2 replay scenario through the card route; its normal run passes, but the required mutation proof remains outstanding.

The queue watchdog still creates cards and resets its clock (`viewer/app/delivery-checks.js:68`), the screen detector still creates a card (`viewer/app/delivery-checks.js:218`), the quiet detector still creates a card (`viewer/app/quiet.js:192`), and startup and ended paths still create cards (`viewer/app/sessions.js:4265` and `viewer/app/sessions.js:5118`). The not-running roster path, failed-helper carry-on, H1 and the remaining numbered tests are unimplemented. The picker-selected suites were not run after the gate stopped work. The required four-file suite passed before adding the H2 test; that test passed separately.

## Cause

The idle verdict's synthesized turn end in `viewer/app/sessions.js:3658` discarded the machine's launch identity, so the existing launch check could not reject a stale launch. Forwarding it at that handoff keeps the decision in the existing turn-end intake.

## Numbered tests

| Test | Test name and file | Status |
|---|---|---|
| 9 | Not implemented | Queue retry clock and head departure still need coverage. |
| 10 | Not implemented | Confirmed-stop path for a non-running roster entry remains. |
| 12 | Not implemented | Detectors still create old cards. |
| 18 | Not implemented | Failed-helper carry-on and ladder remain. |
| H1 | Not implemented | Real queue pass re-report and mutation proof remain. |
| H2 | `replayed result delivery leaves a later stall untouched`, `viewer/test/app-quiet.test.js` | Normal route passes; mutation proof failed to reach the assertion. |
| H3 | `idle progress clear respects the launch identity carried by the machine`, `viewer/test/app-idle-backstop.test.js` | Passes; failed against the original handoff. |

No existing assertions were changed. No new facts in the guide, protocol, routers or API documentation were identified as made untrue by the identity forwarding alone.

## Choices

- `app-idle-backstop.test.js`: assert the idle end actually happened before checking the stall, using the existing real server event fixture without a clock-dependent assertion.
- `app-quiet.test.js`: use a fixed saved stall timestamp and an actual result delivery ID to exercise replay; its mutation proof is still required.
- Mutation check: make an independent scratch copy to avoid editing the out-of-bound card owner; the attempted extra save caused a transaction deadlock and did not prove the test.

## Validation

Paths in output are redacted. The combined suite was run before adding the H2 test.

### H3 before the fix (expected assertion failure)

`node --test --test-name-pattern="idle progress clear respects" viewer/test/app-idle-backstop.test.js`

```text
exit 1
TAP version 13
# Subtest: idle progress clear respects the launch identity carried by the machine
not ok 1 - idle progress clear respects the launch identity carried by the machine
  ---
  duration_ms: 859.888313
  type: 'test'
  location: '<worktree>/viewer/test/app-idle-backstop.test.js:514:1'
  failureType: 'testCodeFailure'
  error: |-
    old-instance
    + actual - expected
    
    + undefined
    - 'open'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'open'
  operator: 'strictEqual'
  stack: |-
    <worktree>/viewer/test/app-idle-backstop.test.js:527:12
    async app (<worktree>/viewer/test/app-idle-backstop.test.js:55:3)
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
# duration_ms 1019.883584

```

### H3 after the fix

`node --test --test-name-pattern="idle progress clear respects" viewer/test/app-idle-backstop.test.js`

```text
exit 0
TAP version 13
# Subtest: idle progress clear respects the launch identity carried by the machine
ok 1 - idle progress clear respects the launch identity carried by the machine
  ---
  duration_ms: 871.40461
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
# duration_ms 1023.540495

```

### Required four-file suite

`npm --prefix viewer test -- test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-ended.test.js`

```text
exit 0

> agent-graph-viewer@1.0.0 test
> exec node ../test-support/viewer-node-run.js test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-idle-backstop.test.js test/app-ended.test.js

TAP version 13
# Subtest: a session started after the initial roster read is not reported ended
ok 1 - a session started after the initial roster read is not reported ended
  ---
  duration_ms: 948.174077
  type: 'test'
  ...
# Subtest: a session the machine could not check stays live; one gone from tmux ends
ok 2 - a session the machine could not check stays live; one gone from tmux ends
  ---
  duration_ms: 847.935158
  type: 'test'
  ...
# Subtest: --replaces is refused while the old worker still runs in tmux
ok 3 - --replaces is refused while the old worker still runs in tmux
  ---
  duration_ms: 851.140087
  type: 'test'
  ...
# Subtest: session lifecycle scrubs pending_initial, keeps live/waiting/unanswered payloads, compacts terminal/archived, and cleans up on delete
ok 4 - session lifecycle scrubs pending_initial, keeps live/waiting/unanswered payloads, compacts terminal/archived, and cleans up on delete
  ---
  duration_ms: 877.308245
  type: 'test'
  ...
# Subtest: live restart omits machine pending_initial on replacement adoption and retains recovery_start inputs
ok 5 - live restart omits machine pending_initial on replacement adoption and retains recovery_start inputs
  ---
  duration_ms: 195.886542
  type: 'test'
  ...
# Subtest: startOnMachine sanitizes pending_initial across startSession and resumeUnanswered without mutating machine session object
ok 6 - startOnMachine sanitizes pending_initial across startSession and resumeUnanswered without mutating machine session object
  ---
  duration_ms: 159.795607
  type: 'test'
  ...
# Subtest: idle clears prompt hold and ends only an unheld turn
ok 7 - idle clears prompt hold and ends only an unheld turn
  ---
  duration_ms: 2.005963
  type: 'test'
  ...
# Subtest: blocked requires queue; dismissal retains hold and a later verdict reposts; idle clears on ended turn
ok 8 - blocked requires queue; dismissal retains hold and a later verdict reposts; idle clears on ended turn
  ---
  duration_ms: 0.411067
  type: 'test'
  ...
# Subtest: a sample taken after the submit reply ends an unchanged quiet turn and releases the next message
ok 9 - a sample taken after the submit reply ends an unchanged quiet turn and releases the next message
  ---
  duration_ms: 986.633671
  type: 'test'
  ...
# Subtest: a fresh sample alerts on an unchanged prompt and an earlier sample cannot clear the hold
ok 10 - a fresh sample alerts on an unchanged prompt and an earlier sample cannot clear the hold
  ---
  duration_ms: 89.373876
  type: 'test'
  ...
# Subtest: idle event drains only the head of a 163-message queue and a duplicate delivery id does nothing
ok 11 - idle event drains only the head of a 163-message queue and a duplicate delivery id does nothing
  ---
  duration_ms: 306.053501
  type: 'test'
  ...
# Subtest: idle reads a reviewer transcript, the lead receives the report, and a late end repeats nothing
ok 12 - idle reads a reviewer transcript, the lead receives the report, and a late end repeats nothing
  ---
  duration_ms: 382.580738
  type: 'test'
  ...
# Subtest: a late end reports when the idle end produced none, and applies the quota hold from its reading
ok 13 - a late end reports when the idle end produced none, and applies the quota hold from its reading
  ---
  duration_ms: 84.448992
  type: 'test'
  ...
# Subtest: idle arms the quiet watcher on a worker and marks the lead follow-through boundary once
ok 14 - idle arms the quiet watcher on a worker and marks the lead follow-through boundary once
  ---
  duration_ms: 66.791026
  type: 'test'
  ...
# Subtest: a stale-generation idle does not clear the hold; a valid idle on an ended turn does
ok 15 - a stale-generation idle does not clear the hold; a valid idle on an ended turn does
  ---
  duration_ms: 67.622148
  type: 'test'
  ...
# Subtest: blocked without a queue does nothing; with a queue it posts one card, holds, types nothing, and dismissal keeps the hold
ok 16 - blocked without a queue does nothing; with a queue it posts one card, holds, types nothing, and dismissal keeps the hold
  ---
  duration_ms: 107.506952
  type: 'test'
  ...
# Subtest: Send now passes the prompt hold while ordinary delivery stays blocked
ok 17 - Send now passes the prompt hold while ordinary delivery stays blocked
  ---
  duration_ms: 351.270499
  type: 'test'
  ...
# Subtest: a finished designer reopens and receives feedback only when it carries reopen_designer true
ok 18 - a finished designer reopens and receives feedback only when it carries reopen_designer true
  ---
  duration_ms: 253.993414
  type: 'test'
  ...
# Subtest: enrolled receipt and unsettled completion preserve the lead turn and approved card wording
ok 19 - enrolled receipt and unsettled completion preserve the lead turn and approved card wording
  ---
  duration_ms: 0.613485
  type: 'test'
  ...
# Subtest: prompt hold blocks ordinary delivery while Send now priority and mid-turn bypass it
ok 20 - prompt hold blocks ordinary delivery while Send now priority and mid-turn bypass it
  ---
  duration_ms: 2.445394
  type: 'test'
  ...
# Subtest: a current turn-failed clears the idle marker; a stale-pane one leaves it
ok 21 - a current turn-failed clears the idle marker; a stale-pane one leaves it
  ---
  duration_ms: 64.156088
  type: 'test'
  ...
# Subtest: picker verdict names Back and never opens a permission hold
ok 22 - picker verdict names Back and never opens a permission hold
  ---
  duration_ms: 1.106079
  type: 'test'
  ...
# Subtest: picker waiting notice names Back and the receipt check when an enrolled receipt is unresolved
ok 23 - picker waiting notice names Back and the receipt check when an enrolled receipt is unresolved
  ---
  duration_ms: 0.264396
  type: 'test'
  ...
# Subtest: unresolved enrolled receipt: draft card inspects only, ordinary draft keeps clear-or-send advice
ok 24 - unresolved enrolled receipt: draft card inspects only, ordinary draft keeps clear-or-send advice
  ---
  duration_ms: 0.305546
  type: 'test'
  ...
# Subtest: machine sampler blocked-to-ready transition clears dismissed prompt_hold on idle lead and delivers queued reviewer result once
ok 25 - machine sampler blocked-to-ready transition clears dismissed prompt_hold on idle lead and delivers queued reviewer result once
  ---
  duration_ms: 211.672172
  type: 'test'
  ...
# Subtest: negative controls: real prompt or unknown idle-blocked keeps prompt_hold; independent holds still block delivery when prompt_hold clears
ok 26 - negative controls: real prompt or unknown idle-blocked keeps prompt_hold; independent holds still block delivery when prompt_hold clears
  ---
  duration_ms: 0.952955
  type: 'test'
  ...
# stall {"thread":"5a3247111e0a","at":"2026-12-26T09:39:45.873Z","session":"wc-5a3247111e0a-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"5a3247111e0a","at":"2026-12-26T09:39:45.873Z","session":"wc-5a3247111e0a-worker","reason":"queue","step":2,"outcome":"stopped"}
# stall {"thread":"5a3247111e0a","at":"2026-12-26T09:39:45.873Z","session":"wc-5a3247111e0a-worker-2","reason":"draft","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"5a3247111e0a","at":"2026-12-26T09:39:45.873Z","session":"wc-5a3247111e0a-worker-2","reason":"draft","step":2,"outcome":"stopped"}
# Subtest: idle backstop preserves queue and draft clocks through the stop deadline, but clears progress
ok 27 - idle backstop preserves queue and draft clocks through the stop deadline, but clears progress
  ---
  duration_ms: 125.864277
  type: 'test'
  ...
# Subtest: idle progress clear respects the launch identity carried by the machine
ok 28 - idle progress clear respects the launch identity carried by the machine
  ---
  duration_ms: 67.722931
  type: 'test'
  ...
# Subtest: T12: watchdog idle case fires after 3 min with blocking condition and respects all exclusions
ok 29 - T12: watchdog idle case fires after 3 min with blocking condition and respects all exclusions
  ---
  duration_ms: 6.19071
  type: 'test'
  ...
# Subtest: the watchdog leaves ended or unconfirmed helper queues for roster recovery
ok 30 - the watchdog leaves ended or unconfirmed helper queues for roster recovery
  ---
  duration_ms: 0.311146
  type: 'test'
  ...
# Subtest: T14: watchdog busy case fires only after 30 min without transcript activity
ok 31 - T14: watchdog busy case fires only after 30 min without transcript activity
  ---
  duration_ms: 0.316336
  type: 'test'
  ...
# stall {"thread":"d5442c077096","at":"2026-12-26T09:43:02.816Z","session":"wc-d5442c077096-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# stall {"thread":"d5442c077096","at":"2026-12-26T09:43:02.816Z","session":"wc-d5442c077096-worker","reason":"draft","step":1,"outcome":"cleared","cause":"message"}
# Subtest: T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target
ok 32 - T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target
  ---
  duration_ms: 83.729203
  type: 'test'
  ...
# Subtest: A: busy watchdog ignores running step and step-less recent activity, fires when signal is 31 min old
ok 33 - A: busy watchdog ignores running step and step-less recent activity, fires when signal is 31 min old
  ---
  duration_ms: 0.382122
  type: 'test'
  ...
# Subtest: B: idle watchdog counts 3 min from when stall began, not from head.at
ok 34 - B: idle watchdog counts 3 min from when stall began, not from head.at
  ---
  duration_ms: 0.272862
  type: 'test'
  ...
# Subtest: C: new legitimate holds (restart_hold, succession, pending_submit_reconcile, awaiting_turn_end_seq, live restart) exclude watchdog
ok 35 - C: new legitimate holds (restart_hold, succession, pending_submit_reconcile, awaiting_turn_end_seq, live restart) exclude watchdog
  ---
  duration_ms: 0.436466
  type: 'test'
  ...
# Subtest: A2: a busy target with a running step is not rewritten on any tick
ok 36 - A2: a busy target with a running step is not rewritten on any tick
  ---
  duration_ms: 0.320994
  type: 'test'
  ...
# Subtest: A3: a busy target with no transcript timestamps persists a baseline and fires after 30 min
ok 37 - A3: a busy target with no transcript timestamps persists a baseline and fires after 30 min
  ---
  duration_ms: 0.50657
  type: 'test'
  ...
# Subtest: a dismissed live-stall card remains history when the helper exits
ok 38 - a dismissed live-stall card remains history when the helper exits
  ---
  duration_ms: 0.472085
  type: 'test'
  ...
# Subtest: native output resolves a busy warning, while polling a silent job does not reset its timer
ok 39 - native output resolves a busy warning, while polling a silent job does not reset its timer
  ---
  duration_ms: 0.614097
  type: 'test'
  ...
# Subtest: pending helper stop preserves a live queue until the exact roster reconciles it
ok 40 - pending helper stop preserves a live queue until the exact roster reconciles it
  ---
  duration_ms: 28.942272
  type: 'test'
  ...
# Subtest: recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
ok 41 - recovery preserves distinct legacy messages and advances ownership with durable handoff receipts
  ---
  duration_ms: 3.739413
  type: 'test'
  ...
# Subtest: private notice reminder and terminal refusal transfer custody once without a warning
ok 42 - private notice reminder and terminal refusal transfer custody once without a warning
  ---
  duration_ms: 1.69645
  type: 'test'
  ...
# Subtest: acceptance survives an owner exit without settling the helper item
ok 43 - acceptance survives an owner exit without settling the helper item
  ---
  duration_ms: 0.311086
  type: 'test'
  ...
# Subtest: departed owner notice reconciles the original exact receipt before advancing on restart
    # Subtest: accepted
    ok 1 - accepted
      ---
      duration_ms: 13.291482
      type: 'test'
      ...
    # Subtest: no_effect
    ok 2 - no_effect
      ---
      duration_ms: 11.608127
      type: 'test'
      ...
    # Subtest: pending
    ok 3 - pending
      ---
      duration_ms: 10.346701
      type: 'test'
      ...
    1..3
ok 44 - departed owner notice reconciles the original exact receipt before advancing on restart
  ---
  duration_ms: 35.922764
  type: 'test'
  ...
# Subtest: dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again
ok 45 - dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again
  ---
  duration_ms: 1.272919
  type: 'test'
  ...
# Subtest: dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again
ok 46 - dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again
  ---
  duration_ms: 0.893962
  type: 'test'
  ...
# Subtest: native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result
ok 47 - native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result
  ---
  duration_ms: 0.346433
  type: 'test'
  ...
# Subtest: priority insertion keeps the stall and its original clock
ok 48 - priority insertion keeps the stall and its original clock
  ---
  duration_ms: 12.550512
  type: 'test'
  ...
# stall {"thread":"51f185aad65f","at":"2026-12-26T09:39:42.997Z","session":"wc-51f185aad65f-lead","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"51f185aad65f","at":"2026-12-26T09:39:43.003Z","session":"wc-51f185aad65f-lead","reason":"queue","step":0,"outcome":"cleared","cause":"queue"}
# Subtest: only the message that stalled clears a lead stall when it is taken back
ok 49 - only the message that stalled clears a lead stall when it is taken back
  ---
  duration_ms: 16.27665
  type: 'test'
  ...
# stall {"thread":"c7a2f5782c34","at":"2026-12-26T09:39:43.017Z","session":"wc-c7a2f5782c34-worker","reason":"queue","step":1,"outcome":"cleared","cause":"queue"}
# Subtest: dropping an obsolete queue head clears its stall
ok 50 - dropping an obsolete queue head clears its stall
  ---
  duration_ms: 12.898308
  type: 'test'
  ...
# Subtest: stall step log retains fifty metadata-only entries and logs each step
ok 51 - stall step log retains fifty metadata-only entries and logs each step
  ---
  duration_ms: 2.013187
  type: 'test'
  ...
# Subtest: repeat stall reports keep their identity and clock; clear retains an ended lead
ok 52 - repeat stall reports keep their identity and clock; clear retains an ended lead
  ---
  duration_ms: 1.088205
  type: 'test'
  ...
# Subtest: stall notice reaches starter and lead once, deduplicating a shared recipient
ok 53 - stall notice reaches starter and lead once, deduplicating a shared recipient
  ---
  duration_ms: 1.951017
  type: 'test'
  ...
# Subtest: an open lead stall invokes the card seam without restarting the lead
ok 54 - an open lead stall invokes the card seam without restarting the lead
  ---
  duration_ms: 0.892019
  type: 'test'
  ...
# Subtest: archived and frozen threads skip the pass, and saved stalls do not repeat notices
ok 55 - archived and frozen threads skip the pass, and saved stalls do not repeat notices
  ---
  duration_ms: 0.647921
  type: 'test'
  ...
# Subtest: stall and idle state stay private in session, polling and chat projections
ok 56 - stall and idle state stay private in session, polling and chat projections
  ---
  duration_ms: 5.994974
  type: 'test'
  ...
# Subtest: missing activity reminds supervisors once per thirty minutes and progress or helper end clears a stall
ok 57 - missing activity reminds supervisors once per thirty minutes and progress or helper end clears a stall
  ---
  duration_ms: 2.105553
  type: 'test'
  ...
# Subtest: 1 first quiet turn nudges worker
ok 58 - 1 first quiet turn nudges worker
  ---
  duration_ms: 1028.420809
  type: 'test'
  ...
# Subtest: 2 second quiet turn nudges starter
ok 59 - 2 second quiet turn nudges starter
  ---
  duration_ms: 215.99285
  type: 'test'
  ...
# Subtest: 3 third quiet turn creates and result closes card
ok 60 - 3 third quiet turn creates and result closes card
  ---
  duration_ms: 276.792999
  type: 'test'
  ...
# Subtest: 4 timer escalates after starter told
ok 61 - 4 timer escalates after starter told
  ---
  duration_ms: 629.011625
  type: 'test'
  ...
# Subtest: 5 late result within grace prevents nudge
ok 62 - 5 late result within grace prevents nudge
  ---
  duration_ms: 1290.519218
  type: 'test'
  ...
# Subtest: 6b status message without a question does not clear debt
ok 63 - 6b status message without a question does not clear debt
  ---
  duration_ms: 112.880857
  type: 'test'
  ...
# Subtest: 6c finished agent answering a follow-up with a plain message is not nudged
ok 64 - 6c finished agent answering a follow-up with a plain message is not nudged
  ---
  duration_ms: 428.712358
  type: 'test'
  ...
# Subtest: 6d worker question to the lead protects its waiting sub-lead
ok 65 - 6d worker question to the lead protects its waiting sub-lead
  ---
  duration_ms: 437.943952
  type: 'test'
  ...
# Subtest: 6 message clears debt
ok 66 - 6 message clears debt
  ---
  duration_ms: 399.776618
  type: 'test'
  ...
# Subtest: 7 child owing reply or waiting protects sub-lead
ok 67 - 7 child owing reply or waiting protects sub-lead
  ---
  duration_ms: 1159.808937
  type: 'test'
  ...
# Subtest: 8 reviewer empty report nudges, text reports
ok 68 - 8 reviewer empty report nudges, text reports
  ---
  duration_ms: 372.646156
  type: 'test'
  ...
# Subtest: researcher empty report is nudged
ok 69 - researcher empty report is nudged
  ---
  duration_ms: 254.342261
  type: 'test'
  ...
# Subtest: 9 lead is never watched
ok 70 - 9 lead is never watched
  ---
  duration_ms: 265.725237
  type: 'test'
  ...
# Subtest: 10 stopping answers card
ok 71 - 10 stopping answers card
  ---
  duration_ms: 301.130279
  type: 'test'
  ...
# Subtest: 11 failed nudge is removed by result
ok 72 - 11 failed nudge is removed by result
  ---
  duration_ms: 348.655048
  type: 'test'
  ...
# Subtest: 12 timer starts on delivery to held starter
ok 73 - 12 timer starts on delivery to held starter
  ---
  duration_ms: 1115.351793
  type: 'test'
  ...
# Subtest: 13 re-messaged finished child protects sub-lead
ok 74 - 13 re-messaged finished child protects sub-lead
  ---
  duration_ms: 414.051283
  type: 'test'
  ...
# Subtest: 14 due check survives needs hold
ok 75 - 14 due check survives needs hold
  ---
  duration_ms: 292.311826
  type: 'test'
  ...
# Subtest: 15 child question does not protect starter
ok 76 - 15 child question does not protect starter
  ---
  duration_ms: 136.732066
  type: 'test'
  ...
# Subtest: 16 quiet turn waits for queued starter reminder
ok 77 - 16 quiet turn waits for queued starter reminder
  ---
  duration_ms: 455.145402
  type: 'test'
  ...
# Subtest: 17 dead starter escalates queued reminder
ok 78 - 17 dead starter escalates queued reminder
  ---
  duration_ms: 229.653849
  type: 'test'
  ...
# Subtest: 18 queued child answer protects starter
ok 79 - 18 queued child answer protects starter
  ---
  duration_ms: 383.300907
  type: 'test'
  ...
# Subtest: starter message resets open or dismissed quiet card on acceptance and stays queued
ok 80 - starter message resets open or dismissed quiet card on acceptance and stays queued
  ---
  duration_ms: 63.198444
  type: 'test'
  ...
# Subtest: child starts reset quiet card on new and duplicate starts, but not refusal
ok 81 - child starts reset quiet card on new and duplicate starts, but not refusal
  ---
  duration_ms: 70.428674
  type: 'test'
  ...
# Subtest: starter message before warning leaves quiet stage unchanged
ok 82 - starter message before warning leaves quiet stage unchanged
  ---
  duration_ms: 43.09274
  type: 'test'
  ...
# Subtest: retry of unanswered child start resets its starter after success
ok 83 - retry of unanswered child start resets its starter after success
  ---
  duration_ms: 50.049095
  type: 'test'
  ...
# Subtest: app queue messages do not close a quiet card
ok 84 - app queue messages do not close a quiet card
  ---
  duration_ms: 44.186193
  type: 'test'
  ...
# Subtest: dismissed quiet episode rearms the ladder after starter message or child start
ok 85 - dismissed quiet episode rearms the ladder after starter message or child start
  ---
  duration_ms: 626.607607
  type: 'test'
  ...
# Subtest: an open question passed on to the user pauses the quiet ladder at every stage, only for the agent that asked
ok 86 - an open question passed on to the user pauses the quiet ladder at every stage, only for the agent that asked
  ---
  duration_ms: 2.247566
  type: 'test'
  ...
# Subtest: quiet checks resume one escalation interval after the passed-on question closes
ok 87 - quiet checks resume one escalation interval after the passed-on question closes
  ---
  duration_ms: 0.897249
  type: 'test'
  ...
# Subtest: passing a question to the user drops the queued starter reminder and rearms the check for when it closes
ok 88 - passing a question to the user drops the queued starter reminder and rearms the check for when it closes
  ---
  duration_ms: 57.511309
  type: 'test'
  ...
# Subtest: a failed turn is a real stop: a passed-on question keeps its notice and does not hold back the popup
ok 89 - a failed turn is a real stop: a passed-on question keeps its notice and does not hold back the popup
  ---
  duration_ms: 0.672689
  type: 'test'
  ...
# Subtest: a failed native turn is marked while the question is open, and still alerts
ok 90 - a failed native turn is marked while the question is open, and still alerts
  ---
  duration_ms: 497.143906
  type: 'test'
  ...
# Subtest: a question that passes on nothing, or a question still with the lead, does not pause the quiet ladder
ok 91 - a question that passes on nothing, or a question still with the lead, does not pause the quiet ladder
  ---
  duration_ms: 1.125877
  type: 'test'
  ...
# Subtest: a question relayed through a sub-lead pauses both the worker and the sub-lead
ok 92 - a question relayed through a sub-lead pauses both the worker and the sub-lead
  ---
  duration_ms: 0.153314
  type: 'test'
  ...
# Subtest: compaction suppresses quiet nudges and escalation
ok 93 - compaction suppresses quiet nudges and escalation
  ---
  duration_ms: 0.298472
  type: 'test'
  ...
# Subtest: agy recoverable refusal suppresses quiet checks and refusal exhaustion escalates through the quiet ladder
ok 94 - agy recoverable refusal suppresses quiet checks and refusal exhaustion escalates through the quiet ladder
  ---
  duration_ms: 146.10464
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall stop confirms a tmux helper and gives its starter private recovery
ok 95 - stall stop confirms a tmux helper and gives its starter private recovery
  ---
  duration_ms: 17.487279
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall stop confirms a native helper and gives its starter private recovery
ok 96 - stall stop confirms a native helper and gives its starter private recovery
  ---
  duration_ms: 13.778484
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall pass at 4:59 makes no machine calls
ok 97 - stall pass at 4:59 makes no machine calls
  ---
  duration_ms: 9.213089
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"reminded"}
# stall {"thread":"stall","at":"1970-01-01T01:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: stall with no activity reminds at 30 and 60 minutes without making machine calls
ok 98 - stall with no activity reminds at 30 and 60 minutes without making machine calls
  ---
  duration_ms: 15.513097
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall activity after report delays the stop by five minutes
ok 99 - stall activity after report delays the stop by five minutes
  ---
  duration_ms: 11.149057
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall stop defers when the fresh roster shows activity or lacks evidence
ok 100 - stall stop defers when the fresh roster shows activity or lacks evidence
  ---
  duration_ms: 10.695167
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:29:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:29:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall stop requires an idle typing lease and calls DELETE immediately after the pane read
ok 101 - stall stop requires an idle typing lease and calls DELETE immediately after the pane read
  ---
  duration_ms: 11.962246
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: stall with a running tmux step reminds the starter without stopping
ok 102 - stall with a running tmux step reminds the starter without stopping
  ---
  duration_ms: 11.753364
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"reminded"}
# Subtest: stall with a running native step reminds the starter without stopping
ok 103 - stall with a running native step reminds the starter without stopping
  ---
  duration_ms: 11.728267
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall stop leaves a helper waiting on child alone
ok 104 - stall stop leaves a helper waiting on child alone
  ---
  duration_ms: 10.681762
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall stop leaves a helper waiting on user alone
ok 105 - stall stop leaves a helper waiting on user alone
  ---
  duration_ms: 13.657172
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall stop leaves a helper waiting on permission alone
ok 106 - stall stop leaves a helper waiting on permission alone
  ---
  duration_ms: 9.264036
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall stop rejects roster evidence for another launch
ok 107 - stall stop rejects roster evidence for another launch
  ---
  duration_ms: 8.363481
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"pending"}
# stall {"thread":"stall","at":"1970-01-01T00:27:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: stall remains open through a pending stop and the roster confirms it without another DELETE
ok 108 - stall remains open through a pending stop and the roster confirms it without another DELETE
  ---
  duration_ms: 17.88983
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall survives a hub restart without repeating its first notice or stop
ok 109 - stall survives a hub restart without repeating its first notice or stop
  ---
  duration_ms: 21.615567
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"refused"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:26:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# Subtest: stall retries a stop refusal at most once a minute
ok 110 - stall retries a stop refusal at most once a minute
  ---
  duration_ms: 14.764192
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"draft","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"draft","step":1,"outcome":"told"}
# Subtest: stall draft survives pending confirmation and is visible only in private recovery
ok 111 - stall draft survives pending confirmation and is visible only in private recovery
  ---
  duration_ms: 21.253103
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# Subtest: stall progress report and newer progress leave an open queue reason alone
ok 112 - stall progress report and newer progress leave an open queue reason alone
  ---
  duration_ms: 17.51935
  type: 'test'
  ...
# Subtest: stall pass neither saves nor calls the machine when nothing is due
ok 113 - stall pass neither saves nor calls the machine when nothing is due
  ---
  duration_ms: 9.85612
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: stall clear records its cause once in state and in the hub log
ok 114 - stall clear records its cause once in state and in the hub log
  ---
  duration_ms: 8.857227
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":1,"outcome":"cleared","cause":"ended"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"limit","step":2,"outcome":"stopped"}
# Subtest: stall wait override still needs fresh evidence and an idle lease
ok 115 - stall wait override still needs fresh evidence and an idle lease
  ---
  duration_ms: 10.441522
  type: 'test'
  ...
# Subtest: machine turn ends clear current or unstamped launches, never explicit mismatches
ok 116 - machine turn ends clear current or unstamped launches, never explicit mismatches
  ---
  duration_ms: 73.272432
  type: 'test'
  ...
# Subtest: managed completion event without instance clears a queue stall
ok 117 - managed completion event without instance clears a queue stall
  ---
  duration_ms: 41.593146
  type: 'test'
  ...
# Subtest: failed, interrupted and limit-ended machine turns keep a stall
ok 118 - failed, interrupted and limit-ended machine turns keep a stall
  ---
  duration_ms: 62.803277
  type: 'test'
  ...
# Subtest: a real result card clears the posting helper stall
ok 119 - a real result card clears the posting helper stall
  ---
  duration_ms: 44.185592
  type: 'test'
  ...
# Subtest: a planning result accepted through the card route clears the stall
ok 120 - a planning result accepted through the card route clears the stall
  ---
  duration_ms: 53.292377
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"stopped"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"cleared","cause":"ended"}
# Subtest: a stalled planning helper retires its exact attempt and tells its starter
ok 121 - a stalled planning helper retires its exact attempt and tells its starter
  ---
  duration_ms: 14.019295
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:25:00.000Z","session":"wc-stall-worker","reason":"queue","step":2,"outcome":"pending"}
# Subtest: planning retirement waits for confirmation before telling its starter once
ok 122 - planning retirement waits for confirmation before telling its starter once
  ---
  duration_ms: 36.515599
  type: 'test'
  ...
# Subtest: ordinary accepted delivery clears the helper stall
ok 123 - ordinary accepted delivery clears the helper stall
  ---
  duration_ms: 51.103114
  type: 'test'
  ...
# stall {"thread":"2b40554b31c7","at":"2026-12-26T09:39:55.688Z","session":"wc-2b40554b31c7-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"2b40554b31c7","at":"2026-12-26T09:39:55.688Z","session":"wc-2b40554b31c7-worker","reason":"queue","step":1,"outcome":"told"}
# Subtest: a report after an accepted result opens a clean new stall
ok 124 - a report after an accepted result opens a clean new stall
  ---
  duration_ms: 46.030797
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:50:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:51:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: an open turn with an empty queue reports at thirty minutes and clears on progress
ok 125 - an open turn with an empty queue reports at thirty minutes and clears on progress
  ---
  duration_ms: 11.501172
  type: 'test'
  ...
# Subtest: unknown progress and legitimate waits do not report a hung turn
ok 126 - unknown progress and legitimate waits do not report a hung turn
  ---
  duration_ms: 54.811829
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"2026-12-26T09:39:55.765Z","session":"wc-stall-worker","reason":"progress","step":1,"outcome":"cleared","cause":"progress"}
# Subtest: the roster sweep clears a progress stall only for the matching launch
ok 127 - the roster sweep clears a progress stall only for the matching launch
  ---
  duration_ms: 12.630545
  type: 'test'
  ...
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":0,"outcome":"reported"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"told"}
# stall {"thread":"stall","at":"1970-01-01T00:20:00.000Z","session":"wc-stall-worker","reason":"queue","step":1,"outcome":"cleared","cause":"ended"}
# Subtest: confirmed helper exit in the roster sweep clears its stall
ok 128 - confirmed helper exit in the roster sweep clears its stall
  ---
  duration_ms: 13.307342
  type: 'test'
  ...
# Subtest: a reviewer report through the machine event clears the reporter stall
ok 129 - a reviewer report through the machine event clears the reporter stall
  ---
  duration_ms: 54.788685
  type: 'test'
  ...
# Subtest: a stale reviewer report does not clear the current launch stall
ok 130 - a stale reviewer report does not clear the current launch stall
  ---
  duration_ms: 54.142977
  type: 'test'
  ...
1..130
# tests 133
# suites 0
# pass 133
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13219.848418

```

### H2 first run: replay returns 200, not 202

`node --test --test-name-pattern="replayed result delivery" viewer/test/app-quiet.test.js`

```text
exit 1
TAP version 13
# Subtest: replayed result delivery leaves a later stall untouched
not ok 1 - replayed result delivery leaves a later stall untouched
  ---
  duration_ms: 884.805272
  type: 'test'
  location: '<worktree>/viewer/test/app-quiet.test.js:943:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    200 !== 202
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 202
  actual: 200
  operator: 'strictEqual'
  stack: |-
    <worktree>/viewer/test/app-quiet.test.js:959:10
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async run (<worktree>/viewer/test/app-quiet.test.js:161:71)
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
# duration_ms 997.159288

```

### H2 after correcting the response expectation

`node --test --test-name-pattern="replayed result delivery" viewer/test/app-quiet.test.js`

```text
exit 0
TAP version 13
# Subtest: replayed result delivery leaves a later stall untouched
ok 1 - replayed result delivery leaves a later stall untouched
  ---
  duration_ms: 876.090632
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
# duration_ms 993.181461

```

### H2 scratch mutant: extra save deadlocked

`node --test --test-name-pattern="replayed result delivery" <scratch>/mutant/viewer/test/app-quiet.test.js`

```text
exit 1
TAP version 13
# Subtest: replayed result delivery leaves a later stall untouched
not ok 1 - replayed result delivery leaves a later stall untouched
  ---
  duration_ms: 15859.666857
  type: 'test'
  location: '<scratch>/mutant/viewer/test/app-quiet.test.js:943:1'
  failureType: 'testCodeFailure'
  error: 'HTTP request timed out after 15000ms: http://127.0.0.1:34797/wheelchair/api/machine/cards'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    node:internal/deps/undici/undici:15456:13
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async fetchTextWithTimeout (<scratch>/mutant/test-support/http-teardown.js:75:22)
    async api (<scratch>/mutant/viewer/test/helpers/app.js:112:30)
    async <scratch>/mutant/viewer/test/app-quiet.test.js:959:17
    async run (<scratch>/mutant/viewer/test/app-quiet.test.js:161:71)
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
# duration_ms 15974.382836

```

### Picker

`node test-support/pick-tests.js --base d04947e27fcddd55ad62d1ad0dd4f91764dc6ca6`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-activity.test.js viewer/test/app-agy-balancer.test.js viewer/test/app-agy-succession.test.js viewer/test/app-archive-confirmed-gaps.test.js viewer/test/app-balancer.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-codex-stop.test.js viewer/test/app-compaction.test.js viewer/test/app-comparison-fallback.test.js viewer/test/app-comparison-launch-integration.test.js viewer/test/app-comparison-launch.test.js viewer/test/app-comparison-publication-integration.test.js viewer/test/app-comparison-verifier-delivery.test.js viewer/test/app-comparison-workflow-integration.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-ended.test.js viewer/test/app-follow-through-http.test.js viewer/test/app-follow-through-publication.test.js viewer/test/app-follow-through-quota.test.js viewer/test/app-follow-through-restart.test.js viewer/test/app-follow-through.test.js viewer/test/app-follow-up-recovery.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-hub-delivery.test.js viewer/test/app-hub-planning-typing.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-internal-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start-core.test.js viewer/test/app-message-start-recovery.test.js viewer/test/app-message-start.test.js viewer/test/app-native-history.test.js viewer/test/app-native-pilot.test.js viewer/test/app-native-special.test.js viewer/test/app-openrouter-hub.test.js viewer/test/app-planning-remote-single.test.js viewer/test/app-planning-split.test.js viewer/test/app-polling-index.test.js viewer/test/app-post-verify.test.js viewer/test/app-project-delegation.test.js viewer/test/app-project-follow-delivery.test.js viewer/test/app-project-follow-recovery.test.js viewer/test/app-project-lead-helpers.test.js viewer/test/app-project-lead-parity.test.js viewer/test/app-project-schedule-delivery.test.js viewer/test/app-project-schedule-e2e.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-remove-project.test.js viewer/test/app-repo-law.test.js viewer/test/app-report-retry.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-round-start.test.js viewer/test/app-rounds.test.js viewer/test/app-scan-hot-paths.test.js viewer/test/app-session-history.test.js viewer/test/app-shared-tools-setting.test.js viewer/test/app-succession-policy.test.js viewer/test/app-switch.test.js viewer/test/app-verification-options.test.js viewer/test/assistant.test.js viewer/test/branch-name.test.js viewer/test/char-hub-dispatch.test.js viewer/test/multi-repo-projects.test.js viewer/test/project-lead-handoffs.test.js viewer/test/project-lead.test.js viewer/test/report-default.test.js
node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/app-assistant-popup.spec.js viewer/test/app-message-start.spec.js viewer/test/app-project-lead.spec.js viewer/test/app-send-now.spec.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/session-compaction.test.js machine/test/switch-http.test.js

```

The first scratch mutation attempt also exited 1 before starting the test: `fatal: not a git repository` from `viewer/test/helpers/app-machine.js` while resolving HEAD. The scratch copy was then given Git metadata for the second attempt above; no out-of-bound source in the checkout was changed.

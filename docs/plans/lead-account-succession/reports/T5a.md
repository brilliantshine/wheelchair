# T5a — blocked, partial change only

The succession engine was not implemented. I could not complete the durable trigger, candidate launch, fence, revalidation, abort, limit ownership, or restart coordination safely in this attempt. Do not proceed to T5b on the basis of this commit. The sub-lead was notified, including the need for user-guide changes outside this worker's ownership.

`viewer/app/cards.js:413` clears an inherited child's quiet card when the active lead messages it; a candidate does not qualify. `viewer/test/app-lead-succession-routing.test.js:83` exercises both sides. This change does not implement succession itself.

User-facing behavior added: when the active lead follows up with a child inherited from an earlier lead, the child's quiet needs card closes, just as it does when its original starter follows up. T7 owns the corresponding user-guide, index, and API documentation after the engine tasks merge, as confirmed by the sub-lead.

## Numbered tests

| Brief numbers | Coverage |
|---|---|
| 1, 2, 4–11, 13, 14, 18, 19 | Not implemented or covered by a new succession lifecycle test. CW1 waiting evidence is therefore unavailable. |
| Additional unnumbered quiet-card requirement | `viewer/test/app-lead-succession-routing.test.js:83`, active successor clears an inherited child quiet card while candidate cannot. |

## Mutation check

I replaced the new condition with the prior original-starter-only condition, ran the focused test, observed the failure below, and restored the code. The test was then renamed to describe exactly what it checks; its assertions were unchanged.

```text
TAP version 13
# Subtest: only the active successor or original starter clears an inherited child quiet card
not ok 1 - only the active successor or original starter clears an inherited child quiet card
  ---
  duration_ms: 34.713816
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w8/viewer/test/app-lead-succession-routing.test.js:83:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'quiet-1'
    - undefined
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  actual: 'quiet-1'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0c86c36989b9-w8/viewer/test/app-lead-succession-routing.test.js:98:10)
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
# duration_ms 115.086915
```

## Choices

- `viewer/app/cards.js`: Identify the inherited child by its recorded starter's lead role and require the sender to be the current live lead; preserve the existing original-starter path.
- `viewer/test/app-lead-succession-routing.test.js`: Put the focused test beside the existing inherited-child routing coverage and check that an unpromoted candidate cannot clear the card.

## Validation

```text
node --test viewer/test/app-lead-succession*.test.js
exit 0
TAP version 13
# Subtest: candidate cannot receive cards or child failure while predecessor is active
ok 1 - candidate cannot receive cards or child failure while predecessor is active
  ---
  duration_ms: 42.178168
  type: 'test'
  ...
# Subtest: inherited results follow promotion and a later ordinary restart
ok 2 - inherited results follow promotion and a later ordinary restart
  ---
  duration_ms: 26.388233
  type: 'test'
  ...
# Subtest: dead recorded lead holds arrivals and fallback excludes candidates and failures
ok 3 - dead recorded lead holds arrivals and fallback excludes candidates and failures
  ---
  duration_ms: 18.25181
  type: 'test'
  ...
# Subtest: active lead alone can reopen an inherited finished designer
ok 4 - active lead alone can reopen an inherited finished designer
  ---
  duration_ms: 22.996839
  type: 'test'
  ...
# Subtest: quiet child alerts active lead or raises dead card when none is live
ok 5 - quiet child alerts active lead or raises dead card when none is live
  ---
  duration_ms: 25.76811
  type: 'test'
  ...
# Subtest: active successor clears an inherited child quiet card while candidate cannot
ok 6 - active successor clears an inherited child quiet card while candidate cannot
  ---
  duration_ms: 19.271282
  type: 'test'
  ...
1..6
# tests 6
# suites 0
# pass 6
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 261.210818
```

```text
node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-live-restart.test.js viewer/test/app-restart-queue.test.js
exit 0
ok 79 - (3) restart_context receipt earlier/later than end/failure, discarded hook seq, and stale event protection
  ---
  duration_ms: 36.493912
  type: 'test'
  ...
# Subtest: (4) Take back works for known-unsent only and (5) Send now guard rejects without reordering
ok 80 - (4) Take back works for known-unsent only and (5) Send now guard rejects without reordering
  ---
  duration_ms: 17.998293
  type: 'test'
  ...
# Subtest: (6) lead-bound card actions refused during pending gap stay unanswered and can be pressed again
ok 81 - (6) lead-bound card actions refused during pending gap stay unanswered and can be pressed again
  ---
  duration_ms: 10.481915
  type: 'test'
  ...
# Subtest: (9) ordinary stopped recovery compatibility and no leaked private evidence
ok 82 - (9) ordinary stopped recovery compatibility and no leaked private evidence
  ---
  duration_ms: 50.234309
  type: 'test'
  ...
# Subtest: (2b) migrateEndedLeadQueues and ordinary stopped retry merge heads by timestamp while preserving per-queue order and prepend
ok 83 - (2b) migrateEndedLeadQueues and ordinary stopped retry merge heads by timestamp while preserving per-queue order and prepend
  ---
  duration_ms: 43.451533
  type: 'test'
  ...
# Subtest: (2c) stopped restart in already-launched imported thread merges interleaved queues, preserves checkout, and uses one fresh restart_context first
ok 84 - (2c) stopped restart in already-launched imported thread merges interleaved queues, preserves checkout, and uses one fresh restart_context first
  ---
  duration_ms: 274.134715
  type: 'test'
  ...
# Subtest: (3d) restart_context end floor persists across recent-buffer rollover in both receipt/event orders, while ordinary connector events stay undeduped
ok 85 - (3d) restart_context end floor persists across recent-buffer rollover in both receipt/event orders, while ordinary connector events stay undeduped
  ---
  duration_ms: 126.250312
  type: 'test'
  ...
# Subtest: (3e) legacy restart context establishes a durable floor and leaves busy Send now queued for ordinary delivery
ok 86 - (3e) legacy restart context establishes a durable floor and leaves busy Send now queued for ordinary delivery
  ---
  duration_ms: 61.697052
  type: 'test'
  ...
# Subtest: (3f) ordinary mid-turn stale events after restart preserve updates while restart-context replay suppresses all side effects
ok 87 - (3f) ordinary mid-turn stale events after restart preserve updates while restart-context replay suppresses all side effects
  ---
  duration_ms: 18.924866
  type: 'test'
  ...
# Subtest: (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card
ok 88 - (3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card
  ---
  duration_ms: 21.873311
  type: 'test'
  ...
# Subtest: (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended
ok 89 - (3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended
  ---
  duration_ms: 5.484065
  type: 'test'
  ...
# Subtest: (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
ok 90 - (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
  ---
  duration_ms: 5.656107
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
# duration_ms 6797.726473
```

```text
node --test viewer/test/app-switch.test.js viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-session-meta.test.js viewer/test/app-succession-policy.test.js
exit 0
ok 122 - a reported GPT plan sets the account plan and weight unless the weight was typed in
  ---
  duration_ms: 9.080596
  type: 'test'
  ...
# Subtest: machineAccounts caches validated observations separately from scheduler booleans
ok 123 - machineAccounts caches validated observations separately from scheduler booleans
  ---
  duration_ms: 0.941442
  type: 'test'
  ...
# Subtest: weekly probe store preserves ordering, independent holds, and real history bounds
ok 124 - weekly probe store preserves ordering, independent holds, and real history bounds
  ---
  duration_ms: 7.092961
  type: 'test'
  ...
# Subtest: weekly choice uses hub receipt, tie preference, legacy migration and expiry before fallback
ok 125 - weekly choice uses hub receipt, tie preference, legacy migration and expiry before fallback
  ---
  duration_ms: 3.29973
  type: 'test'
  ...
# Subtest: forecast uses sustained bounded probe increases and ages without moving on flat or five-hour updates
ok 126 - forecast uses sustained bounded probe increases and ages without moving on flat or five-hour updates
  ---
  duration_ms: 3.655566
  type: 'test'
  ...
# Subtest: probe history retains 512 runs and trims a day without inventing bounds
ok 127 - probe history retains 512 runs and trims a day without inventing bounds
  ---
  duration_ms: 5.305651
  type: 'test'
  ...
# Subtest: forecast cap gates, shared boundaries, late spikes and refill rollover
ok 128 - forecast cap gates, shared boundaries, late spikes and refill rollover
  ---
  duration_ms: 2.809617
  type: 'test'
  ...
# Subtest: reset-less probes retain non-decreasing evidence and clear it on decrease
ok 129 - reset-less probes retain non-decreasing evidence and clear it on decrease
  ---
  duration_ms: 3.388802
  type: 'test'
  ...
# Subtest: an expired changed probe reset ends the old forecast series
ok 130 - an expired changed probe reset ends the old forecast series
  ---
  duration_ms: 3.375005
  type: 'test'
  ...
# Subtest: live window expiry does not revive superseded probe evidence
ok 131 - live window expiry does not revive superseded probe evidence
  ---
  duration_ms: 3.309249
  type: 'test'
  ...
# Subtest: timed probes after refill and live windows expired at receipt retain forecast evidence
ok 132 - timed probes after refill and live windows expired at receipt retain forecast evidence
  ---
  duration_ms: 3.558128
  type: 'test'
  ...
# Subtest: expired and aged increases retain timing ceilings until newer eligible evidence
ok 133 - expired and aged increases retain timing ceilings until newer eligible evidence
  ---
  duration_ms: 2.170036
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
# duration_ms 32749.300464
```

```text
node --test viewer/test/app-agents.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-lead-succession-routing.test.js
exit 0
ok 96 - lead ending between acceptance and delivery holds the message
  ---
  duration_ms: 9.838771
  type: 'test'
  ...
# Subtest: pause persists outside capped log until user activity and counts only recent sends
ok 97 - pause persists outside capped log until user activity and counts only recent sends
  ---
  duration_ms: 29.037592
  type: 'test'
  ...
# Subtest: user message and card press each lift a paused pair
ok 98 - user message and card press each lift a paused pair
  ---
  duration_ms: 38.218969
  type: 'test'
  ...
# Subtest: only sends after user activity count toward the pair limit
ok 99 - only sends after user activity count toward the pair limit
  ---
  duration_ms: 28.928682
  type: 'test'
  ...
# Subtest: accepted held message follows restart context on the new lead
ok 100 - accepted held message follows restart context on the new lead
  ---
  duration_ms: 656.372736
  type: 'test'
  ...
# Subtest: successful submit records received and caps the peer log
ok 101 - successful submit records received and caps the peer log
  ---
  duration_ms: 19.753919
  type: 'test'
  ...
# Subtest: candidate cannot receive cards or child failure while predecessor is active
ok 102 - candidate cannot receive cards or child failure while predecessor is active
  ---
  duration_ms: 44.111928
  type: 'test'
  ...
# Subtest: inherited results follow promotion and a later ordinary restart
ok 103 - inherited results follow promotion and a later ordinary restart
  ---
  duration_ms: 26.934486
  type: 'test'
  ...
# Subtest: dead recorded lead holds arrivals and fallback excludes candidates and failures
ok 104 - dead recorded lead holds arrivals and fallback excludes candidates and failures
  ---
  duration_ms: 17.054706
  type: 'test'
  ...
# Subtest: active lead alone can reopen an inherited finished designer
ok 105 - active lead alone can reopen an inherited finished designer
  ---
  duration_ms: 21.09996
  type: 'test'
  ...
# Subtest: quiet child alerts active lead or raises dead card when none is live
ok 106 - quiet child alerts active lead or raises dead card when none is live
  ---
  duration_ms: 24.365552
  type: 'test'
  ...
# Subtest: only the active successor or original starter clears an inherited child quiet card
ok 107 - only the active successor or original starter clears an inherited child quiet card
  ---
  duration_ms: 13.540534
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
# duration_ms 5412.467391
```

The full suite was terminated by me after its `server-reset.test.js` process remained open for over three minutes without further output; it had no final test summary. A separate run of that file passed. This is not a full-suite pass. Searching the full log for failures found no `not ok` lines; its `Error` matches are diagnostic messages in tests that reported `ok`.

```text
npm --prefix viewer test
exit 143
  type: 'test'
  ...
# Subtest: legacy canonical bytes remain unchanged, while a run graph writes its explicit fields
ok 1795 - legacy canonical bytes remain unchanged, while a run graph writes its explicit fields
  ---
  duration_ms: 233.984044
  type: 'test'
  ...
# Subtest: run validation refuses each new schema violation
ok 1796 - run validation refuses each new schema violation
  ---
  duration_ms: 877.74702
  type: 'test'
  ...
# Subtest: the page may not change run status
ok 1797 - the page may not change run status
  ---
  duration_ms: 68.641119
  type: 'test'
  ...
# Subtest: run and plain chain layouts keep their respective axes and spacing
ok 1798 - run and plain chain layouts keep their respective axes and spacing
  ---
  duration_ms: 156.751366
  type: 'test'
  ...
# Subtest: a task-only run update keeps every position, including a drag
ok 1799 - a task-only run update keeps every position, including a drag
  ---
  duration_ms: 89.137923
  type: 'test'
  ...
# Subtest: a progress-only write keeps a dragged position, and an added edge lays the picture out again
ok 1800 - a progress-only write keeps a dragged position, and an added edge lays the picture out again
  ---
  duration_ms: 91.925562
  type: 'test'
  ...
# Subtest: rollups, nesting, updated, and the list run path follow run-picture rules
ok 1801 - rollups, nesting, updated, and the list run path follow run-picture rules
  ---
  duration_ms: 144.047114
  type: 'test'
  ...
# Subtest: run nesting and reserved names are refused on registered paths
ok 1802 - run nesting and reserved names are refused on registered paths
  ---
  duration_ms: 224.2347
  type: 'test'
  ...
# Subtest: default servers allocate independent temporary hub state
ok 1803 - default servers allocate independent temporary hub state
  ---
  duration_ms: 151.408284
  type: 'test'
  ...
# Subtest: retries a port held by an unidentified process
ok 1804 - retries a port held by an unidentified process
  ---
  duration_ms: 2166.62547
  type: 'test'
  ...
# Subtest: does not retry an explicit held port
ok 1805 - does not retry an explicit held port
  ---
  duration_ms: 2087.587485
  type: 'test'
  ...
# Subtest: does not retry other startup failures
ok 1806 - does not retry other startup failures
  ---
  duration_ms: 27.385575
  type: 'test'
  ...
# Subtest: stops after five clashes
ok 1807 - stops after five clashes
  ---
  duration_ms: 10409.341836
  type: 'test'
  ...
```

```text
timeout 90s node --test viewer/test/server-reset.test.js
exit 0
TAP version 13
# Subtest: disabled reset is hidden and leaves hub uninitialized
ok 1 - disabled reset is hidden and leaves hub uninitialized
  ---
  duration_ms: 133.668227
  type: 'test'
  ...
# Subtest: unsafe fixture roots are refused before creating user storage
ok 2 - unsafe fixture roots are refused before creating user storage
  ---
  duration_ms: 448.305591
  type: 'test'
  ...
# Subtest: auth, path validation and clean state swap
ok 3 - auth, path validation and clean state swap
  ---
  duration_ms: 749.943235
  type: 'test'
  ...
# Subtest: reset waits for an admitted thread creation
ok 4 - reset waits for an admitted thread creation
  ---
  duration_ms: 545.059432
  type: 'test'
  ...
# Subtest: SIGTERM drains an active request and removes the server record
ok 5 - SIGTERM drains an active request and removes the server record
  ---
  duration_ms: 3371.310697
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
# duration_ms 5333.1771
```


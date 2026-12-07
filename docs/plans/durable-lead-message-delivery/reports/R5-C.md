# R5-C — confirmed-stop legacy no-effect settlement

- `viewer/app/lead-input.js`: extend the existing confirmed-stopped legacy hold helper to clear the reservation, submit ID and managed retry only for legacy `no_effect` entries, preserving priority and queue identity. Existing stop, replacement and startup callers retain the same boundary.
- `viewer/test/app-durable-lead-delivery.test.js`: assert unconfirmed, ambiguous and enrolled state remains held, priority survives, and a real stop lifecycle moves the original item behind replacement context with no predecessor sent row. Use the explicit `thread is archiving` pre-effect refusal in both fixtures.
- Coordinated with R5-A (worker 39) to place the existing helper call behind positive original-stop confirmation.

## Choices

- Reused the existing helper name and `clearEntryReservation(..., { preservePriority: true })` to avoid changing lifecycle callers and preserve all priority fields.
- Exercised the replacement using the isolated hub and fake machine transport; the stop call and queue reconciliation are the real hub paths.
- Updated the adjacent R4-A refusal fixture to use the supported explicit classification so it remains valid after R5-B.

## Validation

### `node --test --test-name-pattern='confirmed stopped legacy hold|confirmed stop releases|R4-A: legacy pre-effect' viewer/test/app-durable-lead-delivery.test.js`

```
exit 0
TAP version 13
# Subtest: confirmed stopped legacy hold retires without clearing unresolved delivery evidence
ok 1 - confirmed stopped legacy hold retires without clearing unresolved delivery evidence
  ---
  duration_ms: 2.294676
  type: 'test'
  ...
# Subtest: confirmed stop releases proven unsent legacy input after replacement context
ok 2 - confirmed stop releases proven unsent legacy input after replacement context
  ---
  duration_ms: 99.127434
  type: 'test'
  ...
# Subtest: R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
ok 3 - R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
  ---
  duration_ms: 55.01742
  type: 'test'
  ...
1..3
# tests 3
# suites 0
# pass 3
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 258.162877
```

### `node --test viewer/test/app-durable-lead-delivery.test.js`

```
exit 0
ok 22 - R3-D: accepted legacy turn holds Archive through restart until its completion
  ---
  duration_ms: 88.572802
  type: 'test'
  ...
# Subtest: R3-D: legacy completion advances the ordinary queue
ok 23 - R3-D: legacy completion advances the ordinary queue
  ---
  duration_ms: 51.315086
  type: 'test'
  ...
# Subtest: R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
ok 24 - R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
  ---
  duration_ms: 158.478983
  type: 'test'
  ...
# Subtest: R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
ok 25 - R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
  ---
  duration_ms: 61.376481
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
ok 26 - R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
  ---
  duration_ms: 68.793961
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
ok 27 - R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
  ---
  duration_ms: 52.699077
  type: 'test'
  ...
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 28 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 84.326396
  type: 'test'
  ...
# Subtest: confirmed stopped legacy hold retires without clearing unresolved delivery evidence
ok 29 - confirmed stopped legacy hold retires without clearing unresolved delivery evidence
  ---
  duration_ms: 0.525968
  type: 'test'
  ...
# Subtest: confirmed stop releases proven unsent legacy input after replacement context
ok 30 - confirmed stop releases proven unsent legacy input after replacement context
  ---
  duration_ms: 65.094794
  type: 'test'
  ...
# Subtest: R4-A: lost legacy reply + Hub restart + machine upgrade + GET 404 holds with zero duplicate POSTs, then settles once on positive lookup
ok 31 - R4-A: lost legacy reply + Hub restart + machine upgrade + GET 404 holds with zero duplicate POSTs, then settles once on positive lookup
  ---
  duration_ms: 61.788661
  type: 'test'
  ...
# Subtest: R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
ok 32 - R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
  ---
  duration_ms: 69.726217
  type: 'test'
  ...
# Subtest: R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
ok 33 - R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
  ---
  duration_ms: 102.1959
  type: 'test'
  ...
1..33
# tests 33
# suites 0
# pass 33
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2662.534089
```

### `node --test viewer/test/app-live-restart.test.js viewer/test/project-lead.test.js viewer/test/project-lead-known-paths.test.js`

```
exit 0
ok 120 - recovery: a held recovery start does not hold up the next poll sweep for another project
  ---
  duration_ms: 946.070864
  type: 'test'
  ...
# Subtest: recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
ok 121 - recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
  ---
  duration_ms: 1034.377378
  type: 'test'
  ...
# Subtest: recovery: a waiting start that finally succeeds clears the error a failed start published earlier
ok 122 - recovery: a waiting start that finally succeeds clears the error a failed start published earlier
  ---
  duration_ms: 940.768566
  type: 'test'
  ...
# Subtest: recovery: a manual restart or a send that only waits for a slot keeps the published error
ok 123 - recovery: a manual restart or a send that only waits for a slot keeps the published error
  ---
  duration_ms: 1055.409721
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start that fails publishes nothing new
ok 124 - recovery: an ordinary waiting start that fails publishes nothing new
  ---
  duration_ms: 809.518564
  type: 'test'
  ...
# Subtest: recovery: an ordinary waiting start survives a transient admission failure and retries its queue
ok 125 - recovery: an ordinary waiting start survives a transient admission failure and retries its queue
  ---
  duration_ms: 781.586855
  type: 'test'
  ...
# Subtest: recovery: an automatic waiting start refused at admission ends once and publishes the error
ok 126 - recovery: an automatic waiting start refused at admission ends once and publishes the error
  ---
  duration_ms: 584.371209
  type: 'test'
  ...
# Subtest: recovery: the thread page data carries the latest published error over an older failed restart
ok 127 - recovery: the thread page data carries the latest published error over an older failed restart
  ---
  duration_ms: 460.080059
  type: 'test'
  ...
# Subtest: sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
ok 128 - sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
  ---
  duration_ms: 138.127176
  type: 'test'
  ...
# Subtest: consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history
ok 129 - consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history
  ---
  duration_ms: 31.270486
  type: 'test'
  ...
# Subtest: consultation: canDispatchConsultation refusal blocks dispatch without calling machine
ok 130 - consultation: canDispatchConsultation refusal blocks dispatch without calling machine
  ---
  duration_ms: 14.414245
  type: 'test'
  ...
# Subtest: settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue
ok 131 - settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue
  ---
  duration_ms: 38.45554
  type: 'test'
  ...
1..131
# tests 131
# suites 0
# pass 131
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 67135.202638
```

### `Mutation: disable reservation clearing; node --test --test-name-pattern='confirmed stop releases proven unsent' viewer/test/app-durable-lead-delivery.test.js`

```
exit 1
TAP version 13
# Subtest: confirmed stop releases proven unsent legacy input after replacement context
not ok 1 - confirmed stop releases proven unsent legacy input after replacement context
  ---
  duration_ms: 84.272535
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w41/viewer/test/app-durable-lead-delivery.test.js:2492:1'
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
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w41/viewer/test/app-durable-lead-delivery.test.js:2530:12)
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
# duration_ms 182.817554
```


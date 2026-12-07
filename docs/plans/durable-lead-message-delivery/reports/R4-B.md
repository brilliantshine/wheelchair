# R4-B

- `viewer/app/sessions.js`: require the original legacy submit ID for a receipt-bound completion; retain the untagged legacy completion path and existing stale-event effects.
- `viewer/test/app-durable-lead-delivery.test.js`: extend the R3-D Archive reproduction with foreign receipt and older submit events, checking the hold, submit, pane, turn, HTTP 409 and zero cleanup calls before the genuine untagged completion permits one cleanup.

## Validation

`node --test --test-name-pattern='R3-D:' viewer/test/app-durable-lead-delivery.test.js`

```
exit 0
TAP version 13
# Subtest: R3-D: accepted legacy turn holds Archive through restart until its completion
ok 1 - R3-D: accepted legacy turn holds Archive through restart until its completion
  ---
  duration_ms: 103.938929
  type: 'test'
  ...
# Subtest: R3-D: legacy completion advances the ordinary queue
ok 2 - R3-D: legacy completion advances the ordinary queue
  ---
  duration_ms: 42.767563
  type: 'test'
  ...
# Subtest: R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
ok 3 - R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook
  ---
  duration_ms: 101.640241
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
# duration_ms 342.081626
```

`node --test --test-name-pattern='stale turn|stale limit|stale end|duplicate mid-turn' viewer/test/app-hub.test.js`

```
exit 0
TAP version 13
# Subtest: stale turn end preserves updates and holds queued work until a newer end
ok 1 - stale turn end preserves updates and holds queued work until a newer end
  ---
  duration_ms: 329.495073
  type: 'test'
  ...
# Subtest: duplicate mid-turn acknowledgement after lost response retains sequence guard
ok 2 - duplicate mid-turn acknowledgement after lost response retains sequence guard
  ---
  duration_ms: 263.829167
  type: 'test'
  ...
# Subtest: stale turn failure reports the error without ending the active turn
ok 3 - stale turn failure reports the error without ending the active turn
  ---
  duration_ms: 258.796045
  type: 'test'
  ...
# Subtest: stale limit events retain readings without ending or continuing the active turn
ok 4 - stale limit events retain readings without ending or continuing the active turn
  ---
  duration_ms: 1040.900767
  type: 'test'
  ...
# Subtest: stale end, failure, and limit events do not emit applied trace even when they record side effects
ok 5 - stale end, failure, and limit events do not emit applied trace even when they record side effects
  ---
  duration_ms: 275.984626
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
# duration_ms 2266.397591
```

## Choices

- Reused the existing restart and Archive fixture adjacent to R3-D instead of duplicating its harness; the verifier reproduction's receipt-only event is included alongside an older identified event.

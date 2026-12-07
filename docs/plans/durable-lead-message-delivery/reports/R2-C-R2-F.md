# R2-C and R2-F Report: Cross-account usage recording & non-enrolled step flush

## Findings addressed

- **R2-C (Spec §1 / §3, cross-account usage readings)**: `viewer/app/sessions.js:1705` previously gated `usage.record()` on `!staleOrMismatchedLimit`, which included `mismatchedReadingAccount` and `olderThanCurrentLimit` alongside `stalePaneEvent` and `unstampedPostSwitch`. That dropped valid account-wide usage readings emitted through an unrelated session (including on `turn-ended`), breaking waiting-worker promotion. Separated recording (`!stalePaneEvent && !unstampedPostSwitch`) from altering the emitting pane/session turn or limit (`staleOrMismatchedLimit`), while relying on `usage.record()`'s own `at` ordering and older/newer account rules.
- **R2-F (Spec §1 / picker regression, legacy step flush)**: `machine/service.js:3531` unconditionally passed `deferPersist: enrolled` (sending `{ spoolOnly: true, flush: true, deferPersist: false }` for non-enrolled sessions), breaking `machine/test/steps-turn-end.test.js`. Updated the sole step-flush call to pass `{ spoolOnly: true, flush: true }` for non-enrolled sessions and `{ spoolOnly: true, flush: true, deferPersist: true }` only for enrolled completion. `machine/test/steps-turn-end.test.js` was left unchanged.

## Changes by file

- `viewer/app/sessions.js:1705`: Changed the `usage.record()` guard from `!staleOrMismatchedLimit` to `!stalePaneEvent && !unstampedPostSwitch`, keeping `staleOrMismatchedLimit` unchanged for session-level turn/limit/switch decisions.
- `machine/service.js:3531`: Changed `this.readSteps(current, { spoolOnly: true, flush: true, deferPersist: enrolled })` to `this.readSteps(current, enrolled ? { spoolOnly: true, flush: true, deferPersist: true } : { spoolOnly: true, flush: true })`.

## Validation

### 1. Required validation command

```bash
node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/app-lead-receipt-limits.test.js machine/test/steps-turn-end.test.js
```

```text
exit 0
  duration_ms: 744.903682
  type: 'test'
  ...
# Subtest: sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
ok 189 - sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
  ---
  duration_ms: 455.586165
  type: 'test'
  ...
# Subtest: sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
ok 190 - sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
  ---
  duration_ms: 1480.346994
  type: 'test'
  ...
# Subtest: sign-in requests: fresh fallback selection clears the request before preflight refusal
ok 191 - sign-in requests: fresh fallback selection clears the request before preflight refusal
  ---
  duration_ms: 602.411852
  type: 'test'
  ...
# Subtest: sign-in requests: fallback closes a different explicit target without offering it until retry
ok 192 - sign-in requests: fallback closes a different explicit target without offering it until retry
  ---
  duration_ms: 736.125267
  type: 'test'
  ...
# Subtest: sign-in requests: suppressed fallback retains the same target and unknown evidence
ok 193 - sign-in requests: suppressed fallback retains the same target and unknown evidence
  ---
  duration_ms: 0.994504
  type: 'test'
  ...
# Subtest: sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
ok 194 - sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
  ---
  duration_ms: 1445.322863
  type: 'test'
  ...
# (node:979192) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
ok 195 - sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
  ---
  duration_ms: 886.679462
  type: 'test'
  ...
# Subtest: usage event receipt time is captured before waiting for the thread lock
ok 196 - usage event receipt time is captured before waiting for the thread lock
  ---
  duration_ms: 14.163324
  type: 'test'
  ...
# Subtest: first delivery of an expired predecessor limit settles its turn and preserves newer holds
ok 197 - first delivery of an expired predecessor limit settles its turn and preserves newer holds
  ---
  duration_ms: 94.250595
  type: 'test'
  ...
# Subtest: an applicable predecessor limit does not replace a newer account hold
ok 198 - an applicable predecessor limit does not replace a newer account hold
  ---
  duration_ms: 67.763087
  type: 'test'
  ...
# Subtest: untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles
ok 199 - untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles
  ---
  duration_ms: 128.35773
  type: 'test'
  ...
1..199
# tests 217
# suites 0
# pass 217
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 159993.447951
```

### 2. Additional regression checks

```bash
node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-usage.test.js
```

```text
extra exit 0
  duration_ms: 8.658325
  type: 'test'
  ...
# Subtest: live window expiry does not revive superseded probe evidence
ok 65 - live window expiry does not revive superseded probe evidence
  ---
  duration_ms: 16.289285
  type: 'test'
  ...
# Subtest: timed probes after refill and live windows expired at receipt retain forecast evidence
ok 66 - timed probes after refill and live windows expired at receipt retain forecast evidence
  ---
  duration_ms: 35.071511
  type: 'test'
  ...
# Subtest: expired and aged increases retain timing ceilings until newer eligible evidence
ok 67 - expired and aged increases retain timing ceilings until newer eligible evidence
  ---
  duration_ms: 27.598736
  type: 'test'
  ...
1..67
# tests 67
# suites 0
# pass 67
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10388.380132
```

```bash
node --test machine/test/codex-steps.test.js machine/test/steps.test.js
```

```text
steps-extra exit 0
ok 14 - statusline independently throttles and spools both events
  ---
  duration_ms: 451.475203
  type: 'test'
  ...
# Subtest: empty commands, command arrays and empty patches have useful labels and keys
ok 15 - empty commands, command arrays and empty patches have useful labels and keys
  ---
  duration_ms: 0.586693
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 566.993224
```

## Anything not done

none

## Choices

none

# R1-A and R1-D Report: Completion deferral with no submit IDs & lazy usage lookup

## Gap IDs

- **R1-A (Spec §3, completion deferral)**: `viewer/app/sessions.js` previously bypassed deferral with `payload.submission?.id !== target.active_submit_id`, which evaluated to `false` when both were `undefined`. Replaced with an explicit `matchesActiveSubmission` check requiring nonempty matching submission identity (`Boolean(target.active_submit_id && payload.submission?.id && payload.submission.id === target.active_submit_id)`), so untagged `limit-hit` / `turn-ended` / `turn-failed` completions defer while an enrolled receipt is unresolved, persist `{ payload, received_at }` across Hub restart, and replay once with the original clock after receipt settlement.
- **R1-D (Spec Validation, compaction callback)**: `viewer/app/sessions.js` previously called `await usage.readings(hub)` unconditionally on every event, throwing `TypeError: Cannot read properties of undefined (reading 'dir')` when `hub.state` was absent on non-limit events such as `compact-ended`. Replaced with a per-event lazy `loadReadings()` helper invoked only when `matchesNewerLimit` has an observed account limit timestamp, when recording an active `limit`, or when checking account-level `hasNewerHold` for an expired limit.

## Changes by file

- `viewer/app/sessions.js`:
  - Added `matchesActiveSubmission` in `event()` so completion deferral is bypassed only for a positively matching already-tracked turn (`matchesHoldTurn`) or a nonempty matching `target.active_submit_id === payload.submission?.id`.
  - Replaced unconditional `await usage.readings(hub)` in `event()` with a lazy `loadReadings()` helper scoped to account-limit comparison (`matchesNewerLimit`), limit recording merge (`prior`), and expired-limit hold checks (`hasNewerHold`).
- `viewer/test/app-lead-receipt-limits.test.js`:
  - Added regression test `untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles`, verifying: no hold/usage/turn-end/next-dispatch while receipt is pending, persistence across Hub restart while still pending, single application with original clock (`observed_at` / `received_at`) and queue/completion hold clearance after receipt settles, and idempotency on duplicate delivery.

## Validation

### 1. Compaction callback suite

```bash
node --test machine/test/session-compaction.test.js
```

```text
compaction exit 0
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43831
# Subtest: startup delivers spooled events only after the transcript endpoint listens
ok 10 - startup delivers spooled events only after the transcript endpoint listens
  ---
  duration_ms: 69.585222
  type: 'test'
  ...
# Subtest: account switch passes the original limit to the resumed launch
ok 11 - account switch passes the original limit to the resumed launch
  ---
  duration_ms: 12.240565
  type: 'test'
  ...
# Subtest: stopping during compaction releases the hub lock before the callback
ok 12 - stopping during compaction releases the hub lock before the callback
  ---
  duration_ms: 23.617249
  type: 'test'
  ...
1..12
# tests 12
# suites 0
# pass 12
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2350.754645
```

### 2. Receipt limits and deferral regression suite

```bash
node --test viewer/test/app-lead-receipt-limits.test.js
```

```text
limits exit 0
TAP version 13
# Subtest: first delivery of an expired predecessor limit settles its turn and preserves newer holds
ok 1 - first delivery of an expired predecessor limit settles its turn and preserves newer holds
  ---
  duration_ms: 31.006651
  type: 'test'
  ...
# Subtest: an applicable predecessor limit does not replace a newer account hold
ok 2 - an applicable predecessor limit does not replace a newer account hold
  ---
  duration_ms: 20.174028
  type: 'test'
  ...
# Subtest: untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles
ok 3 - untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles
  ---
  duration_ms: 30.628436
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
# duration_ms 156.451356
```

### 3. Hub and durable lead delivery suites

```bash
node --test viewer/test/app-hub.test.js viewer/test/app-durable-lead-delivery.test.js
```

```text
hub-durable exit 0
  ...
# Subtest: sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
ok 177 - sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
  ---
  duration_ms: 714.588115
  type: 'test'
  ...
# (node:345971) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
ok 178 - sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
  ---
  duration_ms: 453.803371
  type: 'test'
  ...
# Subtest: usage event receipt time is captured before waiting for the thread lock
ok 179 - usage event receipt time is captured before waiting for the thread lock
  ---
  duration_ms: 6.1393
  type: 'test'
  ...
1..179
# tests 179
# suites 0
# pass 179
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 82833.798214
```

## Unresolved / not run

None.

## Choices

- Placed the R1-A deferral regression test in `viewer/test/app-lead-receipt-limits.test.js` rather than creating a new test file.

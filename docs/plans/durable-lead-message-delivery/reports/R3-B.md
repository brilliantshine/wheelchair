# R3-B — Same-lead Send now reordering, front-insert barrier, and legacy mid-turn guard

## Changes

- [viewer/app/sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w31/viewer/app/sessions.js):
  - Added shared helper `isUnresolvedPinnedEntry(entry)` matching unresolved queued entries pinned under `'enrolled'` or `'legacy'` protocol (`leadInput.hasUnresolvedEntryReceipt(entry)` and `protocol === 'enrolled' || protocol === 'legacy'`).
  - In `enqueue(hub, thread, name, text, source, first, ...)`: when `first` is true, kept inserts behind any in-flight `isUnresolvedPinnedEntry` barrier (`minIndex = lastPinnedIdx + 1`), preserving `restartContext` precedence after the barrier and pre-existing Pi/unpinned behavior.
  - In `deliver(hub, thread, target, { midTurn })`: added an early guard returning `false` when `enrollable && next._lead_input?.protocol === 'legacy' && midTurn` (rejecting `midTurn` altogether on existing pinned legacy entries), and when `enrollment.mode === 'legacy'` with `midTurn`, rechecked `canDeliver(hub, thread, target, false)` and normalized `midTurn = false` on idle older machines (keeping busy older machines deferred).
  - In `sendNow(hub, thread, at)`: refused with `409` (`an unresolved message already owns the next dispatch`) before setting priority, reordering `lead.queue`, or calling `deliver()` whenever any other queued entry (`idx !== index`) satisfies `isUnresolvedPinnedEntry(entry)`, including stale later queue positions; and returned `false` with no write when targeting an already-reserved legacy head (`isUnresolvedPinnedEntry(lead.queue[index]) && lead.queue[index]._lead_input?.protocol === 'legacy'`), keeping its original POST intent and leaving enrolled same-operation behavior unchanged.
- [viewer/test/app-durable-lead-delivery.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w31/viewer/test/app-durable-lead-delivery.test.js):
  - Added `R3-B: Send now refuses reordering when an earlier pinned legacy reservation is possibly accepted and blocks legacy mid-turn POST while busy` before `'two waiting reports'`, reusing `createIsolatedHarness`, including assertions that an ordinary/front insert (`enqueue(..., first = true)`) stays behind the unresolved pinned legacy reservation and that targeting the already-reserved legacy head while idle after lost ack returns `false` with no write and preserves `intent: 'ordinary'`.
  - Added `R3-B: fresh Send now on known-idle legacy machine normalizes to ordinary payload without mid_turn` verifying that an initial Send now on an idle older machine sends no `mid_turn` field.

## Choices

- Used `isUnresolvedPinnedEntry(entry)` (checking `leadInput.hasUnresolvedEntryReceipt(entry)` and `_lead_input.protocol` of `'enrolled'` or `'legacy'`) rather than `hasUnresolvedSessionReceipt` so active accepted turns (`lead.active_submit_id`) do not block mid-turn Send now on enrolled Claude/Codex/Antigravity leads, and Pi / pre-existing non-enrolled queued entries retain their existing behavior.
- Left `viewer/pages/thread.js` projection/eligibility unchanged because `pages/thread.js` already surfaces `409` errors from `POST /threads/:id/send-now` and keeps `.send-now` available for older-machine deferred Send now (verified by `app-send-now.spec.js`).

## Validation

### `node --test viewer/test/app-durable-lead-delivery.test.js`

```text
durable exit 0
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 23 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 291.52924
  type: 'test'
  ...
1..23
# tests 23
# suites 0
# pass 23
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3933.319731
```

### `node --test viewer/test/app-restart-queue.test.js`

```text
restart-queue exit 0
# Subtest: (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
ok 14 - (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
  ---
  duration_ms: 44.856595
  type: 'test'
  ...
1..14
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4151.212105
```

### `node --test viewer/test/app-switch.test.js viewer/test/app-compaction.test.js`

```text
switch-compact exit 0
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 42 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 340.344021
  type: 'test'
  ...
1..42
# tests 42
# suites 0
# pass 42
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 8026.28884
```

### `node --test viewer/test/app-live-restart.test.js`

```text
live-restart exit 0
1..26
# tests 26
# suites 0
# pass 26
# fail 0
```

### `npm --prefix viewer run test:browser -- test/app-send-now.spec.js`

```text
browser exit 0

> agent-graph-viewer@1.0.0 test:browser
> playwright test --reporter=list test/app-send-now.spec.js


Running 7 tests using 1 worker

  ✓  1 [chromium] › test/app-send-now.spec.js:36:1 › a rejected machine submission leaves exactly one queued bubble (2.3s)
  ✓  2 [chromium] › test/app-send-now.spec.js:46:1 › a chat poll ahead of the send response does not leave a duplicate (4.0s)
  ✓  3 [chromium] › test/app-send-now.spec.js:59:1 › a later identical send remains visible while only the earlier send is in the transcript (3.0s)
  ✓  4 [chromium] › test/app-send-now.spec.js:73:1 › a regular composer send already shown by a poll does not get a queued duplicate (4.2s)
  ✓  5 [chromium] › test/app-send-now.spec.js:91:1 › an old queued message remains pending and can be sent now (1.9s)
  ✓  6 [chromium] › test/app-send-now.spec.js:100:1 › a busy lead on an older machine keeps Send now queued without a legacy submit (1.6s)
  ✓  7 [chromium] › test/app-send-now.spec.js:109:1 › Enter sends, Shift+Enter starts a new line, and the switch turns Enter-to-send off (3.1s)

  7 passed (22.2s)
```

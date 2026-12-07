# R3-B — Same-lead Send now reordering and legacy mid-turn guard

## Changes

- [viewer/app/sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w31/viewer/app/sessions.js):
  - In `sendNow(hub, thread, at)` (lines 1467–1474): before setting `send_now_priority`, `send_now_at`, `_send_now_boundary`, reordering `lead.queue`, or calling `deliver()`, refuse with `409` (`an unresolved message already owns the next dispatch`) when any earlier queued entry (`idx < index`) has an unresolved receipt (`leadInput.hasUnresolvedEntryReceipt(entry)`) pinned under either `'enrolled'` or `'legacy'` protocol.
  - In `deliver(hub, thread, target, { midTurn })` (lines 1166–1168): added an early guard before `if (enrollable && next._lead_input?.protocol !== 'legacy')` returning `false` when `enrollable && next._lead_input?.protocol === 'legacy' && midTurn && !target.turn_ended`, preventing a legacy mid-turn POST while busy even when the queue head is already pinned.
- [viewer/test/app-durable-lead-delivery.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w31/viewer/test/app-durable-lead-delivery.test.js):
  - Added `R3-B: Send now refuses reordering when an earlier pinned legacy reservation is possibly accepted and blocks legacy mid-turn POST while busy` before `'two waiting reports'`, reusing `createIsolatedHarness`.

## Choices

- Checked `(lead.queue || []).some((entry, idx) => idx < index && leadInput.hasUnresolvedEntryReceipt(entry) && (entry._lead_input?.protocol === 'enrolled' || entry._lead_input?.protocol === 'legacy'))` in `viewer/app/sessions.js:sendNow` instead of `hasUnresolvedSessionReceipt` so active accepted turns (`lead.active_submit_id`) do not block mid-turn Send now on enrolled Claude/Codex/Antigravity leads, and Pi / pre-existing non-enrolled queued entries (no `_lead_input.protocol`) retain their existing behavior.
- Left `viewer/pages/thread.js` projection/eligibility unchanged because `pages/thread.js` already surfaces `409` errors from `POST /threads/:id/send-now` and keeps `.send-now` available for older-machine deferred Send now (verified by `app-send-now.spec.js`).

## Validation

### `node --test viewer/test/app-durable-lead-delivery.test.js`

```text
exit 0
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 22 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 191.723678
  type: 'test'
  ...
1..22
# tests 22
# suites 0
# pass 22
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3471.239985
```

### `node --test viewer/test/app-restart-queue.test.js`

```text
restart-queue exit 0
# Subtest: (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
ok 14 - (3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists
  ---
  duration_ms: 65.820895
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
# duration_ms 3981.766617
```

### `node --test viewer/test/app-live-restart.test.js`

```text
live-restart exit 0
ok 25 - R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
  ---
  duration_ms: 1356.259759
  type: 'test'
  ...
# Subtest: R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
ok 26 - R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
  ---
  duration_ms: 1038.744092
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
# duration_ms 17855.699841
```

### `node --test viewer/test/app-switch.test.js viewer/test/app-compaction.test.js`

```text
switch-compact exit 0
1..42
# tests 42
# suites 0
# pass 42
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7806.640222
```

### `npm --prefix viewer run test:browser -- test/app-send-now.spec.js`

```text
browser exit 0

> agent-graph-viewer@1.0.0 test:browser
> playwright test --reporter=list test/app-send-now.spec.js


Running 7 tests using 1 worker

  ✓  1 [chromium] › test/app-send-now.spec.js:36:1 › a rejected machine submission leaves exactly one queued bubble (2.1s)
  ✓  2 [chromium] › test/app-send-now.spec.js:46:1 › a chat poll ahead of the send response does not leave a duplicate (3.9s)
  ✓  3 [chromium] › test/app-send-now.spec.js:59:1 › a later identical send remains visible while only the earlier send is in the transcript (3.2s)
  ✓  4 [chromium] › test/app-send-now.spec.js:73:1 › a regular composer send already shown by a poll does not get a queued duplicate (4.0s)
  ✓  5 [chromium] › test/app-send-now.spec.js:91:1 › an old queued message remains pending and can be sent now (1.3s)
  ✓  6 [chromium] › test/app-send-now.spec.js:100:1 › a busy lead on an older machine keeps Send now queued without a legacy submit (1.2s)
  ✓  7 [chromium] › test/app-send-now.spec.js:109:1 › Enter sends, Shift+Enter starts a new line, and the switch turns Enter-to-send off (3.6s)

  7 passed (21.9s)
```

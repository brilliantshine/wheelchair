# R2-B — Reconcile pinned legacy and enrolled inputs before switch recovery

## Changes

- [viewer/app/lead-recovery.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w27/viewer/app/lead-recovery.js):
  - Imported `leadInput` (`./lead-input.js`).
  - Updated `reconcileQueuedSubmits` to delegate legacy and pinned-legacy (`_lead_input.protocol === 'legacy'`) entries to `reconcileLegacySubmit` with `allowUnknownClear: entry._lead_input?.protocol !== 'legacy'`, so pinned legacy entries are queried against `/v1/sessions/<target.name>/submit/<submit_id>`, settled once into `thread.sent` with the exact old recipient on `running`/`done`/`aborted`, preserve `active_submit_id` on `running`, and hold switch/continuation on `unknown` or `pending` without clearing `submit_id`.
  - Updated `reconcileQueuedSubmits` so unresolved enrolled entries (`_lead_input.protocol === 'enrolled'` with `leadInput.hasUnresolvedEntryReceipt(entry)`) hold switch dispatch without querying legacy `/submit` or rewriting the switch protocol.
  - Updated `tick` active-turn guard to check `leadInput.hasUnsettledCompletionHold(thread, target)` alongside `target.active_submit_id` and `target.turn_ended === false`.
- [viewer/test/app-durable-lead-delivery.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w27/viewer/test/app-durable-lead-delivery.test.js):
  - Added regression test `R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input`, verifying original lookup count, `unknown` hold without fallback, `running` active ownership, `enrolled` pending hold, `done` single sent-row settlement with exact old recipient, and `lookup -> switch -> continuation` order.

## Validation

```
node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-live-restart.test.js
```

Output:
```
exit 0
ok 36 - early limit-hit hook before adoption records limit/turn evidence without requesting switch, while post-adoption limit-hit can switch
  ---
  duration_ms: 308.211216
  type: 'test'
  ...
# Subtest: R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
ok 37 - R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed
  ---
  duration_ms: 609.812998
  type: 'test'
  ...
# Subtest: R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
ok 38 - R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance
  ---
  duration_ms: 469.61991
  type: 'test'
  ...
# Subtest: R3: removal marker published during delayed eligibility read does not retire and resumes same identity
ok 39 - R3: removal marker published during delayed eligibility read does not retire and resumes same identity
  ---
  duration_ms: 281.2494
  type: 'test'
  ...
# Subtest: R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
ok 40 - R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity
  ---
  duration_ms: 257.629511
  type: 'test'
  ...
# Subtest: R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
ok 41 - R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current
  ---
  duration_ms: 31.430492
  type: 'test'
  ...
# Subtest: R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
ok 42 - R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order
  ---
  duration_ms: 273.6598
  type: 'test'
  ...
# Subtest: R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
ok 43 - R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original
  ---
  duration_ms: 48.96008
  type: 'test'
  ...
# Subtest: R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
ok 44 - R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle
  ---
  duration_ms: 443.997539
  type: 'test'
  ...
# Subtest: R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
ok 45 - R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers
  ---
  duration_ms: 942.294659
  type: 'test'
  ...
# Subtest: R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
ok 46 - R14: provider-scoped permission checks preserve adoption on unrelated setting flip, retire on selected setting change, and hold for read-only recovery
  ---
  duration_ms: 885.77719
  type: 'test'
  ...
# Subtest: R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
ok 47 - R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals
  ---
  duration_ms: 717.356161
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
# duration_ms 14024.88104
```

## Choices

none

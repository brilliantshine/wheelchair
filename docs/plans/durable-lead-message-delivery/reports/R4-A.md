# R4-A Report — Legacy `possible_dispatch` persistence, hold on ambiguous/404, and provable `no_effect` retry

## Changes by file

- [viewer/app/sessions.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w34/viewer/app/sessions.js):
  - Added `isLegacyAmbiguousHead` and `isDefiniteLegacyPreEffectError` helpers.
  - Updated `canDeliver` and `deliver` to hold (return `false` without dispatching) when the head entry has a `legacy`-pinned `_lead_input` in `possible_dispatch` (or unstated pre-fix legacy pin) and is not a `managed_ambiguous` managed-turn retry.
  - Persisted `state: 'possible_dispatch'` and `dispatched_at` on `next._lead_input` (`protocol: 'legacy'`) via `await hub.save(thread)` before sending the legacy `POST`.
  - Distinguished definite pre-effect refusals (`ECONNREFUSED`, `400`, `404`, `422`, and `409` for `session is compacting`, `session is enrolled in lead-input`, `thread is archiving`, `tmux buffer failed`, `finalized unsent`) by setting `state: 'no_effect'` (when `submit_id` is retained and not previously ambiguous) or clearing the unsubmitted reservation, while keeping bare 5xx, generic transport errors, and ambiguous `409` (`tmux submit failed`, `session is not ready`) in `possible_dispatch`.
  - Updated `reconcileLeadThread` (`reconcileLegacyEntry`) so legacy fallback entries without `managed_ambiguous: true` still reconcile through `leadRecovery.reconcileLegacySubmit`.
- [viewer/test/app-durable-lead-delivery.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w34/viewer/test/app-durable-lead-delivery.test.js):
  - Updated the R3-C pinned legacy retry fixture to mark provably retryable entries with `state: 'no_effect'` (and removed `ambiguous: true` from the backfill fixture).
  - Added `R4-A: lost legacy reply + Hub restart + machine upgrade + GET 404 holds with zero duplicate POSTs, then settles once on positive lookup`.
  - Added `R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch`.
  - Added `R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter`.
- [viewer/test/app-hub.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w34/viewer/test/app-hub.test.js):
  - Updated `submit IDs survive a failed delivery and differ for the next message` to simulate a provable pre-effect `409` (`tmux buffer failed`) on the legacy fallback route instead of bare `503`.

## Validation

1. `node --test viewer/test/app-durable-lead-delivery.test.js`:
```
exit 0
  ---
  duration_ms: 54.316463
  type: 'test'
  ...
# Subtest: R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
ok 30 - R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
  ---
  duration_ms: 46.794032
  type: 'test'
  ...
# Subtest: R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
ok 31 - R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
  ---
  duration_ms: 92.975751
  type: 'test'
  ...
1..31
# tests 31
# suites 0
# pass 31
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1976.053823
```

2. `node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-compaction.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-lead-receipt-limits.test.js`:
```
exit 0
...
1..55
# tests 55
# suites 0
# pass 55
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1761.802382
```

3. `node --test viewer/test/app-hub.test.js`:
```
exit 0
...
1..160
# tests 160
# suites 0
# pass 160
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 80525.584935
```

4. `node --test viewer/test/app-switch.test.js viewer/test/app-live-restart.test.js`:
```
exit 0
...
1..59
# tests 59
# suites 0
# pass 59
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6496.852191
```

5. `node --test viewer/test/app-openrouter-hub.test.js viewer/test/app-restart-queue.test.js viewer/test/app-restart-routing.test.js viewer/test/app-lead-messages.test.js viewer/test/app-private-secret-integration.test.js`:
```
exit 0
...
1..46
# tests 46
# suites 0
# pass 46
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6612.009618
```

6. `node --test --test-name-pattern="unknown after legacy machine restart" /tmp/wc-1000/db96ee61d10a/wc-scratch-etC1UP/legacy-verifier.cjs`:
```
exit 0
TAP version 13
# {"legacyPosts":["e499ab90-cbd2-4520-a9be-04a0645ffe09"],"terminalWrites":1,"queued":1,"sent":0}
# Subtest: verifier diagnostic: unknown after legacy machine restart never replays the pinned prompt
ok 1 - verifier diagnostic: unknown after legacy machine restart never replays the pinned prompt
  ---
  duration_ms: 86.338944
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
# duration_ms 174.573196
```

## Unchecked / Could not do

None.

## Choices

- `viewer/app/sessions.js` (`isDefiniteLegacyPreEffectError`): classified `409` with `'tmux submit failed'` and `'session is not ready'` as ambiguous rather than `no_effect`, because `machine/service.js` can throw both after `paste-buffer` (during `pasteSettleMs` or `enter()`), whereas `ECONNREFUSED`, `400`, `404`, `422`, and `409` for `session is compacting` / `session is enrolled in lead-input` / `thread is archiving` / `tmux buffer failed` / `finalized unsent` occur strictly before any terminal write.
- `viewer/app/sessions.js` (`isLegacyAmbiguousHead`): treated pre-fix `protocol: 'legacy'` pins lacking `state` (other than `no_effect` / `unsent`) as `possible_dispatch` rather than retryable, so a Hub upgraded after a pre-fix lost reply also holds safely.
- `viewer/test/app-hub.test.js` (`submit IDs survive a failed delivery and differ for the next message`): switched the legacy fallback failure fixture from `503` (`submitOk = false`) to `409 'tmux buffer failed'` so it tests retryability under a provable pre-effect refusal rather than a bare 5xx.

# R6-B Report — Expose `no_completion_due` on accepted ended receipt lookup

## Summary of Changes

- [`machine/lib/lead-input.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w43/machine/lib/lead-input.js): Updated `formatReceipt(session, id, rec, defaultAcct)` so `no_completion_due: true` is additively included on the formatted receipt response only when `rec?.disposition === 'accepted'`, `rec.turn_state === 'ended'`, `rec.no_completion_due === true`, and `!rec.completion`, preserving any existing `completion` field.
- [`machine/test/lead-input.test.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w43/machine/test/lead-input.test.js): Added a unit/route test for `GET /v1/lead-input/:name/receipts/:id` verifying `no_completion_due: true` is exposed only for accepted, ended stop evidence without `completion`, and omitted for active, falsy, completion-bearing, pending, and absent receipts.
- [`viewer/test/app-durable-lead-delivery.test.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w43/viewer/test/app-durable-lead-delivery.test.js): Added a real `Hub` + `MachineService` restart fixture (`R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive`) verifying one original `paste-buffer`/`Enter`/`sent` identity, zero archive cleanup before confirmed stop (`409`), durable `no_completion_due: true` across both service restarts, hold retirement via `reconcileCompletionHold`, and exactly one `Archive` action (`200`, `archiveCalls === 1`).

No changes were needed in `viewer/app/lead-input.js` (`reconcileCompletionHold` already checks `lookup?.no_completion_due === true`).

## Validation

### 1. Finder reproduction (`confirmed-enrolled-stop.cjs`)

```bash
node /tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/confirmed-enrolled-stop.cjs > "$SCRATCH/repro.log" 2>&1; echo "exit $?"; tail -n 20 "$SCRATCH/repro.log"
```

```
exit 0
machine: screen startup cleanup failed: wcscreen-80347e6c6a50.slice
{"restartedServices":true,"originalPaneRunning":false,"machineNoCompletionDue":true,"wireTurnState":"ended","wireNoCompletionDue":true,"hubHoldAfterReconciliation":false,"archiveStatus":200,"cleanupCalls":1}
```

### 2. Machine and Viewer Lead Delivery Suites

```bash
node --test machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js viewer/test/app-durable-lead-delivery.test.js > "$SCRATCH/r6b-suites.log" 2>&1; echo "exit $?"; tail -n 40 "$SCRATCH/r6b-suites.log"
```

```
exit 0
...
# Subtest: R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive
ok 53 - R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive
  ---
  duration_ms: 2252.733561
  type: 'test'
  ...
1..53
# tests 53
# suites 0
# pass 53
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6162.88399
```

## Anything Not Done

None.

## Choices

- `machine/lib/lead-input.js` (`formatReceipt`): Guarded `formatted.no_completion_due = true` with `rec?.disposition === 'accepted' && rec.turn_state === 'ended' && rec.no_completion_due === true && !rec.completion` so it is strictly additive on stop evidence without completion and never masks or conflicts with an existing `completion`.
- `viewer/app/lead-input.js` (`reconcileCompletionHold`): Kept the existing Hub reconciliation path untouched because it already clears `active_completion_hold` when `lookup?.no_completion_due === true`.

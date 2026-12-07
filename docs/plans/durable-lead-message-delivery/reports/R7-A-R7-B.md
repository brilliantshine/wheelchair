# R7-A and R7-B Report — Original pane lookup and stop settlement

## Changes by file

- `machine/lib/lead-input.js`:
  - `isPaneDefinitivelyGone(service, session)`: removed the `session.status === 'stopped' || session.end_reason` short-circuit so exact pane loss is determined solely by `service.liveTmux()` returning a non-null set that excludes `session.name`. Live (`live.has(session.name)`) and unknown (`live === null`) panes no longer report definitively gone, preserving accepted receipts and unsubmitted buffered drafts during `finalizeLeadInputReceipt` and `reconcileReceiptLocked`.
  - `reconcileReceiptLocked(service, session, rec, adapter, defaultAcct)`: removed the stop-only `isPaneDefinitivelyGone` transition that marked an `accepted` receipt `ended` without `no_completion_due` ahead of `reconcileLostLeadPanes()`. Confirmed pane-loss settlement stays owned by `reconcileLostLeadPanes()` / `finalizeConfirmedStop()` / `stop()`, which run `turnPoller`, `prepareOfflineHooksForSession`, `reconcileSessionOnStop`, `revisitPendingCandidates`, and `finalizeOnStop` under `withSessionLock` and `withHookLock`.
- `machine/test/lead-input.test.js`:
  - Added `R7-A` test verifying persisted `stopped` / `end_reason` labels retain `accepted` (`turn_state: 'active'`) and `buffered` drafts when `liveTmux()` reports the pane live or `null` (unknown), and only finalize `buffered` on confirmed pane loss while leaving `accepted` active until `reconcileLostLeadPanes()` sets `no_completion_due: true`.
  - Added `R7-B` test using actual `MachineService` HTTP routes and `Hub` restart to verify:
    1. A `GET /v1/lead-input/:name/receipts/:id` lookup after spontaneous pane loss and before `reconcileLostLeadPanes()` leaves `turn_state: 'active'`, and after `MachineService` + `Hub` restart `reconcileLostLeadPanes()` commits `no_completion_due: true`, `Hub` retires `active_completion_hold`, and `threads.archive` succeeds.
    2. A genuine spooled completion on disk during spontaneous pane loss is prepared by `reconcileLostLeadPanes()` (`completion_applied` / `completion` present, `no_completion_due` absent) rather than being masked by premature lookup transition.

## Validation

### Sub-lead scratch probes

```text
$ node /tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/receipt-stop-probe.cjs
receipt-stop-probe exit 0
{"scenario":"stopped-label-live-pane","isLive":true,"lookup":"active","finalizedDraft":"buffered","durableActiveTurn":"turn-original","durableAccepted":"active","durableDraft":"buffered","noCompletionDueAfterSweep":null}
{"scenario":"pane-loss-lookup-before-sweep","isLive":false,"lookup":"active","durableActiveTurn":null,"durableAccepted":"ended","durableDraft":"unsent","noCompletionDueAfterSweep":true}

$ node /tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/confirmed-enrolled-stop.cjs
confirmed-enrolled-stop exit 0
machine: screen startup cleanup failed: wcscreen-aa39ef772288.slice
{"restartedServices":true,"originalPaneRunning":false,"machineNoCompletionDue":true,"wireTurnState":"ended","wireNoCompletionDue":true,"hubHoldAfterReconciliation":false,"archiveStatus":200,"cleanupCalls":1}
```

Note on `/tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/pane-loss-hub-restart.cjs`:
When run directly against the fix, `beforeSweep` correctly kept `turn_state: "active"` without mutating the receipt (`{"beforeSweepTurnState":"active","beforeSweepMarker":null}`). Because that scratch script seeds `service.sessions[name]` in memory without calling `service.persistSessions()` before restarting `MachineService`, the restarted `MachineService` saw no `sessions.json` (`ENOENT`). The checked-in `R7-B` test in `machine/test/lead-input.test.js` calls `persistSessions()` when seeding the session (matching real service persistence) and exercises the exact same spontaneous pane-loss + pre-sweep lookup + `MachineService`/`Hub` restart + `threads.archive` flow end-to-end.

### Targeted receipt, bridge, and mixed-provider suites

```text
$ node --test machine/test/lead-input.test.js machine/test/lead-send-now-evidence.test.js machine/test/lead-delivery-integration.test.js machine/test/char-hook.test.js machine/test/kimi-turns.test.js machine/test/codex-lead-recovery.test.js machine/test/agy-submit-recovery.test.js machine/test/pi-turns.test.js
exit 0
1..106
# tests 106
# suites 0
# pass 106
# fail 0
```

```text
$ node --test viewer/test/app-durable-lead-delivery.test.js
exit 0
1..36
# tests 36
# suites 0
# pass 36
# fail 0
```

```text
$ node --test machine/test/service.test.js machine/test/lead-terminal.test.js
exit 0
1..191
# tests 191
# suites 0
# pass 191
# fail 0
```

## Anything not done

None.

## **Choices**

- `machine/lib/lead-input.js` (`reconcileReceiptLocked`): chose to let the existing confirmed pane-loss sweep (`reconcileLostLeadPanes` / `finalizeConfirmedStop` / `stop`) own terminal stop settlement of `accepted` receipts instead of duplicating `prepareOfflineHooksForSession` / `turnPoller` / `revisitPendingCandidates` / `finalizeOnStop` inside `reconcileReceiptLocked`, keeping `GET /v1/lead-input/:name/receipts/:id` free of stop-settlement side effects and ensuring genuine stopped evidence is always prepared first.
- `machine/service.js`: left unchanged because `reconcileLostLeadPanes()` already runs `turnPoller`, `prepareOfflineHooksForSession`, `reconcileSessionOnStop`, `revisitPendingCandidates`, and `finalizeConfirmedStop` / `finalizeOnStop` under `withSessionLock` and `withHookLock` for both `ready` and `stopped` sessions with unsettled lead input.

# Remediation 2 — Restart a live lead

Verified commit: 334a4e119ae88eead8f6b15b01765df1c7e093c8

GAP: Preserve replacement failure events — Adoption marks the replacement’s own failure card answered. An authenticated `turn-failed` callback created an open card while launch was pending. The card switched to answered during adoption without a later callback or user action. [Queue migration](viewer/app/threads.js:377) · [HTTP reproduction](/tmp/wc-1000/e73cc27f3213/wc-scratch-MqIbgm/early-callback.log)
GAP: Queue retention after ownership loss — Rare path: cancellation keeps the queue off the obsolete lead, but its delivery hold also exempts it from liveness polling after the attempt settles. With both machine sessions gone, the hub still reported the obsolete lead live and refused stopped-lead retry with `409 lead is still live`. [Cancellation](viewer/app/live-restart.js:805) · [Liveness polling](viewer/app/sessions.js:1323) · [Reproduction](/tmp/wc-1000/e73cc27f3213/wc-scratch-MqIbgm/hold-liveness.log)
GAP: Recheck ownership before first stop — Rare path: when a newer lead has superseded the original and already ended, maintenance treats the original as eligible and sends the previously undispatched stop. The probe recorded a stop of the original followed by a successful replacement launch. [Ownership check](viewer/app/live-restart.js:203) · [Reproduction](/tmp/wc-1000/e73cc27f3213/wc-scratch-MqIbgm/owner-ended.log)
GAP: Reconcile an unanswered exact stop — Rare path: after the original stop response was lost, a `401` on the retry settled the attempt as failed with `recovery: false`. The machine had already stopped the lead, and the retry’s authentication refusal provided no confirmation of the original stop. [Stop reconciliation](viewer/app/live-restart.js:940) · [HTTP reproduction](/tmp/wc-1000/e73cc27f3213/wc-scratch-MqIbgm/stop-auth.log)

## Tasks

| ID | Objective | Ownership | Validation |
|---|---|---|---|
| R7 | Preserve a replacement’s own newer callback failure on adoption | threads.js and restart queue tests | restart queue and handoff restart |
| R8 | Release the obsolete delivery hold while retaining its queue | live-restart.js, sessions.js and lifecycle tests | live restart, restart queue and hub |
| R9 | Recheck current ownership before first stop even if the superseding lead has ended | same ownership as R8 | live restart, restart queue and hub |
| R10 | Keep uncertain exact stops pending after an uninformative retry refusal | same ownership as R8 | live restart, restart queue and hub |

The last three findings exercise explicit stop, ownership, and queue-retention rules. The fixes preserve recovery and avoid treating uncertain machine outcomes as confirmed.

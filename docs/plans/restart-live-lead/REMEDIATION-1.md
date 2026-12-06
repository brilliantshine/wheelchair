# Remediation 1 — Restart a live lead

Verified commit: 9a6616cd6e2954d399c2ae40e4c1bbedcfd8b9ea

GAP: Ordinary turn-event compatibility — Four prescribed hub tests fail because stale events now discard context updates, failure notices, and limit state. All four pass on the comparison commit. [Event handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/app/sessions.js:959) · [Targeted rerun](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/viewer-stale-rerun.log)  
GAP: Exact replacement cleanup — After a permission change blocks adoption, a retirement request returning `401` settles the attempt and enables stopped-lead retry while the exact replacement is still running. [Retirement handler](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/app/live-restart.js:400) · [Probe](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/probes-final-confirmed.log:2)  
GAP: Cancellation during launch — Maintenance sent zero retirement requests when a permanent project disconnect was recorded while the replacement start was in flight. The in-flight guard deferred reconciliation until the start replied. [Reconciliation guard](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/app/live-restart.js:1271) · [Probe](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/probes-final-confirmed.log:27)  
GAP: Compatibility before stop — Rare path: a project-removal pause left the stop undispatched. After a machine version change, maintenance sent that first stop without rechecking compatibility, and the original lead stopped. [Stop dispatch](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/app/live-restart.js:765) · [Probe](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/probes-final-confirmed.log:50)  
GAP: Queue retention on cancellation — Rare path: when a newer lead was already current, cancellation before stop submitted the held message to the still-live outgoing lead. [Cancellation handler](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/app/live-restart.js:751) · [Probe](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/probes-final-confirmed.log:73)  
GAP: Agents failure through refresh — Reloading Agents cleared the error and recovery link even though the real Agents API still reported the failed attempt. [Failure rendering](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier/viewer/pages/agents.js:425) · [Browser reproduction](/tmp/wc-1000/823bd0b233ea/wc-scratch-drEStz/reload.log:3)

## Tasks

| ID | Objective | Ownership | Validation |
|---|---|---|---|
| R1 | Restore ordinary stale-event effects and isolate restart context handling | sessions.js and restart queue tests | app-hub, app-switch and restart queue |
| R2 | Require exact retirement confirmation | live-restart.js and lifecycle tests | live restart, project removal and handoff restart |
| R3 | Retire a dispatched replacement during an unanswered launch when eligibility is permanently lost | same lane as R2 | live restart, project removal and handoff restart |
| R4 | Recheck compatibility before first stop dispatch after a pause | same lane as R2 | live restart, project removal and handoff restart |
| R5 | Preserve held user work when cancellation loses original ownership | same lane as R2 | live restart, project removal and handoff restart |
| R6 | Restore this tab's pending or failed attempt after reloading Agents | agents.js and Agents browser tests | Chromium and Firefox live restart tests |

R4 and R5 are required by the approved exact first-stop and ownership rules. These are separate from the accepted risks covering changes after the final version check or after recorded stop dispatch.

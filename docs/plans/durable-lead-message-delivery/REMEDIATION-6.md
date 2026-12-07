# Remediation 6 — Enrolled stop confirmation and durable terminal receipt

Candidate `d2d19fd1a90c5eab2ef82eb868c055372c49ec7f`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. Gemini passed. GPT passed the prior legacy fixes and found the two enrolled stop issues below. Both are must-fix paths with original effects or Archive consequences.

## Verifier findings

GAP: Spec §3, confirmed stop for enrolled leads — A failed `kill-session` marked the accepted receipt ended with `no_completion_due:true` and cleared ownership while the exact original pane still reported `running:true`. [Stop path](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-11/machine/service.js:2810) · [Reproduction, exit 1](/tmp/wc-1000/3d26b867a8b2/wc-scratch-R1GyzW/failed-enrolled-stop.log:1)
GAP: Spec §3, retained completion settlement — After a confirmed physical stop and both service restarts, the machine’s saved receipt had `no_completion_due:true`, but the receipt response omitted that field. The Hub retained the completion hold with an empty queue. Archive returned 409 with zero cleanup calls. [Receipt response](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-11/machine/lib/lead-input.js:65) · [Hub reconciliation](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-11/viewer/app/lead-input.js:954) · [Reproduction, exit 1](/tmp/wc-1000/3d26b867a8b2/wc-scratch-R1GyzW/confirmed-enrolled-stop.log:2)

## Tasks

| Task | Finding | Acceptance |
|---|---|---|
| R6-A | Enrolled stop finalizes a still-running pane after a failed `kill-session` | Under existing machine stop admission, require positive exact tmux absence before applying stopped evidence and retiring a receipt or draft. Keep it pending on true or unknown, zero destructive cleanup while held. |
| R6-B | An accepted enrolled receipt omits its durable terminal stop marker from lookup | Return the existing stored no-completion-due marker on the scoped receipt route, and independently verify the recovered Hub hold clears for a confirmed stop after both service restarts. |

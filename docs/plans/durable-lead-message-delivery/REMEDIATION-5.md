# Remediation 5 — Positive legacy stop and no-effect evidence

Candidate `16f36d85441123dfd99f62c1b057c705991d1036`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. Gemini passed. GPT passed the earlier remediation checks and found three distinct issues in legacy stop and no-effect handling. The duplicate-terminal-effect case is must-fix because it violates the supported provider delivery guarantee.

## Verifier findings

GAP: Spec §3, confirmed stop and Archive admission — A failed `kill-session` still produces a successful stop reply. The Hub drops the accepted legacy completion hold while the machine reports `running: true`. Archive then sends one cleanup POST. [Machine stop](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-9/machine/service.js:2810) · [Reproduction, exit 1](/tmp/wc-1000/0d11e1de31f7/wc-scratch-vRV3n8/failed-legacy-stop.log:1)
GAP: Spec §§1 and 3, legacy retry — Rare path: an older Antigravity machine can paste and press Enter, then return `409 tmux buffer failed` when its internal retry cannot load a buffer. The Hub treats that reply as proof of no effect. The real comparison MachineService and candidate Hub produced two POSTs, two pastes, and two Enters with the same submit ID and one sent row. [Hub error classification](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-9/viewer/app/sessions.js:850) · [Reproduction, exit 1](/tmp/wc-1000/0d11e1de31f7/wc-scratch-vRV3n8/legacy-late-buffer-failure.log:1)
GAP: Spec §3, replacement ordering — When the original legacy machine refuses the first buffer load before any paste or Enter and later confirms stop, reconciliation still treats the saved `no_effect` reservation as unresolved. The message remains pinned to the stopped pane, the ready replacement receives zero submits, and Archive stays blocked. [Receipt predicate](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-9/viewer/app/lead-input.js:66) · [Reproduction, exit 1](/tmp/wc-1000/0d11e1de31f7/wc-scratch-vRV3n8/legacy-no-effect-replacement.log:1)

## Tasks

| Task | Finding | Acceptance |
|---|---|---|
| R5-A | Successful stop response while the original pane is still running releases Archive | Check exact original live state before retiring the accepted legacy hold. Preserve the hold on failed or uncertain shutdown and prove zero Archive cleanup calls. |
| R5-B | An older Antigravity submit can paste and press Enter before returning a buffer failure | Remove the old buffer error from definitive refusal evidence. Run real old Antigravity diagnostic to prove one POST, paste and Enter. Exercise retry only after an original known pre-input rejection. |
| R5-C | A definitely unsent legacy reservation blocks its confirmed stopped replacement | Clear the private sent-attempt pin only for proven no effect at the confirmed stop boundary, and migrate the original unsent entry through existing replacement ordering with no sent history against the predecessor. |
| R5-D | Offline Claude hook fixture expects the old smaller `StopFailure` event | Assert the original transcript path and payload that offline replay requires. |
| R5-E | Kimi fatal-stop Archive fixture consumes the pending POST reply during the status probe | Answer status separately and retain both pending and successful Archive assertions. |

The full-suite preflight reproduced R5-D and R5-E on the candidate. Both existing tests pass on the comparison commit, and both pass with the fixture corrections. The focused command passed all 14 cases on both the corrected candidate and comparison.

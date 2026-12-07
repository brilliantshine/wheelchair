# Remediation 7 — Original pane lookup and mixed-version permission acknowledgment

Candidate `00880d8e3dacdce78d596f5d3c707b84628c1f8e`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. Gemini passed. GPT confirmed the established explicit-stop fixes and found separate receipt reconciliation and mixed-version permission paths below.

## Verifier findings

GAP: Spec §3, original-pane stop evidence — A persisted `stopped` label lets receipt lookup mark an accepted turn `ended` and clear its ownership while tmux still reports the original pane running. Finalize also marks its buffered draft `unsent`. The probe confirmed both changes in `sessions.json`. [Machine receipt handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-13/machine/lib/lead-input.js:185) · [Probe, exit 1](/tmp/wc-1000/54ae60c16eb5/wc-scratch-VPJvOF/receipt-stop-probe.log:1)
GAP: Spec §3, retained completion after spontaneous pane loss — If receipt lookup reaches the machine before the pane-loss sweep, it saves `ended` without `no_completion_due`. The sweep leaves that record as-is. After restarting Hub and MachineService, the completion hold remained and Archive returned 409 with zero cleanup calls. [Receipt transition](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-13/machine/lib/lead-input.js:283) · [Two-service probe, exit 1](/tmp/wc-1000/54ae60c16eb5/wc-scratch-VPJvOF/pane-loss-hub-restart.log:1)
GAP: Spec §§1–2, mixed-version legacy permission enrollment — The comparison Hub durably closed a permission hold and its Needs card. After Hub upgrade, replay of the exact clear returned `duplicate:true, applied:false`. The receipt-capable machine retained the clear and enrollment returned 409 `legacy prompt clear not acknowledged`. [Hub replay handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-13/viewer/app/sessions.js:1705) · [Upgrade probe, exit 1](/tmp/wc-1000/54ae60c16eb5/wc-scratch-VPJvOF/legacy-clear-hub-upgrade.log:6)

## Tasks

| Task | Finding | Acceptance |
|---|---|---|
| R7-A | Receipt lookup/finalization treats a stored stopped label as physical absence | Exact positive tmux absence is required across receipt reconciliation and finalize routes. Running or unknown retains original accepted turn and buffered draft. |
| R7-B | Receipt lookup ahead of the pane-loss sweep drops due-completion state | Let exact stop reconciliation own terminal stop settlement, preserving pending genuine source and emitting the proper stored outcome across restarts. |
| R7-C | A clear applied by an old Hub cannot complete enrollment after upgrade | Replay the exact persisted delivery with positive proof the original legacy clear already applied, without clearing or acknowledging an unrelated current hold. |

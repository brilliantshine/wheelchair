# Remediation 8 — Active legacy permission across Hub upgrade

Candidate `338a6ba7d75150a92ea5f01425d1db76fef61490`. Comparison `43ff7dd6a0daf6193ac13072a083ce24caee880d`. The GPT verifier passed the prior three findings and reported the separate old-open/new-clear ordering. Gemini was unavailable and the duplicate GPT fallback was stopped as required.

## Verifier finding

GAP: Spec §2, mixed-version permission settlement — A permission prompt first observed by the receipt-capable machine and opened on the older Hub gets stuck if the user dismisses it after the Hub upgrade. The upgraded Hub stages the exact clear while waiting for an open the older Hub already acknowledged. After both services restarted, the machine had `prompt_open: false`, the Hub still held the permission and its unanswered Needs card, and enrollment returned `409 legacy prompt clear not acknowledged`. The older-Hub control closed the card under the same sequence. [Clear handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-verifier-15/viewer/app/lead-input.js:1222) · [Reproducer](/tmp/wc-1000/6912560061d5/wc-scratch-xQuViB/legacy-open-across-hub-upgrade.cjs) · [Failure log](/tmp/wc-1000/6912560061d5/wc-scratch-xQuViB/legacy_open_upgrade.log) · [Control log](/tmp/wc-1000/6912560061d5/wc-scratch-xQuViB/legacy_open_old_hub_control.log)

## Task

| Task | Finding | Acceptance |
|---|---|---|
| R8-A | Receipt-capable prompt opened through an older Hub pauses its dismissal on the new Hub | Settle the existing original legacy hold following exact original machine and durable old-Hub open evidence. Preserve a newer or unrelated permission, duplicate/early/restart behavior, and the approved exclusion for prompts first observed on an older machine. |


## Approved resolution

Collin chose **Use confirmed replacement** on question `e6820f09-82bc-4e1c-917a-567ffacd61de`. PLAN.md decision 28 supersedes the original task acceptance above. The older Hub's unscoped card also falls under the pre-upgrade migration exclusion when its originating prompt cannot be established. A delayed clear from a receipt-capable machine must preserve that hold until positive settlement or confirmed stop and replacement. Positively applied and superseded replays remain supported. Verify the replacement preserves queue order and delivers each entry once across restart.

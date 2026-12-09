# Verification attempt 5 findings

Claude Opus 5.5 and GPT-6.2 Sol independently failed
`8ea890f8993dce5a085b6c365f077db8aa5460f7` after both passed all required
commands. The combined Spec viewer gate passed 302 of 302 for each, including
the earlier transient setup case. Both REMEDIATION-3 fixes passed.

## Verifier gaps

GAP: S1 — A builder waiting for capacity can make its first machine start under a stale approval. I committed a substantive correction at `ready-for-review`, then committed the corrected plan as `approved` before posting the next approval card, as the lead protocol directs. When capacity returned, the old press launched the builder on the real isolated machine. The hub checks the latest card and current status without binding the press to the plan it approved. [Build guard](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-6461754a2edb-verifier-9/viewer/app/planning.js:137) · [Real-machine probe](/tmp/wc-1000/bf4d265d56bf/wc-scratch-AbPcsA/real-build-confirmed.log:4)  

GAP: S1 — After a correction reopens review, the old answered approval also blocks planning delegation. With `ready-for-review`, a free sub-lead slot, and no open approval, a request to investigate a review finding returned 409. [Planning admission](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-6461754a2edb-verifier-9/viewer/app/planning.js:125) · [Probe](/tmp/wc-1000/bf4d265d56bf/wc-scratch-AbPcsA/build-boundary-final.log:41)

GAP: S1 (a fresh build after Start building, under the existing build rules) — The new check on a waiting builder treats a failed remote plan-status read as "no longer approved". A builder the user approved, waiting for capacity, is then stopped for good, and nothing tells the lead. Before T12, a machine that couldn't be reached during a launch left an `unanswered_start`, which is retried. Now the reservation is stopped and its `pending_start` deleted, so nothing ever retries it. I'm reporting this as normal use: a network drop is normal use, and a remote machine that is offline or asleep when capacity resets is plausible during a long capacity wait. It could count as rare only because it needs the machine to be unreachable on the exact retry tick when capacity returns. — Evidence:

## Disposition

The stale approval survived two fixes. T8 made the committed plan status
authoritative at admission. T12 added a recheck and press identity at the
capacity retry. The real machine still started a builder after a substantive
correction moved the plan to review and its successor was recorded as approved
before a new card and press. This needs a plan revision binding for a press,
including a defined path for recovery of a builder that already started.

The two other findings are required for the build transition as well. An
answered approval for a superseded plan must stop holding planning when review
is reopened. An unreadable remote status must hold a never-sent builder
without launching it until the committed plan can be checked. A temporary read
failure must be distinguished from a confirmed incompatible state.

The sub-lead paused for the lead's decision under the two-attempt rule. The
full run is gated on independent verification.

# Verification attempt 6 findings

Both independent verifiers checked `372278d14d8e48b570e81c0423dee615a49ec7fd`.
All three REMEDIATION-5 probes passed, including real machine stale launch
and fresh launch, reopened review, and same-reservation remote retry.
The required four-file Spec gate passed 314 of 314 on both verifiers.
GPT also passed all 453 tests in the combined gate at concurrency 2.

GAP: S1 (the handoff from planning to building, lead guidance for a capped candidate) — The rules in `lead.md` contradict each other on where a delegated thread saves its approval receipt. The new paragraph at `protocol/app/lead.md:776-780` says that in a delegated thread, a capped candidate's approval card ID and revision are recorded in IDEA.md. But two older steps still say to save the card ID in PLAN.md after the card is posted: step 3 at `protocol/app/lead.md:792-794` and the capped Move-to-build step at `protocol/app/lead.md:764-766`. A lead that follows those steps in a delegated thread commits a PLAN.md change after `captureRevision` has fixed the card's revision (`viewer/app/cards.js:677-680`). The user's Start building press is then refused with "the plan changed after this approval card was posted" (`viewer/app/planning.js:184-185`, called from `viewer/app/threads.js:1065`), and nothing tells the lead. If the lead posts a fresh card and follows the same step, the refusal repeats. I'm reporting this as normal use, since a capped review in a delegated thread is an ordinary path. It might count as rare because a careful reader could let the delegated paragraph take precedence. — Evidence: the `lead.md` lines above. The test `any PLAN change after the press, even an audit line or a restore after a correction, invalidates it` shows that a Log-only PLAN.md change is refused.

GAP: S1 / S3 (recovery after a lead restart, lead guidance) — Rare path: the restart rules still only look in PLAN.md for the records this change moved to IDEA.md. They recognise an existing acceptance only by `Build accepted: approval <card id>` "in the Log" (`protocol/app/lead.md:1576-1578`). Receipt recovery also speaks only of "a receipt in PLAN.md" (`protocol/app/lead.md:1592`). In a delegated thread both records now go to IDEA.md (`protocol/app/lead.md:824-825`, `776-780`). Suppose a replacement lead starts after `Build accepted` was committed but before the sub-lead started (for example after the start failed). In a lighter mode it can then treat the build as not yet accepted. It would re-run the acceptance and replay pending changes that arrived after acceptance as if they came before it. This needs a restart in that narrow window, in a delegated thread using a lighter mode or a capped candidate. — Evidence: the `lead.md` lines above.

GAP: S1 — Planning delegation on a remote single-repo machine fails for a healthy Git project with no `origin`. The hub reads the committed plan through handoff status, which queries `origin` before returning the plan status. The isolated real machine failed that lookup and the hub returned 503 — `viewer/app/planning.js:133`, `machine/service.js:4564`. [Probe log](/tmp/wc-1000/6c34da439a4a/wc-scratch-ERuPYL/remote-probes.log:12)

GAP: repo law CONTRIBUTING.md:44 — The capped approval instructions name both IDEA.md and PLAN.md for the same receipt. Following the PLAN.md instruction invalidates the card immediately. The isolated real-machine probe got 409 after committing that receipt. Committing the receipt and acceptance audit in IDEA.md let the press start a builder — `protocol/app/lead.md:777`, `protocol/app/lead.md:792`, `protocol/app/lead.md:1591`, `viewer/app/planning.js:188`. [Probe log](/tmp/wc-1000/6c34da439a4a/wc-scratch-ERuPYL/capped-receipt.log:4)

## Remediation

- **Approval receipt and restart guidance.** The sub-lead fixed both references
  to the delegated capped approval receipt and the restart lookup in lead.md.
  The record stays in IDEA.md from posting through recovery. Recheck the
  70-test protocol gate and confirm the legacy guidance stays usable.
- **T15, remote single repo without an origin (Claude Standard).** Use the
  existing committed plan-files read for remote single repos as well as multi
  repos. Remove the provisional handoff status revision fields now that the
  approval path does not use them. Extend the isolated real-machine test to
  exercise a healthy repo with no origin. Confirm a committed plan is discovered,
  planning starts, and an approval can bind to the committed revision.

---
slug: lead-message-recovery
status: planning
created: 2026-12-11
---

# Recover a lead message a prompt ate

**Idea:** [IDEA.md](IDEA.md). The current delivery path and replay evidence are in [MAP.md](MAP.md).

## Open Questions

### Q1. What should ship when the app cannot prove what happened after Enter?

- **Context.** The Codex rate-limit picker can consume paste and Enter, but Wheelchair cannot tie an attempted Enter to that handler. A visible prompt and a later quiet screen can also precede delayed delivery. The official Codex screen fixture reproduces the current adapter mistaking the picker for the composer.
- **Prevent and recover safely.** Fix the picker detection, add a recovery card and retry only when the machine knows it withheld Enter and proves the original draft or a fresh send is safe. If Enter may have gone through, recheck for delivery and leave the receipt pending when it stays unclear. Keep the Claude and non-lead delivery fixes in scope.
- **Wait for delivery proof.** Keep post-Enter recovery as a requirement and hold this plan until a supported provider signal can reliably confirm that the exact attempt was discarded or deduplicate its replay.
- **Recommendation.** Prevent and recover safely.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Planning | Find a real provider signal that proves an attempted Enter was consumed by a prompt before the message reached the input queue. | Yes | No usable signal demonstrated on current transports. Q1 records the scope choice. |
| 2 | Planning | Define how a dismissal, its machine result, and the next queue attempt survive lost responses and Archive. | No | Drafted below. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough scope, as confirmed in IDEA.md. | The Claude mismatch, the stall across agents, and safe recovery are covered together. | user |
| 2 | Keep the existing succession safeguards and narrow the cross-lead receipt gate for ordinary delivery to non-lead agents. | Other agents should keep receiving messages while the lead's receipt settles. | defaulted |
| 3 | Dismissal authorizes one fresh check. A retry requires evidence that the original did not start and a safe input state. | A quiet pane can also belong to a message that already ran. | defaulted |

## Spec

### Confirmed fixes

- In the Claude receipt matcher, accept the existing normalized exact match and the observed four-space expansion of each expected tab. Preserve the digest-only fallback and use the existing boundary, identity, claimed-offset and ambiguity checks for both forms. Preserve the existing mid-turn Claude consumption checks. Include fixtures for the observed expansion, a near miss and competing candidates.
- Exempt ordinary non-lead delivery from the cross-lead receipt gate in `canDeliver`. Keep the foreign-receipt gate, all other delivery holds and all succession callers. Cover worker delivery while a lead receipt is pinned, and continued protection of a successor lead.

### Recovery draft

- Extend the idle backstop with a signal for the exact unresolved receipt on the live enrolled lead. A current signal can show a receipt-owned card. Generic prompt cards keep their existing behavior, and a stale sample, closed handoff or Archive admits no recovery. Dismissal of the receipt card permits one check of the same receipt and pane. Reconcile evidence of acceptance or queueing first.
- Journal the result at the machine under the receipt locks and key it to the dismissal. A lost response replays the exact decision, including a result that made no change. Hub reconciliation preserves the original reservation until the recovery result is consumed. In one durable hub update, consume the dismissal and record any authorized retry with its fixed attempt ID and the original queue position. Use exact admission checks again before input, including Archive and handoff, and keep the retry budget spent even if the retry gets stuck. Check existing mixed-version paths and keep old services out of the recovery protocol.
- A resend requires positive proof that the original input did not start or queue and cannot start later. A quiet pane and an unmatched transcript do not establish that. The open feasibility check covers whether current providers expose a rejection signal for a prompt that ate an attempted Enter, and what recovery can safely offer when they do not.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-11 — The user confirmed the thorough scope after review of the recent merges. The current base includes PRs #364, #366, #368 and #369. The incident replay confirmed a mismatch between tabs in the queued message and four-space replacements in the Claude transcript.
- 2026-12-11 — Initial recovery draft identified the provider proof gap after Enter. Verify practical feasibility before review.
- 2026-12-11 — Codex 0.172.0 source shows the model picker can consume both input events. The official screen fixture is misclassified as the composer by the current adapter. Current terminal snapshots and transcripts cannot identify which handler consumed the exact Enter. The feasibility check used checked-in fakes and the official source fixture, without a live provider replay.

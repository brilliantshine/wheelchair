---
slug: lead-message-recovery
status: planning
created: 2026-12-11
---

# Recover a lead message a prompt ate

**Idea:** [IDEA.md](IDEA.md). The current delivery path and replay evidence are in [MAP.md](MAP.md).

## Open Questions

None for the user at this stage.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Planning | Find a real provider signal that proves an attempted Enter was consumed by a prompt before the message reached the input queue. | No | Open. Quiet and a missing transcript match are insufficient. |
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

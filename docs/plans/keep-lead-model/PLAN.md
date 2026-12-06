---
slug: keep-lead-model
status: planning
created: 2026-12-05
---

# Keep GPT leads on their assigned model

**Idea:** `IDEA.md`

## Open Questions

### Overlap with 0c86c36989b9 (Switch lead accounts before usage runs out)

Both threads touch which model a lead uses when changing accounts. The other thread starts a successor before the limit. This plan covers the fallback when a lead hits the limit, including with no eligible account. Recommend keeping the current plan.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Codex 0.172.0 contains a native Luna fallback prompt. | Find the supported way to prevent automatic downgrades for a GPT lead. Verify how a limit is reported when that setting is in effect. | Yes | Open |
| W2 | Normal switchover passes the saved model, while the machine supplies the effort from its session record. | Verify explicit resume overrides against a rollout that records a different model. Check what model and effort are available after session recovery. | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Trace the cutoff and verify both switching and waiting. | user |
| 2 | Preserve the lead's assigned GPT model and reasoning setting through usage limits. | Collin confirmed the behavior in IDEA.md. | user |

## Spec

- On a GPT lead's usage limit, preserve the lead's assigned model and reasoning setting through the existing same-provider account switch. If there is no eligible account, wait for reset and continue the same conversation with that assignment.
- Identify and cover the Codex path that can switch models within the same session before the hub sees a limit.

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

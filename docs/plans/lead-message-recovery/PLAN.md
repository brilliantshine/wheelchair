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
| 1 | Planning | Find which transcript and composer observations can safely distinguish an unstarted receipt from late or incomplete evidence. | No | Open |
| 2 | Planning | Define how a dismissal, its machine result, and the next queue attempt survive lost responses and Archive. | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough scope, as confirmed in IDEA.md. | The Claude mismatch, the stall across agents, and safe recovery are covered together. | user |
| 2 | Keep the existing succession safeguards and narrow the cross-lead receipt gate for ordinary delivery to non-lead agents. | Other agents should keep receiving messages while the lead's receipt settles. | defaulted |
| 3 | Dismissal authorizes one fresh check. A retry requires evidence that the original did not start and a safe input state. | A quiet pane can also belong to a message that already ran. | defaulted |

## Spec

Draft in progress. Keep the current idle backstop, correct the demonstrated Claude tab expansion mismatch, and allow unrelated non-lead queues to proceed. Design a receipt-owned recovery card and durable dismissal outcome around the existing reservation and receipt locks.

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

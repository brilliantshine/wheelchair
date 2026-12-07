---
slug: codex-stop-hook-recovery
status: planning
created: 2026-12-06
---

# Fix missing Codex turn endings

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | 2026-12-06 | Verify how the installed Codex loads and trusts the structured Stop hook for managed launches and resumes. | Yes | Mapping |
| W2 | 2026-12-06 | Find what kept the scan at the starting offset and how the scanner handles the user record in the stalled turn. | Yes | Mapping |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in Thorough mode. | Cover both completion paths and their compatibility and recovery cases together. | user |
| 2 | Confirm the scope in IDEA.md. | Fix the hook and scanner together and settle each completed turn once. | user |
| 3 | Overlap with 270b86cb6061: Keep the hook migration and the reported scanner repair here. Durable lead message delivery was changing the shared rollout evidence and machine recovery path. Check the fix against those changes. (overlap card d76e4ae4-8684-4c2d-bd5f-01e5338ddafa) | This thread owns verifying the exact reported stall. | user |

## Spec

Keep the repeatable regression for the reported stalled scan in this PR. Reconcile the fix with the shared rollout evidence and machine recovery changes from Durable lead message delivery that are present on the base before push. Its T4 and T8 work on `wc/270b86cb6061` adds receipt evidence and completion ownership around the existing scanner.

Retain legacy notification intake for running sessions. Preserve Stop hook session and rollout identity and any verified turn identity through completion preparation. On a base with durable delivery, preserve receipt-owned drafts, same-turn Send now, and retained-turn recovery with an empty queue. A delayed or duplicate completion must settle only its originating turn, leave any successor active, and produce one report for each ordinary completed turn without bypassing receipt or usage holds.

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

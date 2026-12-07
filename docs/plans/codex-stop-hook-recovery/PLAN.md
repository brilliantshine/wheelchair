---
slug: codex-stop-hook-recovery
status: planning
created: 2026-12-06
---

# Fix missing Codex turn endings

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

Overlap with 270b86cb6061 (Durable lead message delivery): Both plans touch managed Codex completion evidence in the rollout connector and machine recovery. Decide whether this plan keeps the reported scanner repair or leaves it out for a later follow-up.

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

## Spec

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

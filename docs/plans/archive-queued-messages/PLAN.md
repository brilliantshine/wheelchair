---
slug: archive-queued-messages
status: planning
created: 2026-12-11
---

# Let Archive finish after confirmation

**Idea** See [IDEA.md](IDEA.md).

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Archive currently ties moving a thread out of the active list to finishing cleanup. | Map the browser entry points, blockers, retryable failures, and cases where removal must wait to preserve work. | Yes | Mapping underway. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning mode. | Cover Archive when delivery or cleanup has stalled. | user |
| 2 | Cover Archive blockers across the thread lifecycle. | The user wants the existing second tap to archive the thread, with warnings for blockers and clean shutdown for agents. | idea-change |

## Spec

The confirmed behavior is in IDEA.md. The cleanup and recovery requirements will be specified from the map.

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
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

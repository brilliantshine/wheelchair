---
slug: mockup-gallery
status: planning
created: 2026-12-07
---

# Group mockups in chat

**Idea:** `IDEA.md`

## Open Questions

### Q1. Agree the mockups

- **Context:** Review how the gallery fits into the phone thread and how the version history works on desktop.
- **Options:** Use the proposed screens or revise them with feedback.
- **Recommendation:** Review the actual screens together when they are ready.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Cover browsing, finding mockups, revisions, and spot feedback in one feature. | user |
| 2 | Preserve each mockup's identity when presenting it in the gallery. | Existing full-size links and spot feedback refer to the individual card and versioned file. | defaulted |
| 3 | Use the designer's publication as the boundary for new versions. | A set has an explicit order and version even when chat messages arrive in between. Existing records do not identify designer result boundaries. | defaulted |

## Spec

### Compatibility and publication

The gallery's position and contents must be consistent across short and paginated threads. Opening the gallery by its shortcut must work when its message falls outside the loaded chat page. Its selection is tied to a screen within a version and survives routine polling and publication of newer work. Opening a full-size link or sending a spot comment still targets the exact individual artifact. Earlier card URLs and artifact paths remain resolvable, including from archived threads. Standalone diagrams, files, and screenshots keep their existing behavior.

Publish each new designer result as an ordered, complete set. The lead must be able to publish that set with one operation. Retrying the same publication must not duplicate it, and an invalid item must not leave part of the set visible. Preserve existing individual mockups, but do not infer past version boundaries from names, chat adjacency, or timestamps.

### Mockups

Design agreement is open for these drafts.

| Path | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-phone.html` | Phone thread with the inline gallery and Mockups shortcut | 390 × 844 |
| `artifacts/mockup-desktop.html` | Desktop thread with version history open | 1280 × 900 |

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

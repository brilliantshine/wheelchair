---
slug: verification-gap-details
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# See the gaps each verification pass found

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: Where does Collin see a pass's gaps?
- **Context:** The pinned progress line is replaced on every post, but each verify progress card stays in the chat history (MAP.md). REMEDIATION-N.md is not viewable in the app (`viewer/app/documents.js:10`).
- **Options:** (a) the verify progress card expands to list that pass's gaps, like the build task dropdown, and each pass's card stays in chat; (b) a separate verification page per thread listing every pass; (c) both.
- **Recommendation:** (a). It reuses a pattern Collin already knows and keeps history in the chat for free.

### Q2: Include plan review passes too?
- **Context:** Review findings already sit in PLAN.md Review Rounds, but the chat shows only counts and lead.md keeps findings out of the thread on purpose.
- **Options:** verification only (as IDEA.md says); or review rounds too.
- **Recommendation:** verification only; review can be a follow-up.

### Q3: Agree the mockups
- **Context:** The change is visible; a designer draws the expanded pass on phone and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part | Collin picked it on the mode card | user |
| 2 | Small fixes and after-done fixes the lead verifies also show their gaps, not only planned builds | IDEA.md says "a build or fix"; small fixes are where gaps are least visible today | defaulted |
| 3 | Gaps appear once a pass's outcome is known (after the lead or sub-lead judges them), not live while checkers run | Each gap must show what happened to it; that is only known after judging | defaulted |
| 4 | Each gap shows one plain-words line written by the judging agent, with the checker's own wording behind it | IDEA.md asks for plain words; checker text is technical but useful as evidence | defaulted |

## Spec

To be written once the open questions are settled.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

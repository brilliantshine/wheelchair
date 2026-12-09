---
slug: thread-agent-activity
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-09
---

# See helper agents working from the thread

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows. Source map: `MAP.md`.

## Open Questions

### Q1: Agree the mockups
- **Context:** Where the activity view sits on the thread page and how it looks on phone and desktop. A designer is drawing options.
- **Options:** from the mockups.
- **Recommendation:** pending mockups.

### Q2: Which agents does the view include?
- **Context:** The Agents screen shows the whole family: the lead's direct helpers, the sub-lead's workers, and "internal" helpers that run inside an agent with no terminal (provider-dependent, sometimes "no status reported").
- **Options:** (a) every managed agent in the thread, workers included, no internal helpers; (b) only the lead's direct helpers, with the sub-lead summarising its workers; (c) everything the Agents screen shows, internal helpers included.
- **Recommendation:** (a).

### Q3: Overlap with cedee46aa532 (Tidy up thread header controls): it is changing the thread header controls, where the lead's working spinner sits.
- **Context:** Small fix, in verification. Asked its lead what it changes.
- **Options:** keep the plan as it is; or avoid the header.
- **Recommendation:** pending its answer.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part. | Collin picked it on the mode card. | user |
| 2 | "Stuck" uses signals the app already has (quiet-agent detection, a session that died, a start still waiting for an account); no new timeout is invented. | IDEA.md constraint: no new reporting duties; quiet detection already escalates at 10 minutes. | defaulted |
| 3 | Tapping an agent in the view opens the Agents screen focused on that agent. | Named in IDEA.md "What good looks like". | defaulted |
| 4 | The data comes from the same projection as the Agents screen (`viewer/app/agents.js`), reused, not re-derived on the thread page. | MAP.md: the thread's compact chat lacks derived states, titles and activity; duplicating that logic would drift. | defaulted |

## Spec

(Grows as decisions land.)

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

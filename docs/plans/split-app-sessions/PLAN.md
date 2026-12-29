---
slug: split-app-sessions
status: planning
created: 2026-12-29
---

# Split up the app file that starts agents and delivers their messages

**Idea:** `IDEA.md` — what this is for and why. Goal and Constraints live there.

## Open Questions

### Q1: How do the new files call each other and share state?
- **Context:** `sessions.js` is plain functions that call each other in loops (`deliver` → `event` → `deliver`). About 30 app files require it, some take exports at load time, and tests replace exports on the module object. Six hub-keyed WeakMaps and one logger live at module level.
- **Options:** direct requires between files with a front door; one-way layers with callbacks handed in; one shared object holding the functions.
- **Recommendation:** pending the planning assignment.

### Q2: How is `event` broken into named steps?
- **Context:** 893 own lines with early returns, awaits, saves and about ten locals shared between phases. The size rule would let it move whole; `IDEA.md` promises named steps.
- **Recommendation:** pending the planning assignment.

### Q3: One pull request or several, and how is it proven unchanged?
- **Context:** the machine service split used one pull request, a repeatable split script and a separately written comparison.
- **Recommendation:** pending the planning assignment.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Open PR #437, by another contributor, changes about 100 lines of `sessions.js`, plus `succession.js`, `lead-input.js` and `threads.js` | Which functions it touches, and the steps to take it in if it merges first or second | no | |
| W2 | `MAP.md` is partial | Trace each Not checked item the design relies on, or remove the dependency | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Collin's choice | user |
| D2 | Bugs found while moving code are noted, not fixed here | Confirmed with IDEA.md | user |
| D3 | No "recorded size limits" to update | The check compares with main; there is no list. Correction from the package lead | adopted |

## Spec

Not written yet.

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

- 2026-12-29: checked other threads. No thread with a live lead changes message delivery; "Mockups side by side" is gallery work. PR #437 is the only open pull request that does (W1).

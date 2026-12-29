---
slug: split-thread-page
status: planning
created: 2026-12-29
---

# Split the thread page script into smaller files

**Idea:** `IDEA.md`. Map: `MAP.md`, `docs/maps/thread-page-state.md`, `docs/maps/thread-page-environment.md`.

## Open Questions

### Q1: How do the new files share values and call each other?
- **Context:** 136 values can change, 89 values have writers in more than one line-range group, and every group calls every other. All 617 names live in one function today.
- **Options:** (a) native browser modules, where a file imports names from their owner and only the owner can assign them; (b) plain scripts sharing one page object; (c) plain scripts with callbacks passed in.
- **Recommendation:** (a). Being tested by a trial split.

### Q2: Which file owns each value, and what are the files?
- **Context:** the map's groups are line ranges, not features. Grouping by feature should remove most writes from outside the owner.
- **Recommendation:** feature files under `viewer/pages/thread/`, from the trial.

### Q3: Does opening a thread stay as fast with more files to fetch?
- **Context:** scripts are served uncached (`no-store`) over HTTP/1.1, so each extra file is another request on a phone.
- **Recommendation:** ask the browser to fetch all files up front and measure against today.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Older browsers may ignore the up-front fetch hint | Whether files would then load one after another, and on which iPhones | no | |
| W2 | `app-packages.spec.js:58` counts fetches by the script's file name | Update it to accept the new folder | no | |
| W3 | Unmapped new frontend files make the test picker run both whole viewer suites | Picker entry for the new folder | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is two-part | Collin's choice | user |
| D2 | The idea is confirmed: the page stays the same; unrelated bugs are reported, not fixed here | Collin's choice | user |
| D3 | Start from main with "Mockups side by side" merged | Collin said it merged and asked to pull it in; PR 454, `5083936be` | user |
| D4 | No "recorded size limits" to update | The check compares with main; there is no list. Correction from the package lead | adopted |

## Spec

Not written yet.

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

- 2026-12-29: checked other threads after creating this plan. "Mockups side by side" is done and merged; no other live thread changes the thread page. PR 437 is the only open pull request; the package's earlier plans record that Collin will not merge it.

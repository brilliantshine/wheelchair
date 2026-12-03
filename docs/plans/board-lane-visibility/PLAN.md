---
slug: board-lane-visibility
status: planning
created: 2026-12-02
---

# Show or hide priority groups in the Threads list

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: Should searching in the Threads list find threads in unchecked priority groups?
- **Context:** The Threads list has a search box for jumping to a thread by title or state.
- **Options:**
  - Search includes threads from unchecked priority groups.
  - Search only searches threads in checked priority groups.
- **Recommendation:** Search includes threads from unchecked priority groups so you can still look up a Backlog or Someday thread without switching to the Projects board.

### Q3: Agree the mockups
- **Context:** Designer is creating desktop (1280x760) and phone (390x844) mockups of the Projects board Priority view with the "Show in threads list" checkbox on each priority group.
- **Options:** Agree the mockups or request revisions.
- **Recommendation:** Review once delivered.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Store priority-group visibility per project in the hub's `boards.json` (defaulting to `active` and `up_next` visible, `backlog` and `someday` hidden). | Each project has its own board and settings sync across phone and desktop. | defaulted |
| D2 | A package's top-level visibility follows its coordinator's priority group; once a package is shown, its members remain visible inside its expandable member list. | Matches existing package rendering in `viewer/pages/threads.js`, where members are grouped under their coordinator. | defaulted |
| D3 | Hide a project's section in the Threads list when all of its threads are filtered out (matching how empty projects already behave). | Prevents empty project headers from cluttering the Threads list when all a project's items are in Backlog or Someday. | defaulted |
| D4 | In the thread page's sidebar, always keep the currently open thread visible even if its priority group is unchecked. | Opening a Backlog/Someday thread from the Projects board should still show it selected in the sidebar. | defaulted |
| D5 | On the Projects board, the checkbox control is excluded from phone hold-to-place gestures and background poll redraws do not clobber in-flight toggles. | Prevents accidental lane placement on phone and keeps toggling responsive during 5s polling. | defaulted |
| D6 | Always show threads that have "Needs you" in the Threads list, even when their priority group is unchecked. | Threads waiting on a decision or permission prompt should not disappear from view. | user |

## Spec

(In progress — will be completed once Open Questions and mockups are settled.)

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

- 2026-12-02: IDEA.md confirmed in thorough mode; PLAN.md created; overlap check ran (`session leads`), no overlapping threads found.

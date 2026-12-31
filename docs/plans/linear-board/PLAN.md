---
slug: linear-board
status: planning
created: 2026-12-30
---

# Connect project board items to Linear issues

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q1: Where do Linear issues nobody has started here appear?
- **Context:** Today every board card is a thread or saved idea (`viewer/app/boards.js:52`). An issue with no thread has no place yet.
- **Options:** as cards in the normal lanes; in a separate "From Linear" section; only when searched for.
- **Recommendation:** cards in the normal lanes.

### Q2: What does taking on an issue do?
- **Context:** An issue card needs an action that starts work here and shows teammates who has it.
- **Options:** assign it to the user and open a thread; save it as an idea without assigning; ask each time.
- **Recommendation:** assign it to the user, then open a thread linked to it.

### Q3: What happens when the issue already belongs to someone else?
- **Context:** Linear keeps the last assignment and offers no "only if still free" write (MAP.md, Linear surface). A fresh read just before the write narrows the gap but does not close it.
- **Options:** warn and ask before taking over; block until the person gives it up.
- **Recommendation:** warn and ask, then report if someone else ends up with it.

### Q4: How do lanes and Linear states follow each other?
- **Context:** The board has Active, Up next, Backlog and Someday. Each Linear team has its own named states, each with a type.
- **Options:** match automatically with a per-lane choice in project settings; one way only; keep lanes local.
- **Recommendation:** match automatically, adjustable in project settings, both ways.

### Q5: What does a category with no matching label do?
- **Context:** This part never creates labels.
- **Options:** stays on this board only, marked as not in Linear; block using it for linked items.
- **Recommendation:** stays on this board only, marked.

### Q6: Agree the mockups
- **Context:** Board cards with people, linking, taking on, reassigning, trouble states and the project settings, on phone and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Board keys and Linear project keys can differ for the local machine (MAP.md, Board and identity) | One owner that turns a board into its Linear project | no | |
| W2 | Permanent deletion gives no change event (MAP.md, Linear surface) | How a linked item learns its issue is gone | no | |
| W3 | Changes arrive for the whole workspace, not the chosen team or project | Filtering, and issues moved out of the chosen team or project | no | |
| W4 | Issue records and filters have no creator | Add to reads | no | |
| W5 | Removing a project and removing a saved idea were not fully traced | What happens to links and settings | no | |
| W6 | Agents read the board through project-lead tools | Which Linear details agents see on it | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Later parts build on these links | user |
| D2 | IDEA.md confirmed as written | | user |

## Spec

Not written yet. Grows as decisions land.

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

- 2026-12-30: Looked at other threads. None in progress overlaps; the unopened idea "Make the project board scroll sideways" (233e27bf86aa) touches the same page.

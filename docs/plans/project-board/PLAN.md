---
slug: project-board
status: planning
created: 2026-12-02
---

# Project board and project-lead organization

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: Active-thread soft limit cue
- **Context:** Collin noted that working on more than ~6 active threads at once feels overwhelming. We want a visual cue (not a hard lock) on the Active lane.
- **Options:**
  1. Configurable per-project soft limit, defaulting to **6**, editable right on the Active lane header (turns amber when Active count exceeds the limit).
  2. Fixed soft limit of **6** (no setting needed; turns amber above 6).
  3. Just show the Active count badge with no threshold highlight.
- **Recommendation:** Configurable per-project soft limit defaulting to 6 — zero setup needed out of the box, easy to tweak per project if a project needs a smaller or larger cap.

### Q4: Project lead board capabilities
- **Context:** Project lead currently supports `threads`, `thread`, `start`, `message`, `press`, `restart`, `archive`, and `refresh`. We are adding board organization actions for it.
- **Options:**
  1. **Full board management + saving ideas directly to the board**: Project lead can read the board, create/rename/delete topic groups, move threads between lanes/groups (including batch moves), and save new "later" stubs directly into a chosen lane and topic group — all only when asked.
  2. **Organize existing threads only**: Project lead can read the board, manage topic groups, and move existing threads/stubs, while creating new stubs stays in the app UI.
- **Recommendation:** Option 1 — being able to tell the project lead "park these 3 ideas in Backlog under UI polish" fits the exact workflow of taming a growing idea list.

### Q5: Agree the mockups
- **Context:** A designer session is producing desktop (1280×800) and phone (390×844) mockups of the Projects page Board tab.
- **Options:** Agree the mockups once reviewed and refined with Collin's feedback.
- **Recommendation:** Iterate with the designer as Q1–Q3 settle, then agree the final mockups.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Place the board on a new **Board** tab on the Projects page next to **Work** and **Settings**. | Keeps automated pipeline stages on Work untouched and gives triage its own clean space. | user |
| D2 | Organize threads using both priority lanes and topic groups. | Solves both "what to pick up next / cap active work" and "cluster related saved-for-later ideas". | user |
| D3 | Plan mode is `thorough`. | Full feature including mobile polish, multi-repo identity, and project-lead actions in one pass. | user |
| D4 | Persist per-project board data in a dedicated hub state file (`boards.json`) using `state.js` atomic writes and per-file queue, keyed by canonical project identity (`<canonicalMachine>\0<normPath>`, including `multi:<id>`). | Avoids path-only collisions across machines (unlike `verification` in `settings.json`) and keeps board writes isolated. | defaulted |
| D5 | Board shows only non-archived, non-special threads (active threads + unopened stubs) belonging to the selected project. Archiving a thread removes it from the board; opening an unopened stub automatically moves it to Active while keeping its topic group. | Matches how threads behave across the app and keeps active work accurate without manual cleanup. | defaulted |
| D6 | Switching projects in the Projects sidebar still opens the **Work** tab by default; `?tab=board` in the URL preserves the Board tab on reload or deep link. | Consistent with existing Projects navigation (`viewer/pages/projects.js:115`). | defaulted |
| D7 | Each thread belongs to at most one topic group (or Ungrouped). | Keeps board grouping, card badges, and project-lead move commands simple and unambiguous. | defaulted |
| D8 | Fixed 4 priority lanes: `active` (Active), `up_next` (Up next), `backlog` (Backlog), and `someday` (Someday). Started non-archived threads default to `active`, unopened saved-for-later stubs default to `backlog`, and any thread can be moved between lanes by the user or project lead. | Gives a predictable structure for both human triage and project-lead actions while separating near-term queue, backlog, and parked ideas. | user |
| D9 | Board defaults to **By priority** (4 priority columns with topic badges on cards and a topic filter strip at the top), with a **By topic** view toggle that switches columns to topic groups + Ungrouped (with priority badges on cards). | Stays compact on desktop and phone even with many topic groups while allowing topic-first scanning in one tap. | user |

## Spec

### Priority lanes
- Fixed ordered lanes: `active` ("Active"), `up_next` ("Up next"), `backlog` ("Backlog"), `someday` ("Someday").
- Default placement for unassigned threads: unopened stubs (`stub` with no sessions) land in `backlog`; started threads land in `active`.
- Moving a thread between lanes persists its explicit lane assignment. Opening an unopened stub automatically moves it to `active` while preserving its topic group.

### Board views & topic groups
- Default view mode: **By priority** (4 priority lane columns on desktop; stacked collapsible lanes on phone with Active expanded by default).
- Top toolbar includes: view toggle (**By priority** / **By topic**), topic filter chips (`All`, each topic group with count, `Ungrouped` with count), and group management (`+ New group`, rename/delete existing groups).
- **By topic** view switches columns to each topic group in saved order plus **Ungrouped**; cards in By topic view show their priority lane badge, and the filter strip switches to priority lane filters (`All`, `Active`, `Up next`, `Backlog`, `Someday`).

*(Remaining Spec sections will be filled in as Open Questions settle.)*

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

*(Not yet started.)*

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: IDEA.md confirmed. Checked `session leads`: zero active overlapping threads. Started designer session (`design-1`) alongside Q1.

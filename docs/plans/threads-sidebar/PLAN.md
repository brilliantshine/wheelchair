---
slug: threads-sidebar
status: planning
created: 2026-12-02
---

# Better threads sidebar

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: Should all three sort options keep threads grouped by project?
- **Context:** Today threads are grouped by project, with groups ordered by their most recently used thread (`user_at || created_at`). With the new Sort control (`Last user turn`, `Creation date`, `Project name`), keeping project groups in all three modes means collapsible projects always work. Alternatively, `Last user turn` or `Creation date` could flatten the list into one ungrouped list.
- **Options:** Keep project groups in all three sort modes (groups ordered by their top thread's timestamp or A–Z by project name, and threads inside sorted to match), or flatten into an ungrouped list for timestamp sorts.
- **Recommendation:** Keep project groups in all three sort modes so collapsible projects work consistently regardless of sort order.

### Q4: Agree the mockups
- **Context:** Designer is creating desktop (default + active search) and mobile mockups for the updated threads sidebar.
- **Options:** Agree the mockups or request revisions.
- **Recommendation:** Review and agree once the designer posts them.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Persist collapsed project keys (`wheelchair.collapsedProjects`) and sort choice (`wheelchair.threadSort`) in `localStorage`; persist active search query (`wheelchair.threadSearch`) in `sessionStorage`. | Collapsed projects and preferred sort should stick across sessions and pages; per-tab search in `sessionStorage` survives clicking a thread on desktop without lingering across fresh tabs. | defaulted |
| 2 | Place search input and sort selector in a dedicated toolbar outside `#list` (below `.list-head`) on both `threads.html` and `thread.html`. | `threads.js` rebuilds `#list` on every 5-second poll and preview/onboarding update; placing controls outside `#list` preserves focus, cursor position, and open select menus across refreshes. | defaulted |
| 3 | While a search query is non-empty, temporarily expand any collapsed project group that has matching threads (without mutating the saved collapsed set) and hide groups with zero matches; clearing search restores collapsed state. | Users searching for a thread inside a collapsed project expect to see the match immediately without permanently losing their collapsed layout. | defaulted |
| 4 | Search matches case-insensitively with space-separated AND terms across project display name (including path/machine disambiguator), thread title, lead name, and displayed status/badges (plus natural aliases such as `reviewing` → `Review`, `needs you`, `stub`, `ready`, `waiting`, `package`, `archived`, `handed off`). Matching a project name shows all threads in that project. | Covers Collin's request to search by projects, threads, and statuses like reviewing/verifying without requiring exact capitalization or exact internal badge text. | defaulted |
| 5 | Personal Assistant stays pinned at top when search is empty and is filtered like other rows during search; Project Lead rows live inside their project group so they collapse with the project and appear when the project or `lead` matches search. Package groups match if the package header or any member title/state matches and temporarily expand during search. | Keeps special rows predictable with collapsible groups and search. | defaulted |
| 6 | Collapsed project headers show a chevron (`▸`/`▾`), thread count, and an amber indicator dot when any hidden thread inside has open "needs you" items. | Matches existing package toggle convention and ensures collapsed projects never silently hide items waiting on Collin. | defaulted |
| 7 | Overlap with 20249d3ec2f6: Keep status search in this plan (matching displayed status labels in `viewer/pages/threads.js` plus natural aliases like `reviewing`), while `20249d3ec2f6` (Reliable thread status) was unifying server-side status computation and sidebar status display. (overlap card 88467b1d-a6fe-4df3-a979-00023845aa9c) | Collin chose to keep the plan as it is; filtering on displayed status strings stays independent of how statuses are computed. | user |
| 8 | Overlap with b340ee33eef1: Keep desktop thread-page sidebar controls in this plan (leaving `#list-collapse` and `.list-head` untouched, placing the search/sort toolbar below `.list-head`, and hiding it under `.list-collapsed`), while `b340ee33eef1` (Sidebar collapse buttons) was replacing `#list-collapse` and `#side-collapse` on `thread.html`. (overlap card ad12aaa8-17f3-476d-82e0-32ce177a0cdb) | Collin chose to keep the plan as it is; the two changes touch separate regions of `.col-list`. | user |

## Spec

*(In progress — will be finalized once Open Questions and mockups are settled.)*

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

- 2026-12-02: Confirmed `IDEA.md` (thorough mode). Mapped via `docs/plans/threads-sidebar/MAP.md` and `docs/maps/app-threads-list.md`. First overlap look found `20249d3ec2f6` (Reliable thread status) and `b340ee33eef1` (Sidebar collapse buttons). Started designer for desktop and mobile sidebar mockups.

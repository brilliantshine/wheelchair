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

### Q1: Overlap with 20249d3ec2f6 (Reliable thread status): status display and filtering in `viewer/pages/threads.js`
- **Context:** Active thread `20249d3ec2f6` ("Reliable thread status", currently in review) is unifying how thread status (Idea/Planning/Review/Building/Verifying/Verified/Done/Merged) is computed on the server and displayed in `viewer/pages/threads.js` and other pages. Our sidebar feature adds status filtering in `viewer/pages/threads.js`.
- **Options:** Keep the plan as it is (filter against whatever status label each row displays, plus aliases like `reviewing`), or leave status search out of this plan for a follow-up after Reliable thread status lands.
- **Recommendation:** Keep the plan as it is — we do not change how statuses are computed, and filtering on the displayed status string stays compatible with unified statuses.

### Q2: Overlap with b340ee33eef1 (Sidebar collapse buttons): left sidebar header in `viewer/pages/thread.html` and `viewer/pages/app.css`
- **Context:** Active thread `b340ee33eef1` ("Sidebar collapse buttons") is replacing `#list-collapse` and `#side-collapse` on the thread page (`viewer/pages/thread.html`, `thread.css`, `thread.js`). Depending on mockups, `#list-collapse` may move out of `.list-head` and `.shell.on-thread.list-collapsed` may change from a 44px rail to 0px; they do not plan to touch the list items, a toolbar below `.list-head`, or `viewer/pages/threads.html`. Our feature adds a search/sort toolbar below `.list-head` in `threads.html` and `thread.html` (hidden when `.list-collapsed` is active).
- **Options:** Keep the plan as it is (leave `#list-collapse` and `.list-head` untouched, place our search/sort toolbar below `.list-head`, and hide it cleanly under `.list-collapsed`), or leave desktop thread-page sidebar changes out for a follow-up.
- **Recommendation:** Keep the plan as it is — keeping our toolbar below `.list-head` and out of `#list-collapse` avoids conflicts regardless of which collapse-button design Collin picks.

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

---
slug: threads-sidebar
status: ready-for-review
created: 2026-12-02
---

# Better threads sidebar

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all planning questions settled.)*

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
| 9 | Keep threads grouped under collapsible project headers in all three sort modes: **Last user turn** (default) sorts projects and threads inside them by `user_at \|\| created_at` descending; **Creation date** sorts projects and threads inside them by `created_at` descending; **Project name** sorts projects A–Z (case-insensitive) and threads inside each project by `user_at \|\| created_at` descending. | Collin chose to keep project groups in all sorts so collapsible projects work consistently regardless of sort mode. | user |
| 10 | Agreed to the three sidebar mockups: `docs/plans/threads-sidebar/artifacts/sidebar-desktop-default.html` (1200×760), `docs/plans/threads-sidebar/artifacts/sidebar-desktop-search.html` (1200×760), and `docs/plans/threads-sidebar/artifacts/sidebar-mobile.html` (390×844). | Collin approved the layout for desktop (default and active search) and mobile. | user |

## Spec

### Mockups

Implement the visual layout, spacing, and control presentation to match these agreed mockups (using existing theme CSS variables in `viewer/pages/app.css` so dark, light, and custom themes all work):

| File | Screen / State | Size |
|------|----------------|------|
| `docs/plans/threads-sidebar/artifacts/sidebar-desktop-default.html` | Desktop thread page — default sidebar with search bar, sort control, expanded and collapsed project groups | `1200×760` |
| `docs/plans/threads-sidebar/artifacts/sidebar-desktop-search.html` | Desktop thread page — active status search (`verifying`) with clear button and temporary expansion of matching projects | `1200×760` |
| `docs/plans/threads-sidebar/artifacts/sidebar-mobile.html` | Mobile standalone Threads page — search bar, sort control, collapsible project groups, Archived button | `390×844` |

### 1. Sidebar toolbar markup (`viewer/pages/threads.html`, `viewer/pages/thread.html`)

Add a `<div class="list-controls" id="list-controls">` container as a direct child of `<nav class="col-list" aria-label="Threads">`, placed immediately after `.list-head` and before `#list-error` and `<ul id="list">`, on both `viewer/pages/threads.html` and `viewer/pages/thread.html`.

Leave `.list-head`, `#new-toggle`, and `#list-collapse` untouched. Because `viewer/pages/thread.css:536` already hides `.shell.on-thread.list-collapsed .col-list > :not(#list-head)`, `#list-controls` is automatically hidden when the desktop sidebar is collapsed.

Inside `#list-controls`:
- **Search box (`.list-search`):**
  - Decorative search icon (`<svg aria-hidden="true">`).
  - `<input type="search" id="list-search" class="list-search-input" placeholder="Search projects, threads, status…" aria-label="Search threads" autocomplete="off" spellcheck="false">`
  - `<button type="button" id="list-search-clear" class="list-search-clear" aria-label="Clear search" hidden>&times;</button>`
- **Sort row (`.list-sort-row`):**
  - `<label for="list-sort" class="list-sort-label">Sort</label>`
  - `<select id="list-sort" class="list-sort" aria-label="Sort threads">` with options:
    - `<option value="user">Last user turn</option>` (default)
    - `<option value="created">Creation date</option>`
    - `<option value="project">Project name</option>`

### 2. Persistence and refresh stability (`viewer/pages/threads.js`)

All storage reads and writes must be wrapped in `try { ... } catch (_) {}` (matching existing `threads.js` patterns):
- `COLLAPSED_PROJECTS_KEY = 'wheelchair.collapsedProjects'` (`localStorage`): JSON array of `projectKey(t)` strings. On load, parse into a `Set` keeping only strings.
- `SORT_KEY = 'wheelchair.threadSort'` (`localStorage`): `'user' | 'created' | 'project'`. Default to `'user'` if missing or not one of the three valid values. Sync `#list-sort.value` on init.
- `SEARCH_KEY = 'wheelchair.threadSearch'` (`sessionStorage`): raw query string. Restore into `#list-search.value` on init and sync `#list-search-clear.hidden = !query`.
- `render()` only clears and rebuilds `#list` (`listEl.textContent = ''`). It must never replace or blur `#list-controls`, `#list-search`, or `#list-sort`, so 5-second polls, onboarding updates, and preview updates preserve input focus, cursor position, and open select menus.

### 3. Sorting (`viewer/pages/threads.js`)

All three sort modes keep threads grouped by `projectKey(t)`. Sorting applies to both the active list and the Archived view (`showArchived === true`).

Timestamps:
- `userStamp(t) = Date.parse(t.user_at || t.created_at) || 0`
- `createdStamp(t) = Date.parse(t.created_at) || 0`

Within each project group, sort `members` by:
- `user` (default): `userStamp(b) - userStamp(a)`, tie-break `createdStamp(b) - createdStamp(a)`, then `String(a.id).localeCompare(String(b.id))`.
- `created`: `createdStamp(b) - createdStamp(a)`, tie-break `userStamp(b) - userStamp(a)`, then `String(a.id).localeCompare(String(b.id))`.
- `project`: same as `user` (`userStamp(b) - userStamp(a)` with same tie-breakers).

Project groups are sorted by:
- `user`: descending by the group's maximum `userStamp(t)` across its members, tie-break by display label A–Z, then `key`.
- `created`: descending by the group's maximum `createdStamp(t)` across its members, tie-break by display label A–Z, then `key`.
- `project`: ascending case-insensitive by the group's display label (`where + suffix`) using `aLabel.localeCompare(bLabel, undefined, { sensitivity: 'base' })`, tie-break by `key`.

Note: Compute group display labels (`where + suffix` via `sameName` disambiguation) over all visible groups before sorting groups so `project` sort orders by the exact displayed heading.

### 4. Collapsible project groups (`viewer/pages/threads.js`, `viewer/pages/app.css`)

- The top `'Archived'` banner (`if (showArchived) listEl.appendChild(el('li', 'group-label', 'Archived'))`) remains a plain non-collapsible label.
- Each project heading renders as `<li class="group-label group-header[ path]" data-project-key="<key>">` containing a full-width `<button type="button" class="group-toggle" aria-expanded="true|false">` (keeping `li.group-label` and `.path` on the `<li>` so existing selectors and `text-transform: none` behavior stay intact).
- Inside `.group-toggle`:
  - A vector chevron `<svg class="group-chevron" aria-hidden="true">` (rotated `-90deg` when collapsed, `0deg` when expanded). Using an `<svg>` (not a text character like `▾`) keeps `li.group-label`'s `textContent` equal to `where + suffix` when expanded, preserving existing test assertions (`viewer/test/app-project-lead.spec.js:101,108`).
  - `<span class="group-name">` with `textContent = where + suffix`.
  - **Only when collapsed** (not expanded and not forced open by search):
    - `<span class="group-count">` showing `String(members.length)` (the number of threads/packages in the group, excluding the pinned project lead row).
    - If any member in `members` OR the group's shown project lead row (or any live member thread inside a package in `members`) has `waiting[id] > 0`, append `<span class="dotmark amber group-needs" title="Needs you" aria-label="Needs you"></span>`.
- Clicking `.group-toggle` when search is empty toggles `key` in `collapsedProjects`, saves `wheelchair.collapsedProjects` to `localStorage`, and calls `render()`.
- When a project group is collapsed and search is empty, do not render its project lead row or its member thread/package rows.

### 5. Search bar and filtering (`viewer/pages/threads.js`)

- Listening on `#list-search`:
  - `input` event: updates `searchQuery`, writes to `sessionStorage`, sets `#list-search-clear.hidden = !searchQuery`, and calls `render()`.
  - `keydown` event: if `Escape` is pressed and `searchQuery` is non-empty, prevent default, clear `#list-search.value`, update `searchQuery = ''`, save to `sessionStorage`, hide clear button, and call `render()`.
- Clicking `#list-search-clear`: clears `#list-search.value`, sets `searchQuery = ''`, saves to `sessionStorage`, hides clear button, calls `render()`, and focuses `#list-search`.
- Tokenization: `const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)`. Filtering is active iff `tokens.length > 0`.
- Matching rule: case-insensitive AND across all tokens — an item matches iff every token is a substring of its combined searchable text (`tokens.every((tok) => haystack.includes(tok))`).
- Stage alias helper `stageSearchText(stage)`: returns `stage` plus natural aliases so searching conversational status words works:
  - `'Review'` → `'review reviewing'`
  - `'Verifying'` → `'verifying verify'`
  - `'Verified'` → `'verified verify'`
  - `'Building'` → `'building build'`
  - `'Planning'` → `'planning plan'`
  - Any other non-empty stage string → `stage.toLowerCase()`
- Searchable haystacks:
  - **Project context** (`groupText`): `[where + suffix, projectName(first), first.project || '', first.machine_key || first.machine || ''].join(' ').toLowerCase()`.
  - **Ordinary thread row** (`threadSearchText(t, groupText)`): combines `groupText`, `nameOf(t)`, `t.slug || ''`, `t.lead_name || ''`, `t.machine || ''`, `PROVIDER_LABEL[t.provider] || t.cli || ''`, `stageSearchText(stage)` (where `stage = stages[t.id] || (t.done_card ? 'Done' : QUICK_STAGE[t.progress_stage]) || ''`), `waiting[t.id] ? 'needs you waiting' : ''`, `working ? 'working' : ''`, stub badges (`t.stub && !(t.sessions || []).length`: `'stub'`, plus `'ready'` if `t.ready`, or `'waiting for ' + (titles[t.parent] || t.parent_title || t.parent)` if `t.depends_on_parent`), `t.handed_off ? 'handed off' : ''`, and `t.archived ? 'archived' : ''`.
  - **Package group**:
    - Package header haystack: `groupText`, `nameOf(t)`, `'package'`, `t.slug || ''`, `t.lead_name || ''`, `t.machine || ''`.
    - Each package item haystack: `groupText`, `item.title || ''`, displayed member state text (`On another machine`, `Merged`, `Archived`, `Waiting on #N`, `Stopped`, `Not started`, or `stageSearchText(memberStage)`), and if the member thread record exists in `threads`, `threadSearchText(member, groupText)`.
    - If the package header matches all tokens, render the package group with all its items (expanded during search). Otherwise, if one or more items match all tokens, render the package group expanded during search showing only the matching items. Do not mutate `collapsedPackages` during search.
  - **Project lead row** (when `leadsOn && !showArchived` and eligible for the group):
    - Haystack: `groupText`, `where + ' lead' + suffix`, `'project lead'`, `(record && waiting[record.id]) ? 'needs you' : ''`.
    - Shown during search if its haystack matches all tokens (note: because `groupText` is included, searching a project name automatically includes its project lead row).
  - **Personal Assistant row** (active view only):
    - Shown when search is empty; during search, shown only if `'personal assistant' + (waiting[assistant.id] ? ' needs you' : '')` matches all tokens.
- **Behavior during active search:**
  - Groups with zero matching items (no matching members and no matching project lead row) are omitted.
  - Groups with at least one match render **expanded** (`aria-expanded="true"`), regardless of `collapsedProjects`, without modifying `collapsedProjects`. While search is active, clicking `.group-toggle` does not mutate `collapsedProjects`.
  - Clearing search restores the exact `collapsedProjects` and `collapsedPackages` state.
  - When search is active and neither the assistant row nor any project group matches, `#empty` is shown with `textContent = 'No matching threads.'`.
  - Onboarding card and revoke notices remain shown only when `!showArchived && !hasSearch` so search results stay focused.

### 6. Styling (`viewer/pages/app.css`)

- Style `.list-controls`, `.list-search`, `.list-search-input`, `.list-search-clear`, `.list-sort-row`, `.list-sort-label`, `.list-sort`, `.group-header`, `.group-toggle`, `.group-chevron`, `.group-name`, `.group-count`, and `.group-needs` to match the agreed mockups using theme CSS variables (`--bg`, `--panel`, `--panel-2`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim`, `--accent`, `--warn`).
- Suppress browser-native WebKit search cancel buttons (`::-webkit-search-cancel-button { -webkit-appearance: none; }`) so only `#list-search-clear` is shown.
- Ensure `.group-header .group-toggle` inherits `text-transform` (`uppercase` normally, `none` when `li.group-label.path`), has clean hover/focus-visible states, truncates/wraps long project names without clipping the chevron or count, and has touch-friendly sizing (`min-height: 36px` on `< 900px` mobile screens).
- Ensure `#list-controls` fits cleanly at the minimum desktop sidebar width (`240px`) and on mobile (`390px`) with no horizontal overflow.

### 7. User Guide (`docs/guide/threads.md`, `docs/guide/README.md`)

- Add a Q&A entry to `docs/guide/threads.md` (and link it under `## Threads` in `docs/guide/README.md`): **"How do I collapse projects, search, or sort the thread list?"** explaining collapsible project groups (remembered per browser, with count and amber attention dot when collapsed), searching by project name, thread name, or status (including `reviewing`, `verifying`, `needs you`), and sorting by last user turn (default), creation date, or project name.
- Update any `Source:` line numbers in `docs/guide/threads.md` that shifted due to edits in `viewer/pages/threads.js` (specifically under `Does the thread list remember collapsed packages?` and `What if the lead stops or I am finished with a thread?`).

### 8. Tests (`viewer/test/app-threads.spec.js`)

Add Playwright browser tests in `viewer/test/app-threads.spec.js` covering:
1. **Collapsible projects & persistence:** collapsing a project hides its threads and project lead row, displays the collapsed count and amber "needs you" dot when a hidden thread has an open card, persists across `page.reload()`, and expands cleanly on second click.
2. **Search bar filtering:** filtering by project name (shows all threads in that project), by thread title, by status (`verifying`, `reviewing` matching `Review`, `needs you`), multi-word AND query (`<project> verifying`), temporary expansion of collapsed projects with restoration when cleared, `#list-search-clear` button and `Escape` key clearing, and `"No matching threads."` empty state.
3. **Poll stability:** typing into `#list-search` and keeping focus across a poll refresh does not clear the input or lose focus.
4. **Sorting & persistence:** default `Last user turn` order, switching to `Creation date` (verifies group and member ordering by `created_at`), switching to `Project name` (verifies A–Z group ordering with `user_at` member ordering inside), and persistence across reload.
5. **Desktop thread page & mobile viewport:** `#list-controls` is visible on `/wheelchair/app/thread?id=...` on desktop, hidden when `#list-collapse` collapses the sidebar, and usable without horizontal overflow on mobile (`390×844`) `/wheelchair/app/threads`.

### Non-goals

- No server-side API changes (`user_at`, `created_at`, `project`, `title`, and stage/needs data are already returned by `/threads?view=list` and `/features`).
- No changes to `#list-collapse`, `.list-head`, or how thread statuses are computed on the server.
- No changes to thread creation, archiving, or merging flows.

### Validation Commands

Targeted browser tests covering this change:

```bash
npm --prefix viewer run test:browser -- test/app-threads.spec.js
npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-multi-repo.spec.js test/app-ui.spec.js test/app-assistant.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** *(filling when Round 1 starts)*

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: Confirmed `IDEA.md` (thorough mode). Mapped via `docs/plans/threads-sidebar/MAP.md` and `docs/maps/app-threads-list.md`. First overlap look found `20249d3ec2f6` (Reliable thread status) and `b340ee33eef1` (Sidebar collapse buttons); both settled as "Keep the plan as it is". Agreed mockups (`sidebar-desktop-default.html`, `sidebar-desktop-search.html`, `sidebar-mobile.html`), stopped designer, finalized Spec, and moved to `ready-for-review`.

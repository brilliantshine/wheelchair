---
slug: threads-sidebar
status: verifying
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
| 11 | Supersedes Decision 4 on search haystack scope: search matches project display name/path, thread or package title, and displayed status/badges (plus natural stage aliases and project lead/assistant names), omitting provider, machine-only fields, slug, lead name, and parent-stub titles. | Aligns search strictly with `IDEA.md` ("project name, thread name, or status") and prevents searching a thread title from pulling up unrelated waiting stubs. | defaulted |

## Spec

```mermaid
flowchart TD
  A["Threads data loads or refreshes"] --> B["Read search query, sort mode, and collapsed projects"]
  B --> C["Group threads by project and sort groups and items"]
  C --> D{"Search query non-empty?"}
  D -- "yes" --> E["Filter rows, expand matching projects and packages, disable toggles"]
  D -- "no" --> F["Show all groups; hide rows inside collapsed projects with count and attention dot"]
  E --> G["Render #list without touching #list-controls; restore toggle focus if needed"]
  F --> G
```

### Mockups

The agreed mockups govern **only** the new `#list-controls` toolbar (search bar and sort row) and the collapsible project group headers (`.group-header`, `.group-toggle`, chevron, count, amber attention dot), using existing theme CSS variables in `viewer/pages/app.css` so dark, light, and custom themes all work.

Existing thread rows (`row()`), pinned conversation rows (`conversationRow()`), and the `.list-archived` button (including its mobile placement and sticky `Back to threads` behavior) keep their current markup, copy, and CSS unchanged. Package rows (`packageRow()`) keep their current visual layout and markup unchanged, except for the search-time behavior specified in §5 and §6 (shared `packageItemStatus`, forced-open matching items, and disabled `.package-toggle` styling during search).

| File | Screen / State | Size |
|------|----------------|------|
| `docs/plans/threads-sidebar/artifacts/sidebar-desktop-default.html` | Desktop thread page — default sidebar with search bar, sort control, expanded and collapsed project groups | `1200×760` |
| `docs/plans/threads-sidebar/artifacts/sidebar-desktop-search.html` | Desktop thread page — active status search (`verifying`) with clear button and temporary expansion of matching projects | `1200×760` |
| `docs/plans/threads-sidebar/artifacts/sidebar-mobile.html` | Mobile standalone Threads page — search bar, sort control, collapsible project groups | `390×844` |

### 1. Sidebar toolbar markup (`viewer/pages/threads.html`, `viewer/pages/thread.html`)

Add a `<div class="list-controls" id="list-controls">` container as a direct child of `<nav class="col-list" aria-label="Threads">`, placed immediately after `.list-head` and before `#list-error` and `<ul id="list">`, on both `viewer/pages/threads.html` and `viewer/pages/thread.html`.

Leave `.list-head`, `#new-toggle`, and `#list-collapse` untouched. Because `viewer/pages/thread.css:536` already hides `.shell.on-thread.list-collapsed .col-list > :not(#list-head)`, `#list-controls` is automatically hidden when the desktop sidebar is collapsed.

Inside `#list-controls`:
- **Search box (`.list-search`):**
  - Decorative search icon (`<svg aria-hidden="true">`).
  - `<input type="search" id="list-search" class="list-search-input" placeholder="Search projects, threads, status…" aria-label="Search threads" autocomplete="off" spellcheck="false">`
  - `<button type="button" id="list-search-clear" class="list-search-clear" aria-label="Clear search" hidden>&times;</button>`
- **Sort row (`.list-sort-row`):**
  - `<label for="list-sort" class="list-sort-label">Sort by</label>`
  - `<select id="list-sort" class="list-sort" aria-label="Sort by">` with options:
    - `<option value="user">Last user turn</option>` (default)
    - `<option value="created">Creation date</option>`
    - `<option value="project">Project name</option>`

### 2. Persistence and refresh stability (`viewer/pages/threads.js`)

All storage reads and writes must be wrapped in `try { ... } catch (_) {}` (matching existing `threads.js` patterns):
- `COLLAPSED_PROJECTS_KEY = 'wheelchair.collapsedProjects'` (`localStorage`): JSON array of `projectKey(t)` strings. Provide a `readCollapsedProjects()` helper that parses the current stored value into a fresh `Set` keeping only strings.
- `SORT_KEY = 'wheelchair.threadSort'` (`localStorage`): `'user' | 'created' | 'project'`. Provide a `readSort()` helper defaulting to `'user'` if missing or not one of the three valid values. Sync `#list-sort.value` on init.
- `SEARCH_KEY = 'wheelchair.threadSearch'` (`sessionStorage`): raw query string. Restore into `#list-search.value` on init and sync `#list-search-clear.hidden = !query`.
- **Cross-tab sync:** Listen for `window` `'storage'` events; when `e.key === COLLAPSED_PROJECTS_KEY`, `e.key === SORT_KEY`, or `e.key === null`, re-read `collapsedProjects` and `sortMode` via `readCollapsedProjects()` / `readSort()`, sync `#list-sort.value`, and call `render()`.
- **Refresh and focus stability:** `render()` only clears and rebuilds `#list` (`listEl.textContent = ''`). It must never replace or blur `#list-controls`, `#list-search`, or `#list-sort`, so 5-second polls, onboarding updates, and preview updates preserve input focus, cursor position, and open select menus. If `document.activeElement` is a `.group-toggle` inside `#list` before clearing, capture its `closest('[data-project-key]')?.dataset.projectKey` and, after rebuilding `#list`, restore focus with `focus({ preventScroll: true })` to the replacement `.group-toggle` for that project key if it is still rendered and enabled.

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
- Clicking `.group-toggle` when search is empty re-reads the latest saved set via `readCollapsedProjects()` (unless a previous `localStorage.setItem` threw, in which case it toggles the in-memory `collapsedProjects` set directly so collapsing still works in-page), toggles `key`, saves `wheelchair.collapsedProjects` to `localStorage`, updates `collapsedProjects`, and calls `render()` (so two open tabs do not erase each other's collapsed choices).
- While search is active (`hasSearch`), `.group-toggle` is rendered with `disabled = true` and `aria-expanded="true"` so it does not act as a non-functional button.
- When a project group is collapsed and search is empty, do not render its project lead row or its member thread/package rows (even if `currentId` is inside that project; the open thread stays visible in the main pane).

### 5. Search bar and filtering (`viewer/pages/threads.js`)

- Listening on `#list-search`:
  - `input` event: updates `searchQuery`, writes to `sessionStorage`, sets `#list-search-clear.hidden = !searchQuery`, and calls `render()`.
  - `keydown` event: if `Escape` is pressed and `searchQuery` is non-empty, prevent default, clear `#list-search.value`, update `searchQuery = ''`, save to `sessionStorage`, hide clear button, and call `render()`.
- Clicking `#list-search-clear`: clears `#list-search.value`, sets `searchQuery = ''`, saves to `sessionStorage`, hides clear button, calls `render()`, and focuses `#list-search`.
- Tokenization: `const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)`. Filtering is active iff `tokens.length > 0`.
- Matching rule: case-insensitive AND across all tokens — an item matches iff every token is a substring of its combined searchable text (`tokens.every((tok) => haystack.includes(tok))`).
- Shared helpers:
  - `stageSearchText(stage)`: returns `stage` plus natural aliases so searching conversational status words works:
    - `'Review'` → `'review reviewing'`
    - `'Verifying'` → `'verifying verify'`
    - `'Verified'` → `'verified verify'`
    - `'Building'` → `'building build'`
    - `'Planning'` → `'planning plan'`
    - Any other non-empty string → `stage.toLowerCase()` (covers `'Idea'`, `'Done'`, `'Merged'`, `'Archived'`, `'On another machine'`, `'Waiting on #N'`, `'Stopped'`, `'Not started'`).
  - `packageItemStatus(item, member)`: shared by both `packageRow()` (for the member's `.sub` text) and package-item search:
    - When `member` exists in `threads`: `item.state === 'away' ? 'On another machine' : item.state === 'merged' ? 'Merged' : item.state === 'archived' ? 'Archived' : (stages[member.id] || (member.done_card ? 'Done' : QUICK_STAGE[member.progress_stage]) || 'Idea')`.
    - When `member` is absent: `item.state === 'away' ? 'On another machine' : item.state === 'merged' ? 'Merged' : item.state === 'archived' ? 'Archived' : item.state === 'waiting' ? 'Waiting on #' + item.waiting_on : item.state === 'stopped' ? 'Stopped' : 'Not started'`.
- Searchable haystacks:
  - **Project context** (`groupText`): `[where + suffix, projectName(first), first.project || ''].join(' ').toLowerCase()`.
  - **Ordinary thread row** (`threadSearchText(t, groupText)`): combines `groupText`, `nameOf(t)`, `stageSearchText(stage)` (where `stage = stages[t.id] || (t.done_card ? 'Done' : QUICK_STAGE[t.progress_stage]) || ''`), `waiting[t.id] ? 'needs you waiting' : ''`, `working ? 'working' : ''`, stub status badges (`t.stub && !(t.sessions || []).length`: `'stub'`, plus `'ready'` if `t.ready` or `'waiting'` if `t.depends_on_parent`, omitting parent thread titles), standalone package badge (`t.package_of && !threads.some(x => x.id === t.package_of)`: `'part of ' + (t.package_of_info?.title || 'package') + ' on another machine'`), `t.handed_off ? 'handed off' : ''`, and `t.archived ? 'archived' : ''`.
  - **Package group**:
    - Package header haystack: `groupText`, `nameOf(t)`, `'package'`, `t.archived ? 'archived' : ''`.
    - Each package item haystack: `groupText`, `member ? nameOf(member) : (item.title || '')`, `stageSearchText(packageItemStatus(item, member))`, and when `member` exists, active-member badges (`waiting[member.id] ? 'needs you waiting' : ''`, `working ? 'working' : ''`, `member.handed_off ? 'handed off' : ''`, `member.archived ? 'archived' : ''`). Do not index `member`'s ordinary stage when `packageItemStatus` overrides it (e.g., `Merged`, `Archived`, or `On another machine`).
    - If the package header matches all tokens, render the package group with all its items (forced open during search). Otherwise, if one or more items match all tokens, render the package group forced open during search showing only the matching items.
    - When `hasSearch` is true, `packageRow()` renders the forced-open package with `'▾'`, `aria-expanded="true"`, `toggle.disabled = true`, and no `collapsedPackages` mutation (matching `.group-toggle` behavior during search).
  - **Project lead row** (when `leadsOn && !showArchived` and eligible for the group):
    - Haystack: `groupText`, `where + ' lead' + suffix`, `'project lead'`, `(record && waiting[record.id]) ? 'needs you' : ''`.
    - Shown during search if its haystack matches all tokens (note: because `groupText` is included, searching a project name automatically includes its project lead row).
  - **Personal Assistant row** (active view only):
    - Shown when search is empty; during search, shown only if `'personal assistant' + (waiting[assistant.id] ? ' needs you' : '')` matches all tokens.
- **Behavior during active search:**
  - Groups with zero matching items (no matching members and no matching project lead row) are omitted.
  - Groups with at least one match render **expanded** (`aria-expanded="true"`, `disabled = true`), regardless of `collapsedProjects`, without modifying `collapsedProjects`.
  - Clearing search restores the exact `collapsedProjects` and `collapsedPackages` state.
  - When search is active and neither the assistant row nor any project group matches, `#empty` is shown with `textContent = 'No matching threads.'`.
  - Onboarding card and revoke notices remain shown only when `!showArchived && !hasSearch` so search results stay focused.
  - Note on Archived view: archived planned threads are absent from `/features`, so search in Archived view matches project name, thread/package title, `archived`, and whatever displayed status/badge is shown on the row (such as `Done` or a small-fix progress stage).

### 6. Styling (`viewer/pages/app.css`)

- Style `.list-controls`, `.list-search`, `.list-search-input`, `.list-search-clear`, `.list-sort-row`, `.list-sort-label`, `.list-sort`, `.group-header`, `.group-toggle`, `.group-chevron`, `.group-name`, `.group-count`, and `.group-needs` to match the agreed mockups using theme CSS variables (`--bg`, `--panel`, `--panel-2`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim`, `--accent`, `--warn`).
- Suppress browser-native WebKit search cancel buttons (`::-webkit-search-cancel-button { -webkit-appearance: none; }`) so only `#list-search-clear` is shown.
- Ensure `.group-header .group-toggle` inherits `text-transform` (`uppercase` normally, `none` when `li.group-label.path`), has clean hover/focus-visible states, styles both `.group-toggle:disabled` and `.package-toggle:disabled` with `cursor: default; opacity: 1; color: inherit;`, truncates/wraps long project names without clipping the chevron or count, and has touch-friendly sizing (`min-height: 36px` on `< 900px` mobile screens).
- Ensure `#list-controls` fits cleanly at the minimum desktop sidebar width (`240px`) and on mobile (`390px`) with no horizontal overflow. Leave existing `.list-archived` rules untouched.

### 7. User Guide (`docs/guide/threads.md`, `docs/guide/handoffs.md`, `docs/guide/README.md`)

- Add a Q&A entry to `docs/guide/threads.md` (and link it under `## Threads` in `docs/guide/README.md`): **"How do I collapse projects, search, or sort the thread list?"** explaining collapsible project groups (remembered per browser, showing the count of top-level threads/packages and an amber attention dot when collapsed), searching by project name, thread name, or status (including `reviewing`, `verifying`, `needs you`; noting that Archived view matches project name, thread/package title, `archived`, and any displayed row status rather than live plan stages), and sorting by last user turn (default), creation date, or project name.
- Update any `Source:` line numbers in `docs/guide/threads.md` (under `How do I find my way around the app?` for `viewer/pages/thread.html`, `Does the thread list remember collapsed packages?`, and `What if the lead stops or I am finished with a thread?`) and `docs/guide/handoffs.md` (under `What does “On another machine” mean in a package?`, currently pointing to `viewer/pages/threads.js:117-118`) that shifted due to edits in `viewer/pages/threads.html`, `viewer/pages/thread.html`, and `viewer/pages/threads.js`.

### 8. Tests (`viewer/test/app-threads.spec.js`)

Add Playwright browser tests in `viewer/test/app-threads.spec.js` covering:
1. **Collapsible projects & persistence:** collapsing a project hides its threads and project lead row, displays the collapsed count and amber "needs you" dot when a hidden thread has an open card, preserves keyboard focus on the project toggle after activation, persists across `page.reload()`, syncs collapsed state and sort choice across two open tabs via `storage` events, and expands cleanly on second click.
2. **Search bar filtering:** filtering by project name (shows all threads in that project), by thread title, by status (`verifying`, `reviewing` matching `Review`, `needs you`), by standalone package badge (`on another machine`), multi-word AND query (`<project> verifying`), temporary expansion of collapsed projects (with `.group-toggle` disabled during search) and restoration when cleared, `#list-search-clear` button and `Escape` key clearing, and `"No matching threads."` empty state.
3. **Package member search:** searching a member-only status or title temporarily expands a collapsed package (with `.package-toggle` showing `'▾'`, `aria-expanded="true"`, and `disabled = true`) showing only matching members (matching effective status such as `Merged`, `Idea`, or `On another machine` without leaking overridden ordinary stages) and restores the collapsed package state when cleared. Also verify searching `archived` in Archived view matches an archived package whose coordinator and member titles do not contain the word `archived`, showing all its members.
4. **Poll stability:** typing into `#list-search` and keeping focus across a poll refresh does not clear the input or lose focus.
5. **Sorting & persistence:** default `Last user turn` order, switching to `Creation date` (verifies group and member ordering by `created_at`), switching to `Project name` (verifies A–Z group ordering with `user_at` member ordering inside), and persistence across reload.
6. **Desktop thread page & mobile viewport:** `#list-controls` is visible on `/wheelchair/app/thread?id=...` on desktop, hidden when `#list-collapse` collapses the sidebar, and usable without horizontal overflow on mobile (`390×844`) `/wheelchair/app/threads`.

### Non-goals

- No server-side API changes (`user_at`, `created_at`, `project`, `title`, and stage/needs data are already returned by `/threads?view=list` and `/features`).
- No changes to `#list-collapse`, `.list-head`, `.list-archived`, or how thread statuses are computed on the server.
- No redesign of existing thread rows (`row()`), pinned conversation rows (`conversationRow()`), or package row visual layout (only the §5/§6 search-time behavior touches `packageRow()`).
- No changes to thread creation, archiving, or merging flows.

### Validation Commands

Targeted tests covering this change:

```bash
node --test machine/test/name-guard.test.js
npm --prefix viewer run test:browser -- test/app-threads.spec.js
npm --prefix viewer run test:browser -- test/app-packages.spec.js test/app-project-lead.spec.js test/app-multi-repo.spec.js test/app-ui.spec.js test/app-assistant.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Concurrent same-millisecond project collapse clicks in two browser tabs can still race on `localStorage` read-modify-write. | Rare path: requires a user to click different project toggles in two open tabs within the same millisecond before `localStorage.setItem` completes; ordinary sequential multi-tab toggles are preserved by read-modify-write and `storage` event sync. | 2 |
| If `localStorage.setItem` fails for a collapse toggle, a subsequent `storage` event from another tab's sort change can reload stored collapse state over the unsaved in-memory choice. | Rare path: requires `localStorage` writes to fail in one tab while another tab simultaneously succeeds in writing sort state. | 3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** `claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes`

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Agreed mockups restyle thread rows (`row()`, `conversationRow()`), while Spec doesn't say rows stay unchanged | upheld | Scoped `### Mockups` and `### Non-goals` to `#list-controls` and project group headers; existing row renderers stay unchanged |
| intent | major | Mockups use `Sort by` / `aria-label="Sort by"`, while Spec §1 used `Sort` / `aria-label="Sort threads"` | upheld | Aligned Spec §1 to `Sort by` and `aria-label="Sort by"` to match mockups |
| intent | minor | Search haystack included provider, machine, slug, lead name, and stub parent title, exceeding IDEA scope | upheld | Tightened Spec §5 haystacks (and logged Decision 11) to project, title, and displayed status/badges |
| intent | minor | `.group-toggle` stayed clickable while doing nothing during active search | upheld | Disabled `.group-toggle` during active search in Spec §4, §5, and §6 |
| intent | minor | Opening a thread whose project is collapsed hides its row on desktop sidebar | upheld | Clarified in Spec §4 that collapsing hides all rows including `currentId` (which stays open in the main pane) |
| intent | minor | Guide text in §7 did not clarify what the collapsed count counts | upheld | Clarified in §7 that the count is top-level threads and packages |
| intent | minor | Archived view has no `/features` stages so status search like `verifying` won't match there | upheld | Documented Archived view search behavior in Spec §5 and §7 |
| mechanics | blocking | Package-member search indexed ordinary stage alongside `Merged` and omitted renderer's `'Idea'` fallback | upheld | Added shared `packageItemStatus(item, member)` helper in Spec §5 used by both renderer and search without leaking overridden stages |
| mechanics | major | Saving in-memory `collapsedProjects` snapshot can erase another tab's collapse choice | upheld | Added read-modify-write via `readCollapsedProjects()` on toggle and `window` `'storage'` sync in Spec §2 and §4 |
| mechanics | minor | Ordinary row search omitted `Part of <package> · on another machine` badge | upheld | Added standalone package badge text under the same condition in Spec §5 |
| mechanics | minor | Rebuilding `#list` in `render()` drops keyboard focus from `.group-toggle` | upheld | Added focus preservation by `data-project-key` in Spec §2 |
| mechanics | minor | Mobile mockup placed `Archived` at viewport foot while current CSS keeps it after rows / sticky when pressed | upheld | Scoped `### Mockups` and `### Non-goals` so `.list-archived` keeps its existing CSS and sticky behavior |
| mechanics | minor | Guide update missed `docs/guide/handoffs.md:27` citing `viewer/pages/threads.js:117-118` | upheld | Added `docs/guide/handoffs.md` to Spec §7 |
| mechanics | minor | Validation commands omitted `node --test machine/test/name-guard.test.js` | upheld | Added `node --test machine/test/name-guard.test.js` to `### Validation Commands` |
| mechanics | minor | Validation commands omitted `test/app-packages.spec.js` and member-only search test | upheld | Added `test/app-packages.spec.js` to `### Validation Commands` and package member search test to Spec §8 |

### Round 2 — 2026-12-02

**Lanes:** `claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes`

**Changed since Round 1:**
- `### Mockups` & `### Non-goals`: explicitly scoped mockups to `#list-controls` and project group headers; kept `row()`, `packageRow()`, `conversationRow()`, and `.list-archived` unchanged.
- `§1`: aligned sort label and `aria-label` to `Sort by` to match mockups.
- `§2` & `§4`: added `readCollapsedProjects()` read-modify-write on toggle, `window` `'storage'` cross-tab sync, keyboard focus preservation on `.group-toggle`, disabled `.group-toggle` during active search, and clarified `currentId` behavior when collapsed.
- `§5` & Decision 11: tightened search haystacks to project/title/status, added shared `packageItemStatus(item, member)` helper (fixing `Merged`/`Idea` leakage/omission), included standalone `Part of <package> · on another machine` badge, and noted Archived view stage behavior.
- `§6`: added `.group-toggle:disabled` styling and preserved `.list-archived`.
- `§7`: clarified collapsed count and Archived search in `docs/guide/threads.md`, and added `docs/guide/handoffs.md` `Source:` line updates.
- `§8` & `### Validation Commands`: added package member-only search and focus-preservation test cases, `node --test machine/test/name-guard.test.js`, and `test/app-packages.spec.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings | — | — |
| mechanics | major | Forced-open package during search left `.package-toggle` enabled with stale chevron/`aria-expanded` or `collapsedPackages` mutation | upheld | Specified in Spec §5 that `packageRow()` renders forced-open packages during search with `'▾'`, `aria-expanded="true"`, `toggle.disabled = true`, and no `collapsedPackages` mutation |
| mechanics | minor | If `localStorage.setItem` throws, re-reading storage on next click discards prior in-page toggle | upheld | Added in-memory fallback in Spec §4 when `localStorage.setItem` throws |
| mechanics | major | Rare path: two tabs toggling within the exact same millisecond before either writes can still race on `localStorage` | accepted-risk | Rare path recorded in `## Accepted Risks` |
| mechanics | minor | Archived guidance conflicted with small-fix stage fallback and archived package header omitted `'archived'` | upheld | Added `t.archived ? 'archived' : ''` to package header haystack in Spec §5 and aligned Archived search wording in §5 and §7 |
| mechanics | minor | Inserting `#list-controls` in `thread.html` shifts `viewer/pages/thread.html:72` cited in `docs/guide/threads.md:33` | upheld | Added `How do I find my way around the app?` (`viewer/pages/thread.html`) to Spec §7 |
| mechanics | minor | Tests did not exercise two-tab `storage` sync or standalone `on another machine` badge search | upheld | Added two-tab `storage` sync and standalone package badge search assertions to Spec §8 |

### Round 3 — 2026-12-02

**Lanes:** `claude / claude-opus-5-5; gpt / gpt-6.2-sol; cross-family: yes`

**Changed since Round 2:**
- `§4`: added in-memory fallback on `.group-toggle` if `localStorage.setItem` throws.
- `§5`: specified forced-open package toggle state during search (`'▾'`, `aria-expanded="true"`, `toggle.disabled = true`, no `collapsedPackages` mutation), added `t.archived ? 'archived' : ''` to package header haystack, and aligned Archived view note with small-fix fallback stages.
- `§7`: aligned Archived search guide text and added `docs/guide/threads.md` (`How do I find my way around the app?` / `viewer/pages/thread.html`) to `Source:` line updates.
- `§8`: added two-tab `storage` sync, standalone package badge search, and forced-open `.package-toggle` assertions.
- `## Accepted Risks`: recorded same-millisecond multi-tab `localStorage` toggle race as rare path.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `.package-toggle:disabled` inherits global `button:disabled` dimming (`opacity: .5; cursor: not-allowed`) during search | upheld | Added `.package-toggle:disabled` alongside `.group-toggle:disabled` in Spec §6 |
| intent | minor | `### Mockups` and `### Non-goals` said `packageRow()` stays unchanged while §5 adds search forced-open behavior | upheld | Clarified in `### Mockups` and `### Non-goals` that `packageRow()` visual layout stays unchanged outside the §5/§6 search-time behavior |
| mechanics | minor | Rare path: after a collapse write fails, a sort `storage` event from another tab reloads both preferences | accepted-risk | Rare path recorded in `## Accepted Risks` |
| mechanics | minor | Archived package-header `archived` search had no regression test where coordinator/member titles lack `archived` | upheld | Added regression test case to Spec §8 item 3 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement sidebar toolbar (`#list-controls`), collapsible project groups, search filtering, sorting, persistence, and CSS styling matching mockups (§1–§6) | `viewer/pages/threads.html`, `viewer/pages/thread.html`, `viewer/pages/threads.js`, `viewer/pages/app.css` | standard (`gpt / gpt-6.1-terra`) | `wc-e082234c5c05-worker` | `node --test machine/test/name-guard.test.js`; `npm --prefix viewer run test:browser -- test/app-threads.spec.js test/app-packages.spec.js test/app-project-lead.spec.js test/app-multi-repo.spec.js test/app-ui.spec.js test/app-assistant.spec.js` | done |
| T2 | Add Playwright browser tests in `viewer/test/app-threads.spec.js` covering collapse, persistence, storage sync, search, package search, poll stability, sorting, desktop/mobile (§8) | `viewer/test/app-threads.spec.js` | standard (`gpt / gpt-6.1-terra`) | `wc-e082234c5c05-worker-2` | `npm --prefix viewer run test:browser -- test/app-threads.spec.js test/app-packages.spec.js test/app-project-lead.spec.js test/app-multi-repo.spec.js test/app-ui.spec.js test/app-assistant.spec.js` | done |
| T3 | Update user guide Q&A and script-remap shifted `Source:` line references (§7) | `docs/guide/threads.md`, `docs/guide/handoffs.md`, `docs/guide/README.md` | standard (`gpt / gpt-6.1-terra`) | `wc-e082234c5c05-worker-3` | verify all `Source:` line references match files | done |

## Log

- 2026-12-02: Confirmed `IDEA.md` (thorough mode). Mapped via `docs/plans/threads-sidebar/MAP.md` and `docs/maps/app-threads-list.md`. First overlap look found `20249d3ec2f6` (Reliable thread status) and `b340ee33eef1` (Sidebar collapse buttons); both settled as "Keep the plan as it is". Agreed mockups (`sidebar-desktop-default.html`, `sidebar-desktop-search.html`, `sidebar-mobile.html`), stopped designer, finalized Spec, and moved to `ready-for-review`.
- 2026-12-02: Completed 3 cross-family review rounds (`claude / claude-opus-5-5` intent + `gpt / gpt-6.2-sol` mechanics); Round 3 clean (0 blocking, 0 major; 3 minor fixes applied, 1 rare path accepted). Added Spec Mermaid diagram, ran Ready check (`session list` ok, `codex/preflight.sh` fresh with 37h remaining), and moved `status: approved`.
- 2026-12-02 — Choice: T1, `viewer/pages/app.css`: wrap long project names (`overflow-wrap: anywhere`) rather than truncating with ellipsis, keeping chevron and count visible.
- 2026-12-02 — Choice: T1, `viewer/pages/threads.js` / `threads.html` / `thread.html`: use stroked 24×24 SVG chevron and search icon matching the mockups.
- 2026-12-02 — Choice: T1, `viewer/pages/app.css`: highlight `.list-search:focus-within` with `var(--accent)`, suppress `.list-search-input:focus-visible` outline, and keep `padding: 14px 10px 6px` on `.group-toggle` and `min-height: 36px` on mobile `.list-sort`.
- 2026-12-02 — Choice: T1, `viewer/pages/threads.js`: track `collapseWriteFailed` in memory (reset on successful `setItem` or `storage` event), restore `.group-toggle` focus by matching `dataset.projectKey` across `.group-header` elements, compute `sameName` disambiguation before search filtering, keep the `'Archived'` `li.group-label` visible when Archived search returns zero matches, and extract `isWorking(t)` helper for search without modifying `row()`.
- 2026-12-02 — T1 accepted (band: bigger-scout): diff verified against §1–§6 and mockups; 3 built screenshots posted as `image` cards; `name-guard.test.js` passed and 271/272 browser tests passed (the one failure in `app-threads.spec.js:915` double-tap card test was confirmed pre-existing on `wc/e082234c5c05` with the same error). Merged `wc-e082234c5c05-w1` and started T2 and T3 in parallel.
- 2026-12-02 — Choice: T3, `docs/guide/handoffs.md`: mapped refactored package status citations from `threads.js:117-118` to `threads.js:135-136` using longest matching status expression in `packageItemStatus`.
- 2026-12-02 — Choice: T3, `docs/guide/threads.md` / `docs/guide/README.md`: placed the new Q&A entry between `How do I find my way around the app?` and `Does the thread list remember collapsed packages?`, split into three paragraphs, and included `viewer/app/views.js:35` in `Source:` for archived stage exclusion.
- 2026-12-02 — T3 accepted (band: scout): verified all shifted `Source:` line references (`threads.md`, `handoffs.md`, plus `viewer/app/views.js:35`) and `README.md` anchor match; merged `wc-e082234c5c05-w3`.
- 2026-12-02 — Choice: T2, `viewer/test/app-threads.spec.js`: added local helpers (`openList`, `group`, `make`, `stage`), used existing real-hub fixtures with a two-member archived package (archived + unopened member), distinct timestamps and mixed-case project names (`alpha`, `Zulu`) to separate all three sort modes, and real background poll response wait.
- 2026-12-02 — T2 accepted (band: scout): all 7 sidebar browser tests passed in both Chromium and Firefox (14/14 in 14.1s), and related suites passed (86/86); the single failure in full `app-threads.spec.js` (`line 924`, phone double-tap card test) is confirmed pre-existing on the base commit. Merged `wc-e082234c5c05-w2`, wrote `COMPLETION.md`, and moved `status: verifying`.

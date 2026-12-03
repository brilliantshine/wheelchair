---
slug: board-lane-visibility
status: ready-for-review
created: 2026-12-02
---

# Show or hide priority groups in the Threads list

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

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
| D7 | Searching in the Threads list includes threads from unchecked priority groups. | Hiding Backlog/Someday cuts day-to-day clutter while search remains an intentional lookup across open threads. | user |
| D8 | Use the v2 mockups (`docs/plans/board-lane-visibility/artifacts/board-desktop-v2.html` and `board-phone-v2.html`) with the inline "Show in list" checkbox in each priority lane header. | Fits cleanly inline on both desktop and phone headers as requested by Collin. | user |

## Spec

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/board-lane-visibility/artifacts/board-desktop-v2.html` | Projects page Board tab, Priority view, four side-by-side lanes with inline "Show in list" checkboxes (Active and Up next checked; Backlog and Someday unchecked) | 1280 × 760 |
| `docs/plans/board-lane-visibility/artifacts/board-phone-v2.html` | Projects page Board tab, Priority view, stacked collapsible lanes (Active expanded; Up next, Backlog, Someday collapsed) with inline "Show in list" checkboxes | 390 × 844 |

### 1. Hub Board Storage & Logic (`viewer/app/boards.js`)

1. **Default visible lanes:** Add `DEFAULT_VISIBLE_LANES = ['active', 'up_next']` alongside `LANES = ['active', 'up_next', 'backlog', 'someday']`.
2. **Normalization helper (`visibleLanesOf(board)`):**
   - If `Array.isArray(board?.visible_lanes)`, return `LANES.filter(l => board.visible_lanes.includes(l))` (deduplicated, canonical order, unknown values ignored). An empty array `[]` is valid (all four lanes unchecked).
   - Otherwise (missing, `null`, or non-array on existing `boards.json` entries), return `[...DEFAULT_VISIBLE_LANES]`.
3. **`getBoard(hub, { machine, project })`:**
   - Include `visible_lanes: visibleLanesOf(board)` in the returned object: `{ machine, project, lanes: LANES, visible_lanes, groups: board.groups, items }`.
4. **`setLaneVisibility(hub, { machine, project, lane, visible })`:**
   - Resolve the project with `resolveProject(hub, machine, project)`.
   - Validate `LANES.includes(lane)` (otherwise throw `appError(400, 'invalid lane')`) and `typeof visible === 'boolean'` (otherwise throw `appError(400, 'visible must be a boolean')`).
   - Inside `change(hub, identityKey, board => ...)`:
     - Build `next = new Set(visibleLanesOf(board))`.
     - If `visible`, `next.add(lane)`; else `next.delete(lane)`.
     - Set `board.visible_lanes = LANES.filter(l => next.has(l))`.
     - Return `{ lane, visible, visible_lanes: board.visible_lanes }`.
5. **Thread-list helper (`threadListVisibility(hub, registry, threads)`):**
   - Loads `boards.json` once via `load(hub)`.
   - Computes each thread's board identity key once per unique `(machine, project)` pair via `projectLead.identity(hub, registry, machine, project)` (caching the lookup per `(machine, project)` within the call).
   - Returns a `Map` from `thread.id` to `{ board_lane, show_in_threads }`:
     - Skip `special(t)` (assistant / project lead) — they do not belong to priority lanes.
     - For all other threads: look up `board = key ? boardOf(data, key) : null`.
     - `board_lane`: `board && LANES.includes(board.items[t.id]?.lane) ? board.items[t.id].lane : defaultLane(t)` (unopened stubs default to `'backlog'`; other threads default to `'active'`).
     - `visibleLanes = visibleLanesOf(board)` (defaults to `DEFAULT_VISIBLE_LANES` when `board` is null or has no `visible_lanes`).
     - `show_in_threads`: `visibleLanes.includes(board_lane)`.
   - Export `DEFAULT_VISIBLE_LANES`, `setLaneVisibility`, and `threadListVisibility` from `viewer/app/boards.js`.

### 2. Hub HTTP Routes & API Contract (`viewer/app/routes.js`, `viewer/app/API.md`)

1. **New board route in `viewer/app/routes.js` (inside `if (bits[0] === 'boards')`):**
   - `PUT /boards/lanes/:lane` — calls `boards.setLaneVisibility(hub, { ...body, lane: decodeURIComponent(bits[2]) })` and responds `200` with `{ lane, visible, visible_lanes }`.
2. **Thread list enrichment in `listThreads(hub, lean)` (`viewer/app/routes.js`):**
   - Call `boards.threadListVisibility(hub, registry, all)` once per `listThreads` call.
   - For each non-special thread record (both `lean = true` for `GET /threads?view=list` and `lean = false` for `GET /threads`), include `board_lane` and `show_in_threads` from the map on the returned thread object.
3. **`viewer/app/API.md`:**
   - Update `GET /boards` docs to include `visible_lanes`.
   - Document `PUT /boards/lanes/:lane` (`{ machine, project, visible }` -> `{ lane, visible, visible_lanes }`).
   - Document `board_lane` and `show_in_threads` on `GET /threads` thread summaries.

### 3. Projects Board UI (`viewer/pages/project-board.js`, `viewer/pages/views.css`)

1. **Inline checkbox per priority lane:**
   - Rendered only when `mode === 'priority'` and `!quick` (not in Topic view, and hidden while Quick manage mode is active so it does not collide with the "Hold to place" badge or drag/hold gestures).
   - Follows the agreed v2 mockups (`board-desktop-v2.html` and `board-phone-v2.html`):
     - Inside each priority `.board-lane`, place a `<label class="board-lane-vis">` containing `<input type="checkbox">` and visible text `"Show in list"`, aligned on the same header row as the lane name and count (right side of the header row).
     - Set `input.setAttribute('aria-label', \`Show ${name} in threads list\`)` so accessibility and tests can target each lane unambiguously.
     - Checked state comes from `pendingVisibility.has(id) ? pendingVisibility.get(id).visible : (Array.isArray(data.visible_lanes) ? data.visible_lanes.includes(id) : (id === 'active' || id === 'up_next'))`.
2. **Interaction & polling resilience:**
   - Track in-flight lane toggles in `pendingVisibility = new Map()` (keyed by lane id, value `{ visible, ticket }`), cleared on `mount` and `unmount` when switching projects.
   - On checkbox `change`:
     - If `pendingVisibility.has(id)`, ignore duplicate changes until the request settles.
     - Store `{ visible: input.checked, ticket: ++visTicket }` in `pendingVisibility`, disable that checkbox (`input.disabled = true`) and add `.saving` class to the label while in flight, and redraw.
     - Send `PUT /boards/lanes/${encodeURIComponent(id)}` with `{ ...currentIdentity, visible }`.
     - On success (if still mounted on the same project identity and matching ticket): update `data.visible_lanes = res.visible_lanes`, remove `id` from `pendingVisibility`, clear `error`, redraw.
     - On error (if still mounted on the same project identity and matching ticket): remove `id` from `pendingVisibility` (reverts checkbox to `data.visible_lanes`), set `error = e.message`, redraw.
   - In `section` `pointerdown` handler, exclude `.board-lane-vis` alongside `.board-chevron` (`!e.target.closest('.board-chevron, .board-lane-vis')`) so tapping the checkbox never triggers a phone gesture.
   - Clicking the checkbox or its label must not toggle lane collapse on phone (since collapse is attached to `.board-chevron`, keeping `.board-lane-vis` as a sibling of `.board-chevron` / `.board-lane-head` ensures taps stay independent).
   - Ensure `render()`'s `focused` input restoration does not call `setSelectionRange` on `type="checkbox"` inputs (only call `setSelectionRange` when `focused.type !== 'checkbox'` or `typeof focused.selectionStart === 'number'` and `focused.type === 'text'`), avoiding a DOM `InvalidStateError` when a background poll fires while a checkbox has focus!
3. **Styling (`viewer/pages/views.css`):**
   - Style `.board-lane-head` / `.board-lane` and `.board-lane-vis` to match `board-desktop-v2.html` (1280×760) and `board-phone-v2.html` (390×844):
     - Inline header row with lane title + count on the left and `.board-lane-vis` on the right (`white-space: nowrap`, clean alignment, comfortable tap height on phone).
     - Checkbox uses `accent-color: var(--accent)` / `var(--accent-text)` matching the app theme; `.board-lane-vis.saving` uses reduced opacity (`0.55`).
     - Does not alter Topic view layout or Quick manage layout.

### 4. Threads List & Sidebar UI (`viewer/pages/threads.js`)

1. **Visibility predicate (`isVisibleByBoard(t)`):**
   - Applies only when `!showArchived` and `!hasSearch` (Decision D7: search includes threads from unchecked priority groups; IDEA.md: Archived view is unaffected).
   - Always returns `true` if:
     - `t.show_in_threads !== false` (so checked lanes, and any stale cached rows lacking the field before the first poll completes, remain visible), OR
     - `needsYouOf(t)` is truthy (Decision D6: threads with "Needs you" always show), OR
     - `t.id === currentId` (Decision D4: currently open thread always stays visible in the thread sidebar), OR
     - `t.package` is present and any non-archived member `m` of `t.package.items` (looked up in `threads`) satisfies `needsYouOf(m)` or `m.id === currentId` (Decision D2 + D4 + D6: a package with a member that needs you or is currently open stays visible).
   - Otherwise returns `false` (hides the thread from `shown`).
2. **Project sections & Project Lead rows:**
   - Because `groups` are built from `shown`, a project whose ordinary threads are all filtered out has no group and is hidden (Decision D3).
   - Exception: if a project's Project Lead record (`t.project_lead`) itself has `needsYouOf(record)` and `leadsOn && !showArchived && !hasSearch`, keep that project's header and Project Lead row visible? No — check existing behavior: today `threads.js` only renders project leads for projects in `groups`, and `project_lead` threads don't post `question`/`approval` cards that need you. Keep existing `groups`-from-`shown` behavior (Decision D3).
3. **Empty state message:**
   - Track whether any non-archived ordinary top-level threads exist before board-visibility filtering (`hasAnyOpenThreads`).
   - When `!hasSearch && !showArchived && shown.length === 0 && !showAssistant`:
     - If `hasAnyOpenThreads`, show `"No threads in shown priority groups."` instead of `"No threads yet."`.
     - Otherwise keep `"No threads yet."`.

### 5. User Guide (`docs/guide/`)

1. Update `docs/guide/projects-and-tools.md` under "How do I search and manage the Projects Board?" to document the "Show in list" checkbox on each priority group (Active and Up next checked by default; Backlog and Someday unchecked by default) and update its `Source:` line if needed.
2. Update `docs/guide/threads.md` under "How do I collapse projects, search, or sort the thread list?" to note that the Threads list shows priority groups checked on each project's board (Active and Up next by default), while Needs you threads, search results, and Archived view still show matching threads from unchecked priority groups.
3. Verify `docs/guide/README.md` links remain accurate.

### Non-Goals

- No visibility checkboxes on custom Topic groups.
- No change to default lane placement for new threads (`active`) or unopened stubs (`backlog`).
- No hiding of archived threads in Archived view.
- No moving, archiving, or deleting of threads when a lane is unchecked.

### Edge Cases

- **Existing projects without `visible_lanes` in `boards.json`:** default to `['active', 'up_next']` on both `GET /boards` and `GET /threads`.
- **All four lanes unchecked (`visible_lanes: []`):** saved and respected; only Needs you threads, currently open sidebar thread, search results, or Archived view show threads for that project; empty Threads list displays `"No threads in shown priority groups."`.
- **Multi-repo projects:** `boards.js` resolves `multi:<id>` via `projectLead.identity`, so both `GET /boards`, `PUT /boards/lanes/:lane`, and `threadListVisibility` share the same key.
- **Unopened stubs:** default to `backlog`, so by default they are hidden from the Threads list until opened (which moves them to `active`) or until Backlog is checked on the Projects board.
- **Background poll while checkbox focused or toggle in flight:** `render()` skips `setSelectionRange` on checkbox inputs, and `pendingVisibility` preserves optimistic checked state until the `PUT` settles.

### Validation Commands

- Unit / hub API tests: `node --test viewer/test/project-board.test.js viewer/test/app-thread-list.test.js`
- Browser tests (Projects board + Threads list): `npx --prefix viewer playwright test viewer/test/app-project-board.spec.js viewer/test/app-threads.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending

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

- 2026-12-02: IDEA.md confirmed in thorough mode; PLAN.md created; overlap check ran (`session leads`), no overlapping threads found.
- 2026-12-02: Q1 (always show Needs you), Q2 (search includes unchecked groups), and Q3 (v2 mockups) settled; designer stopped; overlap look (b) ran, no overlaps; Spec written and status set to `ready-for-review`.
